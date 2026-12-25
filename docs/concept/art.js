// Concept art for the beach volleyball game. Same recipe as the football game's
// hd.ts: a 180x320 world drawn at 3 canvas pixels per world pixel, with players
// built in code on a small pixel grid. No image files.
const HD = 3, W = 180, H = 320;
const M = 13.5; // world px per metre on the sand (court 8 x 16 m = 108 x 216 px)
const ZM = 7.6; // world px per metre of height (height is drawn as "up the screen")
const COURT = { l: 36, r: 144, t: 78, b: 294, net: 186 };
const NET_TOP = 2.43, NET_BOTTOM = 1.4;
const INK = '#2a1530';

const rgb = (h) => { const n = parseInt(h.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
const shade = (c, f) => '#' + rgb(c).map((v) => Math.max(0, Math.min(255, Math.round(f < 0 ? v * (1 + f) : v + (255 - v) * f))).toString(16).padStart(2, '0')).join('');
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const ease = (t) => t * t * (3 - 2 * t);
const rng = (seed) => () => ((seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff) / 0x7fffffff);

// ---------- 5x7 pixel font (the football game's) ----------
const FONT = {
  A: '01110100011000111111100011000110001', B: '11110100011000111110100011000111110', C: '01110100011000010000100001000101110', D: '11110100011000110001100011000111110',
  E: '11111100001000011110100001000011111', F: '11111100001000011110100001000010000', G: '01110100011000010111100011000101111', H: '10001100011000111111100011000110001',
  I: '01110001000010000100001000010001110', J: '00111000100001000010000101001001100', K: '10001100101010011000101001001010001', L: '10000100001000010000100001000011111',
  M: '10001110111010110101100011000110001', N: '10001100011100110101100111000110001', O: '01110100011000110001100011000101110', P: '11110100011000111110100001000010000',
  Q: '01110100011000110001101011001001101', R: '11110100011000111110101001001010001', S: '01111100001000001110000010000111110', T: '11111001000010000100001000010000100',
  U: '10001100011000110001100011000101110', V: '10001100011000110001100010101000100', W: '10001100011000110101101011010101010', X: '10001100010101000100010101000110001',
  Y: '10001100010101000100001000010000100', Z: '11111000010001000100010001000011111', 0: '01110100011001110101110011000101110', 1: '00100011000010000100001000010001110',
  2: '01110100010000100010001000100011111', 3: '11111000100010000010000011000101110', 4: '00010001100101010010111110001000010', 5: '11111100001111000001000011000101110',
  6: '00110010001000011110100011000101110', 7: '11111000010001000100010000100001000', 8: '01110100011000101110100011000101110', 9: '01110100011000101111000010001001100',
  '!': '00100001000010000100001000000000100', '/': '00001000010001000100010001000010000', '-': '00000000000000011111000000000000000', ' ': '0'.repeat(35),
};
/** Text in world px; each font pixel is 2 canvas px (times scale), a letter every 4 world px. */
function text(ctx, s, x, y, { color = '#fff1e8', shadow = null, align = 'left', scale = 1 } = {}) {
  const u = 2 * scale, w = (s.length * 4 - 1) * scale;
  const x0 = Math.round((align === 'center' ? x - w / 2 : align === 'right' ? x - w : x) * HD), y0 = Math.round(y * HD);
  const pass = (o, c) => {
    ctx.fillStyle = c;
    [...s].forEach((ch, i) => { const g = FONT[ch] || FONT[' ']; for (let k = 0; k < 35; k++) if (g[k] === '1') ctx.fillRect(x0 + i * 12 * scale + (k % 5) * u + o, y0 + ((k / 5) | 0) * u + o, u, u); });
  };
  if (shadow) pass(u, shadow);
  pass(0, color);
}

// ---------- players ----------
class Grid {
  constructor(w, h) { this.w = w; this.h = h; this.px = new Array(w * h).fill(null); }
  get(x, y) { return x >= 0 && y >= 0 && x < this.w && y < this.h ? this.px[y * this.w + x] : null; }
  set(x, y, c) { x = Math.round(x); y = Math.round(y); if (x >= 0 && y >= 0 && x < this.w && y < this.h) this.px[y * this.w + x] = c; }
  rect(x, y, w, h, c) { for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) this.set(x + i, y + j, c); }
  limb(x0, y0, x1, y1, w, c) { // a thick line, lit on its left edge
    const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), 1), o = (w - 1) / 2;
    for (const [k, col] of [[0, shade(c, -0.2)], [1, c]]) for (let i = 0; i <= n; i++) {
      const x = Math.round(lerp(x0, x1, i / n) - o), y = Math.round(lerp(y0, y1, i / n) - o);
      this.rect(x, y, w - k, w - k, col);
    }
  }
  outline(c) {
    const add = [];
    for (let y = 0; y < this.h; y++) for (let x = 0; x < this.w; x++)
      if (!this.get(x, y) && (this.get(x - 1, y) || this.get(x + 1, y) || this.get(x, y - 1) || this.get(x, y + 1))) add.push(y * this.w + x);
    for (const i of add) this.px[i] = c;
  }
  turned() { const g = new Grid(this.h, this.w); for (let y = 0; y < this.h; y++) for (let x = 0; x < this.w; x++) g.px[x * g.w + (this.h - 1 - y)] = this.get(x, y); return g; }
  bake(solid) {
    const c = document.createElement('canvas'); c.width = this.w; c.height = this.h;
    const x = c.getContext('2d');
    this.px.forEach((p, i) => { if (p) { x.fillStyle = solid || p; x.fillRect(i % this.w, (i / this.w) | 0, 1, 1); } });
    return c;
  }
}

