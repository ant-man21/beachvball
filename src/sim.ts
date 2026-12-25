// The rally, seen from the side. No drawing or DOM here, so scripts/feel.ts can play it.
//
// Nothing is hit unless somebody hits it. Players run to the ball by themselves, but the
// jump and the contact are yours: how high the ball is and where your hands are at that
// moment decide what comes off them. The CPU plays by the same rules, with worse timing.
import { BALL_R, G, HALF, NET_TOP, PX } from './config.ts';
import { clamp, lerp, rand } from './util.ts';

export type Side = 'you' | 'cpu';
export type Kind = 'pass' | 'set' | 'spike' | 'free';
export type Pose = 'ready' | 'platform' | 'bump' | 'hands' | 'set' | 'load' | 'rise' | 'cock' | 'swing' | 'block' | 'dive' | 'land' | 'cheer' | 'sad' | 'serve';
export type Grade = 'perfect' | 'good' | 'early' | 'late';
/** A drag, in art pixels: right and up are positive. */
export type Drag = { dx: number; dy: number };

export const other = (s: Side): Side => (s === 'you' ? 'cpu' : 'you');
/** The way this side attacks: you hit to the right. */
export const dirOf = (s: Side) => (s === 'you' ? 1 : -1);

// Where the ball should be at contact, from the player's feet: ahead (m) and up (m)
const CONTACT: Record<Kind, { dx: number; z: number; reach: number }> = {
  pass: { dx: 0.82, z: 1, reach: 0.8 },
  set: { dx: 0.15, z: 2.25, reach: 1 },
  spike: { dx: 0.4, z: 2.4, reach: 0.95 }, // z is from his feet, wherever they are
  free: { dx: 0.82, z: 1, reach: 0.9 },
};
export const SPIKE_Z = 3.25; // the best height to hit it
const JUMP_V = 5, JUMP_G = 13;
export const JUMP_UP = JUMP_V / JUMP_G; // seconds from take-off to the top
const JUMP_EARLY = 0.24; // press sooner than this before the right moment and he still waits this long
const BLOCK_HAND = 2.15; // top of a blocker's hands above his feet
export const PERFECT = 0.055, GOOD = 0.12; // how far off (s) the contact can be
export const BUFFER = 0.2; // let go this much too soon and he still gets a hand to it
const TOPSPIN = 17, ROLL_G = 19; // spikes dip, and so do rolls
const ACCEL = 32;
const SLIDE = 1.8; // your digger moves this much further than your finger

export interface Skill { speed: number; react: number; fooled: number; dig: number; err: number; block: number; blockLag: number; sees: number; power: number; smart: number }
export type Level = 'rookie' | 'pro' | 'allpro';
// fooled: how long a roll shot freezes him (s); dig: how far (m) he can throw himself; err: timing error (s); block: how often he goes up; sees: how often he hits round your block
export const LEVELS: Record<Level, Skill> = {
  rookie: { speed: 3.9, react: 0.27, fooled: 0.46, dig: 0.15, err: 0.125, block: 0.3, blockLag: 0.14, sees: 0.15, power: 0.92, smart: 0.35 },
  pro: { speed: 4.5, react: 0.22, fooled: 0.38, dig: 0.22, err: 0.09, block: 0.4, blockLag: 0.09, sees: 0.35, power: 1.04, smart: 0.65 },
  allpro: { speed: 5, react: 0.17, fooled: 0.3, dig: 0.34, err: 0.065, block: 0.52, blockLag: 0.06, sees: 0.55, power: 1.14, smart: 0.9 },
};
const YOU: Skill = { speed: 4.6, react: 0.2, fooled: 0.36, dig: 0.3, err: 0.05, block: 0.6, blockLag: 0.14, sees: 0.4, power: 1, smart: 0.6 };

export interface Player {
  id: string; side: Side; role: 'back' | 'net';
  x: number; z: number; vx: number; vz: number; air: boolean;
  home: number; // how deep he waits, m from the net
  reactAt: number; downUntil: number;
  swung: boolean; // one swing a jump
  pose: Pose; poseAt: number; poseUntil: number;
  face: number; run: number;
}
export interface Ball { x: number; z: number; vx: number; vz: number; g: number }
/** Who plays it next, how, and the best moment to do it. */
export interface Plan { who: Player; kind: Kind; t: number; x: number; z: number; used: number }
/** What comes off the hands. A hit goes down at `depth` metres into their court; an arc floats. */
export type Shot = { type: 'hit'; depth: number } | { type: 'arc'; x: number; z: number; apex: number; g?: number };

