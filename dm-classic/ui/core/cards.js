import { ART_W, ART_H, artCrop, warmPixels } from '../art/card-pixels.js';
export { ART_W, ART_H } from '../art/card-pixels.js';
// The card frame (DESIGN-GUIDELINE.md §10) drawn from real card records: language-free tags for play,
// Japanese names from i18n for display. Ported from design/motion-board.html v4.
import { A, FRAME, put, div, esc, motion } from './motion.js';
import { sfx } from './sfx.js';
import { iconGroup } from './effect-icons.js';
import { cardInFamily } from '../../engine/races.js';
import { rememberLoadedCard } from './loaded-cards.js';

export const CIV = { light: '#D6C68C', water: '#5D7E95', darkness: '#4B4050', fire: '#9C4C3A', nature: '#5E7A46' };
export const KANJI = { light: '光', water: '水', darkness: '闇', fire: '火', nature: '自' };
export const CIVS = ['light', 'water', 'darkness', 'fire', 'nature'];
const INK = '#2A2119';

const DATA = { byId: new Map(), ja: {}, races: {} };
export function setCardData({ cards, ja, races }) {
  DATA.byId = new Map(cards.map((c) => [c.id, c]));
  DATA.ja = ja || {};
  DATA.races = races || {};
}
export const card = (id) => (id ? DATA.byId.get(id) || null : null);
export const nameOf = (id) => DATA.ja[id]?.name || id || '';
export const textOf = (id) => DATA.ja[id]?.text || '';
export const raceNames = (c) => (c?.races || []).map((r) => DATA.races[r]?.ja || r);
export const raceNameOf = (id) => DATA.races[id]?.ja || id;
export const isDragon = (c) => cardInFamily(c, 'dragon', DATA.races);
export const has = (c, kw) => !!c?.abilities?.some((a) => a.kw === kw);
export const kindOf = (c) => (!c ? null : c.type === 'evolution_gear' ? 'gear' : c.type);
export function scanOf(c) {
  const p = (c?.printings || []).find((x) => x.img);
  return p ? new URL('../../scans/' + encodeURIComponent(p.img), import.meta.url).href : null;
}

// ---------- art: crop the artwork, then pixelate warm (§2 Illustration) ----------
const artCache = new Map();
export function art(c) {
  const src = scanOf(c), key = src || 'none:' + c?.id;
  if (artCache.has(key)) return artCache.get(key);
  const job = new Promise((res) => {
    if (!src) return res(null);
    const im = new Image();
    im.onload = () => {
      if (im.naturalWidth > 0 && c?.id) rememberLoadedCard({ id: c.id, name: nameOf(c.id), src });
      res(im);
    };
    im.onerror = () => res(null);
    im.src = src;
  }).then((im) => {
    const cv = document.createElement('canvas'); cv.width = ART_W; cv.height = ART_H;
    const x = cv.getContext('2d');
    if (!im) { x.fillStyle = INK; x.fillRect(0, 0, ART_W, ART_H); return cv; }
    const box = artCrop(kindOf(c));
    x.drawImage(im, box[0] * im.naturalWidth, box[1] * im.naturalHeight, box[2] * im.naturalWidth, box[3] * im.naturalHeight, 0, 0, ART_W, ART_H);
    try {
      const d = x.getImageData(0, 0, ART_W, ART_H), a = d.data;
      warmPixels(a);
      x.putImageData(d, 0, 0);
    } catch (e) { cv.dataset.fallback = '1'; }
    return cv;
  });
  artCache.set(key, job);
  return job;
}
function paint(canvas, c) {
  art(c).then((src) => { if (!src) return; canvas.getContext('2d').drawImage(src, 0, 0); if (src.dataset.fallback) canvas.dataset.fallback = '1'; });
}

