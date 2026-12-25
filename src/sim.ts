// The rally. No drawing or DOM here, so scripts/feel.ts can play it.
//
// Nothing is hit unless somebody hits it. Players run to the ball by themselves, but the
// jump and the contact are yours: how high the ball is and where your hands are at that
// moment decide what comes off them. The CPU plays by the same rules, with worse timing.
//
// x runs along the court (net at 0, you at x < 0), y across it (far side negative, near side
// positive), z up. All in metres.
import { BALL_R, G, HALF, NET_TOP, WIDE } from './config.ts';
import { clamp, lerp, rand } from './util.ts';

export type Side = 'you' | 'cpu';
export type Kind = 'serve' | 'pass' | 'set' | 'spike' | 'free';
export type ServeStyle = 'float' | 'jump';
export type Pose = 'ready' | 'platform' | 'bump' | 'hands' | 'set' | 'load' | 'rise' | 'cock' | 'swing' | 'block' | 'dive' | 'land' | 'cheer' | 'sad' | 'serve' | 'toss';
export type Grade = 'perfect' | 'good' | 'early' | 'late';
/** A drag, in art pixels: right and up are positive. */
export type Drag = { dx: number; dy: number };
export type P3 = { x: number; y: number; z: number };

/** What a blocker takes away: 1 the line (straight ahead, by the near sideline), 2 the angle across court. The digger has the rest. */
export type Call = 'line' | 'cross';

export const other = (s: Side): Side => (s === 'you' ? 'cpu' : 'you');
/** The way this side attacks: you hit to the right. */
export const dirOf = (s: Side) => (s === 'you' ? 1 : -1);

// Where the ball should be at contact, from the player's feet: ahead (m) and up (m)
const CONTACT: Record<Kind, { dx: number; z: number; reach: number }> = {
  serve: { dx: 0.35, z: 2.42, reach: 1 },
  pass: { dx: 0.82, z: 1, reach: 0.85 },
  set: { dx: 0.15, z: 2.25, reach: 1 },
  spike: { dx: 0.4, z: 2.4, reach: 0.95 }, // z is from the feet, wherever they are
  free: { dx: 0.82, z: 1, reach: 0.95 },
};
export const SPIKE_Z = 3.25; // the best height to hit it
const JUMP_V = 5, JUMP_G = 13;
export const JUMP_UP = JUMP_V / JUMP_G; // seconds from take-off to the top
const JUMP_EARLY = 0.24; // press sooner than this before the right moment and the jump still waits this long
export const BLOCK_WIDE: Record<Call, number> = { line: 0.42, cross: 0.66 }; // reach either side of the hands: line shots all come through one gap, cross-court ones fan out
const BLOCK_HAND = 2.15; // a blocker's hands: height above the feet, and reach either side
export const PERFECT = 0.055, GOOD = 0.12; // how far off (s) the contact can be
export const BUFFER = 0.2; // let go this much too soon and you still get a hand to it
const TOPSPIN = 17, ROLL_G = 19; // spikes dip, and so do soft shots
const ACCEL = 32;
const SLIDE = 1.8; // your digger moves this much further than your finger
// Dragging moves the spot you're aiming at, in metres per art pixel
const AIM_DEEP = 0.04, AIM_SHORT = 0.083, AIM_Y = 0.06;
export const SOFT = 24; // pull back further than this (art px) and it's a soft shot over the block

export interface Skill { speed: number; react: number; fooled: number; dig: number; err: number; block: number; blockLag: number; sees: number; power: number; smart: number; reads: number; jumpServe: number }
export type Level = 'rookie' | 'pro' | 'allpro';
// fooled: how long a soft shot freezes them (s); dig: how far (m) they can throw themselves; err: timing error (s);
// block: how often they go up; sees: how often they hit round your block; reads: how fast (m/s) their digger drifts to where you're aiming
export const LEVELS: Record<Level, Skill> = {
  rookie: { speed: 3.9, react: 0.22, fooled: 0.42, dig: 0.65, err: 0.15, block: 0.22, blockLag: 0.14, sees: 0.1, power: 0.88, smart: 0.2, reads: 0, jumpServe: 0.15 },
  pro: { speed: 4.5, react: 0.17, fooled: 0.38, dig: 0.7, err: 0.1, block: 0.45, blockLag: 0.1, sees: 0.4, power: 1, smart: 0.5, reads: 1.2, jumpServe: 0.4 },
  allpro: { speed: 5, react: 0.14, fooled: 0.32, dig: 0.8, err: 0.07, block: 0.62, blockLag: 0.07, sees: 0.6, power: 1.1, smart: 0.8, reads: 2.2, jumpServe: 0.65 },
};
const YOU: Skill = { speed: 5, react: 0.12, fooled: 0.28, dig: 1.13, err: 0.05, block: 0.6, blockLag: 0.1, sees: 0.4, power: 1, smart: 0.6, reads: 0, jumpServe: 0.5 };
const QUICK = 3.95, HIGH = 6.4; // how high a set can go (m)

export interface Player {
  id: string; side: Side; role: 'back' | 'net';
  x: number; y: number; z: number; vx: number; vy: number; vz: number; air: boolean;
  home: { x: number; y: number }; // where they defend: how far from the net, and across
  reactAt: number; downUntil: number;
  swung: boolean; // one swing a jump
  dive: number; // at full stretch: when they meet the ball, or did (0: not diving)
  pose: Pose; poseAt: number; poseUntil: number;
  face: number; run: number;
}
export interface Ball extends P3 { vx: number; vy: number; vz: number; g: number }
/** Who plays it next, how, and the best moment to do it. */
export interface Plan extends P3 { who: Player; kind: Kind; t: number; used: number }
/** What comes off the hands. A hit goes down hard at a spot on the sand; an arc floats to a point. */
export type Shot = { type: 'hit'; x: number; y: number } | { type: 'arc'; x: number; y: number; z: number; apex: number; g?: number };

export type SimEvent =
  | (P3 & { type: 'pass' | 'set' | 'free' | 'toss' | 'jump' | 'dive' | 'whiff' | 'net' | 'stuff' | 'touchblock' | 'wobble'; side: Side; grade?: Grade })
  | (P3 & { type: 'spike'; side: Side; grade: Grade; roll: boolean; power: number })
  | (P3 & { type: 'serve'; side: Side; grade: Grade; style: ServeStyle; power: number })
  | (P3 & { type: 'land'; side: Side; hard: boolean });
export interface RallyResult { winner: Side; title: string; detail: string }

const bell = () => (Math.random() + Math.random() + Math.random() - 1.5) * 1.15; // about -1.7..1.7, mostly near 0
const flat = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);

