// Copied from the approved design draft (design/APPROVALS.md, 2026-10-21). Edit here for the game; the design/ copy is the review record.
// DM Classic town art (design draft v1, waiting for review; see design/APPROVALS.md).
// Procedural 16 px tiles, buildings and props for the walkable launcher (town.html) and the street strip
// on avatars.html. Everything is drawn at 1x logical pixels and scaled with hard edges by the caller.
// §3 tokens come from avatars.js; the earthy world tones below are NEW and pending approval.

import { T, mix } from './avatars.js';

export const TS = 16;
// New tokens (pending approval). Warm, low saturation; each sits between §3 colours.
export const NEW = Object.freeze({
  'stone': '#857B6C', 'stone-hi': '#A0957F', 'stone-lo': '#62594D', 'grout': '#3F3830',
  'flag': '#9A8C74', 'flag-lo': '#776A57',
  'grass': '#56683F', 'grass-hi': '#6F7F4D', 'grass-lo': '#3F5133',
  'leaf': '#3F5A3A', 'leaf-hi': '#647D4A', 'leaf-lo': '#28392B',
  'bark': '#5A3F28', 'wood': '#6A4A2C', 'wood-lo': '#3E2A1A',
  'dirt': '#8A7353', 'sand': '#B7A27C',
  'slate': '#3B4660', 'water-deep': '#3D586C',
  'night': '#3A4260', 'dusk': '#C79A6A'
});
const N = NEW, INK = T.ink;

