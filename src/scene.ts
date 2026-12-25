// The beach, in layers that slide at different speeds as the camera moves: sky, sea, crowd, sand.
import { C, HALF, NET_TOP, PX, W, WIDE } from './config.ts';
import { Px, col, rng, shade, tone } from './px.ts';
import { clamp } from './util.ts';

type Ctx = CanvasRenderingContext2D;
export type Beach = 'noon' | 'sunset' | 'night';
interface Air { sky: string[]; sun: string; halo: string; sea: string[]; glint: string; sand: string; far: string; tint: string; cloud: string }
const AIR: Record<Beach, Air> = {
  noon: { sky: ['#1f78d8', '#2f97ea', '#5bb8f5', '#96dbfa', '#d9f4f8'], sun: '#fffbe0', halo: '#ffefa0', sea: ['#1565b0', '#1f8bc9', '#36b3d6', '#7fdcd8'], glint: '#e8ffff', sand: '#f0cb8a', far: '#3d7f9e', tint: '', cloud: '#ffffff' },
  sunset: { sky: ['#2d2263', '#6b3488', '#c44c80', '#f5785f', '#ffb45e', '#ffe08c'], sun: '#fff0b0', halo: '#ffc36b', sea: ['#4d3580', '#8f4a86', '#d96f72', '#ffb06e'], glint: '#ffe9a8', sand: '#e3a878', far: '#5c3670', tint: 'rgba(120,40,110,0.16)', cloud: '#ff9f86' },
  night: { sky: ['#080c2a', '#0f1741', '#1d2a63', '#324384'], sun: '#f4f1da', halo: '#8d9ad8', sea: ['#0d1a45', '#16306b', '#25509a', '#3f7bbd'], glint: '#cfe4ff', sand: '#a08fae', far: '#141c46', tint: 'rgba(20,16,80,0.3)', cloud: '#39488c' },
};

/** ground: where the middle of the court is on the canvas. lift: the whole picture moved up (menu). */
export interface View { h: number; ground: number; cam: number; zoom: number; lift: number }
// The camera is up a little, so the court is a band: things nearer you (y > 0) are bigger and lower
const K = 0.042, TILT = 400;
export const near = (v: View, y: number) => v.zoom / (1 - y * K);
export const sx = (v: View, x: number, y = 0) => W / 2 + (x - v.cam) * PX * near(v, y);
export const sy = (v: View, z: number, y = 0) => v.ground + TILT * v.zoom * (1 / (1 - y * K) - 1) - z * PX * near(v, y);
const SPAN = W + 260; // the crowd layer is wider than the screen
const TW = 1000, TH = 430, ROW = 18, TOP = 9; // the sand picture: 40 px a metre across, ROW px a metre deep, from y = -TOP
const FAR = 42; // the scenery starts this far above the middle of the court

interface Layers { sky: HTMLCanvasElement; sea: HTMLCanvasElement; back: HTMLCanvasElement; sand: HTMLCanvasElement; key: string }
let made: Layers | null = null;
const CLOUDS = [{ x: 60, y: 0.3, s: 1.2, v: 3 }, { x: 260, y: 0.2, s: 0.9, v: 4.5 }, { x: 390, y: 0.42, s: 1.5, v: 2.2 }, { x: 160, y: 0.52, s: 0.7, v: 5 }];
let cloud: HTMLCanvasElement;