// ---------- frame ----------
function powerText(c) {
  if (c.power == null) return '';
  return String(c.power) + (has(c, 'power_attacker') ? '+' : '');
}
/** The card foot. Keyword effects are icons (effect-icons.js, approved 2026-10-28); gear and castle feet are unchanged. `w` is the card width in px. */
export function foot(c, w = 70) {
  const k = kindOf(c);
  if (k === 'spell') return '<span class="tag">呪文</span>' + iconGroup(c, w);
  if (k === 'gear') return '<span class="tag">クロスギア</span>';
  if (k === 'castle') return '<span class="tag">城</span>';
  return iconGroup(c, w) + `<span class="pow">${powerText(c)}</span>`;
}
/** A card element. `id` is a card definition id, or null for a face-down card. */
// Whether the engine runs every effect of a card; boot.js sets it. Unplayable cards are collectible only (2026-10-21).
let playable = () => true;
export const setPlayable = (fn) => { playable = fn; };
export const isPlayable = (c) => playable(c);
const KARI = '<span class="kari" title="Partial: collectible only, not playable yet">仮</span>';

export function makeCard(id, o = {}) {
  const w = o.w || 70, el = document.createElement('div'), c = o.back ? null : card(id);
  el.className = 'card' + (w < 90 ? ' sm' : '') + (o.cls ? ' ' + o.cls : '') + (o.tapped ? ' tapped' : '');
  el.style.setProperty('--w', w + 'px');
  el.dataset.key = c ? c.id : '';
  if (o.iid) el.dataset.iid = o.iid;
  if (!c) {
    el.innerHTML = '<div class="back"><i><b>DM</b></i></div>';
    return el;
  }
  const civs = c.civs?.length ? c.civs : ['light'], multi = civs.length > 1, k = kindOf(c);
  el.innerHTML = `<div class="face civ-${civs[0]}${multi ? ' multi' : ''}"${multi ? ` style="--civ2:var(--c-${civs[1]})"` : ''}>` +
    `<div class="panel ${k === 'evolution' ? 'creature' : k}"><div class="plate"><b class="gem">${c.cost}</b><span class="name">${esc(nameOf(c.id))}</span>${/evolution/.test(c.type) ? '<em class="evo">進化</em>' : ''}</div>` +
    `<div class="art"><canvas width="${ART_W}" height="${ART_H}"></canvas></div><div class="foot">${foot(c, w)}</div></div></div>` +
    (o.seal && !playable(c) ? KARI : '');
  paint(el.querySelector('canvas'), c);
  return el;
}
// ---------- mana coin (§5 Mana, approved 2026-10-28): a 15 px pixel disc in the card's civilization colour with the mana number ----------
const COIN = 15;
function coinRuns(set, color) {
  let d = '';
  for (let y = 0; y < COIN; y++) {
    let x = 0;
    while (x < COIN) {
      if (!set(x, y)) { x++; continue; }
      let e = x; while (e < COIN && set(e, y)) e++;
      d += `M${x} ${y}h${e - x}v1h-${e - x}z`; x = e;
    }
  }
  return d ? `<path d="${d}" style="fill:${color}"/>` : '';
}
/** Pure markup for the coin: ink ring, then one civilization fill; two civs split on the card-frame diagonal, three or more into equal angular wedges. */
export function manaDisc(civs) {
  const r = COIN / 2, dist = (x, y) => Math.hypot(x + .5 - r, y + .5 - r), inside = (x, y) => dist(x, y) < r - 1;
  const col = (c) => `var(--c-${c})`, n = civs.length;
  let out = coinRuns((x, y) => { const d = dist(x, y); return d < r && d >= r - 1; }, 'var(--g-ink)');
  if (n === 1) out += coinRuns(inside, col(civs[0]));
  else if (n === 2) out += coinRuns((x, y) => inside(x, y) && x + y < COIN - 1, col(civs[0])) + coinRuns((x, y) => inside(x, y) && x + y >= COIN - 1, col(civs[1]));
  else {
    // wedge index counts counter-clockwise from the top-right, so two civs would give the same diagonal cut
    const wedge = (x, y) => Math.floor((((-Math.PI / 4 - Math.atan2(y + .5 - r, x + .5 - r)) / (2 * Math.PI)) % 1 + 1) % 1 * n);
    civs.forEach((c, i) => { out += coinRuns((x, y) => inside(x, y) && wedge(x, y) === i, col(c)); });
  }
  return `<svg viewBox="0 0 ${COIN} ${COIN}" width="${COIN}" height="${COIN}" shape-rendering="crispEdges">${out}</svg><b>1</b>`;
}
/** Upright mana coin for a mana card (every mana card pays 1). */
export function manaToken(id) {
  const tok = document.createElement('div');
  tok.className = 'mtok';
  const c = card(id);
  tok.innerHTML = c?.civs?.length ? manaDisc(c.civs) : '';
  return tok;
}
export const civTokens = (civs) => civs.map((x) => `<i class="ctok" style="background:var(--c-${x})">${KANJI[x]}</i>`).join('');

