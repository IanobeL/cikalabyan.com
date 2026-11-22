// Stepped 12 fps effects and shared plays (DESIGN-GUIDELINE.md §6), ported from design/motion-board.html v4.
import { A, wait, put, div, rel, motion, FRAME } from './motion.js';
import { sfx, SFX } from './sfx.js';
import { makeCard, card, CIV, isDragon, has } from './cards.js';

export const GOLD = '#C9A45A', CREAM = '#F3E9CF', EMBER = '#C8743F', EMBER2 = '#E0A55C', INK = '#2A2119', STEEL = '#7F97A8', PARCH = '#D8C7A2';

// Approved public previews: stepped reveal, no motion under reduced/instant settings.
export function previewReveal(node, frames = 2) {
  if (motion.reduce || motion.instant || motion.skipping) return;
  return A(node, [{ opacity: .25 }, { opacity: 1 }], frames * 1000 / 12, { easing: `steps(${frames})`, fill: 'none' });
}

// ---------- stepped effects ----------
export function particles({ x, y, n = 8, colors = [EMBER], size = 4, spread = 40, dx = 0, dy = 0, ms = 420, steps = 6, fall = 0, layer = motion.fx }) {
  const jobs = [];
  for (let i = 0; i < n; i++) {
    const p = put(div('px'), x - size / 2, y - size / 2, layer);
    p.style.width = size + 'px'; p.style.height = size + 'px'; p.style.background = colors[i % colors.length];
    const ang = (i / n) * Math.PI * 2 + motion.rand() * 0.6, d = spread * (0.55 + motion.rand() * 0.7);
    const tx = Math.cos(ang) * d + dx, ty = Math.sin(ang) * d * 0.7 + dy + fall * (0.6 + motion.rand() * 0.6);
    jobs.push(A(p, [{ translate: '0 0', opacity: 1 }, { translate: `${tx}px ${ty}px`, opacity: 0 }], ms, { easing: `steps(${steps})` }).then(() => p.remove()));
  }
  return Promise.all(jobs);
}
export function puff(r) { return particles({ x: r.cx, y: r.cy + r.h * 0.3, n: 10, colors: [PARCH, '#B9AE97', '#8E8473'], size: 4, spread: 30, dy: -6, ms: FRAME * 4, steps: 4 }); }
export function rune(cx, cy, colors, ms = 480) {
  const c = put(div('rune'), cx, cy);
  for (let i = 0; i < 18; i++) {
    const a = (i / 18) * Math.PI * 2, s = document.createElement('i');
    s.style.left = Math.cos(a) * 40 - 2 + 'px'; s.style.top = Math.sin(a) * 24 - 2 + 'px'; s.style.background = colors[i % colors.length];
    c.appendChild(s);
  }
  return A(c, [{ scale: 0.3, opacity: 1 }, { scale: 1, opacity: 1, offset: 0.6 }, { scale: 1.35, opacity: 0 }], ms, { easing: 'steps(6)' }).then(() => c.remove());
}
export function arrow(a, b) {
  const x0 = a.cx, y0 = a.cy, len = Math.hypot(b.cx - x0, b.cy - y0) - 18;
  const ang = Math.atan2(b.cy - y0, b.cx - x0), n = Math.max(4, Math.floor(len / 13)), dots = [];
  for (let i = 1; i <= n; i++) {
    const t = (i / n) * len, d = put(div('dot'), x0 + Math.cos(ang) * t - 3, y0 + Math.sin(ang) * t - 3);
    d.style.visibility = 'hidden'; dots.push(d);
  }
  const head = put(div('head'), x0 + Math.cos(ang) * (len + 6) - 8, y0 + Math.sin(ang) * (len + 6) - 8);
  head.style.rotate = ang + 'rad'; head.style.visibility = 'hidden';
  return {
    async draw(ms) {
      sfx('whoosh');
      for (let s = 1; s <= 8; s++) { dots.forEach((d, i) => { if (i < (n * s) / 8) d.style.visibility = ''; }); await wait(ms / 8); }
      head.style.visibility = '';
    },
    remove(ms = 80) { [...dots, head].forEach((d) => A(d, [{ opacity: 1 }, { opacity: 0 }], ms, { easing: 'steps(2)' }).then(() => d.remove())); }
  };
}
export function pulse(el, times = 3) { return A(el, [{ boxShadow: `0 0 0 3px ${GOLD}` }, { boxShadow: '0 0 0 3px rgba(0,0,0,0)' }], FRAME * 2, { easing: 'steps(2)', iter: times, fill: 'none' }); }
export function stamp(text, cx, cy, cls = '', layer = motion.fx) {
  const s = put(div('stamp ' + cls, text), cx, cy, layer);
  A(s, [{ scale: 2.2, opacity: 0 }, { scale: 1, opacity: 1 }], FRAME * 3, { easing: 'steps(3)' });
  return s;
}
export function ribbon(text, cx, y) {
  const r = put(div('ribbon', text), cx, y);
  A(r, [{ clipPath: 'inset(0 50% 0 50%)' }, { clipPath: 'inset(0 0 0 0)' }], 160);
  return r;
}
export function shake() {
  return A(motion.stage, [{ translate: '0 0', easing: 'steps(1)' }, { translate: '2px -1px', easing: 'steps(1)' }, { translate: '-2px 1px', easing: 'steps(1)' }, { translate: '1px 2px', easing: 'steps(1)' }, { translate: '0 0' }], FRAME * 4, { easing: 'linear', fill: 'none' });
}
export async function burn(el, toward, ms = 300) {
  const r = rel(el);
  sfx('crackle');
  const job = A(el, [{ clipPath: 'inset(0 0 0% 0)' }, { clipPath: 'inset(0 0 100% 0)' }], ms, { easing: 'steps(6)' });
  for (let f = 0; f < 6; f++) {
    const y = r.y + r.h - (r.h * f) / 6;
    particles({ x: r.cx, y, n: 6, colors: [EMBER, EMBER2, '#7A3A22'], size: 4, spread: r.w * 0.5, dx: toward ? (toward.cx - r.cx) * 0.25 : 0, dy: toward ? (toward.cy - y) * 0.25 - 12 : -26, ms: FRAME * 5, steps: 5 });
    await wait(ms / 6);
  }
  await job;
}
export async function crumble(el, ms = FRAME * 6) {
  const r = rel(el);
  sfx('crumble');
  const job = A(el, [{ clipPath: 'inset(0 0 0 0)' }, { clipPath: 'inset(100% 0 0 0)' }], ms, { easing: 'steps(6)' });
  for (let f = 0; f < 6; f++) {
    particles({ x: r.cx, y: r.y + (r.h * f) / 6, n: 7, colors: [CIV.darkness, PARCH, INK], size: 5, spread: r.w * 0.45, dy: 10, fall: 46, ms: FRAME * 5, steps: 5 });
    await wait(ms / 6);
  }
  await job;
}
export function crack(r) {
  const s = r.w, h = r.h, P = (pts) => pts.map(([x, y]) => `${(x * s).toFixed(1)},${(y * h).toFixed(1)}`).join(' ');
  const groups = [
    [[[0.5, 0.08], [0.44, 0.38], [0.56, 0.55]]],
    [[[0.44, 0.38], [0.2, 0.5], [0.1, 0.72]], [[0.56, 0.55], [0.82, 0.6]]],
    [[[0.56, 0.55], [0.5, 0.84], [0.6, 0.96]], [[0.2, 0.5], [0.14, 0.28]], [[0.82, 0.6], [0.9, 0.86]]]
  ];
  const svg = `<svg width="${s}" height="${h}" viewBox="0 0 ${s} ${h}" shape-rendering="crispEdges">` +
    groups.map((g, i) => `<g data-f="${i}" style="visibility:hidden">${g.map((pts) => `<polyline points="${P(pts)}" fill="none" stroke="${INK}" stroke-width="4"/><polyline points="${P(pts)}" fill="none" stroke="${CREAM}" stroke-width="2"/>`).join('')}</g>`).join('') + '</svg>';
  const wrap = put(div('', svg), r.x, r.y);
  return { show(i) { wrap.querySelector(`[data-f="${i}"]`).style.visibility = ''; }, remove() { wrap.remove(); } };
}
export function shards(r, layer = motion.fx) {
  const jobs = [], tri = ['polygon(0 0,100% 20%,30% 100%)', 'polygon(0 30%,100% 0,70% 100%)', 'polygon(20% 0,100% 100%,0 80%)'];
  sfx('shards');
  for (let i = 0; i < 6; i++) {
    const w = 16 + motion.rand() * 12, s = put(div('shard'), r.cx - w / 2, r.cy - w / 2, layer);
    s.style.width = w + 'px'; s.style.height = w * 1.2 + 'px'; s.style.clipPath = tri[i % 3];
    const ang = (i / 6) * Math.PI * 2 + motion.rand() * 0.5, d = 34 + motion.rand() * 18;
    jobs.push(A(s, [{ translate: '0 0', rotate: '0deg', opacity: 1 }, { translate: `${Math.cos(ang) * d}px ${Math.sin(ang) * d}px`, rotate: (motion.rand() * 160 - 80) + 'deg', opacity: 0 }], FRAME * 5, { easing: 'steps(5)' }).then(() => s.remove()));
  }
  return Promise.all(jobs);
}
export function glint(r) {
  const g = put(div(''), r.x - 2, r.y - 2);
  g.style.width = r.w + 4 + 'px'; g.style.height = r.h + 4 + 'px';
  sfx('glint');
  return A(g, [{ boxShadow: `0 0 0 0 ${GOLD}`, opacity: 1 }, { boxShadow: `0 0 0 9px ${GOLD}`, opacity: 0 }], FRAME * 5, { easing: 'steps(5)' }).then(() => g.remove());
}
export function smoke(cx, cy) { sfx('smoke'); return particles({ x: cx, y: cy, n: 14, colors: ['#B9AE97', '#8E8473', '#5E584C'], size: 7, spread: 44, dy: -8, ms: FRAME * 6, steps: 6 }); }
export function bigCard(key, cx, cy, w, back, layer = motion.fx) {
  const el = put(makeCard(key, { w, back }), cx - w / 2, cy - (w * 1.4) / 2, layer);
  el.style.zIndex = 6;
  return el;
}
export async function flipTo(el, key, halfMs = 70) {
  el.style.transformOrigin = '50% 50%';
  await A(el, [{ scale: '1 1' }, { scale: '0 1' }], halfMs, { easing: 'linear' });
  const w = parseFloat(el.style.getPropertyValue('--w'));
  el.replaceChildren(...makeCard(key, { w }).childNodes);
  el.dataset.key = key;
  el.classList.toggle('sm', w < 90);
  sfx('tick');
  await A(el, [{ scale: '0 1' }, { scale: '1 1' }], halfMs, { easing: 'linear' });
}
export const GLOVE = '<svg width="24" height="28" viewBox="0 0 12 14" shape-rendering="crispEdges" aria-hidden="true"><path d="M3 0h2v6h1V4h2v2h1V5h2v6l-1 3H4L1 9V6h2z" fill="#E6D9BC" stroke="#2A2119" stroke-width=".9"/><path d="M4 12h6v1H4z" fill="#C9A45A"/></svg>';
export async function ghostPath(cards, act, pace = 1) {
  if (!cards.length) return;
  const first = rel(cards[0]);
  const g = put(div('ghost', GLOVE), first.cx, first.cy);
  await A(g, [{ opacity: 0 }, { opacity: 1 }], FRAME * 2 * pace, { easing: 'steps(2)' });
  let prev = first;
  for (const c of cards) {
    const r = rel(c);
    await A(g, [{ translate: `${prev.cx - first.cx - 6}px ${prev.cy - first.cy - 2}px` }, { translate: `${r.cx - first.cx - 6}px ${r.cy - first.cy - 2}px` }], 110 * pace);
    act(c); prev = r;
    await wait(40 * pace);
  }
  await A(g, [{ opacity: 1 }, { opacity: 0 }], FRAME * 2 * pace, { easing: 'steps(2)' });
  g.remove();
}