// ---------- small helpers ----------
const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const RGBC = new Map();
const toRGB = (h) => { if (!RGBC.has(h)) RGBC.set(h, rgb(h)); return RGBC.get(h); };
export const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
export function hash(x, y, s = 0) {
  let h = (x * 374761393 + y * 668265263 + s * 1442695041) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function canvas(w, h) {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h);
  const c = document.createElement('canvas'); c.width = w; c.height = h; return c;
}
// Per-pixel sprite: fn(x, y) returns a hex colour or null.
export function pix(w, h, fn) {
  const cv = canvas(w, h), ctx = cv.getContext('2d'), img = ctx.createImageData(w, h), a = img.data;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const c = fn(x, y);
    if (!c) continue;
    const [r, g, b] = toRGB(c), o = (y * w + x) * 4;
    a[o] = r; a[o + 1] = g; a[o + 2] = b; a[o + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return cv;
}
// A five-step ramp with ordered dither; v 0..1.
function ramp(base, v, x, y) {
  const r = [mix(base, INK, 0.62), mix(base, INK, 0.34), base, mix(base, T.cream, 0.22), mix(base, T.cream, 0.45)];
  const t = v * 4 + (BAYER[(y & 3) * 4 + (x & 3)] / 16 - 0.5) * 0.7;
  return r[Math.max(0, Math.min(4, Math.round(t)))];
}
function pen(ctx) {
  return {
    r(x, y, w, h, c) { ctx.fillStyle = c; ctx.fillRect(x, y, w, h); },
    p(x, y, c) { ctx.fillStyle = c; ctx.fillRect(x, y, 1, 1); },
    ctx
  };
}

// ---------- ground: one pass per pixel over the whole map ----------
// kind(tx, ty) -> 'grass' | 'street' | 'plaza' | 'water' | 'dirt' | 'sand'
function cobble(x, y) {
  const row = Math.floor(y / 5), yy = y % 5, off = Math.floor(hash(row, 7) * 7);
  const sx = x + off, id = Math.floor(sx / 7), xx = sx % 7;
  if (yy === 4 || xx === 6) return N.grout;
  if ((xx === 0 || xx === 5) && (yy === 0 || yy === 3)) return N.grout;
  const k = hash(id, row, 3), base = k < 0.33 ? N.stone : k < 0.66 ? mix(N.stone, N['stone-lo'], 0.35) : mix(N.stone, T.parch2, 0.18);
  if (yy === 0) return mix(base, N['stone-hi'], 0.6);
  if (yy === 3 || xx === 5) return mix(base, N['stone-lo'], 0.6);
  return hash(x, y, 9) < 0.06 ? mix(base, N['stone-lo'], 0.5) : base;
}
function flag(x, y) {
  // Plaza: big square flags laid on a grid, two tones in a loose checker, thin soft joints.
  const gx = Math.floor(x / 16), gy = Math.floor(y / 16), xx = x % 16, yy = y % 16;
  if (xx === 15 || yy === 15) return N['flag-lo'];
  const k = hash(gx, gy, 5), base = (gx + gy) % 2 ? N.flag : mix(N.flag, T.parch2, 0.22);
  const b = k < 0.25 ? mix(base, N['flag-lo'], 0.25) : base;
  if (yy === 0 || xx === 0) return mix(b, T.parch, 0.25);
  if (yy === 14 || xx === 14) return mix(b, N['flag-lo'], 0.5);
  const h = hash(x, y, 11);
  return h < 0.05 ? mix(b, N['flag-lo'], 0.5) : h > 0.97 ? mix(b, T.parch, 0.3) : b;
}
function vnoise(x, y, s, cell) {
  const gx = Math.floor(x / cell), gy = Math.floor(y / cell), fx = (x % cell) / cell, fy = (y % cell) / cell;
  const a = hash(gx, gy, s), b = hash(gx + 1, gy, s), c = hash(gx, gy + 1, s), d = hash(gx + 1, gy + 1, s);
  const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
function grass(x, y) {
  const n = vnoise(x, y, 1, 12) * 0.7 + vnoise(x, y, 2, 5) * 0.3;
  const t = n * 2.4 + (BAYER[(y & 3) * 4 + (x & 3)] / 16 - 0.5) * 0.8;
  let c = t < 0.9 ? N['grass-lo'] : t < 1.7 ? N.grass : N['grass-hi'];
  const h = hash(x, y, 4);
  if (h < 0.035) c = N['grass-hi'];
  else if (h < 0.05 && hash(x, y - 1, 4) < 0.035) c = N['grass-lo'];
  if (hash(Math.floor(x / 3), Math.floor(y / 3), 8) < 0.006) c = hash(x, y, 2) < 0.5 ? T.light : mix(T.fire, T.parch, 0.3);
  return c;
}
function dirt(x, y) { const h = hash(x, y, 6); return h < 0.12 ? mix(N.dirt, N['stone-lo'], 0.5) : h > 0.94 ? mix(N.dirt, T.parch2, 0.4) : N.dirt; }
function water(x, y) {
  const n = vnoise(x, y, 3, 10);
  const t = n * 2 + (BAYER[(y & 3) * 4 + (x & 3)] / 16 - 0.5) * 0.6;
  return t < 0.8 ? N['water-deep'] : t < 1.5 ? mix(T.water, N['water-deep'], 0.4) : T.water;
}
export function renderGround(cols, rows, kind) {
  const W = cols * TS, H = rows * TS;
  const k = (x, y) => { const tx = Math.floor(x / TS), ty = Math.floor(y / TS); return tx < 0 || ty < 0 || tx >= cols || ty >= rows ? 'grass' : kind(tx, ty); };
  return pix(W, H, (x, y) => {
    const t = k(x, y);
    if (t === 'grass') {
      // Soft shadow where grass meets a raised stone edge; stray tufts creep onto the curb.
      const up = k(x, y - 1), dn = k(x, y + 2);
      if (up !== 'grass' && up !== 'water' && y % TS === 0) return N['grass-lo'];
      if (dn !== 'grass' && dn !== 'water' && hash(x, y, 12) < 0.3) return N['grass-hi'];
      return grass(x, y);
    }
    if (t === 'water') {
      const edge = ['up', 'dn', 'l', 'r'].some((d, i) => k(x + [0, 0, -2, 2][i], y + [-2, 2, 0, 0][i]) !== 'water');
      if (edge) { const e2 = ['u', 'd', 'l', 'r'].some((d, i) => k(x + [0, 0, -1, 1][i], y + [-1, 1, 0, 0][i]) !== 'water'); return e2 ? N['stone-lo'] : N['water-deep']; }
      return water(x, y);
    }
    // Curb: a darker line where paving meets grass.
    if (t === 'street' || t === 'plaza') {
      for (const [dx, dy] of [[0, -1], [0, 1], [-1, 0], [1, 0]]) if (k(x + dx, y + dy) === 'grass') return N['stone-lo'];
      return t === 'street' ? cobble(x, y) : flag(x, y);
    }
    if (t === 'sand') return hash(x, y, 7) < 0.1 ? mix(N.sand, N.dirt, 0.5) : N.sand;
    return dirt(x, y);
  });
}

// ---------- props ----------
// Each prop: { cv, ax, ay } where (ax, ay) is the foot anchor inside the canvas.
const LIGHT = (() => { const v = [-0.55, -0.75, 0.6], n = Math.hypot(...v); return v.map((x) => x / n); })();
export function tree(seed = 1, kind = 'oak') {
  const w = 34, h = 44, ax = 17, ay = 40;
  if (kind === 'pine') {
    const cv = pix(w, h, (x, y) => {
      if (x >= 15 && x <= 18 && y >= 32 && y <= 40) return x === 18 ? mix(N.bark, INK, 0.4) : N.bark;
      for (let i = 0; i < 4; i++) {
        const top = 2 + i * 7, bot = top + 12, half = 4 + i * 3.4;
        if (y >= top && y <= bot) {
          const hw = ((y - top) / (bot - top)) * half;
          const dx = x - 17;
          if (Math.abs(dx) <= hw) {
            if (Math.abs(dx) > hw - 1 || y === bot) return N['leaf-lo'];
            const v = 0.55 - dx / (half * 2.2) - (y - top) / 30 + (hash(x, y, seed) - 0.5) * 0.2;
            return ramp(mix(T.forest, N.leaf, 0.5), v, x, y);
          }
        }
      }
      return null;
    });
    return { cv, ax, ay };
  }
  // Oak: clumps of foliage, each lit as its own sphere, outlined dark.
  const R = (s) => hash(seed, s, 77);
  const clumps = [];
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2 + R(i) * 0.6;
    clumps.push([17 + Math.cos(a) * 7.5, 15 + Math.sin(a) * 6.5, 6.5 + R(i + 10) * 2]);
  }
  clumps.push([17, 13, 8.5]);
  clumps.sort((a, b) => a[1] - b[1]);
  const inside = (x, y) => { for (let i = clumps.length - 1; i >= 0; i--) { const [cx, cy, r] = clumps[i]; const dx = x - cx, dy = y - cy; if (dx * dx + dy * dy <= r * r) return clumps[i]; } return null; };
  const cv = pix(w, h, (x, y) => {
    const px = x + 0.5, py = y + 0.5, c = inside(px, py);
    if (c) {
      const [cx, cy, r] = c, nx = (px - cx) / r, ny = (py - cy) / r, nz = Math.sqrt(Math.max(0, 1 - nx * nx - ny * ny));
      const diff = Math.max(0, nx * LIGHT[0] + ny * LIGHT[1] + nz * LIGHT[2]);
      const occl = (py - 4) / 36;
      return ramp(N.leaf, 0.15 + diff * 0.95 - occl * 0.35, x, y);
    }
    if (inside(px, py - 1) || inside(px - 1, py) || inside(px + 1, py) || inside(px, py + 1)) return N['leaf-lo'];
    if (x >= 15 && x <= 18 && y >= 26 && y <= 40) return x === 18 || y < 29 ? mix(N.bark, INK, 0.45) : x === 15 ? mix(N.bark, T.parch2, 0.2) : N.bark;
    if (y === 40 && (x === 14 || x === 19)) return mix(N.bark, INK, 0.3);
    return null;
  });
  return { cv, ax, ay };
}
export function bush(seed = 2) {
  const cv = pix(18, 14, (x, y) => {
    const px = x + 0.5, py = y + 0.5;
    const cl = [[6, 8, 5], [12, 8, 5], [9, 5.5, 5]];
    for (let i = cl.length - 1; i >= 0; i--) {
      const [cx, cy, r] = cl[i], dx = px - cx, dy = py - cy;
      if (dx * dx + dy * dy <= r * r) {
        const nx = dx / r, ny = dy / r, nz = Math.sqrt(Math.max(0, 1 - nx * nx - ny * ny));
        let c = ramp(N.leaf, 0.2 + Math.max(0, nx * LIGHT[0] + ny * LIGHT[1] + nz * LIGHT[2]) * 0.9, x, y);
        if (hash(x, y, seed) < 0.05) c = seed % 2 ? mix(T.fire, T.parch, 0.25) : T.light;
        return c;
      }
    }
    for (const [cx, cy, r] of cl) { const dx = px - cx, dy = py - cy; if (dx * dx + dy * dy <= (r + 1) * (r + 1)) return N['leaf-lo']; }
    return null;
  });
  return { cv, ax: 9, ay: 13 };
}
export function lampPost() {
  const cv = canvas(10, 34), q = pen(cv.getContext('2d'));
  q.r(4, 10, 2, 22, mix(INK, N.wood, 0.3)); q.r(3, 30, 4, 3, mix(INK, N['stone-lo'], 0.4)); q.r(2, 32, 6, 2, N['stone-lo']);
  q.r(2, 3, 6, 1, INK); q.r(3, 2, 4, 1, INK); q.r(4, 1, 2, 1, T.goldlo);
  q.r(2, 4, 6, 6, INK); q.r(3, 5, 4, 4, T.light); q.r(4, 5, 2, 2, T.cream); q.r(2, 10, 6, 1, T.goldlo);
  return { cv, ax: 5, ay: 33, glow: [3, 5, 4, 4] };
}
export function bench() {
  const cv = canvas(28, 14), q = pen(cv.getContext('2d'));
  q.r(1, 1, 26, 3, N.wood); q.r(1, 4, 26, 1, N['wood-lo']); q.r(1, 6, 26, 3, mix(N.wood, T.parch2, 0.2)); q.r(1, 9, 26, 1, N['wood-lo']);
  q.r(3, 9, 2, 4, INK); q.r(23, 9, 2, 4, INK); q.r(1, 1, 26, 1, mix(N.wood, T.parch2, 0.3));
  return { cv, ax: 14, ay: 13 };
}
export function barrel() {
  const cv = pix(12, 15, (x, y) => {
    const dx = x - 5.5, w = y < 2 || y > 12 ? 4.5 : 5.5;
    if (Math.abs(dx) > w) return null;
    if (y === 0 || Math.abs(dx) > w - 1 || y === 14) return N['wood-lo'];
    if (y === 3 || y === 11) return mix(T.steel, INK, 0.5);
    if (y < 2) return mix(N.wood, T.parch2, 0.25);
    return ramp(N.wood, 0.75 - dx / 9, x, y);
  });
  return { cv, ax: 6, ay: 14 };
}
export function crate() {
  const cv = canvas(14, 14), q = pen(cv.getContext('2d'));
  q.r(0, 0, 14, 14, N['wood-lo']); q.r(1, 1, 12, 4, mix(N.wood, T.parch2, 0.3)); q.r(1, 5, 12, 8, N.wood);
  for (let i = 0; i < 8; i++) q.p(2 + i + 1, 5 + i, N['wood-lo']);
  q.r(1, 5, 12, 1, N['wood-lo']);
  return { cv, ax: 7, ay: 13 };
}
export function flowerBed(seed = 3) {
  const cv = pix(30, 12, (x, y) => {
    if (y >= 8) return y === 8 ? N['stone-hi'] : y === 11 ? N['stone-lo'] : N.stone;
    if (x < 1 || x > 28) return null;
    const h = hash(x, y, seed);
    if (y < 2 && h < 0.5) return null;
    if (h < 0.18) return [T.light, mix(T.fire, T.parch, 0.3), T.cream, mix(T.water, T.parch, 0.3)][Math.floor(hash(x, y, seed + 1) * 4)];
    return h < 0.6 ? N.leaf : N['leaf-hi'];
  });
  return { cv, ax: 15, ay: 11 };
}
export function signpost() {
  const cv = canvas(22, 26), q = pen(cv.getContext('2d'));
  q.r(10, 8, 2, 18, N['wood-lo']); q.r(1, 3, 20, 7, N['wood-lo']); q.r(2, 4, 18, 5, N.wood); q.r(2, 4, 18, 1, mix(N.wood, T.parch2, 0.3));
  q.r(16, 3, 4, 7, N['wood-lo']); q.r(20, 5, 1, 3, N['wood-lo']);
  return { cv, ax: 11, ay: 25 };
}
// Map A and Board A, approved in design/town-map-board.html (2026-10-27).
export function foldedMapIcon() {
  const cv = canvas(18, 18), q = pen(cv.getContext('2d'));
  q.r(1, 4, 5, 12, T.ink); q.r(6, 2, 5, 12, T.ink); q.r(11, 4, 6, 12, T.ink);
  q.r(2, 5, 4, 10, T.parch); q.r(6, 3, 5, 10, T.cream); q.r(11, 5, 5, 10, T.parch2);
  q.r(6, 4, 1, 10, T.goldlo); q.r(11, 5, 1, 10, T.goldlo);
  q.r(3, 11, 3, 1, T.forest); q.r(5, 8, 1, 4, T.forest); q.r(6, 8, 3, 1, T.forest);
  q.r(8, 7, 1, 2, T.forest); q.r(9, 7, 4, 1, T.forest); q.r(13, 7, 1, 4, T.forest);
  q.r(12, 10, 3, 2, T.ox); q.r(13, 9, 1, 4, T.ox);
  return cv;
}
export function townMapBoard(frame = 0) {
  const cv = canvas(24, 36), q = pen(cv.getContext('2d'));
  const lift = [0, 1, 2, 0][frame];
  q.r(5, 33, 16, 2, N.grout);
  q.r(5, 14, 3, 20, N['wood-lo']); q.r(17, 14, 3, 20, N['wood-lo']);
  q.r(6, 16, 1, 16, N.wood); q.r(18, 16, 1, 16, N.wood);
  q.r(3, 7, 19, 17, N['wood-lo']); q.r(4, 8, 17, 14, N.wood);
  q.r(3, 6, 19, 2, N.bark); q.r(4, 6, 17, 1, N.sand); q.r(4, 21, 17, 1, N.bark);
  q.r(6, 10, 12, 10, T.parch); q.r(10, 10, 1, 10, T.goldlo); q.r(14, 10, 1, 10, T.parch2);
  q.r(8, 16, 3, 1, T.forest); q.r(10, 13, 1, 4, T.forest); q.r(10, 13, 5, 1, T.forest); q.r(15, 14, 2, 2, T.ox);
  q.r(7, 9, 1, 2, T.gold); q.r(16, 9, 1, 2, T.gold);
  q.r(16, 19 - lift, 2, 1 + lift, N.wood); q.r(16, 18 - lift, 2, 1, T.cream);
  return { cv, ax: 12, ay: 34 };
}
// The fountain: a round stone basin in 3/4 view, a pillar and a bowl. Water sparkle is drawn live.
export function fountain() {
  const w = 64, h = 60, cx = 32, cy = 34, rx = 29, ry = 18, wall = 8;
  const cv = pix(w, h, (x, y) => {
    const px = x + 0.5, py = y + 0.5;
    const e = ((px - cx) / rx) ** 2 + ((py - cy) / ry) ** 2;
    const ei = ((px - cx) / (rx - 4)) ** 2 + ((py - cy) / (ry - 3)) ** 2;
    const eb = ((px - cx) / rx) ** 2 + ((py - cy - wall) / ry) ** 2;
    // pillar and bowl
    if (Math.abs(px - cx) <= 3 && py >= 14 && py <= cy + 2) return px - cx > 1.5 ? N['stone-lo'] : px - cx < -1.5 ? N['stone-hi'] : N.stone;
    const be = ((px - cx) / 10) ** 2 + ((py - 14) / 3.5) ** 2;
    if (be <= 1) return py < 13 ? mix(T.water, T.cream, 0.3) : be > 0.6 ? N['stone-hi'] : T.water;
    if (py > 14 && py < 18 && Math.abs(px - cx) < 8 - (py - 14) * 1.5) return N['stone-lo'];
    if (Math.abs(px - cx) <= 1 && py >= 5 && py < 11) return py < 7 ? T.gold : T.goldlo;
    if (ei <= 1) return water(x + 300, y);
    if (e <= 1) return py < cy ? N['stone-hi'] : mix(N.stone, N['stone-hi'], 0.4);
    if (eb <= 1 && py > cy) {
      const seg = Math.floor((Math.atan2(py - cy, px - cx) + Math.PI) * 6);
      return (py - cy) > wall + ry * 0.92 ? N['grout'] : seg % 2 ? N.stone : mix(N.stone, N['stone-lo'], 0.4);
    }
    if (e <= 1.12 || (eb <= 1.1 && py > cy)) return N.grout;
    return null;
  });
  return { cv, ax: 32, ay: 59, cx, cy, rx: rx - 4, ry: ry - 3 };
}

// ---------- buildings ----------
// Every building is a sprite of (w x h) tiles plus an optional rise above its footprint. It returns:
//   cv, rise (px above footprint), doors [{tx, w}] in footprint tiles, sign {x, y, w, h} in sprite px,
//   windows [[x, y, w, h]] (glow at evening), smoke [x, y] chimney top.
function ashlar(q, x0, y0, w, h, base = N.stone, rowH = 6) {
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const row = Math.floor(y / rowH), yy = y % rowH, off = row % 2 ? 7 : 0, sx = x + off, id = Math.floor(sx / 14), xx = sx % 14;
    let c;
    if (yy === rowH - 1 || xx === 13) c = N.grout;
    else {
      const k = hash(id, row, 21), b = k < 0.4 ? base : k < 0.75 ? mix(base, N['stone-lo'], 0.3) : mix(base, T.parch2, 0.15);
      c = yy === 0 ? mix(b, N['stone-hi'], 0.5) : yy === rowH - 2 ? mix(b, N['stone-lo'], 0.4) : b;
    }
    q.p(x0 + x, y0 + y, c);
  }
}
function plaster(q, x0, y0, w, h) {
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const n = hash(x0 + x, y0 + y, 31);
    q.p(x0 + x, y0 + y, n < 0.07 ? mix(T.parch2, N.dirt, 0.25) : n > 0.95 ? T.parch : T.parch2);
  }
}
function shingles(q, x0, y0, w, h, base, style = 'eave') {
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const row = Math.floor(y / 4), yy = y % 4, xx = (x + (row % 2) * 3) % 6;
    let v = 0.62 - (y / h) * 0.25;
    if (style === 'gable') v += (x < w / 2 ? 0.12 : -0.14);
    let c = ramp(base, v, x0 + x, y0 + y);
    if (yy === 3) c = mix(base, INK, 0.45);
    else if (xx === 0) c = mix(base, INK, 0.3);
    else if (yy === 0) c = mix(c, T.cream, 0.12);
    q.p(x0 + x, y0 + y, c);
  }
  q.r(x0, y0, w, 2, mix(base, INK, 0.5));
  q.r(x0, y0 + h - 2, w, 2, mix(base, INK, 0.55));
}
function windowAt(q, x, y, w = 10, h = 12, box = true) {
  q.r(x - 1, y - 1, w + 2, h + 2, N['wood-lo']); q.r(x, y, w, h, mix(T.navy, T.steel, 0.25));
  q.r(x, y, w, 2, mix(T.navy, T.steel, 0.5)); q.p(x + 1, y + 2, mix(T.steel, T.cream, 0.4));
  q.r(x + Math.floor(w / 2) - 1 + 1, y, 1, h, N['wood-lo']); q.r(x, y + Math.floor(h / 2), w, 1, N['wood-lo']);
  q.r(x - 2, y + h + 1, w + 4, 2, N.wood);
  if (box) for (let i = 0; i < w + 2; i++) if (hash(x + i, y, 41) < 0.6) q.p(x - 1 + i, y + h, hash(x + i, y, 42) < 0.5 ? T.light : mix(T.fire, T.parch, 0.3));
  return [x, y, w, h];
}
function doorAt(q, x, y, w, h, color = N.wood, dbl = false) {
  q.r(x - 2, y - 2, w + 4, h + 2, N['stone-lo']); q.r(x - 2, y - 2, w + 4, 1, N['stone-hi']);
  q.r(x, y, w, h, color);
  q.p(x, y, N['stone-lo']); q.p(x + w - 1, y, N['stone-lo']);
  for (let i = 2; i < w; i += 3) q.r(x + i, y + 1, 1, h - 1, mix(color, INK, 0.35));
  q.r(x, y + 3, w, 1, mix(T.steel, INK, 0.55)); q.r(x, y + h - 5, w, 1, mix(T.steel, INK, 0.55));
  if (dbl) { q.r(x + Math.floor(w / 2), y, 1, h, INK); q.p(x + Math.floor(w / 2) - 2, y + Math.floor(h / 2), T.gold); q.p(x + Math.floor(w / 2) + 2, y + Math.floor(h / 2), T.gold); }
  else q.p(x + w - 3, y + Math.floor(h / 2), T.gold);
  q.r(x - 3, y + h, w + 6, 2, N['stone-hi']);
}
function timbers(q, x0, y0, w, h, posts) {
  const b = N['wood-lo'];
  q.r(x0, y0, w, 2, b); q.r(x0, y0 + h - 2, w, 2, b);
  for (const px of posts) q.r(x0 + px, y0, 2, h, b);
  // diagonal braces in the first and last bay
  if (posts.length > 1) {
    const a = posts[0] + 2, bb = posts[1];
    for (let i = 0; i < Math.min(bb - a, h - 4); i++) q.p(x0 + a + i, y0 + 2 + i, b);
    const c = posts[posts.length - 2] + 2, d = posts[posts.length - 1];
    for (let i = 0; i < Math.min(d - c, h - 4); i++) q.p(x0 + d - 1 - i, y0 + 2 + i, b);
  }
}
function chimney(q, x, y, h = 14) { ashlar(q, x, y, 8, h, mix(N.stone, T.fire, 0.15), 4); q.r(x - 1, y, 10, 2, N['stone-lo']); q.r(x - 1, y, 10, 1, N['stone-hi']); return [x + 4, y - 1]; }
function signBoard(q, x, y, w, h) {
  q.r(x + 2, y - 3, 1, 3, INK); q.r(x + w - 3, y - 3, 1, 3, INK);
  q.r(x, y, w, h, N['wood-lo']); q.r(x + 1, y + 1, w - 2, h - 2, mix(N['wood-lo'], INK, 0.2)); q.r(x + 1, y + 1, w - 2, 1, T.goldlo); q.r(x + 1, y + h - 2, w - 2, 1, T.goldlo);
  return { x, y, w, h };
}
function banner(q, x, y, w, h, c, emblem) {
  q.r(x - 1, y - 1, w + 2, 1, T.goldlo); q.r(x, y, w, h, c); q.r(x + w - 1, y, 1, h, mix(c, INK, 0.35));
  for (let i = 0; i < w; i++) if (i % 2 === 0) q.p(x + i, y + h, c);
  if (emblem === 'crown') { q.r(x + 2, y + 5, w - 4, 3, T.gold); q.p(x + 2, y + 4, T.gold); q.p(x + Math.floor(w / 2), y + 3, T.gold); q.p(x + w - 3, y + 4, T.gold); }
  if (emblem === 'chevron') { for (let i = 0; i < Math.floor(w / 2) - 1; i++) { q.p(x + 1 + i, y + 8 - i, T.gold); q.p(x + w - 2 - i, y + 8 - i, T.gold); } }
}

