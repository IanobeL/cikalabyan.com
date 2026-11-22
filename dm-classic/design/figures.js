// The 16 seated opponent figures, copied unchanged from design/characters.html (approved 2026-10-19) so the
// shop and mode drafts can seat them. Only addition: render(..., { clear: true }) leaves the back wall transparent,
// and noTable() drops the felt table so a figure can stand behind a shop counter. Draft helper, not game code.
// ---------- palette tokens (DESIGN-GUIDELINE.md §3) and mixes of them ----------
const T = { ink: '#2A2119', parch: '#E6D9BC', parch2: '#D8C7A2', ox: '#6B2B2B', ox2: '#4A1C1C', navy: '#24324A', forest: '#2F4A3A', cream: '#F3E9CF', gold: '#C9A45A', goldlo: '#8C6E35', steel: '#7F97A8', light: '#D6C68C', water: '#5D7E95', darkness: '#4B4050', fire: '#9C4C3A', nature: '#5E7A46' };
const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const hex = (c) => '#' + c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');
const mix = (a, b, k) => { const x = rgb(a), y = rgb(b); return hex(x.map((v, i) => v + (y[i] - v) * k)); };
const SKIN = mix(T.parch, T.fire, 0.22), TAN = mix(T.parch2, T.fire, 0.38), PALE = mix(T.parch, T.steel, 0.28);
const WALL = mix(T.forest, T.ink, 0.35), FELT = T.forest, WOOD = mix(T.ox2, T.goldlo, 0.35);