export type SimEvent =
  | { type: 'pass' | 'set' | 'free' | 'serve' | 'jump' | 'dive' | 'whiff' | 'net' | 'stuff' | 'touchblock'; x: number; z: number; side: Side; grade?: Grade }
  | { type: 'spike'; x: number; z: number; side: Side; grade: Grade; roll: boolean; power: number }
  | { type: 'land'; x: number; z: number; side: Side; hard: boolean };
export interface RallyResult { winner: Side; title: string; detail: string }

const bell = () => (Math.random() + Math.random() + Math.random() - 1.5) * 1.15; // about -1.7..1.7, mostly near 0

export class Sim {
  t = 0;
  phase: 'serve' | 'rally' | 'dead' = 'serve';
  ball: Ball = { x: 0, z: 1, vx: 0, vz: 0, g: G };
  players: Player[] = [];
  serving: Side = 'cpu';
  server!: Player;
  /** Spike practice: your partner tosses you a set, over and over. */
  practice = false;
  touches = 0;
  side: Side = 'you'; // who touched it last
  last: Player | null = null;
  plan: Plan | null = null;
  result: RallyResult | null = null;
  events: SimEvent[] = [];
  crossings = 0;
  habit = 4.6; // how deep you've been hitting: their digger cheats that way
  skill: Record<Side, Skill> = { you: YOU, cpu: LEVELS.rookie };
  brain: Record<Side, boolean> = { you: false, cpu: true }; // the computer plays this side
  /** Your finger is down (and where it's dragged to). */
  holding = false;
  drag: Drag = { dx: 0, dy: 0 };
  private raw: Drag = { dx: 0, dy: 0 };
  private base: Drag = { dx: 0, dy: 0 }; // where the finger was when this touch began
  private slideFrom: number | null = null; // sliding your digger: how deep he was when you pressed
  private queued: { until: number; drag: Drag; err: number } | null = null; // let go a little too soon
  private jumpAt: number | null = null; // your jump, if you pressed too soon
  hard = false; // the ball in the air was spiked
  private lastKind: Kind | 'serve' | 'block' = 'serve';
  private lastGrade: Grade = 'good';
  private hitWall = false; // it touched the block / the net on the way
  private netted = false;
  private startAt = 0;
  private ai = { err: 0, jump: 0, seen: false }; // the CPU's timing for the touch it's about to make
  private blockAt: number | null = null; // when the CPU's blocker goes up

  // ---------- setup ----------

  start(serving: Side, serverIdx: number): void {
    const mk = (id: string, side: Side, role: 'back' | 'net', d: number): Player => ({
      id, side, role, x: -dirOf(side) * d, z: 0, vx: 0, vz: 0, air: false, home: 4.6, reactAt: 0, downUntil: 0, swung: false, pose: 'ready', poseAt: 0, poseUntil: 0, face: dirOf(side), run: 0,
    });
    this.t = 0;
    this.phase = 'serve';
    this.players = [mk('a1', 'you', 'back', 4.8), mk('a2', 'you', 'net', 3), mk('b1', 'cpu', 'net', 3), mk('b2', 'cpu', 'back', 4.8)];
    this.serving = this.side = serving;
    this.touches = 0;
    this.last = this.plan = this.result = null;
    this.queued = this.jumpAt = this.blockAt = this.slideFrom = null;
    this.hard = this.hitWall = this.netted = false;
    this.lastKind = 'serve';
    this.crossings = 0;
    this.events = [];
    if (this.practice) {
      this.side = 'you';
      this.server = this.players[1];
      this.server.x = -2.1;
      this.players[0].x = -4.2;
      this.players[2].x = 0.6;
      this.startAt = 0.7;
    } else {
      this.server = this.team(serving)[serverIdx % 2];
      this.server.x = -dirOf(serving) * (HALF + 0.5);
      this.startAt = 0.7;
    }
    this.stance();
    this.holdBall();
  }

  team(s: Side): Player[] { return this.players.filter((p) => p.side === s); }
  mate(p: Player): Player { return this.players.find((q) => q.side === p.side && q !== p)!; }
  get blocker(): Player { return this.players[1]; }
  get digger(): Player { return this.players[0]; }

  private holdBall(): void { const s = this.server; Object.assign(this.ball, { x: s.x + s.face * 0.35, z: this.practice ? 1.5 : 1.2, vx: 0, vz: 0, g: G }); }
  /** The CPU's defender picks a depth for this rally: look where he's standing. */
  private stance(): void { for (const p of this.players) p.home = p.role !== 'back' ? 4.6 : p.side === 'cpu' ? this.guess() : 4.7; }
  private guess(): number { return clamp(lerp(rand(3.3, 6.1), this.habit, this.skill.cpu.smart * 0.7), 3, 6.3); }

  // ---------- ball flight ----------