export function building(id) {
  const B = BUILD[id];
  const W = B.w * TS, H = B.h * TS, rise = B.rise || 0;
  const cv = canvas(W, H + rise), q = pen(cv.getContext('2d'));
  const out = { cv, rise, w: B.w, h: B.h, windows: [], doors: B.doors, sign: null, smoke: null };
  B.draw(q, W, H + rise, rise, out);
  return out;
}

// Approved Casino exterior B. Keep building('inn') available for historical drafts.
export function cardSaloon() {
  const out = building('inn'), ctx = out.cv.getContext('2d');
  const r = (x, y, w, h, color) => { ctx.fillStyle = color; ctx.fillRect(x, y, w, h); };
  for (let y = 10; y < 58; y++) for (let x = 5; x < 107; x++) r(x, y, 1, 1,
    y % 5 === 0 ? NEW['wood-lo'] : mix(NEW.wood, NEW.sand, hash(x, y, 14) * .35));
  r(4, 8, 104, 4, NEW['wood-lo']); r(24, 2, 64, 6, NEW.wood);
  r(8, 65, 96, 4, NEW['wood-lo']);
  for (let x = 8; x < 108; x += 8) r(x, 57, 2, 10, NEW.wood);
  r(24, 22, 64, 15, NEW['wood-lo']); r(25, 23, 62, 1, T.goldlo); r(25, 35, 62, 1, T.goldlo);
  ctx.font = '10px "Pixelify Sans"'; ctx.fillStyle = T.parch; ctx.textAlign = 'center';
  ctx.fillText('CARD SALOON', 56, 32);
  for (const x of [14, 92]) {
    r(x, 66, 2, 8, NEW['wood-lo']); r(x - 3, 73, 8, 9, T.ink);
    r(x - 2, 74, 6, 6, T.goldlo); r(x - 1, 75, 4, 4, T.light);
    out.windows.push([x - 1, 75, 4, 4]);
  }
  r(53, 14, 6, 7, T.goldlo); r(54, 15, 4, 5, T.parch);
  return out;
}

