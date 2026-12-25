// Screens, the finger, the camera, and everything that makes a hit feel like a hit.
import { drawBody, ease, snap } from './body.ts';
import { C, W } from './config.ts';
import { drawText } from './font.ts';
import { Match } from './match.ts';
import { type View, ballArt, blockShade, drawBeach, drawNet, drawSand, drawSky, flatRing, near, ring, sandOf, shadow, sx, sy, tintOf } from './scene.ts';
import { type Move, OPTIONS, SPEED, type Settings, cycle, loadSeen, loadSettings, saveSeen, saveSettings, valueName } from './settings.ts';
import { BLOCK_WIDE, BUFFER, type Call, GOOD, type Grade, JUMP_UP, LEVELS, PERFECT, type P3, type Player, type ServeStyle, Sim, type SimEvent } from './sim.ts';
import { Sound } from './sound.ts';
import { type Vec, clamp, lerp, rand } from './util.ts';

type Ctx = CanvasRenderingContext2D;
interface Button { id: string; x: number; y: number; w: number; h: number; label: string; value?: string; big?: boolean; on?: boolean }
interface Bit extends P3 { vx: number; vy: number; vz: number; life: number; age: number; size: number; c: string; g: number }
interface Word extends P3 { text: string; age: number; c: string; scale: number }
interface Wave extends P3 { age: number; r: number; c: string }

const LEARNED = 4; // do a thing this often and its hint goes away
const ZOOM = 0.8; // the whole court nearly fits, so the camera can stay still
const HOLD = 1.6; // seconds to enjoy a point before the next serve
const GRADE: Record<Grade, [string, string]> = { perfect: ['PERFECT!', C.green], good: ['GOOD', C.white], early: ['EARLY', C.orange], late: ['LATE', C.orange] };

/** Text you can read on anything. */
function label(ctx: Ctx, text: string, x: number, y: number, scale: number, color: string, align: 'left' | 'center' | 'right' = 'center'): void {
  const o = Math.max(1, Math.round((2 * scale) / 3));
  for (const [a, b] of [[-o, 0], [o, 0], [0, -o], [0, o], [o, o], [-o, o], [0, o * 2], [o, o * 2]]) drawText(ctx, text, x + a, y + b, { scale, color: C.ink, align });
  drawText(ctx, text, x, y, { scale, color, align });
}

export class Game {
  screen: 'title' | 'play' | 'over' = 'title';
  paused = false;
  settings: Settings = loadSettings();
  sim = new Sim();
  match = new Match(7);
  practice = false;
  private style: ServeStyle = 'float'; // the serve you picked last
  tally = { hits: 0, kills: 0, run: 0, best: 0 };
  seen = loadSeen();
  view: View = { h: 768, ground: 460, cam: 0, zoom: 0.8, lift: 0 };
  private pan = { cam: 0, zoom: 0 }; // how fast the camera is moving
  private flying: Record<string, boolean> = {}; // who is in the middle of a dive
  private call: Call = 'line'; // the block you picked last
  private sound = new Sound();
  private clock = 0;
  private finger: Vec | null = null;
  private pressed: string | null = null; // a menu button under the finger
  private stop = 0; // hit-stop: the world freezes for a moment
  private rate = 1;
  private shake = 0;
  private netShake = 0;
  private hype = 0;
  private flash: Record<string, number> = {};
  private after = 0; // seconds since the point ended
  private bits: Bit[] = [];
  private words: Word[] = [];
  private waves: Wave[] = [];
  private dents: { x: number; y: number; r: number }[] = [];
  private trail: (P3 & { age: number; hot: number })[] = [];
  private hot = 0; // how hot the ball's trail is
  private spin = 0;
  private kmh = 0;

  constructor() { this.sound.on = this.settings.sound === 'on'; this.demo(); }
  resize(h: number): void { this.view.h = h; this.view.ground = Math.round(h * 0.6); }

  // ---------- starting things ----------

  /** The computer plays itself behind the title. */
  private demo(): void {
    this.screen = 'title';
    this.paused = this.practice = false;
    this.sim = new Sim();
    this.sim.brain.you = true;
    this.sim.skill.cpu = LEVELS.pro;
    this.match = new Match(99);
    this.rally();
  }
  play(practice = false): void {
    this.screen = 'play';
    this.paused = false;
    this.practice = practice;
    this.sim = new Sim();
    this.sim.practice = practice;
    this.sim.skill.cpu = LEVELS[this.settings.level];
    this.match = new Match(Number(this.settings.target));
    this.match.serving = 'you';
    this.tally = { hits: 0, kills: 0, run: 0, best: 0 };
    this.rally();
    Object.assign(this.view, practice ? { cam: 0.45, zoom: ZOOM } : { cam: -0.7, zoom: 0.69 });
    this.pan = { cam: 0, zoom: 0 };
    if (!practice) this.sound.whistle();
  }
  private rally(): void {
    this.sim.style = this.style;
    this.sim.call.you = this.call;
    this.sim.start(this.match.serving, this.match.server);
    this.after = 0;
    this.hot = 0;
    this.trail = [];
  }

