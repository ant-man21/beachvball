// All the pixel art, built in code (gen 1: see docs/concept for where it came from).
// Players are drawn on a small grid at 1 sprite pixel = 1 canvas pixel. Everything
// here works in canvas pixels unless it says "world".
import { COURT, C, H, HD, NET, NET_BOTTOM, NET_TOP, W, ZM } from './config.ts';
import { clamp, lerp } from './util.ts';

type Ctx = CanvasRenderingContext2D;
const INK = C.ink;

const rgb = (h: string) => { const n = parseInt(h.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
const shades = new Map<string, string>();
/** Darker (f < 0) or lighter (f > 0) version of a colour. */
export function shade(c: string, f: number): string {
  const key = c + f;
  let v = shades.get(key);
  if (!v) shades.set(key, (v = '#' + rgb(c).map((n) => clamp(Math.round(f < 0 ? n * (1 + f) : n + (255 - n) * f), 0, 255).toString(16).padStart(2, '0')).join('')));
  return v;
}
export const rng = (seed: number) => () => ((seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff) / 0x7fffffff);
function canvas(w: number, h: number): [HTMLCanvasElement, Ctx] {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return [c, c.getContext('2d')!];
}

class Grid {
  w: number; h: number; px: (string | null)[];
  constructor(w: number, h: number) { this.w = w; this.h = h; this.px = new Array(w * h).fill(null); }
  get(x: number, y: number): string | null { return x >= 0 && y >= 0 && x < this.w && y < this.h ? this.px[y * this.w + x] : null; }
  set(x: number, y: number, c: string): void { x = Math.round(x); y = Math.round(y); if (x >= 0 && y >= 0 && x < this.w && y < this.h) this.px[y * this.w + x] = c; }
  rect(x: number, y: number, w: number, h: number, c: string): void { for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) this.set(x + i, y + j, c); }
  /** A thick line, shaded on its far edge. */
  limb(x0: number, y0: number, x1: number, y1: number, w: number, c: string): void {
    const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), 1), o = (w - 1) / 2;
    for (const [k, col] of [[0, shade(c, -0.2)], [1, c]] as const) for (let i = 0; i <= n; i++) {
      this.rect(Math.round(lerp(x0, x1, i / n) - o), Math.round(lerp(y0, y1, i / n) - o), w - k, w - k, col);
    }
  }
  outline(c: string): void {
    const add: number[] = [];
    for (let y = 0; y < this.h; y++) for (let x = 0; x < this.w; x++) {
      if (!this.get(x, y) && (this.get(x - 1, y) || this.get(x + 1, y) || this.get(x, y - 1) || this.get(x, y + 1))) add.push(y * this.w + x);
    }
    for (const i of add) this.px[i] = c;
  }
  turned(): Grid {
    const g = new Grid(this.h, this.w);
    for (let y = 0; y < this.h; y++) for (let x = 0; x < this.w; x++) g.px[x * g.w + (this.h - 1 - y)] = this.get(x, y);
    return g;
  }
  mirrored(): Grid {
    const g = new Grid(this.w, this.h);
    for (let y = 0; y < this.h; y++) for (let x = 0; x < this.w; x++) g.px[y * this.w + x] = this.get(this.w - 1 - x, y);
    return g;
  }
  bake(solid?: string): HTMLCanvasElement {
    const [c, x] = canvas(this.w, this.h);
    this.px.forEach((p, i) => { if (p) { x.fillStyle = solid ?? p; x.fillRect(i % this.w, (i / this.w) | 0, 1, 1); } });
    return c;
  }
}

// ---------- players ----------