export class Sim {
  t = 0;
  /** serve: waiting for the toss; toss: it's up, and the server is about to hit it. */
  phase: 'serve' | 'toss' | 'rally' | 'dead' = 'serve';
  ball: Ball = { x: 0, y: 0, z: 1, vx: 0, vy: 0, vz: 0, g: G };
  players: Player[] = [];
  serving: Side = 'cpu';
  server!: Player;
  style: ServeStyle = 'float';
  /** Spike practice: your partner tosses you a set, over and over. */
  practice = false;
  touches = 0;
  side: Side = 'you'; // who touched it last
  last: Player | null = null;
  plan: Plan | null = null;
  result: RallyResult | null = null;
  events: SimEvent[] = [];
  crossings = 0;
  habit = { x: 4.6, y: 0 }; // where you've been hitting: their digger cheats that way
  skill: Record<Side, Skill> = { you: YOU, cpu: LEVELS.rookie };
  brain: Record<Side, boolean> = { you: false, cpu: true }; // the computer plays this side
  /** Your finger is down (and where it's dragged to). */
  holding = false;
  drag: Drag = { dx: 0, dy: 0 };
  /** Which way each side is blocking. Yours is your pick, any time before their hitter goes up. */
  call: Record<Side, Call> = { you: 'line', cpu: 'cross' };
  placed = false; // you've put your digger somewhere yourself
  private tells = { line: 0.5, cross: 0.5 }; // how often you've blocked line, and hit cross: they learn
  hard = false; // the ball in the air was spiked or jump served
  private raw: Drag = { dx: 0, dy: 0 };
  private base: Drag = { dx: 0, dy: 0 }; // where the finger was when this touch began
  private slideFrom: { x: number; y: number } | null = null; // sliding your digger: where they were when you pressed
  private queued: { until: number; drag: Drag; err: number } | null = null; // let go a little too soon
  private jumpAt: number | null = null; // your jump, if you pressed too soon
  private lastKind: Kind | 'block' = 'serve';
  private lastGrade: Grade = 'good';
  private hitWall = false; // it touched the block on the way
  private netted = false;
  private startAt = 0;
  private wobbles: number[] = []; // when a float serve is going to dart
  private wobble = 0; // and how much
  private ai = { err: 0, jump: 0, seen: false, fake: false, hang: 1 }; // the CPU's timing for the touch it's about to make
  private blockAt: number | null = null; // when the CPU's blocker goes up

  // ---------- setup ----------

  start(serving: Side, serverIdx: number): void {
    const mk = (id: string, side: Side, role: 'back' | 'net', y: number): Player => ({
      id, side, role, x: -dirOf(side) * 4.6, y, z: 0, vx: 0, vy: 0, vz: 0, air: false, home: { x: 4.7, y: 0 }, reactAt: 0, downUntil: 0, swung: false, dive: 0, pose: 'ready', poseAt: 0, poseUntil: 0, face: dirOf(side), run: 0,
    });
    this.t = 0;
    this.phase = 'serve';
    this.players = [mk('a1', 'you', 'back', 1.6), mk('a2', 'you', 'net', -1.6), mk('b1', 'cpu', 'net', -1.6), mk('b2', 'cpu', 'back', 1.6)];
    this.serving = this.side = serving;
    this.touches = 0;
    this.last = this.plan = this.result = null;
    this.queued = this.jumpAt = this.blockAt = this.slideFrom = null;
    this.hard = this.hitWall = this.netted = this.placed = false;
    this.lastKind = 'serve';
    this.wobbles = [];
    this.crossings = 0;
    this.events = [];
    this.players[3].home = this.guess();
    if (this.practice) {
      this.side = 'you';
      this.server = this.players[1];
      Object.assign(this.server, { x: -2.1, y: 0 });
      Object.assign(this.players[0], { x: -4.2, y: rand(-1.5, 1.5) });
      Object.assign(this.players[2], { x: 0.6, y: 0 });
      Object.assign(this.players[3], { x: this.players[3].home.x, y: this.players[3].home.y });
      this.startAt = 0.6;
    } else {
      this.server = this.team(serving)[serverIdx % 2];
      const mate = this.mate(this.server);
      Object.assign(mate, { x: -dirOf(serving) * 1.6, y: 0 });
      if (this.brain[serving]) this.style = Math.random() < this.skill[serving].jumpServe ? 'jump' : 'float';
      this.server.y = rand(-1.8, 1.8);
      this.server.x = this.serveSpot();
      this.startAt = 1;
    }
    this.holdBall();
  }

  team(s: Side): Player[] { return this.players.filter((p) => p.side === s); }
  mate(p: Player): Player { return this.players.find((q) => q.side === p.side && q !== p)!; }
  get blocker(): Player { return this.players[1]; }
  get digger(): Player { return this.players[0]; }
  private diggerOf(s: Side): Player { return this.players[s === 'you' ? 0 : 3]; }
  private wallOf(s: Side): Player { return this.players[s === 'you' ? 1 : 2]; }
  /** Where the server waits: further back for a jump serve, to run in. */
  private serveSpot(): number { return -dirOf(this.serving) * (HALF + (this.style === 'jump' ? 1.9 : 0.5)); }

  private holdBall(): void { const s = this.server; Object.assign(this.ball, { x: s.x + s.face * 0.38, y: s.y, z: this.practice ? 1.5 : 1.15, vx: 0, vy: 0, vz: 0, g: G }); }
  /** The CPU's defender picks a spot: look where they're standing. */
  private guess(): { x: number; y: number } {
    const k = this.skill.cpu.smart * 0.6;
    return { x: clamp(lerp(rand(3.6, 5.7), this.habit.x, k), 3.2, 6), y: clamp(lerp(rand(-1.6, 1.6), this.habit.y, k), -2, 2) };
  }

  // ---------- ball flight ----------

  at(t: number, b: Ball = this.ball): P3 { return { x: b.x + b.vx * t, y: b.y + b.vy * t, z: b.z + b.vz * t - 0.5 * b.g * t * t }; }
  /** Seconds until it comes down through a height (null if it won't). */
  timeDown(z: number, b: Ball = this.ball): number | null {
    const d = b.vz * b.vz + 2 * b.g * (b.z - z);
    if (d < 0) return null;
    const t = (b.vz + Math.sqrt(d)) / b.g;
    return t >= 0 ? t : null;
  }
  private arc(from: P3, to: P3, apex: number, g = G): Ball {
    const top = Math.max(apex, from.z + 0.25, to.z + 0.15), vz = Math.sqrt(2 * g * (top - from.z)), T = vz / g + Math.sqrt((2 * (top - to.z)) / g);
    return { x: from.x, y: from.y, z: from.z, vx: (to.x - from.x) / T, vy: (to.y - from.y) / T, vz, g };
  }
  private line(from: P3, to: { x: number; y: number }, speed: number): Ball {
    const T = Math.hypot(to.x - from.x, to.y - from.y, from.z) / speed;
    return { x: from.x, y: from.y, z: from.z, vx: (to.x - from.x) / T, vy: (to.y - from.y) / T, vz: (BALL_R - from.z + 0.5 * TOPSPIN * T * T) / T, g: TOPSPIN };
  }
  /** Where a flight crosses the net. */
  private overNet(b: Ball): P3 { const t = -b.x / b.vx; return t > 0 ? this.at(t, b) : { x: 0, y: b.y, z: 9 }; }
  private landing(b: Ball = this.ball): P3 { return this.at(this.timeDown(BALL_R, b) ?? 0, b); }

  // ---------- turning a drag into a shot ----------

  /** The shortest hit that still clears the net from here. Higher contact = steeper. */
  steepest(from: P3, y: number, dir: number, speed: number): number | null {
    for (let d = 1.6; d <= HALF; d += 0.15) if (this.overNet(this.line(from, { x: dir * d, y }, speed)).z > NET_TOP + BALL_R + 0.03) return d;
    return null;
  }
  /** You timed this spike perfectly: harder to block, and it's on their digger sooner. */
  private get crisp(): boolean { return this.lastKind === 'spike' && this.side === 'you' && this.lastGrade === 'perfect'; }
  /** How hard a spike goes: height is power. */
  private speedFrom(z: number, s: Skill): number { return lerp(12, 19, clamp((z - 2.6) / 0.75, 0, 1)) * s.power; }

