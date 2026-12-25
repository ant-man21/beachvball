// Ties it together: screens, the one-finger controls, the coach, and drawing.
//
// Controls: one job at a time, always the same finger.
//   PASS  tap as the ring closes. Better timing = better pass = stronger attack.
//   SET   drag left, up or right: which part of the net it goes to. Away from their blocker.
//   SPIKE drag to aim. Let go at once and it's wild but a surprise; hold and it gets
//         accurate, but their defender sees it and goes there.
//   BLOCK (they have it) drag the dark patch over the sand you want covered, let go to jump.
// Serves happen by themselves, and your defender covers whatever the block doesn't.
import { type Beach, CAST, LIGHT, backdrop, ballArt, drawDent, drawFans, drawNet, drawSurf, oval, sprite } from './art.ts';
import { C, COURT, H, HD, MID, NET, W, ZM } from './config.ts';
import { drawText, textWidth } from './font.ts';
import { Match } from './match.ts';
import { type Lesson, OPTIONS, SPEED, type Settings, cycle, loadLessons, loadSettings, saveLessons, saveSettings, valueName } from './settings.ts';
import { type Aim, type Athlete, BLOCK_WIDE, type Control, GOOD, type Grade, LANES, type Lane, type P3, PERFECT, SHIFT, SET_OFF, type Side, Sim, shotName } from './sim.ts';
import { LEVELS } from './skill.ts';
import { type Vec, clamp, dist, lerp } from './util.ts';

type Ctx = CanvasRenderingContext2D;
type Rect = { x: number; y: number; w: number; h: number };
const hit = (r: Rect, p: Vec) => p.x >= r.x && p.x < r.x + r.w && p.y >= r.y && p.y < r.y + r.h;

const DEAD = 5; // a drag shorter than this (world px) is just a tap
const GAIN = 3.2; // how far a spike's aim moves for each px you drag
const PATCH = 0.3; // your blocker's shuffle for each px: about right for the dark patch to follow your finger
const LESSON_TIMES = 2; // the coach stops the game this many times for each job
const LANE_NAMES = ['LEFT', 'MIDDLE', 'RIGHT'];
const GREEN = '#6dff9a', HOT = '#ff7a7a';
const GRADES: Record<Grade, [string, string]> = { perfect: ['PERFECT!', C.yellow], good: ['GOOD', C.white], early: ['TOO EARLY', HOT], late: ['TOO LATE', HOT] };
const PAUSE: Rect = { x: 157, y: 27, w: 18, h: 13 };
const NAMES: Record<Side, string> = { you: 'CORAL', cpu: 'TIDE' };
const PLAY: Rect = { x: 25, y: 104, w: 130, h: 26 };
const ROWS = Object.keys(OPTIONS) as (keyof Settings)[];
const rowRect = (i: number): Rect => ({ x: 25, y: 137 + i * 18, w: 130, h: 15 });