function palm(g: Px, x: number, y: number, h: number, lean: number, seed: number, dark: number): void {
  const r = rng(seed), tx = x + lean, ty = y - h, bark = tone(shade('#a8744a', dark)), leaf = [tone(shade('#2f9e57', dark)), tone(shade('#46bb62', dark))];
  for (let i = 0; i < h; i += 3) { const k = i / h; g.limb(x + lean * k * k, y - i, x + lean * k * k, y - i - 2, 4.5 - k * 2, 4 - k * 2, i % 6 ? bark : [bark[1], bark[2], bark[2]]); }
  for (let n = 0; n < 9; n++) {
    const a = -0.35 + (n / 8) * (Math.PI + 0.7), len = 36 + r() * 16;
    let px = tx, py = ty;
    for (let k = 1; k <= 12; k++) {
      const q = k / 12, nx = tx + Math.cos(a) * len * q, ny = ty - Math.sin(a) * len * q * 0.62 + q * q * 26;
      g.limb(px, py, nx, ny, 2.4 - q * 1.4, 2 - q * 1.4, leaf[n % 2]);
      if (k > 2) { g.limb(nx, ny, nx - 2, ny + 8 - q * 4, 1.4, 0.7, leaf[n % 2]); g.limb(nx, ny, nx + 3, ny + 6 - q * 3, 1.2, 0.6, leaf[n % 2]); }
      px = nx; py = ny;
    }
  }
  for (const [cx, cy] of [[-3, 3], [3, 4], [0, 6]]) g.oval(tx + cx, ty + cy, 3, 3, tone(shade('#7a4a2b', dark)));
}
function umbrella(g: Px, x: number, y: number, r: number, a: string, b: string): void {
  g.rect(x - 1, y - r * 1.5, 2, r * 1.5, '#e8e0d0');
  for (let i = -r; i <= r; i++) { const top = Math.sqrt(1 - (i / r) ** 2) * r * 0.62, k = Math.floor(((i + r) / (2 * r)) * 5.99); g.rect(x + i, y - r * 1.4 - top, 1, top + (Math.abs(i) % 5 < 3 ? 2 : 1), i < -r * 0.4 ? shade(k % 2 ? a : b, 0.12) : i > r * 0.5 ? shade(k % 2 ? a : b, -0.18) : k % 2 ? a : b); }
  g.rect(x - 1, y - r * 2.1, 2, 3, '#fff6e9');
}

