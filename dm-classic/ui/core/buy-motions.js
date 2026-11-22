// Approved buy motions A / A / A (design/APPROVALS.md, 2026-10-27).
import { motion, div, esc } from './motion.js';
import { card, scanOf } from './cards.js';
import { viewerSettings } from './boot.js';
import { SFX, sfx } from './sfx.js';
import { T, mix } from '../art/avatars.js';

// Only the approved ESFJ figure and its pixel renderer are ported from design/figures.js.
const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const SKIN = mix(T.parch, T.fire, 0.22);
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
const hands = (m, xs = [24, 40]) => xs.map((x) => E(x, 67, 4, 2.6, m, { lit: 1.3 }));
const lampRig = () => [R(31, 0, 2, 2, T.ink), P([[25, 2], [39, 2], [42, 6], [22, 6]], T.goldlo, { lit: 1.2 }), E(32, 6.5, 3, 1.2, T.cream, { emit: true })];
const scene = (...parts) => parts.flat();


const keeperPrimitives = () => scene(torso(T.ox), P([[22, 50], [42, 50], [44, 80], [20, 80]], T.parch, { lit: 1.05 }), neck(SKIN),
    E(32, 30, 8.5, 10.5, SKIN), E(32, 23, 10, 8, mix(T.ink, T.ox, 0.3)), E(32, 15, 5, 4, mix(T.ink, T.ox, 0.3)), R(24, 23, 2, 10, mix(T.ink, T.ox, 0.3)), R(38, 23, 2, 10, mix(T.ink, T.ox, 0.3)),
    E(28, 30, 2.7, 2.3, T.gold), E(36, 30, 2.7, 2.3, T.gold), E(28, 30, 1.7, 1.3, T.parch2, { lit: 0.8 }), E(36, 30, 1.7, 1.3, T.parch2, { lit: 0.8 }), R(27, 29, 1, 1, T.cream, { emit: true }),
    R(31, 30, 2, 1, T.gold), R(29, 36, 1, 1, T.ox), R(30, 37, 4, 1, T.ox), R(34, 36, 1, 1, T.ox),
    table(), R(36, 57, 9, 12, T.navy, { lit: 1.3 }), R(36, 60, 9, 2, T.gold, { lit: 1.3 }), hands(SKIN, [24, 34]), lampRig());

const SPECS = {
  booster: { frames: 18, sounds: { 0: 'swish', 8: 'tock', 9: 'coin', 11: 'coin', 15: 'wax' } },
  single: { frames: 19, sounds: { 0: 'tock', 4: 'page', 8: 'swish', 13: 'coin', 16: 'wax' } },
  deck: { frames: 19, sounds: { 0: 'swish', 8: 'tock', 10: 'page', 14: 'coin', 16: 'wax' } }
};
const images = new Map();
function loadImage(src) {
  if (!src) return Promise.resolve(null);
  if (!images.has(src)) images.set(src, new Promise((resolve) => {
    const im = new Image(); im.onload = () => resolve(im); im.onerror = () => resolve(null); im.src = src;
  }));
  return images.get(src);
}

