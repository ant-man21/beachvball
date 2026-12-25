// The rally. No drawing or DOM here, so scripts/tactics.ts can play thousands of them.
//
// The ball is real physics: every hit works out a launch that comes down where it
// was aimed. Players run to it on their own, and serves happen on their own. You (or
// the CPU) decide:
//   pass  - when to play it: the better the timing, the better the pass
//   set   - where along the net it goes: their blocker leans the way the pass went
//   spike - where it lands. Holding an aim makes it more accurate, but their defender
//           sees it and moves there.
//   block - which sand your blocker covers, and when he jumps. Your defender takes the rest.
import { COURT, G, M, MID, NET, NET_TOP } from './config.ts';
import { type AttackChoice, chooseAttack, chooseServe, chooseSet } from './cpu.ts';
import { LEVELS, type Skill, YOU } from './skill.ts';
import { type Vec, clamp, dist, lerp, rand } from './util.ts';

export type Side = 'you' | 'cpu';
export type P3 = { x: number; y: number; z: number };
export type Touch = 'serve' | 'pass' | 'set' | 'spike';
/** What your finger does now. 'block' = they have the ball. */
export type Control = 'pass' | 'set' | 'spike' | 'block' | 'none';
/** How well a pass was timed. */
export type Grade = 'perfect' | 'good' | 'early' | 'late';
export type Phase = 'serve' | 'rally' | 'dead';

export const other = (s: Side): Side => (s === 'you' ? 'cpu' : 'you');
/** +1 or -1: the way from the net back to this side's baseline. */
export const back = (s: Side) => (s === 'you' ? 1 : -1);
/** y of a spot this far (px) off the net on a side. */
export const offNet = (s: Side, d: number) => NET + back(s) * d;
export const sideOf = (y: number): Side => (y > NET ? 'you' : 'cpu');

// Reaches, in px on the sand
const REACH = 9;
const DIVE = 15;
export const BLOCK_WIDE = 4.8; // what the block clearly covers (the shaded sand)
const FINGERS = 2.6; // and a little more each side that it might get a hand to
const ACCEL = 20; // m/s²: sand is slow to get going in
// Contact heights, in metres
const DIG_Z = 1.1;
const SET_Z = 2.35;
const PASS_APEX = 5;
const HIT_LOW = 2.95, HIT_HIGH = 3.35; // how high the hitter meets it: a better pass means a higher hit, and steeper shots
const JUMP_UP = 0.33; // seconds from take-off to the top
const JUMP_H = 0.8;
/** Where a set can go along the net: left, middle, right. The middle one is quick and low. */
export type Lane = 0 | 1 | 2;
export const LANES = [52, 90, 128];
const SET_APEX = [5.4, 4.2, 5.4];
export const SET_OFF = 13; // px off the net
const HIT_SPEED = 15; // m/s
const OPEN_NET = 1.1; // and this much harder with no blocker in front of him...
const TURN = 0.4; // a blocker has to turn round before he can dig anything (s)
const ALONE = 0.05; // ...while the defender has the whole court to guess at (s slower to react)
// Hitting: the ring closes while the aim holds still, and the defender starts to read it
const WILD = 23, TIGHT = 7, SETTLE = 0.7;
const READ_AFTER = 0.25, READ_OVER = 0.6;
const NEW_AIM = 12; // moving the aim further than this (px) starts it over: a fake
// Timing a pass: how far off (s) the tap can be
export const PERFECT = 0.075, GOOD = 0.17;
const TOO_SOON = 0.5; // a tap earlier than this is ignored
// Blocking: the best moment to leave the sand is this long before their hit
const JUMP_LEAD = 0.25, JUMP_FROM = 0.35;
export const SHIFT = 14; // how far (px) you can slide your blocker off the hitter
const SLIDE = 20; // px/s your blocker shuffles: the sand he covers sweeps about four times that
const CPU_SHOWS = 0.75; // their hitter picks his spot this long before the hit

export interface Athlete {
  id: string; side: Side; role: 'dig' | 'block';
  x: number; y: number; z: number;
  reactAt: number; // sim time he starts moving to the ball
  jumpAt: number | null;
  downUntil: number; // on the sand after a dive
  pose: string; poseUntil: number;
  slide: Vec | null; // where a dive takes him
  run: number; // distance run, for the stride
  moving: boolean;
  flip: boolean; // diving to his left
  v: number; // how fast he's going, px/s
}

export interface Ball extends P3 { vx: number; vy: number; vz: number }

/** Where and when the ball can be hit after the set. */
export interface Attack {
  hitter: Athlete; tc: number; spot: P3;
  setAt: number; // when the set left the setter's hands
  jumped: boolean;
  blocked: boolean; // is the other side's blocker going up?
  aim: Vec | null; // where he's showing he'll hit it
  anchor: Vec | null; held: number; // how long (s) he's shown that spot
  choice: AttackChoice | null; faked: boolean; // the computer's hitter
}

/** Your swipe, in world terms. lane: for sets. */
export interface Aim { x: number; y: number; lane: Lane }

export interface Shot { v: { vx: number; vy: number; vz: number }; T: number; kind: 'hard' | 'over' | 'free' }

export type SimEvent =
  | { type: 'touch'; kind: Touch; x: number; y: number; z: number; side: Side }
  | { type: 'spike'; x: number; y: number; z: number; side: Side; label: string; read: number }
  | { type: 'block' | 'net' | 'dive'; x: number; y: number; z: number; side: Side }
  | { type: 'land'; x: number; y: number; z: number; side: Side; hard: boolean };

export interface RallyResult { winner: Side; title: string; detail: string }