  // ---------- the finger ----------

  pointerDown(p: Vec): void {
    this.sound.unlock();
    this.finger = p;
    const b = this.buttons().find((q) => p.x >= q.x && p.x <= q.x + q.w && p.y >= q.y && p.y <= q.y + q.h);
    this.pressed = b?.id ?? null;
    if (b && (b.id === 'line' || b.id === 'cross')) { this.call = b.id; this.sim.setCall(b.id); this.did('call'); this.sound.tick(); return; } // no waiting for the finger to lift
    if (b || this.screen !== 'play' || this.paused) return;
    if (this.sim.phase === 'dead') { if (this.after > 0.75) this.after = HOLD; return; } // tap to get on with it
    const m = this.sim.mode, up = this.sim.blocker.air;
    this.sim.press();
    if (m === 'spike') this.did('jump');
    if (m === 'serve') this.style = this.sim.style;
    if (m === 'block' && !up && this.sim.blocker.air) this.did('block');
  }
  pointerMove(p: Vec): void {
    if (!this.finger || this.pressed) return;
    this.sim.move(p.x - this.finger.x, this.finger.y - p.y);
  }
  pointerUp(p: Vec): void {
    this.sound.unlock();
    const b = this.pressed ? this.buttons().find((q) => q.id === this.pressed) : null;
    if (b && p.x >= b.x - 8 && p.x <= b.x + b.w + 8 && p.y >= b.y - 8 && p.y <= b.y + b.h + 8) this.click(b.id);
    else if (this.finger && !this.pressed && this.screen === 'play' && !this.paused) {
      if (this.sim.mode === 'hit') { const left = this.sim.plan!.t - this.sim.t; if (left > BUFFER && left < 0.7) this.words.push({ text: 'TOO SOON', x: this.sim.plan!.x, y: this.sim.plan!.y, z: this.sim.plan!.z + 0.6, age: 0, c: C.orange, scale: 3 }); }
      if (this.sim.sliding && Math.abs(p.x - this.finger.x) > 12) this.did('slide');
      this.sim.release();
    }
    this.finger = this.pressed = null;
  }
  pointerLost(): void { this.finger = this.pressed = null; this.sim.holding = false; }
  private did(m: Move): void { this.seen[m] = (this.seen[m] ?? 0) + 1; if (this.seen[m]! <= LEARNED) saveSeen(this.seen); }

  private buttons(): Button[] {
    const { h } = this.view, x = 46, w = W - 92;
    const opt = (k: keyof Settings, bx: number, by: number, bw: number): Button => ({ id: k, x: bx, y: by, w: bw, h: 30, label: OPTIONS[k].label, value: valueName(this.settings, k) });
    if (this.screen === 'title') {
      const y = h - 320;
      return [
        { id: 'play', x, y, w, h: 58, label: 'PLAY', big: true }, { id: 'practice', x, y: y + 66, w, h: 44, label: 'SPIKE PRACTICE' },
        ...(Object.keys(OPTIONS) as (keyof Settings)[]).map((k, i) => opt(k, x, y + 118 + i * 33, w)),
      ];
    }
    if (this.screen === 'over') return [{ id: 'play', x, y: h * 0.42, w, h: 58, label: 'REMATCH', big: true }, { id: 'menu', x, y: h * 0.42 + 68, w, h: 44, label: 'MENU' }];
    if (this.paused) { const y = h * 0.34; return [{ id: 'resume', x, y, w, h: 58, label: 'RESUME', big: true }, opt('speed', x, y + 72, w), opt('sound', x, y + 112, w), { id: 'menu', x, y: y + 156, w, h: 44, label: 'QUIT' }]; }
    const pause: Button = { id: 'pause', x: W - 52, y: 8, w: 44, h: 44, label: '' };
    const bw = w / 2 - 6, by = h - 76, on = this.sim.style, c = this.sim.call.you;
    if (this.sim.calling) return [pause, { id: 'line', x, y: by, w: bw, h: 52, label: '1 LINE', on: c === 'line' }, { id: 'cross', x: x + bw + 12, y: by, w: bw, h: 52, label: '2 CROSS', on: c === 'cross' }]; // their ball: pick your block
    if (this.sim.mode !== 'serve') return [pause];
    return [pause, { id: 'float', x, y: by, w: bw, h: 52, label: 'FLOAT', on: on === 'float' }, { id: 'jump', x: x + bw + 12, y: by, w: bw, h: 52, label: 'JUMP', on: on === 'jump' }];
  }
  private click(id: string): void {
    if (id === 'line' || id === 'cross') return; // done when it was pressed
    if (id in OPTIONS) { cycle(this.settings, id as keyof Settings); saveSettings(this.settings); this.sound.on = this.settings.sound === 'on'; this.sound.unlock(); }
    else if (id === 'float' || id === 'jump') { this.style = id; this.sim.pickServe(id); }
    else if (id === 'play') this.play();
    else if (id === 'practice') this.play(true);
    else if (id === 'pause') this.paused = true;
    else if (id === 'resume') this.paused = false;
    else if (id === 'menu') this.demo();
    this.sound.tick();
  }

