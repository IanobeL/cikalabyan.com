import { esc } from './motion.js';

export function deckPlate({ name, cards, won, lost, format }, cover = '') {
  return `${cover}<div class="deck-plate-body"><div class="ok">Your deck</div><div class="on">${esc(name)}</div><dl><div><dt>Cards</dt><dd><b>${esc(cards)}</b></dd></div><div><dt>Record</dt><dd><b>${esc(won)}</b>–<b>${esc(lost)}</b></dd></div><div><dt>Format</dt><dd>${esc(format)}</dd></div></dl></div>`;
}

export function mountDeckPlateStyles(doc = document) {
  if (doc.getElementById('deck-plate-style')) return;
  const style = doc.createElement('style');
  style.id = 'deck-plate-style';
  style.textContent = `
    .origin.deck-plate { width: 320px; padding: 8px 10px; display: flex; align-items: center; gap: 10px; border-left: 4px solid var(--ox); }
    .origin.deck-plate .deck-plate-body { flex: 1; min-width: 0; }
    .origin.deck-plate .on { font: 14px/1.2 var(--f-jp); margin: 2px 0 5px; overflow-wrap: anywhere; }
    .origin.deck-plate dl { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; }
    .origin.deck-plate dt { font: 10px/1.2 var(--f-ui); color: var(--ox); letter-spacing: 0; text-transform: none; }
    .origin.deck-plate dd { margin: 2px 0 0; font: 12px/1.25 var(--f-ui); overflow-wrap: anywhere; }
    .origin.deck-plate dd b { font-family: var(--f-num); font-weight: 400; font-size-adjust: cap-height .62; }
    .origin.deck-plate .cover-crest { min-height: 28px; }
    .origin.deck-plate .cover-crest span { display: none; }
  `;
  doc.head.append(style);
}