// Placement effects. Only one plays, by priority: evolution > castle > multicolor > dragon > blocker > heavy (cost 6+).
// A creature with none of these lands with no effect at all.
export const WARD = '<svg viewBox="0 0 15 17" shape-rendering="crispEdges" aria-hidden="true"><path d="M1 1h13v7c0 4-3 7-6.5 8C4 15 1 12 1 8z" fill="rgba(201,164,90,.25)" stroke="#C9A45A" stroke-width="1.4"/><path d="M7 4h1v9H7zM4 7h7v1H4z" fill="#C9A45A"/></svg>';
export function placeKind(key) {
  const c = card(key);
  if (!c) return null;
  if (/evolution/.test(c.type)) return 'evolution';
  if (c.civs.length > 1) return 'rainbow';
  if (isDragon(c)) return 'dragon';
  if (has(c, 'blocker')) return 'blocker';
  if (c.cost >= 6) return 'heavy';
  return null;
}
export async function placeFx(el, key, kind = placeKind(key)) {
  const r = rel(el), civ = (card(key)?.civs || []).map((x) => CIV[x]);
  if (kind === 'heavy') {
    sfx('heavy');
    A(el, [{ translate: '0 0' }, { translate: '0 2px' }, { translate: '0 0' }], FRAME * 2, { easing: 'steps(2)', fill: 'none' });
    await Promise.all([particles({ x: r.x + 10, y: r.y + r.h - 4, n: 5, colors: [PARCH, '#B9AE97'], size: 3, spread: 16, dx: -10, ms: FRAME * 4, steps: 4 }),
      particles({ x: r.x + r.w - 10, y: r.y + r.h - 4, n: 5, colors: [PARCH, '#B9AE97'], size: 3, spread: 16, dx: 10, ms: FRAME * 4, steps: 4 })]);
  } else if (kind === 'rainbow') {
    sfx('prismfx');
    const o = put(div(''), r.x - 1, r.y - 1); o.style.width = r.w + 2 + 'px'; o.style.height = r.h + 2 + 'px'; o.style.zIndex = 6;
    const ring = (c) => ({ boxShadow: `0 0 0 2px ${c}` });
    await A(o, [ring(civ[0]), ring(civ[1]), ring(civ[0]), ring(civ[1]), { boxShadow: '0 0 0 2px rgba(0,0,0,0)' }], FRAME * 6, { easing: 'steps(5)' });
    o.remove();
  } else if (kind === 'dragon') {
    sfx('breath');
    await particles({ x: r.cx, y: r.y + 6, n: 6, colors: [EMBER, EMBER2], size: 3, spread: 14, dy: -26, ms: FRAME * 6, steps: 6 });
  } else if (kind === 'blocker') {
    sfx('guard');
    const w = put(div('ward', WARD), r.cx, r.cy);
    await A(w, [{ opacity: 0, scale: 0.8 }, { opacity: 1, scale: 1, offset: 0.25 }, { opacity: 1, scale: 1, offset: 0.7 }, { opacity: 0, scale: 1 }], FRAME * 7, { easing: 'steps(7)' });
    w.remove();
  } else if (kind === 'evolution') {
    await particles({ x: r.cx, y: r.y + r.h - 10, n: 8, colors: [...civ, GOLD], size: 3, spread: 30, dy: -34, ms: FRAME * 6, steps: 6 });
  }
}