  // ---------- each frame ----------

  /** How fast time runs: it hangs while you're up there, and right after the ball lands. */
  private tempo(): number {
    const s = this.sim, p = s.plan;
    if (s.phase === 'dead') return this.after < 0.45 && this.screen === 'play' ? 0.35 : 1;
    if (this.screen !== 'play' || !p) return 1;
    if (s.phase === 'toss') return p.who.side === 'you' && p.t - s.t < 0.35 ? 0.7 : 1;
    if (s.hanging) return 0.5;
    if (p.who.side === 'you' && p.who.dive > s.t) return 0.45; // full stretch
    if (p.who.side === 'you' && p.used === 0 && s.hard) return 0.6; // digging a spike
    if (p.who.side === 'cpu' && p.kind === 'spike' && p.who.air) return 0.7;
    return 1;
  }

  update(dt: number): void {
    this.clock += dt;
    if (this.paused || this.screen === 'over') { this.hype = Math.max(0, this.hype - dt); return; }
    this.shake = Math.max(0, this.shake - dt * 22);
    this.netShake = Math.max(0, this.netShake - dt * 1.6);
    this.hype = Math.max(0, this.hype - dt * 0.5);
    for (const k in this.flash) this.flash[k] = Math.max(0, this.flash[k] - dt);
    if (this.stop > 0) { this.stop -= dt; return; }
    this.rate = lerp(this.rate, this.tempo(), 1 - Math.exp(-18 * dt));
    const s = this.sim, step = dt * SPEED[this.settings.speed] * this.rate;
    s.update(step);
    for (const e of s.events) this.happened(e);
    s.events = [];
    for (const p of s.players) ease(p, s.t, step, s.holding && s.plan?.who === p);
    for (const p of s.players) { // a dive ends in a spray of sand
      const up = p.dive > 0 && p.z > 0;
      if (this.flying[p.id] && !up) { this.puff({ x: p.x + p.face * 0.6, y: p.y }, 20, 2.8); this.dents.push({ x: p.x, y: p.y, r: 15 }); if (this.screen === 'play') this.sound.sand(false); }
      this.flying[p.id] = up;
    }
    this.effects(step);
    this.follow(dt);
    if (s.phase === 'dead') {
      if (!this.after) this.scored();
      this.after += dt;
      if (this.after >= HOLD) { if (this.match.winner && !this.practice) { this.screen = 'over'; this.finger = null; this.hype = 1; } else this.rally(); }
    }
  }
  private scored(): void {
    const s = this.sim, r = s.result!, yours = r.winner === 'you';
    if (this.practice) {
      this.tally.hits++;
      if (yours) { this.tally.kills++; this.tally.run++; this.tally.best = Math.max(this.tally.best, this.tally.run); } else this.tally.run = 0;
    } else this.match.point(r.winner);
    if (yours) this.hype = 1;
    if (this.screen !== 'play') return;
    this.sound.crowd(yours ? 0.9 : 0.25);
    this.sound.point(yours);
    if (this.match.winner) this.sound.whistle();
  }

