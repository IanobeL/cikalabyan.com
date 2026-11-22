// Shared deck builder and binder controls.
const CIV_ORDER = ['light', 'water', 'darkness', 'fire', 'nature'];
const CIVN = { light: 'Light', water: 'Water', darkness: 'Darkness', fire: 'Fire', nature: 'Nature' };
const TYPEN = { creature: 'Creature', evolution: 'Evolution', spell: 'Spell', gear: 'Cross gear', castle: 'Castle' };

const esc = (s) => String(s).replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
const civIdx = (c) => CIV_ORDER.indexOf(c.civs[0]) * 10 + (c.civs.length - 1);
export const byCost = (a, b) => a.cost - b.cost || civIdx(a) - civIdx(b) || a.name.localeCompare(b.name, 'ja');
const SORTS = {
  name: (a, b) => a.name.localeCompare(b.name, 'ja') || a.cost - b.cost,
  cost: byCost,
  price: (a, b) => a.price - b.price || byCost(a, b),
  number: (a, b) => a.no.localeCompare(b.no, 'en', { numeric: true }),
  civ: (a, b) => civIdx(a) - civIdx(b) || a.cost - b.cost || a.name.localeCompare(b.name, 'ja')
};

export const newFilter = (sort) => ({ q: '', civs: new Set(), type: '', race: '', min: '', max: '', inDeck: false, full: false, rarity: '', owned: '', sort, page: 0 });
export function filterCards(cards, F, { inDeck = () => 0, owned = () => 0, search = (c) => [c.name, c.races.join(' '), c.text] } = {}) {
  const q = F.q.trim().toLowerCase();
  const min = F.min === '' ? -1 : Number(F.min), max = F.max === '' ? 99 : Number(F.max);
  return cards.filter((c) => {
    if (F.civs.size && !c.civs.some((v) => F.civs.has(v))) return false;
    if (F.type && c.type !== F.type) return false;
    if (F.race && !c.races.includes(F.race)) return false;
    if (c.cost < min || c.cost > max) return false;
    if (F.inDeck && !inDeck(c.id)) return false;
    if (F.full && !c.full) return false;
    if (F.rarity && c.rarity !== F.rarity) return false;
    if (F.owned === 'owned' && !owned(c.id)) return false;
    if (F.owned === 'unowned' && owned(c.id)) return false;
    if (q && ![search(c)].flat().some((text) => text.toLowerCase().includes(q))) return false;
    return true;
  }).sort(SORTS[F.sort]);
}