type Joint = [number, number]; // x from the middle, height off the sand (sprite px)
interface Skeleton { drop: number; feet: [Joint, Joint]; knees: [Joint, Joint]; arms: [[Joint, Joint], [Joint, Joint]]; raised?: boolean; platform?: boolean }
/** A little skeleton per pose. drop = how far the hips sink; arms are [elbow, hand], left then right. */
const POSES: Record<string, Skeleton> = {
  ready: { drop: 3, feet: [[-8, 0], [8, 0]], knees: [[-8, 6], [8, 6]], arms: [[[-12, 19], [-8, 13]], [[12, 19], [8, 13]]] },
  run0: { drop: 1, feet: [[-4, 4], [5, 0]], knees: [[-5, 9], [5, 6]], arms: [[[-11, 21], [-8, 26]], [[11, 20], [12, 14]]] },
  run1: { drop: 0, feet: [[-3, 0], [3, 1]], knees: [[-3, 6], [4, 7]], arms: [[[-10, 20], [-11, 15]], [[10, 20], [11, 15]]] },
  run2: { drop: 1, feet: [[-5, 0], [4, 4]], knees: [[-5, 6], [5, 9]], arms: [[[-11, 20], [-12, 14]], [[11, 21], [8, 26]]] },
  bump: { drop: 4, feet: [[-8, 0], [7, 0]], knees: [[-9, 5], [8, 5]], arms: [[[3, 17], [14, 15]], [[11, 20], [15, 17]]], platform: true },
  set: { drop: 1, feet: [[-5, 0], [5, 0]], knees: [[-5, 6], [5, 6]], arms: [[[-12, 32], [-5, 43]], [[12, 32], [5, 43]]], raised: true },
  cock: { drop: 0, feet: [[-6, 6], [2, 5]], knees: [[-4, 8], [5, 8]], arms: [[[-9, 36], [-8, 48]], [[16, 32], [10, 37]]], raised: true },
  hit: { drop: 0, feet: [[-4, 1], [5, 3]], knees: [[-4, 7], [5, 8]], arms: [[[-11, 21], [-6, 18]], [[10, 36], [7, 48]]], raised: true },
  block: { drop: 0, feet: [[-4, 1], [4, 1]], knees: [[-4, 7], [4, 7]], arms: [[[-9, 35], [-8, 47]], [[9, 35], [8, 47]]], raised: true },
  dive: { drop: 0, feet: [[-5, 0], [4, 1]], knees: [[-4, 6], [4, 6]], arms: [[[-7, 37], [-4, 48]], [[7, 37], [4, 48]]], raised: true },
  cheer: { drop: 0, feet: [[-6, 0], [6, 0]], knees: [[-5, 6], [5, 6]], arms: [[[-13, 32], [-13, 42]], [[13, 32], [13, 42]]], raised: true },
};
interface Kit { top: string; trim: string; shorts: string }
export const KITS: Record<'home' | 'away', Kit> = {
  home: { top: C.red, trim: C.yellow, shorts: '#2a1a4a' },
  away: { top: C.blue, trim: C.white, shorts: C.white },
};
interface Look { kit: 'home' | 'away'; skin: string; hair: string; style: 'visor' | 'pony' | 'cap' | 'afro'; num: string; front: boolean }
export const CAST: Record<string, Look> = {
  a1: { kit: 'home', skin: '#a86d45', hair: '#1d1a24', style: 'visor', num: '7', front: false },
  a2: { kit: 'home', skin: '#f1c7a1', hair: '#c9762b', style: 'pony', num: '2', front: false },
  b1: { kit: 'away', skin: '#d9a06f', hair: '#4a2c1d', style: 'cap', num: '9', front: true },
  b2: { kit: 'away', skin: '#7a4b2e', hair: '#1d1a24', style: 'afro', num: '4', front: true },
};
const DIGITS: Record<string, string> = {
  2: '01110100010000100010001000100011111', 4: '00010001100101010010111110001000010', 7: '11111000010001000100010000100001000', 9: '01110100011000101111000010001001100',
};

