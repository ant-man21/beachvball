// Ties it together: screens, the one-finger controls, slow motion, and drawing.
//
// Controls: one finger, and what it does follows the ball.
//   They have it        -> drag steers your defender (a floating thumbstick)
//   It's coming to you  -> drag aims the next touch; it's used when the ball gets there
//   Your third touch    -> time slows at the top of the jump; letting go swings
import { type Beach, CAST, LIGHT, backdrop, ballArt, drawDent, drawFans, drawNet, drawSurf, oval, sprite } from './art.ts';
import { C, COURT, H, HD, MID, NET, W, ZM } from './config.ts';
import { drawText, textWidth } from './font.ts';
import { Match } from './match.ts';
import { OPTIONS, SPEED, type Settings, cycle, loadSettings, saveSettings, valueName } from './settings.ts';
import { type Aim, type Athlete, BLOCK_WIDE, type Control, PERFECT, type P3, SET_HIGH, SET_LOW, SPIKE_WINDOW, type Side, Sim, offNet, shotName } from './sim.ts';
import { LEVELS } from './skill.ts';
import { type Vec, clamp, dist, lerp } from './util.ts';

type Ctx = CanvasRenderingContext2D;
type Rect = { x: number; y: number; w: number; h: number };
const hit = (r: Rect, p: Vec) => p.x >= r.x && p.x < r.x + r.w && p.y >= r.y && p.y < r.y + r.h;

const DEAD = 4; // a drag shorter than this (world px) is just a touch
const STICK = 16; // the thumbstick: this far is full speed
const POINT_OFFSET = 18; // POINT AT IT: the aim sits this far above your finger, so you can see it
/** PULL BACK: how far the aim moves for each px you pull. */
const PULL: Record<'serve' | 'pass' | 'set' | 'spike', number> = { serve: 3.4, pass: 2.2, set: 2.4, spike: 2.6 };
const LIFT_DRAG = 34; // pulling down this far is the highest set
const PAUSE: Rect = { x: 157, y: 27, w: 18, h: 13 };
const NAMES: Record<Side, string> = { you: 'CORAL', cpu: 'TIDE' };
const PLAY: Rect = { x: 25, y: 104, w: 130, h: 26 };
const ROWS = Object.keys(OPTIONS) as (keyof Settings)[];
const rowRect = (i: number): Rect => ({ x: 25, y: 138 + i * 21, w: 130, h: 18 });

interface Stats { kills: number; aces: number; blocks: number; digs: number; perfect: number }
const noStats = (): Stats => ({ kills: 0, aces: 0, blocks: 0, digs: 0, perfect: 0 });
interface Float { text: string; x: number; y: number; at: number; color: string }
interface Puff { x: number; y: number; at: number; n: number; big: number }

export class Game {
  settings = loadSettings();
  screen: 'title' | 'play' | 'over' = 'title';
  sim = new Sim();
  match = new Match(7);
  clock = 0; // real seconds, for animation
  paused = false;
  /** The finger: where it went down (or where this touch's aim started) and where it is. */
  drag: { start: Vec; cur: Vec } | null = null;
  private aimKey = ''; // which touch the drag belongs to
  private deadAt = 0;
  private scored = false;
  private dents: Vec[] = [];
  private puffs: Puff[] = [];
  private floats: Float[] = [];
  private trail: { p: P3; at: number }[] = [];
  private shake = 0;
  private freeze = 0;
  private netHit = -9;
  private marker: Vec | null = null;
  private stats: Record<Side, Stats> = { you: noStats(), cpu: noStats() };
  private calm = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;

  constructor() { this.title(); }

  // ---------- flow ----------

  /** The title screen, with the computer playing itself behind it. */
  title(): void {
    this.screen = 'title';
    this.paused = false;
    this.match = new Match(99);
    this.sim = new Sim();
    this.sim.brain.you = true;
    this.newRally();
  }

  play(): void {
    this.screen = 'play';
    this.paused = false;
    this.match = new Match(Number(this.settings.target));
    this.match.serving = 'cpu'; // you receive first: a pass is the first thing you learn
    this.sim = new Sim();
    this.stats = { you: noStats(), cpu: noStats() };
    this.dents = [];
    this.newRally();
  }

  private newRally(): void {
    this.sim.skill.cpu = LEVELS[this.settings.level];
    this.sim.start(this.match.serving, this.match.server);
    this.scored = false;
    this.drag = null;
    this.aimKey = '';
    this.trail = [];
  }

  // ---------- input (world px) ----------