  /** What a drag means for this touch: it moves the spot, forward / back and to the far / near side. */
  shotFor(kind: Kind, drag: Drag | null, from: P3, side: Side): Shot {
    const dir = dirOf(side), dx = drag && Math.hypot(drag.dx, drag.dy) >= 6 ? drag.dx * dir : 0, dy = drag && Math.hypot(drag.dx, drag.dy) >= 6 ? drag.dy : 0;
    const y = (y0: number, lim = WIDE - 0.15) => clamp(y0 - dy * AIM_Y, -lim, lim);
    if (kind === 'spike') {
      const to = y(from.y * 0.4), min = this.steepest(from, to, dir, this.speedFrom(from.z, this.skill[side]));
      if (dx < -SOFT || min === null) return { type: 'arc', x: dir * clamp(dx < -SOFT ? 1.7 + (-SOFT - dx) * 0.055 : 4.8, 1.4, HALF - 0.5), y: to, z: BALL_R, apex: Math.max(from.z + 0.4, 3.6), g: ROLL_G };
      return { type: 'hit', x: dir * clamp(4.6 + dx * (dx > 0 ? AIM_DEEP : AIM_SHORT), min, HALF - 0.1), y: to };
    }
    if (kind === 'serve') return { type: 'hit', x: dir * clamp(5.2 + dx * 0.035, 2.8, HALF - 0.15), y: y(0) };
    if (kind === 'free') return { type: 'arc', x: dir * clamp(4.8 + dx * 0.035, 1.6, HALF - 0.4), y: y(0), z: BALL_R, apex: 4.4 };
    if (kind === 'pass') return { type: 'arc', x: dir * clamp(-2 + dx * 0.034, -5.5, -0.8), y: y(0, WIDE - 0.7), z: CONTACT.set.z, apex: 4.35 }; // to your partner by the net
    // set: up and down the screen slides it along the net; pull back for a high one, push forward for a quick one
    if (dx > 78) return { type: 'arc', x: dir * clamp(1.8 + (dx - 78) * 0.05, 1.8, HALF - 0.5), y: y(from.y * 0.5), z: BALL_R, apex: 3.9 }; // over on two!
    return { type: 'arc', x: -dir * 1.1, y: y(from.y * 0.5, WIDE - 0.7), z: SPIKE_Z, apex: clamp(4.7 - dx * 0.03, QUICK, HIGH) };
  }
  flight(from: P3, shot: Shot, side: Side, speed = this.speedFrom(from.z, this.skill[side])): Ball {
    return shot.type === 'hit' ? this.line(from, shot, speed) : this.arc(from, shot, shot.apex, shot.g);
  }
  /** A serve's flight: a float sails over, a jump serve is hit as hard as still clears the net. */
  private serveFlight(from: P3, to: { x: number; y: number }, speed: number): Ball {
    if (this.style === 'float') return this.arc(from, { ...to, z: BALL_R }, 3.55);
    for (let v = speed; v > 9; v -= 0.5) { const b = this.line(from, to, v); if (this.overNet(b).z > NET_TOP + BALL_R + 0.12) return b; }
    return this.arc(from, { ...to, z: BALL_R }, 3.8);
  }

  // ---------- your finger ----------

  /** What pressing does right now. */
  get mode(): 'serve' | 'hit' | 'spike' | 'block' | 'wait' {
    const p = this.plan;
    if (this.phase === 'serve') return this.serving === 'you' && !this.practice && !this.brain.you ? 'serve' : 'wait';
    if (this.phase === 'dead' || !p) return 'wait';
    if (p.who.side === 'you') return p.kind === 'spike' ? 'spike' : 'hit';
    return p.kind === 'spike' ? 'block' : 'wait';
  }
  press(): void {
    this.holding = true;
    this.raw = this.base = this.drag = { dx: 0, dy: 0 };
    this.queued = null;
    const p = this.plan, m = this.mode;
    if (m === 'serve') this.toss();
    else if (m === 'spike' && !p!.who.air) this.jumpAt = Math.max(this.t, p!.t - JUMP_UP - JUMP_EARLY);
    else if (m === 'block' && p!.t - this.t < 0.7) this.leap(this.blocker, -0.5, this.blocker.y);
    else if (m === 'block' || m === 'wait') this.slideFrom = { ...this.digger.home };
  }
  /** The finger moved. */
  move(dx: number, dy: number): void {
    this.raw = { dx, dy };
    this.drag = { dx: dx - this.base.dx, dy: dy - this.base.dy };
    if (this.slideFrom && Math.hypot(this.drag.dx, this.drag.dy) > 5) this.placed = true;
    if (this.slideFrom) this.digger.home = { x: clamp(this.slideFrom.x - (this.drag.dx * SLIDE) / 40, 1.8, 6.7), y: clamp(this.slideFrom.y - this.drag.dy * AIM_Y, -WIDE + 0.3, WIDE - 0.3) };
  }
  /** Can you still change your block? Once their hitter is going up, it's set. */
  get calling(): boolean {
    const p = this.plan;
    return !this.practice && !this.brain.you && (this.phase === 'rally' || this.phase === 'toss') && !!p && p.who.side === 'cpu' && p.kind !== 'serve' && !(p.kind === 'spike' && (p.who.air || p.t - this.t < JUMP_UP + 0.1));
  }
  setCall(c: Call): void { this.call.you = c; this.placed = false; if (this.plan?.kind === 'spike' && this.plan.who.side === 'cpu') this.digger.home = this.cover('you', this.plan); }
  /** Where the blocker's hands go: on the ball's way from the hitter to the line, or across court. */
  wallY(side: Side, q: { x: number; y: number }, call = this.call[side]): number {
    const s = q.y >= 0 ? 1 : -1, k = Math.abs(q.x) / (Math.abs(q.x) + 4.8);
    return clamp(lerp(q.y, call === 'line' ? s * (WIDE - 0.2) : -s * 1.7, k), -WIDE + 0.35, WIDE - 0.35);
  }
  /** And where the digger goes: behind the part the block leaves open. */
  private cover(side: Side, q: { x: number; y: number }): { x: number; y: number } { const s = q.y >= 0 ? 1 : -1; return this.call[side] === 'line' ? { x: 4.6, y: -s * 2.1 } : { x: 4.8, y: s * 0.8 }; }

  /** Your hitter is up and hasn't swung: the moment to aim. */
  get hanging(): boolean { return this.mode === 'spike' && this.plan!.who.air && !this.plan!.who.swung; }
  get sliding(): boolean { return this.slideFrom !== null; }
  release(): void {
    if (!this.holding) return;
    this.holding = false;
    if (this.slideFrom) { this.slideFrom = null; return; }
    const p = this.plan, m = this.mode;
    if (!p || (m !== 'hit' && m !== 'spike')) return;
    if (m === 'spike' && !p.who.air) { if (this.jumpAt !== null && p.t - this.t > BUFFER) this.queued = { until: p.t + 0.02, drag: this.drag, err: 0.14 }; return; } // a tap: jump, and swing when it comes
    if (this.swingNow(p, this.drag, p.t - this.t)) return;
    if (p.t - this.t <= BUFFER || m === 'spike') this.queued = { until: this.t + BUFFER, drag: this.drag, err: p.t - this.t };
  }