  at(t: number, b: Ball = this.ball): { x: number; z: number } { return { x: b.x + b.vx * t, z: b.z + b.vz * t - 0.5 * b.g * t * t }; }
  /** Seconds until it comes down through a height (null if it won't). */
  timeDown(z: number, b: Ball = this.ball): number | null {
    const d = b.vz * b.vz + 2 * b.g * (b.z - z);
    if (d < 0) return null;
    const t = (b.vz + Math.sqrt(d)) / b.g;
    return t >= 0 ? t : null;
  }
  private arc(from: { x: number; z: number }, x: number, z: number, apex: number, g = G): Ball {
    const top = Math.max(apex, from.z + 0.25, z + 0.15), vz = Math.sqrt(2 * g * (top - from.z)), T = vz / g + Math.sqrt((2 * (top - z)) / g);
    return { ...from, vx: (x - from.x) / T, vz, g };
  }
  private line(from: { x: number; z: number }, dir: number, depth: number, speed: number): Ball {
    const x = dir * depth, T = Math.hypot(x - from.x, from.z) / speed;
    return { ...from, vx: (x - from.x) / T, vz: (BALL_R - from.z + 0.5 * TOPSPIN * T * T) / T, g: TOPSPIN };
  }
  private overNet(b: Ball): number { const t = -b.x / b.vx; return t > 0 ? this.at(t, b).z : 9; }

  // ---------- turning a drag into a shot ----------

  /** The steepest hit that still clears the net from here. Higher contact = steeper. */
  steepest(from: { x: number; z: number }, dir: number, speed: number): number | null {
    for (let d = 1.6; d <= HALF; d += 0.15) if (this.overNet(this.line(from, dir, d, speed)) > NET_TOP + BALL_R + 0.03) return d;
    return null;
  }
  /** How hard a spike goes: height is power. */
  private speedFrom(z: number, s: Skill): number { return lerp(12, 19, clamp((z - 2.6) / 0.75, 0, 1)) * s.power; }

  /** What a drag means for this touch. The ball goes the way you drag. */
  shotFor(kind: Kind, drag: Drag | null, from: { x: number; z: number }, side: Side): Shot {
    const dir = dirOf(side), far = !drag || Math.hypot(drag.dx, drag.dy) < 8, dx = far ? 0 : drag!.dx * dir, dy = far ? 0 : drag!.dy;
    if (kind === 'spike') {
      const min = this.steepest(from, dir, this.speedFrom(from.z, this.skill[side])), ang = far ? -32 : (Math.atan2(dy, dx) * 180) / Math.PI;
      if ((ang > 12 && ang < 180 && !far) || min === null) return { type: 'arc', x: dir * clamp(far ? 4.8 : 1.2 + Math.max(0, dx) * 0.06, 1.3, HALF - 0.4), z: BALL_R, apex: Math.max(from.z + 0.4, 3.6), g: ROLL_G };
      return { type: 'hit', depth: lerp(min, HALF + 0.05, clamp(((ang < -90 || ang > 90 ? -90 : ang) + 85) / 85, 0, 1)) };
    }
    if (kind === 'free') return { type: 'arc', x: dir * clamp(4.6 + dx * 0.03, 1.5, HALF - 0.3), z: BALL_R, apex: clamp(4.4 + dy * 0.02, 3.4, 7) };
    // pass: to your partner by the net; set: up for the hit. Drag forward / back moves it, up / down makes it higher / lower
    let x = (kind === 'pass' ? -2 : -1.1) + dx * 0.045;
    if (x > 0.5) return { type: 'arc', x: dir * clamp(x, 1.6, HALF - 0.4), z: BALL_R, apex: clamp(4.2 + dy * 0.03, 3.4, 7) }; // over on two!
    x = clamp(x, -5.5, -0.75);
    return { type: 'arc', x: dir * x, z: kind === 'pass' ? CONTACT.set.z : SPIKE_Z, apex: clamp((kind === 'pass' ? 4.35 : 4.6) + dy * 0.035, 3.9, 8) };
  }
  flight(from: { x: number; z: number }, shot: Shot, side: Side, speed = this.speedFrom(from.z, this.skill[side])): Ball {
    return shot.type === 'hit' ? this.line(from, dirOf(side), shot.depth, speed) : this.arc(from, shot.x, shot.z, shot.apex, shot.g);
  }

  // ---------- your finger ----------