// ---------- inspector: the full original scan (the printed text) beside a narrow ledger of tags ----------
const LABEL = { beater: 'Beater', finisher: 'Finisher', aggro: 'Aggro', draw: 'Draw', defense: 'Defense', blocker: 'Blocker', blocker_hate: 'Anti-blocker', mass_removal: 'Mass removal', removal: 'Removal', shield_trigger: 'Shield trigger', tempo: 'Tempo', trigger_denial: 'Trigger denial', evolution: 'Evolution', mana_hate: 'Mana attack', extra_turn: 'Extra turn', self_loss: 'Self-loss risk', gear: 'Cross gear', ninja: 'Ninja', protection: 'Protection', castle: 'Castle', ramp: 'Ramp' };
const TYPE = { creature: 'Creature', evolution: 'Evolution creature', spell: 'Spell', gear: 'Cross gear', evolution_gear: 'Evolution cross gear', castle: 'Castle' };
export function inspect(id, layer, extra = '') {
  const c = card(id);
  if (!c) return null;
  const src = scanOf(c);
  const meta = [c.civs.map((x) => KANJI[x]).join('/'), TYPE[c.type] || c.type, 'Cost ' + c.cost, c.power != null ? 'Power ' + powerText(c) : '', raceNames(c).join(' / ')].filter(Boolean).join(' · ');
  const support = c.parse?.full ? 'Effects encoded from tags' : 'Effects only partly encoded';
  const box = div('inspect', `<div class="insp">${src ? `<img src="${src}" alt="${esc(nameOf(id))}">` : '<div></div>'}<div><h3>${esc(nameOf(id))}</h3><div class="meta">${esc(meta)}</div>` +
    `<div class="lbls">${(c.labels || []).map((l) => `<span>${LABEL[l] || esc(l)}</span>`).join('')}</div>` +
    `<h4>Tags the engine runs · ${support}</h4><code>${esc(JSON.stringify(c.abilities || []))}</code>${extra}</div></div>`);
  put(box, 0, 0, layer);
  sfx('swish');
  A(box, [{ opacity: 0 }, { opacity: 1 }], FRAME * 2, { easing: 'steps(2)' });
  box.addEventListener('click', (e) => { e.stopPropagation(); box.remove(); });
  const img = box.querySelector('.insp img');
  if (img) {
    img.addEventListener('load', () => { if (img.naturalWidth > 0) rememberLoadedCard({ id, name: nameOf(id), src }); }, { once: true });
    img.addEventListener('click', (e) => { e.stopPropagation(); zoomScan(src, nameOf(id), box); });
  }
  return box;
}
/** Click the scan: it fills the screen; any click puts it back. From the grave panel it rises above the panel. */
export function zoomScan(src, alt, from) {
  const layer = from.parentElement?.classList.contains('scan-host') ? motion.ov : from.parentElement;
  const z = div('inspect scan-zoom', `<img src="${src}" alt="${esc(alt)}">`);
  put(z, 0, 0, layer);
  sfx('swish');
  A(z.firstChild, [{ scale: 0.6, opacity: 0 }, { scale: 1, opacity: 1 }], FRAME * 2, { easing: 'steps(2)' });
  z.addEventListener('click', (e) => { e.stopPropagation(); z.remove(); });
  return z;
}
