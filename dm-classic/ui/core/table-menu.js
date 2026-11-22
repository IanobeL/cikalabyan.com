// Pure helpers for the table Menu and Log (design/table-menu-v2.html, Package C, approved 2026-10-28).
// No DOM and no engine imports, so node tests can load it: the End turn key rules, the log entry
// formatter, and the HTML builders for the accordion panel and the modal log.

export const END_KEY_DEFAULT = ' ';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const N = (s) => esc(s).replace(/(\d+)/g, '<i class="n">$1</i>');

// ---------- End turn key ----------
const ARROWS = 'Arrow keys nudge End turn in the placement editor.';
const REFUSED = {
  Enter: 'Enter presses the focused button. Pick another key.',
  Tab: 'Tab moves focus between buttons. Pick another key.',
  ArrowLeft: ARROWS, ArrowRight: ARROWS, ArrowUp: ARROWS, ArrowDown: ARROWS
};
const SILENT = new Set(['Shift', 'Control', 'Alt', 'Meta', 'Dead', 'Process', 'Unidentified']);

/** What a keydown means while the Key control is listening: ignore | cancel | refuse (with reason) | accept (with key). */
export function judgeEndKey(e) {
  const key = e?.key;
  if (typeof key !== 'string' || !key || SILENT.has(key)) return { kind: 'ignore' };
  if (key === 'Escape') return { kind: 'cancel' };
  if (e.ctrlKey || e.altKey || e.metaKey) return { kind: 'refuse', reason: 'Browser shortcuts are not allowed. Pick a plain key.' };
  if (/^F\d+$/.test(key)) return { kind: 'refuse', reason: key + ' belongs to the browser. Pick another key.' };
  if (REFUSED[key]) return { kind: 'refuse', reason: REFUSED[key] };
  return { kind: 'accept', key: normalizeKey(key) };
}
export const normalizeKey = (k) => (typeof k === 'string' && k.length === 1 ? k.toLowerCase() : k);
export const sameKey = (a, b) => typeof a === 'string' && typeof b === 'string' && normalizeKey(a) === normalizeKey(b);
/** A stored value is usable only if the listener would have accepted it. */
export const validEndKey = (k) => typeof k === 'string' && k !== '' && k !== 'Escape' && judgeEndKey({ key: k }).kind === 'accept';
export const keyLabel = (k) => (k === ' ' ? 'Space' : typeof k === 'string' && k.length === 1 ? k.toUpperCase() : String(k ?? ''));