  /** What pressing does right now. */
  get mode(): 'hit' | 'spike' | 'block' | 'wait' {
    const p = this.plan;
    if (this.phase !== 'rally' || !p) return 'wait';
    if (p.who.side === 'you') return p.kind === 'spike' ? 'spike' : 'hit';
    return p.kind === 'spike' ? 'block' : 'wait';
  }
  press(): void {
    this.holding = true;
    this.raw = this.base = this.drag = { dx: 0, dy: 0 };
    this.queued = null;
    const p = this.plan;
    if (this.mode === 'spike' && !p!.who.air) this.jumpAt = Math.max(this.t, p!.t - JUMP_UP - JUMP_EARLY);
    else if (this.mode === 'block' && p!.t - this.t < 0.7) this.leap(this.blocker, -0.5);
    else if (this.mode === 'block' || this.mode === 'wait') this.slideFrom = this.digger.home;
  }
  /** The finger moved. */
  move(dx: number, dy: number): void {
    this.raw = { dx, dy };
    this.drag = { dx: dx - this.base.dx, dy: dy - this.base.dy };
    if (this.slideFrom !== null) this.digger.home = clamp(this.slideFrom - (this.drag.dx * SLIDE) / PX, 1.8, 6.7);
  }
  /** Your hitter is up and hasn't swung: the moment to aim. */
  get hanging(): boolean { return this.mode === 'spike' && this.plan!.who.air && !this.plan!.who.swung; }
  get sliding(): boolean { return this.slideFrom !== null; }
  release(): void {
    if (!this.holding) return;
    this.holding = false;
    if (this.slideFrom !== null) { this.slideFrom = null; return; }
    const p = this.plan, m = this.mode;
    if (!p || (m !== 'hit' && m !== 'spike')) return;
    if (m === 'spike' && !p.who.air) { if (this.jumpAt !== null && p.t - this.t > BUFFER) this.queued = { until: p.t + 0.02, drag: this.drag, err: 0.14 }; return; } // a tap: he jumps, and swings when it comes
    if (this.swingNow(p, this.drag, p.t - this.t)) return;
    if (p.t - this.t <= BUFFER || m === 'spike') this.queued = { until: this.t + BUFFER, drag: this.drag, err: p.t - this.t };
  }

  /** Tries to hit it this instant. */
  private swingNow(p: Plan, drag: Drag | null, err: number): boolean {
    if (!this.reaches(p)) return false;
    this.strike(p, null, drag, err);
    return true;
  }
  /** Is the ball within reach of the hands that want it? */
  private reaches(p: Plan): boolean {
    const c = CONTACT[p.kind], w = p.who, b = this.ball, dir = dirOf(w.side);
    if (this.t < w.downUntil || (p.kind === 'spike' && (!w.air || w.swung))) return false;
    if (b.x * dir > 0.35) return false; // still on their side
    const dx = b.x - (w.x + dir * c.dx), z = p.kind === 'spike' ? w.z + c.z : p.z, dz = b.z - z;
    if (Math.hypot(dx, dz) <= c.reach) return true;
    return p.kind !== 'spike' && b.z < 1.25 && Math.abs(dx) <= c.reach + this.skill[w.side].dig; // full stretch
  }

  // ---------- contact ----------

  private strike(p: Plan, shot: Shot | null, drag: Drag | null, err: number): void {
    const w = p.who, b = this.ball, dir = dirOf(w.side), sk = this.skill[w.side], vIn = Math.hypot(b.vx, b.vz), from = { x: b.x, z: b.z };
    const stretch = p.kind !== 'spike' && Math.abs(b.x - (w.x + dir * CONTACT[p.kind].dx)) > CONTACT[p.kind].reach;
    const ease = this.hard && p.used === 0 ? 1.4 : 1; // digging a spike: more forgiving, or nobody would
    let off = Math.abs(err) / ease;
    if (p.kind === 'spike') off = Math.max(Math.hypot(b.x - (w.x + dir * CONTACT.spike.dx), b.z - (w.z + CONTACT.spike.z)) * 0.17, (SPIKE_Z - b.z) * 0.26); // out of position or too low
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
    if (p.kind === 'spike') {
      const speed = this.speedFrom(from.z, sk) * (poor ? 0.85 : 1), roll = s.type === 'arc';
      const miss = bell() * (grade === 'perfect' ? 0.12 : grade === 'good' ? 0.35 : 0.9);
      if (s.type === 'hit') { // only a mistimed one finds the tape
        const min = this.steepest(from, dir, speed) ?? HALF;
        s = { type: 'hit', depth: poor ? Math.max(1, s.depth + miss - (Math.random() < 0.3 ? 1.5 : 0)) : Math.max(min, s.depth + miss) };
      }
      else s = { ...s, x: s.x + miss * 0.7 };
      Object.assign(b, this.flight(from, s, w.side, speed));
      if (w.side === 'you') this.habit = lerp(this.habit, Math.abs(this.at(this.timeDown(BALL_R) ?? 0).x), 0.4);
      this.hard = !roll;
      w.swung = true;
      this.pose(w, 'swing', 0.4);
      this.events.push({ type: 'spike', ...from, side: w.side, grade, roll, power: speed });
    } else {
      const wild = (grade === 'perfect' ? 0.1 : grade === 'good' ? 0.45 : 1.2) + (p.kind === 'set' ? Math.max(0, Math.abs(from.x) - 2.8) * 0.15 : 0) + // a long set is a hard set
         (this.hard ? clamp((vIn - 10) * 0.07, 0, 0.7) : 0) + (stretch ? 0.4 : 0);
      if (s.type === 'arc') s = { ...s, x: s.x + bell() * wild, apex: Math.max(b.z + 0.6, s.apex * (grade === 'perfect' ? 1 : grade === 'good' ? rand(0.92, 1.02) : rand(0.66, 0.9))) };
      Object.assign(b, this.flight(from, s, w.side));
      this.hard = false;
      if (stretch) { w.downUntil = this.t + 0.65; w.vx = Math.sign(b.x - w.x) * 3; this.pose(w, 'dive', 0.8); this.events.push({ type: 'dive', x: w.x, z: 0, side: w.side }); }
      else this.pose(w, p.kind === 'set' && p.z > 1.8 ? 'set' : 'bump', 0.32);
      this.events.push({ type: p.kind, ...from, side: w.side, grade });
    }
    if (p.kind === 'set' && w.side === 'you') this.players[3].home = this.guess();
    this.assign();
    if (this.practice && w.side === 'cpu') this.finish('cpu', 'DUG!', 'HIT IT WHERE THEY AREN\'T');
  }