const BUILD = {
  // Card Shop: timber over stone, striped oxblood awning over a display window of packs, gable roof.
  shop: { w: 7, h: 7, doors: [{ tx: 5, w: 1 }], draw(q, W, H, rise, o) {
    const wallY = 52;
    shingles(q, 2, 4, W - 4, wallY - 4, T.ox, 'gable');
    o.smoke = chimney(q, 18, 6, 12);
    plaster(q, 4, wallY, W - 8, H - wallY - 10); ashlar(q, 4, H - 12, W - 8, 12);
    // front gable
    for (let y = 0; y < 22; y++) { const hw = Math.floor((y / 22) * 40); plaster(q, W / 2 - hw, wallY - 22 + y, hw * 2, 1); q.p(W / 2 - hw - 1, wallY - 22 + y, N['wood-lo']); q.p(W / 2 + hw, wallY - 22 + y, N['wood-lo']); }
    q.r(W / 2 - 1, wallY - 20, 2, 20, N['wood-lo']);
    o.windows.push(windowAt(q, W / 2 - 4, wallY - 14, 8, 8, false));
    timbers(q, 4, wallY, W - 8, H - wallY - 10, [0, 50, W - 10]);
    q.r(2, wallY - 2, W - 4, 3, mix(T.ox, INK, 0.5));
    // display window with packs
    const dx = 10, dy = wallY + 14;
    q.r(dx - 1, dy - 1, 38, 22, N['wood-lo']); q.r(dx, dy, 36, 20, mix(T.navy, T.steel, 0.2));
    const civ = [T.light, T.water, T.darkness, T.fire, T.nature, T.ox];
    for (let i = 0; i < 6; i++) { q.r(dx + 2 + i * 6, dy + 8, 4, 10, civ[i]); q.r(dx + 2 + i * 6, dy + 8, 4, 2, T.gold); }
    q.r(dx, dy + 18, 36, 2, N.wood);
    o.windows.push([dx, dy, 36, 8]);
    // awning
    for (let y = 0; y < 8; y++) for (let x = 0; x < 44; x++) q.p(dx - 4 + x, dy - 10 + y, Math.floor(x / 4) % 2 ? T.parch : T.ox);
    for (let x = 0; x < 44; x += 4) { q.r(dx - 4 + x, dy - 2, 2, 1, T.ox); }
    q.r(dx - 4, dy - 10, 44, 1, mix(T.ox, INK, 0.4));
    doorAt(q, 82, wallY + 18, 14, H - wallY - 20, T.ox);
    o.sign = signBoard(q, 56, wallY + 4, 22, 12);
    o.windows.push(windowAt(q, 58, wallY + 22, 8, 10));
  } },
  // Workshop: stone ground floor, timber loft, navy slate roof, big chimney, crates outside.
  workshop: { w: 7, h: 7, rise: 10, doors: [{ tx: 2, w: 1 }], draw(q, W, H, rise, o) {
    const wallY = 54 + rise;
    shingles(q, 2, rise + 4, W - 4, wallY - rise - 4, N.slate);
    o.smoke = chimney(q, 80, 2, rise + 18);
    plaster(q, 4, wallY, W - 8, 18); timbers(q, 4, wallY, W - 8, 18, [0, 30, 66, W - 10]);
    o.windows.push(windowAt(q, 14, wallY + 4, 10, 8, false)); o.windows.push(windowAt(q, 78, wallY + 4, 10, 8, false));
    ashlar(q, 4, wallY + 18, W - 8, H - wallY - 18);
    q.r(2, wallY - 2, W - 4, 3, mix(N.slate, INK, 0.5));
    doorAt(q, 34, wallY + 22, 16, H - wallY - 24, mix(N.wood, T.ox2, 0.3), true);
    o.windows.push(windowAt(q, 64, wallY + 26, 12, 12, false));
    o.sign = signBoard(q, 56, wallY + 19, 30, 8);
    // gear on the sign bracket wall
    q.r(88, wallY + 28, 8, 8, mix(T.steel, INK, 0.4)); q.r(90, wallY + 30, 4, 4, N['stone-lo']);
  } },
  // Duel Hall: a stone guild hall with two towers, oxblood and navy banners and a double door.
  duel: { w: 7, h: 7, rise: 26, doors: [{ tx: 3, w: 1 }], draw(q, W, H, rise, o) {
    const wallY = 48 + rise;
    shingles(q, 18, rise + 8, W - 36, wallY - rise - 8, T.ox);
    ashlar(q, 4, wallY, W - 8, H - wallY);
    for (const tx of [0, W - 24]) {
      ashlar(q, tx + 2, rise + 14, 20, H - rise - 14, mix(N.stone, N['stone-lo'], 0.15));
      for (let y = 0; y < 22; y++) { const hw = Math.ceil((y / 22) * 12); for (let x = -hw; x < hw; x++) q.p(tx + 12 + x, rise - 8 + y, ramp(N.slate, x < 0 ? 0.75 : 0.4, tx + x, y)); }
      q.r(tx, rise + 13, 24, 2, N['stone-lo']); q.p(tx + 12, rise - 10, T.gold); q.p(tx + 12, rise - 9, T.gold);
      o.windows.push(windowAt(q, tx + 9, rise + 22, 6, 10, false));
    }
    q.r(4, wallY - 2, W - 8, 2, mix(N.stone, INK, 0.4));
    for (let x = 22; x < W - 22; x += 6) q.r(x, wallY - 5, 4, 3, N.stone);
    banner(q, 26, wallY + 6, 10, 18, T.ox, 'crown'); banner(q, W - 36, wallY + 6, 10, 18, T.navy, 'chevron');
    doorAt(q, 44, wallY + 16, 24, H - wallY - 18, mix(N.wood, T.ox, 0.25), true);
    q.r(42, wallY + 12, 28, 2, T.goldlo);
    o.sign = signBoard(q, 40, wallY + 2, 32, 9);
  } },
  // Colosseum: a stone arena, two tiers of arches, the sand floor seen over the near wall, flags.
  colosseum: { w: 12, h: 9, rise: 14, doors: [{ tx: 5, w: 2 }], draw(q, W, H, rise, o) {
    const cx = W / 2, top = rise + 8;
    // far tier (inner face) and sand
    for (let y = top; y < H; y++) for (let x = 0; x < W; x++) {
      const e = ((x - cx) / (W / 2 - 2)) ** 2 + ((y - top - 50) / 50) ** 2;
      if (e > 1) continue;
      const ei = ((x - cx) / (W / 2 - 26)) ** 2 + ((y - top - 56) / 34) ** 2;
      if (ei <= 1) q.p(x, y, hash(x, y, 51) < 0.1 ? N.dirt : N.sand);
      else {
        const tier = Math.floor((y - top) / 7);
        q.p(x, y, (y - top) % 7 === 0 ? N['stone-lo'] : tier % 2 ? N.stone : mix(N.stone, T.parch2, 0.2));
      }
    }
    // the near wall: two tiers of arches
    const wy = top + 60, wh = H - wy;
    ashlar(q, 6, wy, W - 12, wh, N.stone, 8);
    q.r(6, wy, W - 12, 3, N['stone-hi']); q.r(6, wy + 30, W - 12, 3, mix(N.stone, N['stone-hi'], 0.5));
    for (let i = 0; i < 9; i++) {
      const ax = 14 + i * 19;
      for (const [ay, ah] of [[wy + 8, 18], [wy + 38, 22]]) {
        if (ay === wy + 38 && (i === 4)) continue;
        q.r(ax, ay + 3, 10, ah - 3, mix(INK, N['stone-lo'], 0.25)); q.r(ax + 1, ay + 1, 8, 2, mix(INK, N['stone-lo'], 0.25)); q.r(ax + 3, ay, 4, 1, mix(INK, N['stone-lo'], 0.25));
        if (ay === wy + 8) o.windows.push([ax + 2, ay + 5, 6, 6]);
      }
    }
    for (let x = 6; x < W - 6; x += 8) q.r(x, wy - 4, 5, 4, N.stone);
    // the great gate
    q.r(cx - 16, wy + 30, 32, wh - 30, N['stone-lo']); q.r(cx - 13, wy + 34, 26, wh - 34, N['wood-lo']);
    for (let x = cx - 12; x < cx + 13; x += 4) q.r(x, wy + 35, 1, wh - 35, mix(T.steel, INK, 0.5));
    q.r(cx - 13, wy + 44, 26, 1, mix(T.steel, INK, 0.5));
    // flags
    for (const fx of [16, cx - 1, W - 18]) { q.r(fx, rise - 12, 1, 22, INK); for (let y = 0; y < 8; y++) q.r(fx + 1, rise - 12 + y, 10 - Math.abs(y - 4), 1, fx === cx - 1 ? T.ox : T.navy); }
    o.sign = signBoard(q, cx - 22, wy + 18, 44, 10);
  } },
  // Hall of Legends: a temple front with columns, a gold pediment and bronze doors.
  hall: { w: 7, h: 7, rise: 6, doors: [{ tx: 3, w: 1 }], draw(q, W, H, rise, o) {
    shingles(q, 6, rise + 2, W - 12, 30, N.slate);
    const py = rise + 28;
    for (let y = 0; y < 18; y++) { const hw = Math.floor((y / 18) * (W / 2 - 4)); for (let x = -hw; x < hw; x++) q.p(W / 2 + x, py + y, y === 17 ? N['stone-lo'] : Math.abs(x) >= hw - 2 ? N['stone-hi'] : T.parch2); }
    for (let x = -6; x <= 6; x++) q.p(W / 2 + x, py + 12, T.gold); q.r(W / 2 - 2, py + 8, 4, 4, T.gold); q.p(W / 2, py + 6, T.gold);
    q.r(4, py + 18, W - 8, 11, N['stone-hi']); q.r(4, py + 28, W - 8, 1, N['stone-lo']);
    const cy = py + 29, ch = H - cy - 10;
    q.r(6, cy, W - 12, ch, mix(N['stone-lo'], INK, 0.3));
    for (let i = 0; i < 6; i++) {
      const x = 8 + i * 17; if (i === 3) continue;
      q.r(x, cy, 8, ch, T.parch2); q.r(x, cy, 2, ch, T.parch); q.r(x + 6, cy, 2, ch, mix(T.parch2, N['stone-lo'], 0.5)); q.r(x - 1, cy, 10, 2, N['stone-hi']); q.r(x - 1, cy + ch - 2, 10, 2, N['stone-hi']);
      if (i < 5) o.windows.push([x + 10, cy + 6, 5, 8]);
    }
    q.r(W / 2 - 9, cy + 4, 18, ch - 4, mix(T.goldlo, N['wood-lo'], 0.3)); q.r(W / 2, cy + 4, 1, ch - 4, INK); q.r(W / 2 - 9, cy + 4, 18, 1, T.gold);
    q.p(W / 2 - 3, cy + 14, T.gold); q.p(W / 2 + 3, cy + 14, T.gold);
    for (let i = 0; i < 3; i++) q.r(4 + i * 2, H - 10 + i * 3, W - 8 - i * 4, 3, i % 2 ? N.stone : N['stone-hi']);
    o.sign = { x: W / 2 - 22, y: py + 18, w: 44, h: 10, plaque: true };
  } },
  // Inn: two storeys of timber, a deep oxblood gable roof, flower boxes, a lantern and a hanging sign.
  inn: { w: 7, h: 7, rise: 12, doors: [{ tx: 3, w: 1 }], draw(q, W, H, rise, o) {
    const wallY = 40 + rise;
    shingles(q, 2, rise + 2, W - 4, wallY - rise - 2, T.ox2, 'gable');
    o.smoke = chimney(q, 14, 0, rise + 10);
    plaster(q, 4, wallY, W - 8, H - wallY - 10);
    for (let y = 0; y < 26; y++) { const hw = Math.floor((y / 26) * 46); plaster(q, W / 2 - hw, wallY - 26 + y, hw * 2, 1); q.p(W / 2 - hw - 1, wallY - 26 + y, N['wood-lo']); q.p(W / 2 + hw, wallY - 26 + y, N['wood-lo']); }
    o.windows.push(windowAt(q, W / 2 - 5, wallY - 16, 10, 10, false));
    timbers(q, 4, wallY, W - 8, 30, [0, 34, 66, W - 10]);
    q.r(4, wallY + 30, W - 8, 3, N['wood-lo']);
    o.windows.push(windowAt(q, 14, wallY + 8, 12, 12)); o.windows.push(windowAt(q, 82, wallY + 8, 12, 12)); o.windows.push(windowAt(q, 48, wallY + 8, 12, 12));
    ashlar(q, 4, H - 10, W - 8, 10);
    doorAt(q, 49, wallY + 38, 14, H - wallY - 40, N.wood);
    o.windows.push(windowAt(q, 16, wallY + 40, 12, 10)); o.windows.push(windowAt(q, 82, wallY + 40, 12, 10));
    q.r(68, wallY + 40, 2, 8, INK); q.r(67, wallY + 46, 4, 5, T.goldlo); q.r(68, wallY + 47, 2, 3, T.light); o.windows.push([68, wallY + 47, 2, 3]);
    o.sign = signBoard(q, 32, wallY + 34, 14, 10);
  } }
};