/** The turn scroll, centred on the field over the middle strip (§5: field x 14, 390 wide at the band). */
export async function scrollBanner(big, small, cx = 209, cy = 480, pace = 1) {
  const sc = put(div('scroll', `<i class="rod l"></i><div class="sheet"><b>${big}</b><span>${small}</span></div><i class="rod r"></i>`), cx - 150, cy - 36, motion.ov);
  const sheet = sc.querySelector('.sheet'), l = sc.querySelector('.rod.l'), rr = sc.querySelector('.rod.r'), txt = [...sheet.children];
  txt.forEach((t) => { t.style.visibility = 'hidden'; });
  sfx('scroll');
  await Promise.all([A(sheet, [{ clipPath: 'inset(0 50% 0 50%)' }, { clipPath: 'inset(0 0 0 0)' }], 220 * pace), A(l, [{ translate: '140px 0' }, { translate: '0 0' }], 220 * pace), A(rr, [{ translate: '-140px 0' }, { translate: '0 0' }], 220 * pace)]);
  txt.forEach((t) => { t.style.visibility = ''; });
  await wait(300 * pace);
  txt.forEach((t) => { t.style.visibility = 'hidden'; });
  await Promise.all([A(sheet, [{ clipPath: 'inset(0 0 0 0)' }, { clipPath: 'inset(0 50% 0 50%)' }], 160 * pace), A(l, [{ translate: '0 0' }, { translate: '140px 0' }], 160 * pace), A(rr, [{ translate: '0 0' }, { translate: '-140px 0' }], 160 * pace)]);
  sc.remove();
}