  /** The ball has a new flight: who plays it next, and when? */
  private assign(): void {
    const b = this.ball, end = this.timeDown(BALL_R) ?? 0, here: Side = b.x < 0 ? 'you' : 'cpu', tn = b.vx ? -b.x / b.vx : -1;
    const over = tn > 0 && tn < end && this.at(tn).z >= NET_TOP, to = over ? other(here) : here, fresh = to !== this.side, used = fresh ? 0 : this.touches;
    this.plan = null;
    this.blockAt = null;
    this.ai = { err: bell() * this.skill[to].err, jump: bell() * 0.03, seen: false };
    this.base = this.raw;
    this.drag = { dx: 0, dy: 0 };
    if (to === 'you') this.slideFrom = null; // a finger that was moving your digger is now ready to dig
    if (used >= 3) return;
    let best = -Infinity;
    for (const w of this.team(to)) {
      if (!fresh && w === this.last) continue;
      w.reactAt = this.t + (!fresh ? 0.04 : (this.lastKind === 'spike' && !this.hard && !this.hitWall) || this.lastKind === 'block' ? this.skill[to].fooled : this.skill[to].react);
      const p = this.planFor(w, used), run = Math.abs(p.x - dirOf(to) * CONTACT[p.kind].dx - w.x) / this.skill[to].speed;
      const slack = p.t - this.t - run - Math.max(0, w.downUntil - this.t) - (w.air ? 0.5 : 0) - (w.role === 'net' && fresh ? 0.25 : 0);
      if (slack > best) { best = slack; this.plan = p; }
    }
    if (this.plan && this.brain[to] && fresh && Math.abs(this.at(this.timeDown(BALL_R) ?? 0).x) > HALF + 0.35) this.plan = null; // the CPU lets it go out
  }

  private planFor(who: Player, used: number): Plan {
    const side = who.side, dir = dirOf(side), mk = (kind: Kind, z: number): Plan | null => { const t = this.timeDown(z); return t === null ? null : { who, kind, t: this.t + t, x: this.at(t).x, z, used }; };
    if (used === 2) {
      const p = mk('spike', SPIKE_Z);
      if (p && p.t - this.t > 0.4 && p.x * dir < -0.2 && p.x * dir > -4.2) return p;
      return mk('free', CONTACT.free.z) ?? { who, kind: 'free', t: this.t, x: this.ball.x, z: this.ball.z, used };
    }
    const kind = used === 1 ? 'set' : 'pass', high = used === 1 ? mk(kind, CONTACT.set.z) : null;
    if (high && high.t - this.t - Math.abs(high.x - who.x) / this.skill[side].speed > 0.05) return high;
    return mk(kind, CONTACT.pass.z) ?? { who, kind, t: this.t, x: this.ball.x, z: this.ball.z, used };
  }

  // ---------- stepping ----------

  update(dt: number): void { const n = Math.max(1, Math.ceil(dt / (1 / 240))); for (let i = 0; i < n; i++) this.step(dt / n); }

