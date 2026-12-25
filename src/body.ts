// The players. Each one is a skeleton that eases from pose to pose, drawn fresh every frame
// as shaded pixel art, so a swing really swings.
import { Px, type Tone, shade, tone } from './px.ts';
import type { Player, Pose } from './sim.ts';
import { clamp, lerp } from './util.ts';

interface Look { skin: string; hair: string; style: 'pony' | 'short' | 'curly' | 'bun'; top: string; trunks: string; trim: string; band?: string; glasses?: boolean }
const LOOKS: Record<string, Look> = {
  a1: { skin: '#e0a070', hair: '#f3cf6b', style: 'pony', top: '#ffd23f', trunks: '#1d4fb8', trim: '#ffffff', band: '#1d4fb8' },
  a2: { skin: '#8a5636', hair: '#2b1a26', style: 'short', top: '#ffd23f', trunks: '#1d4fb8', trim: '#ffffff', glasses: true },
  b1: { skin: '#f0bd94', hair: '#a8452e', style: 'bun', top: '#e8365e', trunks: '#34204f', trim: '#ffb3c4', glasses: true },
  b2: { skin: '#a86b45', hair: '#1c1420', style: 'curly', top: '#e8365e', trunks: '#34204f', trim: '#ffb3c4', band: '#ffb3c4' },
};

// A pose, in pixels: hip height, lean (radians, forward), the far hand and the near hand (from
// the shoulder: forward, up), far and near foot (from under the hip: forward, up), head tilt,
// and which way the elbows bend: down (0), forward (1) or up (2)
type Bones = [hip: number, lean: number, lx: number, ly: number, rx: number, ry: number, flx: number, fly: number, frx: number, fry: number, head: number, el: number, er: number];
const POSES: Record<Pose | 'follow' | 'charge', Bones> = {
  ready: [31, 0.42, 14, -13, 16, -11, -8, 0, 11, 0, -0.2, 0, 0],
  platform: [26, 0.62, 24, -13, 24, -12, -11, 0, 13, 0, -0.45, 0, 0],
  charge: [22, 0.72, 22, -18, 22, -17, -13, 0, 14, 0, -0.55, 0, 0],
  bump: [34, 0.32, 27, -1, 27, 0, -8, 0, 11, 0, -0.3, 0, 0],
  hands: [31, 0.05, 6, 17, 11, 18, -7, 0, 9, 0, -0.35, 1, 1],
  set: [37, 0.02, 7, 27, 11, 28, -5, 3, 6, 1, -0.35, 1, 1],
  load: [27, 0.5, -17, -16, -14, -19, -12, 0, 14, 0, -0.35, 2, 2],
  rise: [36, 0.05, 12, 22, 6, 20, -8, 6, 4, 0, -0.3, 1, 1],
  cock: [36, -0.28, 17, 21, -15, 13, -16, 13, -9, 5, -0.1, 1, 2],
  swing: [36, 0.28, 6, -10, 10, 27, -6, 7, 6, 3, 0, 0, 1],
  follow: [36, 0.5, -8, -14, 17, -12, -11, 9, 8, 6, 0.1, 0, 0],
  block: [37, 0.06, 11, 27, 14, 27, -3, 2, 3, 0, 0, 1, 1],
  dive: [9, 1.42, 27, 5, 27, 8, -34, 3, -31, 7, -0.9, 0, 0],
  land: [25, 0.5, 13, -10, 16, -8, -9, 0, 12, 0, -0.1, 0, 0],
  cheer: [36, -0.1, -11, 25, 13, 26, -7, 0, 7, 0, -0.25, 1, 1],
  sad: [32, 0.5, 6, -25, 9, -24, -6, 0, 7, 0, 0.6, 0, 0],
  serve: [34, 0.1, 17, -4, -9, 10, -7, 0, 9, 0, -0.1, 0, 2],
  toss: [35, -0.1, 14, 24, -13, 9, -8, 0, 9, 0, -0.4, 1, 2],
};
const THIGH = 18, SHIN = 19, ARM = 14, FORE = 15, TORSO = 21;
const SIZE = 164, OX = 82, OY = 132; // where the feet are in the picture

interface Body { bones: Bones; hair: number; pics: [Px, Px]; turn: number }
const bodies = new Map<string, Body>();