  pointerDown(p: Vec): void {
    if (this.screen === 'title') { this.titleTap(p); return; }
    if (this.paused) { this.pauseTap(p); return; }
    if (this.screen === 'over') { if (this.clock - this.deadAt > 0.8) { if (p.y > 226) this.title(); else this.play(); } return; }
    if (hit({ x: PAUSE.x - 8, y: PAUSE.y - 3, w: 32, h: 24 }, p)) { this.paused = true; this.drag = null; return; }
    if (this.sim.phase === 'dead') { if (this.clock - this.deadAt > 0.7) this.next(); return; }
    this.drag = { start: p, cur: p };
    this.aimKey = this.touchKey();
  }

  pointerMove(p: Vec): void { if (this.drag) this.drag.cur = p; }

  pointerUp(p: Vec): void {
    if (!this.drag) return;
    this.drag.cur = p;
    const s = this.sim, k = s.control, aim = this.touchKey() === this.aimKey ? this.aimFrom(k) : null;
    this.drag = null;
    s.move = null;
    if (!aim) return;
    if (k === 'serve') { s.serve(aim); return; }
    s.aim = aim;
    s.released = true;
    s.releasedAt = s.t;
  }

  /** The browser took the finger away (a notification, a system swipe): forget the drag. */
  pointerLost(): void { this.drag = null; this.sim.move = null; }

  private titleTap(p: Vec): void {
    if (hit(PLAY, p)) { this.play(); return; }
    ROWS.forEach((k, i) => { if (hit(rowRect(i), p)) { cycle(this.settings, k); saveSettings(this.settings); this.sim.skill.cpu = LEVELS[this.settings.level]; } });
  }

  private readonly pauseRows: { label: () => string; go: () => void }[] = [
    { label: () => 'RESUME', go: () => { this.paused = false; } },
    { label: () => `AIM: ${valueName(this.settings, 'aim')}`, go: () => { cycle(this.settings, 'aim'); saveSettings(this.settings); } },
    { label: () => `SPEED: ${valueName(this.settings, 'speed')}`, go: () => { cycle(this.settings, 'speed'); saveSettings(this.settings); } },
    { label: () => 'RESTART', go: () => this.play() },
    { label: () => 'MAIN MENU', go: () => this.title() },
  ];
  private pauseRect(i: number): Rect { return { x: 30, y: 118 + i * 25, w: 120, h: 21 }; }
  private pauseTap(p: Vec): void { this.pauseRows.forEach((r, i) => { if (hit(this.pauseRect(i), p)) r.go(); }); }

  /** Changes whenever the finger's job does: a new touch, a new player. */
  private touchKey(): string { const s = this.sim; return `${s.control}/${s.active?.id ?? ''}/${s.crossings}`; }

  /** What the current drag is aiming at, or null if it's too short to mean anything. */
  aimFrom(k: Control): Aim | null {
    if (!this.drag || k === 'move' || k === 'none') return null;
    const { start, cur } = this.drag, dx = start.x - cur.x, dy = start.y - cur.y, from = this.sim.meet();
    if (Math.hypot(dx, dy) < DEAD) return null;
    const pull = this.settings.aim === 'pull', n = PULL[k];
    const a: Aim = pull ? { x: from.x + dx * n, y: from.y + dy * n, lift: clamp(-dy / LIFT_DRAG, 0, 1) }
      : { x: cur.x, y: cur.y - POINT_OFFSET, lift: clamp(((offNet('you', 13) - (cur.y - POINT_OFFSET)) / ZM - SET_LOW) / (SET_HIGH - SET_LOW), 0, 1) };
    if (k === 'pass') { a.x = clamp(a.x, COURT.l - 4, COURT.r + 4); a.y = clamp(a.y, NET + 10, COURT.b); }
    else if (k === 'set') { a.x = clamp(a.x, COURT.l + 2, COURT.r - 2); a.y = offNet('you', 13); }
    else { a.x = clamp(a.x, COURT.l - 12, COURT.r + 12); a.y = clamp(a.y, COURT.t - 12, NET - 16); }
    return a;
  }

  // ---------- the loop ----------

  /** How fast the rally runs right now: slow motion for the hits that matter. */
  private pace(): number {
    const s = this.sim, a = s.attack;
    if (this.screen === 'play' && a?.jumped) {
      if (s.control === 'spike') { if (s.t > a.tc - SPIKE_WINDOW) return s.released ? 0.7 : 0.3; }
      else if (a.hitter.side === 'cpu') return 0.55; // a beat to read their hitter
    }
    return 1;
  }

  update(dt: number): void {
    if (this.paused) return;
    this.clock += dt;
    this.shake = Math.max(0, this.shake - dt * 14);
    if (this.screen === 'over') return;
    if (this.freeze > 0) { this.freeze -= dt; return; }
    const s = this.sim;
    this.steer();
    s.update(dt * SPEED[this.settings.speed] * this.pace());
    this.takeEvents();
    this.steer(); // the ball may just have changed hands: re-aim from where the finger is now
    this.moveMarker(dt);
    if (s.phase === 'dead') {
      if (!this.scored) this.score();
      else if (this.clock - this.deadAt > (this.screen === 'title' ? 1.6 : 2.3)) this.next();
    }
  }