function gauss(): number {
  return Math.sqrt(-2 * Math.log(1 - Math.random() * 0.999)) * Math.cos(Math.random() * Math.PI * 2);
}
/** A landing spot inside the ring, bunched toward the middle (like the football throws). */
function scatter(to: Vec, r: number): Vec {
  let a = 0, b = 0;
  for (let i = 0; i < 12; i++) { a = gauss() * 0.5; b = gauss() * 0.5; if (a * a + b * b <= 1) break; }
  const n = Math.max(1, Math.hypot(a, b));
  return { x: to.x + (a / n) * r, y: to.y + (b / n) * r };
}

export class Sim {
  t = 0;
  phase: Phase = 'serve';
  ball: Ball = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0 };
  players: Athlete[] = [];
  serving: Side = 'you';
  server!: Athlete;
  touches = 0; // by the side that has it
  side: Side = 'you'; // who touched it last
  last: Athlete | null = null; // nobody plays it twice in a row
  chaser: Athlete | null = null; // who plays it next
  attack: Attack | null = null;
  result: RallyResult | null = null;
  events: SimEvent[] = [];
  crossings = 0; // times over the net this rally
  skill: Record<Side, Skill> = { you: YOU, cpu: LEVELS.pro };
  /** The computer plays this side's decisions (always the CPU's; yours in tests). */
  brain: Record<Side, boolean> = { you: false, cpu: true };
  /** Your aim right now, or null. released = you've let go: it's locked in. */
  aim: Aim | null = null;
  released = false;
  /** How far you've slid your blocker to one side of their hitter, px. */
  shift = 0;
  /** How you timed this pass (null = no tap yet). */
  grade: Grade | null = null;
  /** How good the pass was (0..1): a good one makes the whole attack stronger. */
  flow = 0.5;
  private slid = 0; // where the slide has got to
  private passedAt = -9; // when your last pass was played, for a tap that comes a hair late
  lean = MID; // where the blocker is cheating toward
  private wentWide = false; // crossed the net outside the antennas
  private lastKind: Touch = 'serve';
  private lastHard = false;
  private blocked = false;
  private netted = false;
  private serveAt = 0;
  /** Where your last few attacks went: their defender starts leaning that way. */
  habits: Vec[] = [];

  // ---------- setup ----------

  start(serving: Side, serverIdx: number): void {
    const mk = (id: string, side: Side, role: 'dig' | 'block', x: number, d: number): Athlete => ({
      id, side, role, x, y: offNet(side, d), z: 0, reactAt: 0, jumpAt: null, downUntil: 0, pose: 'ready', poseUntil: 0, slide: null, run: 0, moving: false, flip: false, v: 0,
    });
    this.t = 0;
    this.phase = 'serve';
    this.players = [mk('a1', 'you', 'dig', 62, 72), mk('a2', 'you', 'block', 118, 68), mk('b1', 'cpu', 'block', 62, 68), mk('b2', 'cpu', 'dig', 118, 72)];
    this.serving = this.side = serving;
    this.server = this.team(serving)[serverIdx % 2];
    this.server.x = serverIdx % 2 ? 112 : 68;
    this.server.y = offNet(serving, 113);
    this.touches = 0;
    this.last = this.chaser = this.attack = this.result = null;
    this.wentWide = this.blocked = this.netted = this.lastHard = false;
    this.lastKind = 'serve';
    this.crossings = 0;
    this.shift = this.slid = 0;
    this.grade = null;
    this.flow = 0.5;
    this.passedAt = -9;
    this.lean = MID;
    this.clearAim();
    this.serveAt = 0.8;
    this.holdBall();
  }

  team(s: Side): Athlete[] { return this.players.filter((p) => p.side === s); }
  mate(p: Athlete): Athlete { return this.players.find((q) => q.side === p.side && q !== p)!; }
  clearAim(): void { this.aim = null; this.released = false; }
  /** Your blocker: the one you control while they have the ball. */
  get blocker(): Athlete { return this.players[1]; }

  private holdBall(): void {
    const s = this.server, b = this.ball;
    b.x = s.x + 4; b.y = s.y; b.z = 1.2; b.vx = b.vy = b.vz = 0;
  }

  // ---------- who's in control ----------

  /** How many touches the side playing it next has used. */
  get used(): number { return this.chaser && this.chaser.side === this.side ? this.touches : 0; }

  /** What your finger does right now. */
  get control(): Control {
    if (this.phase !== 'rally') return 'none';
    if (this.chaser?.side === 'you') return (['pass', 'set', 'spike'] as const)[Math.min(this.used, 2)];
    return this.chaser ? 'block' : 'none';
  }
  /** Which of your players that is. */
  get active(): Athlete | null {
    const c = this.control;
    return c === 'block' ? this.blocker : c === 'none' ? null : this.chaser;
  }

  // ---------- ball flight ----------

  at(t: number): P3 {
    const b = this.ball;
    return { x: b.x + b.vx * t, y: b.y + b.vy * t, z: b.z + b.vz * t - 0.5 * G * t * t };
  }
  /** Seconds until the ball comes down through a height (null if it never gets that high). */
  timeTo(z: number): number | null {
    const { vz, z: z0 } = this.ball, d = vz * vz + 2 * G * (z0 - z);
    if (d < 0) return null;
    const t = (vz + Math.sqrt(d)) / G;
    return t >= 0 ? t : null;
  }

  private launch(v: { vx: number; vy: number; vz: number }): void { Object.assign(this.ball, v); }

  /** A soft arc that peaks at `apex` metres and comes down through (x, y) at height z. */
  private arc(to: Vec, z: number, apex: number, b: P3 = this.ball): { vx: number; vy: number; vz: number } {
    const top = Math.max(apex, b.z + 0.3, z + 0.2);
    const vz = Math.sqrt(2 * G * (top - b.z)), T = vz / G + Math.sqrt((2 * (top - z)) / G);
    return { vx: (to.x - b.x) / T, vy: (to.y - b.y) / T, vz };
  }

  /**
   * A hit from the ball's spot down to the sand: as fast as asked, unless it has to
   * loop to clear the net (or the block), which is why sharp angles come off slower.
   */
  shot(from: P3, to: Vec, speed: number, clearNet: number, blockY: number | null): { v: { vx: number; vy: number; vz: number }; T: number } {
    let T = dist(from, to) / M / speed;
    const need = (planeY: number, z: number) => {
      const s = clamp((planeY - from.y) / (to.y - from.y || 1), 0.02, 0.98);
      T = Math.max(T, Math.sqrt(Math.max(0, z - from.z * (1 - s)) / (0.5 * G * s * (1 - s))));
    };
    need(NET, clearNet);
    if (blockY !== null) need(blockY, 3.4);
    return { v: { vx: (to.x - from.x) / T, vy: (to.y - from.y) / T, vz: (0.5 * G * T * T - from.z) / T }, T };
  }

  /** The other side's blocker, if he's up at the net in front of this spot. */
  blockerOn(side: Side): Athlete | null {
    const b = this.team(other(side)).find((p) => p.role === 'block')!;
    return this.attack?.blocked !== false && Math.abs(b.y - NET) < 16 && this.t >= b.downUntil ? b : null;
  }
  private get hitZ(): number { return lerp(HIT_LOW, HIT_HIGH, this.flow); }
  /** Is that blocker actually in front of the hitter? If not, he can swing freely. */
  facing(side: Side): boolean { const b = this.blockerOn(side), a = this.attack; return !!b && !!a && Math.abs(b.x - a.spot.x) < 13; }
  /** Would a hard hit on this line go into the block? */
  intoBlock(from: P3, to: Vec, b: Athlete | null, margin = 0): boolean {
    if (!b) return false;
    const s = (b.y - from.y) / (to.y - from.y || 1);
    return s > 0 && s < 1 && Math.abs(lerp(from.x, to.x, s) - b.x) < BLOCK_WIDE + margin;
  }

  // ---------- how accurate each touch is ----------

  /** Ring size (px) for the next touch: hard balls and full-stretch digs spray, sitters don't. */
  spread(kind: Touch, p: Athlete, stretch = this.stretchOf(p)): number {
    const k = this.skill[p.side].spread, v = Math.hypot(this.ball.vx, this.ball.vy) / M;
    if (kind === 'serve') return 7; // a serve just starts the rally
    if (kind === 'pass') return (6 + Math.max(0, v - 8) * 1.1 + stretch * 11) * k;
    if (kind === 'set') return (3 + stretch * 9 + (1 - this.flow) * 6) * k;
    return this.attack ? this.hitRing() : 14 * k;
  }
  /** How far off the hit can land: it tightens the longer the aim holds still. */
  hitRing(): number {
    const a = this.attack!;
    return lerp(WILD, TIGHT, clamp(a.held / SETTLE, 0, 1)) * this.skill[a.hitter.side].spread * lerp(1.25, 0.8, this.flow);
  }
  hitRingOr(r: number): number { return this.attack ? this.hitRing() : r; }
  /** How well (0..1) the defense has read where this hit is going. */
  get readOn(): number { return this.attack ? clamp((this.attack.held - READ_AFTER) / READ_OVER, 0, 1) : 0; }
  /** 0 = he's comfortably there, 1 = he only gets there with a dive. */
  stretchOf(p: Athlete): number {
    const spot = this.playSpot(p, this.used), left = Math.max(0.01, spot.t - Math.max(0, p.reactAt - this.t));
    return clamp((dist(p, spot) - REACH * 0.6) / (this.pace(p.side) * left) - 0.45, 0, 1);
  }

  setAim(s: Side, lane: Lane): Aim { return { x: LANES[lane], y: offNet(s, SET_OFF), lane }; }

  /** Where you'd be sending it if you don't aim at all. */
  defaultAim(kind: Touch): Aim {
    const p = this.chaser ?? this.blocker;
    if (kind === 'pass') return { x: MID, y: offNet(p.side, 26), lane: 1 };
    if (kind === 'set') return this.setAim(p.side, this.mate(p).x < MID ? 0 : 2);
    return { x: MID, y: offNet(other(p.side), 84), lane: 1 };
  }

  /** Where the next touch will happen, as things stand. */
  meet(): P3 {
    if (this.attack) return this.attack.spot;
    return this.chaser ? this.playSpot(this.chaser, this.used) : this.ball;
  }
  /** The flight an aim would give (for the dotted arc): where from, how it's hit, how long it takes. */
  preview(aim: Aim): { from: P3; v: { vx: number; vy: number; vz: number }; T: number; to: P3; kind: Shot['kind'] | 'arc' } {
    const from = this.meet();
    if (this.control === 'set') {
      const to = { x: aim.x, y: aim.y, z: this.hitZ }, v = this.arc(to, to.z, SET_APEX[aim.lane], from);
      return { from, v, T: dist(from, to) < 0.5 ? 1 : Math.abs(v.vx) > 1 ? (to.x - from.x) / v.vx : (to.y - from.y) / v.vy, to, kind: 'arc' };
    }
    const s = this.attack ? this.planSpike(from, aim, 'you') : { ...this.shot(from, aim, 7.5, NET_TOP + 0.4, null), kind: 'free' as const };
    return { from, v: s.v, T: s.T, to: { ...aim, z: 0 }, kind: s.kind };
  }

  // ---------- your timing ----------

  /** Seconds until the ball reaches whoever plays it next. */
  get due(): number { return this.chaser ? this.playSpot(this.chaser, this.used).t : 9; }

  /** Your tap as a pass arrives: the first one counts. Null if it wasn't for a pass. */
  tap(): Grade | null {
    if (this.grade) return null;
    if (this.control === 'pass') {
      const e = this.due;
      if (e > TOO_SOON) return null;
      return (this.grade = e <= PERFECT ? 'perfect' : e <= GOOD ? 'good' : 'early');
    }
    const late = this.t - this.passedAt; // it has just left his arms: let it count
    if (this.control !== 'set' || late > GOOD) return null;
    this.grade = late <= PERFECT ? 'perfect' : 'good';
    this.passYours(false);
    this.assign();
    return this.grade;
  }

  /** Seconds until the best moment for your blocker to jump (null if there's nothing to block). */
  get jumpIn(): number | null {
    const a = this.attack;
    return a && a.hitter.side === 'cpu' && this.blocker.jumpAt === null && this.t < a.tc ? a.tc - JUMP_LEAD - this.t : null;
  }
  /** You let go: he jumps, if their hit is near enough. */
  jumpBlock(): boolean {
    const left = this.jumpIn;
    if (left === null || left > JUMP_FROM || this.t < this.blocker.downUntil) return false;
    this.jump(this.blocker, 'block');
    return true;
  }

  // ---------- the touches ----------

  serve(to: Vec): void {
    if (this.phase !== 'serve') return;
    const s = this.server, r = this.spread('serve', s), t = scatter(to, r);
    this.ball.x = s.x; this.ball.y = s.y - back(s.side) * 3; this.ball.z = 2.6;
    this.launch(this.shot(this.ball, t, 12.5, NET_TOP + rand(0.12, 0.5), null).v);
    this.phase = 'rally';
    this.setPose(s, 'hit', 0.35);
    this.lastKind = 'serve';
    this.events.push({ type: 'touch', kind: 'serve', x: this.ball.x, y: this.ball.y, z: 2.6, side: s.side });
    this.side = s.side;
    this.last = s;
    this.touches = 3; // a serve has to go over
    this.clearAim();
    this.assign();
  }

  private playBall(p: Athlete, dive: boolean): void {
    const kind = (['pass', 'set', 'spike'] as const)[Math.min(this.used, 2)], b = this.ball;
    const mine = p.side === 'you' && !this.brain.you, aimed = mine ? this.aim : null;
    const lazy = mine && !aimed && kind !== 'pass' ? 1.35 : 1; // no aim from you: it goes up, but it's sloppier
    const stretch = dive ? 1 : kind === 'set' && b.z < 1.7 ? 0.5 : 0.1;
    const vIn = Math.hypot(b.vx, b.vy) / M, hardIn = vIn > 13;
    const care = !mine || kind !== 'pass' ? 1 : this.grade === 'perfect' ? 0 : this.grade === 'good' ? 0.6 : 1.7;
    if (kind === 'pass' && Math.random() < (vIn - 12) * (dive ? 0.07 : 0.035) * care) { this.shank(p, dive); return; }
    const r = this.spread(kind, p, stretch) * lazy;
    this.count(p);
    if (kind === 'spike') { // the third touch without a jump: just get it over
      const t = scatter(aimed ?? this.defaultAim('spike'), r * 1.3);
      this.launch(this.shot(b, t, 7.5, NET_TOP + rand(0.1, 0.8), null).v);
      this.setPose(p, dive ? 'dive' : b.z > 1.6 ? 'set' : 'bump', dive ? 0.8 : 0.3);
    } else if (kind === 'set') {
      const a = aimed ?? (this.brain[p.side] ? this.setAim(p.side, chooseSet(this, p)) : this.defaultAim('set')), t = scatter(a, r);
      this.launch(this.arc(t, this.hitZ, SET_APEX[a.lane]));
      this.setPose(p, dive ? 'dive' : b.z > 1.6 ? 'set' : 'bump', dive ? 0.8 : 0.35);
    } else {
      if (mine) { this.passedAt = this.t; this.passYours(dive); }
      else {
        this.flow = clamp(rand(0.25, 1) - (hardIn ? 0.25 : 0), 0, 1);
        const t = scatter({ ...this.defaultAim('pass'), x: rand(58, 122) }, r);
        this.leanTo(t.x);
        this.launch(this.arc(t, SET_Z, dive ? 4 : hardIn ? 4.6 : PASS_APEX));
      }
      this.setPose(p, dive ? 'dive' : 'bump', dive ? 0.8 : 0.35);
    }
    if (dive) { p.downUntil = this.t + 0.7; this.events.push({ type: 'dive', x: p.x, y: p.y, z: 0, side: p.side }); }
    this.lastKind = kind;
    this.lastHard = false;
    this.events.push({ type: 'touch', kind, x: b.x, y: b.y, z: b.z, side: p.side });
    this.clearAim();
    this.assign();
  }

  /** Their blocker cheats toward the side the pass went. */
  private leanTo(x: number): void {
    const side = x < MID - 13 ? LANES[0] + 6 : x > MID + 13 ? LANES[2] - 6 : MID;
    this.lean = Math.random() < 0.8 ? side : LANES[Math.floor(Math.random() * 3)];
  }

  /**
   * Your pass. Well timed, it floats up right by the net, the hit is higher and harder, and
   * their blocker has to guess a side. Badly timed, it's low and goes somewhere near your partner.
   */
  private passYours(dive: boolean): void {
    this.flow = this.grade === 'perfect' ? 1 : this.grade === 'good' ? 0.6 : 0.15;
    const g = this.grade, p = this.last!, clean = g === 'perfect', ok = clean || g === 'good', far = dive ? 6 : 0;
    const t = scatter({ x: lerp(p.x, MID, clean ? 0.8 : 0.6), y: offNet('you', clean ? 22 : ok ? 28 : 44) }, (clean ? 3 : ok ? 9 : 20) + far);
    t.x = clamp(t.x, COURT.l - 8, COURT.r + 8);
    t.y = Math.max(t.y, NET + 9);
    // a perfect pass could go anywhere, so he has to guess a side; off a bad one he can just stay home
    if (clean) this.lean = Math.random() < 0.5 ? LANES[0] + 6 : LANES[2] - 6; else if (ok) this.leanTo(t.x); else this.lean = MID;
    this.launch(this.arc(t, SET_Z, clean ? 5.4 : ok ? 5 : 4));
  }

  /** Too hot to handle: it flies off his arms. His partner may still run it down. */
  private shank(p: Athlete, dive: boolean): void {
    const b = this.ball, a = rand(-1.3, 1.3);
    this.count(p);
    this.launch({ vx: Math.sin(a) * rand(50, 90), vy: back(p.side) * Math.cos(a) * rand(40, 90), vz: rand(3, 6) });
    this.setPose(p, dive ? 'dive' : 'bump', dive ? 0.8 : 0.35);
    if (dive) p.downUntil = this.t + 0.7;
    this.lastKind = 'pass';
    this.lastHard = false;
    this.events.push({ type: 'touch', kind: 'pass', x: b.x, y: b.y, z: b.z, side: p.side });
    this.clearAim();
    this.assign();
  }

  /** The hit you'd get by letting go now: hard into open sand, or looped over the block. */
  planSpike(from: P3, to: Vec, side: Side, force?: 'hard' | 'over'): Shot {
    const b = this.blockerOn(side);
    if (b && (force ? force === 'over' : this.intoBlock(from, to, b))) return { ...this.shot(from, to, 9, NET_TOP + 0.2, b.y), kind: 'over' };
    return { ...this.shot(from, to, HIT_SPEED * this.skill[side].power * lerp(0.72, 1.14, this.flow) * (this.facing(side) ? 1 : OPEN_NET), NET_TOP + 0.13, null), kind: 'hard' };
  }

  private swing(a: Attack): void {
    const p = a.hitter, b = this.ball, mine = p.side === 'you' && !this.brain.you, from = { x: b.x, y: b.y, z: b.z };
    this.alone = !this.facing(p.side);
    const r = this.hitRing(), read = this.readOn, to = mine ? this.aim : (a.choice ??= chooseAttack(this, a)).to;
    let label = 'FREE BALL';
    this.count(p);
    if (!to) this.launch(this.shot(from, scatter(this.defaultAim('spike'), 14), 7.5, NET_TOP + 0.4, null).v);
    else {
      const kind = this.planSpike(from, to, p.side, a.choice?.kind).kind as 'hard' | 'over', t = scatter(to, r);
      this.launch(this.planSpike(from, t, p.side, kind).v);
      if (p.side === 'you') this.habits = [...this.habits, t].slice(-5);
      label = kind === 'over' ? 'OVER THE BLOCK' : shotName(from, to, p.side);
      this.lastHard = kind === 'hard';
    }
    this.lastKind = 'spike';
    this.setPose(p, 'hit', 0.3);
    this.events.push({ type: 'spike', ...from, side: p.side, label, read });
    this.lastLabel = label;
    this.attack = null;
    this.clearAim();
    this.assign();
  }

  /** Follows what the hitter is showing, and for how long. */
  private showAim(dt: number): void {
    const a = this.attack;
    if (!a) return;
    const mine = a.hitter.side === 'you' && !this.brain.you, left = a.tc - this.t;
    if (!mine) {
      if (!a.choice && left < CPU_SHOWS) a.choice = chooseAttack(this, a);
      if (a.choice && !a.faked && left < 0.32) { a.faked = true; const me = this.skill[a.hitter.side], shut = a.choice.kind === 'hard' && this.intoBlock(a.spot, a.choice.to, this.blockerOn(a.hitter.side)); if (Math.random() < (shut ? me.sees : me.fakes)) a.choice = chooseAttack(this, a); }
    }
    a.aim = mine ? this.aim : a.choice?.to ?? null;
    if (!a.aim) { a.anchor = null; a.held = 0; return; }
    if (!a.anchor || dist(a.anchor, a.aim) > NEW_AIM) { a.anchor = { x: a.aim.x, y: a.aim.y }; a.held = 0; }
    if (!(mine && this.released)) a.held += dt; // let go and it's locked: no tighter, but nothing more to read
  }
  private lastLabel = '';
  private alone = false; // that hit had no blocker in front of it

  private count(p: Athlete): void {
    this.touches = this.used + 1;
    this.side = p.side;
    this.last = p;
    this.blocked = this.netted = this.wentWide = false;
  }

  /** Is this flight going over? One that would only drop into the net still belongs to whoever hit it. */
  private clearsNet(): boolean {
    const b = this.ball, end = this.timeTo(0) ?? 0;
    if (sideOf(this.at(end).y) === this.side) return false;
    if (sideOf(b.y) !== this.side) return true; // already there
    return this.at((NET - b.y) / b.vy).z >= NET_TOP;
  }

  /** The ball has a new flight: who plays it next? */
  private assign(): void {
    const cross = this.clearsNet(), to = cross ? other(this.side) : this.side;
    this.attack = null;
    if (cross) { this.shift = this.slid = 0; this.grade = null; this.flow = 0.5; }
    if (!cross && this.touches >= 3) { this.chaser = null; return; }
    const can = this.team(to).filter((p) => cross || p !== this.last);
    for (const p of this.team(to)) p.reactAt = this.t + (cross ? (this.lastKind === 'spike' ? this.skill[to].react + (p.role === 'block' ? TURN : this.alone ? ALONE : 0) : this.skill[to].react * 0.6) : 0.05);
    const slack = (p: Athlete) => { const s = this.playSpot(p, cross ? 0 : this.touches); return s.t - Math.max(0, p.downUntil - this.t) - Math.max(0, p.jumpAt !== null ? 0.4 : 0) - this.runTime(p, dist(p, s), this.pace(to)); };
    this.chaser = can.length < 2 ? can[0] : slack(can[0]) > slack(can[1]) ? can[0] : can[1];
    if (!cross && this.touches === 2) { // it's been set: line up the attack
      const tc = this.timeTo(this.hitZ);
      if (tc !== null && this.ball.vz > 0) this.attack = { hitter: this.chaser, tc: this.t + tc, setAt: this.t, spot: this.at(tc), jumped: false, blocked: (this.chaser.side === 'cpu' && !this.brain.you) || Math.random() < this.skill[other(this.chaser.side)].jumps, aim: null, anchor: null, held: 0, choice: null, faked: false };
    }
  }

  /** Running speed, px/s. Sand wears everyone down: long rallies slow both sides, so they end. */
  pace(s: Side): number { return this.skill[s].speed * M * clamp(1 - 0.045 * (this.crossings - 4), 0.6, 1); }

  /** Seconds to cover a distance from the speed he's at now. */
  private runTime(p: Athlete, d: number, v: number): number {
    const a = ACCEL * M, ramp = (v * v - p.v * p.v) / (2 * a);
    return d < ramp ? (Math.sqrt(p.v * p.v + 2 * a * d) - p.v) / a : (v - p.v) / a + (d - ramp) / v;
  }

  /** The best place for this player to meet the ball, and how soon (s) it gets there. */
  private playSpot(p: Athlete, used: number): P3 & { t: number } {
    const end = this.timeTo(0) ?? 0, v = this.pace(p.side), wait = Math.max(0, p.reactAt - this.t, p.downUntil - this.t);
    let best: (P3 & { t: number }) | null = null, bestSlack = -Infinity;
    for (const z of used === 0 ? [0.95, 0.75, 0.5, 0.25, 0.1] : [SET_Z - 0.1, 1.9, 1.4, 0.9, 0.5, 0.15]) {
      const t = this.timeTo(z);
      if (t === null) continue;
      const q = this.at(t), slack = t - wait - this.runTime(p, Math.max(0, dist(p, q) - 3), v);
      if (slack > 0.04) return { ...q, t };
      if (slack > bestSlack) { bestSlack = slack; best = { ...q, t }; }
    }
    return best ?? { ...this.at(end), t: end };
  }

  // ---------- stepping ----------

  update(dt: number): void {
    const n = Math.max(1, Math.ceil(dt / (1 / 240)));
    for (let i = 0; i < n; i++) this.step(dt / n);
  }

  private slide(dt: number): void { this.slid += clamp(this.shift - this.slid, -SLIDE * dt, SLIDE * dt); }
  /** Moves only your blocker's shuffle, while the coach has everything else stopped. */
  slideNow(dt: number): void {
    this.slide(dt);
    if (this.attack && this.blocker.jumpAt === null) this.blocker.x += clamp(this.attack.spot.x + this.slid - this.blocker.x, -60 * dt, 60 * dt);
  }

  private step(dt: number): void {
    this.t += dt;
    this.slide(dt);
    if (this.phase === 'rally') this.showAim(dt);
    for (const p of this.players) this.movePlayer(p, dt);
    if (this.phase === 'serve') {
      this.holdBall();
      if (this.t >= this.serveAt) this.serve(chooseServe(this));
      return;
    }
    if (this.phase === 'dead') { this.bounce(dt); return; }

    const b = this.ball, y0 = b.y, x0 = b.x;
    b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt - 0.5 * G * dt * dt; b.vz -= G * dt;
    const stuffed = this.checkBlock(y0); // (a stuffed ball is put back on the hitter's side: that's no net fault)
    if (!stuffed && (y0 - NET) * (b.y - NET) <= 0 && y0 !== b.y) this.crossNet(x0, y0);
    this.checkTouch();
    if (this.phase === 'rally' && b.z <= 0) this.land();
  }

  private crossNet(x0: number, y0: number): void {
    const b = this.ball, from = sideOf(y0);
    if (b.z < NET_TOP && x0 > COURT.l - 5 && x0 < COURT.r + 5) { // into the net: it drops, and can still be played
      b.y = NET + back(from) * 2.5; b.vy *= -0.1; b.vx *= 0.3; b.vz = Math.min(b.vz, 0) * 0.3;
      this.netted = true;
      this.events.push({ type: 'net', x: b.x, y: b.y, z: b.z, side: from });
      this.assign();
      return;
    }
    if (b.x < COURT.l - 2 || b.x > COURT.r + 2) this.wentWide = true;
    this.crossings++;
  }

  private checkBlock(y0: number): boolean {
    const b = this.ball;
    if (this.lastKind !== 'spike' || this.blocked) return false;
    const p = this.team(other(this.side)).find((q) => q.role === 'block')!;
    if (p.z < 0.25 || (y0 - p.y) * (b.y - p.y) > 0 || Math.abs(b.x - p.x) > BLOCK_WIDE + FINGERS || b.z > 2.42 + p.z || b.z < 2) return false;
    const edge = Math.abs(b.x - p.x) > BLOCK_WIDE, high = clamp(p.z / JUMP_H, 0, 1); // best at the top of his jump
    this.blocked = true;
    this.events.push({ type: 'block', x: b.x, y: b.y, z: b.z, side: p.side });
    if (Math.random() < lerp(0.08, 0.55, high) * (edge ? 0.4 : 1)) { // stuffed: straight back down on the hitter's side
      b.vy *= -rand(0.35, 0.6); b.vx = b.vx * 0.4 + rand(-25, 25); b.vz = -rand(1, 4);
      b.y = NET + back(this.side) * 3;
      this.side = p.side; this.touches = 3; this.last = p;
    } else { // a piece of it: up and slower, and that's their first touch
      b.vx = b.vx * 0.5 + rand(-20, 20); b.vy *= rand(0.25, 0.5); b.vz = rand(4, 6);
      this.side = p.side; this.touches = 1; this.last = null;
    }
    this.clearAim();
    this.assign();
    return true;
  }

  private checkTouch(): void {
    const p = this.chaser, b = this.ball, a = this.attack;
    if (!p || this.t < p.downUntil) return;
    if (a?.jumped) {
      if (this.t >= a.tc) this.swing(a); // it goes at the top of the jump
      return;
    }
    if (a && this.t < a.tc + 0.05) return; // he's still coming in to hit it
    if (sideOf(b.y) !== p.side || this.t < p.reactAt) return;
    const d = dist(p, b), high = this.used === 0 ? DIG_Z : SET_Z;
    if (b.vz < 0 && b.z <= high && d <= REACH) this.playBall(p, false);
    else if (b.z <= 0.4 && b.vz < 0 && d <= DIVE) { // full stretch
      p.flip = b.x < p.x;
      p.slide = { x: lerp(p.x, b.x, 0.7), y: lerp(p.y, b.y, 0.7) };
      this.playBall(p, true);
    }
  }

  private land(): void {
    const b = this.ball, on = sideOf(b.y), ball = 2;
    const inside = b.x > COURT.l - ball && b.x < COURT.r + ball && b.y > COURT.t - ball && b.y < COURT.b + ball;
    const good = inside && !(this.wentWide && on !== this.side);
    const winner = good ? other(on) : other(this.side), k = this.lastKind;
    let title = 'POINT', detail = '';
    if (good && on !== this.side) { // it hit their sand
      if (this.lastKind === 'serve') { title = 'ACE!'; detail = 'NOBODY TOUCHED THE SERVE'; }
      else if (this.blocked) { title = 'BLOCK!'; detail = 'RIGHT BACK DOWN'; }
      else if (k === 'spike') { title = 'KILL!'; detail = this.lastLabel; }
      else { title = 'DOWN!'; detail = 'IT DROPS IN'; }
    } else if (this.netted) { title = 'NET!'; detail = k === 'serve' ? 'THE SERVE DIDN\'T CLEAR' : 'INTO THE TAPE'; }
    else if (!good && this.blocked) { title = 'OFF THE BLOCK!'; detail = 'LAST TOUCHED BY THE BLOCKER'; }
    else if (!good) { title = 'OUT!'; detail = k === 'serve' ? 'THE SERVE' : k === 'pass' ? 'THE PASS GOT AWAY' : k === 'set' ? 'THE SET GOT AWAY' : 'THE HIT'; }
    else { title = 'DROPPED!'; detail = k === 'pass' ? 'NOBODY GOT TO THE PASS' : k === 'set' ? 'NOBODY GOT TO THE SET' : 'IT NEVER WENT OVER'; }
    this.result = { winner, title, detail };
    this.phase = 'dead';
    b.z = 0;
    this.events.push({ type: 'land', x: b.x, y: b.y, z: 0, side: on, hard: this.lastHard });
    b.vz = this.lastHard ? 2.4 : 1.8; b.vx *= 0.25; b.vy *= 0.25;
    this.chaser = null;
    this.attack = null;
    this.clearAim();
    for (const p of this.players) if (this.t >= p.downUntil) this.setPose(p, p.side === winner ? 'cheer' : 'ready', 9);
  }

  private bounce(dt: number): void {
    const b = this.ball;
    b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt; b.vz -= G * dt;
    if (b.z < 0) { b.z = 0; b.vz = Math.abs(b.vz) > 0.7 ? -b.vz * 0.4 : 0; b.vx *= 0.5; b.vy *= 0.5; }
  }

  // ---------- players ----------

  private setPose(p: Athlete, pose: string, secs: number): void { p.pose = pose; p.poseUntil = this.t + secs; }

  private movePlayer(p: Athlete, dt: number): void {
    const x0 = p.x, y0 = p.y;
    if (p.jumpAt !== null) { // in the air
      const s = (this.t - p.jumpAt) / (JUMP_UP * 2);
      p.z = s >= 1 ? 0 : 4 * JUMP_H * s * (1 - s);
      if (s >= 1) p.jumpAt = null;
      else {
        const a = this.attack;
        if (a && a.hitter === p) this.runTo(p, { x: a.spot.x, y: a.spot.y + back(p.side) * 4 }, 22, dt); // drifts into the ball
        p.moving = false;
        return;
      }
    }
    if (this.t < p.downUntil) {
      p.moving = false; p.v = 0;
      if (p.slide) { p.x = lerp(p.x, p.slide.x, Math.min(1, dt * 14)); p.y = lerp(p.y, p.slide.y, Math.min(1, dt * 14)); }
      return;
    }
    p.slide = null;
    if (this.phase === 'serve') { p.moving = false; return; }
    if (this.phase === 'dead') { p.moving = false; if (p.pose === 'cheer') p.z = Math.abs(Math.sin(this.t * 7 + p.x)) * 0.3; return; }
    const v = this.pace(p.side);
    if (this.t < p.reactAt && p === this.chaser) { p.moving = false; p.v = 0; return; }
    const goal = this.goalFor(p, v);
    p.v = goal && dist(p, goal) > 1 ? Math.min(goal.v ?? v, p.v + ACCEL * M * dt) : 0;
    if (goal) this.runTo(p, goal, p.v, dt);
    const d = Math.hypot(p.x - x0, p.y - y0);
    p.run += d;
    p.moving = d > v * dt * 0.25;
  }

  private runTo(p: Athlete, to: Vec, v: number, dt: number): void {
    const d = dist(p, to), step = Math.min(d, v * dt);
    if (d < 0.5) return;
    p.x += ((to.x - p.x) / d) * step;
    p.y += ((to.y - p.y) / d) * step;
    const n = (p.y - NET) * back(p.side); // stay on your own side
    if (n < 5) p.y = offNet(p.side, 5);
  }

  private jump(p: Athlete, pose: string): void { p.jumpAt = this.t; this.setPose(p, pose, JUMP_UP * 2); }

  private goalFor(p: Athlete, v: number): (Vec & { v?: number }) | null {
    const s = p.side, a = this.attack, ours = this.chaser?.side === s;
    if (p === this.chaser) {
      if (a && a.hitter === p && this.t < a.tc) return this.approach(p, a, v);
      return this.playSpot(p, this.used);
    }
    if (ours) {
      if (this.used === 2) return { x: lerp(p.x, MID, 0.4), y: offNet(s, 52) }; // the setter covers behind the hitter
      // the passer gets ready to hit from anywhere along the net; anyone else backs up the play
      return this.used === 1 ? { x: lerp(p.x, MID, 0.6), y: offNet(s, 48) } : { x: p.x < MID ? 54 : 126, y: offNet(s, 60) };
    }
    if (!this.chaser) return null;
    return p.role === 'block' ? this.blockGoal(p) : this.digGoal(p);
  }

  /** The hitter waits back, then runs in and jumps so he meets the ball at the top. */
  private approach(p: Athlete, a: Attack, v: number): Vec {
    const off = { x: a.spot.x, y: a.spot.y + back(p.side) * 12 }, wait = { x: a.spot.x, y: a.spot.y + back(p.side) * 40 };
    const left = a.tc - JUMP_UP - this.t;
    if (left <= 0 && !a.jumped) {
      if (dist(p, off) < 17) { a.jumped = true; this.jump(p, 'cock'); }
      else this.attack = null; // too late to jump: he'll play it from the sand
      return off;
    }
    return left > this.runTime(p, dist(p, off), v) + 0.12 ? wait : off;
  }

  private blockGoal(p: Athlete): Vec & { v?: number } {
    const s = p.side, a = this.attack, late = this.skill[s].block + lerp(-0.2, 0.2, this.flow); // a good pass holds the blocker a moment longer
    if (s === 'you' && !this.brain.you && a) return { x: clamp(a.spot.x + this.slid, COURT.l, COURT.r), y: offNet(s, 6) }; // he finds the hitter; you pick the side
    if (a && this.used === 2 && a.blocked) {
      if (a.jumped && p.jumpAt === null && this.t >= a.tc - JUMP_UP + 0.04 && this.t < a.tc && Math.abs(p.x - a.spot.x) < 24) this.jump(p, 'block');
      const seen = this.t > a.setAt + this.skill[s].react + late;
      return { x: seen ? a.spot.x : p.x, y: offNet(s, 6), v: this.pace(s) * 0.42 }; // shuffling along the net: two lanes is too far, one is a race
    }
    if (this.used === 2) return { x: p.x, y: offNet(s, 34) }; // not going up: drop off the net
    return { x: this.used === 1 ? this.lean : MID, y: offNet(s, 9) };
  }

  private digGoal(p: Athlete): (Vec & { v?: number }) | null {
    const s = p.side, a = this.attack, you = s === 'you' && !this.brain.you;
    let { x, y } = a ? this.cover(a) : { x: MID + (MID - (this.used ? this.mate(this.chaser!).x : MID)) * 0.38, y: offNet(s, 68) };
    if (s === 'cpu' && this.habits.length >= 3) { // leaning toward your favourite spots
      x = lerp(x, this.habits.reduce((n, h) => n + h.x, 0) / this.habits.length, 0.25);
      y = lerp(y, this.habits.reduce((n, h) => n + h.y, 0) / this.habits.length, 0.25);
    }
    const shown = a?.aim, read = this.readOn * (you ? 0.3 : this.skill[s].reads); // he's seen where it's going
    return shown ? { x: lerp(x, shown.x, read), y: lerp(y, shown.y, read) } : { x, y };
  }

  /** The defender takes the sand his blocker leaves open, or the middle if nobody's up. */
  cover(a: Attack): Vec {
    const s = other(a.hitter.side), y = offNet(s, 68), b = this.team(s).find((q) => q.role === 'block')!;
    if (!this.facing(a.hitter.side)) return { x: MID + (MID - a.spot.x) * 0.2, y };
    const k = (y - a.spot.y) / (b.y - a.spot.y || 1), l = a.spot.x + (b.x - BLOCK_WIDE - a.spot.x) * k, r = a.spot.x + (b.x + BLOCK_WIDE - a.spot.x) * k;
    const left = clamp(l - COURT.l, 0, 108), right = clamp(COURT.r - r, 0, 108), n = left + right || 1;
    // toward the bigger gap; with a gap each side he has to stay home
    return { x: MID + ((left > right ? COURT.l + left / 2 : COURT.r - right / 2) - MID) * (Math.abs(left - right) / n) * 0.75, y };
  }
}

/** What a hard hit is called, from where it was hit and where it's going. */
export function shotName(from: P3, to: Vec, side: Side): string {
  const across = Math.abs(to.x - from.x), deep = Math.abs(to.y - NET);
  if (across > 45 && deep < 62) return 'CUT SHOT';
  if (across > 26) return 'CROSS COURT';
  return Math.min(from.x - COURT.l, COURT.r - from.x) < 40 ? 'DOWN THE LINE' : side === 'you' || deep > 70 ? 'DEEP' : 'STRAIGHT DOWN';
}