// ---------- per-pixel renderer: one hanging lamp, Bayer dither into 5-step ramps ----------
const PW = 64, PH = 80;
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
const L = (() => { const v = [-0.25, -0.85, 0.55], n = Math.hypot(...v); return v.map((x) => x / n); })();
const rampCache = new Map();
function ramp(base) {
  if (!rampCache.has(base)) rampCache.set(base, [mix(base, T.ink, 0.85), mix(base, T.ink, 0.58), mix(base, T.ink, 0.28), base, mix(base, T.cream, 0.42)].map(rgb));
  return rampCache.get(base);
}
const E = (cx, cy, rx, ry, m, o = {}) => ({ t: 'e', cx, cy, rx, ry, m, ...o });
const R = (x, y, w, h, m, o = {}) => ({ t: 'r', x, y, w, h, m, ...o });
const P = (pts, m, o = {}) => ({ t: 'p', pts, m, ...o });
function inside(p, x, y) {
  if (p.t === 'e') { const a = (x - p.cx) / p.rx, b = (y - p.cy) / p.ry; return a * a + b * b <= 1; }
  if (p.t === 'r') return x >= p.x && x < p.x + p.w && y >= p.y && y < p.y + p.h;
  let c = false;
  for (let i = 0, j = p.pts.length - 1; i < p.pts.length; j = i++) {
    const [xi, yi] = p.pts[i], [xj, yj] = p.pts[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}
function normal(p, x, y) {
  let n = [0, -0.15, 1];
  if (p.t === 'e') { const a = (x - p.cx) / p.rx, b = (y - p.cy) / p.ry; n = [a, b, Math.sqrt(Math.max(0, 1 - a * a - b * b))]; }
  else if (p.round) { const a = ((x - p.x) / p.w) * 2 - 1; n = [a, -0.1, Math.sqrt(Math.max(0, 1 - a * a))]; }
  if (p.flat) n = [n[0] * 0.3, n[1] * 0.3, 1];
  const k = Math.hypot(...n) || 1;
  return n.map((v) => v / k);
}
function lamp(x, y, power) { const d = Math.hypot(x - 32, (y - 8) * 1.1); return power / (1 + (d * d) / 2100); }
function render(canvas, prims, power = 1, opt = {}) {
  const ctx = canvas.getContext('2d'), img = ctx.createImageData(PW, PH), a = img.data;
  for (let y = 0; y < PH; y++) for (let x = 0; x < PW; x++) {
    const px = x + 0.5, py = y + 0.5;
    let p = null;
    for (let i = prims.length - 1; i >= 0; i--) if (inside(prims[i], px, py)) { p = prims[i]; break; }
    if (!p && opt.clear) { a[(y * PW + x) * 4 + 3] = 0; continue; }
    let base, v;
    if (!p) {
      // Tiled back wall: a cone of lamp light, grout lines every 8 px.
      base = WALL;
      const cone = Math.max(0, 1 - Math.abs(px - 32) / (14 + py * 0.6)) ** 2;
      v = (0.1 + lamp(px, py, power) * 0.55 + cone * 0.16 * power) * (x % 8 === 0 || y % 8 === 0 ? 0.6 : 1);
    } else if (p.emit) { base = p.m; v = 0.9 + 0.1 * power; }
    else {
      base = p.m;
      const n = normal(p, px, py), diff = Math.max(0, n[0] * L[0] + n[1] * L[1] + n[2] * L[2]);
      v = (0.08 + 0.92 * diff) * lamp(px, py, power) * (p.lit ?? 1);
      if (p.pat === 'mail' && (x + y) % 2) v *= 0.8;
      if (p.pat === 'check' && ((x >> 1) + (y >> 1)) % 2) v *= 0.75;
    }
    const r = ramp(base), t = v * 4 + (BAYER[(y % 4) * 4 + (x % 4)] / 16 - 0.5) * 0.65;
    const c = r[Math.max(0, Math.min(4, Math.round(t)))], o = (y * PW + x) * 4;
    a[o] = c[0]; a[o + 1] = c[1]; a[o + 2] = c[2]; a[o + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
}

// ---------- shared set pieces ----------
const torso = (m, o) => P([[8, 80], [12, 53], [20, 46], [28, 43], [36, 43], [44, 46], [52, 53], [56, 80]], m, o);
const neck = (m) => R(28, 37, 8, 8, m, { round: true });
const table = () => [R(0, 66, 64, 14, FELT, { lit: 1.5, flat: true }), R(0, 65, 64, 2, WOOD, { lit: 1.4 })];
const cardOnTable = (x, y, m = T.ox) => [R(x - 1, y - 1, 9, 6, T.gold, { lit: 1.3, flat: true }), R(x, y, 7, 4, m, { lit: 1.3, flat: true })];
const hands = (m, xs = [24, 40]) => xs.map((x) => E(x, 67, 4, 2.6, m, { lit: 1.3 }));
const lampRig = () => [R(31, 0, 2, 2, T.ink), P([[25, 2], [39, 2], [42, 6], [22, 6]], T.goldlo, { lit: 1.2 }), E(32, 6.5, 3, 1.2, T.cream, { emit: true })];
const scene = (...parts) => parts.flat();

// ---------- the sixteen ----------
const FIG = {
  // INTJ: gaunt, high navy collar, a monocle that catches the lamp.
  INTJ: () => scene(torso(T.navy), P([[21, 46], [27, 34], [29, 44]], mix(T.navy, T.steel, 0.25)), P([[43, 46], [37, 34], [35, 44]], mix(T.navy, T.steel, 0.25)), neck(PALE),
    E(32, 29, 8.5, 11, PALE), P([[23, 26], [24, 19], [32, 16], [40, 19], [41, 26], [38, 21], [26, 21]], mix(T.ink, T.navy, 0.4)),
    R(27, 29, 3, 1, T.ink), R(34, 29, 3, 1, T.ink), E(35.5, 29.5, 2.6, 2.6, T.gold), E(35.5, 29.5, 1.5, 1.5, T.cream, { emit: true }),
    R(30, 36, 5, 1, mix(T.ink, T.ox, 0.3)), table(), hands(PALE, [27, 37]), P([[30, 62], [34, 62], [32, 58]], PALE, { lit: 1.2 }), cardOnTable(46, 70, T.navy), lampRig()),
  // INTP: a hood with nothing inside but two pin lights and a row of teeth. A candle on the table.
  INTP: () => scene(torso(T.darkness), E(32, 28, 13, 15, T.darkness), E(32, 31, 8, 10, T.ink, { lit: 0.15 }),
    R(28, 30, 2, 1, T.gold, { emit: true }), R(34, 30, 2, 1, T.gold, { emit: true }), R(29, 37, 6, 1, T.parch2, { lit: 0.6 }),
    table(), hands(mix(PALE, T.darkness, 0.3)), R(48, 58, 3, 8, T.parch, { round: true, lit: 1.2 }), E(49.5, 56, 1.3, 2.2, T.gold, { emit: true }), E(49.5, 55.6, 0.6, 1, T.cream, { emit: true }),
    E(14, 64, 3.2, 2.6, T.parch2, { lit: 1.2 }), R(12, 64, 1, 1, T.ink), R(15, 64, 1, 1, T.ink), lampRig()),
  // ENTJ: crown, fur-collared oxblood cape, hands planted wide.
  ENTJ: () => scene(torso(T.ox), E(18, 47, 8, 4, T.parch2), E(46, 47, 8, 4, T.parch2), E(32, 45, 7, 3, T.parch2), neck(SKIN),
    E(32, 30, 9, 11, SKIN), P([[23, 21], [23, 13], [26, 17], [29, 11], [32, 16], [35, 11], [38, 17], [41, 13], [41, 21]], T.gold, { lit: 1.2 }),
    E(29, 17, 0.9, 0.9, T.fire, { emit: true }), E(35, 17, 0.9, 0.9, T.fire, { emit: true }),
    R(26, 26, 12, 1, mix(T.ink, T.ox, 0.3)), R(27, 28, 3, 1, T.ink), R(34, 28, 3, 1, T.ink), E(32, 38, 6, 4, mix(T.ink, T.ox, 0.25)),
    table(), hands(SKIN, [17, 47]), cardOnTable(28, 70), cardOnTable(37, 70), lampRig()),
  // ENTP: goggles up, wild hair, a grin with too many teeth.
  ENTP: () => scene(torso(mix(T.fire, T.ink, 0.4)), P([[30, 44], [56, 50], [60, 58], [40, 50]], T.fire), neck(SKIN),
    E(32, 33, 8, 9, SKIN), P([[23, 31], [22, 24], [25, 26], [24, 19], [29, 23], [30, 17], [34, 22], [37, 17], [38, 23], [42, 20], [41, 26], [43, 25], [41, 31]], mix(T.fire, T.ox, 0.5)),
    R(23, 26, 18, 3, T.ink), E(28, 27, 2.6, 2.2, T.steel), E(36, 27, 2.6, 2.2, T.steel), R(27, 26, 1, 1, T.cream, { emit: true }),
    E(28.5, 33, 1.3, 1.6, T.ink), E(35.5, 33, 1.3, 1.6, T.ink), R(28, 32, 1, 1, T.cream, { emit: true }), R(35, 32, 1, 1, T.cream, { emit: true }),
    R(27, 37, 10, 2, T.parch, { lit: 1.2 }), R(29, 37, 1, 2, T.ink), R(31, 37, 1, 2, T.ink), R(33, 37, 1, 2, T.ink), R(35, 37, 1, 2, T.ink),
    table(), hands(SKIN, [22, 44]), cardOnTable(40, 70, T.fire), lampRig()),
  // INFJ: a blank porcelain mask with one eye open and one painted tear, cards fanned in long fingers.
  INFJ: () => scene(torso(mix(T.darkness, T.ink, 0.5)), E(32, 27, 12, 14, mix(T.darkness, T.ink, 0.45)), E(32, 30, 8, 10.5, T.parch, { flat: true }),
    R(34, 28, 3, 1, T.ink), R(28, 28, 3, 1, mix(T.parch2, T.ink, 0.4)), R(29, 30, 1, 4, T.ox), R(31, 37, 3, 1, mix(T.parch2, T.ink, 0.5)),
    table(), P([[38, 66], [42, 54], [47, 55], [44, 67]], T.gold, { lit: 1.2 }), P([[39, 65], [42.5, 55], [46, 56], [43.5, 66]], T.ox, { lit: 1.2 }),
    P([[42, 66], [49, 56], [53, 59], [46, 68]], T.gold, { lit: 1.2 }), P([[43, 66], [49.3, 57], [52, 59.3], [45.8, 67]], T.ox, { lit: 1.2 }),
    E(42, 67, 4, 2.4, PALE, { lit: 1.2 }), E(20, 67, 4, 2.4, PALE, { lit: 1.2 }), lampRig()),
  // INFP: veiled, eyes closed, hands together in prayer, a small light pendant.
  INFP: () => scene(torso(mix(T.parch2, T.ink, 0.35)), P([[18, 52], [20, 22], [32, 14], [44, 22], [46, 52]], T.parch, { lit: 0.9 }), neck(SKIN),
    E(32, 30, 8, 10, SKIN), P([[24, 27], [25, 20], [32, 18], [39, 20], [40, 27], [36, 22], [28, 22]], mix(T.parch2, T.ox, 0.45)),
    R(27, 30, 3, 1, T.ink), R(34, 30, 3, 1, T.ink), R(30, 36, 4, 1, mix(T.fire, T.ink, 0.3)),
    E(32, 50, 1.8, 1.8, T.light, { emit: true }), table(), E(32, 61, 4, 6, SKIN, { lit: 1.2 }), R(32, 56, 1, 10, mix(SKIN, T.ink, 0.4)),
    ...[24, 27, 37, 40].map((x) => E(x, 66, 0.9, 0.9, T.gold, { lit: 1.3 })), lampRig()),
  // ENFJ: spiked red hair, a headband with trailing tails, mouth open mid-shout, fist on the table.
  ENFJ: () => scene(torso(T.ox), P([[26, 44], [32, 56], [38, 44]], T.parch, { lit: 1.1 }), neck(SKIN),
    E(32, 30, 8.5, 10.5, SKIN), P([[22, 26], [21, 15], [26, 19], [27, 10], [31, 17], [34, 9], [36, 17], [41, 11], [40, 19], [44, 16], [42, 26]], T.fire),
    R(23, 22, 18, 2, T.ox2), P([[41, 22], [50, 26], [49, 28], [41, 24]], T.ox2),
    P([[26, 26], [30, 27], [30, 28], [26, 27]], T.ink), P([[38, 26], [34, 27], [34, 28], [38, 27]], T.ink),
    R(27, 29, 2, 2, T.ink), R(35, 29, 2, 2, T.ink), R(27, 29, 1, 1, T.cream, { emit: true }), R(35, 29, 1, 1, T.cream, { emit: true }),
    R(29, 36, 6, 3, T.ox2), R(29, 36, 6, 1, T.parch), table(), E(42, 66, 4.5, 3.2, SKIN, { lit: 1.3 }), E(21, 67, 4, 2.4, SKIN, { lit: 1.2 }), cardOnTable(28, 71, T.fire), lampRig()),
  // ENFP: a small kid, cap on backwards, big round eyes, holding up their best card.
  ENFP: () => scene(P([[10, 80], [14, 58], [24, 51], [40, 51], [50, 58], [54, 80]], mix(T.nature, T.parch2, 0.3)), neck(SKIN),
    E(32, 39, 8.5, 9, SKIN), E(32, 32, 9, 5, T.navy), R(19, 31, 6, 2, T.navy),
    E(28.5, 39, 1.7, 2.1, T.ink), E(35.5, 39, 1.7, 2.1, T.ink), R(28, 38, 1, 1, T.cream, { emit: true }), R(35, 38, 1, 1, T.cream, { emit: true }),
    R(30, 44, 5, 1, T.ink), R(32, 44, 1, 1, T.parch), table(),
    R(42, 49, 10, 14, T.fire, { lit: 1.3, flat: true }), R(43, 50, 8, 12, T.parch, { lit: 1.3, flat: true }), R(44, 52, 6, 5, mix(T.fire, T.ink, 0.3), { lit: 1.3 }),
    E(45, 62, 3, 2.4, SKIN, { lit: 1.3 }), E(20, 67, 3.5, 2.2, SKIN, { lit: 1.2 }), lampRig()),
  // ISTJ: an old general under a nose-guard helm, eyepatch, a beard like a waterfall.
  ISTJ: () => scene(torso(mix(T.steel, T.ink, 0.45), { pat: 'mail' }), E(15, 50, 7.5, 5, T.steel), E(49, 50, 7.5, 5, T.steel), neck(SKIN),
    E(32, 30, 8.5, 10.5, SKIN), E(32, 23, 10, 8, T.steel), R(22, 23, 20, 2, mix(T.steel, T.ink, 0.3)), R(31, 23, 2, 9, T.steel),
    R(26, 28, 4, 2, T.ink), P([[24, 24], [26, 28], [27, 28], [25, 24]], T.ink), R(35, 29, 2, 1, T.ink),
    P([[24, 33], [40, 33], [38, 44], [32, 49], [26, 44]], mix(T.parch2, T.steel, 0.45)), R(29, 35, 6, 1, mix(T.ink, T.steel, 0.3)),
    table(), hands(mix(SKIN, T.steel, 0.2)), cardOnTable(12, 70), cardOnTable(46, 70), lampRig()),
  // ISFJ: a great helm with a faint glow in the visor slit, a tall shield raised before the table.
  ISFJ: () => scene(torso(mix(T.steel, T.ink, 0.35), { pat: 'mail' }), E(16, 50, 7, 5, T.steel), E(48, 50, 7, 5, T.steel),
    R(23, 18, 18, 23, T.steel, { round: true }), E(32, 18, 9, 4, T.steel), R(25, 28, 14, 1, T.ink), R(29, 28, 1, 1, T.gold, { emit: true, lit: 0.5 }), R(35, 28, 1, 1, T.gold, { emit: true }),
    ...[33, 35].map((y) => R(30, y, 1, 1, T.ink)), ...[33, 35].map((y) => R(33, y, 1, 1, T.ink)), table(),
    P([[17, 49], [47, 49], [47, 63], [32, 76], [17, 63]], T.gold, { lit: 1.2 }), P([[19, 51], [45, 51], [45, 62], [32, 73], [19, 62]], T.light, { lit: 1.2 }),
    R(31, 53, 2, 16, T.ox, { lit: 1.2 }), R(24, 58, 16, 2, T.ox, { lit: 1.2 }), lampRig()),
  // ESTJ (new): the strict master. Bald, heavy moustache, brass buttons, a gavel within reach.
  ESTJ: () => scene(torso(T.navy), R(13, 49, 9, 2, T.gold), R(42, 49, 9, 2, T.gold), ...[50, 55, 60].map((y) => E(32, y, 1, 1, T.gold, { lit: 1.3 })), neck(TAN),
    E(32, 29, 9, 11.5, TAN), R(25, 25, 6, 2, T.ink), R(33, 25, 6, 2, T.ink), R(27, 28, 2, 1, T.ink), R(35, 28, 2, 1, T.ink),
    P([[25, 36], [29, 33], [32, 34], [35, 33], [39, 36], [36, 36], [32, 35], [28, 36]], mix(T.ink, T.ox, 0.3)), R(30, 38, 4, 1, mix(T.ink, T.fire, 0.3)),
    table(), hands(TAN, [22, 34]), R(40, 64, 10, 2, WOOD, { lit: 1.3 }), R(48, 60, 5, 7, T.ox2, { round: true, lit: 1.3 }), lampRig()),
  // ESFJ (new): the kind shop keeper. Hair in a bun, round glasses, an apron, a fresh pack on the table for you.
  ESFJ: () => scene(torso(T.ox), P([[22, 50], [42, 50], [44, 80], [20, 80]], T.parch, { lit: 1.05 }), neck(SKIN),
    E(32, 30, 8.5, 10.5, SKIN), E(32, 23, 10, 8, mix(T.ink, T.ox, 0.3)), E(32, 15, 5, 4, mix(T.ink, T.ox, 0.3)), R(24, 23, 2, 10, mix(T.ink, T.ox, 0.3)), R(38, 23, 2, 10, mix(T.ink, T.ox, 0.3)),
    E(28, 30, 2.7, 2.3, T.gold), E(36, 30, 2.7, 2.3, T.gold), E(28, 30, 1.7, 1.3, T.parch2, { lit: 0.8 }), E(36, 30, 1.7, 1.3, T.parch2, { lit: 0.8 }), R(27, 29, 1, 1, T.cream, { emit: true }),
    R(31, 30, 2, 1, T.gold), R(29, 36, 1, 1, T.ox), R(30, 37, 4, 1, T.ox), R(34, 36, 1, 1, T.ox),
    table(), R(36, 57, 9, 12, T.navy, { lit: 1.3 }), R(36, 60, 9, 2, T.gold, { lit: 1.3 }), hands(SKIN, [24, 34]), lampRig()),
  // ISTP: leather hood, welding goggles that hold the lamp, a respirator, a wrench by the hand.
  ISTP: () => scene(torso(mix(T.fire, T.ink, 0.5)), R(24, 50, 16, 30, mix(T.ox2, T.goldlo, 0.25)), R(26, 54, 2, 6, T.steel), R(36, 54, 2, 6, T.steel),
    neck(TAN), E(32, 28, 11, 13, mix(T.ox, T.ink, 0.35)), E(32, 30, 8, 10, TAN),
    R(23, 27, 18, 2, T.ink), E(28, 28, 3, 2.6, mix(T.steel, T.ink, 0.5)), E(36, 28, 3, 2.6, mix(T.steel, T.ink, 0.5)), E(28, 28, 1.6, 1.3, T.gold, { emit: true }), E(36, 28, 1.6, 1.3, T.gold, { emit: true }),
    E(32, 37, 5.5, 4, mix(T.steel, T.ink, 0.45)), E(27.5, 38.5, 2.2, 2.2, T.ink, { lit: 0.6 }), E(36.5, 38.5, 2.2, 2.2, T.ink, { lit: 0.6 }),
    table(), hands(TAN), R(42, 69, 12, 2, T.steel, { lit: 1.3 }), E(54, 70, 2.2, 2.2, T.steel, { lit: 1.3 }), lampRig()),
  // ISFP: a wide straw hat, eyes closed in a smile, freckles, leaves at the shoulder and a seedling.
  ISFP: () => scene(torso(mix(T.nature, T.ink, 0.25)), ...[[17, 49], [21, 46], [46, 48], [43, 45]].map(([x, y]) => E(x, y, 2.5, 1.5, T.nature, { lit: 1.2 })), neck(TAN),
    E(32, 30, 8.5, 10.5, TAN), E(32, 22, 17, 4.5, mix(T.light, T.parch2, 0.4)), E(32, 18, 8, 6, mix(T.light, T.parch2, 0.4)), R(24, 20, 16, 2, T.nature),
    P([[26, 30], [27, 29], [29, 29], [30, 30]], T.ink), P([[34, 30], [35, 29], [37, 29], [38, 30]], T.ink),
    ...[[27, 33], [29, 34], [35, 33], [37, 34]].map(([x, y]) => R(x, y, 1, 1, mix(T.fire, TAN, 0.4))), P([[29, 36], [35, 36], [34, 38], [30, 38]], mix(T.fire, T.ink, 0.3)),
    table(), hands(TAN), R(44, 61, 7, 6, mix(T.fire, T.parch, 0.3), { round: true, lit: 1.3 }), E(45.5, 58, 2, 1.2, T.nature, { lit: 1.3 }), E(49.5, 57, 2, 1.2, T.nature, { lit: 1.3 }), R(47, 57, 1, 4, T.nature), lampRig()),
  // ESTP: the gambler. A wide brim hides the face except two pin-light eyes and a long grin. Dice and coins.
  ESTP: () => scene(torso(T.ox2), P([[26, 44], [32, 54], [38, 44]], T.ox, { lit: 1.1 }), neck(TAN),
    E(32, 30, 9, 11, TAN, { lit: 0.3 }), E(32, 19, 16, 4, mix(T.ink, T.ox, 0.4)), R(23, 9, 18, 10, mix(T.ink, T.ox, 0.4), { round: true }), R(23, 16, 18, 2, T.goldlo),
    R(27, 27, 2, 1, T.cream, { emit: true }), R(35, 27, 2, 1, T.cream, { emit: true }),
    P([[24, 34], [40, 34], [37, 38], [27, 38]], T.parch, { lit: 1.4 }), ...[26, 28, 30, 32, 34, 36, 38].map((x) => R(x, 34, 1, 4, mix(T.ink, T.ox, 0.4))), R(25, 36, 14, 1, mix(T.ink, T.ox, 0.4)),
    table(), hands(TAN, [20, 44]), R(29, 68, 4, 4, T.parch, { lit: 1.4 }), R(34, 69, 4, 4, T.parch, { lit: 1.4 }), R(30, 69, 1, 1, T.ink), R(32, 71, 1, 1, T.ink), R(35, 70, 1, 1, T.ink), R(37, 72, 1, 1, T.ink),
    ...[0, 1, 2].map((i) => E(12, 70 - i, 3, 1, T.gold, { lit: 1.3 })), lampRig()),
  // ESFP: the showman. Top hat and feather, a painted star, a checkered jacket and a card held high.
  ESFP: () => scene(torso(T.gold, { pat: 'check' }), P([[29, 45], [32, 48], [35, 45], [35, 49], [32, 47], [29, 49]], T.navy), neck(SKIN),
    E(32, 31, 8.5, 10.5, SKIN), R(24, 10, 16, 13, T.ox2, { round: true }), E(32, 22, 13, 3, T.ox2), R(24, 18, 16, 2, T.gold), P([[39, 18], [46, 6], [47, 8], [41, 19]], T.fire),
    E(28, 30, 1.5, 1.8, T.ink), E(36, 30, 1.5, 1.8, T.ink), R(28, 29, 1, 1, T.cream, { emit: true }), R(36, 29, 1, 1, T.cream, { emit: true }),
    ...[[25, 33], [24, 34], [25, 34], [26, 34], [25, 35]].map(([x, y]) => R(x, y, 1, 1, T.gold, { emit: true })),
    P([[26, 36], [38, 36], [35, 40], [29, 40]], T.ox2), R(27, 36, 10, 1, T.parch), table(),
    R(46, 44, 10, 14, T.gold, { lit: 1.3, flat: true }), R(47, 45, 8, 12, T.parch, { lit: 1.3, flat: true }), R(48, 47, 6, 5, T.fire, { lit: 1.3 }), E(50, 58, 3.2, 2.4, SKIN, { lit: 1.3 }), E(20, 67, 4, 2.4, SKIN, { lit: 1.2 }), lampRig())
};

// ---------- who they are ----------
const GROUPS = [['Analysts', 'NT · the table as a puzzle', ['INTJ', 'INTP', 'ENTJ', 'ENTP']], ['Diplomats', 'NF · the duel as a story', ['INFJ', 'INFP', 'ENFJ', 'ENFP']], ['Sentinels', 'SJ · the rules as a promise', ['ISTJ', 'ISFJ', 'ESTJ', 'ESFJ']], ['Explorers', 'SP · the moment as everything', ['ISTP', 'ISFP', 'ESTP', 'ESFP']]];
const KANJI = { light: '光', water: '水', darkness: '闇', fire: '火', nature: '自' };
// id is the AI personality in data/personalities.json; agg / def / risk come from its weights (0 to 1).
const WHO = {
  INTJ: { id: 'cool_strategist', jp: '冷静な策士', en: 'The Strategist', civs: ['water', 'light', 'darkness'], agg: 0.45, def: 0.75, risk: 0.42, desc: 'Plays ten turns ahead. Removal, draw and blockers until the board is solved, then one clean finish.', lines: ['計算どおりだ。', '盤面は、整った。', '勝利への道筋は見えている。'] },
  INTP: { id: 'graveyard_mage', jp: '墓場の魔術師', en: 'The Grave Mage', civs: ['darkness'], agg: 0.35, def: 0.5, risk: 0.5, desc: 'Treats the graveyard as a laboratory. Every fallen creature is an experiment waiting to stand again.', lines: ['墓地は終わりではない…始まりだ。', '倒れた者たちよ、再び立て。', 'ククク…まだ足りぬ。'] },
  ENTJ: { id: 'champion', jp: '王者', en: 'The Champion', civs: [], agg: 0.65, def: 0.6, risk: 0.5, desc: 'No fixed style, only the strongest line. Counts lethal before you do and never wastes a turn.', lines: ['挑戦者か。全力で来い。', '王者の名は伊達じゃない。', 'いいデュエルだった。'] },
  ENTP: { id: 'speed_kid', jp: 'スピード小僧', en: 'The Speed Kid', civs: ['fire', 'nature'], agg: 0.95, def: 0.2, risk: 0.68, desc: 'Talks while attacking and attacks while talking. Never blocks, never waits, laughs at slow decks.', lines: ['おそいおそい！', 'シールド、もらったぁ！', 'スピードこそ最強だね！'] },
  INFJ: { id: 'hand_hate_shadow', jp: '手札破壊の影', en: 'The Hand Thief', civs: ['darkness'], agg: 0.4, def: 0.55, risk: 0.45, desc: 'Reads you before you read your own hand, then takes away the card you were saving.', lines: ['その手札、いただこう。', '選択肢は奪わせてもらう。', '闇の中で静かに削るのさ。'] },
  INFP: { id: 'trigger_believer', jp: 'トリガー信者', en: 'The Believer', civs: [], agg: 0.35, def: 0.6, risk: 0.6, desc: 'Lets you break the shields on purpose. Has faith that the next one is an S・トリガー.', lines: ['シールドを割ってごらん…来るよ。', 'トリガーは裏切らない！', 'S・トリガー、発動！'] },
  ENFJ: { id: 'hot_blooded_hero', jp: '熱血ヒーロー', en: 'The Hero', civs: ['fire'], agg: 0.8, def: 0.4, risk: 0.55, desc: 'Plays to the crowd and to you. Big breakers, a loud ace and a speech when it lands.', lines: ['熱いデュエルにしようぜ！', 'オレの切り札、見せてやる！', 'まだまだ、ここからだ！'] },
  ENFP: { id: 'neighborhood_kid', jp: '近所の子', en: 'The Neighbor Kid', civs: [], agg: 0.5, def: 0.3, risk: 0.5, desc: 'Plays whatever looks coolest and sometimes forgets a blocker. Always wants one more game.', lines: ['見て見て！これ強いんだよ！', 'えいっ、こうげきー！', 'もう一回やろ！'] },
  ISTJ: { id: 'cautious_veteran', jp: '慎重な老将', en: 'The Veteran', civs: [], agg: 0.3, def: 0.85, risk: 0.2, desc: 'Has seen every trick since DM-01. Never overextends, trades only when it is certain.', lines: ['焦りは禁物じゃ。', '石橋は叩いて渡るものよ。', '若いの、勝負はまだ長いぞ。'] },
  ISFJ: { id: 'iron_guardian', jp: '鉄壁の守護者', en: 'The Guardian', civs: ['light'], agg: 0.25, def: 1, risk: 0.35, desc: 'A wall of blockers and shield triggers. Wins by outlasting you, never by racing.', lines: ['その攻撃は通さない。', '守りこそ最大の武器だ。', 'ここから先へは行かせん。'] },
  ESTJ: { id: 'strict_master', isNew: true, jp: '規律の師範', en: 'The Master', civs: ['light', 'water'], agg: 0.5, def: 0.7, risk: 0.3, desc: 'Runs the local tournament and plays by the book: curve, charge, attack in order, every turn the same.', lines: ['ルールは守ってもらうぞ。', '手順どおりに、確実にな。', '礼に始まり、礼に終わる。'] },
  ESFJ: { id: 'shop_keeper', isNew: true, jp: '世話焼きの店主', en: 'The Shop Keeper', civs: ['nature', 'light'], agg: 0.4, def: 0.6, risk: 0.4, desc: 'Owns the card shop on the corner. Plays a friendly midrange deck and hands the winner a pack.', lines: ['いらっしゃい、一戦どうだい？', 'お茶でも飲みながら、ゆっくりね。', 'いい勝負には、いいパックをあげよう。'] },
  ISTP: { id: 'rush_artisan', jp: '速攻職人', en: 'The Artisan', civs: ['fire', 'light'], agg: 0.9, def: 0.3, risk: 0.55, desc: 'A quiet craftsman of the three-turn kill. No wasted mana, no wasted words.', lines: ['無駄なく、速く、正確に。', '三ターンで仕上げる。', 'これが職人の速攻だ。'] },
  ISFP: { id: 'earth_grower', jp: '大地の育て屋', en: 'The Grower', civs: ['nature'], agg: 0.4, def: 0.55, risk: 0.5, desc: 'Grows mana like a garden, slowly and with care, until something enormous is ready to bloom.', lines: ['じっくり育てるのが一番さ。', 'マナが実ったら、大物の出番だ。', '大地の恵みを見せてあげよう。'] },
  ESTP: { id: 'gambler', jp: '博打師', en: 'The Gambler', civs: [], agg: 0.75, def: 0.35, risk: 0.9, desc: 'Lives for the coin flip. Attacks into open shields daring a trigger, and grins either way.', lines: ['勝負は賭けてこそ面白い！', 'さあ、丁か半か！', '運も実力のうちってね。'] },
  ESFP: { id: 'show_off', jp: '見せたがり', en: 'The Showman', civs: [], agg: 0.7, def: 0.45, risk: 0.65, desc: 'Evolutions and huge breakers, played slowly so everyone at the shop can watch.', lines: ['どう？このクリーチャー、かっこいいでしょ！', 'みんな、ちゃんと見ててよ！', '主役はこのボクさ！'] }
};
const ORDER = GROUPS.flatMap((g) => g[2]);
const noTable = (prims) => prims.filter((p) => !(p.t === 'r' && p.x === 0 && p.w === 64 && (p.y === 66 || p.y === 65)));
export { T, mix, PW, PH, render, FIG, WHO, GROUPS, ORDER, noTable };
