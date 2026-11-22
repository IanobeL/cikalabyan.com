import { zoneOf } from '../../engine/index.js';
import { makeCard, inspect } from './cards.js';
import { div, put, A } from './motion.js';

export function splitCardOptions(state, options) {
  const list = [], inPlace = [], other = [];
  for (const option of options) {
    if (typeof option !== 'string' || !state.cards[option]) other.push(option);
    else (['deck', 'grave'].includes(zoneOf(state, option)) ? list : inPlace).push(option);
  }
  return { list, inPlace, other };
}

export function createCardList(layer, { ids, title, defOf, onPick, onClose }) {
  const panel = put(div('ctray card-list'), 14, 150, layer);
  const heading = div('card-list-head');
  const label = document.createElement('span'); label.textContent = title;
  heading.append(label);
  if (onClose) {
    const close = document.createElement('button'); close.type = 'button'; close.textContent = 'Close';
    close.dataset.closeList = '1';
    close.addEventListener('click', event => { event.stopPropagation(); onClose(); });
    heading.append(close);
  }
  panel.append(heading);
  panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-label', title);
  const cards = new Map();
  for (const iid of ids) {
    const def = defOf(iid), el = makeCard(def, { w: ids.length > 5 ? 62 : 80, back: !def, iid });
    let timer = null, start = null, held = false;
    const cancel = () => { clearTimeout(timer); timer = null; };
    const preview = () => {
      if (!def || !panel.isConnected) return;
      layer.querySelectorAll(':scope > .inspect').forEach(node => node.remove());
      const inspector = inspect(def, layer);
      if (!inspector) return;
      const close = document.createElement('button'); close.type = 'button'; close.className = 'inspect-close'; close.textContent = 'Close';
      close.addEventListener('click', event => { event.stopPropagation(); inspector.remove(); });
      inspector.querySelector('.insp').append(close);
    };
    el.addEventListener('pointerdown', event => {
      cancel(); held = false;
      if (event.button !== 0) return;
      start = { x: event.clientX, y: event.clientY };
      timer = setTimeout(() => { held = true; preview(); }, 450);
    });
    el.addEventListener('pointermove', event => { if (start && Math.hypot(event.clientX - start.x, event.clientY - start.y) > 8) cancel(); });
    for (const name of ['pointerup', 'pointercancel', 'pointerleave']) el.addEventListener(name, cancel);
    el.addEventListener('contextmenu', event => { cancel(); event.preventDefault(); event.stopPropagation(); preview(); });
    el.addEventListener('click', event => { event.stopPropagation(); if (held) { held = false; return; } if (onPick) onPick(iid, el); else preview(); });
    panel.append(el); cards.set(iid, el);
  }
  if (!ids.length) panel.append(div('card-list-empty', 'No cards in this grave.'));
  A(panel, [{ opacity: 0, translate: '0 8px' }, { opacity: 1, translate: '0 0' }], 160);
  return { panel, cards };
}