export interface Sprite { img: HTMLCanvasElement; sil: HTMLCanvasElement; ox: number; oy: number }
const sprites = new Map<string, Sprite>();
/** One player in one pose: the picture, its shadow shape, and where his feet are in it. */
export function sprite(id: string, pose: string, flip = false): Sprite {
  const key = `${id}/${pose}/${flip}`;
  const hit = sprites.get(key);
  if (hit) return hit;
  const o = CAST[id], dive = pose === 'dive', p = POSES[pose] ?? POSES.ready, k = KITS[o.kit];
  const g = new Grid(46, 62), cx = 22, floor = 56, y = (h: number) => floor - h;
  const { skin, front, hair } = o, dark = shade(skin, -0.22);
  const hip = 12 - p.drop, sh = hip + 17, neck = sh + 1;
  // legs and bare feet
  p.feet.forEach(([fx, fh], i) => {
    const s = i ? 1 : -1, [kx, kh] = p.knees[i], c = i ? shade(skin, -0.08) : skin;
    g.limb(cx + s * 3, y(hip), cx + kx, y(kh), 5, c);
    g.limb(cx + kx, y(kh), cx + fx, y(fh + 1), 4, c);
    g.rect(cx + fx - 2 + (i ? 0 : -1), y(fh), 5, 2, dark);
  });
  // shorts
  g.rect(cx - 6, y(hip + 5), 13, 6, k.shorts); g.rect(cx - 7, y(hip), 6, 4, k.shorts); g.rect(cx + 2, y(hip), 6, 4, k.shorts);
  g.rect(cx + 5, y(hip + 5), 2, 6, shade(k.shorts, -0.25)); g.rect(cx + 6, y(hip), 2, 4, shade(k.shorts, -0.25));
  g.rect(cx - 7, y(hip - 3), 6, 1, k.trim); g.rect(cx + 2, y(hip - 3), 6, 1, k.trim);
  const arm = (i: 0 | 1) => {
    const s = i ? 1 : -1, [[ex, eh], [hx, hh]] = p.arms[i], c = i ? shade(skin, -0.08) : skin, d = p.raised ? 0 : p.drop;
    g.limb(cx + s * 7, y(sh - 2), cx + ex, y(eh - d), 4, c);
    g.limb(cx + ex, y(eh - d), cx + hx, y(hh - d), 3, c);
    g.rect(cx + hx - 1, y(hh - d) - 1, 3, 3, shade(c, 0.12));
  };
  const behind = !front && !p.platform; // seen from the back, arms reaching forward are hidden by the body
  if (behind) { arm(0); arm(1); }
  // tank top and number
  g.rect(cx - 6, y(sh - 1), 13, 12, k.top); g.rect(cx - 7, y(sh - 2), 15, 4, k.top);
  g.rect(cx + 5, y(sh - 1), 2, 12, shade(k.top, -0.28)); g.rect(cx - 6, y(sh - 1), 5, 1, shade(k.top, 0.35));
  g.rect(cx - 6, y(hip + 6), 13, 1, k.trim);
  g.rect(cx - 2, y(sh), 5, 2, skin);
  const n = DIGITS[o.num];
  for (let i = 0; i < 35; i++) if (n[i] === '1') g.set(cx - 2 + (i % 5), y(sh - 4) + ((i / 5) | 0), k.trim);
  if (!behind) { arm(0); arm(1); }
  if (p.platform) g.rect(cx + 12, y(16 - p.drop) - 1, 5, 3, shade(skin, 0.15));
  // head
  const hy = y(neck + 11);
  g.rect(cx - 4, hy, 9, 11, skin); g.rect(cx - 5, hy + 2, 11, 7, skin); g.rect(cx + 4, hy + 2, 2, 7, dark);
  if (front) {
    g.rect(cx - 4, hy - 1, 9, 3, hair); g.rect(cx - 5, hy + 1, 11, 2, hair); g.rect(cx - 5, hy + 3, 1, 3, hair); g.rect(cx + 5, hy + 3, 1, 3, hair);
    g.rect(cx - 4, hy + 5, 4, 2, INK); g.rect(cx + 1, hy + 5, 4, 2, INK); g.set(cx, hy + 5, INK); // shades
    g.set(cx - 3, hy + 5, '#29adff'); g.set(cx + 2, hy + 5, '#29adff');
    g.rect(cx - 1, hy + 9, 3, 1, pose === 'cheer' ? C.white : dark);
  } else {
    g.rect(cx - 4, hy - 1, 9, 9, hair); g.rect(cx - 5, hy + 1, 11, 6, hair); g.rect(cx + 4, hy + 1, 2, 6, shade(hair, -0.25));
  }
  g.rect(cx - 3, hy, 3, 1, shade(hair, 0.3));
  if (o.style === 'visor') { g.rect(cx - 5, hy + 2, 11, 2, k.trim); if (front) g.rect(cx - 5, hy + 4, 11, 1, shade(k.trim, -0.3)); }
  if (o.style === 'cap') { g.rect(cx - 4, hy - 2, 9, 5, k.trim); g.rect(cx - 5, hy, 11, 3, k.trim); if (front) g.rect(cx - 6, hy + 3, 13, 1, shade(k.trim, -0.35)); }
  if (o.style === 'pony') { if (front) g.rect(cx + 5, hy + 2, 2, 8, hair); else { g.rect(cx - 1, hy + 4, 3, 10, hair); g.rect(cx - 1, hy + 4, 3, 1, k.trim); } }
  if (o.style === 'afro') { g.rect(cx - 6, hy - 2, 13, front ? 4 : 10, hair); g.rect(cx - 4, hy - 4, 9, 2, hair); g.rect(cx - 7, hy, 2, 7, hair); g.rect(cx + 6, hy, 2, 7, hair); }
  g.outline(INK);
  let out = dive ? g.turned() : g, ox = dive ? 34 : cx;
  if (flip) { out = out.mirrored(); ox = out.w - 1 - ox; }
  const s = { img: out.bake(), sil: out.bake(INK), ox, oy: dive ? 34 : floor + 1 };
  sprites.set(key, s);
  return s;
}