// Poses as a little skeleton: [x from centre, height off the sand] in sprite pixels.
// drop = how far the hips sink. Arms are [elbow, hand] for left then right.
const POSES = {
  ready: { drop: 3, feet: [[-8, 0], [8, 0]], knees: [[-8, 6], [8, 6]], arms: [[[-12, 19], [-8, 13]], [[12, 19], [8, 13]]] },
  run0: { drop: 1, feet: [[-4, 4], [5, 0]], knees: [[-5, 9], [5, 6]], arms: [[[-11, 21], [-8, 26]], [[11, 20], [12, 14]]] },
  run1: { drop: 0, feet: [[-3, 0], [3, 1]], knees: [[-3, 6], [4, 7]], arms: [[[-10, 20], [-11, 15]], [[10, 20], [11, 15]]] },
  run2: { drop: 1, feet: [[-5, 0], [4, 4]], knees: [[-5, 6], [5, 9]], arms: [[[-11, 20], [-12, 14]], [[11, 21], [8, 26]]] },
  bump: { drop: 4, feet: [[-8, 0], [7, 0]], knees: [[-9, 5], [8, 5]], arms: [[[3, 17], [14, 15]], [[11, 20], [15, 17]]], platform: true },
  set: { drop: 1, feet: [[-5, 0], [5, 0]], knees: [[-5, 6], [5, 6]], arms: [[[-12, 32], [-5, 43]], [[12, 32], [5, 43]]] },
  cock: { drop: 0, feet: [[-6, 6], [2, 5]], knees: [[-4, 8], [5, 8]], arms: [[[-9, 36], [-8, 48]], [[16, 32], [10, 37]]] },
  hit: { drop: 0, feet: [[-4, 1], [5, 3]], knees: [[-4, 7], [5, 8]], arms: [[[-11, 21], [-6, 18]], [[10, 36], [7, 48]]] },
  block: { drop: 0, feet: [[-4, 1], [4, 1]], knees: [[-4, 7], [4, 7]], arms: [[[-9, 35], [-8, 47]], [[9, 35], [8, 47]]] },
  dive: { drop: 0, feet: [[-5, 0], [4, 1]], knees: [[-4, 6], [4, 6]], arms: [[[-7, 37], [-4, 48]], [[7, 37], [4, 48]]] },
  cheer: { drop: 0, feet: [[-6, 0], [6, 0]], knees: [[-5, 6], [5, 6]], arms: [[[-13, 32], [-13, 42]], [[13, 32], [13, 42]]] },
};
const KITS = {
  home: { top: '#e8265e', trim: '#ffec27', shorts: '#2a1a4a' },
  away: { top: '#1b62d6', trim: '#fff1e8', shorts: '#fff1e8' },
};
const cache = new Map();
/** One player: 1 sprite pixel = 1 canvas pixel. Returns the picture, its shadow shape and where the feet are. */
function sprite(o) {
  const key = JSON.stringify(o);
  if (cache.has(key)) return cache.get(key);
  const dive = o.pose === 'dive', p = POSES[o.pose], k = KITS[o.kit];
  const g = new Grid(46, 62), cx = 22, G = 56, y = (h) => G - h;
  const skin = o.skin, dark = shade(skin, -0.22), front = o.front;
  const hip = 12 - p.drop, sh = hip + 17, neck = sh + 1;
  // legs, bare feet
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
  const drawArm = (i) => {
    const s = i ? 1 : -1, [[ex, eh], [hx, hh]] = p.arms[i], c = i ? shade(skin, -0.08) : skin, up = dive || !['ready', 'run0', 'run1', 'run2', 'bump'].includes(o.pose);
    g.limb(cx + s * 7, y(sh - 2), cx + ex, y(eh - (up ? 0 : p.drop)), 4, c);
    g.limb(cx + ex, y(eh - (up ? 0 : p.drop)), cx + hx, y(hh - (up ? 0 : p.drop)), 3, c);
    g.rect(cx + hx - 1, y(hh - (up ? 0 : p.drop)) - 1, 3, 3, shade(c, 0.12));
  };
  const behind = !front && !p.platform;
  if (behind) { drawArm(0); drawArm(1); }
  // tank top with a number
  g.rect(cx - 6, y(sh - 1), 13, 12, k.top); g.rect(cx - 7, y(sh - 2), 15, 4, k.top);
  g.rect(cx + 5, y(sh - 1), 2, 12, shade(k.top, -0.28)); g.rect(cx - 6, y(sh - 1), 5, 1, shade(k.top, 0.35));
  g.rect(cx - 6, y(hip + 6), 13, 1, k.trim);
  g.rect(cx - 2, y(sh), 5, 2, skin); // neck
  const n = FONT[o.num];
  for (let i = 0; i < 35; i++) if (n[i] === '1') g.set(cx - 2 + (i % 5), y(sh - 4) + ((i / 5) | 0), k.trim);
  if (!behind) { drawArm(0); drawArm(1); }
  if (p.platform) g.rect(cx + 12, y(16 - p.drop) - 1, 5, 3, shade(skin, 0.15));
  // head
  const hy = y(neck + 11), hair = o.hair, hl = shade(hair, 0.3);
  g.rect(cx - 4, hy, 9, 11, skin); g.rect(cx - 5, hy + 2, 11, 7, skin); g.rect(cx + 4, hy + 2, 2, 7, dark);
  if (front) {
    g.rect(cx - 4, hy - 1, 9, 3, hair); g.rect(cx - 5, hy + 1, 11, 2, hair); g.rect(cx - 5, hy + 3, 1, 3, hair); g.rect(cx + 5, hy + 3, 1, 3, hair);
    g.rect(cx - 4, hy + 5, 4, 2, INK); g.rect(cx + 1, hy + 5, 4, 2, INK); g.rect(cx, hy + 5, 1, 1, INK); // shades
    g.set(cx - 3, hy + 5, '#29adff'); g.set(cx + 2, hy + 5, '#29adff');
    g.rect(cx - 1, hy + 9, 3, 1, o.pose === 'cheer' ? '#fff1e8' : dark);
  } else {
    g.rect(cx - 4, hy - 1, 9, 9, hair); g.rect(cx - 5, hy + 1, 11, 6, hair); g.rect(cx + 4, hy + 1, 2, 6, shade(hair, -0.25));
  }
  g.rect(cx - 3, hy, 3, 1, hl);
  if (o.style === 'visor') { g.rect(cx - 5, hy + 2, 11, 2, k.trim); if (front) g.rect(cx - 5, hy + 4, 11, 1, shade(k.trim, -0.3)); }
  if (o.style === 'cap') { g.rect(cx - 4, hy - 2, 9, 5, k.trim); g.rect(cx - 5, hy, 11, 3, k.trim); if (front) g.rect(cx - 6, hy + 3, 13, 1, shade(k.trim, -0.35)); }
  if (o.style === 'pony' && !front) { g.rect(cx - 1, hy + 4, 3, 10, hair); g.rect(cx - 1, hy + 4, 3, 1, k.trim); }
  if (o.style === 'pony' && front) g.rect(cx + 5, hy + 2, 2, 8, hair);
  if (o.style === 'afro') { g.rect(cx - 6, hy - 2, 13, front ? 4 : 10, hair); g.rect(cx - 4, hy - 4, 9, 2, hair); g.rect(cx - 7, hy, 2, 7, hair); g.rect(cx + 6, hy, 2, 7, hair); }
  g.outline(INK);
  const out = dive ? g.turned() : g;
  const r = { img: out.bake(), sil: out.bake(INK), ox: dive ? 34 : cx, oy: dive ? 34 : G + 1, dive };
  cache.set(key, r);
  return r;
}