// A short row of house fronts for the street strip on avatars.html (w px wide, 40 px tall).
export function streetFronts(w) {
  const cv = canvas(w, 44), q = pen(cv.getContext('2d'));
  let x = 0, i = 0;
  const roofs = [T.ox, N.slate, T.ox2, mix(T.forest, N.slate, 0.4)];
  while (x < w) {
    const bw = 44 + Math.floor(hash(i, 3, 61) * 28), roof = roofs[i % roofs.length];
    shingles(q, x, 0, bw, 14, roof);
    if (i % 2) { ashlar(q, x, 14, bw, 30); } else { plaster(q, x, 14, bw, 30); timbers(q, x, 14, bw, 30, [0, bw - 2]); }
    windowAt(q, x + 8, 20, 8, 9);
    if (bw > 56) windowAt(q, x + bw - 18, 20, 8, 9);
    doorAt(q, x + Math.floor(bw / 2) - 2, 26, 9, 16, i % 3 ? N.wood : T.ox);
    x += bw; i++;
  }
  return cv;
}

// Harbour and bins, copied from the approved 2026-10-26 draft.
function sprite(w, h) {
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
  const ctx = cv.getContext('2d'); ctx.imageSmoothingEnabled = false;
  const r = (x, y, width, height, color) => { ctx.fillStyle = color; ctx.fillRect(x, y, width, height); };
  return { cv, ctx, r };
}

