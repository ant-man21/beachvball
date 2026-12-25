// A little pixel buffer to draw shapes into, one art pixel at a time.
import { clamp } from './util.ts';

const packed = new Map<string, number>();
/** '#rrggbb' as the number an image buffer wants. */
export function col(h: string): number {
  let v = packed.get(h);
  if (v === undefined) { const n = parseInt(h.slice(1), 16); packed.set(h, (v = (0xff000000 | ((n & 255) << 16) | (n & 0xff00) | (n >> 16)) >>> 0)); }
  return v;
}
const shades = new Map<string, string>();
/** Darker (f < 0) or lighter (f > 0) version of a colour. */
export function shade(c: string, f: number): string {
  const key = c + f;
  let v = shades.get(key);
  if (!v) {
    const n = parseInt(c.slice(1), 16);
    shades.set(key, (v = '#' + [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((k) => clamp(Math.round(f < 0 ? k * (1 + f) : k + (255 - k) * f), 0, 255).toString(16).padStart(2, '0')).join('')));
  }
  return v;
}
export const rng = (seed: number) => () => ((seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff) / 0x7fffffff);
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((n) => (n + 0.5) / 16);
/** Three tones of one colour: lit, plain, in shade. */
export type Tone = [string, string, string];
export const tone = (c: string, k = 1): Tone => [shade(c, 0.22 * k), c, shade(c, -0.24 * k)];

export class Px {
  w: number; h: number; d: Uint32Array;
  /** Everything drawn is scaled by this about (ox, oy). */
  zoom = 1; ox = 0; oy = 0;
  private img: ImageData; private cv: HTMLCanvasElement; private cx: CanvasRenderingContext2D;
  /** `live`: redrawn all the time, so keep it in ordinary memory. */
  constructor(w: number, h: number, live = false) {
    this.w = w; this.h = h;
    this.cv = document.createElement('canvas');
    this.cv.width = w; this.cv.height = h;
    this.cx = this.cv.getContext('2d', { willReadFrequently: live })!;
    this.img = this.cx.createImageData(w, h);
    this.d = new Uint32Array(this.img.data.buffer);
  }
  clear(): void { this.d.fill(0); }
  bake(): HTMLCanvasElement { this.cx.putImageData(this.img, 0, 0); return this.cv; }
  set(x: number, y: number, c: number): void { x = Math.round(x); y = Math.round(y); if (x >= 0 && y >= 0 && x < this.w && y < this.h) this.d[y * this.w + x] = c; }
  rect(x: number, y: number, w: number, h: number, c: string): void {
    if (this.zoom !== 1) { const k = this.zoom; x = this.ox + (x - this.ox) * k; y = this.oy + (y - this.oy) * k; w = Math.max(1, w * k); h = Math.max(1, h * k); }
    const n = col(c), x0 = Math.max(0, Math.round(x)), y0 = Math.max(0, Math.round(y)), x1 = Math.min(this.w, Math.round(x + w)), y1 = Math.min(this.h, Math.round(y + h));
    for (let j = y0; j < y1; j++) this.d.fill(n, j * this.w + x0, Math.max(j * this.w + x0, j * this.w + x1));
  }
  /** Bands of colour melting into each other with a dither, top to bottom. */
  fade(x: number, y: number, w: number, h: number, stops: string[]): void {
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      const f = (j / h) * (stops.length - 1), k = Math.floor(f), t = clamp((f - k) * 1.6 - 0.3, 0, 1);
      this.set(x + i, y + j, col(stops[Math.min(stops.length - 1, k + (t > BAYER[(j & 3) * 4 + (i & 3)] ? 1 : 0))]));
    }
  }
  oval(cx: number, cy: number, rx: number, ry: number, t: Tone | string): void {
    if (this.zoom !== 1) { const k = this.zoom; cx = this.ox + (cx - this.ox) * k; cy = this.oy + (cy - this.oy) * k; rx *= k; ry *= k; }
    const [a, b, c] = typeof t === 'string' ? [t, t, t] : t, A = col(a), B = col(b), D = col(c);
    for (let y = Math.floor(cy - ry); y <= cy + ry; y++) for (let x = Math.floor(cx - rx); x <= cx + rx; x++) {
      const u = (x + 0.5 - cx) / rx, v = (y + 0.5 - cy) / ry;
      if (u * u + v * v > 1) continue;
      const l = -u * 0.45 - v * 0.8; // light from the upper left
      this.set(x, y, l > 0.45 ? A : l < -0.35 ? D : B);
    }
  }
  /** A tapered limb from one round end to the other, lit from the upper left. */
  limb(x0: number, y0: number, x1: number, y1: number, r0: number, r1: number, t: Tone): void {
    if (this.zoom !== 1) { const k = this.zoom; x0 = this.ox + (x0 - this.ox) * k; y0 = this.oy + (y0 - this.oy) * k; x1 = this.ox + (x1 - this.ox) * k; y1 = this.oy + (y1 - this.oy) * k; r0 = Math.max(0.7, r0 * k); r1 = Math.max(0.7, r1 * k); }
    const A = col(t[0]), B = col(t[1]), D = col(t[2]), dx = x1 - x0, dy = y1 - y0, L = dx * dx + dy * dy || 1, R = Math.max(r0, r1);
    for (let y = Math.floor(Math.min(y0, y1) - R); y <= Math.max(y0, y1) + R; y++) for (let x = Math.floor(Math.min(x0, x1) - R); x <= Math.max(x0, x1) + R; x++) {
      const k = clamp(((x - x0) * dx + (y - y0) * dy) / L, 0, 1), u = x - (x0 + dx * k), v = y - (y0 + dy * k), r = r0 + (r1 - r0) * k, d2 = u * u + v * v;
      if (d2 > r * r) continue;
      const l = (-u * 0.55 - v * 0.75) / r;
      this.set(x, y, l > 0.42 ? A : l < -0.3 ? D : B);
    }
  }
  poly(p: [number, number][], c: string): void {
    const n = col(c), ys = p.map((q) => q[1]);
    for (let y = Math.floor(Math.min(...ys)); y <= Math.max(...ys); y++) {
      const xs: number[] = [];
      p.forEach(([ax, ay], i) => { const [bx, by] = p[(i + 1) % p.length]; if ((ay <= y) !== (by <= y)) xs.push(ax + ((y - ay) / (by - ay)) * (bx - ax)); });
      xs.sort((a, b) => a - b);
      for (let i = 0; i + 1 < xs.length; i += 2) for (let x = Math.round(xs[i]); x < Math.round(xs[i + 1]); x++) this.set(x, y, n);
    }
  }
  /** Draws a line round everything that's there, n pixels thick. */
  outline(c: string, x0 = 0, y0 = 0, x1 = this.w, y1 = this.h): void {
    const n = col(c), { d, w } = this, add: number[] = [];
    for (let y = Math.max(1, y0); y < Math.min(this.h - 1, y1); y++) for (let x = Math.max(1, x0); x < Math.min(w - 1, x1); x++) {
      const i = y * w + x;
      if (!d[i] && (d[i - 1] || d[i + 1] || d[i - w] || d[i + w])) add.push(i);
    }
    for (const i of add) d[i] = n;
  }
}