  private step(dt: number): void {
    this.t += dt;
    for (const p of this.players) this.walk(p, dt);
    if (this.phase === 'serve') { this.holdBall(); if (this.t >= this.startAt) this.serve(); return; }
    const b = this.ball, x0 = b.x;
    if (this.phase === 'dead') { this.roll(dt); return; }
    b.x += b.vx * dt; b.z += b.vz * dt - 0.5 * b.g * dt * dt; b.vz -= b.g * dt;
    if (!this.checkBlock(x0)) this.checkNet(x0);
    this.play();
    if (this.phase === 'rally' && b.z <= BALL_R) this.land();
  }

  private serve(): void {
    const s = this.server, b = this.ball, dir = dirOf(s.side);
    this.phase = 'rally';
    this.last = s;
    this.side = s.side;
    if (this.practice) {
      b.x = s.x + 0.15; b.z = 2.2;
      Object.assign(b, this.arc(b, rand(-1.4, -0.9), SPIKE_Z, rand(5, 5.7)));
      this.touches = 2;
      this.lastKind = 'set';
      this.pose(s, 'set', 0.35);
      this.events.push({ type: 'set', x: b.x, z: b.z, side: 'you', grade: 'good' });
    } else {
      b.z = 2.4;
      Object.assign(b, this.arc(b, dir * rand(3.2, 5.6), CONTACT.pass.z, rand(4.4, 5)));
      this.touches = 3; // it has to go over
      this.pose(s, 'swing', 0.4);
      this.events.push({ type: 'serve', x: b.x, z: b.z, side: s.side });
    }
    this.assign();
  }

  /** Contacts, jumps and blocks that are due. */
  private play(): void {
    const p = this.plan;
    if (!p) return;
    const w = p.who, ai = this.brain[w.side], left = p.t - this.t, b = this.ball;
    // too low to spike any more: he can still bump it over from the sand
    if (p.kind === 'spike' && !w.air && (b.z < 2.2 && b.vz < 0)) { const t = this.timeDown(CONTACT.free.z); this.plan = { who: w, kind: 'free', t: this.t + (t ?? 0), x: this.at(t ?? 0).x, z: CONTACT.free.z, used: p.used }; return; }
    if (ai) this.think(p, left);
    else {
      if (p.kind === 'spike' && this.jumpAt !== null && this.t >= this.jumpAt && !w.air) { this.jumpAt = null; this.leap(w, p.x - CONTACT.spike.dx * dirOf(w.side), Math.max(0.2, left)); }
      const q = this.queued;
      if (q && (p.kind !== 'spike' || w.air)) {
        if (this.reaches(p) && (p.kind !== 'spike' || q.err !== 0.14 || left <= 0.02)) { this.swingNow(p, q.drag, q.err); return; }
        if (this.t > q.until) { this.queued = null; if (w.air && !w.swung) { w.swung = true; this.pose(w, 'swing', 0.35); this.events.push({ type: 'whiff', x: w.x, z: w.z + 2, side: w.side }); } }
      }
      // still holding as it drops past: he takes a late poke at it
      if (this.holding && this.reaches(p) && (p.kind === 'spike' ? b.z < w.z + CONTACT.spike.z - 0.6 : left < -0.085)) this.swingNow(p, this.drag, -0.15);
    }
    if (p.kind === 'spike' && this.brain[other(w.side)]) this.thinkBlock(p, w);
  }

  // ---------- the computer ----------

  private think(p: Plan, left: number): void {
    const w = p.who, sk = this.skill[w.side], foe = other(w.side);
    if (p.kind === 'spike') {
      if (!w.air) { if (left <= JUMP_UP + this.ai.jump) this.leap(w, p.x - CONTACT.spike.dx * dirOf(w.side), Math.max(0.2, left)); return; }
      if (left > this.ai.err * 0.8 || w.swung || !this.reaches(p)) return;
      const back = this.team(foe).find((q) => q.role === 'back')!, wall = this.team(foe).find((q) => q.role === 'net')!, from = this.ball, dir = dirOf(w.side);
      const up = wall.air && wall.z > 0.45, min = this.steepest(from, dir, this.speedFrom(from.z, sk)) ?? 9, d = Math.abs(back.x);
      let shot: Shot = { type: 'hit', depth: Math.random() < sk.smart ? (d - min > HALF - 0.4 - d ? rand(min, min + 0.6) : rand(HALF - 1.1, HALF - 0.3)) : rand(min, HALF - 0.3) };
      if (min > HALF || (up && Math.random() < sk.sees) || Math.random() < 0.08) shot = { type: 'arc', x: dir * (d > 4 ? rand(1.8, 3) : rand(4.8, 6.2)), z: BALL_R, apex: Math.max(from.z + 0.4, 3.6), g: ROLL_G };
      this.strike(p, shot, null, this.ai.err);
      return;
    }
    if (left > this.ai.err || !this.reaches(p)) { if (left < -0.25) this.plan = null; return; }
    this.strike(p, null, null, -this.ai.err);
  }

