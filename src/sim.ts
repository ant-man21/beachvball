// The rally. No drawing or DOM here, so scripts/balance.ts can play thousands of them.
//
// The ball is real physics: every hit works out a launch that comes down where it
// was aimed. Players run to it on their own. What you (or the CPU) decide is where
// each touch goes, and where your defender stands while they attack.
import { COURT, G, M, MID, NET, NET_TOP } from './config.ts';
import { type AttackChoice, chooseAttack, chooseServe, chooseSet } from './cpu.ts';
import { LEVELS, type Skill } from './skill.ts';
import { type Vec, clamp, dist, lerp, rand } from './util.ts';

export type Side = 'you' | 'cpu';
export type P3 = { x: number; y: number; z: number };
/** What the next drag does. 'move' = steer your defender while they have the ball. */
export type Control = 'serve' | 'pass' | 'set' | 'spike' | 'move' | 'none';
export type Phase = 'serve' | 'rally' | 'dead';

export const other = (s: Side): Side => (s === 'you' ? 'cpu' : 'you');
/** +1 or -1: the way from the net back to this side's baseline. */
export const back = (s: Side) => (s === 'you' ? 1 : -1);
/** y of a spot this far (px) off the net on a side. */
export const offNet = (s: Side, d: number) => NET + back(s) * d;
export const sideOf = (y: number): Side => (y > NET ? 'you' : 'cpu');

// Reaches, in px on the sand
const REACH = 9;
const DIVE = 18;
export const BLOCK_WIDE = 4.8; // what the block clearly covers (the shaded sand)
const FINGERS = 2.6; // and a little more each side that it might get a hand to
const ACCEL = 20; // m/s²: sand is slow to get going in
// Contact heights, in metres
const DIG_Z = 1.1;
const SET_Z = 2.35;
const PASS_APEX = 5;
export const SET_LOW = 3.7, SET_HIGH = 6.2; // how high the top of a set can be
const setApex = (lift: number) => lerp(SET_LOW, SET_HIGH, lift);
const HIT_Z = 3.0;
const JUMP_UP = 0.33; // seconds from take-off to the top
const JUMP_H = 0.8;
/** A spike let go this close (s) to the ball's best moment is PERFECT. */
export const PERFECT = 0.06;
const LATE = 0.13; // he can't wait any longer than this after it
export const SPIKE_WINDOW = 0.24; // time slows this long before the hit

export interface Athlete {
  id: string; side: Side; role: 'dig' | 'block';
  x: number; y: number; z: number;
  reactAt: number; // sim time he starts moving to the ball
  jumpAt: number | null;
  downUntil: number; // on the sand after a dive
  pose: string; poseUntil: number;
  run: number; // distance run, for the stride
  moving: boolean;
  flip: boolean; // diving to his left
  v: number; // how fast he's going, px/s
}

export interface Ball extends P3 { vx: number; vy: number; vz: number }

/** Where and when the ball can be hit after the set. */
export interface Attack { hitter: Athlete; tc: number; spot: P3; jumped: boolean; blocked: boolean; choice: AttackChoice | null }

/** Your drag, in world terms. lift: how high a set goes, 0..1. */
export interface Aim { x: number; y: number; lift: number }

export interface Shot { v: { vx: number; vy: number; vz: number }; T: number; kind: 'hard' | 'over' | 'free' }