  private steer(): void {
    const s = this.sim, k = s.control, key = this.touchKey(), d = this.drag;
    if (key !== this.aimKey) { // the finger has a new job: it starts again from where it is
      this.aimKey = key;
      if (d) d.start = d.cur;
      s.move = null;
    }
    if (!d || this.screen !== 'play') return;
    if (k === 'move') {
      const dx = d.cur.x - d.start.x, dy = d.cur.y - d.start.y, n = Math.hypot(dx, dy);
      if (n > STICK) d.start = { x: d.cur.x - (dx / n) * STICK, y: d.cur.y - (dy / n) * STICK }; // the stick follows your thumb
      s.move = n < 3 ? null : { x: (dx / Math.max(n, STICK)), y: (dy / Math.max(n, STICK)) };
      return;
    }
    const aim = this.aimFrom(k);
    if (aim && k !== 'serve') { s.aim = aim; s.released = false; }
  }

  private takeEvents(): void {
    const s = this.sim;
    for (const e of s.events) {
      if (e.type === 'spike') {
        this.floats.push({ text: e.perfect ? 'PERFECT!' : e.label, x: e.x, y: e.y - e.z * ZM - 14, at: this.clock, color: e.perfect ? C.yellow : C.white });
        if (e.perfect) { this.freeze = 0.07; this.shake = 2; this.stats[e.side].perfect++; }
      } else if (e.type === 'touch' && e.kind === 'pass' && s.crossings > 1) this.stats[e.side].digs++;
      else if (e.type === 'block') { this.shake = 2; this.floats.push({ text: 'BLOCK', x: e.x, y: e.y - e.z * ZM - 12, at: this.clock, color: C.white }); }
      else if (e.type === 'net') this.netHit = this.clock;
      else if (e.type === 'dive') this.puffs.push({ x: e.x, y: e.y, at: this.clock, n: 16, big: 0.5 });
      else if (e.type === 'land') {
        this.puffs.push({ x: e.x, y: e.y, at: this.clock, n: e.hard ? 46 : 20, big: e.hard ? 1 : 0.55 });
        this.dents = [...this.dents, { x: e.x, y: e.y }].slice(-14);
        if (e.hard) this.shake = 2.5;
      }
    }
    s.events = [];
    this.trail = [...this.trail.filter((q) => this.clock - q.at < 0.13), { p: { x: s.ball.x, y: s.ball.y, z: s.ball.z }, at: this.clock }];
  }

  private score(): void {
    const r = this.sim.result!;
    this.scored = true;
    this.deadAt = this.clock;
    this.match.point(r.winner);
    const st = this.stats[r.winner];
    if (r.title === 'KILL!') st.kills++;
    if (r.title === 'ACE!') st.aces++;
    if (r.title === 'BLOCK!') st.blocks++;
  }

  private next(): void {
    if (this.screen === 'play' && this.match.winner) { this.screen = 'over'; this.deadAt = this.clock; this.drag = null; return; }
    this.newRally();
  }

  /** The arrow over whoever you control glides across when control changes hands. */
  private moveMarker(dt: number): void {
    const p = this.sim.active;
    if (!p) { this.marker = null; return; }
    const to = { x: p.x, y: p.y - p.z * ZM };
    if (!this.marker) this.marker = to;
    const k = Math.min(1, dt * 16);
    this.marker = { x: lerp(this.marker.x, to.x, k), y: lerp(this.marker.y, to.y, k) };
  }

  // ---------- drawing (canvas px, 3 to a world px) ----------

  render(ctx: Ctx): void {
    const beach = this.settings.beach, jolt = this.calm ? 0 : Math.round(Math.sin(this.clock * 90) * this.shake);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.imageSmoothingEnabled = false;
    ctx.setTransform(1, 0, 0, 1, 0, jolt * HD);
    this.renderWorld(ctx, beach);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    if (this.screen === 'play') { this.renderScoreboard(ctx); this.renderHint(ctx); this.renderBanner(ctx); }
    if (this.screen === 'title') this.renderTitle(ctx);
    if (this.screen === 'over') { this.renderScoreboard(ctx); this.renderOver(ctx); }
    if (this.paused) this.renderPause(ctx);
  }