const BALLS = [0, 1, 2, 3].map((f) => {
  const g = new Grid(13, 13);
  for (let y = 0; y < 13; y++) for (let x = 0; x < 13; x++) {
    const dx = x - 6, dy = y - 6;
    if (dx * dx + dy * dy > 27) continue;
    const a = Math.atan2(dy, dx) + (f * Math.PI) / 6 + Math.hypot(dx, dy) * 0.16;
    g.set(x, y, ['#ffec27', '#fff1e8', '#1b9ad6'][(((Math.floor((a / Math.PI) * 3) % 3) + 3) % 3)]);
  }
  g.px.forEach((c, i) => { if (c && (i % 13) + ((i / 13) | 0) > 15) g.px[i] = shade(c, -0.22); });
  g.outline(INK);
  return g;
});
let ballArt = null;
const ballImg = (f) => (ballArt ??= BALLS.map((g) => g.bake()))[((f % 4) + 4) % 4];

const CAST = {
  a1: { kit: 'home', skin: '#a86d45', hair: '#1d1a24', style: 'visor', num: 7, front: false },
  a2: { kit: 'home', skin: '#f1c7a1', hair: '#c9762b', style: 'pony', num: 2, front: false },
  b1: { kit: 'away', skin: '#d9a06f', hair: '#4a2c1d', style: 'cap', num: 9, front: true },
  b2: { kit: 'away', skin: '#7a4b2e', hair: '#1d1a24', style: 'afro', num: 4, front: true },
};

// ---------- three times of day ----------
const TIMES = {
  noon: { sand: '#f2cf8c', sandLo: '#dfb46c', sandHi: '#fbe2ae', sea: ['#0d7f9e', '#17a5b9', '#4cc9c6'], foam: '#f6fff8', line: '#1b4fa8', tint: null, sx: 0.28, sy: 0.3, sa: 0.3 },
  sunset: { sand: '#f3bd85', sandLo: '#d58f62', sandHi: '#ffdba6', sea: ['#6b3a86', '#b34a80', '#f0806a'], foam: '#ffe3b8', line: '#3b2470', tint: '#ffd9bd', sx: 1.35, sy: 0.42, sa: 0.36 },
  night: { sand: '#3c467a', sandLo: 'rgba(24,18,58,.45)', sandHi: 'rgba(255,232,196,.3)', sea: ['#0d1536', '#16224f', '#24386e'], foam: '#9fc0e6', line: '#1b4fa8', tint: null, sx: -0.45, sy: 0.3, sa: 0.45, lights: true },
};