function build(h: number, ground: number, beach: Beach): Layers {
  const A = AIR[beach], r = rng(7), night = beach === 'night', horizon = ground - 96;
  // sky and sun
  const s = new Px(W, h);
  s.fade(0, 0, W, horizon + 2, A.sky);
  const sunX = beach === 'noon' ? 330 : 118, sunY = beach === 'noon' ? horizon * 0.24 : beach === 'sunset' ? horizon - 34 : horizon * 0.3, sr = beach === 'sunset' ? 34 : 22;
  for (let y = -sr * 3; y <= sr * 3; y++) for (let x = -sr * 3; x <= sr * 3; x++) { const d = Math.hypot(x, y); if (d < sr) s.set(sunX + x, sunY + y, col(A.sun)); else if (d < sr * 3 && r() < (1 - (d - sr) / (sr * 2)) ** 2 * 0.6 && ((x + y) & 1)) s.set(sunX + x, sunY + y, col(A.halo)); }
  if (night) { for (const [u, v, q] of [[-6, -5, 5], [7, 3, 4], [-3, 9, 3]]) s.oval(sunX + u, sunY + v, q, q, '#dcd8bd'); for (let i = 0; i < 120; i++) s.set(r() * W, r() * r() * horizon, col(r() < 0.2 ? '#ffffff' : '#8d9ad8')); }

  // the sea, an island and a couple of sails
  const w = new Px(W + 90, 110);
  for (let i = 0; i < 150; i++) { const t = i / 150, q = Math.sin(t * Math.PI) * 17 + Math.sin(t * 19) * 2.5 + Math.sin(t * 41) * 1.4; w.rect(300 + i, 40 - q, 1, q + 1, shade(A.far, i % 7 < 2 ? 0.05 : 0)); w.rect(300 + i, 40 - q, 1, 2, shade(A.far, 0.16)); }
  w.fade(0, 40, W + 90, 60, A.sea);
  for (let i = 0; i < 200; i++) { const y = 43 + r() * 52, k = (y - 40) / 60; w.rect(r() * (W + 90), y, 3 + k * 13 * r(), 1, r() < 0.4 ? A.glint : shade(A.sea[Math.min(A.sea.length - 1, Math.floor(k * A.sea.length))], 0.16)); }
  for (const [x, k] of [[70, 1], [222, 0.7]]) { w.poly([[x, 42 - 22 * k], [x, 40], [x + 13 * k, 40]], night ? '#9aa6d8' : '#fff6e9'); w.poly([[x - 2, 42 - 18 * k], [x - 2, 40], [x - 9 * k, 40]], night ? '#7f8cc6' : '#ff9a6b'); w.rect(x - 9 * k, 41, 22 * k, 3 * k, shade('#7a3b2e', night ? -0.4 : 0)); }

  // behind the court: dunes, palms, umbrellas, the crowd and the boards
  const b = new Px(SPAN, h), sand = tone(A.sand), dim = night ? -0.42 : beach === 'sunset' ? -0.18 : 0, y0 = ground - 42;
  for (let x = 0; x < SPAN; x++) { const q = Math.sin(x * 0.021) * 4 + Math.sin(x * 0.057) * 2; b.rect(x, y0 - 6 + q, 1, 70, shade(A.sand, -0.06)); b.rect(x, y0 - 6 + q, 1, 2, sand[0]); }
  palm(b, 36, y0 + 2, 168, -14, 3, dim); palm(b, 88, y0 + 2, 118, 18, 5, dim); palm(b, SPAN - 60, y0 + 2, 150, 20, 9, dim); palm(b, SPAN - 118, y0 + 2, 104, -10, 12, dim);
  for (const [x, q, c1, c2] of [[146, 24, '#ff6b6b', '#fff6e9'], [262, 20, '#37b6d9', '#ffe9a8'], [420, 22, '#ff9a3c', '#fff6e9'], [532, 25, '#7a5bd6', '#ffd3e6']] as const) umbrella(b, x, y0, q, shade(c1, dim), shade(c2, dim));
  const skins = ['#f0bd94', '#c98a5c', '#8a5636', '#e0a070'], tops = ['#37b6d9', '#ffd23f', '#ff6b6b', '#7a5bd6', '#fff6e9', '#4fc27a', '#ff9a3c'], hairs = ['#2b1a26', '#5a3420', '#f3cf6b', '#a8452e', '#1c1420'];
  for (let row = 0; row < 2; row++) for (let x = 8 + row * 7; x < SPAN - 6; x += 13 + r() * 5) {
    const y = y0 + 1 + row * 7 + r() * 2, mute = dim - 0.1 + row * 0.05, sk = shade(skins[(r() * 4) | 0], mute), tp = shade(tops[(r() * 7) | 0], mute), hr = shade(hairs[(r() * 5) | 0], mute);
    b.oval(x, y + 12, 6, 9, tone(tp, 0.7)); b.oval(x, y, 4, 4.6, tone(sk, 0.7)); b.oval(x - 0.5, y - 2.5, 4.4, 3, hr);
    if (r() < 0.25) { b.limb(x + 4, y + 8, x + 7, y - 7, 1.6, 1.4, tone(sk, 0.5)); if (r() < 0.6) b.rect(x + 3, y - 15, 9, 7, shade(tops[(r() * 7) | 0], mute)); }
    else if (r() < 0.2) b.rect(x - 5, y - 3, 10, 2, shade('#fff6e9', mute)); // cap
  }
  b.rect(0, ground - 24, SPAN, 13, shade('#1d4fb8', dim)); b.rect(0, ground - 24, SPAN, 2, shade('#4f83e6', dim)); b.rect(0, ground - 12, SPAN, 2, shade('#123680', dim));
  for (let x = 0; x < SPAN; x += 115) { b.rect(x, ground - 24, 2, 13, shade('#123680', dim)); for (let i = 0; i < 3; i++) { b.oval(x + 26 + i * 30, ground - 17.5, 3.5, 3.5, shade('#ffd23f', dim)); b.rect(x + 34 + i * 30, ground - 19, 13, 1, shade('#fff6e9', dim)); b.rect(x + 34 + i * 30, ground - 16, 9, 1, shade('#fff6e9', dim)); } }
  if (night) for (let x = 0; x < SPAN; x += 1) { const q = Math.abs(Math.sin((x / SPAN) * Math.PI * 4)) * 16; if (x % 14 === 0) b.oval(x, y0 - 72 + q, 2, 2, ['#ffe14a', '#ff8a8a', '#8fe0ff'][(x / 14) % 3 | 0]); else b.set(x, y0 - 75 + q, col('#241432')); }

  // the sand, seen from straight above: drawFloor lays it down in perspective
  const g = new Px(TW, TH);
  for (let y = 0; y < TH; y++) for (let x = 0; x < TW; x++) {
    const n = Math.sin(x * 0.035 + Math.sin(y * 0.13) * 2.5) + Math.sin(y * 0.4 + x * 0.011) * 0.8, q = r();
    g.set(x, y, col(q < 0.012 ? shade(A.sand, -0.12) : n > 1.3 ? shade(A.sand, 0.08) : n < -1.3 ? shade(A.sand, -0.06) : A.sand));
  }
  for (let i = 0; i < 260; i++) { const x = r() * TW, y = r() * TH; g.oval(x, y, 4.5, 1.5, shade(A.sand, -0.13)); g.oval(x + 0.5, y + 1, 3.6, 0.9, shade(A.sand, 0.1)); }
  for (let i = 0; i < 16; i++) { const x = r() * TW, y = (13.6 + r() * 9) * ROW, k = i % 3; if (k === 0) { for (let a = 0; a < 5; a++) g.limb(x, y, x + Math.cos(a * 1.257) * 5, y + Math.sin(a * 1.257) * 2.6, 1.3, 0.7, tone(shade('#ff7d5c', dim))); } else if (k === 1) g.oval(x, y, 3.4, 1.7, tone(shade('#fff0dc', dim))); else g.limb(x - 7, y, x + 7, y - 1, 0.9, 0.7, tone(shade('#a8744a', dim))); }

  const c = new Px(84, 34);
  for (const [x, y, q] of [[20, 22, 11], [36, 15, 14], [54, 19, 12], [67, 24, 8], [10, 26, 6]]) c.oval(x, y, q, q * 0.72, [A.cloud, shade(A.cloud, night ? -0.1 : -0.04), shade(A.cloud, -0.12)]);
  c.rect(0, 29, 84, 6, A.cloud); for (let x = 0; x < 84; x++) for (let y = 28; y < 34; y++) c.d[y * 84 + x] = 0;
  cloud = c.bake();
  return { sky: s.bake(), sea: w.bake(), back: b.bake(), sand: g.bake(), key: `${h}${beach}` };
}