  /** Tries to hit it this instant. */
  private swingNow(p: Plan, drag: Drag | null, err: number): boolean {
    if ((p.kind === 'serve' && err > GOOD * 1.4) || !this.reaches(p)) return false;
    this.strike(p, null, drag, err);
    return true;
  }
  private airborne(p: Plan): boolean { return p.kind === 'spike' || (p.kind === 'serve' && this.style === 'jump'); }
  /** Is the ball within reach of the hands that want it? */
  private reaches(p: Plan): boolean {
    const c = CONTACT[p.kind], w = p.who, b = this.ball, dir = dirOf(w.side), up = this.airborne(p);
    if ((this.t < w.downUntil && !w.dive) || (up && (!w.air || w.swung))) return false;
    if (b.x * dir > 0.35) return false; // still on their side
    const d = Math.hypot(b.x - (w.x + dir * c.dx), b.y - w.y), dz = b.z - (up ? w.z + CONTACT.spike.z : p.z);
    if (Math.hypot(d, dz) <= c.reach) return true;
    return !up && p.kind !== 'serve' && b.z < 1.25 && d <= c.reach + (w.dive ? 0.5 : this.skill[w.side].dig); // full stretch
  }

  // ---------- contact ----------

  private strike(p: Plan, shot: Shot | null, drag: Drag | null, err: number): void {
    const w = p.who, b = this.ball, dir = dirOf(w.side), sk = this.skill[w.side], c = CONTACT[p.kind], vIn = Math.hypot(b.vx, b.vy, b.vz), from: P3 = { x: b.x, y: b.y, z: b.z };
    const off2 = Math.hypot(b.x - (w.x + dir * c.dx), b.y - w.y), ground = p.kind === 'pass' || p.kind === 'set' || p.kind === 'free', stretch = ground && (off2 > c.reach || w.dive > 0);
    const ease = this.hard && p.used === 0 ? 1.4 : 1; // digging a spike: more forgiving, or nobody would
    let off = Math.abs(err) / ease;
    if (p.kind === 'spike') off = Math.max(Math.hypot(off2, b.z - (w.z + c.z)) * 0.17, (SPIKE_Z - b.z) * 0.26); // out of position or too low
    if (stretch) off = Math.max(off, 0.1);
    const grade: Grade = off <= PERFECT ? 'perfect' : off <= GOOD ? 'good' : err > 0 ? 'early' : 'late', poor = grade === 'early' || grade === 'late';
    let s = shot ?? this.shotFor(p.kind, drag, from, w.side);
    this.touches = p.used + 1;
    this.side = w.side;
    this.last = w;
    this.lastKind = p.kind;
    this.lastGrade = grade;
    this.hitWall = this.netted = false;
    this.queued = this.jumpAt = null;
    const shaken = this.wobbles.length || this.wobble;
    this.wobbles = [];
    this.wobble = 0;
    if (p.kind === 'serve') this.hitServe(w, s, grade, from);
    else if (p.kind === 'spike') {
      const speed = this.speedFrom(from.z, sk) * (grade === 'perfect' ? 1.06 : poor ? 0.78 : 0.96), roll = s.type === 'arc', miss = grade === 'perfect' ? 0.17 : grade === 'good' ? 0.6 : 1.3;
      const y = s.y + bell() * miss * 0.8, mx = bell() * miss;
      if (s.type === 'hit') { // only a mistimed one finds the tape
        const min = this.steepest(from, y, dir, speed) ?? HALF, d = Math.abs(s.x) + mx;
        s = { type: 'hit', x: dir * (poor ? Math.max(1, d - (Math.random() < 0.4 ? 1.6 : 0)) : Math.max(min, d)), y };
      } else s = { ...s, x: s.x + mx * 0.6, y };
      Object.assign(b, this.flight(from, s, w.side, speed));
      if (w.side === 'you') { const l = this.landing(); this.tells.cross = lerp(this.tells.cross, l.y * from.y < 0 ? 1 : 0, 0.25); this.habit = { x: lerp(this.habit.x, clamp(Math.abs(l.x), 2, HALF), 0.35), y: lerp(this.habit.y, clamp(l.y, -WIDE, WIDE), 0.35) }; }
      this.hard = !roll;
      w.swung = true;
      this.pose(w, 'swing', 0.4);
      this.events.push({ type: 'spike', ...from, side: w.side, grade, roll, power: speed });
    } else {
      if (s.type === 'arc') s = this.stray(p, s, from, grade, clamp(err / ease / GOOD, -1.6, 1.6), (this.hard ? clamp((vIn - 10) * 0.07, 0, 0.7) : 0) + (shaken ? 0.3 : 0) + (stretch ? 0.35 : 0));
      Object.assign(b, this.flight(from, s, w.side));
      this.hard = false;
      if (w.dive) { // the last bit of reach, so the hands are on it
        const far = Math.max(0, off2 - 0.35) / (off2 || 1);
        w.x += (b.x - w.x - dir * c.dx) * far; w.y += (b.y - w.y) * far; w.dive = Math.min(w.dive, this.t);
      }
      else if (stretch) this.lunge(w, b.x - w.x, b.y - w.y, 3.2, 0, 0.65);
      else this.pose(w, p.kind === 'set' && p.z > 1.8 ? 'set' : 'bump', 0.32);
      this.events.push({ type: p.kind as 'pass' | 'set' | 'free', ...from, side: w.side, grade });
    }
    this.assign();
    if (this.practice && w.side === 'cpu') this.finish('cpu', 'DUG!', 'HIT IT WHERE THEY AREN\'T');
  }

  /** What a touch does to the ball besides what you asked. e: how early (+) or late (-) it was, 1 being the edge of GOOD. */
  private stray(p: Plan, s: Shot & { type: 'arc' }, from: P3, grade: Grade, e: number, extra: number): Shot {
    const w = p.who, dir = dirOf(w.side), clean = grade === 'perfect', poor = grade === 'early' || grade === 'late', side = Math.random() < 0.5 ? -1 : 1, k = clean ? 0 : Math.abs(e);
    let { x, y, apex } = s, z = s.z;
    if (p.kind === 'free') { const m = clean ? 0.15 : poor ? 1.35 : 0.55; return { ...s, x: x + bell() * m, y: clamp(y + bell() * m, -WIDE - 1, WIDE + 1), apex: Math.max(from.z + 0.6, apex * (poor ? rand(0.68, 0.9) : 1)) }; }
    if (p.kind === 'pass') {
      const m = 0.12 + extra * (clean ? 0.7 : 1) + (poor ? 0.5 : 0);
      x += dir * (e > 0 ? 1.05 : -1.35) * k + bell() * m; // too soon: it shoots at the net, low. Too late: it hangs back and drifts wide
      y += side * k * rand(0.35, 1.15) + bell() * m;
      apex += e > 0 ? -0.55 * k : 0.35 * k;
      if (poor && Math.random() < 0.2 + extra * 0.25) y += side * rand(1.2, 2.6); // shanked
      if (x * dir > -0.35) { if (poor) { x = dir * rand(0.7, 2.2); z = CONTACT.pass.z; apex = Math.max(3.5, apex); } else x = -dir * 0.4; } // over the net: a gift
    } else {
      // a set is only as good as the pass: on the run, off the forearms or from far away, it wanders
      const run = clamp(Math.hypot(w.vx, w.vy) / 4, 0, 1.2), low = p.z < 1.8 ? 0.4 : 0, far = Math.max(0, Math.hypot(from.x - x, from.y - y) - 2.6) * 0.14, m = 0.08 + (run * 0.5 + low + far + extra) * (clean ? 0.55 : 1) + (poor ? 0.3 : 0);
      x += dir * ((e > 0 ? 0.42 : -1.25) * k - Math.abs(bell()) * m * 0.9) + bell() * m * 0.35; // too soon: tight to the net. Too late: way off it
      y = lerp(y, from.y, e < 0 ? Math.min(0.5, k * 0.3) : 0) + bell() * (m + k * 0.65) + (e > 0 ? Math.sign(y - from.y) * k * 0.5 : 0);
      apex = apex * (1 - (e > 0 ? 0.14 : 0.07) * k) + bell() * m * 0.5;
      if (x * dir > -0.3) { if (poor && Math.random() < 0.25) { x = dir * rand(0.5, 1.4); z = CONTACT.pass.z; } else x = -dir * 0.35; }
    }
    return { ...s, x, y: clamp(y, -WIDE - 1.4, WIDE + 1.4), z, apex: Math.max(from.z + 0.45, apex) };
  }
  /** Throw yourself at it. `fly`: seconds in the air; `down`: how long until you're back up. */
  private lunge(w: Player, dx: number, dy: number, speed: number, fly: number, down: number): void {
    const a = Math.atan2(dy, dx);
    w.vx = Math.cos(a) * speed; w.vy = Math.sin(a) * speed;
    w.dive = this.t + fly;
    w.downUntil = this.t + down;
    w.face = Math.abs(w.vx) > Math.abs(w.vy) * 0.8 ? Math.sign(w.vx) : dirOf(w.side);
    this.pose(w, 'dive', down + 0.12);
    this.events.push({ type: 'dive', x: w.x, y: w.y, z: 0, side: w.side });
  }