let balls: HTMLCanvasElement[] | null = null;
/** The ball (13 x 13), in 4 spin frames. */
export function ballArt(frame: number): HTMLCanvasElement {
  balls ??= [0, 1, 2, 3].map((f) => {
    const g = new Grid(13, 13);
    for (let y = 0; y < 13; y++) for (let x = 0; x < 13; x++) {
      const dx = x - 6, dy = y - 6;
      if (dx * dx + dy * dy > 27) continue;
      const a = Math.atan2(dy, dx) + (f * Math.PI) / 6 + Math.hypot(dx, dy) * 0.16;
      const c = [C.yellow, C.white, '#1b9ad6'][((Math.floor((a / Math.PI) * 3) % 3) + 3) % 3];
      g.set(x, y, x + y > 15 ? shade(c, -0.22) : c);
    }
    g.outline(INK);
    return g.bake();
  });
  return balls[((Math.floor(frame) % 4) + 4) % 4];
}

// ---------- the beach ----------

export type Beach = 'noon' | 'sunset' | 'night';
interface Light { sand: string; lo: string; hi: string; sea: [string, string, string]; foam: string; line: string; tint: string | null; sx: number; sy: number; sa: number; night: boolean }
export const LIGHT: Record<Beach, Light> = {
  noon: { sand: '#f2cf8c', lo: '#dfb46c', hi: '#fbe2ae', sea: ['#0d7f9e', '#17a5b9', '#4cc9c6'], foam: '#f6fff8', line: '#1b4fa8', tint: null, sx: 0.28, sy: 0.3, sa: 0.3, night: false },
  sunset: { sand: '#f3bd85', lo: '#d58f62', hi: '#ffdba6', sea: ['#6b3a86', '#b34a80', '#f0806a'], foam: '#ffe3b8', line: '#3b2470', tint: '#ffd9bd', sx: 1.35, sy: 0.42, sa: 0.36, night: false },
  night: { sand: '#3c467a', lo: 'rgba(24,18,58,.45)', hi: 'rgba(255,232,196,.3)', sea: ['#0d1536', '#16224f', '#24386e'], foam: '#9fc0e6', line: '#1b4fa8', tint: null, sx: -0.45, sy: 0.3, sa: 0.45, night: true },
};