  private happened(e: SimEvent): void {
    const live = this.screen === 'play', snd = this.sound, mine = e.side === 'you', s = this.sim;
    const say = (g: Grade) => { if (mine && live) this.words.push({ text: GRADE[g][0], x: e.x, y: e.y, z: e.z + 0.55, age: 0, c: GRADE[g][1], scale: g === 'perfect' && e.type === 'spike' ? 4.5 : 3 }); };
    if (e.type === 'jump') { this.puff(e, 6, 1.4); if (live) snd.jump(); }
    else if (e.type === 'spike') {
      const k = e.grade === 'perfect' ? 1 : e.grade === 'good' ? 0.6 : 0.25, w = s.last;
      this.hot = e.roll ? 0 : k;
      this.kmh = Math.round(e.power * 3.6);
      this.trail = [];
      if (!e.roll) { this.stop = 0.03 + k * 0.07; this.shake = k * 3; this.star(e, 8 + k * 14); if (w) this.flash[w.id] = 0.04; }
      if (w) snap(w);
      this.waves.push({ x: e.x, y: e.y, z: e.z, age: 0, r: e.roll ? 16 : 26 + k * 26, c: k === 1 ? C.yellow : C.white });
      if (live) { if (e.roll) snd.set(true); else snd.spike(k); if (mine && k === 1 && !e.roll) navigator.vibrate?.(25); }
      say(e.grade);
      if (mine && live) this.did(e.roll ? 'soft' : 'spike');
    } else if (e.type === 'pass' || e.type === 'set' || e.type === 'free') {
      const g = e.grade ?? 'good', dig = e.type === 'pass' && this.hot > 0, dived = s.last?.pose === 'dive';
      this.hot = 0;
      this.waves.push({ x: e.x, y: e.y, z: e.z, age: 0, r: g === 'perfect' ? 30 : 18, c: g === 'perfect' && mine ? C.green : C.white });
      if (e.type !== 'set') this.puff(s.last ?? e, 3, 0.8);
      if (live) { if (e.type === 'set') snd.set(g === 'perfect'); else snd.bump(g === 'perfect'); }
      if (mine && live && dig && (g === 'perfect' || g === 'good')) { // you got a spike up
        this.words.push({ text: dived ? 'WHAT A DIG!' : 'DIG!', x: e.x, y: e.y, z: e.z + 0.9, age: 0, c: C.yellow, scale: 4 });
        this.stop = dived ? 0.07 : 0.04; this.hype = dived ? 0.5 : 0.25; snd.crowd(dived ? 0.5 : 0.2);
      } else say(g);
      if (mine && live && !this.practice) this.did(e.type === 'set' ? 'set' : 'pass');
    } else if (e.type === 'serve') {
      const jump = e.style === 'jump', k = e.grade === 'perfect' ? 1 : e.grade === 'good' ? 0.6 : 0.25;
      this.hot = jump ? k : 0; this.kmh = Math.round(e.power * 3.6); this.trail = [];
      if (jump) { this.stop = 0.03 + k * 0.05; this.shake = k * 2; this.star(e, 6 + k * 10); }
      if (s.last) snap(s.last);
      this.waves.push({ x: e.x, y: e.y, z: e.z, age: 0, r: jump ? 26 + k * 20 : 20, c: k === 1 ? C.yellow : C.white });
      if (live) { if (jump) snd.spike(k); else snd.bump(k === 1); }
      say(e.grade);
      if (mine && live) this.did('serve');
    } else if (e.type === 'toss') { if (live) snd.jump(); }
    else if (e.type === 'wobble') { this.waves.push({ x: e.x, y: e.y, z: e.z, age: 0, r: 13, c: C.sky }); if (live) snd.wobble(); }
    else if (e.type === 'dive') { this.puff(e, 12, 2); if (live) snd.jump(); }
    else if (e.type === 'whiff') { if (live) snd.miss(); this.words.push({ text: 'MISSED', x: e.x, y: e.y, z: e.z, age: 0, c: C.hot, scale: 3 }); }
    else if (e.type === 'net') { this.netShake = 1; this.hot = 0; if (live) snd.net(); }
    else if (e.type === 'stuff' || e.type === 'touchblock') {
      const big = e.type === 'stuff';
      this.stop = big ? 0.1 : 0.04; this.shake = big ? 4 : 1; this.hot = 0; this.netShake = 0.5;
      this.star(e, big ? 20 : 9);
      this.waves.push({ x: e.x, y: e.y, z: e.z, age: 0, r: big ? 48 : 26, c: C.white });
      if (live) snd.block();
      if (live && !big) this.words.push({ text: 'TOUCHED', x: e.x, y: e.y, z: e.z + 0.5, age: 0, c: C.white, scale: 3 });
    } else if (e.type === 'land') {
      this.puff(e, e.hard ? 34 : 12, e.hard ? 4.6 : 2);
      this.dents.push({ x: e.x, y: e.y, r: e.hard ? 11 : 7 });
      if (e.hard) { this.shake = 4; this.stop = 0.05; }
      if (live) snd.sand(e.hard);
    }
    if (this.dents.length > 14) this.dents.shift();
  }

  private puff(at: { x: number; y: number }, n: number, v: number): void {
    const c = sandOf(this.settings.beach);
    for (let i = 0; i < n; i++) this.bits.push({ x: at.x + rand(-0.12, 0.12), y: at.y, z: 0.02, vx: rand(-v, v) * 0.6, vy: rand(-v, v) * 0.6, vz: rand(0.3, v), life: rand(0.3, 0.75), age: 0, size: Math.random() < 0.35 ? 4 : 2, c: i % 3 ? c : '#fff0cf', g: 9.8 });
  }
  private star(at: P3, n: number): void {
    for (let i = 0; i < n; i++) { const a = Math.random() * 6.28, v = rand(2, 7); this.bits.push({ x: at.x, y: at.y, z: at.z, vx: Math.cos(a) * v, vy: 0, vz: Math.sin(a) * v, life: rand(0.12, 0.3), age: 0, size: Math.random() < 0.4 ? 4 : 2, c: [C.white, C.yellow, C.orange][i % 3], g: 2 }); }
  }
  private effects(dt: number): void {
    const b = this.sim.ball;
    this.spin += (b.vx * 1.6 + (this.hot ? 8 * Math.sign(b.vx) : 0)) * dt * 2.4;
    for (const t of this.trail) t.age += dt;
    this.trail = this.trail.filter((t) => t.age < 0.17);
    if (this.sim.phase === 'rally') this.trail.push({ x: b.x, y: b.y, z: b.z, age: 0, hot: this.hot });
    for (const p of this.bits) { p.age += dt; p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; p.vz -= p.g * dt; if (p.z < 0) { p.z = 0; p.vx *= 0.7; p.vy *= 0.7; p.vz = 0; } }
    this.bits = this.bits.filter((p) => p.age < p.life);
    for (const w of this.words) w.age += dt;
    this.words = this.words.filter((w) => w.age < 0.8);
    for (const w of this.waves) w.age += dt;
    this.waves = this.waves.filter((w) => w.age < 0.22);
  }

