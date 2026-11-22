import { div, motion } from './motion.js';
import { sfx } from './sfx.js';
import { previewReveal } from './fx.js';

export function clampEndPos(pos, size, stage = { w: 540, h: 960 }) {
  const snap = (n, max) => Math.max(0, Math.min(Math.floor(max / 2) * 2, Math.round(n / 2) * 2));
  return { x: snap(pos.x, stage.w - size.w), y: snap(pos.y, stage.h - size.h) };
}

export const intersects = (a, b, gap = 0) => a.x < b.x + b.w + gap && a.x + a.w + gap > b.x
  && a.y < b.y + b.h + gap && a.y + a.h + gap > b.y;

export function findClearSpot(rect, obstacles, stage = { w: 540, h: 960 }) {
  let best = null, distance = Infinity;
  for (let y = 0; y <= stage.h - rect.h; y += 2) for (let x = 0; x <= stage.w - rect.w; x += 2) {
    const d = (x - rect.x) ** 2 + (y - rect.y) ** 2;
    if (d >= distance || obstacles.some(o => intersects({ ...rect, x, y }, o, 8))) continue;
    best = { x, y }; distance = d;
  }
  return best;
}

export function createEndturnEditor(stage, button, saved, finish) {
  const copy = p => p ? { ...p } : null;
  let pos = copy(saved), drag = null;
  const size = { w: button.offsetWidth, h: button.offsetHeight };
  const bounds = (node, root) => {
    const r = node.getBoundingClientRect(), s = root.getBoundingClientRect(), k = s.width / 540;
    return { x: (r.left - s.left) / k, y: (r.top - s.top) / k, w: r.width / k, h: r.height / k };
  };
  const blockers = [
    ['#my-hand-hit', 'hand hit strip'], ['#my-deck-col', 'your deck'], ['#opp-deck-col', 'rival deck'],
    ['#my-shields', 'your shields'], ['#opp-shields', 'rival shields'], ['.mbar', 'Menu and Log plates']
  ].map(([selector, label]) => {
    const node = stage.querySelector(selector);
    return { ...bounds(selector.includes('shields') ? node.parentElement : node, stage), label };
  });
  const preview = stage.cloneNode(true);
  // Copy canvas pixels as well as DOM; no live handlers or hidden state are cloned.
  [...stage.querySelectorAll('canvas')].forEach((canvas, i) => preview.querySelectorAll('canvas')[i].getContext('2d').drawImage(canvas, 0, 0));
  preview.querySelectorAll('.ov, .fx, .endturn').forEach(node => node.remove());
  preview.querySelectorAll('[id]').forEach(node => { node.dataset.previewId = node.id; node.removeAttribute('id'); });
  preview.querySelectorAll('button, [tabindex]').forEach(node => { node.tabIndex = -1; if (node.matches('button')) node.disabled = true; });
  preview.removeAttribute('id'); preview.removeAttribute('inert');
  preview.classList.add('end-preview'); preview.classList.remove('untapping');
  preview.style.transform = 'scale(.7)';
  const end = button.cloneNode(true); end.disabled = false; end.classList.add('end-moving');
  const deck = preview.querySelector('[data-preview-id="my-deck-col"]');
  const panel = div('end-editor', '<div class="preview-label">Battle preview · Edit placement</div><div class="end-preview-viewport"></div>' +
    '<div class="editor-controls"><div class="coords"><label>X <input type="number" data-axis="x" step="2" min="0" aria-label="X in stage pixels"></label><label>Y <input type="number" data-axis="y" step="2" min="0" aria-label="Y in stage pixels"></label><output class="coord-readout" aria-live="polite"></output><span>stage px · 2 px snap</span></div>' +
    '<p class="collision" role="status"></p><div class="editor-actions"><button type="button" data-action="default">Default</button><button type="button" data-action="nudge">Find clear spot</button><button type="button" data-action="save">Save</button><button type="button" data-action="cancel">Cancel</button></div>' +
    '<p class="editor-help">Drag End turn · arrows 2 px · Shift 10 px<br>Duel input suspended · Escape to cancel</p></div>');
  panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-modal', 'true'); panel.setAttribute('aria-label', 'End turn button placement');
  panel.querySelector('.end-preview-viewport').append(preview);
  stage.append(panel);
  const $ = sel => panel.querySelector(sel);
  function render() {
    const parent = pos ? preview : deck;
    if (end.parentElement !== parent) parent.append(end);
    end.style.left = pos ? pos.x + 'px' : ''; end.style.top = pos ? pos.y + 'px' : '';
    preview.classList.toggle('end-positioned', !!pos);
    const r = bounds(end, preview);
    for (const axis of ['x', 'y']) {
      const input = $(`[data-axis="${axis}"]`);
      input.value = String(Math.round(r[axis] * 10) / 10);
      input.max = Math.floor(((axis === 'x' ? 540 : 960) - (axis === 'x' ? size.w : size.h)) / 2) * 2;
    }
    $('.coord-readout').textContent = `X ${Math.round(r.x * 10) / 10} / Y ${Math.round(r.y * 10) / 10}`;
    preview.querySelectorAll('.danger-box').forEach(node => node.remove());
    const hits = blockers.filter(o => intersects(r, o));
    for (const hit of hits) {
      const mark = div('danger-box'); mark.style.cssText = `left:${hit.x}px;top:${hit.y}px;width:${hit.w}px;height:${hit.h}px`;
      preview.append(mark);
    }
    $('.collision').textContent = hits.length ? `Covers ${hits.map(h => h.label).join(', ')}. Move it, use Find clear spot, or Save this position.` : 'Clear of hand hit strip, both decks, shields and Menu.';
    $('.collision').dataset.warning = String(!!hits.length);
  }
  const place = p => { pos = clampEndPos(p, size); render(); };
  function stopDrag() {
    const d = drag; drag = null;
    if (d && end.hasPointerCapture(d.id)) end.releasePointerCapture(d.id);
  }
  const listeners = new AbortController();
  panel.addEventListener('pointerdown', () => panel.getAnimations({ subtree: true }).forEach(a => { if (a.effect.getComputedTiming().iterations !== Infinity) a.finish(); }), true);
  for (const type of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel', 'click', 'contextmenu']) {
    panel.addEventListener(type, e => { e.stopPropagation(); if (type === 'contextmenu') e.preventDefault(); });
  }
  end.onpointerdown = e => {
    if (e.button !== 0) return;
    e.preventDefault(); end.focus({ preventScroll: true });
    const s = preview.getBoundingClientRect(), k = s.width / 540, r = bounds(end, preview);
    place(r); drag = { id: e.pointerId, x: (e.clientX - s.left) / k - r.x, y: (e.clientY - s.top) / k - r.y };
    end.setPointerCapture(e.pointerId);
  };
  end.onpointermove = e => {
    if (drag?.id !== e.pointerId) return;
    const s = preview.getBoundingClientRect(), k = s.width / 540;
    place({ x: (e.clientX - s.left) / k - drag.x, y: (e.clientY - s.top) / k - drag.y });
  };
  end.onpointerup = e => { if (drag?.id === e.pointerId) { stopDrag(); sfx('tick'); } };
  end.onpointercancel = stopDrag; end.onlostpointercapture = () => { drag = null; };
  const arrow = e => {
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return false;
    e.preventDefault(); const r = bounds(end, preview), step = e.shiftKey ? 10 : 2;
    place({ x: r.x + (e.key === 'ArrowRight' ? step : e.key === 'ArrowLeft' ? -step : 0),
      y: r.y + (e.key === 'ArrowDown' ? step : e.key === 'ArrowUp' ? -step : 0) });
    return true;
  };
  panel.querySelectorAll('[data-axis]').forEach(input => {
    input.oninput = () => {
      if (!Number.isFinite(input.valueAsNumber)) { $('.collision').textContent = 'Enter a finite coordinate; the previous position is kept.'; $('.collision').dataset.warning = 'true'; return; }
      const raw = input.value, r = bounds(end, preview);
      place({ ...r, [input.dataset.axis]: input.valueAsNumber }); input.value = raw;
    };
    input.onchange = () => { render(); sfx('tick'); };
  });
  panel.querySelectorAll('[data-action]').forEach(b => { b.onclick = () => {
    stopDrag();
    if (b.dataset.action === 'save') { sfx('tock'); finish(true); }
    else if (b.dataset.action === 'cancel') finish(false);
    else if (b.dataset.action === 'default') { pos = null; render(); sfx('tick'); }
    else {
      const clear = findClearSpot(bounds(end, preview), blockers);
      if (clear) place(clear);
      else { $('.collision').textContent = 'No clear position with an 8 px gap. Move it manually or Save this position.'; $('.collision').dataset.warning = 'true'; }
      sfx('tick');
    }
  }; });
  addEventListener('keydown', e => {
    if (e.defaultPrevented) return;
    e.stopImmediatePropagation();
    if (e.key === 'Escape') { e.preventDefault(); finish(false); }
    else if (e.target === end || e.target.matches('[data-axis]')) {
      if (arrow(e)) return;
    }
    if (e.key === 'Tab') {
      const focusable = [end, ...panel.querySelectorAll('input, .editor-actions button')];
      const i = focusable.indexOf(document.activeElement), next = (i + (e.shiftKey ? -1 : 1) + focusable.length) % focusable.length;
      e.preventDefault(); focusable[next].focus({ preventScroll: true });
    }
  }, { capture: true, signal: listeners.signal });
  render(); end.focus({ preventScroll: true }); sfx('swish'); previewReveal($('.editor-controls'), 2);
  return { get pos() { return copy(pos); }, destroy() { stopDrag(); listeners.abort(); panel.remove(); } };
}