/** A pixel-stepped ellipse. */
export function oval(ctx: Ctx, cx: number, cy: number, rx: number, ry: number, c: string): void {
  ctx.fillStyle = c;
  for (let y = -Math.floor(ry); y <= ry; y++) { const w = Math.floor(rx * Math.sqrt(1 - (y * y) / (ry * ry || 1))); ctx.fillRect(Math.round(cx - w), Math.round(cy + y), w * 2 + 1, 1); }
}
function umbrella(ctx: Ctx, x: number, y: number, r: number, a: string, b: string): void {
  x *= HD; y *= HD; r *= HD;
  oval(ctx, x + r * 0.5, y + r * 0.95, r, r * 0.45, 'rgba(42,21,48,.28)');
  ctx.fillStyle = INK; ctx.fillRect(x - 1, y, 3, r);
  for (let j = -Math.floor(r * 0.72); j <= r * 0.3; j++) for (let i = -r; i <= r; i++) {
    const ry = j <= 0 ? r * 0.72 : r * 0.3, d = (i * i) / (r * r) + (j * j) / (ry * ry);
    if (d > 1) continue;
    const seg = Math.floor((Math.atan2(j + r * 0.72, i) / Math.PI) * 6);
    ctx.fillStyle = d > 0.88 ? INK : shade(seg % 2 ? a : b, i > r * 0.45 ? -0.2 : 0);
    ctx.fillRect(Math.round(x + i), Math.round(y + j), 1, 1);
  }
}
function palm(ctx: Ctx, x: number, y: number, s: number, flip: number): void {
  x *= HD; y *= HD;
  for (let i = 0; i < 40 * s; i++) { ctx.fillStyle = i % 6 < 2 ? '#5d3a22' : '#8a5a33'; ctx.fillRect(Math.round(x + flip * Math.sin(i / 22) * 9), Math.round(y - i * 1.6), 8, 2); }
  const tx = x + flip * Math.sin((40 * s) / 22) * 9 + 4, ty = y - 64 * s;
  for (let a = 0; a < 9; a++) {
    const an = -Math.PI + (a / 8) * Math.PI + (a % 2 ? 0.1 : -0.1), len = (34 + (a % 3) * 6) * s;
    for (let i = 0; i < len; i++) {
      const f = i / len, w = Math.round(9 * Math.sin(Math.PI * Math.min(1, f + 0.12)) * s) + 1;
      ctx.fillStyle = i % 4 === 0 ? '#0c5a45' : a % 2 ? '#17936a' : '#0f7a5a';
      ctx.fillRect(Math.round(tx + Math.cos(an) * i), Math.round(ty + Math.sin(an) * i * 0.7 + f * f * 26 * s - w / 2), 2, w);
    }
  }
  ctx.fillStyle = '#5d3a22'; ctx.fillRect(tx - 5, ty, 5, 5); ctx.fillRect(tx + 1, ty + 1, 5, 5);
}
function towel(ctx: Ctx, x: number, y: number, w: number, h: number, a: string, b: string): void {
  x *= HD; y *= HD; w *= HD; h *= HD;
  ctx.fillStyle = 'rgba(42,21,48,.25)'; ctx.fillRect(x + 3, y + 3, w, h);
  for (let j = 0; j < h; j++) { ctx.fillStyle = ((j / 5) | 0) % 2 ? a : b; ctx.fillRect(x, y + j, w, 1); }
}

interface Fan { x: number; y: number; top: string; skin: string; hair: string; ph: number }
const FANS: Fan[] = (() => {
  const r = rng(77), out: Fan[] = [], tops = [C.red, C.yellow, C.blue, '#17936a', C.orange, C.white, '#8a4fd0'], skins = ['#f1c7a1', '#d9a06f', '#a86d45', '#7a4b2e'], hairs = ['#1d1a24', '#4a2c1d', '#c9762b', '#e8c35a'];
  for (const x0 of [5, 16, 158, 169]) for (let y = 92; y < 290; y += 11) {
    if (r() < 0.72) out.push({ x: x0 + r() * 4, y: y + r() * 5, top: tops[(r() * 7) | 0], skin: skins[(r() * 4) | 0], hair: hairs[(r() * 4) | 0], ph: r() * 6 });
  }
  // leave room for the umpire's chair and the umbrellas
  return out.filter((f) => !(f.x > 150 && Math.abs(f.y - NET) < 16) && !(f.x < 30 && f.y > 128 && f.y < 158) && !(f.x > 150 && f.y > 232 && f.y < 262));
})();
/** The crowd on both sides; hype 0..1 gets them up. */
export function drawFans(ctx: Ctx, beach: Beach, clock: number, hype: number): void {
  const d = LIGHT[beach].night ? -0.35 : 0;
  for (const f of FANS) {
    const x = Math.round(f.x * HD), y = Math.round((f.y - Math.abs(Math.sin(clock * 8 + f.ph)) * 2.4 * hype) * HD);
    const px = (a: number, b: number, w: number, h: number, c: string) => { ctx.fillStyle = c; ctx.fillRect(x + a, y + b, w, h); };
    ctx.fillStyle = 'rgba(42,21,48,.25)'; ctx.fillRect(x - 2, Math.round(f.y * HD) + 16, 20, 4);
    px(-1, 6, 16, 12, INK); px(0, 7, 14, 10, shade(f.top, d)); px(2, -3, 10, 11, INK); px(3, -2, 8, 9, shade(f.skin, d)); px(3, -2, 8, 4, shade(f.hair, d));
    if (hype > 0.3) { px(-3, -2, 3, 9, shade(f.skin, d)); px(14, -2, 3, 9, shade(f.skin, d)); }
  }
}