function oval(ctx, cx, cy, rx, ry, c) { // pixel-stepped ellipse (canvas px)
  ctx.fillStyle = c;
  for (let y = -Math.floor(ry); y <= ry; y++) { const w = Math.floor(rx * Math.sqrt(1 - (y * y) / (ry * ry || 1))); ctx.fillRect(Math.round(cx - w), Math.round(cy + y), w * 2 + 1, 1); }
}
function umbrella(ctx, x, y, r, a, b) {
  x *= HD; y *= HD; r *= HD;
  oval(ctx, x + r * 0.5, y + r * 0.95, r, r * 0.45, 'rgba(42,21,48,.28)');
  ctx.fillStyle = INK; ctx.fillRect(x - 1, y, 3, r);
  for (let j = -Math.floor(r * 0.72); j <= r * 0.3; j++) for (let i = -r; i <= r; i++) {
    const top = j <= 0, ry = top ? r * 0.72 : r * 0.3, d = (i * i) / (r * r) + (j * j) / (ry * ry);
    if (d > 1) continue;
    const t = Math.atan2((j + r * 0.72) * 1.0, i), seg = Math.floor((t / Math.PI) * 6);
    ctx.fillStyle = d > 0.88 ? INK : shade(seg % 2 ? a : b, i > r * 0.45 ? -0.2 : 0);
    ctx.fillRect(Math.round(x + i), Math.round(y + j), 1, 1);
  }
}
function palm(ctx, x, y, s, flip) {
  x *= HD; y *= HD;
  for (let i = 0; i < 40 * s; i++) { ctx.fillStyle = i % 6 < 2 ? '#5d3a22' : '#8a5a33'; ctx.fillRect(Math.round(x + flip * Math.sin(i / 22) * 9), Math.round(y - i * 1.6), 8, 2); }
  const tx = x + flip * Math.sin((40 * s) / 22) * 9 + 4, ty = y - 64 * s;
  for (let a = 0; a < 9; a++) {
    const an = -Math.PI + (a / 8) * Math.PI * 1.0 + (a % 2 ? 0.1 : -0.1), len = (34 + (a % 3) * 6) * s;
    for (let i = 0; i < len; i++) {
      const f = i / len, px = tx + Math.cos(an) * i, py = ty + Math.sin(an) * i * 0.7 + f * f * 26 * s, w = Math.round(9 * Math.sin(Math.PI * Math.min(1, f + 0.12)) * s) + 1;
      ctx.fillStyle = i % 4 === 0 ? '#0c5a45' : a % 2 ? '#17936a' : '#0f7a5a';
      ctx.fillRect(Math.round(px), Math.round(py - w / 2), 2, w);
    }
  }
  ctx.fillStyle = '#5d3a22'; ctx.fillRect(tx - 5, ty, 5, 5); ctx.fillRect(tx + 1, ty + 1, 5, 5);
}
function towel(ctx, x, y, w, h, a, b) {
  x *= HD; y *= HD; w *= HD; h *= HD;
  ctx.fillStyle = 'rgba(42,21,48,.25)'; ctx.fillRect(x + 3, y + 3, w, h);
  for (let j = 0; j < h; j++) { ctx.fillStyle = ((j / 5) | 0) % 2 ? a : b; ctx.fillRect(x, y + j, w, 1); }
}
const FANS = (() => { // people sitting along both sides
  const r = rng(77), out = [], tops = ['#e8265e', '#ffec27', '#1b62d6', '#17936a', '#ff8a3c', '#fff1e8', '#8a4fd0'], skins = ['#f1c7a1', '#d9a06f', '#a86d45', '#7a4b2e'];
  for (const x0 of [5, 16, 158, 169]) for (let y = 92; y < 290; y += 11) if (r() < 0.72) out.push({ x: x0 + r() * 4, y: y + r() * 5, top: tops[(r() * 7) | 0], skin: skins[(r() * 4) | 0], hair: ['#1d1a24', '#4a2c1d', '#c9762b', '#e8c35a'][(r() * 4) | 0], ph: r() * 6 });
  return out.filter((f) => !(f.x > 150 && Math.abs(f.y - COURT.net) < 16) && !(f.x < 30 && f.y > 128 && f.y < 158) && !(f.x > 150 && f.y > 232 && f.y < 262));
})();

