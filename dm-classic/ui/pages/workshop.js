// The Workshop page: fills the approved deck builder (layout B) with the real collection and decks, then loads it.
import { boot, go, mountStage, viewerSettings, url, fatal } from '../core/boot.js';
import { saveDeck, deleteDeck } from '../../services/deck-library.js';

mountStage(document.getElementById('stage'));

const RACE = (G, c) => (c.races || []).map((r) => G.races[r]?.ja || r);
function cardModel(G, c) {
  const kw = (k) => c.abilities?.some((a) => a.kw === k);
  const br = c.abilities?.find((a) => a.kw === 'breaker');
  const def = G.engineRegistry.defs[c.id];
  const p = (c.printings || []).find((x) => x.img) || c.printings?.[0] || {};
  return {
    id: c.id, no: p.no || c.id, set: p.set || '', name: G.ja[c.id]?.name || c.id, text: G.ja[c.id]?.text || '',
    cost: c.cost, civs: c.civs, type: c.type === 'evolution_gear' ? 'gear' : c.type, races: RACE(G, c),
    power: c.power == null ? '' : String(c.power) + (kw('power_attacker') ? '+' : ''), rarity: p.rarity || '', secret: false,
    labels: c.labels || [],
    // "Playable" in the builder means the engine runs every effect (the same check startMatch makes).
    full: !!(c.parse?.full && def && !def.unsupported.length && !def.evoError),
    kw: { br: br ? (br.n >= 3 ? 'T' : 'W') : '', b: kw('blocker'), sa: kw('speed_attacker'), st: kw('shield_trigger') },
    ab: c.abilities || [], img: p.img ? url('scans/' + encodeURIComponent(p.img)) : ''
  };
}

try {
  const G = await boot();
  const prof = G.requireProfile();
  if (!prof) throw new Error('No profile');
  const owned = {};
  for (const [code, n] of Object.entries(prof.inventory || {})) {
    const id = G.cardRegistry.canonicalize(code) || code;
    owned[id] = (owned[id] || 0) + n;
  }
  const byId = new Map(G.cards.map((c) => [c.id, c]));
  const ids = new Set(Object.keys(owned));
  for (const d of prof.decks) for (const id of Object.keys(d.cards || {})) ids.add(id);
  window.DECK_DATA = {
    cards: [...ids].map((id) => byId.get(id)).filter(Boolean).map((c) => cardModel(G, c)),
    owned,
    // Codes without a card record stay in the saved deck but are left out of the editor's view.
    decks: prof.decks.map((d) => ({ id: d.id, name: d.name, cards: Object.fromEntries(Object.entries(d.cards || d.counts || {}).filter(([id]) => byId.has(id))) }))
  };
  const V = viewerSettings();
  const Q = new URLSearchParams(location.search);
  window.WORKSHOP = {
    open: Q.get('deck'),
    sound: V.sound !== false,
    reduce: V.reduce ?? matchMedia('(prefers-reduced-motion: reduce)').matches,
    save(deck, copy) {
      const current = G.profile().decks.find((d) => d.id === deck.id);
      const saved = saveDeck(G.store, G.profileId, { ...deck, guide: current?.guide }, { registry: G.cardRegistry, copy });
      return saved;
    },
    remove(id) { deleteDeck(G.store, G.profileId, id); },
    leave() { go('town', { at: 'workshop' }); }
  };
  const s = document.createElement('script');
  s.src = url('ui/pages/workshop-view.js');
  document.body.appendChild(s);
} catch (err) { fatal(document.getElementById('stage'), err); }