  /** The camera looks where the next thing happens. */
  private follow(dt: number): void {
    const s = this.sim, p = s.plan;
    let to = this.view.cam, zoom = ZOOM;
    if (this.practice) to = 0.45;
    else if (s.phase === 'serve' || s.phase === 'toss') { const jump = s.style === 'jump'; to = (jump ? 1 : 0.7) * (s.serving === 'cpu' ? 1 : -1); zoom = jump ? 0.65 : 0.69; } // back a little, so the server fits
    else if (p) to = (p.who.side === 'you') === (p.kind === 'spike') ? 0.45 : -0.45; // a slow lean to the side it's heading for, once a side
    // a soft spring: it never jerks
    for (const [k, goal] of [['cam', to], ['zoom', zoom]] as const) { this.pan[k] += ((goal - this.view[k]) * 6.5 - this.pan[k] * 5.1) * dt; this.view[k] += this.pan[k] * dt; }
    this.view.lift = this.screen === 'title' ? 120 : 0;
  }

  // ---------- drawing ----------

  render(ctx: Ctx): void {
    const v = this.view, s = this.sim, b = s.ball, beach = this.settings.beach, play = this.screen === 'play';
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.imageSmoothingEnabled = false;
    ctx.fillStyle = sandOf(beach);
    ctx.fillRect(0, 0, W, v.h);
    drawSky(ctx, v, beach);
    ctx.translate(0, -v.lift);
    drawBeach(ctx, v, beach, this.clock, this.hype); // only the court shakes
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.translate(Math.round(rand(-1, 1) * this.shake), Math.round(rand(-1, 1) * this.shake) - v.lift);
    drawSand(ctx, v, beach);
    if (play && this.rings) this.renderShade(ctx);
    for (const d of this.dents) shadow(ctx, sx(v, d.x, d.y), sy(v, 0, d.y), d.r * near(v, d.y), 0.15);
    for (const p of s.players) shadow(ctx, sx(v, p.x, p.y), sy(v, 0, p.y), (17 - p.z * 5) * near(v, p.y), 0.3);
    if (play) this.renderAim(ctx, true);
    shadow(ctx, sx(v, b.x, b.y), sy(v, 0, b.y), (9.5 - Math.min(3.5, b.z * 0.7)) * near(v, b.y), 0.5);
    // the net stands between the two sides, so whichever side the camera is on is drawn in front of it; within a side, far to near
    const mine = this.active(), front = (x: number) => x * v.cam >= 0;
    const things = [...s.players.map((p) => ({ x: p.x, y: p.y, draw: () => drawBody(ctx, p, sx(v, p.x, p.y), sy(v, p.z, p.y), near(v, p.y), p === mine ? '#ffffff' : '', this.flash[p.id] ?? 0) })), { x: b.x, y: b.y + 0.3, draw: () => this.renderBall(ctx) }].sort((p, q) => p.y - q.y);
    for (const t of things) if (!front(t.x)) t.draw();
    drawNet(ctx, v, this.netShake);
    for (const t of things) if (front(t.x)) t.draw();
    for (const p of this.bits) { ctx.fillStyle = p.c; const q = p.age > p.life * 0.6 ? Math.max(1, p.size / 2) : p.size; ctx.fillRect(Math.round(sx(v, p.x, p.y)), Math.round(sy(v, p.z, p.y)) - 2, q, q); }
    for (const w of this.waves) ring(ctx, sx(v, w.x, w.y), sy(v, w.z, w.y), w.r * (0.35 + 0.65 * Math.sqrt(w.age / 0.22)), w.age < 0.08 ? 3 : 2, w.c);
    if (tintOf(beach)) { ctx.fillStyle = tintOf(beach); ctx.fillRect(-9, -9, W + 18, v.h + v.lift + 18); }
    if (play) { this.renderCues(ctx); this.renderAim(ctx, false); }
    for (const w of this.words) label(ctx, w.text, clamp(Math.round(sx(v, w.x, w.y)), 60, W - 60), Math.round(sy(v, w.z, w.y) - 26 - Math.min(1, w.age * 6) * 14), w.scale, w.c);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    this.renderScreens(ctx);
  }

  /** Whoever your finger is working. */
  private active(): Player | null {
    const s = this.sim, p = s.plan;
    if (this.screen !== 'play' || s.phase === 'dead') return null;
    if (s.mode === 'serve') return s.server;
    if (!p) return null;
    if (p.who.side === 'you') return p.who;
    return p.kind === 'spike' && p.t - s.t < 0.7 && !s.sliding ? s.blocker : s.digger;
  }

