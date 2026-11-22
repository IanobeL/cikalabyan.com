// Timing core shared by every screen: hybrid motion (DESIGN-GUIDELINE.md §6), skippable, speed 1× / 2× / instant,
// reduced motion respected. Ported from design/motion-board.html v4.
export const EASE = 'cubic-bezier(.2,.7,.2,1)', FRAME = 83;

export const motion = {
  speed: 1, instant: false, skipping: false,
  reduce: typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches,
  K: 1, stage: null, fx: null, ov: null, rand: Math.random
};
const running = new Set();
let timers = [];

export function mulberry(a) { return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
const fast = () => motion.skipping || motion.instant;
export const dur = (ms) => fast() ? 1 : Math.max(1, ms / motion.speed * (motion.reduce ? 0.25 : 1));

export function A(el, kf, ms, o = {}) {
  const a = el.animate(kf, { duration: dur(ms), easing: o.easing || EASE, fill: o.fill || 'both', delay: o.delay ? dur(o.delay) : 0, iterations: o.iter || 1 });
  running.add(a);
  if (fast() && o.iter !== Infinity) { try { a.finish(); } catch (e) { /* infinite */ } }
  return a.finished.catch(() => {}).then(() => { running.delete(a); });
}
export function wait(ms) {
  return new Promise((r) => {
    if (fast()) return r();
    const t = setTimeout(() => { timers = timers.filter((x) => x.t !== t); r(); }, dur(ms));
    timers.push({ t, r });
  });
}
/** Finish every running motion now (a tap on the table). Callers reset `motion.skipping` when their sequence ends. */
export function skip() {
  motion.skipping = true;
  for (const a of [...running]) { if (a.effect?.getComputedTiming().iterations === Infinity) continue; try { a.finish(); } catch (e) { a.cancel(); } }
  for (const { t, r } of timers) { clearTimeout(t); r(); }
  timers = [];
}
/** Cancel everything (leaving a screen, Undo, New duel). */
export function cancelAll() {
  for (const a of [...running]) a.cancel();
  running.clear();
  for (const { t, r } of timers) { clearTimeout(t); r(); }
  timers = [];
}

export function rel(el) {
  const s = motion.stage.getBoundingClientRect(), r = el.getBoundingClientRect(), K = motion.K;
  const x = (r.left - s.left) / K, y = (r.top - s.top) / K, w = r.width / K, h = r.height / K;
  return { x, y, w, h, cx: x + w / 2, cy: y + h / 2 };
}
export function put(el, x, y, layer = motion.fx) { el.style.left = x + 'px'; el.style.top = y + 'px'; layer.appendChild(el); return el; }
export function div(cls, html = '') { const d = document.createElement('div'); d.className = cls; d.innerHTML = html; return d; }
export function esc(s) { return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