export const CREST_OPP = '<svg viewBox="0 0 40 44" shape-rendering="crispEdges" aria-hidden="true"><path d="M4 2h32v18c0 10-8 17-16 21C12 37 4 30 4 20z" fill="#24324A" stroke="#C9A45A" stroke-width="2"/><path d="M10 22l10-8 10 8v4l-10-8-10 8z" fill="#C9A45A"/><rect x="18" y="28" width="4" height="4" fill="#C9A45A"/></svg>';
export const CREST_ME = '<svg viewBox="0 0 40 44" shape-rendering="crispEdges" aria-hidden="true"><path d="M4 2h32v18c0 10-8 17-16 21C12 37 4 30 4 20z" fill="#6B2B2B" stroke="#C9A45A" stroke-width="2"/><path d="M11 24h18v4H11zM11 14l4 5 5-7 5 7 4-5v10H11z" fill="#C9A45A"/></svg>';

export function laurel() {
  let leaves = '';
  for (let i = 0; i < 9; i++) {
    const a = Math.PI * (0.62 + i * 0.085), x = Math.round(60 + Math.cos(a) * 44), y = Math.round(64 + Math.sin(a) * 42), x2 = 120 - x;
    leaves += `<rect x="${x - 5}" y="${y - 3}" width="10" height="6" fill="#C9A45A" transform="rotate(${i * 12 - 50} ${x} ${y})"/><rect x="${x2 - 5}" y="${y - 3}" width="10" height="6" fill="#C9A45A" transform="rotate(${-(i * 12 - 50)} ${x2} ${y})"/>`;
  }
  return `<svg width="150" height="130" viewBox="0 0 120 112" shape-rendering="crispEdges" aria-hidden="true">${leaves}<path d="M40 30l8 9 12-14 12 14 8-9v16H40z" fill="#C9A45A" stroke="#2A2119" stroke-width="2"/><rect x="40" y="48" width="40" height="6" fill="#8C6E35"/><g class="cr" style="visibility:hidden"><polyline points="60,24 56,44 64,60 58,86" fill="none" stroke="#2A2119" stroke-width="3"/></g></svg>`;
}

export function settle(el) { return A(el, [{ translate: '0 -2px' }, { translate: '0 0' }], 120, { fill: 'none' }); }