  /** What the block takes away, on whichever side is about to be hit at. */
  private renderShade(ctx: Ctx): void {
    const s = this.sim, p = s.plan;
    if (s.phase !== 'rally' || p?.kind !== 'spike' || this.practice) return;
    const you = p.who.side === 'you', wall = you ? s.players[2] : s.blocker;
    if (Math.abs(wall.x) < 1.3) blockShade(ctx, this.view, p, wall.y, BLOCK_WIDE[s.call[wall.side]], you ? 'rgba(200,40,70,0.2)' : 'rgba(30,70,200,0.2)');
  }

  private renderBall(ctx: Ctx): void {
    const v = this.view, b = this.sim.ball;
    for (const t of this.trail) {
      const k = 1 - t.age / 0.17, r = Math.max(1, Math.round(k * (t.hot ? 7 : 4) * near(v, t.y)));
      ctx.fillStyle = t.hot >= 1 ? (k > 0.6 ? '#fff2a8' : k > 0.3 ? C.orange : C.red) : t.hot ? '#ffffff' : 'rgba(255,255,255,0.35)';
      if (t.hot || k > 0.5) ctx.fillRect(Math.round(sx(v, t.x, t.y)) - r, Math.round(sy(v, t.z, t.y)) - r, r * 2, r * 2);
    }
    const r = Math.max(4, Math.round(8.2 * near(v, b.y)));
    ctx.drawImage(ballArt(this.spin, r), Math.round(sx(v, b.x, b.y)) - r - 2, Math.round(sy(v, b.z, b.y)) - r - 2);
  }
  /** Timing rings and jump arrows: help for beginners. */
  private get rings(): boolean { const r = this.settings.rings; return r === 'on' || (r === 'easy' && this.settings.level === 'rookie'); }

  /** The ring where your hands meet the ball: let go as the outer one closes on it. */
  private renderCues(ctx: Ctx): void {
    const s = this.sim, v = this.view, p = s.plan, m = s.mode;
    if (!p || s.phase === 'dead') return;
    const help = this.rings, left = p.t - s.t, arrow = (x: number, y: number, dir: 0 | 1 | 2, c: string) => { // up, left, right
      for (const [o, k] of [[2, C.ink], [0, c]] as const) for (let i = 0; i < 7; i++) { ctx.fillStyle = k; if (dir === 0) ctx.fillRect(x - i - o, y + i - o, i * 2 + 1 + o * 2, 1 + o * 2); else ctx.fillRect(dir === 1 ? x + i - o : x - i - o, y - i - o, 1 + o * 2, i * 2 + 1 + o * 2); }
    };
    if (help && (m === 'hit' || m === 'spike')) {
      const x = sx(v, p.x, p.y), y = sy(v, p.z, p.y), off = Math.abs(left), c = off <= PERFECT ? C.green : off <= GOOD ? C.yellow : C.white;
      if (left < 0.75 && left > -0.2) {
        ring(ctx, x, y, 14, 5, C.ink); ring(ctx, x, y, 14, 3, c);
        if (left > 0) { const r = 14 + left * 88; ring(ctx, x, y, r, 5, C.ink); ring(ctx, x, y, r, 3, c); }
      }
      if (m === 'spike' && !p.who.air && left < 0.75) arrow(Math.round(sx(v, p.who.x, p.who.y)), Math.round(sy(v, 2.35, p.who.y) - Math.abs(Math.sin(this.clock * 10)) * 7), 0, left < JUMP_UP + 0.16 ? C.green : C.white);
    } else if (help && m === 'block' && !s.blocker.air && left < 0.55 && !s.sliding) arrow(Math.round(sx(v, s.blocker.x, s.blocker.y)), Math.round(sy(v, 2.35, s.blocker.y) - Math.abs(Math.sin(this.clock * 10)) * 7), 0, left < 0.36 ? C.green : C.white);
    if ((m === 'wait' || m === 'block') && p.who.side === 'cpu' && !this.practice) { const x = Math.round(sx(v, s.digger.x, s.digger.y)), y = Math.round(sy(v, 0, s.digger.y)) + 6, k = s.sliding ? 24 : 21 + Math.round(Math.sin(this.clock * 6) * 2), c = s.sliding ? C.yellow : C.white; arrow(x - k, y, 1, c); arrow(x + k, y, 2, c); }
  }