// Static builder containers stay in workshop.html; control contents are shared by wireFilters.
export function binderFilters(p, { divider = false } = {}) {
  if (divider) return `<div class="binder-dividers">
    <div class="divider-closed"><div><strong data-divider-title>Singles / index closed</strong><small data-filter-summary aria-live="polite"></small></div><button type="button" data-divider-toggle aria-expanded="false" aria-controls="${p}-divider">Open divider</button></div>
    <div class="divider" id="${p}-divider" hidden>
      <nav class="index-tabs" id="${p}-civs" aria-label="Civilization dividers"></nav>
      <div class="divider-paper"><div class="paper-top"><strong>Card index</strong><button type="button" id="${p}-clear">Clear</button></div>
        <div class="entry-grid">
          <label class="wide">Find a card<input id="${p}-q" type="search" placeholder="Name or card no." autocomplete="off"></label>
          <label>Type<select id="${p}-type"></select></label>
          <div class="cost-entry"><span>Cost</span><span class="cost-pair"><input id="${p}-min" type="number" min="0" max="12" placeholder="min" aria-label="Minimum cost"><span>–</span><input id="${p}-max" type="number" min="0" max="12" placeholder="max" aria-label="Maximum cost"></span></div>
          <label>Rarity<select id="${p}-rarity"></select></label>
          <label>Race<select id="${p}-race"></select></label>
          <label>Ownership<select id="${p}-owned"><option value="">Any owned</option><option value="owned">Owned</option><option value="unowned">Not owned</option></select></label>
          <label>Order<select id="${p}-sort"><option value="number">Card no.</option><option value="name">Name</option><option value="cost">Cost</option><option value="civ">Civilization</option><option value="price">Price</option></select></label>
        </div><div class="active-summary" data-filter-summary></div>
      </div>
    </div>
  </div>`;
  return `<div class="card-filters">
    <div class="filter-row"><input class="field" id="${p}-q" type="search" aria-label="Search singles" placeholder="Name or card no." autocomplete="off"><div class="civs" id="${p}-civs"></div><select class="field" id="${p}-type" aria-label="Type"></select><button class="ink-btn" type="button" id="${p}-clear">Clear</button></div>
    <div class="filter-row"><select class="field jp" id="${p}-race" aria-label="Race"></select><span class="cost">Cost <input class="field" id="${p}-min" type="number" min="0" max="12" placeholder="min" aria-label="Minimum cost"> – <input class="field" id="${p}-max" type="number" min="0" max="12" placeholder="max" aria-label="Maximum cost"></span><select class="field" id="${p}-rarity" aria-label="Rarity"></select><select class="field" id="${p}-owned" aria-label="Ownership"><option value="">Any owned</option><option value="owned">Owned</option><option value="unowned">Not owned</option></select><select class="field" id="${p}-sort" aria-label="Sort"><option value="number">Sort: card no.</option><option value="name">Sort: name</option><option value="cost">Sort: cost</option><option value="civ">Sort: civilization</option><option value="price">Sort: price</option></select></div>
  </div>`;
}
export function filterSummary(F) {
  const cost = F.max !== '' ? `cost ${F.min || '0'}–${F.max}` : F.min !== '' ? `cost ${F.min}+` : '';
  const order = { name: 'Name', cost: 'Cost', civ: 'Civilization', price: 'Price' };
  return [F.civs.size ? [...F.civs].map((v) => CIVN[v]).join(' + ') : 'All civilizations', cost,
    TYPEN[F.type] || F.type, F.rarity, F.race, F.owned === 'owned' ? 'Owned' : F.owned === 'unowned' ? 'Not owned' : '',
    F.q.trim(), order[F.sort] ? `Order: ${order[F.sort]}` : ''].filter(Boolean).join(' · ');
}
// p is the id prefix ('a' or 'b'); refilter redraws with a fade and a tick, retype redraws quietly while typing.
export function wireFilters(p, F, cards, refilter, retype, { root = document, animate = () => {} } = {}) {
  const el = (k) => root.querySelector(`#${p}-${k}`);
  const divider = el('civs').classList.contains('index-tabs');
  el('civs').innerHTML = divider
    ? ['', ...CIV_ORDER].map((v) => `<button type="button" data-civ="${v}" style="--civ:var(${v ? '--c-' + v : '--parch-2'})" aria-pressed="${v ? F.civs.has(v) : !F.civs.size}">${CIVN[v] || 'All'}</button>`).join('')
    : CIV_ORDER.map((v) => `<button class="chipc c-${v}${F.civs.has(v) ? ' on' : ''}" type="button" data-civ="${v}" aria-pressed="${F.civs.has(v)}">${CIVN[v]}</button>`).join('');
  const syncCivs = () => el('civs').querySelectorAll('[data-civ]').forEach((b) => {
    const active = b.dataset.civ ? F.civs.has(b.dataset.civ) : !F.civs.size;
    if (!divider) b.classList.toggle('on', active);
    b.setAttribute('aria-pressed', String(active));
  });
  const types = [...new Set(cards.map((c) => c.type))];
  el('type').innerHTML = '<option value="">All types</option>' + types.map((t) => `<option value="${t}">${TYPEN[t] || t}</option>`).join('');
  const races = [...new Set(cards.flatMap((c) => c.races))].sort((a, b) => a.localeCompare(b, 'ja'));
  el('race').innerHTML = '<option value="">All races</option>' + races.map((r) => `<option value="${esc(r)}">${esc(r)}</option>`).join('');
  if (el('rarity')) {
    const rarities = [...new Set(cards.map((c) => c.rarity))].sort();
    if (divider) rarities.sort((a, b) => ['C', 'U', 'R', 'VR', 'SR'].indexOf(a) - ['C', 'U', 'R', 'VR', 'SR'].indexOf(b));
    el('rarity').innerHTML = `<option value="">${divider ? 'All rarities' : 'Rarity: all'}</option>` + rarities.map((r) => `<option value="${esc(r)}">${esc(r)}</option>`).join('');
  }
  for (const k of ['q', 'type', 'race', 'min', 'max', 'sort', 'rarity', 'owned']) if (el(k)) el(k).value = F[k];
  el('civs').addEventListener('click', (e) => {
    const b = e.target.closest('[data-civ]'); if (!b) return;
    const v = b.dataset.civ;
    if (!v) F.civs.clear(); else if (F.civs.has(v)) F.civs.delete(v); else F.civs.add(v);
    syncCivs();
    animate(b);
    F.page = 0;
    refilter();
  });
  el('q').addEventListener('input', (e) => { F.q = e.target.value; F.page = 0; retype(); });
  ['type', 'race', 'sort', 'rarity', 'owned'].forEach((k) => el(k)?.addEventListener('change', (e) => { F[k] = e.target.value; F.page = 0; refilter(); }));
  ['min', 'max'].forEach((k) => el(k).addEventListener('input', (e) => { F[k] = e.target.value; F.page = 0; retype(); }));
  [['indeck', 'inDeck'], ['full', 'full']].forEach(([id, k]) => {
    const t = el(id);
    if (!t) return;
    const flip = () => { F.page = 0; F[k] = !F[k]; t.classList.toggle('on', F[k]); t.setAttribute('aria-checked', F[k]); refilter(); };
    t.addEventListener('click', flip);
    t.addEventListener('keydown', (e) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); flip(); } });
  });
  el('clear').addEventListener('click', () => {
    Object.assign(F, { q: '', type: '', race: '', min: '', max: '', inDeck: false, full: false, rarity: '', owned: '', page: 0 }); F.civs.clear();
    ['q', 'type', 'race', 'min', 'max', 'rarity', 'owned'].forEach((k) => { if (el(k)) el(k).value = ''; });
    syncCivs();
    ['indeck', 'full'].forEach((k) => { if (!el(k)) return; el(k).classList.remove('on'); el(k).setAttribute('aria-checked', 'false'); });
    refilter();
  });
}