const beaches: Partial<Record<Beach, HTMLCanvasElement>> = {};
/** Everything that stands still: sea, sand, court tape, umbrellas, palms. Drawn once per beach. */
export function backdrop(beach: Beach): HTMLCanvasElement {
  const done = beaches[beach];
  if (done) return done;
  const [c, x] = canvas(W * HD, H * HD), T = LIGHT[beach], r = rng(4242);
  x.fillStyle = T.sand; x.fillRect(0, 0, c.width, c.height);
  ([[0, 20], [20, 34], [34, 46]] as const).forEach(([a, b], i) => { x.fillStyle = T.sea[i]; x.fillRect(0, a * HD, c.width, (b - a) * HD); });
  x.globalAlpha = 0.55;
  for (let i = 0; i < 120; i++) { const y = r() * 44 * HD; x.fillStyle = y < 60 ? T.sea[1] : y < 102 ? T.sea[2] : T.foam; x.fillRect((r() * c.width) | 0, y | 0, 6 + ((r() * 16) | 0), 2); }
  x.globalAlpha = 1;
  x.fillStyle = T.lo; for (let i = 0; i < c.width; i++) x.fillRect(i, 46 * HD, 1, 20 + Math.round(Math.sin(i / 34) * 5 + Math.sin(i / 13) * 2)); // wet sand
  if (T.night) for (const [rx, ry, col] of [[300, 408, '#5a5f8d'], [262, 388, '#857b93'], [222, 366, '#b8a08f'], [172, 300, '#d8ba90']] as const) oval(x, 270, 560, rx, ry, col); // floodlit court
  // grain, ripples and footprints
  for (let i = 0; i < 5200; i++) { x.fillStyle = r() < 0.5 ? T.lo : T.hi; x.globalAlpha = 0.55; x.fillRect((r() * c.width) | 0, (170 + r() * 790) | 0, r() < 0.3 ? 2 : 1, 1); }
  x.globalAlpha = 0.4;
  for (let i = 0; i < 260; i++) {
    const px = r() * c.width, py = 176 + r() * 780, w = 8 + r() * 22;
    for (const [o, col] of [[0, T.lo], [2, T.hi]] as const) { x.fillStyle = col; for (let k = 0; k < w; k++) x.fillRect((px + k) | 0, Math.round(py + Math.sin(k / 5) * 1.5) + o, 1, 1); }
  }
  x.globalAlpha = 0.6;
  for (let i = 0; i < 34; i++) {
    let px = 120 + r() * 300, py = 250 + r() * 620;
    const a = r() * 6.28;
    for (let k = 0; k < 6; k++) {
      const s = k % 2 ? 4 : -4, fx = (px + Math.sin(a) * s) | 0, fy = (py - Math.cos(a) * s) | 0;
      x.fillStyle = T.lo; x.fillRect(fx, fy, 4, 5); x.fillStyle = T.hi; x.fillRect(fx, fy + 5, 4, 1);
      px += Math.cos(a) * 13; py += Math.sin(a) * 13;
    }
  }
  x.globalAlpha = 1;
  // court tape
  const l = COURT.l * HD, rr = COURT.r * HD, t = COURT.t * HD, b = COURT.b * HD;
  for (const [o, col] of [[2, 'rgba(42,21,48,.25)'], [0, T.line]] as const) { x.fillStyle = col; x.fillRect(l + o, t + o, rr - l, 3); x.fillRect(l + o, b + o, rr - l + 3, 3); x.fillRect(l + o, t + o, 3, b - t); x.fillRect(rr + o, t + o, 3, b - t); }
  // beach life, on its own layer so the night can dim it
  const [pc, q] = canvas(c.width, c.height);
  towel(q, 6, 70, 12, 7, C.yellow, C.red); towel(q, 160, 74, 13, 7, C.white, C.blue);
  umbrella(q, 31, 62, 11, C.red, C.white); umbrella(q, 122, 60, 10, C.yellow, '#1b9ad6'); umbrella(q, 92, 58, 8, '#17936a', C.white);
  umbrella(q, 15, 142, 13, '#1b9ad6', C.white); umbrella(q, 166, 246, 13, C.orange, C.yellow);
  palm(q, 164, 74, 1, -1); palm(q, 2, 60, 0.8, 1);
  const ux = 158 * HD, uy = NET * HD; // the umpire, up on the chair
  q.fillStyle = 'rgba(42,21,48,.28)'; q.fillRect(ux + 4, uy + 2, 34, 6);
  q.fillStyle = C.white; for (const d of [0, 22]) q.fillRect(ux + d, uy - 46, 4, 50); for (let i = 0; i < 4; i++) q.fillRect(ux, uy - 36 + i * 11, 26, 3);
  for (const [a, bb, w, h, col] of [[-3, -50, 32, 6, C.red], [3, -84, 20, 17, INK], [4, -83, 18, 15, C.yellow], [6, -98, 14, 15, INK], [7, -97, 12, 13, '#d9a06f'], [7, -97, 12, 5, C.white], [6, -67, 6, 16, '#d9a06f'], [15, -67, 6, 16, '#d9a06f']] as const) { q.fillStyle = col; q.fillRect(ux + a, uy + bb, w, h); }
  if (T.night) { q.globalCompositeOperation = 'source-atop'; q.fillStyle = 'rgba(16,18,66,.42)'; q.fillRect(0, 0, c.width, c.height); }
  x.drawImage(pc, 0, 0);
  if (T.tint) { x.globalCompositeOperation = 'multiply'; x.fillStyle = T.tint; x.fillRect(0, 150, c.width, c.height); x.globalCompositeOperation = 'source-over'; }
  if (T.night) for (let i = 0; i <= 26; i++) { // string lights
    const px = i * 21, py = 156 + Math.sin((i / 26) * Math.PI * 3) ** 2 * 16;
    x.fillStyle = [C.yellow, '#ff77a8', '#7be0ff'][i % 3]; x.globalAlpha = 0.25; x.fillRect(px - 4, py - 4, 12, 12); x.globalAlpha = 1; x.fillRect(px, py, 4, 4);
  }
  return (beaches[beach] = c);
}