/** Moves a player's skeleton toward what they're doing. */
export function ease(p: Player, now: number, dt: number, charging: boolean): void {
  let b = bodies.get(p.id);
  if (!b) bodies.set(p.id, (b = { bones: [...POSES.ready], hair: 0, pics: [new Px(SIZE, SIZE, true), new Px(SIZE, SIZE, true)], turn: 0 }));
  const age = now - p.poseAt, speed = Math.hypot(p.vx, p.vy), run = !p.air && speed > 1 && (p.pose === 'ready' || p.pose === 'load' || p.pose === 'platform' || p.pose === 'hands');
  const name = p.pose === 'swing' && age > 0.09 ? 'follow' : p.pose === 'platform' && charging ? 'charge' : p.pose === 'cock' && age < 0.1 ? 'rise' : p.pose;
  const goal: Bones = [...POSES[name]];
  if (run) {
    const a = p.run * 3.6, k = clamp(speed / 3, 0.5, 1) * (p.vx * p.face < -0.5 ? -1 : 1), s = Math.sin(a), c = Math.cos(a);
    goal[0] = 32 + Math.abs(c) * 3; goal[1] = 0.3 * k + (p.pose === 'platform' ? 0.25 : 0);
    goal[6] = s * 17 * k; goal[7] = Math.max(0, c) * 13; goal[8] = -s * 17 * k; goal[9] = Math.max(0, -c) * 13;
    if (p.pose !== 'hands' && p.pose !== 'platform') { goal[2] = -s * 13; goal[3] = -13 + Math.max(0, -s) * 9; goal[4] = s * 13; goal[5] = -13 + Math.max(0, s) * 9; goal[11] = goal[12] = 0; }
  } else if (p.pose === 'ready') { const s = Math.sin(now * 5 + p.home.x * 3); goal[0] += s * 1.2; goal[3] += s; goal[5] += s; }
  const rate = p.pose === 'swing' ? (age < 0.09 ? 60 : 22) : p.pose === 'dive' ? 26 : run ? 26 : 17, f = 1 - Math.exp(-rate * dt);
  for (let i = 0; i < 11; i++) b.bones[i] = lerp(b.bones[i], goal[i], f);
  b.bones[11] = goal[11]; b.bones[12] = goal[12];
  b.hair = lerp(b.hair, clamp(p.vx * p.face * 1.6 + p.vz * 0.9, -9, 9), 1 - Math.exp(-9 * dt));
}

/** The hit itself: the arm is at full stretch the instant it meets the ball. */
export function snap(p: Player): void { const b = bodies.get(p.id); if (b) b.bones = [...POSES.swing]; }

/** Two bones from a to b: where the joint in the middle goes. */
function bend(ax: number, ay: number, bx: number, by: number, l0: number, l1: number, way: number): [number, number, number, number] {
  const dx = bx - ax, dy = by - ay, d = Math.hypot(dx, dy) || 1, r = Math.min(d, l0 + l1 - 0.5), ex = ax + (dx / d) * r, ey = ay + (dy / d) * r;
  const m = (l0 * l0 - l1 * l1 + r * r) / (2 * r), h = Math.sqrt(Math.max(0, l0 * l0 - m * m)), mx = ax + (dx / d) * m, my = ay + (dy / d) * m;
  const p1: [number, number] = [mx - (dy / d) * h, my + (dx / d) * h], p2: [number, number] = [mx + (dy / d) * h, my - (dx / d) * h];
  const [jx, jy] = way === 0 ? (p1[1] > p2[1] ? p1 : p2) : way === 1 ? (p1[0] > p2[0] ? p1 : p2) : p1[1] < p2[1] ? p1 : p2;
  return [jx, jy, ex, ey];
}