  private hitServe(w: Player, s: Shot, grade: Grade, from: P3): void {
    const jump = this.style === 'jump', dir = dirOf(w.side), poor = grade === 'early' || grade === 'late', miss = (grade === 'perfect' ? 0.2 : grade === 'good' ? 0.5 : 1.15) * (jump ? 1.2 : 1);
    const to = { x: s.x + dir * bell() * miss, y: s.y + bell() * miss * 0.8 }, speed = (grade === 'perfect' ? 19.5 : grade === 'good' ? 17 : 14) * lerp(1, this.skill[w.side].power, 0.5);
    let f = this.serveFlight(from, to, speed);
    if (poor && Math.random() < (jump ? 0.45 : 0.3)) f = { ...f, vz: f.vz - rand(1.2, 2.2) }; // into the net
    Object.assign(this.ball, f);
    this.phase = 'rally';
    this.touches = 3; // it has to go over
    this.hard = jump;
    if (!jump) { // no spin: it darts about on the way
      const T = this.timeDown(1) ?? 1;
      this.wobble = grade === 'perfect' ? 1.5 : grade === 'good' ? 1 : 0.4;
      this.wobbles = [this.t + T * 0.45, this.t + T * 0.68];
    }
    w.swung = true;
    this.pose(w, 'swing', 0.4);
    this.events.push({ type: 'serve', ...from, side: w.side, grade, style: this.style, power: Math.hypot(f.vx, f.vy, f.vz) });
  }

  /** The ball has a new flight: who plays it next, and when? */
  private assign(): void {
    const b = this.ball, end = this.timeDown(BALL_R) ?? 0, here: Side = b.x < 0 ? 'you' : 'cpu', tn = b.vx ? -b.x / b.vx : -1;
    const over = tn > 0 && tn < end && this.at(tn).z >= NET_TOP, to = over ? other(here) : here, fresh = to !== this.side, used = fresh ? 0 : this.touches, serve = this.lastKind === 'serve';
    const rushed = this.lastKind === 'spike' && this.ai.hang < 1.05 ? 1.7 : 1; // off a quick set: their digger isn't ready
    this.plan = null;
    this.blockAt = null;
    this.ai = { err: bell() * this.skill[to].err, jump: bell() * 0.03, seen: false, fake: Math.random() < this.skill[other(to)].smart * 0.6, hang: 1 };
    this.base = this.raw;
    this.drag = { dx: 0, dy: 0 };
    if (to === 'you') { this.slideFrom = null; this.placed = false; } // a finger that was moving your digger is now ready to dig
    if (used >= 3) return;
    let best = -Infinity;
    for (const w of this.team(to)) {
      if (!fresh && w === this.last) continue;
      w.reactAt = this.t + (!fresh ? 0.04 : (this.lastKind === 'spike' && !this.hard && !this.hitWall) || this.lastKind === 'block' ? this.skill[to].fooled : this.skill[to].react * rushed * (this.crisp && !this.hitWall ? 1.5 : 1));
      const p = this.planFor(w, used), run = flat({ x: p.x - dirOf(to) * CONTACT[p.kind].dx, y: p.y }, w) / this.skill[to].speed;
      const slack = p.t - this.t - run - Math.max(0, w.downUntil - this.t) - (w.air ? 0.5 : 0) - (w.role === 'net' && fresh && !serve ? 0.25 : 0);
      if (slack > best) { best = slack; this.plan = p; }
    }
    const l = this.landing();
    if (this.plan && this.brain[to] && fresh && !this.hitWall && (Math.abs(l.x) > HALF + 0.35 || Math.abs(l.y) > WIDE + 0.35)) this.plan = null; // the CPU lets it go out
    const q = this.plan as Plan | null;
    if (q?.kind !== 'spike') return;
    this.ai.hang = q.t - this.t;
    const foe = other(to), d = this.diggerOf(foe), sk = this.skill[foe];
    if (this.brain[foe]) { // they pick a block too, and learn what you like
      this.call[foe] = Math.random() < lerp(0.5, this.tells.cross, foe === 'cpu' ? sk.smart : 0) ? 'cross' : 'line';
      const c = this.cover(foe, q), g = this.guess();
      d.home = foe === 'cpu' ? { x: lerp(c.x, g.x, 0.5), y: clamp(lerp(c.y, g.y, 0.3), -2.4, 2.4) } : c;
    } else {
      this.tells.line = lerp(this.tells.line, this.call.you === 'line' ? 1 : 0, 0.3);
      if (!this.placed && !this.slideFrom) d.home = this.cover(foe, q);
    }
  }

  private planFor(who: Player, used: number): Plan {
    const side = who.side, dir = dirOf(side), mk = (kind: Kind, z: number): Plan | null => { const t = this.timeDown(z); return t === null ? null : { who, kind, t: this.t + t, x: this.at(t).x, y: this.at(t).y, z, used }; };
    const low = (kind: Kind): Plan => mk(kind, CONTACT.pass.z) ?? { who, kind, t: this.t, x: this.ball.x, y: this.ball.y, z: this.ball.z, used };
    if (used === 2) {
      const p = mk('spike', SPIKE_Z);
      return p && p.t - this.t > 0.4 && p.x * dir < -0.2 && p.x * dir > -4.2 ? p : low('free');
    }
    const kind = used === 1 ? 'set' : 'pass', high = used === 1 ? mk(kind, CONTACT.set.z) : null;
    return high && high.t - this.t - flat(high, who) / this.skill[side].speed > 0.05 ? high : low(kind);
  }

  // ---------- stepping ----------

  update(dt: number): void { const n = Math.max(1, Math.ceil(dt / (1 / 240))); for (let i = 0; i < n; i++) this.step(dt / n); }