interface Stats { kills: number; blocks: number; digs: number; perfect: number }
const noStats = (): Stats => ({ kills: 0, blocks: 0, digs: 0, perfect: 0 });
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
  drag: { start: Vec; cur: Vec; next: boolean } | null = null; // next: this drag is for the touch after this one
  private shiftFrom = 0; // where your block was when the drag began
  private queued: Vec | null = null; // a drag made early, waiting for its touch
  private lessons = loadLessons();
  private taught = ''; // what the coach last explained
  private trying = 0; // how long you've been trying it while he waits
  private keyAt = 0; // sim time this job began
  private read = 0; // how well the last hit was read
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
    this.drag = this.queued = null;
    this.aimKey = this.taught = '';
    this.read = 0;
    this.trail = [];
  }

  // ---------- input (world px) ----------

  pointerDown(p: Vec): void {
    if (this.screen === 'title') { this.titleTap(p); return; }
    if (this.paused) { this.pauseTap(p); return; }
    if (this.screen === 'over') { if (this.clock - this.deadAt > 0.8) { if (p.y > 226) this.title(); else this.play(); } return; }
    if (hit({ x: PAUSE.x - 8, y: PAUSE.y - 3, w: 32, h: 24 }, p)) { this.paused = true; this.drag = null; return; }
    if (this.sim.phase === 'dead') { if (this.clock - this.deadAt > 0.5) this.next(); return; }
    const s = this.sim, k = s.control, grade = s.tap();
    if (grade) { this.say(grade); this.learned('pass'); }
    // passing is a tap, so a drag now is already the set; and once a set is let go, it's already the spike
    this.shiftFrom = s.shift;
    this.drag = { start: p, cur: p, next: k === 'pass' || (k === 'set' && s.released) };
  }

  pointerMove(p: Vec): void { if (this.drag) this.drag.cur = p; }

  pointerUp(p: Vec): void {
    const d = this.drag;
    if (!d) return;
    d.cur = p;
    this.steer();
    const s = this.sim, k = s.control, v = this.swipe();
    this.drag = null;
    if (k === 'block') { if (s.jumpBlock()) this.learned('block'); return; }
    if (!v || k === 'none') return;
    if (d.next) { this.queued = v; return; }
    if (k === 'pass') return;
    s.aim = this.aimFor(k, v);
    s.released = true;
    this.learned(k);
  }

  /** The browser took the finger away (a notification, a system swipe): forget the drag. */
  pointerLost(): void { this.drag = null; }

  private say(g: Grade): void {
    const p = this.sim.last?.side === 'you' ? this.sim.last : this.sim.chaser;
    if (!p) return;
    this.floats = this.floats.filter((f) => !Object.values(GRADES).some(([t]) => t === f.text));
    this.floats.push({ text: GRADES[g][0], x: p.x, y: p.y + 14, at: this.clock, color: GRADES[g][1] });
    if (g === 'perfect') this.stats.you.perfect++;
  }

  private titleTap(p: Vec): void {
    if (hit(PLAY, p)) { this.play(); return; }
    ROWS.forEach((k, i) => { if (hit(rowRect(i), p)) { if (k === 'coach') { this.toggleCoach(); return; } cycle(this.settings, k); saveSettings(this.settings); this.sim.skill.cpu = LEVELS[this.settings.level]; } });
  }

  private readonly pauseRows: { label: () => string; go: () => void }[] = [
    { label: () => 'RESUME', go: () => { this.paused = false; } },
    { label: () => `DRAG: ${valueName(this.settings, 'drag')}`, go: () => { cycle(this.settings, 'drag'); saveSettings(this.settings); } },
    { label: () => `COACH: ${valueName(this.settings, 'coach')}`, go: () => this.toggleCoach() },
    { label: () => `SPEED: ${valueName(this.settings, 'speed')}`, go: () => { cycle(this.settings, 'speed'); saveSettings(this.settings); } },
    { label: () => 'RESTART', go: () => this.play() },
    { label: () => 'MAIN MENU', go: () => this.title() },
  ];
  /** Turning the coach on starts his lessons over. */
  private toggleCoach(): void {
    cycle(this.settings, 'coach');
    saveSettings(this.settings);
    if (this.settings.coach === 'on') { this.lessons = {}; saveLessons(this.lessons); }
  }
  private pauseRect(i: number): Rect { return { x: 30, y: 112 + i * 24, w: 120, h: 20 }; }
  private pauseTap(p: Vec): void { this.pauseRows.forEach((r, i) => { if (hit(this.pauseRect(i), p)) r.go(); }); }

  /** Changes whenever the finger's job does: a new touch, a new player. */
  private touchKey(): string { const s = this.sim; return `${s.control}/${s.active?.id ?? ''}/${s.crossings}`; }

  /** The current drag as a direction to send the ball, or null if it's too short to mean anything. */
  private swipe(): Vec | null {
    if (!this.drag) return null;
    const { start, cur } = this.drag, n = this.settings.drag === 'pull' ? -1 : 1, v = { x: (cur.x - start.x) * n, y: (cur.y - start.y) * n };
    return Math.hypot(v.x, v.y) < DEAD ? null : v;
  }

  /** Where a drag sends this touch. Kept inside the lines: only the ring's scatter can put it out. */
  aimFor(k: Control, v: Vec): Aim {
    if (k === 'set') return this.sim.setAim('you', (Math.abs(v.x) < Math.abs(v.y) * 0.7 ? 1 : v.x < 0 ? 0 : 2) as Lane);
    const from = this.sim.meet();
    return { x: clamp(from.x + v.x * GAIN, COURT.l + 6, COURT.r - 6), y: clamp(from.y + v.y * GAIN, COURT.t + 6, NET - 22), lane: 1 };
  }

  // ---------- the loop ----------

  /** How fast the rally runs right now: a touch slower while somebody's in the air to hit. */
  private pace(): number { return this.screen === 'play' && this.sim.attack?.jumped ? 0.7 : 1; }

  /** The coach stops the game the first couple of times each job comes up, until you've done it. */
  get lesson(): Lesson | null {
    const s = this.sim, k = s.control, a = s.attack;
    if (this.screen !== 'play' || this.paused || this.settings.coach === 'off' || k === 'none') return null;
    if ((this.lessons[k] ?? 0) >= LESSON_TIMES || this.taught === this.touchKey()) return null;
    if (k === 'pass') return s.due < 0.05 && !s.grade ? k : null; // freezes on the perfect moment
    if (k === 'set') return s.t - this.keyAt > 0.45 && (!s.aim || this.trying > 0) ? k : null; // once the blocker has leaned
    if (k === 'spike') return a && s.t - this.keyAt > 0.4 ? k : null;
    const left = s.jumpIn;
    if (!a?.aim || left === null) return null;
    return (a.held > 0.12 && this.trying < 0.5) || left < 0.03 ? k : null; // first the patch, then the jump
  }
  private learned(k: Lesson): void {
    if (this.settings.coach === 'off' || (this.lessons[k] ?? 0) >= LESSON_TIMES || this.taught === this.touchKey()) return;
    this.lessons[k] = (this.lessons[k] ?? 0) + 1;
    this.taught = this.touchKey();
    saveLessons(this.lessons);
  }
  /** While he waits: have you got it yet? */
  private coach(k: Lesson, dt: number): void {
    const s = this.sim;
    if (k === 'block') { if (this.drag && Math.abs(s.shift) > 1) this.trying += dt; s.slideNow(dt); return; }
    if (k === 'pass') return;
    if (s.aim) this.trying += dt;
    if (s.aim && (s.released || this.trying > 0.7)) this.learned(k);
  }

  update(dt: number): void {
    if (this.paused) return;
    this.clock += dt;
    this.shake = Math.max(0, this.shake - dt * 14);
    if (this.screen === 'over') return;
    if (this.freeze > 0) { this.freeze -= dt; return; }
    const s = this.sim;
    this.steer();
    const lesson = this.lesson;
    if (lesson) { this.coach(lesson, dt); this.moveMarker(dt); return; }
    s.update(dt * SPEED[this.settings.speed] * this.pace());
    this.takeEvents();
    this.steer(); // the ball may just have changed hands: re-aim from where the finger is now
    this.moveMarker(dt);
    if (s.phase === 'dead') {
      if (!this.scored) this.score();
      else if (this.clock - this.deadAt > (this.screen === 'title' ? 1.6 : 1.9)) this.next();
    }
  }

  private steer(): void {
    const s = this.sim, k = s.control, key = this.touchKey(), d = this.drag;
    if (key !== this.aimKey) { // the finger has a new job
      this.aimKey = key;
      this.keyAt = s.t;
      this.shiftFrom = 0;
      this.trying = 0;
      if (d) { if (!d.next || k === 'block' || k === 'none') d.start = d.cur; d.next = k === 'pass'; } // a drag made early counts; one held over starts again from here
      if (this.queued && (k === 'set' || k === 'spike')) { s.aim = this.aimFor(k, this.queued); s.released = true; }
      if (k !== 'pass') this.queued = null;
    }
    if (!d || d.next || this.screen !== 'play') return;
    if (k === 'block') { s.shift = clamp(this.shiftFrom + (d.cur.x - d.start.x) * PATCH, -SHIFT, SHIFT); return; } // always the way you drag
    const v = this.swipe();
    if (v && (k === 'set' || k === 'spike')) { s.aim = this.aimFor(k, v); s.released = false; }
  }

  private takeEvents(): void {
    const s = this.sim;
    for (const e of s.events) {
      if (e.type === 'spike') {
        this.read = e.read;
        this.floats.push({ text: e.label, x: e.x, y: e.y - e.z * ZM - 14, at: this.clock, color: C.white });
        if (e.label !== 'FREE BALL') { this.freeze = 0.05; this.shake = 1.5; }
      } else if (e.type === 'touch' && e.kind === 'pass' && s.crossings > 1) {
        this.stats[e.side].digs++;
        if (this.read > 0.6 && e.side === 'cpu') this.floats.push({ text: 'THEY READ IT', x: e.x, y: e.y - 26, at: this.clock, color: C.orange });
        this.read = 0;
      }
      else if (e.type === 'block') { this.shake = 2; this.floats.push({ text: 'BLOCK', x: e.x, y: e.y - e.z * ZM - 12, at: this.clock, color: C.yellow }); }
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
    if (this.screen === 'play') { this.renderScoreboard(ctx); this.renderHint(ctx); this.renderBanner(ctx); this.renderCoach(ctx); }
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
    const s = this.sim, k = s.control, a = s.attack, theirs = a?.hitter.side === 'cpu';
    if (a) {
      const blocker = s.blockerOn(a.hitter.side);
      if (blocker && Math.abs(blocker.x - a.spot.x) < 26) this.renderShade(ctx, a.spot, blocker, a.hitter.side);
      if (theirs && a.aim) this.ring(ctx, a.aim, s.hitRing(), 1, true, C.orange); // what they're aiming at
    }
    const p = s.active;
    if (p) for (let i = 0; i < 24; i++) { if (i % 3 === 2) continue; const t = (i / 24) * 6.283 + this.clock; ctx.fillStyle = C.yellow; ctx.fillRect(Math.round(p.x * HD + Math.cos(t) * 24), Math.round(p.y * HD + Math.sin(t) * 11), 3, 3); }
    if (k === 'set') this.renderLanes(ctx);
  }

  /** The three places a set can go, and which one their blocker is heading for. */
  private renderLanes(ctx: Ctx): void {
    const s = this.sim, near = LANES.map((x) => Math.abs(x - s.lean)), taken = near.indexOf(Math.min(...near));
    LANES.forEach((x, i) => {
      const on = s.aim?.lane === i, color = on ? C.yellow : i === taken ? HOT : GREEN, y = NET + SET_OFF;
      ctx.globalAlpha = on ? 0.75 : 0.4; oval(ctx, x * HD, y * HD, on ? 45 : 38, on ? 21 : 17, color); ctx.globalAlpha = 1;
      this.plate(ctx, i === taken ? 'BLOCKED' : LANE_NAMES[i], x, y + 8, color);
    });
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
    if (k === 'none') return;
    if (k === 'pass') { this.renderTiming(ctx, s.meet(), s.grade ? 9 : s.due, 0.9, 'TAP!', GOOD); return; }
    if (k === 'block') { // the ring closes on their hitter's ball: let go when it does
      if (s.attack && s.jumpIn !== null) this.renderTiming(ctx, s.attack.spot, s.jumpIn, 0.8, this.drag ? 'LET GO!' : 'TAP!', 0.12);
      if (this.drag && s.attack) this.finger(ctx, this.drag.start, this.drag.cur, true);
      return;
    }
    const aim = s.aim;
    if (aim) {
      const v = s.preview(aim), from = v.from, spot = { x: v.to.x, y: v.to.y }, n = Math.max(8, Math.round(dist(from, spot) / 7)), m = (this.clock * 2) % 1;
      for (let i = 0; i < n; i++) { // the flight
        const t = ((i + m) / n) * v.T, x = Math.round((from.x + v.v.vx * t) * HD), y = Math.round((from.y + v.v.vy * t - (from.z + v.v.vz * t - 4.9 * t * t) * ZM) * HD);
        ctx.fillStyle = C.ink; ctx.fillRect(x - 4, y - 4, 8, 8); ctx.fillStyle = s.released ? C.yellow : C.white; ctx.fillRect(x - 2, y - 2, 5, 5);
      }
      if (k === 'spike') {
        this.ring(ctx, spot, s.spread(k, s.active!), 1, true, C.yellow);
        this.plate(ctx, v.kind === 'over' ? 'OVER THE BLOCK' : v.kind === 'free' ? 'FREE BALL' : shotName(from, aim, 'you'), spot.x, spot.y + s.hitRingOr(14) * 0.75 + 4, C.yellow);
      }
    }
    if (k === 'spike' && s.attack) this.renderRead(ctx);
    if (this.drag && !this.drag.next && aim) this.finger(ctx, this.drag.start, this.drag.cur, true);
  }

  /** A ring closing on the ball: act when it gets there. It turns green when it's time. */
  private renderTiming(ctx: Ctx, at: P3, left: number, from: number, word: string, near: number): void {
    if (left > from || left < -0.2) return;
    const x = at.x * HD, y = (at.y - at.z * ZM) * HD - 5, now = left <= near, r = 15 + Math.max(0, left) * 95, z = now ? 6 : 4;
    ctx.globalAlpha = 0.85; oval(ctx, x, y, 15, 15, now ? GREEN : C.ink); ctx.globalAlpha = 1; // where the ring is heading
    const n = clamp(Math.round(r * 0.75), 20, 60);
    for (const [o, c] of [[3, C.ink], [0, left <= PERFECT ? C.white : now ? GREEN : C.yellow]] as const) for (let i = 0; i < n; i++) { const t = (i / n) * 6.283; ctx.fillStyle = c; ctx.fillRect(Math.round(x + Math.cos(t) * r) - z / 2, Math.round(y + Math.sin(t) * r) - z / 2 + o, z, z); }
    if (now) this.big(ctx, word, at.x, at.y - at.z * ZM - 26, GREEN);
  }

  /** How much their defender has worked out: a bar over his head that fills while you hold. */
  private renderRead(ctx: Ctx): void {
    const d = this.sim.players[3], k = this.sim.readOn, x = Math.round(d.x * HD) - 27, y = Math.round((d.y - 21) * HD);
    if (k <= 0) return;
    ctx.fillStyle = C.ink; ctx.fillRect(x - 3, y - 3, 60, 15);
    ctx.fillStyle = k > 0.6 ? HOT : C.orange; ctx.fillRect(x, y, Math.round(54 * k), 9);
    this.plate(ctx, k > 0.6 ? 'HE SEES IT!' : 'READING...', d.x, d.y - 32, k > 0.6 ? HOT : C.orange);
  }

  /** A word twice the size, on a plate. */
  private big(ctx: Ctx, s: string, x: number, y: number, color: string): void {
    const w = textWidth(s, 2) + 8, cx = clamp(x, 3 + w / 2, W - 3 - w / 2);
    ctx.fillStyle = C.ink; ctx.fillRect(Math.round((cx - w / 2) * HD), Math.round(y * HD), w * HD, 45);
    this.txt(ctx, s, cx, y + 2.8, { align: 'center', color, scale: 2 });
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
    const m = this.match;
    ctx.fillStyle = C.ink; ctx.fillRect(18, 15, 504, 60);
    ctx.fillStyle = C.red; ctx.fillRect(21, 18, 249, 36); ctx.fillStyle = C.blue; ctx.fillRect(270, 18, 249, 36);
    this.txt(ctx, NAMES.you, 14, 10); this.txt(ctx, NAMES.cpu, 166, 10, { align: 'right' });
    this.txt(ctx, String(m.score.you), 86, 7.4, { scale: 2, align: 'right' }); this.txt(ctx, String(m.score.cpu), 95, 7.4, { scale: 2 });
    ctx.fillStyle = C.yellow; ctx.fillRect(m.serving === 'you' ? 28 : 506, 32, 8, 8); // who's serving
    const mp = m.matchPoint('you') || m.matchPoint('cpu');
    this.txt(ctx, mp ? 'MATCH POINT' : `TO ${m.target}`, 11, 19, { color: mp ? C.yellow : C.dim });
    if (this.screen === 'play') { this.box(ctx, PAUSE, C.ink, C.white); ctx.fillStyle = C.white; ctx.fillRect((PAUSE.x + 6) * HD, (PAUSE.y + 3.5) * HD, 6, 18); ctx.fillRect((PAUSE.x + 10) * HD, (PAUSE.y + 3.5) * HD, 6, 18); }
  }

  /** Along the bottom: which job you're on, and what to do with your finger. */
  private renderHint(ctx: Ctx): void {
    const s = this.sim, k = s.control;
    if (s.phase === 'dead' || this.paused) return;
    const jobs: [Control, string][] = k === 'block' ? [['block', 'BLOCK: DRAG, THEN LET GO']] : [['pass', 'TAP: PASS'], ['set', 'DRAG: SET'], ['spike', 'DRAG: SPIKE']];
    const w = 168 / jobs.length;
    jobs.forEach(([j, name], i) => {
      const on = j === k, r = { x: 6 + i * w + 1, y: 299, w: w - 2, h: 10 };
      this.box(ctx, r, on ? C.yellow : C.ink);
      this.txt(ctx, name, r.x + r.w / 2, r.y + 2.8, { align: 'center', color: on ? C.ink : C.dim });
    });
    const hint: Record<Control, string> = {
      pass: s.grade ? 'NOW DRAG THE SET' : 'WHEN THE RING CLOSES',
      set: s.released ? 'NOW DRAG THE SPIKE' : 'LEFT, UP OR RIGHT. AWAY FROM THE BLOCKER',
      spike: s.attack ? (s.released ? 'LOCKED IN' : 'QUICK = SURPRISE.  HOLD = ACCURATE') : 'GET IT OVER THE NET',
      block: s.attack ? 'COVER THE ORANGE RING WITH THE DARK PATCH' : 'WATCH THEIR SET',
      none: 'GET READY',
    };
    ctx.fillStyle = C.ink; ctx.fillRect(18, 930, 504, 30);
    this.txt(ctx, hint[k], MID, 312.3, { align: 'center', color: C.white });
  }

  /** The coach's card, while the game waits for you. */
  private renderCoach(ctx: Ctx): void {
    const k = this.lesson, s = this.sim, again = k && (this.lessons[k] ?? 0) > 0;
    if (!k) return;
    const jump = k === 'block' && (s.jumpIn ?? 1) < 0.03, pull = this.settings.drag === 'pull';
    const lines: Record<Lesson, [string, string, string]> = {
      pass: ['TAP NOW!', 'TAP AS THE RING CLOSES ON THE BALL', 'GOOD TIMING MAKES A STRONGER ATTACK'],
      set: ['DRAG THE SET', pull ? 'PULL BACK FROM WHERE YOU WANT IT' : 'DRAG LEFT, UP OR RIGHT', 'RED IS WHERE THEIR BLOCKER IS'],
      spike: again ? ['QUICK OR HOLD?', 'QUICK DRAG: WILD, BUT A SURPRISE', 'HOLD IT: ACCURATE, BUT HE SEES IT'] : ['DRAG THE SPIKE', pull ? 'PULL BACK TO AIM AT OPEN SAND' : 'DRAG UP TO AIM AT OPEN SAND', s.facing('you') ? 'THE DARK PATCH IS THEIR BLOCK' : 'NO BLOCKER THERE: IT GOES HARDER'],
      block: jump ? [this.drag ? 'LET GO!' : 'TAP!', 'YOUR BLOCKER JUMPS', 'DO IT WHEN THE RING CLOSES'] : ['DRAG YOUR BLOCK', 'SLIDE THE DARK PATCH ONTO THE ORANGE RING', 'YOUR DEFENDER COVERS THE REST'],
    };
    const y = k === 'spike' ? 240 : 77, [title, a, b] = lines[k];
    this.box(ctx, { x: 5, y, w: 170, h: 42 }, C.ink, C.yellow);
    this.txt(ctx, title, MID, y + 6, { scale: 2, align: 'center', color: C.yellow });
    this.txt(ctx, a, MID, y + 21, { align: 'center' });
    this.txt(ctx, b, MID, y + 31, { align: 'center', color: C.dim });
    if (this.drag || k === 'pass' || jump) return;
    // a ghost finger shows the move
    const t = (this.clock * 0.8) % 1, go = clamp(t * 1.8, 0, 1), n = pull && k !== 'block' ? -1 : 1, open = s.players[2].x < MID ? 1 : -1;
    const at = k === 'spike' ? { x: MID, y: 226 } : { x: MID, y: 262 }, want = k === 'block' && s.attack?.aim ? Math.sign(s.attack.aim.x - s.attack.spot.x) || 1 : open;
    const by = k === 'spike' ? { x: (s.players[3].x > MID ? -10 : 10) * n, y: -24 * n } : { x: 30 * want * n, y: k === 'set' ? -4 * n : 0 };
    this.finger(ctx, at, { x: at.x + by.x * go, y: at.y + by.y * go }, true);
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
    this.box(ctx, { x: 8, y: 251, w: 164, h: 60 }, C.ink);
    this.txt(ctx, 'ONE FINGER', MID, 255, { align: 'center', color: C.yellow });
    ([['PASS', 'TAP WHEN THE RING CLOSES'], ['SET', 'DRAG LEFT, UP OR RIGHT'], ['SPIKE', 'DRAG TO AIM, LET GO'], ['BLOCK', 'DRAG THE PATCH, LET GO']] as const).forEach(([n, t], i) => {
      this.txt(ctx, n, 17, 267 + i * 10.5, { color: C.yellow }); this.txt(ctx, t, 50, 267 + i * 10.5);
    });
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
    this.box(ctx, { x: 30, y: 126, w: 120, h: 51 }, C.ink);
    ([['KILLS', a.kills, b.kills], ['BLOCKS', a.blocks, b.blocks], ['DIGS', a.digs, b.digs], ['PERFECT PASSES', a.perfect, b.perfect]] as const).forEach(([n, x, y], i) => {
      const r = 132 + i * 11;
      this.txt(ctx, n, MID, r, { align: 'center', color: C.dim }); this.txt(ctx, String(x), 40, r, { color: C.yellow }); this.txt(ctx, String(y), 140, r, { align: 'right' });
    });
    this.button(ctx, { x: 30, y: 198, w: 120, h: 24 }, 'PLAY AGAIN', C.red);
    this.button(ctx, { x: 30, y: 230, w: 120, h: 22 }, 'MAIN MENU', '#3b2146');
  }

}