  private renderWorld(ctx: Ctx, beach: Beach): void {
    const s = this.sim, L = LIGHT[beach], b = s.ball, playing = this.screen === 'play' && !this.paused;
    ctx.drawImage(backdrop(beach), 0, 0);
    drawSurf(ctx, beach, this.clock);
    const since = this.clock - this.deadAt;
    drawFans(ctx, beach, this.clock, s.phase === 'dead' ? clamp(1.6 - since * 0.7, 0, 1) : 0);
    this.dents.forEach((d, i) => drawDent(ctx, d.x, d.y, 0.55 + (0.4 * (i + 1)) / this.dents.length));
    if (playing) this.renderGround(ctx);
    // shadows lie away from the light
    const people = [...s.players].sort((p, q) => p.y - q.y);
    const { a, d, e, f } = ctx.getTransform();
    ctx.globalAlpha = L.sa;
    for (const p of people) {
      const sp = this.spriteOf(p), lift = p.z * ZM * HD;
      ctx.setTransform(a, 0, -L.sx, L.sy, e + Math.round(p.x * HD + lift * L.sx), f + Math.round(p.y * HD - lift * L.sy));
      ctx.drawImage(sp.sil, -sp.ox, -sp.oy);
    }
    ctx.setTransform(a, 0, 0, d, e, f);
    const k = clamp(1 - b.z * 0.08, 0.45, 1);
    ctx.globalAlpha = 0.5; oval(ctx, b.x * HD, b.y * HD, 8 * k, 4 * k, C.ink); ctx.globalAlpha = 1;

    const draw = (p: Athlete) => { const sp = this.spriteOf(p); ctx.drawImage(sp.img, Math.round(p.x * HD) - sp.ox, Math.round((p.y - p.z * ZM) * HD) - sp.oy); };
    const far = b.y < NET;
    for (const p of people) if (p.y < NET) draw(p);
    if (far) this.renderBall(ctx);
    const rattle = this.clock - this.netHit;
    drawNet(ctx, beach, rattle < 0.4 ? Math.sin(rattle * 60) * 4 * (1 - rattle / 0.4) : 0);
    for (const p of people) if (p.y >= NET) draw(p);
    if (!far) this.renderBall(ctx);
    this.renderPuffs(ctx);
    if (L.tint) { ctx.globalCompositeOperation = 'multiply'; ctx.globalAlpha = 0.3; ctx.fillStyle = L.tint; ctx.fillRect(0, 66, W * HD, (H - 22) * HD); ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over'; }
    if (playing) this.renderAim(ctx);
    this.floats = this.floats.filter((t) => this.clock - t.at < 0.9);
    if (this.screen === 'play') for (const t of this.floats) this.plate(ctx, t.text, t.x, t.y - (this.clock - t.at) * 9, t.color);
  }

  private spriteOf(p: Athlete) {
    const s = this.sim, held = s.t < p.poseUntil;
    const stride = 'run' + [0, 1, 2, 1][Math.floor(p.run / 6) & 3];
    const pose = held && !(p.moving && p.pose !== 'cock' && p.pose !== 'block' && p.pose !== 'dive' && s.t > p.poseUntil - 0.12) ? p.pose : s.t < p.downUntil ? 'dive' : p.moving ? stride : 'ready';
    return sprite(p.id in CAST ? p.id : 'a1', pose, p.flip && pose === 'dive');
  }

  private renderBall(ctx: Ctx): void {
    const s = this.sim, b = s.ball, at = (p: P3) => [Math.round(p.x * HD), Math.round((p.y - p.z * ZM) * HD) - 5] as const;
    const fast = Math.hypot(b.vx, b.vy) > 150 && s.phase === 'rally';
    if (fast) this.trail.forEach((q, i) => { const [x, y] = at(q.p); ctx.globalAlpha = (0.6 * i) / this.trail.length; ctx.fillStyle = i % 2 ? C.white : C.yellow; ctx.fillRect(x - 4, y - 4, 8, 8); });
    ctx.globalAlpha = 1;
    const [x, y] = at(b);
    ctx.drawImage(ballArt(s.phase === 'serve' ? 0 : s.t * (fast ? 26 : 10)), x - 6, y - 6);
  }

  private renderPuffs(ctx: Ctx): void {
    this.puffs = this.puffs.filter((p) => this.clock - p.at < 0.7);
    for (const p of this.puffs) {
      const k = (this.clock - p.at) / 0.7;
      for (let i = 0; i < p.n; i++) {
        const a = (i * 2.4) % 6.283, v = 10 + ((i * 37) % 26), up = 20 + ((i * 53) % 52);
        ctx.fillStyle = ['#ffe2ae', '#dba86a', C.white][i % 3]; ctx.globalAlpha = 1 - k * 0.8;
        const z = i % 3 ? 3 : 5;
        ctx.fillRect(Math.round(p.x * HD + Math.cos(a) * v * k * 2.2 * p.big), Math.round(p.y * HD + Math.sin(a) * v * k * p.big - up * 4 * k * (1 - k) * p.big), z, z);
      }
    }
    ctx.globalAlpha = 1;
  }

  /** Marks on the sand, under the players: what the block covers, who you are, where it's coming down. */
  private renderGround(ctx: Ctx): void {
    const s = this.sim, k = s.control, a = s.attack;
    if (a) {
      const blocker = s.blockerOn(a.hitter.side);
      if (blocker && Math.abs(blocker.x - a.spot.x) < 30) this.renderShade(ctx, a.spot, blocker, a.hitter.side);
    }
    const p = s.active;
    if (p) for (let i = 0; i < 24; i++) { if (i % 3 === 2) continue; const t = (i / 24) * 6.283 + this.clock; ctx.fillStyle = C.yellow; ctx.fillRect(Math.round(p.x * HD + Math.cos(t) * 24), Math.round(p.y * HD + Math.sin(t) * 11), 3, 3); }
    if (k === 'pass' && s.phase === 'rally') { // the ball is on its way: X marks where it lands
      const t = s.timeTo(0);
      if (t !== null) { const q = s.at(t), x = Math.round(q.x * HD), y = Math.round(q.y * HD); for (let i = -3; i <= 3; i++) for (const m of [1, -1]) { ctx.fillStyle = C.ink; ctx.globalAlpha = 0.55; ctx.fillRect(x + i * 3, y + i * 2 * m, 3, 3); } ctx.globalAlpha = 1; }
    }
  }

  /** The dark patch: sand the blocker's hands cover from this hitter. */
  private renderShade(ctx: Ctx, from: P3, blocker: Athlete, side: Side): void {
    const end = side === 'you' ? COURT.t : COURT.b, run = (end - from.y) / (blocker.y - from.y || 1);
    const edge = (dx: number) => clamp(from.x + (blocker.x + dx - from.x) * run, COURT.l, COURT.r);
    ctx.save();
    ctx.beginPath();
    ctx.moveTo((blocker.x - BLOCK_WIDE) * HD, blocker.y * HD); ctx.lineTo(edge(-BLOCK_WIDE) * HD, end * HD); ctx.lineTo(edge(BLOCK_WIDE) * HD, end * HD); ctx.lineTo((blocker.x + BLOCK_WIDE) * HD, blocker.y * HD);
    ctx.clip();
    const y0 = Math.floor(Math.min(end, blocker.y)) * HD, y1 = Math.max(end, blocker.y) * HD;
    ctx.fillStyle = 'rgba(42,21,48,.2)'; ctx.fillRect(0, y0, W * HD, y1 - y0);
    ctx.fillStyle = 'rgba(42,21,48,.36)';
    for (let y = y0; y < y1; y += 3) for (let x = y % 18; x < W * HD; x += 18) ctx.fillRect(x, y, 3, 3);
    ctx.restore();
  }

  /** The aim itself: the dotted arc, the landing ring, the label, your finger. */
  private renderAim(ctx: Ctx): void {
    const s = this.sim, k = s.control;
    this.renderMarker(ctx);
    if (s.attack?.jumped && s.attack.hitter.side === 'cpu' && s.attack.choice) this.renderLook(ctx, s.attack.spot, s.attack.choice.look);
    if (k === 'none') return;
    if (k === 'move') { if (this.drag) this.finger(ctx, this.drag.start, this.drag.cur, true); return; }
    const live = k === 'serve' ? this.aimFrom(k) : s.aim, aim = live ?? s.defaultAim(k), v = s.preview(aim);
    const from = v.from, spot = { x: v.to.x, y: v.to.y };
    if (live) { // the arc
      const n = Math.max(8, Math.round(dist(from, spot) / 7)), m = (this.clock * 2) % 1;
      for (let i = 0; i < n; i++) {
        const t = ((i + m) / n) * v.T, x = Math.round((from.x + v.v.vx * t) * HD), y = Math.round((from.y + v.v.vy * t - (from.z + v.v.vz * t - 4.9 * t * t) * ZM) * HD);
        ctx.fillStyle = C.ink; ctx.fillRect(x - 4, y - 4, 8, 8); ctx.fillStyle = s.released ? C.yellow : C.white; ctx.fillRect(x - 2, y - 2, 5, 5);
      }
      if (v.to.z > 1) for (let z = 0.3; z < v.to.z; z += 0.45) { ctx.fillStyle = C.ink; ctx.fillRect(Math.round(spot.x * HD) - 1, Math.round((spot.y - z * ZM) * HD), 3, 4); }
    }
    const out = spot.x < COURT.l - 1 || spot.x > COURT.r + 1 || spot.y < COURT.t - 1;
    this.ring(ctx, spot, s.spread(k, s.active!) * (live ? 1 : 1.35), live ? 1 : 0.45, !!live, live && out ? '#ff4d4d' : C.yellow);
    if (live) {
      const label = out ? 'OUT' : k === 'serve' ? 'SERVE' : k === 'pass' ? 'PASS' : k === 'set' ? (aim.lift > 0.66 ? 'HIGH SET' : aim.lift < 0.25 ? 'QUICK SET' : 'SET') : v.kind === 'over' ? 'OVER THE BLOCK' : v.kind === 'free' ? 'FREE BALL' : shotName(from, aim, 'you');
      const near = this.drag && this.settings.aim === 'aim' && dist(this.drag.cur, { x: spot.x, y: spot.y + 14 }) < 18; // don't hide it under the finger
      this.plate(ctx, label, spot.x, spot.y + ((k === 'pass' || k === 'set') && !near ? 10 : -17), out ? '#ff8a8a' : C.yellow);
    }
    const a = s.attack;
    if (k === 'spike' && a) { // a ring closes on the ball; it flashes at the perfect moment
      const left = a.tc - s.t, on = Math.abs(left) <= PERFECT, x = a.spot.x * HD, y = (a.spot.y - a.spot.z * ZM) * HD - 5;
      if (left < 0.75) {
        const r = 11 + Math.max(0, left) * 62;
        for (let i = 0; i < 28; i++) { const t = (i / 28) * 6.283; for (const [o, c] of [[4, C.ink], [0, on ? C.white : C.yellow]] as const) { ctx.fillStyle = c; ctx.fillRect(Math.round(x + Math.cos(t) * (r + o / 2)) - 2, Math.round(y + Math.sin(t) * (r + o / 2)) - 2, on ? 5 : 4, on ? 5 : 4); } }
      }
    }
    if (this.drag && live) this.finger(ctx, this.drag.start, this.drag.cur, this.settings.aim === 'pull');
  }

  private ring(ctx: Ctx, at: Vec, r: number, alpha: number, solid: boolean, color: string): void {
    const x = at.x * HD, y = at.y * HD, rx = Math.max(6, r * HD), ry = rx * 0.75;
    if (solid) { ctx.globalAlpha = 0.28; oval(ctx, x, y, rx * 0.6, ry * 0.6, color); }
    ctx.globalAlpha = alpha;
    const n = clamp(Math.round(rx * 1.1), 16, 60);
    for (const [k, c, o] of [[1, C.ink, 3], [1, color, 0], [0.6, C.white, 0]] as const) {
      if (!solid && k < 1) continue;
      for (let i = 0; i < n; i++) { if (i % 4 === 3) continue; const a = (i / n) * 6.283 + this.clock * 0.6; ctx.fillStyle = c; ctx.fillRect(Math.round(x + Math.cos(a) * rx * k), Math.round(y + Math.sin(a) * ry * k) + o, 3, 3); }
    }
    ctx.globalAlpha = 1;
  }

  /** The arrow over the player your finger controls. */
  private renderMarker(ctx: Ctx): void {
    if (!this.marker) return;
    const x = Math.round(this.marker.x * HD), y = Math.round((this.marker.y - 18.5 + Math.sin(this.clock * 7) * 0.8) * HD);
    for (const [g, c] of [[3, C.ink], [0, C.yellow]] as const) for (let i = -g; i < 9 + g; i += 3) { const w = Math.max(0, 9 - i) + g; ctx.fillStyle = c; ctx.fillRect(x - w, y + i, w * 2 + 1, 3); }
  }

  /** Where their hitter is looking. Usually that's where it's going. */
  private renderLook(ctx: Ctx, from: P3, to: Vec): void {
    const d = dist(from, to) || 1, u = { x: (to.x - from.x) / d, y: (to.y - from.y) / d };
    for (let i = 0; i < 5; i++) {
      const x = Math.round((from.x + u.x * (12 + i * 5)) * HD), y = Math.round((from.y + u.y * (12 + i * 5)) * HD), w = i === 4 ? 11 : 6;
      ctx.fillStyle = C.ink; ctx.fillRect(x - w / 2 - 2, y - w / 2 - 2, w + 4, w + 4); ctx.fillStyle = C.orange; ctx.fillRect(x - w / 2, y - w / 2, w, w);
    }
  }

  private finger(ctx: Ctx, a: Vec, b: Vec, line: boolean): void {
    if (line) for (let i = 0; i <= 10; i++) { ctx.fillStyle = 'rgba(255,241,232,.85)'; ctx.fillRect(Math.round(lerp(a.x, b.x, i / 10) * HD) - 1, Math.round(lerp(a.y, b.y, i / 10) * HD) - 1, 3, 3); }
    ctx.globalAlpha = 0.3; oval(ctx, b.x * HD, b.y * HD, 27, 27, C.white);
    ctx.globalAlpha = 0.7; oval(ctx, b.x * HD, b.y * HD, 12, 12, C.white);
    ctx.globalAlpha = 1;
  }

  // ---------- text and panels (world px) ----------

  private txt(ctx: Ctx, s: string, x: number, y: number, o: { color?: string; scale?: number; align?: 'left' | 'center' | 'right'; shadow?: string } = {}): void {
    ctx.save(); ctx.scale(HD, HD); drawText(ctx, s, x, y, o); ctx.restore();
  }
  private box(ctx: Ctx, r: Rect, fill: string, edge = C.ink): void {
    ctx.fillStyle = edge; ctx.fillRect(Math.round(r.x * HD) - 3, Math.round(r.y * HD) - 3, Math.round(r.w * HD) + 6, Math.round(r.h * HD) + 6);
    ctx.fillStyle = fill; ctx.fillRect(Math.round(r.x * HD), Math.round(r.y * HD), Math.round(r.w * HD), Math.round(r.h * HD));
  }
  /** A word on a dark plate, kept on the screen. */
  private plate(ctx: Ctx, s: string, x: number, y: number, color: string): void {
    const w = textWidth(s) + 6, cx = clamp(x, 3 + w / 2, W - 3 - w / 2);
    ctx.fillStyle = C.ink; ctx.fillRect(Math.round((cx - w / 2) * HD), Math.round(y * HD), w * HD, 27);
    this.txt(ctx, s, cx, y + 2.2, { align: 'center', color });
  }

  private renderScoreboard(ctx: Ctx): void {
    const m = this.match, s = this.sim;
    ctx.fillStyle = C.ink; ctx.fillRect(18, 15, 504, 60);
    ctx.fillStyle = C.red; ctx.fillRect(21, 18, 249, 36); ctx.fillStyle = C.blue; ctx.fillRect(270, 18, 249, 36);
    this.txt(ctx, NAMES.you, 14, 10); this.txt(ctx, NAMES.cpu, 166, 10, { align: 'right' });
    this.txt(ctx, String(m.score.you), 86, 7.4, { scale: 2, align: 'right' }); this.txt(ctx, String(m.score.cpu), 95, 7.4, { scale: 2 });
    ctx.fillStyle = C.yellow; ctx.fillRect(m.serving === 'you' ? 28 : 506, 32, 8, 8); // who's serving
    const mp = m.matchPoint('you') || m.matchPoint('cpu');
    this.txt(ctx, mp ? 'MATCH POINT' : `TO ${m.target}`, 11, 19, { color: mp ? C.yellow : C.dim });
    const used = s.phase === 'rally' && s.side === 'you' && s.last?.side === 'you' && s.control !== 'move' ? s.touches : 0, n = s.phase === 'rally' && s.control !== 'move' ? Math.min(3, used === 3 && s.control === 'pass' ? 0 : used) : 0;
    this.txt(ctx, 'TOUCHES', 146, 19, { color: C.dim, align: 'right' });
    for (let i = 0; i < 3; i++) { ctx.fillStyle = i < n ? C.yellow : C.plum; ctx.fillRect((150 + i * 7) * HD, 58, 14, 10); }
    if (this.screen === 'play') { this.box(ctx, PAUSE, C.ink, C.white); ctx.fillStyle = C.white; ctx.fillRect((PAUSE.x + 6) * HD, (PAUSE.y + 3.5) * HD, 6, 18); ctx.fillRect((PAUSE.x + 10) * HD, (PAUSE.y + 3.5) * HD, 6, 18); }
  }

  /** What a drag does right now, along the bottom. */
  private renderHint(ctx: Ctx): void {
    const s = this.sim, pull = this.settings.aim === 'pull', k = s.control;
    if (s.phase === 'dead' || this.paused) return;
    const hint: Record<Control, string> = {
      serve: pull ? 'PULL BACK, LET GO TO SERVE' : 'DRAG TO A SPOT, LET GO TO SERVE',
      pass: 'DRAG: AIM THE PASS',
      set: pull ? 'DRAG: AIM THE SET, DOWN = HIGHER' : 'DRAG: AIM THE SET, UP = HIGHER',
      spike: s.attack ? 'AIM AT OPEN SAND, LET GO ON THE FLASH' : 'DRAG: AIM IT OVER',
      move: 'DRAG: MOVE YOUR DEFENDER',
      none: 'GET READY',
    };
    const w = textWidth(hint[k]) + 10;
    this.box(ctx, { x: MID - w / 2, y: 304, w, h: 11 }, C.ink, k === 'none' ? C.plum : C.yellow);
    this.txt(ctx, hint[k], MID, 307.2, { align: 'center', color: k === 'none' ? C.dim : C.white });
  }

  private renderBanner(ctx: Ctx): void {
    const r = this.sim.result;
    if (!r || this.sim.phase !== 'dead') return;
    const k = clamp((this.clock - this.deadAt - 0.25) / 0.15, 0, 1), mine = r.winner === 'you';
    if (k <= 0) return;
    ctx.fillStyle = C.ink; ctx.fillRect(0, (216 - 25 * k) * HD, W * HD, 50 * k * HD);
    ctx.fillStyle = mine ? C.red : C.blue; ctx.fillRect(0, (216 - 25 * k) * HD, W * HD, 6); ctx.fillRect(0, (216 + 25 * k) * HD - 6, W * HD, 6);
    if (k < 1) return;
    this.txt(ctx, r.title, MID, 197, { scale: r.title.length > 13 ? 2 : 3, align: 'center', color: mine ? C.yellow : C.white, shadow: mine ? C.red : C.blue });
    if (r.detail) this.txt(ctx, r.detail, MID, 218, { align: 'center' });
    this.txt(ctx, `POINT ${NAMES[r.winner]}`, MID, 228, { align: 'center', color: C.dim });
  }

  private dim(ctx: Ctx, a: number): void { ctx.globalAlpha = a; ctx.fillStyle = C.ink; ctx.fillRect(0, 0, W * HD, H * HD); ctx.globalAlpha = 1; }
  private button(ctx: Ctx, r: Rect, s: string, fill: string, color: string = C.white, scale = 1): void {
    this.box(ctx, r, fill);
    this.txt(ctx, s, r.x + r.w / 2, r.y + r.h / 2 - 2.4 * scale, { align: 'center', color, scale });
  }

  private renderTitle(ctx: Ctx): void {
    this.dim(ctx, 0.35);
    this.txt(ctx, 'BEACH', MID, 50, { scale: 4, align: 'center', color: C.yellow, shadow: C.red });
    this.txt(ctx, 'VBALL', MID, 75, { scale: 4, align: 'center', color: C.white, shadow: C.blue });
    this.button(ctx, PLAY, 'PLAY', C.red, C.white, 2);
    ROWS.forEach((k, i) => {
      const r = rowRect(i);
      this.box(ctx, r, '#3b2146');
      this.txt(ctx, OPTIONS[k].label, r.x + 7, r.y + 6.6, { color: C.dim });
      this.txt(ctx, valueName(this.settings, k), r.x + r.w - 7, r.y + 6.6, { align: 'right', color: C.yellow });
    });
    this.box(ctx, { x: 8, y: 252, w: 164, h: 58 }, C.ink);
    this.txt(ctx, 'ONE FINGER. IT FOLLOWS THE BALL.', MID, 257, { align: 'center', color: C.yellow });
    ['THEY HAVE IT: DRAG TO MOVE', 'IT COMES TO YOU: DRAG TO AIM', 'PASS, SET, THEN SPIKE', 'LET GO WHEN THE RING FLASHES'].forEach((t, i) => this.txt(ctx, t, MID, 268 + i * 10, { align: 'center' }));
  }

  private renderPause(ctx: Ctx): void {
    this.dim(ctx, 0.55);
    this.txt(ctx, 'PAUSED', MID, 92, { scale: 3, align: 'center', color: C.yellow });
    this.pauseRows.forEach((r, i) => this.button(ctx, this.pauseRect(i), r.label(), i ? '#3b2146' : C.red));
  }

  private renderOver(ctx: Ctx): void {
    const m = this.match, won = m.winner === 'you', a = this.stats.you, b = this.stats.cpu;
    this.dim(ctx, 0.55);
    this.txt(ctx, won ? 'YOU WIN!' : 'TIDE WINS', MID, 70, { scale: 4, align: 'center', color: won ? C.yellow : C.white, shadow: won ? C.red : C.blue });
    this.txt(ctx, `${m.score.you} - ${m.score.cpu}`, MID, 98, { scale: 3, align: 'center' });
    this.box(ctx, { x: 30, y: 126, w: 120, h: 62 }, C.ink);
    ([['KILLS', a.kills, b.kills], ['ACES', a.aces, b.aces], ['BLOCKS', a.blocks, b.blocks], ['DIGS', a.digs, b.digs], ['PERFECT HITS', a.perfect, b.perfect]] as const).forEach(([n, x, y], i) => {
      const r = 132 + i * 11;
      this.txt(ctx, n, MID, r, { align: 'center', color: C.dim }); this.txt(ctx, String(x), 40, r, { color: C.yellow }); this.txt(ctx, String(y), 140, r, { align: 'right' });
    });
    this.button(ctx, { x: 30, y: 198, w: 120, h: 24 }, 'PLAY AGAIN', C.red);
    this.button(ctx, { x: 30, y: 230, w: 120, h: 22 }, 'MAIN MENU', '#3b2146');
  }

}