const backs = {};
function backdrop(name) {
  if (backs[name]) return backs[name];
  const c = document.createElement('canvas'); c.width = W * HD; c.height = H * HD;
  const x = c.getContext('2d'), T = TIMES[name], r = rng(4242);
  x.fillStyle = T.sand; x.fillRect(0, 0, c.width, c.height);
  // sea: three flat bands with glints, then wet sand
  [[0, 20, 0], [20, 34, 1], [34, 46, 2]].forEach(([a, b, i]) => { x.fillStyle = T.sea[i]; x.fillRect(0, a * HD, c.width, (b - a) * HD); });
  for (let i = 0; i < 120; i++) { const y = r() * 44 * HD; x.fillStyle = y < 60 ? T.sea[1] : y < 102 ? T.sea[2] : T.foam; x.globalAlpha = 0.55; x.fillRect((r() * c.width) | 0, y | 0, 6 + ((r() * 16) | 0), 2); }
  x.globalAlpha = 1;
  x.fillStyle = T.sandLo; for (let i = 0; i < c.width; i++) x.fillRect(i, 46 * HD, 1, 20 + Math.round(Math.sin(i / 34) * 5 + Math.sin(i / 13) * 2));
  if (T.lights) for (const [rx, ry, c] of [[300, 408, '#5a5f8d'], [262, 388, '#857b93'], [222, 366, '#b8a08f'], [172, 300, '#d8ba90']]) oval(x, 270, 560, rx, ry, c); // floodlit court
  // sand grain, ripples, footprints
  for (let i = 0; i < 5200; i++) { x.fillStyle = r() < 0.5 ? T.sandLo : T.sandHi; x.globalAlpha = 0.55; x.fillRect((r() * c.width) | 0, (170 + r() * 790) | 0, r() < 0.3 ? 2 : 1, 1); }
  for (let i = 0; i < 260; i++) { const px = r() * c.width, py = 176 + r() * 780, w = 8 + r() * 22; x.globalAlpha = 0.4; x.fillStyle = T.sandLo; for (let k = 0; k < w; k++) x.fillRect((px + k) | 0, Math.round(py + Math.sin(k / 5) * 1.5), 1, 1); x.fillStyle = T.sandHi; for (let k = 0; k < w; k++) x.fillRect((px + k) | 0, Math.round(py + Math.sin(k / 5) * 1.5) + 2, 1, 1); }
  for (let i = 0; i < 34; i++) { let px = 120 + r() * 300, py = 250 + r() * 620; const a = r() * 6.28; for (let k = 0; k < 6; k++) { x.globalAlpha = 0.6; const s = k % 2 ? 4 : -4; x.fillStyle = T.sandLo; x.fillRect((px + Math.sin(a) * s) | 0, (py - Math.cos(a) * s) | 0, 4, 5); x.fillStyle = T.sandHi; x.fillRect((px + Math.sin(a) * s) | 0, ((py - Math.cos(a) * s) | 0) + 5, 4, 1); px += Math.cos(a) * 13; py += Math.sin(a) * 13; } }
  x.globalAlpha = 1;
  // court tape
  const L = COURT.l * HD, R = COURT.r * HD, t = COURT.t * HD, b = COURT.b * HD;
  for (const [o, col] of [[2, 'rgba(42,21,48,.25)'], [0, T.line]]) { x.fillStyle = col; x.fillRect(L + o, t + o, R - L, 3); x.fillRect(L + o, b + o, R - L + 3, 3); x.fillRect(L + o, t + o, 3, b - t); x.fillRect(R + o, t + o, 3, b - t); }
  // beach life, on its own layer so the night can dim it
  const pc = document.createElement('canvas'); pc.width = c.width; pc.height = c.height; const q = pc.getContext('2d');
  towel(q, 6, 70, 12, 7, '#ffec27', '#e8265e'); towel(q, 160, 74, 13, 7, '#fff1e8', '#1b62d6');
  umbrella(q, 31, 62, 11, '#e8265e', '#fff1e8'); umbrella(q, 122, 60, 10, '#ffec27', '#1b9ad6'); umbrella(q, 92, 58, 8, '#17936a', '#fff1e8');
  umbrella(q, 15, 142, 13, '#1b9ad6', '#fff1e8'); umbrella(q, 166, 246, 13, '#ff8a3c', '#ffec27');
  palm(q, 164, 74, 1, -1); palm(q, 2, 60, 0.8, 1);
  // umpire's chair at the net
  const ux = 158 * HD, uy = COURT.net * HD;
  q.fillStyle = 'rgba(42,21,48,.28)'; q.fillRect(ux + 4, uy + 2, 34, 6);
  q.fillStyle = '#fff1e8'; for (const d of [0, 22]) q.fillRect(ux + d, uy - 46, 4, 50); for (let i = 0; i < 4; i++) q.fillRect(ux, uy - 36 + i * 11, 26, 3);
  q.fillStyle = '#e8265e'; q.fillRect(ux - 3, uy - 50, 32, 6);
  for (const [a, b, w, h, col] of [[3, -84, 20, 17, INK], [4, -83, 18, 15, '#ffec27'], [6, -98, 14, 15, INK], [7, -97, 12, 13, '#d9a06f'], [7, -97, 12, 5, '#fff1e8'], [6, -67, 6, 16, '#d9a06f'], [15, -67, 6, 16, '#d9a06f']]) { q.fillStyle = col; q.fillRect(ux + a, uy + b, w, h); }
  if (T.lights) { q.globalCompositeOperation = 'source-atop'; q.fillStyle = 'rgba(16,18,66,.42)'; q.fillRect(0, 0, c.width, c.height); }
  x.drawImage(pc, 0, 0);
  if (T.tint) { x.globalCompositeOperation = 'multiply'; x.fillStyle = T.tint; x.fillRect(0, 150, c.width, c.height); x.globalCompositeOperation = 'source-over'; }
  if (T.lights) { // string lights
    for (let i = 0; i <= 26; i++) { const px = i * 21, py = 156 + Math.sin((i / 26) * Math.PI * 3) ** 2 * 16; x.fillStyle = ['#ffec27', '#ff77a8', '#7be0ff'][i % 3]; x.globalAlpha = 0.25; x.fillRect(px - 4, py - 4, 12, 12); x.globalAlpha = 1; x.fillRect(px, py, 4, 4); } }
  return (backs[name] = c);
}