  /** Where it goes if you let go now. The mark on the sand goes under the players. */
  private renderAim(ctx: Ctx, ground: boolean): void {
    const s = this.sim, v = this.view, a = s.holding ? s.preview() : null;
    if (!a) return;
    const c = a.soft || a.kind === 'pass' || a.kind === 'set' ? C.white : C.yellow;
    if (ground) {
      if (a.kind === 'pass' || a.kind === 'set') { // where they'll meet it, on the sand: a trail to it, and a ring
        const b = s.plan!, q = a.spot, x = sx(v, q.x, q.y), y = sy(v, 0, q.y);
        for (let i = 1; i < 10; i++) { const t = i / 10, X = lerp(b.x, q.x, t), Y = lerp(b.y, q.y, t); ctx.fillStyle = 'rgba(60,28,60,0.4)'; ctx.fillRect(Math.round(sx(v, X, Y)) - 2, Math.round(sy(v, 0, Y)) - 1, 4, 2); }
        flatRing(ctx, x, y, 15 * near(v, q.y) * 1.2, a.spot.x > 0 ? C.orange : C.white);
        return;
      }
      const k = near(v, a.land.y), x = Math.round(sx(v, a.land.x, a.land.y)), y = Math.round(sy(v, 0, a.land.y)), r = Math.round((14 + Math.sin(this.clock * 12) * 1.5) * k), m = a.soft ? C.white : C.red;
      for (const [q, f] of [[2, C.ink], [0, m]] as const) { // a cross in a ring, lying on the sand
        ctx.fillStyle = f;
        for (let i = -r; i <= r; i++) for (const d of [1, -1]) ctx.fillRect(x + i - 1 - q / 2, Math.round(y + i * 0.42 * d) - 1 - q / 2, 3 + q, 2 + q);
        for (let i = 0; i < 48; i++) { const t = (i / 48) * Math.PI * 2; ctx.fillRect(Math.round(x + Math.cos(t) * r * 1.6) - 1 - q / 2, Math.round(y + Math.sin(t) * r * 0.68) - 1 - q / 2, 2 + q, 2 + q); }
      }
      return;
    }
    const n = Math.max(6, Math.round(a.secs / 0.055)), roll = (this.clock * 3) % 1;
    for (let i = 0; i < n; i++) { const q = s.at(((i + roll) / n) * a.secs, a.flight), x = Math.round(sx(v, q.x, q.y)), z = Math.round(sy(v, q.z, q.y)); ctx.fillStyle = C.ink; ctx.fillRect(x - 3, z - 3, 6, 6); ctx.fillStyle = c; ctx.fillRect(x - 2, z - 2, 4, 4); }
    if (a.kind === 'pass' || a.kind === 'set') { // a post from the sand up to the hands shows how high and how far across
      const q = a.spot, x = Math.round(sx(v, q.x, q.y)), z = Math.round(sy(v, q.z, q.y)), foot = Math.round(sy(v, 0, q.y));
      for (let y = z + 12; y < foot - 2; y += 8) { ctx.fillStyle = C.ink; ctx.fillRect(x - 2, y - 1, 4, 6); ctx.fillStyle = C.white; ctx.fillRect(x - 1, y, 2, 4); }
      ring(ctx, x, z, 9, 4, C.ink); ring(ctx, x, z, 9, 2, c);
      if (a.kind === 'set') { const top = s.at(a.flight.vz / a.flight.g, a.flight), name = q.x > 0 ? 'OVER ON TWO' : a.apex > 5.3 ? 'HIGH' : a.apex < 4.4 ? 'QUICK' : ''; if (name) label(ctx, name, clamp(Math.round(sx(v, top.x, top.y)), 70, W - 70), Math.round(sy(v, top.z, top.y)) - 26, 3, C.yellow); }
    }
  }

  private hint(): [Move, string, string] | null {
    const s = this.sim, p = s.plan, m = s.mode, time = this.rings ? 'LET GO WHEN THE RINGS MEET' : 'LET GO AS THE BALL ARRIVES';
    if (m === 'serve') return ['serve', 'YOUR SERVE', 'PRESS AND HOLD TO TOSS IT UP'];
    if (s.phase === 'dead' || !p) return null;
    if (p.kind === 'serve') return p.who.side === 'you' ? ['serve', 'DRAG TO AIM', time] : null;
    if (m === 'spike') return !s.hanging ? ['jump', 'PRESS AND HOLD', 'TO JUMP'] : (this.seen.spike ?? 0) >= LEARNED ? ['soft', 'PULL BACK FOR A SOFT SHOT', 'OVER THE BLOCK'] : ['spike', 'DRAG TO THE SPOT YOU WANT', 'LET GO TO HIT IT!'];
    if (m === 'hit') return p.kind === 'set' ? ['set', 'DRAG UP OR DOWN ALONG THE NET', 'BACK FOR HIGH, FORWARD FOR QUICK'] : ['pass', s.hard ? 'HOLD TO DIG AND DIVE' : 'PRESS AND HOLD', time];
    if (s.calling && (this.seen.call ?? 0) < LEARNED) return ['call', 'PICK A BLOCK: LINE OR CROSS', 'YOUR DIGGER COVERS THE REST'];
    if (m === 'block' && p.t - s.t < 0.8) return ['block', 'TAP TO BLOCK', 'AS THEY SWING'];
    return p.who.side === 'cpu' && !this.practice ? ['slide', 'SLIDE YOUR FINGER ANYWHERE', 'TO MOVE YOUR DIGGER'] : null;
  }