  private step(dt: number): void {
    this.t += dt;
    for (const p of this.players) this.walk(p, dt);
    if (this.phase === 'serve') { this.holdBall(); if (this.t >= this.startAt && (this.practice || this.brain[this.serving])) this.toss(); return; }
    const b = this.ball, x0 = b.x;
    if (this.phase === 'dead') { this.roll(dt); return; }
    b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt - 0.5 * b.g * dt * dt; b.vz -= b.g * dt;
    if (this.phase === 'toss') {
      this.play();
      if (this.phase === 'toss' && b.z < 1.3 && b.vz < 0) this.catchIt();
      return;
    }
    if (this.wobbles.length && this.t >= this.wobbles[0]) this.dart();
    if (!this.checkBlock(x0)) this.checkNet(x0);
    this.play();
    if (this.phase === 'rally' && b.z <= BALL_R) this.land();
  }

  /** Up it goes: practice sets, or the server's toss. */
  private toss(): void {
    const s = this.server, b = this.ball, dir = dirOf(s.side);
    if (this.practice) {
      this.phase = 'rally';
      this.last = s;
      this.side = s.side;
      b.x = s.x + 0.15; b.z = 2.2;
      Object.assign(b, this.arc(b, { x: rand(-1.4, -0.9), y: rand(-2.4, 2.4), z: SPIKE_Z }, rand(5, 5.6)));
      this.touches = 2;
      this.lastKind = 'set';
      this.pose(s, 'set', 0.35);
      this.events.push({ type: 'set', x: b.x, y: b.y, z: b.z, side: 'you', grade: 'good' });
      this.assign();
      return;
    }
    const jump = this.style === 'jump', z = jump ? SPIKE_Z : CONTACT.serve.z;
    this.phase = 'toss';
    this.lastKind = 'serve';
    Object.assign(b, this.arc({ x: b.x, y: b.y, z: 1.5 }, { x: jump ? -dir * (HALF + 0.35) : s.x + dir * 0.4, y: b.y, z }, jump ? 5 : 3.3));
    const t = this.timeDown(z)!;
    this.plan = { who: s, kind: 'serve', t: this.t + t, x: this.at(t).x, y: b.y, z, used: 0 };
    this.ai = { err: bell() * this.skill[s.side].err * 0.6, jump: 0, seen: false, fake: false, hang: 1 };
    this.pose(s, 'toss', 0.45);
    this.events.push({ type: 'toss', x: b.x, y: b.y, z: b.z, side: s.side });
  }
  /** You didn't hit the toss: have another go. */
  private catchIt(): void {
    this.phase = 'serve';
    this.plan = this.queued = null;
    Object.assign(this.server, { swung: false });
  }
  /** Before the toss you can pick your serve. */
  pickServe(style: ServeStyle): void { if (this.mode === 'serve') this.style = style; }

  /** A float serve changes its mind. */
  private dart(): void {
    const b = this.ball, k = this.wobble * (this.wobbles.length > 1 ? 0.8 : 1.2);
    this.wobbles.shift();
    if (this.lastKind !== 'serve') return;
    b.vy += (Math.random() < 0.5 ? -1 : 1) * rand(0.6, 1.1) * k;
    b.vz += rand(-0.7, 0.5) * k;
    this.events.push({ type: 'wobble', x: b.x, y: b.y, z: b.z, side: this.side });
    const p = this.plan;
    if (p && p.kind === 'pass') Object.assign(p, this.planFor(p.who, p.used));
  }

  /** Contacts, jumps and blocks that are due. */
  private play(): void {
    const p = this.plan;
    if (!p) return;
    const w = p.who, ai = this.brain[w.side], left = p.t - this.t, b = this.ball, up = this.airborne(p);
    // too low to spike any more: bump it over from the sand
    if (p.kind === 'spike' && !w.air && b.z < 2.2 && b.vz < 0) { const t = this.timeDown(CONTACT.free.z) ?? 0; this.plan = { ...p, kind: 'free', t: this.t + t, x: this.at(t).x, y: this.at(t).y, z: CONTACT.free.z }; return; }
    if (p.kind === 'serve' && up && !w.air && left <= JUMP_UP + 0.02 && left > 0) this.leap(w, p.x - CONTACT.spike.dx * dirOf(w.side), p.y, Math.max(0.2, left));
    if (ai) this.think(p, left);
    else {
      if (p.kind === 'spike' && this.jumpAt !== null && this.t >= this.jumpAt && !w.air) { this.jumpAt = null; this.leap(w, p.x - CONTACT.spike.dx * dirOf(w.side), p.y, Math.max(0.2, left)); }
      const q = this.queued;
      if (q && (!up || w.air)) {
        if (this.reaches(p) && (p.kind !== 'spike' || q.err !== 0.14 || left <= 0.02)) { this.swingNow(p, q.drag, Math.min(q.err, p.kind === 'serve' ? GOOD * 1.3 : 9)); return; }
        if (this.t > q.until) { this.queued = null; if (p.kind === 'spike' && w.air && !w.swung) { w.swung = true; this.pose(w, 'swing', 0.35); this.events.push({ type: 'whiff', x: w.x, y: w.y, z: w.z + 2, side: w.side }); } }
      }
      // still holding as it drops past: a late poke at it
      if (this.holding && this.reaches(p) && (p.kind === 'spike' ? b.z < w.z + CONTACT.spike.z - 0.6 : left < -0.085)) this.swingNow(p, this.drag, -0.15);
    }
    if (p.kind === 'spike' && this.brain[other(w.side)]) this.thinkBlock(w);
  }

  // ---------- the computer ----------

  private think(p: Plan, left: number): void {
    const w = p.who, dir = dirOf(w.side), sk = this.skill[w.side];
    if (p.kind === 'spike') {
      if (!w.air) { if (left <= JUMP_UP + this.ai.jump) this.leap(w, p.x - CONTACT.spike.dx * dir, p.y, Math.max(0.2, left)); return; }
      if (left <= this.ai.err * 0.8 && !w.swung && this.reaches(p)) this.strike(p, this.chooseHit(w), null, this.ai.err);
      return;
    }
    if (left > this.ai.err || !this.reaches(p)) { if (left < -0.25 && p.kind !== 'serve') this.plan = null; return; }
    let shot: Shot | null = null;
    if (p.kind === 'serve') shot = { type: 'hit', x: dir * rand(4, HALF - 0.7), y: rand(-WIDE + 0.6, WIDE - 0.6) };
    else if (p.kind === 'set') { const y = rand(0.9, 2.6) * (Math.random() < 0.5 + sk.smart * 0.3 ? Math.sign(this.ball.y || 1) : -Math.sign(this.ball.y || 1)); shot = { type: 'arc', x: -dir * 1.1, y, z: SPIKE_Z, apex: rand(4.3, 5.3) }; }
    this.strike(p, shot, null, -this.ai.err);
  }
  /** Line or cross? If they can see your block they go the other way; if not they guess, and learn what you like to call. */
  private chooseHit(w: Player): Shot {
    const dir = dirOf(w.side), sk = this.skill[w.side], foe = other(w.side), dig = this.diggerOf(foe), wall = this.wallOf(foe), from = this.ball, up = wall.air && wall.z > 0.3, speed = this.speedFrom(from.z, sk);
    const s = from.y >= 0 ? 1 : -1, sees = Math.random() < sk.sees, cross = Math.random() < lerp(0.5, this.tells.line, w.side === 'cpu' ? sk.smart * 0.9 : 0);
    let best: Shot | null = null, top = -Infinity;
    for (let i = 0; i < 2 + Math.round(sk.smart * 4); i++) {
      const y = (sees ? Math.random() < 0.5 : cross) ? -s * rand(0, WIDE - 0.45) : s * rand(1.5, WIDE - 0.4), min = this.steepest(from, y, dir, speed);
      if (min === null) break;
      const x = dir * rand(min, HALF - 0.4), into = up && Math.abs(this.overNet(this.line(from, { x, y }, speed)).y - wall.y) < BLOCK_WIDE[this.call[foe]];
      const v = Math.min(3.6, flat({ x, y }, dig)) - (into && sees ? 3 : 0);
      if (v > top) { top = v; best = { type: 'hit', x, y }; }
    }
    if (best && top > 0.4 && Math.random() > 0.08) return best;
    const deep = Math.abs(dig.x) < 4;
    return { type: 'arc', x: dir * (deep ? rand(4.8, 6.2) : rand(1.8, 3)), y: clamp(-Math.sign(dig.y || 1) * rand(0.5, 2.8), -WIDE + 0.4, WIDE - 0.4), z: BALL_R, apex: Math.max(from.z + 0.4, 3.6), g: ROLL_G };
  }