// ---------- the rally, as a pure function of time ----------
const HITS = [ // each ball flight: from, to [x, y, height in metres], extra arc (m), start, length
  { a: [104, 74, 2.6], b: [66, 260, 0.9], arc: 2.6, t: 0, d: 1.5 },
  { a: [66, 260, 0.9], b: [97, 207, 2.5], arc: 3, t: 1.5, d: 1.25 },
  { a: [97, 207, 2.5], b: [62, 199, 3.1], arc: 2.9, t: 2.75, d: 1.35 },
  { a: [62, 199, 3.1], b: [131, 104, 0], arc: 0, t: 4.1, d: 0.42 },
];
const LAND = 4.52, END = 7;
const flight = (h, s) => ({ x: lerp(h.a[0], h.b[0], s), y: lerp(h.a[1], h.b[1], s), z: lerp(h.a[2], h.b[2], s) + 4 * h.arc * s * (1 - s) });
function ballAt(t) {
  const h = [...HITS].reverse().find((q) => t >= q.t) || HITS[0];
  const s = clamp((t - h.t) / h.d, 0, 1);
  if (t > LAND) { const k = clamp((t - LAND) / 0.8, 0, 1); return { x: 131 + 13 * ease(k), y: 104 - 12 * ease(k), z: Math.abs(Math.sin(k * 6.3)) * 0.7 * (1 - k), spin: 0 }; }
  return { ...flight(h, s), spin: t * (h === HITS[3] ? 26 : 9) };
}
const path = (keys, t) => { let i = keys.findIndex((k) => k[0] > t); if (i < 0) i = keys.length; const a = keys[Math.max(0, i - 1)], b = keys[Math.min(keys.length - 1, i)]; const s = b[0] === a[0] ? 0 : clamp((t - a[0]) / (b[0] - a[0]), 0, 1); return { x: lerp(a[1], b[1], s), y: lerp(a[2], b[2], s), moving: Math.hypot(b[1] - a[1], b[2] - a[2]) > 3 && s > 0 && s < 1 }; };
const hop = (t, a, b, h) => (t > a && t < b ? Math.sin(((t - a) / (b - a)) * Math.PI) * h : 0);
function castAt(t) {
  const run = 'run' + [0, 1, 2, 1][Math.floor(t * 9) & 3], out = [];
  const add = (id, keys, pose, z = 0) => { const p = path(keys, t); out.push({ id, x: p.x, y: p.y, z, pose: pose || (p.moving ? run : 'ready') }); };
  const joy = t > 4.95, bounce = joy ? Math.abs(Math.sin(t * 7)) * 0.35 : 0;
  add('a1', [[0, 68, 256], [1.0, 60, 262], [1.8, 60, 262], [3.6, 56, 213], [4.1, 58, 203], [4.6, 60, 200]], joy ? 'cheer' : t > 1.2 && t < 1.8 ? 'bump' : t > 4.08 && t < 4.4 ? 'hit' : t > 3.55 && t < 4.4 ? 'cock' : null, hop(t, 3.6, 4.6, 0.95) + bounce);
  add('a2', [[0, 118, 250], [1.4, 118, 250], [2.45, 97, 211], [3.0, 97, 211], [3.7, 88, 224]], joy ? 'cheer' : t > 2.4 && t < 3 ? 'set' : null, joy ? Math.abs(Math.cos(t * 7)) * 0.35 : 0);
  add('b1', [[0, 92, 160], [2.8, 92, 160], [3.6, 66, 179]], t > 3.6 && t < 4.6 ? 'block' : null, hop(t, 3.65, 4.55, 0.8));
  add('b2', [[0, 104, 73], [0.3, 104, 73], [1.6, 94, 116], [4.15, 94, 116], [4.45, 116, 110]], t < 0.3 ? 'hit' : t > 4.2 && t < 6 ? 'dive' : null);
  return out;
}
const AIMS = [
  { on: 0.45, hit: 1, label: 'PASS', thumb: [112, 262] },
  { on: 1.85, hit: 2, label: 'HIGH SET', thumb: [116, 246], pull: [16, 24] },
  { on: 2.95, hit: 3, label: 'CUT SHOT', thumb: [140, 208] },
];