/** Called only after a successful purchase. Skipping never touches the save. */
export async function playBuyMotion(ov, { kind, name, code, paid, img, cardId }) {
  const spec = SPECS[kind], media = matchMedia('(prefers-reduced-motion: reduce)');
  const settings = viewerSettings();
  SFX.enabled = settings.sound !== false && settings.volume !== 0;
  SFX.volume = (settings.volume ?? 100) / 100;
  const reduced = () => media.matches || settings.reduce || motion.instant || motion.skipping || settings.speed === 'instant' || settings.speed === 0;
  const speed = Number(settings.speed) || motion.speed;
  const layer = div('buy-motion');
  layer.dataset.kind = kind;
  layer.tabIndex = 0;
  layer.setAttribute('role', 'dialog');
  layer.setAttribute('aria-modal', 'true');
  layer.setAttribute('aria-label', 'Purchase · ' + name);
  layer.innerHTML = `<div class="buy-motion-scene"><canvas width="180" height="108" aria-label="${esc(name)} delivery"></canvas></div><div class="buy-motion-status"><div><strong>Preparing your purchase</strong><small>${esc(name)} · Paid ${paid.toLocaleString()} G · saved to the collection</small></div><button type="button">Finish now</button></div>`;
  const focus = document.activeElement;
  const blocked = [...motion.stage.children].filter((e) => e !== ov).map((e) => [e, e.inert]);
  for (const [e] of blocked) e.inert = true;
  ov.append(layer);
  layer.focus({ preventScroll: true });
  const cv = layer.querySelector('canvas'), g = cv.getContext('2d');
  g.imageSmoothingEnabled = false;
  const status = layer.querySelector('strong'), button = layer.querySelector('button');
  const css = getComputedStyle(document.documentElement);
  const C = Object.fromEntries(['parch', 'parch-2', 'g-ink', 'ox', 'ox-2', 'forest', 'gold', 'gold-lo', 'cream', 'wood', 'wood-lo', 'bark', 'navy'].map((key) => [key, css.getPropertyValue('--' + key).trim()]));
  const font = css.getPropertyValue('--f-ui').trim(), jp = css.getPropertyValue('--f-jp').trim();
  const keeper = document.createElement('canvas'); keeper.width = 64; keeper.height = 80;
  if (kind === 'deck') render(keeper, keeperPrimitives().filter((p) => !(p.t === 'r' && p.x === 0 && p.w === 64 && (p.y === 66 || p.y === 65))), 1, { clear: true });
  let pictureImage = null, raf = 0, lastFrame = -1, done = false, skipped = false, ready = false, resolve;
  const completion = new Promise((r) => { resolve = r; });
  const rect = (x, y, w, h, color) => { g.fillStyle = C[color]; g.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h)); };
  const textAt = (text, x, y, color = 'parch', size = 5) => { g.fillStyle = C[color]; g.font = size + 'px ' + font; g.fillText(text, x, y); };
  const progress = (f, from, to) => Math.max(0, Math.min(1, (f - from) / (to - from)));
  const ease = (n) => 1 - Math.pow(1 - n, 3);
  const picture = (x, y, w, h) => {
    rect(x - 1, y - 1, w + 2, h + 2, 'g-ink');
    if (pictureImage) g.drawImage(pictureImage, Math.round(x), Math.round(y), w, h);
    else { rect(x, y, w, h, 'ox-2'); textAt(code, x + 2, y + h / 2, 'gold', 4); }
  };
  function receipt(f, start) {
    if (f < start) return;
    rect(130, 75, 35, 24, 'parch'); rect(133, 80, 22, 1, 'gold-lo'); rect(133, 84, 15, 1, 'gold-lo'); textAt('PAID', 133, 94, 'g-ink', 6);
    if (f >= start + 2) { rect(153, 79, 13, 13, 'ox'); g.fillStyle = C.cream; g.font = '10px ' + jp; g.fillText('済', 154, 89); }
  }
  function coins(f, start, end) {
    f = Math.floor(f);
    for (let i = 0; i < 10; i++) {
      const p = progress(f, start + i * .15, end + i * .08);
      if (p <= 0 || f >= end + 2) continue;
      const x = 161 - p * 35 + i % 3 * 3, y = 15 + p * 53 - Math.sin(p * Math.PI) * 9;
      rect(x, y, 3, 3, 'gold'); rect(x, y + 3, 3, 1, 'gold-lo');
    }
  }
  function room() {
    rect(0, 0, 180, 108, 'wood-lo');
    for (let x = 0; x < 180; x += 12) { rect(x, 0, 10, 58, 'bark'); rect(x, 0, 1, 58, 'wood'); }
    rect(8, 38, 68, 4, 'wood'); rect(8, 38, 68, 1, 'gold-lo');
    rect(152, 0, 1, 8, 'g-ink'); rect(146, 8, 13, 3, 'gold');
    textAt(kind === 'booster' ? 'THE PACK SHELF' : kind === 'single' ? 'SINGLES / BINDER CASE' : 'PREPARED DECKS', 7, 9, 'gold', 5);
  }
  function counter() {
    rect(0, 60, 180, 48, 'wood'); rect(0, 60, 180, 2, 'gold-lo');
    for (let x = 0; x < 180; x += 18) rect(x, 64, 1, 44, 'wood-lo');
    rect(16, 67, 108, 34, 'forest'); rect(16, 67, 108, 1, 'gold-lo');
  }
  function draw(f) {
    layer.dataset.frame = String(Math.floor(f));
    room();
    if (kind === 'deck') {
      const reach = progress(f, 0, 5), returnArm = progress(f, 5, 9);
      g.drawImage(keeper, 79, -7, 64, 80);
      picture(34, 20, 15, 22);
      rect(68 - ease(reach) * 17 + returnArm * 17, 44, 24, 7, 'ox');
      rect(63 - ease(reach) * 17 + returnArm * 17, 44, 7, 5, 'parch');
    }
    counter();
    if (kind === 'booster') {
      // The approved display lift uses the chosen C pegboard and its brass hook.
      rect(19, 15, 49, 43, 'wood');
      for (let x = 22; x < 68; x += 6) for (let y = 18; y < 58; y += 6) rect(x, y, 1, 1, 'wood-lo');
      rect(47, 19, 2, 9, 'gold'); rect(47, 26, 4, 2, 'gold');
      const lift = progress(f, 0, 3), slide = ease(progress(f, 3, 8));
      picture(39 + slide * 41, 28 - lift * 12 + slide * 53, 19, 28);
      coins(f, 8, 12); receipt(f, 13);
    } else if (kind === 'single') {
      const open = ease(progress(f, 0, 4)), turn = progress(Math.floor(f), 4, 8), slide = ease(progress(f, 8, 13));
      const left = 20, width = 80;
      rect(left, 39, width, 59, 'ox-2'); rect(left + 2, 41, width - 4, 55, 'gold-lo');
      rect(left + width / 2, 43, width / 2 - 4, 50, 'parch');
      if (open) rect(left + width / 2 - open * (width / 2 - 3), 43, open * (width / 2 - 5), 50, 'parch-2');
      if (open < 1) rect(left + width / 2, 40, (width / 2 - 2) * (1 - open), 56, 'ox');
      rect(left + width / 2 - 1, 44, 2, 47, 'g-ink');
      for (let i = 0; i < 3; i++) rect(left + width / 2 - 2, 49 + i * 16, 5, 2, 'gold');
      for (let row = 0; row < 2; row++) for (let col = 0; col < 2; col++) {
        rect(left + width / 2 + 4 + col * 14, 46 + row * 23, 12, 20, 'navy');
        rect(left + width / 2 + 5 + col * 14, 47 + row * 23, 10, 18, 'parch-2');
      }
      if (turn > 0 && turn < 1) {
        const w = Math.abs(Math.cos(turn * Math.PI)) * (width / 2 - 4);
        rect(left + width / 2 + (turn > .5 ? -w : 0), 43, w, 50, 'cream');
      }
      picture(left + width / 2 + 5 + slide * 55, 46 - slide * 9, 17, 24);
      if (slide < 1) rect(left + width / 2 + 4, 64, 19, 2, 'cream');
      coins(f, 13, 15); receipt(f, 15);
    } else {
      const carry = ease(progress(f, 3, 9)), bag = ease(progress(f, 9, 14)), pass = ease(progress(f, 14, spec.frames));
      if (f < 14) picture(34 + carry * 57, 20 + carry * 43 + bag * 10, 19, 27);
      if (f >= 9) {
        const x = 87 - pass * 8, y = 70;
        rect(x, y + 10, 29, 24, 'parch-2'); rect(x, y + 10, 29, 2, 'gold-lo'); rect(x, y + 32, 29, 2, 'gold-lo');
        rect(x + 5, y + 5, 2, 7, 'gold-lo'); rect(x + 22, y + 5, 2, 7, 'gold-lo'); rect(x + 5, y + 5, 19, 2, 'gold-lo');
        textAt('CARD SHOP', x + 3, y + 25, 'ox', 4);
      }
      coins(f, 14, 16); receipt(f, 15);
    }
  }
  function finish() {
    skipped = true;
    if (!ready || done) return;
    cancelAnimationFrame(raf);
    done = true;
    draw(spec.frames);
    layer.dataset.finished = 'true';
    status.textContent = kind === 'booster' ? 'Pack delivered' : kind === 'single' ? 'Card delivered' : 'Deck bagged';
    button.textContent = kind === 'booster' ? 'Open pack' : 'Back to product';
    // Paint the final receipt before handing off to the existing pack sequence.
    if (kind === 'booster') raf = requestAnimationFrame(() => { raf = requestAnimationFrame(resolve); });
  }
  function tap(e) {
    e.stopPropagation();
    if (done) resolve(); else finish();
  }
  const change = () => { if (media.matches) finish(); };
  const hidden = () => { if (document.hidden) finish(); };
  const leave = () => { finish(); resolve(); };
  layer.addEventListener('click', tap);
  layer.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); tap(e); } });
  media.addEventListener('change', change);
  document.addEventListener('visibilitychange', hidden);
  addEventListener('pagehide', leave);
  try {
    pictureImage = await loadImage(img || scanOf(card(cardId)));
    ready = true;
    if (skipped || reduced() || document.hidden) finish();
    else {
      status.textContent = 'Playing · tap to finish';
      const started = performance.now();
      const tick = (time) => {
        if (done) return;
        if (reduced()) return finish();
        const f = Math.min(spec.frames, (time - started) * speed / (1000 / 12)), frame = Math.floor(f);
        if (frame !== lastFrame) {
          for (let n = lastFrame + 1; n <= frame; n++) if (spec.sounds[n]) sfx(spec.sounds[n]);
          lastFrame = frame;
        }
        draw(kind === 'deck' ? frame : f);
        if (f >= spec.frames) finish(); else raf = requestAnimationFrame(tick);
      };
      draw(0);
      raf = requestAnimationFrame(tick);
    }
    await completion;
  } finally {
    cancelAnimationFrame(raf);
    media.removeEventListener('change', change);
    document.removeEventListener('visibilitychange', hidden);
    removeEventListener('pagehide', leave);
    layer.remove();
    for (const [e, inert] of blocked) e.inert = inert;
    if (focus?.isConnected) focus.focus({ preventScroll: true });
  }
}