/** The sky, still. Also gets the scenery ready if the beach or the screen changed. */
export function drawSky(ctx: Ctx, v: View, beach: Beach): void {
  if (made?.key !== `${v.h}${beach}`) made = build(v.h, v.ground - FAR, beach);
  ctx.drawImage(made.sky, 0, -v.lift);
}
/** Sea and crowd: a long way off, so they barely move, and never shake. */
export function drawBeach(ctx: Ctx, v: View, beach: Beach, clock: number, hype: number): void {
  const base = v.ground - FAR;
  if (!made) return;
  const A = AIR[beach], at = (k: number) => Math.round(-v.cam * PX * k);
  for (const c of CLOUDS) { const w = 84 * c.s, x = ((c.x + clock * c.v) % (W + w)) - w; ctx.drawImage(cloud, Math.round(x), Math.round((base - 120) * c.y), Math.round(w), Math.round(34 * c.s)); }
  const seaX = -45 + at(0.12);
  ctx.drawImage(made.sea, seaX, base - 136);
  ctx.fillStyle = A.glint;
  for (let i = 0; i < 26; i++) { const t = clock * 0.9 + i * 1.7, k = Math.sin(t); if (k > 0.55) ctx.fillRect(Math.round((i * 97) % W), Math.round(base - 92 + ((i * 31) % 44)), Math.round(k * 6), 1); }
  const jig = hype > 0 ? Math.round(Math.abs(Math.sin(clock * 11)) * hype * 2) : 0; // the crowd jumps on big points
  ctx.drawImage(made.back, (W - SPAN) / 2 + at(0.87 * v.zoom), -jig); // in step with the sand it stands on
}
export function drawSand(ctx: Ctx, v: View, beach: Beach): void { if (made) drawFloor(ctx, v, beach, made.sand); }