// ---------- drawing a moment ----------
function scene(ctx, name, t, { hud = true, clock = t } = {}) {
  const T = TIMES[name], ball = ballAt(t), cast = castAt(t).sort((a, b) => a.y - b.y);
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(backdrop(name), 0, 0);
  // surf rolling in
  for (const [o, a] of [[0, 1], [5, 0.5]]) { ctx.globalAlpha = a; ctx.fillStyle = T.foam; for (let i = 0; i < W * HD; i += 3) ctx.fillRect(i, Math.round(46 * HD - o * 2 + Math.sin(i / 34 + clock * 0.5) * 5 + Math.sin(i / 13) * 2 + Math.sin(clock * 1.3) * 5), 3, o ? 2 : 4); }
  ctx.globalAlpha = 1;
  // fans
  const loud = t > LAND && t < 6.6;
  for (const f of FANS) {
    const x = Math.round(f.x * HD), y = Math.round((f.y - (loud ? Math.abs(Math.sin(clock * 8 + f.ph)) * 2.4 : 0)) * HD);
    ctx.fillStyle = 'rgba(42,21,48,.25)'; ctx.fillRect(x - 2, Math.round(f.y * HD) + 16, 20, 4);
    const px = (a, b, w, h, c) => { ctx.fillStyle = c; ctx.fillRect(x + a, y + b, w, h); }, d = T.lights ? -0.35 : 0, s = (c) => shade(c, d);
    px(-1, 6, 16, 12, INK); px(0, 7, 14, 10, s(f.top)); px(2, -3, 10, 11, INK); px(3, -2, 8, 9, s(f.skin)); px(3, -2, 8, 4, s(f.hair));
    if (loud) { px(-3, -2, 3, 9, s(f.skin)); px(14, -2, 3, 9, s(f.skin)); }
  }
  // marks the ball has left on the sand
  const crater = (x, y, k) => { oval(ctx, x * HD, y * HD, 13 * k, 7 * k, 'rgba(110,60,50,.3)'); oval(ctx, x * HD, y * HD + 2, 9 * k, 4 * k, 'rgba(80,36,50,.35)'); };
  crater(52, 98, 0.7); crater(120, 130, 0.6); crater(108, 276, 0.6);
  if (t > LAND) crater(131, 104, 1);
  // aim on the sand
  const aim = AIMS.find((a) => t >= a.on && t < HITS[a.hit].t), h = aim && HITS[aim.hit], reach = aim ? ease(clamp((t - aim.on) / 0.75, 0, 1)) : 0;
  let spot = null;
  if (aim) {
    const wob = (1 - reach) * 14;
    spot = { x: lerp(h.a[0], h.b[0], reach) + wob * 0.4, y: lerp(h.a[1], h.b[1], reach) + wob * 0.3 };
    if (aim.hit === 3) { // what the block takes away
      const b = cast.find((c) => c.id === 'b1'), far = COURT.t, e = (dx) => h.a[0] + ((b.x + dx - h.a[0]) * (h.a[1] - far)) / (h.a[1] - b.y), l = [clamp(e(-6), 36, 144), clamp(e(6), 36, 144)];
      ctx.save(); ctx.beginPath(); ctx.moveTo((b.x - 6) * HD, b.y * HD); ctx.lineTo(l[0] * HD, far * HD); ctx.lineTo(l[1] * HD, far * HD); ctx.lineTo((b.x + 6) * HD, b.y * HD); ctx.clip();
      ctx.fillStyle = 'rgba(42,21,48,.2)'; ctx.fillRect(0, 0, 540, 960);
      ctx.fillStyle = 'rgba(42,21,48,.38)'; for (let y = 0; y < 640; y += 3) for (let x = (y * 1) % 18; x < 540; x += 18) ctx.fillRect(x, y, 3, 3);
      ctx.restore();
    }
    const big = aim.hit === 1 ? 9 : aim.hit === 2 ? 5 : 8, rx = big * HD, ry = big * HD * 0.62, col = '#ffec27';
    ctx.globalAlpha = 0.3; oval(ctx, spot.x * HD, spot.y * HD, rx * 0.6, ry * 0.6, col); ctx.globalAlpha = 1;
    for (const [k, c, o] of [[1, INK, 3], [1, col, 0], [0.6, '#fff1e8', 0]]) for (let i = 0; i < 40; i++) { if (i % 4 === 3) continue; const a = (i / 40) * 6.283 + clock * 0.6; ctx.fillStyle = c; ctx.fillRect(Math.round(spot.x * HD + Math.cos(a) * rx * k), Math.round(spot.y * HD + Math.sin(a) * ry * k) + o, 3, 3); }
  }
  // shadows lie away from the light
  const art = (c) => sprite({ ...CAST[c.id], pose: c.pose });
  for (const c of cast) { const s = art(c); ctx.save(); ctx.globalAlpha = T.sa; const lift = c.z * ZM * HD; ctx.setTransform(1, 0, -T.sx, T.sy, Math.round(c.x * HD + lift * T.sx), Math.round(c.y * HD - lift * T.sy)); ctx.drawImage(s.sil, -s.ox, -s.oy); ctx.restore(); }
  { const k = clamp(1 - ball.z * 0.08, 0.5, 1); ctx.globalAlpha = 0.45; oval(ctx, ball.x * HD, ball.y * HD, 8 * k, 4 * k, INK); ctx.globalAlpha = 1; }
  const player = (c) => { const s = art(c); ctx.drawImage(s.img, Math.round(c.x * HD) - s.ox, Math.round((c.y - c.z * ZM) * HD) - s.oy); };
  const drawBall = () => {
    const x = Math.round(ball.x * HD), y = Math.round((ball.y - ball.z * ZM) * HD) - 5;
    if (t > HITS[3].t && t < LAND) for (let i = 1; i < 9; i++) { const q = ballAt(Math.max(HITS[3].t, t - i * 0.02)); ctx.globalAlpha = 0.6 - i * 0.06; ctx.fillStyle = i % 2 ? '#fff1e8' : '#ffec27'; ctx.fillRect(Math.round(q.x * HD) - 4, Math.round((q.y - q.z * ZM) * HD) - 8, 8, 8); }
    ctx.globalAlpha = 1; ctx.drawImage(ballImg(Math.floor(ball.spin)), x - 6, y - 6);
  };
  const farBall = ball.y < COURT.net;
  for (const c of cast) if (c.y < COURT.net) player(c);
  if (farBall) drawBall();
  // net
  const ny = COURT.net * HD, top = Math.round(ny - NET_TOP * ZM * HD), bot = Math.round(ny - NET_BOTTOM * ZM * HD), l = (COURT.l - 5) * HD, r = (COURT.r + 5) * HD;
  ctx.globalAlpha = 0.22; ctx.fillStyle = INK; ctx.fillRect(l, ny - 2, r - l, 4); ctx.globalAlpha = 1;
  ctx.fillStyle = INK; for (const x of [l - 6, r]) ctx.fillRect(x, top - 4, 8, ny - top + 8);
  ctx.fillStyle = '#ffb02e'; for (const x of [l - 4, r + 2]) ctx.fillRect(x, top - 2, 4, ny - top + 4);
  ctx.globalAlpha = 0.6; ctx.fillStyle = T.lights ? '#dfe8ff' : '#5b3c4c';
  for (let x = l + 2; x < r; x += 6) ctx.fillRect(x, top, 1, bot - top); for (let y = top + 6; y < bot; y += 6) ctx.fillRect(l, y, r - l, 1);
  ctx.globalAlpha = 1;
  for (const [y, hh] of [[top, 5], [bot - 2, 3]]) { ctx.fillStyle = INK; ctx.fillRect(l, y - 1, r - l, hh + 2); ctx.fillStyle = '#fff1e8'; ctx.fillRect(l, y, r - l, hh); }
  for (const x of [COURT.l, COURT.r]) for (let i = 0; i < 11; i++) { ctx.fillStyle = i % 2 ? '#fff1e8' : '#e8265e'; ctx.fillRect(x * HD, bot - i * 4, 3, 4); }
  for (const c of cast) if (c.y >= COURT.net) player(c);
  if (!farBall) drawBall();
  // sand burst
  if (t > LAND && t < LAND + 0.7) { const k = (t - LAND) / 0.7, q = rng(9); for (let i = 0; i < 46; i++) { const a = q() * 6.283, v = 10 + q() * 26, up = 20 + q() * 52; ctx.fillStyle = ['#ffe2ae', '#dba86a', '#fff1e8'][i % 3]; ctx.globalAlpha = 1 - k * 0.7; const s = q() < 0.4 ? 5 : 3; ctx.fillRect(Math.round(131 * HD + Math.cos(a) * v * k * 2.2), Math.round(104 * HD + Math.sin(a) * v * k - up * 4 * k * (1 - k)), s, s); } ctx.globalAlpha = 1; }
  if (T.tint) { ctx.globalCompositeOperation = 'multiply'; ctx.globalAlpha = 0.3; ctx.fillStyle = T.tint; ctx.fillRect(0, 66, 540, 894); ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over'; }
  // the arc and the thumb
  if (aim) {
    const from = { x: h.a[0], y: h.a[1], z: h.a[2] }, n = 15, m = (clock * 2) % 1, to = { a: [from.x, from.y, from.z], b: [spot.x, spot.y, h.b[2]], arc: h.arc * reach };
    for (let i = 0; i < n; i++) { const q = flight(to, (i + m) / n), x = Math.round(q.x * HD), y = Math.round((q.y - q.z * ZM) * HD); ctx.fillStyle = INK; ctx.fillRect(x - 4, y - 4, 8, 8); ctx.fillStyle = '#fff1e8'; ctx.fillRect(x - 2, y - 2, 5, 5); }
    const [sx, sy] = aim.thumb, pl = aim.pull || [-(h.b[0] - h.a[0]) / 2.2, -(h.b[1] - h.a[1]) / 2.2], cx = sx + pl[0] * reach, cy = sy + pl[1] * reach;
    for (let i = 0; i <= 10; i++) { ctx.fillStyle = 'rgba(255,241,232,.85)'; ctx.fillRect(Math.round(lerp(sx, cx, i / 10) * HD) - 1, Math.round(lerp(sy, cy, i / 10) * HD) - 1, 3, 3); }
    ctx.globalAlpha = 0.35; oval(ctx, cx * HD, cy * HD, 27, 27, '#fff1e8'); ctx.globalAlpha = 0.75; oval(ctx, cx * HD, cy * HD, 14, 14, '#fff1e8'); ctx.globalAlpha = 1;
    if (h.b[2] > 1) for (let z = 0.3; z < h.b[2]; z += 0.45) { ctx.fillStyle = INK; ctx.fillRect(Math.round(spot.x * HD) - 1, Math.round((spot.y - z * ZM) * HD), 3, 4); } // ties the ball's height to its spot
    const lw = aim.label.length * 4 + 5, lx = clamp(spot.x, 4 + lw / 2, 176 - lw / 2), ly = spot.y + (aim.hit === 3 ? -17 : 9);
    ctx.fillStyle = INK; ctx.fillRect(Math.round((lx - lw / 2) * HD), Math.round(ly * HD), lw * HD, 27);
    text(ctx, aim.label, lx + 0.4, ly + 2.2, { align: 'center', color: '#ffec27' });
  }
  if (!hud) return;
  // scoreboard
  const pt = t > LAND ? 13 : 12;
  ctx.fillStyle = INK; ctx.fillRect(18, 15, 504, 60); ctx.fillStyle = KITS.home.top; ctx.fillRect(21, 18, 249, 36); ctx.fillStyle = KITS.away.top; ctx.fillRect(270, 18, 249, 36);
  text(ctx, 'CORAL', 11, 10); text(ctx, String(pt), 86, 7.6, { scale: 2, align: 'right' }); text(ctx, '09', 95, 7.6, { scale: 2 }); text(ctx, 'TIDE', 169, 10, { align: 'right' });
  const touch = t < 1.5 ? 0 : t < 2.75 ? 1 : t < 4.1 ? 2 : 3;
  text(ctx, 'SET 1', 11, 19, { color: '#c9b6cf' }); text(ctx, 'TOUCHES', 116, 19, { color: '#c9b6cf', align: 'right' });
  for (let i = 0; i < 3; i++) { ctx.fillStyle = i < touch ? '#ffec27' : '#5d4364'; ctx.fillRect((120 + i * 7) * HD, 58, 14, 10); }
  if (t > LAND + 0.1 && t < 6.7) { const k = ease(clamp((t - LAND - 0.1) / 0.2, 0, 1)); ctx.fillStyle = INK; ctx.fillRect(0, (218 - 20 * k) * HD, 540, 40 * k * HD); if (k === 1) { text(ctx, 'KILL!', 90, 203, { scale: 3, align: 'center', color: '#ffec27', shadow: '#e8265e' }); text(ctx, 'CUT SHOT PAST THE BLOCK', 90, 225, { align: 'center' }); } }
}