export type SimEvent =
  | { type: 'touch'; kind: Control; x: number; y: number; z: number; side: Side }
  | { type: 'spike'; x: number; y: number; z: number; side: Side; perfect: boolean; label: string }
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
  skill: Record<Side, Skill> = { you: LEVELS.pro, cpu: LEVELS.pro };
  /** The computer plays this side's decisions (always the CPU's; yours in tests). */
  brain: Record<Side, boolean> = { you: false, cpu: true };
  /** Your aim right now, or null. released = you've let go: it's locked in. */
  aim: Aim | null = null;
  released = false;
  releasedAt = 0;
  /** Your thumb while they have the ball: direction times strength (0..1). */
  move: Vec | null = null;
  private held: Vec | null = null; // where you parked your defender
  private wentWide = false; // crossed the net outside the antennas
  private lastKind: Control = 'serve';
  private lastHard = false;
  private blocked = false;
  private netted = false;
  private serveAt = 0;
  /** Where your last few attacks went: their defender starts leaning that way. */
  habits: Vec[] = [];

  // ---------- setup ----------

  start(serving: Side, serverIdx: number): void {
    const mk = (id: string, side: Side, role: 'dig' | 'block', x: number, d: number): Athlete => ({
      id, side, role, x, y: offNet(side, d), z: 0, reactAt: 0, jumpAt: null, downUntil: 0, pose: 'ready', poseUntil: 0, run: 0, moving: false, flip: false, v: 0,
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
    this.held = this.move = null;
    this.clearAim();
    this.serveAt = 1.1;
    this.holdBall();
  }

  team(s: Side): Athlete[] { return this.players.filter((p) => p.side === s); }
  mate(p: Athlete): Athlete { return this.players.find((q) => q.side === p.side && q !== p)!; }
  clearAim(): void { this.aim = null; this.released = false; }
  /** Your defender: the one your thumb moves while they have the ball. */
  get defender(): Athlete { return this.players[0]; }

  private holdBall(): void {
    const s = this.server, b = this.ball;
    b.x = s.x + 4; b.y = s.y; b.z = 1.2; b.vx = b.vy = b.vz = 0;
  }

  // ---------- who's in control ----------

  /** How many touches the side playing it next has used. */
  get used(): number { return this.chaser && this.chaser.side === this.side ? this.touches : 0; }

  /** What your drag does right now. */
  get control(): Control {
    if (this.phase === 'serve') return this.serving === 'you' ? 'serve' : 'none';
    if (this.phase === 'dead') return 'none';
    if (this.chaser?.side === 'you') return (['pass', 'set', 'spike'] as const)[Math.min(this.used, 2)];
    return 'move';
  }
  /** Which of your players that is. */
  get active(): Athlete | null {
    const c = this.control;
    return c === 'serve' ? this.server : c === 'move' ? this.defender : c === 'none' ? null : this.chaser;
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
  /** Would a hard hit on this line go into the block? */
  intoBlock(from: P3, to: Vec, b: Athlete | null, margin = 0): boolean {
    if (!b) return false;
    const s = (b.y - from.y) / (to.y - from.y || 1);
    return s > 0 && s < 1 && Math.abs(lerp(from.x, to.x, s) - b.x) < BLOCK_WIDE + margin;
  }

  // ---------- how accurate each touch is ----------

  /** Ring size (px) for the next touch: hard balls and full-stretch digs spray, sitters don't. */
  spread(kind: Control, p: Athlete, stretch = this.stretchOf(p)): number {
    const k = this.skill[p.side].spread, v = Math.hypot(this.ball.vx, this.ball.vy) / M;
    if (kind === 'serve') return 11 * k;
    if (kind === 'pass') return (6 + Math.max(0, v - 8) * 1.1 + stretch * 11) * k;
    if (kind === 'set') return (3 + stretch * 9) * k;
    return 8 * k;
  }
  /** 0 = he's comfortably there, 1 = he only gets there with a dive. */
  stretchOf(p: Athlete): number {
    const spot = this.playSpot(p, this.used), left = Math.max(0.01, spot.t - Math.max(0, p.reactAt - this.t));
    return clamp((dist(p, spot) - REACH * 0.6) / (this.pace(p.side) * left) - 0.45, 0, 1);
  }

  /** Where you'd be sending it if you don't aim at all. */
  defaultAim(kind: Control): Aim {
    const p = this.chaser ?? this.defender;
    if (kind === 'serve') return { x: MID, y: offNet('cpu', 70), lift: 0 };
    if (kind === 'pass') return { x: lerp(p.x, MID, 0.6), y: offNet(p.side, 24), lift: 0 };
    if (kind === 'set') return { x: clamp(this.mate(p).x, 48, 132), y: offNet(p.side, 13), lift: 0.6 };
    return { x: MID, y: offNet(other(p.side), 84), lift: 0 };
  }

  /** Where the next touch will happen, as things stand. */
  meet(): P3 {
    if (this.phase === 'serve') return { x: this.server.x, y: this.server.y, z: 2.6 };
    if (this.attack) return this.attack.spot;
    return this.chaser ? this.playSpot(this.chaser, this.used) : this.ball;
  }
  /** The flight an aim would give (for the dotted arc): where from, how it's hit, how long it takes. */
  preview(aim: Aim): { from: P3; v: { vx: number; vy: number; vz: number }; T: number; to: P3; kind: Shot['kind'] | 'arc' } {
    const from = this.meet(), k = this.control;
    if (k === 'pass' || k === 'set') {
      const to = { x: aim.x, y: k === 'set' ? offNet('you', 13) : aim.y, z: k === 'set' ? HIT_Z : SET_Z };
      const v = this.arc(to, to.z, k === 'set' ? setApex(aim.lift) : PASS_APEX, from);
      return { from, v, T: dist(from, to) < 0.5 ? 1 : v.vx ? (to.x - from.x) / v.vx : (to.y - from.y) / v.vy, to, kind: 'arc' };
    }
    const s = k === 'serve' ? { ...this.shot(from, aim, 12.5, NET_TOP + 0.3, null), kind: 'free' as const } : this.attack ? this.planSpike(from, aim, 'you', 0.55) : { ...this.shot(from, aim, 7.5, NET_TOP + 0.4, null), kind: 'free' as const };
    return { from, v: s.v, T: s.T, to: { ...aim, z: 0 }, kind: s.kind };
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
    const lazy = mine && !aimed ? 1.35 : 1; // no aim from you: it goes up, but it's sloppier
    const stretch = dive ? 1 : kind === 'set' && b.z < 1.7 ? 0.5 : 0.1;
    const vIn = Math.hypot(b.vx, b.vy) / M, hardIn = vIn > 13;
    if (kind === 'pass' && Math.random() < (vIn - 12) * (dive ? 0.07 : 0.035)) { this.shank(p, dive); return; }
    const r = this.spread(kind, p, stretch) * lazy;
    this.count(p);
    if (kind === 'spike') { // the third touch without a jump: just get it over
      const t = scatter(aimed ?? this.defaultAim('spike'), r * 1.3);
      this.launch(this.shot(b, t, 7.5, NET_TOP + rand(0.1, 0.8), null).v);
      this.setPose(p, dive ? 'dive' : b.z > 1.6 ? 'set' : 'bump', dive ? 0.8 : 0.3);
    } else if (kind === 'set') {
      const a = aimed ?? (this.brain[p.side] ? chooseSet(this, p) : this.defaultAim('set')), t = scatter({ x: a.x, y: offNet(p.side, 13) }, r);
      this.launch(this.arc(t, HIT_Z, setApex(a.lift)));
      this.setPose(p, dive ? 'dive' : b.z > 1.6 ? 'set' : 'bump', dive ? 0.8 : 0.35);
    } else {
      const a = aimed ?? this.defaultAim('pass'), t = scatter(a, r);
      this.launch(this.arc(t, SET_Z, dive ? 4 : hardIn ? 4.6 : PASS_APEX));
      this.setPose(p, dive ? 'dive' : 'bump', dive ? 0.8 : 0.35);
    }
    if (dive) { p.downUntil = this.t + 0.7; this.events.push({ type: 'dive', x: p.x, y: p.y, z: 0, side: p.side }); }
    this.lastKind = kind;
    this.lastHard = false;
    this.events.push({ type: 'touch', kind, x: b.x, y: b.y, z: b.z, side: p.side });
    this.clearAim();
    this.assign();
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
  planSpike(from: P3, to: Vec, side: Side, quality: number, force?: 'hard' | 'over'): Shot {
    const b = this.blockerOn(side);
    if (b && (force ? force === 'over' : this.intoBlock(from, to, b))) return { ...this.shot(from, to, 9, NET_TOP + 0.2, b.y), kind: 'over' };
    return { ...this.shot(from, to, lerp(13.5, 20, quality) * this.skill[side].power, NET_TOP + 0.13, null), kind: 'hard' };
  }

  private swing(a: Attack): void {
    const p = a.hitter, b = this.ball, mine = p.side === 'you' && !this.brain.you, off = this.releasedAt - a.tc;
    const perfect = mine ? this.released && Math.abs(off) <= PERFECT : Math.random() < 0.3;
    const late = mine && !!this.aim && this.t > a.tc + PERFECT + 0.01;
    this.count(p);
    const from = { x: b.x, y: b.y, z: b.z };
    let label = 'FREE BALL';
    if (mine && !this.aim) this.launch(this.shot(from, scatter(this.defaultAim('spike'), 10), 7.5, NET_TOP + 0.4, null).v);
    else {
      const to = mine ? this.aim! : (a.choice ??= chooseAttack(this, a)).to;
      const quality = perfect ? 1 : late ? 0.15 : 0.55;
      const plan = this.planSpike(from, to, p.side, quality, mine ? undefined : a.choice!.kind);
      const r = (perfect ? 4.5 : late ? 11 : 8) * this.skill[p.side].spread * (plan.kind === 'over' ? 0.9 : 1);
      const t = scatter(to, r);
      // letting it drop costs height: some of those catch the tape
      const s = plan.kind === 'over' ? this.shot(from, t, 9, NET_TOP + 0.2, this.blockerOn(p.side)!.y) : this.shot(from, t, lerp(13.5, 20, quality) * this.skill[p.side].power, NET_TOP + 0.13 - (late ? rand(0, 0.22) : 0), null);
      this.launch(s.v);
      if (p.side === 'you') this.habits = [...this.habits, t].slice(-5);
      label = plan.kind === 'over' ? 'OVER THE BLOCK' : shotName(from, to, p.side);
      this.lastHard = plan.kind === 'hard';
    }
    this.lastKind = 'spike';
    this.lastLate = late;
    this.setPose(p, 'hit', 0.3);
    this.events.push({ type: 'spike', ...from, side: p.side, perfect, label });
    this.lastLabel = label;
    this.attack = null;
    this.clearAim();
    this.assign();
  }
  private lastLabel = '';
  private lastLate = false;

  private count(p: Athlete): void {
    this.touches = this.used + 1;
    this.side = p.side;
    this.last = p;
    this.blocked = this.netted = this.wentWide = false;
  }

  /** The ball has a new flight: who plays it next? */
  private assign(): void {
    const land = this.at(this.timeTo(0) ?? 0), to = sideOf(land.y), cross = to !== this.side;
    this.attack = null;
    this.held = cross && to === 'cpu' ? null : this.held;
    if (!cross && this.touches >= 3) { this.chaser = null; return; }
    const can = this.team(to).filter((p) => cross || p !== this.last);
    for (const p of this.team(to)) p.reactAt = this.t + (cross ? this.skill[to].react * (this.lastKind === 'spike' ? 1 : 0.6) : 0.05);
    const slack = (p: Athlete) => { const s = this.playSpot(p, cross ? 0 : this.touches); return s.t - Math.max(0, p.downUntil - this.t) - Math.max(0, p.jumpAt !== null ? 0.4 : 0) - this.runTime(p, dist(p, s), this.pace(to)); };
    this.chaser = can.length < 2 ? can[0] : slack(can[0]) > slack(can[1]) ? can[0] : can[1];
    if (!cross && this.touches === 2) { // it's been set: line up the attack
      const tc = this.timeTo(HIT_Z);
      if (tc !== null && this.ball.vz > 0) this.attack = { hitter: this.chaser, tc: this.t + tc, spot: this.at(tc), jumped: false, blocked: Math.random() < this.skill[other(this.chaser.side)].jumps, choice: null };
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

  private step(dt: number): void {
    this.t += dt;
    for (const p of this.players) this.movePlayer(p, dt);
    if (this.phase === 'serve') {
      this.holdBall();
      if (this.brain[this.serving] && this.t >= this.serveAt) this.serve(chooseServe(this));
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
    const edge = Math.abs(b.x - p.x) > BLOCK_WIDE;
    this.blocked = true;
    this.events.push({ type: 'block', x: b.x, y: b.y, z: b.z, side: p.side });
    if (Math.random() < (edge ? 0.35 : 0.75)) { // stuffed: straight back down on the hitter's side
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
      const mine = p.side === 'you' && !this.brain.you;
      const when = !mine || !this.aim ? a.tc : this.released ? Math.max(a.tc - PERFECT, Math.min(this.releasedAt, a.tc)) : a.tc + LATE;
      if (this.t >= when || (mine && this.released && this.t >= a.tc)) this.swing(a);
      return;
    }
    if (a && this.t < a.tc + 0.05) return; // he's still coming in to hit it
    if (sideOf(b.y) !== p.side || this.t < p.reactAt) return;
    const d = dist(p, b), high = this.used === 0 ? DIG_Z : SET_Z;
    if (b.vz < 0 && b.z <= high && d <= REACH) this.playBall(p, false);
    else if (b.z <= 0.4 && b.vz < 0 && d <= DIVE) { // full stretch
      p.flip = b.x < p.x;
      p.x = lerp(p.x, b.x, 0.6); p.y = lerp(p.y, b.y, 0.6);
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
    } else if (this.netted) { title = 'NET!'; detail = k === 'serve' ? 'THE SERVE DIDN\'T CLEAR' : k === 'spike' && this.lastLate && this.side === 'you' ? 'LET GO A LITTLE SOONER' : 'INTO THE TAPE'; }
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
    if (this.t < p.downUntil) { p.moving = false; p.v = 0; return; }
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
      const lane = p.x < MID ? 54 : 126; // the passer gets ready to hit; anyone else backs up the play
      return { x: lane, y: offNet(s, this.used === 1 ? 46 : 60) };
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
    if (this.brain[p.side] && left < 0.3 && !a.choice) a.choice = chooseAttack(this, a);
    return left > this.runTime(p, dist(p, off), v) + 0.12 ? wait : off;
  }

  private blockGoal(p: Athlete): Vec {
    const s = p.side, a = this.attack, c = this.chaser!, late = this.skill[s].block;
    if (a && this.used === 2 && a.blocked) {
      if (a.jumped && p.jumpAt === null && this.t >= a.tc - JUMP_UP + 0.04 && this.t < a.tc && Math.abs(p.x - a.spot.x) < 24) this.jump(p, 'block');
      const seen = this.t > p.reactAt + late;
      return { x: seen ? lerp(a.spot.x, MID, 0.06) : p.x, y: offNet(s, 6) };
    }
    if (this.used === 2) return { x: p.x, y: offNet(s, 34) }; // not going up: drop off the net
    return { x: lerp(this.used ? this.mate(c).x : MID, MID, 0.35), y: offNet(s, 10) };
  }

  private digGoal(p: Athlete): (Vec & { v?: number }) | null {
    const s = p.side;
    if (s === 'you' && !this.brain.you) {
      if (this.move) { // your thumb
        const v = this.pace('you') * 1.1, m = this.move;
        this.held = { x: clamp(p.x + m.x * 12, COURT.l - 6, COURT.r + 6), y: clamp(p.y + m.y * 12, NET + 14, COURT.b + 6) };
        return { ...this.held, v: v * Math.min(1, Math.hypot(m.x, m.y)) };
      }
      if (this.held) return this.held; // stays where you put him
    }
    const hx = this.attack?.spot.x ?? (this.used ? this.mate(this.chaser!).x : MID);
    let x = MID + (MID - hx) * 0.38; // the block takes the near side, he takes the rest
    let y = offNet(s, 68);
    if (s === 'cpu' && this.habits.length >= 3) { // leaning toward your favourite spots
      x = lerp(x, this.habits.reduce((n, h) => n + h.x, 0) / this.habits.length, 0.25);
      y = lerp(y, this.habits.reduce((n, h) => n + h.y, 0) / this.habits.length, 0.25);
    }
    return { x, y };
  }
}

/** What a hard hit is called, from where it was hit and where it's going. */
export function shotName(from: P3, to: Vec, side: Side): string {
  const across = Math.abs(to.x - from.x), deep = Math.abs(to.y - NET);
  if (across > 45 && deep < 62) return 'CUT SHOT';
  if (across > 26) return 'CROSS COURT';
  return Math.min(from.x - COURT.l, COURT.r - from.x) < 40 ? 'DOWN THE LINE' : side === 'you' || deep > 70 ? 'DEEP' : 'STRAIGHT DOWN';
}