// ---------- panel and log markup ----------
const BACK = ['Oxblood crest', 'Navy heraldry', 'Forest ledger', 'Walnut inlay'];
const ARENA = ['Baize study', 'Library walnut', 'Oxblood leather', 'Castle flagstone'];
const ON_OFF = [[true, 'On'], [false, 'Off']];
const SPEED = { 1: '1×', 2: '2×', instant: 'Instant' };
/** Stored key (as in SETTINGS_KEY) per row; same values and coercion as the old Table panel. */
export const GROUPS = [
  { id: 'table', title: 'Table', rows: [
    { kind: 'step', label: 'Card back', key: 'back', options: BACK },
    { kind: 'step', label: 'Table surface', key: 'arena', options: ARENA },
    { kind: 'seg', label: 'Table dressing', key: 'dressing', options: [['full', 'Full'], ['light', 'Light'], ['off', 'Off']] },
    { kind: 'seg', label: 'Tilted cards', key: 'tilt', options: ON_OFF },
    { kind: 'seg', label: 'Opponent cards', key: 'orient', options: [['up', 'Upright'], ['rot', 'Rotated 180°']] },
    { kind: 'seg', label: 'Used mana slides to', key: 'manaSide', options: [['left', 'Left'], ['right', 'Right']] }] },
  { id: 'play', title: 'Play', rows: [
    { kind: 'seg', label: 'Speed', key: 'speed', options: [['1', '1×'], ['2', '2×'], ['instant', 'Instant']] },
    { kind: 'seg', label: 'Volume', key: 'volume', options: [[0, 'Off'], [25, '25'], [50, '50'], [75, '75'], [100, '100']] },
    { kind: 'seg', label: 'Auto-untap mana', key: 'autoUntapMana', options: ON_OFF },
    { kind: 'seg', label: 'Auto-untap battle zone', key: 'autoUntapBattle', options: ON_OFF },
    { kind: 'seg', label: 'Auto draw each turn', key: 'autoDraw', options: ON_OFF },
    { kind: 'seg', label: 'Auto draw from effects', key: 'autoDrawEffect', options: ON_OFF },
    { kind: 'seg', label: 'Swipe to tap', key: 'swipe', options: ON_OFF },
    { kind: 'seg', label: 'Tap mana to charge', key: 'tapToCharge', options: ON_OFF },
    { kind: 'seg', label: 'Mana payment', key: 'pay', options: [['manual', 'Tap yourself'], ['auto', 'Auto-pay']] },
    { kind: 'seg', label: 'Turn timer', key: 'turnTimer', options: [[0, 'Off'], [60, '60s'], [90, '90s'], [120, '120s']] }] },
  { id: 'end', title: 'End turn button', rows: [{ kind: 'place', label: 'Placement' }, { kind: 'key', label: 'Key' }] },
  { id: 'game', title: 'Game', rows: [{ kind: 'game' }] }
];
/** One-line summaries shown on the closed accordion headers. */
export function menuSummary(S) {
  const pick = (list, v) => list[Number(v) - 1] ?? list[0];
  return [
    `${pick(BACK, S.back)} · ${pick(ARENA, S.arena)}`,
    `Speed ${SPEED[S.speed] ?? SPEED[1]} · Volume ${S.volume > 0 ? S.volume : 'Off'}`,
    `Key ${keyLabel(S.endKey)}`,
    'Save · Surrender'
  ];
}
export const menuSummaryHtml = (S) => menuSummary(S).map(N);
const ARR = (dir) => `<svg viewBox="0 0 4 7" width="8" height="14"><path fill="currentColor" d="${dir < 0 ? 'M3 0h1v7h-1zM2 1h1v5h-1zM1 2h1v3h-1zM0 3h1v1h-1z' : 'M0 0h1v7h-1zM1 1h1v5h-1zM2 2h1v3h-1zM3 3h1v1h-1z'}"/></svg>`;
const KEY_HINT = 'Fires End turn from the keyboard';
function rowHtml(r, S, active) {
  if (r.kind === 'seg') {
    return `<div class="mp-row"><span>${esc(r.label)}</span><div class="seg2" data-k="${r.key}">${r.options.map(([v, t]) => `<button type="button" data-v="${v}" aria-pressed="${String(S[r.key]) === String(v)}">${N(t)}</button>`).join('')}</div></div>`;
  }
  if (r.kind === 'step') {
    const i = Math.min(Math.max(Number(S[r.key]) - 1, 0), r.options.length - 1) || 0;
    return `<div class="mp-row"><span>${esc(r.label)}</span><div class="step" data-k="${r.key}" data-i="${i}" data-o="${esc(JSON.stringify(r.options))}"><button type="button" data-d="-1" aria-label="Previous ${esc(r.label.toLowerCase())}">${ARR(-1)}</button><b>${esc(r.options[i])}</b><button type="button" data-d="1" aria-label="Next ${esc(r.label.toLowerCase())}">${ARR(1)}</button></div></div>`;
  }
  if (r.kind === 'place') {
    return `<div class="mp-row"><span>${esc(r.label)}</span><div class="mp-pair"><button class="pb" type="button" data-a="end-edit">Edit placement…</button><button class="pb" type="button" data-a="end-default">Default</button></div></div>`;
  }
  if (r.kind === 'key') {
    return `<div class="mp-row"><span>${esc(r.label)}</span><div class="keyctl" data-s="idle"><div class="kcap">${esc(keyLabel(S.endKey))}</div><button class="pb hot" type="button" data-a="key-change">Change</button><button class="pb" type="button" data-a="key-default">Default</button></div></div><div class="kmsg" aria-live="polite">${KEY_HINT}</div>`;
  }
  return `<div class="mp-btns${active ? '' : ' one'}"><button class="mp-btn" type="button" data-a="leave">Save &amp; leave</button>${active ? '<button class="mp-btn sec" type="button" data-a="surrender">Surrender</button>' : ''}</div>`;
}
/** Inner HTML of the Menu panel: title bar and the four accordion groups, group `open` expanded. */
export function menuHtml(S, { open = 0, active = true } = {}) {
  const sum = menuSummaryHtml(S);
  return `<div class="mp-top"><h2>Menu</h2><button class="mp-x" type="button" data-a="close">Close</button></div><div class="mp-acc">${GROUPS.map((g, i) =>
    `<button class="mp-ah" type="button" data-g="${i}" aria-expanded="${i === open}">${esc(g.title)}<small>${sum[i]}</small></button><div class="mp-body" data-b="${i}"${i === open ? '' : ' hidden'}>${g.rows.map((r) => rowHtml(r, S, active)).join('')}</div>`).join('')}</div>`;
}
export const KEY_MESSAGES = {
  hint: KEY_HINT, listen: 'Press the new key. Esc cancels.', cancel: 'Cancelled. Key unchanged.', dflt: 'Back to Space.',
  saved: (k) => `Saved. End turn is now ${keyLabel(k)}.`
};
/** Developer steps, newest first; raw JSON stays selectable and wraps within the modal. */
export function logRowsHtml(entries, { unread = 0 } = {}) {
  return entries.slice().reverse().map((entry, i) =>
    `<div class="lg-row${i < unread ? ' new' : ''}"><code>${esc(JSON.stringify(entry))}</code></div>`).join('')
    || '<div class="lg-row lg-empty">No steps recorded this session.</div>';
}
/** Inner HTML of the modal log. */
export function logHtml(entries, opts) {
  return `<div class="lg-head"><h2>Log</h2><small>Developer steps</small><button class="pb" type="button" data-a="copy">Copy</button><button class="pb dl" type="button" data-a="download" title="Download as .txt" aria-label="Download as .txt"><svg viewBox="0 0 12 12" width="12" height="12" shape-rendering="crispEdges" aria-hidden="true"><path fill="currentColor" d="M5 1h2v5h2v1H8v1H7v1H5V8H4V7H3V6h2zM1 9h1v1h8V9h1v2H1z"/></svg></button><button class="mp-x" type="button" data-a="close">Close</button></div><div class="lg-list">${logRowsHtml(entries, opts)}</div><div class="lg-foot" role="status">Newest 300 steps &middot; both players &middot; hidden information included &middot; JSON lines</div>`;
}