/** The sand in perspective, a strip at a time, then the court lines. */
function drawFloor(ctx: Ctx, v: View, beach: Beach, sand: HTMLCanvasElement): void {
  const y0 = v.ground - FAR - 30, end = v.h + v.lift, T = TILT * v.zoom;
  for (let Y = y0; Y < end; Y += 2) {
    const s = 1 + (Y - v.ground) / T, k = v.zoom * s, w = W / k, row = ((1 - 1 / s) / K + TOP) * ROW;
    ctx.drawImage(sand, TW / 2 + v.cam * PX - w / 2, clamp(Math.floor(row), 0, TH - 1), w, 1, 0, Y, W, 2);
  }
  const tape = beach === 'night' ? '#c9d6ff' : '#2a62d8', dark = shade(AIR[beach].sand, -0.25), a = Math.round(sy(v, 0, -WIDE)), b = Math.round(sy(v, 0, WIDE));
  for (const e of [-HALF, HALF]) for (let Y = a; Y < b; Y++) {
    const s = 1 + (Y - v.ground) / T, w = Math.max(2, Math.round(3 * v.zoom * s)), x = Math.round(W / 2 + (e - v.cam) * PX * v.zoom * s - w / 2);
    if (x > -9 && x < W + 9) { ctx.fillStyle = dark; ctx.fillRect(x + w, Y, 1, 1); ctx.fillStyle = tape; ctx.fillRect(x, Y, w, 1); }
  }
  for (const [y, Y] of [[-WIDE, a], [WIDE, b]]) { const x0 = Math.round(sx(v, -HALF, y)) - 1, x1 = Math.round(sx(v, HALF, y)) + 2, t = Math.max(2, Math.round(2.6 * near(v, y))); ctx.fillStyle = dark; ctx.fillRect(x0, Y + t, x1 - x0, 1); ctx.fillStyle = tape; ctx.fillRect(x0, Y, x1 - x0, t); }
}

/** The net across the court. From the side you see it nearly edge-on; it opens up as the camera moves off it. */
export function drawNet(ctx: Ctx, v: View, shake: number): void {
  const E = WIDE + 0.35, xa = sx(v, 0, -E), xb = sx(v, 0, E), n = Math.max(9, Math.round(Math.abs(xb - xa))), sag = Math.sin(shake * 40) * shake * 7;
  const at = (i: number): [number, number, number, number] => { const s0 = near(v, -E), s1 = near(v, E), s = s0 + ((s1 - s0) * i) / n, y = (1 - v.zoom / s) / K; return [Math.round(sx(v, 0, y) + sag * Math.sin((i / n) * Math.PI)), sy(v, 0, y), NET_TOP * PX * s, s]; };
  const pole = (i: number, y: number) => { const s = near(v, y), w = Math.max(3, Math.round(4.6 * s)), h = Math.round((NET_TOP * PX + 5) * s), x = Math.round(at(i)[0] - w / 2), b = Math.round(sy(v, 0, y)); ctx.fillStyle = C.ink; ctx.fillRect(x - 1, b - h - 1, w + 2, h + 2); ctx.fillStyle = '#ffb14a'; ctx.fillRect(x, b - h, w, h); ctx.fillStyle = '#ffdc94'; ctx.fillRect(x, b - h, 1, h); };
  pole(0, -E);
  for (let i = 0; i <= n; i++) {
    const [x, base, top, s] = at(i), t = Math.round(base - top);
    ctx.fillStyle = 'rgba(255,246,233,0.16)'; ctx.fillRect(x, t, 1, Math.round(40 * s));
    ctx.fillStyle = 'rgba(255,250,240,0.8)';
    for (let q = 6; q < 40; q += 5) ctx.fillRect(x, Math.round(t + q * s), 1, i % 3 ? 1 : Math.round(3 * s));
    ctx.fillStyle = '#ffffff'; ctx.fillRect(x - 1, t, 2, Math.max(3, Math.round(5 * s)));
    ctx.fillStyle = '#ffe14a'; ctx.fillRect(x - 1, Math.round(t + 40 * s), 2, 2);
  }
  for (const y of [-WIDE, WIDE]) { const s = near(v, y), x = Math.round(sx(v, 0, y)), t = Math.round(sy(v, NET_TOP, y)); for (let q = 0; q < 6; q++) { ctx.fillStyle = q % 2 ? '#ffffff' : '#e8365e'; ctx.fillRect(x - 1, Math.round(t - (q + 1) * 5 * s), 2, Math.ceil(5 * s)); } } // antennas
  pole(n, E);
}