export function bollard() {
  const { cv, r } = sprite(12, 18);
  r(2, 8, 8, 8, NEW['wood-lo']); r(3, 7, 6, 7, NEW.wood); r(1, 4, 10, 4, NEW['stone-lo']);
  r(2, 3, 8, 2, NEW['stone-hi']); r(2, 10, 8, 2, NEW.sand);
  return { cv, ax: 6, ay: 16 };
}

export function harbourHut() {
  const { cv, r } = sprite(64, 64);
  // Shingle rows, textured plaster, timber braces and ashlar match the building helpers.
  for (let y = 4; y < 30; y++) for (let x = 2; x < 62; x++) {
    const seam = y % 4 === 3 || (x + Math.floor(y / 4) % 2 * 3) % 6 === 0;
    r(x, y, 1, 1, seam ? mix(NEW.slate, T.ink, 0.45) : mix(NEW.slate, T.parch2, 0.12 + hash(x, y, 81) * 0.1));
  }
  for (let y = 30; y < 58; y++) for (let x = 4; x < 60; x++) r(x, y, 1, 1, hash(x, y, 31) < 0.07 ? mix(T.parch2, NEW.dirt, 0.25) : T.parch2);
  r(2, 28, 60, 3, NEW['wood-lo']); r(4, 30, 2, 30, NEW['wood-lo']); r(58, 30, 2, 30, NEW['wood-lo']);
  r(4, 44, 56, 2, NEW['wood-lo']); r(30, 30, 2, 30, NEW['wood-lo']);
  for (let i = 0; i < 10; i++) { r(6 + i, 32 + i, 1, 1, NEW['wood-lo']); r(57 - i, 32 + i, 1, 1, NEW['wood-lo']); }
  for (let y = 58; y < 64; y++) for (let x = 4; x < 60; x++) r(x, y, 1, 1, y % 4 === 3 || (x + (y < 60 ? 7 : 0)) % 14 === 13 ? NEW.grout : y % 4 === 0 ? NEW['stone-hi'] : NEW.stone);
  r(34, 44, 16, 18, NEW['stone-lo']); r(36, 46, 12, 16, NEW.wood);
  for (let x = 38; x < 48; x += 3) r(x, 46, 1, 16, NEW['wood-lo']);
  r(36, 49, 12, 1, NEW['stone-lo']); r(36, 58, 12, 1, NEW['stone-lo']); r(45, 53, 1, 1, T.gold);
  r(33, 62, 18, 2, NEW['stone-hi']);
  r(11, 46, 14, 12, NEW['wood-lo']); r(12, 47, 12, 10, mix(T.navy, T.water, 0.4));
  r(12, 47, 12, 2, mix(T.water, T.parch, 0.4)); r(18, 47, 1, 10, NEW['wood-lo']); r(12, 52, 12, 1, NEW['wood-lo']);
  r(20, 32, 26, 10, NEW['wood-lo']); r(21, 33, 24, 1, T.goldlo); r(21, 40, 24, 1, T.goldlo);
  return { id: 'harbour', x: 17, y: 44, cv, w: 4, h: 3, rise: 16, front: [19, 47], windows: [[12, 47, 12, 10]], doors: [{ tx: 2, w: 1 }], sign: { x: 20, y: 32, w: 26, h: 10 }, info: { en: 'Harbour', jp: '港', ds: 'One shipment each day. Find the sealed crate on the pier.', opens: [['Shipment ledger', '入港記録', 'shipment']] } };
}