/** Draws one player, k times life size, with their feet at (x, y) on the canvas. `glow` is the outline colour. */
export function drawBody(ctx: CanvasRenderingContext2D, p: Player, x: number, y: number, k: number, glow: string, flash: number): void {
  const b = bodies.get(p.id);
  if (!b) return;
  b.turn ^= 1; // two pictures each, in turn: redrawing one the screen may still be reading makes some phones flicker
  const L = LOOKS[p.id], g = b.pics[b.turn], B = b.bones, skin = tone(L.skin), dark = tone(shade(L.skin, -0.16)), top = tone(L.top), trunks = tone(L.trunks), hair = tone(L.hair);
  g.clear();
  Object.assign(g, { zoom: k, ox: OX, oy: OY });
  const hx = OX, hy = OY - B[0], sx = hx + Math.sin(B[1]) * TORSO, sy = hy - Math.cos(B[1]) * TORSO; // y goes down here
  const leg = (fx: number, fy: number, t: Tone, k: number) => {
    const [kx, ky, ex, ey] = bend(hx + k, hy, hx + fx, OY - 2 - fy, THIGH, SHIN, 1);
    g.limb(kx, ky, ex, ey, 4, 2.6, t); // shin
    g.limb(hx + k, hy, kx, ky, 5.6, 4.2, t);
    g.limb(hx + k, hy + 1, lerp(hx + k, kx, 0.66), lerp(hy, ky, 0.66), 6.4, 5.8, k < 0 ? tone(shade(L.trunks, -0.2)) : trunks); // shorts
    g.limb(ex, ey, ex + 5, ey + 1, 2.4, 1.8, t); // foot
  };
  const arm = (ax: number, ay: number, el: number, t: Tone, k: number) => {
    const [jx, jy, ex, ey] = bend(sx + k, sy + 2, sx + ax, sy + 2 - ay, ARM, FORE, el);
    g.limb(sx + k, sy + 2, jx, jy, 4, 3.1, t);
    g.limb(jx, jy, ex, ey, 3, 2.3, t);
    g.oval(ex + 0.5, ey, 3.3, 3.3, t);
  };
  arm(B[2], B[3], B[11], dark, 1);
  leg(B[6], B[7], dark, -1.5);
  const up = Math.PI / 2 - B[1] - B[10] * 0.6, nx = sx + Math.cos(up) * 13, ny = sy - Math.sin(up) * 13; // head
  if (L.style === 'pony') { g.limb(nx - 6, ny - 3, nx - 12 - b.hair * 0.6, ny + 4 + b.hair * 0.9, 3.4, 2, hair); g.limb(nx - 12 - b.hair * 0.6, ny + 4 + b.hair * 0.9, nx - 14 - b.hair, ny + 12 + b.hair * 0.8, 2.4, 1.2, hair); }
  leg(B[8], B[9], skin, 1.5);
  g.limb(hx, hy + 1, hx + (sx - hx) * 0.35, hy + (sy - hy) * 0.35, 7, 6.6, skin); // waist
  g.limb(hx + (sx - hx) * 0.45, hy + (sy - hy) * 0.45, sx, sy + 2, 6.9, 7.6, top);
  g.limb(hx - 1, hy + 1, hx + 1, hy + 1, 6.6, 6.6, trunks);
  g.limb(lerp(hx, sx, 0.16) - 5, lerp(hy, sy, 0.16), lerp(hx, sx, 0.16) + 5, lerp(hy, sy, 0.16), 0.8, 0.8, tone(L.trim, 0.3)); // waistband
  g.limb(sx, sy, lerp(sx, nx, 0.5), lerp(sy, ny, 0.5), 3, 3, dark); // neck
  g.oval(nx, ny, 7.4, 8.4, skin);
  g.oval(nx + 6, ny + 1.5, 2, 1.8, skin); // nose
  g.rect(nx + 1, ny + 5, 4, 1, shade(L.skin, -0.4)); // mouth
  if (L.style === 'curly') { for (const [ux, uy, r] of [[-5, -3, 4.4], [-3, -7, 4.6], [2, -8, 4.4], [6, -6, 3], [-7, 1, 3.2]]) g.oval(nx + ux, ny + uy, r, r, hair); }
  else { g.limb(nx - 5, ny - 3, nx + 4, ny - 6, 4.4, 3, hair); g.limb(nx - 6, ny - 3, nx - 5.5, ny + 2, 3, 2, hair); }
  if (L.style === 'bun') g.oval(nx - 8, ny - 7, 3.8, 3.8, hair);
  if (L.band) g.limb(nx - 6.5, ny - 2.5, nx + 6, ny - 3.5, 1.1, 1.1, tone(L.band, 0.4));
  if (L.glasses) { g.rect(nx + 1, ny - 2, 7, 3, '#241432'); g.rect(nx - 5, ny - 2, 6, 1, '#241432'); g.rect(nx + 2, ny - 2, 2, 1, '#8fd6fa'); }
  else { g.rect(nx + 3, ny - 1, 2, 3, '#241432'); }
  arm(B[4], B[5], B[12], skin, -1);
  if (flash > 0) for (let i = 0; i < g.d.length; i++) if (g.d[i]) g.d[i] = 0xffffffff;
  g.outline('#241432');
  if (glow) g.outline(glow);
  const c = g.bake();
  ctx.save();
  ctx.translate(Math.round(x), Math.round(y));
  if (p.face < 0) ctx.scale(-1, 1);
  ctx.drawImage(c, -OX, -OY);
  ctx.restore();
}
