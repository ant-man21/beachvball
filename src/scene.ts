// The beach, in layers that slide at different speeds as the camera moves: sky, sea, crowd, sand.
import { C, HALF, NET_TOP, PX, W } from './config.ts';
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

export interface View { h: number; ground: number; cam: number }
export const sx = (v: View, x: number) => W / 2 + (x - v.cam) * PX;
export const sy = (v: View, z: number) => v.ground - z * PX;
const SPAN = W + 260; // the court layers are wider than the screen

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

  // the sand, with the court taped on it
  const g = new Px(SPAN, h - ground + 30), X = (x: number) => SPAN / 2 + x * PX;
  for (let y = 0; y < g.h; y++) for (let x = 0; x < SPAN; x++) {
    const n = Math.sin(x * 0.05 + Math.sin(y * 0.11) * 3) + Math.sin(y * 0.33 + x * 0.013), q = r();
    g.set(x, y, col(q < 0.035 ? sand[2] : q > 0.965 ? sand[0] : n > 1.35 ? shade(A.sand, 0.09) : n < -1.4 ? shade(A.sand, -0.07) : A.sand));
  }
  for (let i = 0; i < 110; i++) { const x = r() * SPAN, y = 24 + r() * (g.h - 30); g.oval(x, y, 4 + y * 0.012, 1.7, shade(A.sand, -0.13)); g.oval(x, y + 1.2, 3.4 + y * 0.01, 1, shade(A.sand, 0.1)); }
  const tape = night ? '#c9d6ff' : '#2a62d8', far = 20, near = 62, slant = 9; // y in this layer: the ground line is at 30
  for (const e of [-HALF, HALF]) g.poly([[X(e) + slant, far], [X(e) + slant + 3, far], [X(e) - slant + 4, near], [X(e) - slant, near]], tape);
  g.rect(X(-HALF) + slant, far, HALF * 2 * PX, 2, tape); g.rect(X(-HALF) - slant, near, HALF * 2 * PX + 4, 3, tape); g.rect(X(-HALF) - slant, near + 3, HALF * 2 * PX + 4, 1, shade(A.sand, -0.25));
  for (let i = 0; i < 9; i++) { const x = r() * SPAN, y = 96 + r() * (g.h - 100), k = i % 3; if (k === 0) { for (let a = 0; a < 5; a++) g.limb(x, y, x + Math.cos(a * 1.257) * 7, y + Math.sin(a * 1.257) * 5, 2.2, 1, tone(shade('#ff7d5c', dim))); } else if (k === 1) g.oval(x, y, 5, 3.4, tone(shade('#fff0dc', dim))); else { g.limb(x - 8, y, x + 8, y - 3, 1.5, 1, tone(shade('#a8744a', dim))); g.limb(x + 1, y - 1, x + 5, y - 6, 1, 0.8, tone(shade('#a8744a', dim))); } }

  const c = new Px(84, 34);
  for (const [x, y, q] of [[20, 22, 11], [36, 15, 14], [54, 19, 12], [67, 24, 8], [10, 26, 6]]) c.oval(x, y, q, q * 0.72, [A.cloud, shade(A.cloud, night ? -0.1 : -0.04), shade(A.cloud, -0.12)]);
  c.rect(0, 29, 84, 6, A.cloud); for (let x = 0; x < 84; x++) for (let y = 28; y < 34; y++) c.d[y * 84 + x] = 0;
  cloud = c.bake();
  return { sky: s.bake(), sea: w.bake(), back: b.bake(), sand: g.bake(), key: `${h}${beach}` };
}

export function drawBeach(ctx: Ctx, v: View, beach: Beach, clock: number, hype: number): void {
  if (made?.key !== `${v.h}${beach}`) made = build(v.h, v.ground, beach);
  const A = AIR[beach], at = (k: number) => Math.round(-v.cam * PX * k);
  ctx.drawImage(made.sky, 0, 0);
  for (const c of CLOUDS) { const w = 84 * c.s, x = ((c.x + clock * c.v) % (W + w)) - w; ctx.drawImage(cloud, Math.round(x), Math.round((v.ground - 120) * c.y), Math.round(w), Math.round(34 * c.s)); }
  const seaX = -45 + at(0.12);
  ctx.drawImage(made.sea, seaX, v.ground - 136);
  ctx.fillStyle = A.glint;
  for (let i = 0; i < 26; i++) { const t = clock * 0.9 + i * 1.7, k = Math.sin(t); if (k > 0.55) ctx.fillRect(Math.round((i * 97) % W), Math.round(v.ground - 92 + ((i * 31) % 44)), Math.round(k * 6), 1); }
  const jig = hype > 0 ? Math.round(Math.abs(Math.sin(clock * 11)) * hype * 4) : 0; // the crowd jumps on big points
  ctx.drawImage(made.back, (W - SPAN) / 2 + at(0.8), -jig);
  ctx.drawImage(made.sand, (W - SPAN) / 2 + at(1), v.ground - 30);
}