export function boat() {
  const { cv, r } = sprite(80, 46);
  for (let y = 12; y < 38; y++) {
    const inset = y < 20 ? 20 - y : y > 31 ? (y - 31) * 2 : 0;
    r(4 + inset, y, 70 - inset * 2, 1, y < 16 || y > 33 ? NEW['wood-lo'] : NEW.wood);
    if (y > 17 && y < 31) r(9 + inset, y, 60 - inset * 2, 1, y % 5 === 0 ? NEW.bark : mix(NEW.wood, NEW.sand, 0.35));
  }
  r(25, 17, 4, 15, NEW['wood-lo']); r(53, 17, 4, 15, NEW['wood-lo']);
  r(24, 17, 6, 2, NEW.sand); r(52, 17, 6, 2, NEW.sand);
  r(37, 2, 2, 28, NEW['wood-lo']); r(38, 3, 18, 4, T.parch2); r(38, 7, 16, 3, T.parch);
  r(39, 10, 16, 2, NEW.sand); r(10, 37, 56, 2, mix(NEW['water-deep'], T.ink, 0.3));
  return { cv, ax: 40, ay: 40 };
}

export function binSprite(used = false, lid = 0) {
  const { cv, r } = sprite(16, 22);
  const body = used ? mix(NEW.wood, NEW['wood-lo'], 0.55) : NEW.wood;
  r(3, 7, 10, 14, NEW['wood-lo']); r(4, 8, 8, 12, body);
  r(5, 9, 1, 10, mix(body, NEW.sand, 0.3)); r(9, 9, 1, 10, NEW['wood-lo']);
  r(3, 10, 10, 2, used ? NEW['stone-lo'] : NEW.stone); r(3, 17, 10, 2, NEW['stone-lo']);
  r(2 + lid, 5, 12, 3, NEW['wood-lo']); r(3 + lid, 4, 10, 2, used ? NEW['stone-lo'] : NEW['stone-hi']);
  r(6 + lid, 2, 4, 2, NEW['wood-lo']); r(7 + lid, 2, 2, 1, NEW.stone);
  return { cv, ax: 8, ay: 21 };
}