  /** The other side's blocker, watching the hitter leave the sand. A quick set beats them up there; a high one gives them time. */
  private thinkBlock(w: Player): void {
    const s = other(w.side), sk = this.skill[s], b = this.wallOf(s);
    if (w.air && !this.ai.seen) { this.ai.seen = true; this.blockAt = Math.random() < sk.block * clamp(this.ai.hang - 0.25, 0.35, 1.25) ? this.t + Math.max(0, sk.blockLag + bell() * 0.15) : null; }
    if (this.blockAt !== null && this.t >= this.blockAt) { this.blockAt = null; if (Math.abs(b.x) < 1.4) this.leap(b, -dirOf(s) * 0.5, b.y); }
  }

  // ---------- net and block ----------

  private checkBlock(x0: number): boolean {
    const b = this.ball;
    if (this.lastKind !== 'spike' || this.hitWall) return false;
    const w = this.wallOf(other(this.side)), wall = dirOf(w.side) * 0.12, wide = Math.abs(b.y - w.y) / BLOCK_WIDE[this.call[w.side]]; // hands over the net; 1 is the edge of their reach
    if ((x0 - wall) * (b.x - wall) > 0 || !w.air || w.z < 0.12 || Math.abs(w.x) > 1.1 || wide > 1) return false;
    const over = w.z + BLOCK_HAND - b.z, crisp = this.crisp;
    if (over < -0.02 || b.z < NET_TOP - 0.1) return false;
    if (crisp && wide > 0.6) return false; // hit too cleanly for a hand at full stretch
    this.hitWall = true;
    if (over > (crisp ? 0.3 : 0.14) && wide < (crisp ? 0.25 : 0.45) && Math.abs(w.vz) < 2.2) { // square to it, at the top of the jump: stuffed
      b.x = x0; b.vx *= -rand(0.25, 0.45); b.vy = b.vy * 0.4 + rand(-1, 1); b.vz = -rand(5.5, 9); b.g = G;
      this.side = w.side; this.touches = 3; this.lastKind = 'block'; this.last = w;
      this.events.push({ type: 'stuff', x: b.x, y: b.y, z: b.z, side: w.side });
    } else { // off the fingertips: up and slower, still in play
      b.vx *= rand(0.25, 0.4); b.vy += (Math.sign(b.y - w.y) || 1) * rand(0.3, 3.4); b.vz = rand(3.6, 6); b.g = G;
      this.events.push({ type: 'touchblock', x: b.x, y: b.y, z: b.z, side: w.side });
    }
    this.hard = false;
    this.assign();
    return true;
  }

  private checkNet(x0: number): void {
    const b = this.ball;
    if (x0 * b.x > 0 || x0 === b.x) return;
    if (b.z > NET_TOP + BALL_R * 0.4 || Math.abs(b.y) > WIDE + 0.7) { this.crossings++; return; }
    b.x = Math.sign(x0) * 0.12; b.vx *= -0.12; b.vy *= 0.3; b.vz = Math.min(0, b.vz) * 0.3; b.g = G;
    this.hard = false;
    this.netted = true;
    this.wobbles = [];
    this.events.push({ type: 'net', x: 0, y: b.y, z: b.z, side: x0 < 0 ? 'you' : 'cpu' });
    this.assign();
  }

  private land(): void {
    const b = this.ball, on: Side = b.x < 0 ? 'you' : 'cpu', wide = Math.abs(b.y) > WIDE + BALL_R, good = !wide && Math.abs(b.x) <= HALF + BALL_R, k = this.lastKind;
    let title = 'POINT', detail = '', winner = good ? other(on) : other(this.side);
    if (!good && this.hitWall && k === 'spike') { winner = this.side; title = 'OFF THE BLOCK!'; detail = 'AND OUT'; } // they touched it last
    else if (good && on !== this.side) {
      const deep = Math.abs(b.x) > 5.2, edge = Math.abs(b.y) > 1.9;
      if (k === 'block') { title = 'STUFFED!'; detail = 'RIGHT BACK DOWN'; }
      else if (k === 'spike' && this.hard) { title = this.lastGrade === 'perfect' ? 'CRUSHED!' : 'KILL!'; detail = deep && edge ? 'IN THE CORNER' : edge ? 'DOWN THE LINE' : Math.abs(b.x) < 3.6 ? 'STRAIGHT DOWN' : ''; if (edge && b.y * (this.last?.y ?? 0) < 0) detail = deep ? 'CROSS-COURT CORNER' : 'SHARP ANGLE'; }
      else if (k === 'spike') { title = this.hitWall ? 'OFF THE BLOCK!' : 'OVER THE TOP!'; }
      else if (k === 'serve') { title = 'ACE!'; detail = this.style === 'jump' ? 'JUMP SERVE' : 'FLOAT SERVE'; }
      else { title = 'IT DROPS!'; }
    } else if (this.netted) { title = k === 'serve' ? 'SERVE IN THE NET' : 'NET!'; }
    else if (!good) { title = k === 'serve' ? 'SERVE OUT' : 'OUT!'; detail = wide ? 'WIDE' : 'LONG'; }
    else { title = 'DROPPED!'; }
    b.z = BALL_R;
    this.events.push({ type: 'land', x: b.x, y: b.y, z: 0, side: on, hard: this.hard });
    b.vz = this.hard ? 3.6 : 2.2; b.vx *= 0.3; b.vy *= 0.3; b.g = G;
    this.finish(winner, title, detail);
  }
  private finish(winner: Side, title: string, detail: string): void {
    this.result = { winner, title, detail };
    this.phase = 'dead';
    this.plan = this.queued = this.jumpAt = null;
    this.wobbles = [];
    this.holding = false;
    for (const p of this.players) if (this.t >= p.downUntil) this.pose(p, p.side === winner ? 'cheer' : 'sad', 9);
  }
  private roll(dt: number): void {
    const b = this.ball;
    b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt; b.vz -= G * dt;
    if (b.z < BALL_R) { b.z = BALL_R; b.vz = Math.abs(b.vz) > 0.8 ? -b.vz * 0.4 : 0; b.vx *= 0.55; b.vy *= 0.55; }
  }

  // ---------- players ----------