export function drawSurf(ctx: Ctx, beach: Beach, clock: number): void {
  ctx.fillStyle = LIGHT[beach].foam;
  for (const [o, a] of [[0, 1], [5, 0.5]]) {
    ctx.globalAlpha = a;
    for (let i = 0; i < W * HD; i += 3) ctx.fillRect(i, Math.round(46 * HD - o * 2 + Math.sin(i / 34 + clock * 0.5) * 5 + Math.sin(i / 13) * 2 + Math.sin(clock * 1.3) * 5), 3, o ? 2 : 4);
  }
  ctx.globalAlpha = 1;
}

export function drawNet(ctx: Ctx, beach: Beach, shiver: number): void {
  const wob = Math.round(shiver), ny = NET * HD, top = Math.round(ny - NET_TOP * ZM * HD) + wob, bot = Math.round(ny - NET_BOTTOM * ZM * HD) + wob, l = (COURT.l - 5) * HD, r = (COURT.r + 5) * HD;
  ctx.globalAlpha = 0.22; ctx.fillStyle = INK; ctx.fillRect(l, ny - 2, r - l, 4); ctx.globalAlpha = 1;
  ctx.fillStyle = INK; for (const x of [l - 6, r]) ctx.fillRect(x, top - 4 - wob, 8, ny - top + 8);
  ctx.fillStyle = '#ffb02e'; for (const x of [l - 4, r + 2]) ctx.fillRect(x, top - 2 - wob, 4, ny - top + 4);
  ctx.globalAlpha = 0.6; ctx.fillStyle = LIGHT[beach].night ? '#dfe8ff' : '#5b3c4c';
  for (let x = l + 2; x < r; x += 6) ctx.fillRect(x, top, 1, bot - top);
  for (let y = top + 6; y < bot; y += 6) ctx.fillRect(l, y, r - l, 1);
  ctx.globalAlpha = 1;
  for (const [y, h] of [[top, 5], [bot - 2, 3]]) { ctx.fillStyle = INK; ctx.fillRect(l, y - 1, r - l, h + 2); ctx.fillStyle = C.white; ctx.fillRect(l, y, r - l, h); }
  for (const x of [COURT.l, COURT.r]) for (let i = 0; i < 11; i++) { ctx.fillStyle = i % 2 ? C.white : C.red; ctx.fillRect(x * HD, bot - i * 4, 3, 4); }
}

/** A dent the ball leaves in the sand (world position). */
export function drawDent(ctx: Ctx, x: number, y: number, k: number): void {
  oval(ctx, x * HD, y * HD, 13 * k, 7 * k, 'rgba(110,60,50,.3)');
  oval(ctx, x * HD, y * HD + 2, 9 * k, 4 * k, 'rgba(80,36,50,.35)');
}