  /** The other side's blocker, watching the hitter leave the sand. */
  private thinkBlock(p: Plan, w: Player): void {
    const s = other(w.side), sk = this.skill[s], b = this.team(s).find((q) => q.role === 'net')!;
    if (w.air && !this.ai.seen) { this.ai.seen = true; this.blockAt = Math.random() < sk.block ? this.t + Math.max(0, sk.blockLag + bell() * 0.19) : null; }
    if (this.blockAt !== null && this.t >= this.blockAt) { this.blockAt = null; if (Math.abs(b.x) < 1.4) this.leap(b, -dirOf(s) * 0.5); }
    void p;
  }

  // ---------- net and block ----------

  private checkBlock(x0: number): boolean {
    const b = this.ball;
    if (this.lastKind !== 'spike' || this.hitWall) return false;
    const w = this.team(other(this.side)).find((q) => q.role === 'net')!, wall = dirOf(w.side) * 0.12; // hands over the net
    if ((x0 - wall) * (b.x - wall) > 0 || !w.air || w.z < 0.12 || Math.abs(w.x) > 1.1) return false;
    const over = w.z + BLOCK_HAND - b.z;
    if (over < -0.02 || b.z < NET_TOP - 0.1) return false;
    this.hitWall = true;
    if (over > 0.1 && Math.random() < 0.9) { // stuffed
      b.x = x0; b.vx *= -rand(0.25, 0.45); b.vz = -rand(5.5, 9); b.g = G;
      this.side = w.side; this.touches = 3; this.lastKind = 'block'; this.last = w;
      this.events.push({ type: 'stuff', x: b.x, z: b.z, side: w.side });
    } else { // off the fingertips: up and slower, still in play
      b.vx *= rand(0.25, 0.4); b.vz = rand(4, 6); b.g = G;
      this.events.push({ type: 'touchblock', x: b.x, z: b.z, side: w.side });
    }
    this.hard = false;
    this.assign();
    return true;
  }

  private checkNet(x0: number): void {
    const b = this.ball;
    if (x0 * b.x > 0 || x0 === b.x) return;
    if (b.z > NET_TOP + BALL_R * 0.4) { this.crossings++; return; }
    b.x = Math.sign(x0) * 0.12; b.vx *= -0.12; b.vz = Math.min(0, b.vz) * 0.3; b.g = G;
    this.hard = false;
    this.netted = true;
    this.events.push({ type: 'net', x: 0, z: b.z, side: x0 < 0 ? 'you' : 'cpu' });
    this.assign();
  }

  private land(): void {
    const b = this.ball, on: Side = b.x < 0 ? 'you' : 'cpu', good = Math.abs(b.x) <= HALF + BALL_R, k = this.lastKind;
    let title = 'POINT', detail = '', winner = good ? other(on) : other(this.side);
    if (!good && this.hitWall && k === 'spike') { winner = this.side; title = 'OFF THE BLOCK!'; detail = 'AND OUT'; } // they touched it last
    else if (good && on !== this.side) {
      if (k === 'block') { title = 'STUFFED!'; detail = 'RIGHT BACK DOWN'; }
      else if (k === 'spike' && this.hard) { title = this.lastGrade === 'perfect' ? 'CRUSHED!' : 'KILL!'; detail = Math.abs(b.x) > 5.6 ? 'DEEP CORNER' : Math.abs(b.x) < 3.6 ? 'STRAIGHT DOWN' : ''; }
      else if (k === 'spike') { title = this.hitWall ? 'OFF THE BLOCK!' : 'OVER THE TOP!'; }
      else if (k === 'serve') { title = 'ACE!'; detail = 'NOBODY TOUCHED IT'; }
      else { title = 'IT DROPS!'; }
    } else if (this.netted) { title = 'NET!'; detail = this.side === 'you' ? 'HIT IT HIGHER' : ''; }
    else if (!good) { title = 'OUT!'; }
    else { title = 'DROPPED!'; }
    b.z = BALL_R;
    this.events.push({ type: 'land', x: b.x, z: 0, side: on, hard: this.hard });
    b.vz = this.hard ? 3.6 : 2.2; b.vx *= 0.3; b.g = G;
    this.finish(winner, title, detail);
  }
  private finish(winner: Side, title: string, detail: string): void {
    this.result = { winner, title, detail };
    this.phase = 'dead';
    this.plan = this.queued = this.jumpAt = null;
    this.holding = false;
    for (const p of this.players) if (this.t >= p.downUntil) this.pose(p, p.side === winner ? 'cheer' : 'sad', 9);
  }
  private roll(dt: number): void {
    const b = this.ball;
    b.x += b.vx * dt; b.z += b.vz * dt; b.vz -= G * dt;
    if (b.z < BALL_R) { b.z = BALL_R; b.vz = Math.abs(b.vz) > 0.8 ? -b.vz * 0.4 : 0; b.vx *= 0.55; }
  }