// ---------- the ball ----------

const BALLS = new Map<number, HTMLCanvasElement[]>();
/** One of 16 turns of the ball, for a radius in whole pixels. The picture is 2r + 4 wide. */
export function ballArt(turn: number, r: number): HTMLCanvasElement {
  let set = BALLS.get(r);
  if (!set) {
    BALLS.set(r, (set = []));
    const n = 2 * r + 4, m = n / 2, R = r - 0.4, cols = ['#ffd93b', '#ffffff', '#2f6fe0'];
    for (let f = 0; f < 16; f++) {
      const g = new Px(n, n), a = (f / 16) * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a);
      for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
        const u = (x + 0.5 - m) / R, w = (y + 0.5 - m) / R, d = u * u + w * w;
        if (d > 1) continue;
        const z = Math.sqrt(1 - d), p = u * ca + w * sa, q = -u * sa + w * ca, swirl = Math.floor(((Math.atan2(q, p) + z * 1.5) / (Math.PI * 2)) * 6 + 12) % 3, l = -u * 0.45 - w * 0.7;
        g.set(x, y, col(shade(cols[swirl], l > 0.45 ? 0.25 : l < -0.42 ? -0.24 : 0)));
      }
      g.outline(C.ink);
      set.push(g.bake());
    }
  }
  return set[((Math.floor(turn) % 16) + 16) % 16];
}

export function shadow(ctx: Ctx, x: number, y: number, w: number, a: number): void {
  ctx.fillStyle = `rgba(60,28,60,${a})`;
  const r = Math.max(2, Math.round(w)), h = Math.max(1, Math.round(w * 0.28));
  for (let j = -h; j <= h; j++) { const q = Math.round(r * Math.sqrt(1 - (j / (h + 0.5)) ** 2)); ctx.fillRect(Math.round(x) - q, Math.round(y) + j, q * 2, 1); }
}
/** A ring lying on the sand, r across. */
export function flatRing(ctx: Ctx, x: number, y: number, r: number, c: string): void {
  for (const [q, f] of [[2, C.ink], [0, c]] as const) { ctx.fillStyle = f; for (let i = 0; i < 40; i++) { const t = (i / 40) * Math.PI * 2; ctx.fillRect(Math.round(x + Math.cos(t) * r) - 1 - q / 2, Math.round(y + Math.sin(t) * r * 0.42) - 1 - q / 2, 2 + q, 2 + q); } }
}
/** The part of the court a block takes away: from the hitter, past the blocker's hands, onto the sand. */
export function blockShade(ctx: Ctx, v: View, q: { x: number; y: number }, wall: number, wide: number, c: string): void {
  const dir = q.x > 0 ? -1 : 1, far = Math.abs(q.x) || 1;
  ctx.fillStyle = c;
  ctx.beginPath();
  const edge: [number, number][] = [];
  for (const [s, from, to] of [[-1, 0, 12], [1, 12, 0]]) for (let i = from; i !== to + Math.sign(to - from); i += Math.sign(to - from)) { const X = (i / 12) * HALF, y = clamp(q.y + ((wall + s * wide - q.y) * (far + X)) / far, -WIDE, WIDE); edge.push([sx(v, dir * X, y), sy(v, 0, y)]); }
  edge.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.fill();
}
/** A pixel ring. */
export function ring(ctx: Ctx, x: number, y: number, r: number, thick: number, c: string): void {
  ctx.fillStyle = c;
  const n = Math.max(12, Math.ceil(r * 5));
  for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2; ctx.fillRect(Math.round(x + Math.cos(a) * r - thick / 2), Math.round(y + Math.sin(a) * r - thick / 2), thick, thick); }
}
export const tintOf = (b: Beach) => AIR[b].tint;
export const sandOf = (b: Beach) => AIR[b].sand;
export const fadeOut = (t: number, len: number) => clamp(1 - t / len, 0, 1);