  private pose(p: Player, pose: Pose, secs: number): void { p.pose = pose; p.poseAt = this.t; p.poseUntil = this.t + secs; }

  /** Up they go, drifting so they're under the ball when it gets there. */
  private leap(p: Player, toX: number, toY: number, secs = 0.4): void {
    if (p.air || this.t < p.downUntil) return;
    p.air = true;
    p.swung = false;
    p.vz = JUMP_V;
    p.vx = clamp((toX - p.x) / secs, -4.5, 4.5);
    p.vy = clamp((toY - p.y) / secs, -2.5, 2.5);
    p.face = dirOf(p.side);
    this.pose(p, this.plan?.who === p ? 'cock' : 'block', 2);
    this.events.push({ type: 'jump', x: p.x, y: p.y, z: 0, side: p.side });
  }

  private walk(p: Player, dt: number): void {
    const dir = dirOf(p.side), mine = this.plan?.who === p, soon = mine ? this.plan!.t - this.t : 9;
    if (p.air) {
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; p.vz -= JUMP_G * dt;
      if (p.x * dir > -0.3) { p.x = -dir * 0.3; p.vx = 0; }
      if (p.z <= 0) { p.z = 0; p.air = false; p.vz = 0; p.vx *= 0.3; p.vy *= 0.3; if (this.phase !== 'dead') this.pose(p, 'land', 0.18); }
      return;
    }
    if (this.t < p.downUntil) { const late = this.t - p.dive, f = late < 0 ? 1 : Math.exp(-7 * dt); p.z = !p.dive ? 0 : late < 0 ? 0.5 * Math.sin(((this.t - p.poseAt) / (p.dive - p.poseAt)) * Math.PI * 0.5) : Math.max(0, 0.5 - 8 * late * late); p.x += p.vx * dt; p.y += p.vy * dt; p.vx *= f; p.vy *= f; if (p.x * dir > -0.3) p.x = -dir * 0.3; return; }
    p.dive = p.z = 0;
    if (this.phase === 'dead') { p.vx = p.vy = 0; if (p.pose === 'cheer') p.z = Math.abs(Math.sin(this.t * 7 + p.home.x)) * 0.25; return; }
    if (mine && soon < 0.24 && soon > -0.1 && this.t >= p.reactAt && this.plan!.z < 1.8 && this.phase === 'rally' && (this.brain[p.side] || this.holding || this.queued)) { // legs won't get there: dive
      const q = this.plan!, c = CONTACT[q.kind], dx = q.x - p.x - dir * c.dx, dy = q.y - p.y, gap = Math.hypot(dx, dy);
      if (gap - this.legs(p.side) * Math.max(0, soon) * 0.9 > c.reach * 0.75 && gap <= c.reach + this.skill[p.side].dig) { const fly = Math.max(0.09, soon); this.lunge(p, dx, dy, Math.min(12, (gap - 0.25) / fly), fly, fly + 0.6); return; }
    }
    const goal = this.goalFor(p), gx = goal.x - p.x, gy = goal.y - p.y, d = Math.hypot(gx, gy) || 1, top = this.legs(p.side) * (this.t < p.poseUntil && p.pose !== 'platform' && p.pose !== 'hands' ? 0.45 : 1);
    const v = this.t < p.reactAt && mine ? 0 : Math.min(top, d * 9), wx = (gx / d) * v - p.vx, wy = (gy / d) * v - p.vy, w = Math.hypot(wx, wy) || 1, a = Math.min(w, ACCEL * dt);
    p.vx += (wx / w) * a; p.vy += (wy / w) * a;
    p.x += p.vx * dt; p.y += p.vy * dt;
    if (p.x * dir > -0.3) p.x = -dir * 0.3;
    const speed = Math.hypot(p.vx, p.vy);
    p.run += speed * dt;
    if (soon <= 0.3 || Math.abs(p.vx) < 1.2) p.face = dir; else if (Math.abs(p.vx) > 2.4) p.face = Math.sign(p.vx); // in between: carry on as you were
    if (this.t >= p.poseUntil) { // getting ready for it
      const near = mine && soon < 0.55 && speed < 3.2 && this.phase === 'rally';
      p.pose = this.phase === 'serve' && p === this.server && !this.practice ? 'serve' : near ? (this.plan!.kind === 'spike' ? 'load' : this.plan!.z > 1.8 ? 'hands' : 'platform') : this.phase === 'toss' && mine ? 'toss' : 'ready';
    }
  }

  /** Long rallies tire everyone, so they end. */
  private legs(s: Side): number { return this.skill[s].speed * clamp(1 - (this.crossings - 2) * 0.08, 0.35, 1); }
  private goalFor(p: Player): { x: number; y: number } {
    const dir = dirOf(p.side), q = this.plan;
    if (this.phase === 'serve') return p === this.server && !this.practice ? { x: this.serveSpot(), y: p.y } : p;
    if (this.phase === 'toss') return p === this.server && this.style === 'jump' && q ? { x: q.x - dir * 1.1, y: q.y } : p;
    if (!q) return p;
    if (q.who === p) {
      if (q.kind !== 'spike') return { x: q.x - dir * CONTACT[q.kind].dx, y: q.y };
      return { x: q.x - dir * (q.t - this.t > 0.7 ? 2.2 : 1.1), y: q.y }; // wait back, then run in
    }
    if (q.who.side === p.side) return q.used === 0 ? { x: -dir * 1.95, y: 0 } : q.used === 1 ? { x: -dir * 3.3, y: clamp(p.y, -2, 2) } : { x: -dir * 3.2, y: q.y * 0.4 };
    if (p.role === 'net') return { x: -dir * 0.55, y: q.kind === 'spike' ? this.wallY(p.side, q, this.brain[p.side] && this.ai.fake && q.t - this.t > 0.62 ? (this.call[p.side] === 'line' ? 'cross' : 'line') : undefined) : 0 }; // good ones show you one and take the other
    const to = this.brain[p.side] && this.hanging && this.holding ? this.aimSpot() : null, k = this.skill[p.side].reads; // reading your aim
    if (to && k) return { x: p.x + clamp(to.x - p.x, -k, k) * 0.1, y: p.y + clamp(to.y - p.y, -k, k) * 0.1 };
    return { x: -dir * p.home.x, y: p.home.y };
  }
  private aimSpot(): { x: number; y: number } | null { const s = this.shotFor('spike', this.drag, this.plan!, 'you'); return this.drag.dx || this.drag.dy ? s : null; }

  /** Where the ball would go if you let go now, for the dotted line. */
  preview(): { flight: Ball; secs: number; land: P3; spot: P3; kind: Kind; soft: boolean; apex: number } | null {
    const p = this.plan, m = this.mode, b = this.ball;
    if (!p || (m !== 'hit' && m !== 'spike') || (p.kind === 'spike' && (!p.who.air || p.who.swung))) return null;
    const from: P3 = (p.kind === 'spike' ? this.reaches(p) : this.t > p.t) ? b : p, shot = this.shotFor(p.kind, this.drag, from, 'you');
    const flight = p.kind === 'serve' ? this.serveFlight(from, shot, 18) : this.flight(from, shot, 'you'), z = shot.type === 'arc' ? shot.z : BALL_R;
    const secs = this.timeDown(z, flight) ?? 0;
    return { flight, secs, land: this.landing(flight), spot: this.at(secs, flight), kind: p.kind, soft: shot.type === 'arc', apex: shot.type === 'arc' ? shot.apex : 0 };
  }
}