  // ---------- players ----------

  private pose(p: Player, pose: Pose, secs: number): void { p.pose = pose; p.poseAt = this.t; p.poseUntil = this.t + secs; }

  /** Up he goes, drifting so he's under the ball when it gets there. */
  private leap(p: Player, toX: number, secs = 0.4): void {
    if (p.air || this.t < p.downUntil) return;
    p.air = true;
    p.swung = false;
    p.vz = JUMP_V;
    p.vx = clamp((toX - p.x) / secs, -4.5, 4.5);
    this.pose(p, this.plan?.who === p ? 'cock' : 'block', 2);
    this.events.push({ type: 'jump', x: p.x, z: 0, side: p.side });
  }

  private walk(p: Player, dt: number): void {
    const dir = dirOf(p.side);
    if (p.air) {
      p.x += p.vx * dt; p.z += p.vz * dt; p.vz -= JUMP_G * dt;
      if (p.x * dir > -0.3) { p.x = -dir * 0.3; p.vx = 0; }
      if (p.z <= 0) { p.z = 0; p.air = false; p.vz = 0; p.vx *= 0.3; if (this.phase !== 'dead') this.pose(p, 'land', 0.18); }
      return;
    }
    if (this.t < p.downUntil) { p.x += p.vx * dt; p.vx *= Math.exp(-6 * dt); return; }
    if (this.phase === 'dead') { p.vx = 0; if (p.pose === 'cheer') p.z = Math.abs(Math.sin(this.t * 7 + p.home)) * 0.25; return; }
    const goal = this.phase === 'serve' ? p.x : this.goalFor(p), d = goal - p.x, top = this.legs(p.side) * (this.t < p.poseUntil && p.pose !== 'platform' && p.pose !== 'hands' ? 0.45 : 1);
    const want = this.t < p.reactAt && this.plan?.who === p ? 0 : clamp(d * 9, -top, top);
    p.vx += clamp(want - p.vx, -ACCEL * dt, ACCEL * dt);
    p.x += p.vx * dt;
    if (p.x * dir > -0.3) p.x = -dir * 0.3;
    p.run += Math.abs(p.vx) * dt;
    const soon = this.plan?.who === p ? this.plan.t - this.t : 9;
    p.face = Math.abs(p.vx) > 2.4 && soon > 0.3 ? Math.sign(p.vx) : dir;
    if (this.t >= p.poseUntil) { // getting ready for it
      const near = this.plan?.who === p && soon < 0.55 && Math.abs(p.vx) < 3.2;
      p.pose = this.phase === 'serve' && p === this.server ? 'serve' : near ? (this.plan!.kind === 'spike' ? 'load' : this.plan!.z > 1.8 ? 'hands' : 'platform') : 'ready';
    }
  }

  /** Long rallies tire everyone, so they end. */
  private legs(s: Side): number { return this.skill[s].speed * clamp(1 - (this.crossings - 3) * 0.08, 0.35, 1); }
  private goalFor(p: Player): number {
    const dir = dirOf(p.side), q = this.plan;
    if (!q) return p.x;
    if (q.who === p) {
      if (q.kind !== 'spike') return q.x - dir * CONTACT[q.kind].dx;
      const left = q.t - this.t; // wait back, then run in
      return q.x - dir * (left > 0.8 ? 2.6 : 1.1);
    }
    if (q.who.side === p.side) return -dir * (q.used === 0 ? 1.95 : q.used === 1 ? 3.7 : 3.2);
    if (p.role === 'net') return -dir * 0.55;
    return -dir * p.home;
  }

  /** Where the ball would go if you let go now, for the dotted line. */
  preview(): { flight: Ball; secs: number; land: number; kind: Kind; ready: boolean } | null {
    const p = this.plan, m = this.mode;
    if (!p || (m !== 'hit' && m !== 'spike') || (m === 'spike' && (!p.who.air || p.who.swung))) return null;
    const ready = this.reaches(p), b = this.ball, from = m === 'spike' ? (ready ? { x: b.x, z: b.z } : { x: p.x, z: p.z }) : this.t > p.t ? { x: b.x, z: b.z } : { x: p.x, z: p.z };
    const shot = this.shotFor(p.kind, this.drag, from, 'you'), flight = this.flight(from, shot, 'you'), z = shot.type === 'arc' ? shot.z : BALL_R;
    return { flight, secs: this.timeDown(z, flight) ?? 0, land: this.at(this.timeDown(BALL_R, flight) ?? 0, flight).x, kind: p.kind, ready };
  }
}