/** The net, seen almost edge-on: it leans away from you across the court. */
export function drawNet(ctx: Ctx, v: View, shake: number): void {
  const x = Math.round(sx(v, 0) + Math.sin(shake * 40) * shake * 7), top = Math.round(NET_TOP * PX), n = 14; // n slices, far to near
  const y = (k: number) => v.ground - 10 + k * 42, X = (k: number) => x + 9 - k * 18;
  const pole = (k: number, w: number, h: number) => { ctx.fillStyle = C.ink; ctx.fillRect(X(k) - w / 2 - 1, y(k) - h - 1, w + 2, h + 2); ctx.fillStyle = '#ffb14a'; ctx.fillRect(X(k) - w / 2, y(k) - h, w, h); ctx.fillStyle = '#ffdc94'; ctx.fillRect(X(k) - w / 2, y(k) - h, 1, h); };
  pole(0, 4, top + 4);
  for (let i = 0; i < n; i++) {
    const k = i / (n - 1), px = Math.round(X(k)), py = Math.round(y(k));
    ctx.fillStyle = 'rgba(255,246,233,0.75)';
    for (let q = 6; q < 42; q += 4) ctx.fillRect(px, py - top + q, 1, 2);
    ctx.fillStyle = i % 2 ? '#ffffff' : '#f3e7d8';
    ctx.fillRect(px - 1, py - top, 2, 5);
    ctx.fillRect(px - 1, py - top + 41, 2, 2);
  }
  ctx.fillStyle = '#e8365e';
  for (const k of [0.05, 0.95]) for (let q = 0; q < 6; q++) { ctx.fillStyle = q % 2 ? '#ffffff' : '#e8365e'; ctx.fillRect(Math.round(X(k)), Math.round(y(k)) - top - 4 - q * 5, 2, 5); } // antennas
  pole(1, 5, top + 5);
}

// ---------- the ball ----------

const BALLS: HTMLCanvasElement[] = [];
/** One of 16 turns of the ball. */
export function ballArt(turn: number): HTMLCanvasElement {
  if (!BALLS.length) for (let f = 0; f < 16; f++) {
    const g = new Px(20, 20), R = 7.6, a = (f / 16) * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a), cols = ['#ffd93b', '#ffffff', '#2f6fe0'];
    for (let y = 0; y < 20; y++) for (let x = 0; x < 20; x++) {
      const u = (x + 0.5 - 10) / R, w = (y + 0.5 - 10) / R, d = u * u + w * w;
      if (d > 1) continue;
      const z = Math.sqrt(1 - d), p = u * ca + w * sa, q = -u * sa + w * ca, swirl = Math.floor(((Math.atan2(q, p) + z * 1.5) / (Math.PI * 2)) * 6 + 12) % 3, l = -u * 0.45 - w * 0.7;
      g.set(x, y, col(shade(cols[swirl], l > 0.45 ? 0.25 : l < -0.42 ? -0.24 : 0)));
    }
    g.outline(C.ink);
    BALLS.push(g.bake());
  }
  return BALLS[((Math.floor(turn) % 16) + 16) % 16];
}

export function shadow(ctx: Ctx, x: number, y: number, w: number, a: number): void {
  ctx.fillStyle = `rgba(60,28,60,${a})`;
  const r = Math.max(2, Math.round(w)), h = Math.max(1, Math.round(w * 0.28));
  for (let j = -h; j <= h; j++) { const q = Math.round(r * Math.sqrt(1 - (j / (h + 0.5)) ** 2)); ctx.fillRect(Math.round(x) - q, Math.round(y) + j, q * 2, 1); }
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