  private renderScreens(ctx: Ctx): void {
    const { h, ground } = this.view, mid = W / 2;
    if (this.screen === 'title') {
      const y = Math.round(h * 0.07), bob = (i: number) => Math.round(Math.sin(this.clock * 2.4 + i * 0.7) * 3);
      ['BEACH', 'VBALL'].forEach((word, r) => [...word].forEach((ch, i) => label(ctx, ch, mid - 150 + i * 62 + r * 10, y + r * 86 + bob(i + r * 2), 15, r ? C.yellow : C.white, 'left')));
    } else if (this.screen === 'play') this.renderScore(ctx);
    if (this.paused || this.screen === 'over') { ctx.fillStyle = 'rgba(36,20,50,0.62)'; ctx.fillRect(0, 0, W, h); }
    if (this.paused) label(ctx, 'PAUSED', mid, h * 0.22, 9, C.white);
    if (this.screen === 'over') { const won = this.match.winner === 'you'; label(ctx, won ? 'YOU WIN!' : 'YOU LOSE', mid, h * 0.2, 9, won ? C.yellow : C.hot); label(ctx, `${this.match.score.you} - ${this.match.score.cpu}`, mid, h * 0.3, 9, C.white); }
    if (this.screen === 'play' && !this.paused) {
      const r = this.sim.result, u = this.hint();
      if (r) {
        const pop = this.after < 0.12 ? 1 : 0, scale = r.title.length > 14 ? 4.5 : r.title.length > 9 ? 6 : 9, yours = r.winner === 'you';
        label(ctx, r.title, mid, Math.round(ground * 0.34) - pop * 8, scale, yours ? C.yellow : C.hot);
        const small = this.sim.hard || r.title === 'CRUSHED!' || r.title === 'KILL!' || r.title === 'ACE!' ? `${this.kmh} KM/H${r.detail ? `  ${r.detail}` : ''}` : r.detail;
        if (small && this.after > 0.15) label(ctx, small, mid, Math.round(ground * 0.34) + 54, 3, C.white);
      } else if (u && ((this.seen[u[0]] ?? 0) < LEARNED)) { label(ctx, u[1], mid, ground + 108, 3, C.white); label(ctx, u[2], mid, ground + 130, 3, C.yellow); }
    }
    for (const b of this.buttons()) this.renderButton(ctx, b);
  }
  private renderScore(ctx: Ctx): void {
    if (this.practice) { label(ctx, `KILLS ${this.tally.kills}/${this.tally.hits}`, 14, 16, 3, C.white, 'left'); label(ctx, `IN A ROW ${this.tally.run}   BEST ${this.tally.best}`, 14, 40, 3, C.yellow, 'left'); return; }
    const m = this.match, mid = W / 2;
    label(ctx, 'YOU', mid - 100, 20, 3, C.yellow); label(ctx, 'CPU', mid + 100, 20, 3, C.hot);
    label(ctx, `${m.score.you}`, mid - 44, 14, 6, C.white); label(ctx, '-', mid, 14, 6, C.dim); label(ctx, `${m.score.cpu}`, mid + 44, 14, 6, C.white);
    if (m.matchPoint('you') || m.matchPoint('cpu')) label(ctx, 'MATCH POINT', mid, 52, 3, C.orange);
  }
  private renderButton(ctx: Ctx, b: Button): void {
    const down = this.pressed === b.id ? 2 : 0, x = Math.round(b.x), y = Math.round(b.y) + down;
    if (b.id === 'pause') { ctx.fillStyle = 'rgba(36,20,50,0.55)'; ctx.fillRect(x, y, b.w, b.h); ctx.fillStyle = C.white; ctx.fillRect(x + 14, y + 12, 6, 20); ctx.fillRect(x + 24, y + 12, 6, 20); return; }
    ctx.fillStyle = C.ink; ctx.fillRect(x - 3, y - 3, b.w + 6, b.h + 8 - down);
    const dull = b.value || b.on === false;
    ctx.fillStyle = b.big ? '#ffb400' : dull ? '#33224a' : '#2a62d8'; ctx.fillRect(x, y, b.w, b.h);
    ctx.fillStyle = b.big ? C.yellow : dull ? C.plum : '#4f8bff'; ctx.fillRect(x, y, b.w, b.h - 6);
    const ty = y + Math.round((b.h - 6 - (b.big ? 28 : 14)) / 2);
    if (b.value) { drawText(ctx, b.label, x + 12, ty, { scale: 3, color: C.dim }); drawText(ctx, b.value, x + b.w - 12, ty, { scale: 3, color: C.white, align: 'right' }); }
    else if (b.big) drawText(ctx, b.label, x + b.w / 2, ty, { scale: 6, color: C.ink, align: 'center' });
    else drawText(ctx, b.label, x + b.w / 2, ty, { scale: 3, color: C.white, align: 'center', shadow: C.ink });
  }
}
