// Shared stage loading overlay with random already-loaded card preview and smooth 60fps progress bar.
import { pickRandomLoadedCard } from './loaded-cards.js';

export const PAGE_LABELS = {
  town: 'Entering Town…',
  shop: 'Opening Card Shop…',
  hall: 'Entering Duel Hall…',
  workshop: 'Opening Workshop…',
  duel: 'Preparing Duel…',
  casino: 'Entering Casino…'
};

const states = new WeakMap();
const LAST_CARD_KEY = 'dm-classic.loader-last-card';

function isReducedMotion() {
  try { return matchMedia('(prefers-reduced-motion: reduce)').matches; }
  catch { return false; }
}

function getLastCardId() {
  try { return sessionStorage.getItem(LAST_CARD_KEY) || null; } catch { return null; }
}
function setLastCardId(id) {
  try { if (id) sessionStorage.setItem(LAST_CARD_KEY, id); } catch { /* */ }
}

function populatePreview(el, forceNew = false) {
  const slot = el?.querySelector('.stage-loader-preview');
  if (!slot) return;
  if (!forceNew && slot.dataset.populated === '1' && slot.childElementCount > 0) return;
  slot.dataset.populated = '1';
  slot.replaceChildren();
  const fallback = '<div class="stage-loader-back"><i><b>DM</b></i></div>';
  const card = pickRandomLoadedCard({ lastId: getLastCardId() });
  if (!card || !card.src) {
    slot.innerHTML = fallback;
    return;
  }
  setLastCardId(card.id);
  const frame = document.createElement('div');
  frame.className = 'stage-loader-scan';
  const img = document.createElement('img');
  img.alt = card.name || 'Card';
  img.src = card.src;
  img.onerror = () => { slot.innerHTML = fallback; };
  frame.appendChild(img);
  slot.appendChild(frame);
  if (card.name) {
    const cap = document.createElement('div');
    cap.className = 'stage-loader-caption';
    cap.textContent = card.name;
    slot.appendChild(cap);
  }
}

function ensureLoader(stage) {
  if (!stage) return null;
  let el = stage.querySelector('#stage-loader');
  if (!el) {
    el = document.createElement('div');
    el.id = 'stage-loader';
    el.className = 'stage-loader';
    el.setAttribute('role', 'status');
    el.setAttribute('aria-live', 'polite');
    el.innerHTML = '<div class="stage-loader-card">'
      + '<div class="stage-loader-title">DM Classic</div>'
      + '<div class="stage-loader-preview"></div>'
      + '<div class="stage-loader-label">Loading…</div>'
      + '<div class="stage-loader-bar"><div class="stage-loader-fill"></div></div>'
      + '<div class="stage-loader-detail"></div>'
      + '</div>';
    stage.appendChild(el);
  }
  return el;
}

function stateFor(el) {
  let st = states.get(el);
  if (!st) {
    st = { current: 8, target: 16, finishing: false, raf: 0, lastAt: performance.now(), finishAt: 0, onDone: null };
    states.set(el, st);
  }
  return st;
}

function startBarLoop(el) {
  const st = stateFor(el);
  if (st.raf) return;
  st.lastAt = performance.now();
  const fill = el.querySelector('.stage-loader-fill');
  const tick = (now) => {
    st.raf = 0;
    if (el.hidden) return;
    const dt = Math.min(60, Math.max(4, now - st.lastAt));
    st.lastAt = now;
    if (!st.finishing && st.target < 86) {
      // Gentle continuous crawl so the bar stays alive while network fetches run.
      st.target = Math.min(86, st.target + dt * 0.018);
    }
    const speed = st.finishing ? 0.24 : 0.14;
    const step = (st.target - st.current) * (1 - Math.pow(1 - speed, dt / 16.7));
    st.current = Math.min(100, st.current + Math.max(step, st.finishing ? dt * 0.16 : 0));
    if (fill) fill.style.width = st.current.toFixed(2) + '%';
    if (st.finishing && st.current >= 99.6 && now >= st.finishAt) {
      if (fill) fill.style.width = '100%';
      const done = st.onDone;
      st.onDone = null;
      if (done) done();
      return;
    }
    st.raf = requestAnimationFrame(tick);
  };
  st.raf = requestAnimationFrame(tick);
}

export function showLoader(stage, label = 'Loading…', detail = '') {
  const el = ensureLoader(stage);
  if (!el) return null;
  el.hidden = false;
  el.classList.remove('hidden');
  populatePreview(el, true);
  const lbl = el.querySelector('.stage-loader-label');
  const det = el.querySelector('.stage-loader-detail');
  const fill = el.querySelector('.stage-loader-fill');
  if (lbl) lbl.textContent = label;
  if (det) det.textContent = detail;
  const st = stateFor(el);
  if (st.raf) { cancelAnimationFrame(st.raf); st.raf = 0; }
  st.current = 6;
  st.target = 20;
  st.finishing = false;
  st.onDone = null;
  if (fill) fill.style.width = '6%';
  startBarLoop(el);
  return el;
}

export function setLoaderProgress(stage, ratio, detail = '') {
  const el = stage?.querySelector('#stage-loader');
  if (!el || el.hidden) return;
  populatePreview(el, false);
  const st = stateFor(el);
  const pct = Math.max(10, Math.min(96, Math.round((Number(ratio) || 0) * 96)));
  st.target = Math.max(st.target, pct);
  const det = el.querySelector('.stage-loader-detail');
  if (det && detail) det.textContent = detail;
  startBarLoop(el);
}

export function hideLoader(stage, { instant = false } = {}) {
  const el = stage?.querySelector('#stage-loader');
  if (!el || el.hidden) return;
  const st = stateFor(el);
  const fill = el.querySelector('.stage-loader-fill');
  if (instant || isReducedMotion()) {
    if (st.raf) { cancelAnimationFrame(st.raf); st.raf = 0; }
    if (fill) fill.style.width = '100%';
    el.classList.add('hidden');
    el.hidden = true;
    return;
  }
  st.target = 100;
  st.finishing = true;
  // Brief smooth finish beat (~220ms) so the progress bar visibly glides to 100% before fading out.
  st.finishAt = performance.now() + 220;
  st.onDone = () => {
    el.classList.add('hidden');
    setTimeout(() => { if (el.classList.contains('hidden')) el.hidden = true; }, 190);
  };
  startBarLoop(el);
}
