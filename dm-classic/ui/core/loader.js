// Shared stage loading overlay for initial page load and inter-page transitions.

export const PAGE_LABELS = {
  town: 'Entering Town…',
  shop: 'Opening Card Shop…',
  hall: 'Entering Duel Hall…',
  workshop: 'Opening Workshop…',
  duel: 'Preparing Duel…',
  casino: 'Entering Casino…'
};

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
      + '<div class="stage-loader-label">Loading…</div>'
      + '<div class="stage-loader-bar"><div class="stage-loader-fill"></div></div>'
      + '<div class="stage-loader-detail"></div>'
      + '</div>';
    stage.appendChild(el);
  }
  return el;
}

export function showLoader(stage, label = 'Loading…', detail = '') {
  const el = ensureLoader(stage);
  if (!el) return null;
  el.hidden = false;
  el.classList.remove('hidden');
  const lbl = el.querySelector('.stage-loader-label');
  const det = el.querySelector('.stage-loader-detail');
  const fill = el.querySelector('.stage-loader-fill');
  if (lbl) lbl.textContent = label;
  if (det) det.textContent = detail;
  if (fill) fill.style.width = '18%';
  return el;
}

export function setLoaderProgress(stage, ratio, detail = '') {
  const el = stage?.querySelector('#stage-loader');
  if (!el) return;
  const pct = Math.max(8, Math.min(100, Math.round((Number(ratio) || 0) * 100)));
  const fill = el.querySelector('.stage-loader-fill');
  const det = el.querySelector('.stage-loader-detail');
  if (fill) fill.style.width = pct + '%';
  if (det && detail) det.textContent = detail;
}

export function hideLoader(stage, { instant = false } = {}) {
  const el = stage?.querySelector('#stage-loader');
  if (!el || el.hidden) return;
  const fill = el.querySelector('.stage-loader-fill');
  if (fill) fill.style.width = '100%';
  if (instant) {
    el.classList.add('hidden');
    el.hidden = true;
    return;
  }
  el.classList.add('hidden');
  setTimeout(() => { if (el.classList.contains('hidden')) el.hidden = true; }, 160);
}
