import { validateDeckCounts } from './card-codes.js';

const clone = (value) => JSON.parse(JSON.stringify(value));
const signature = (counts, registry) => {
  const normalized = {};
  for (const [code, count] of Object.entries(counts || {})) {
    if (!count) continue;
    const id = registry?.canonicalize(code) || code;
    normalized[id] = (normalized[id] || 0) + count;
  }
  return JSON.stringify(Object.entries(normalized).sort(([a], [b]) => a.localeCompare(b)));
};

function generateGuide(counts, registry) {
  const civCounts = {}, labelCounts = {};
  let total = 0, known = 0, creatures = 0, cheap = 0, expensive = 0, partial = 0;
  for (const [code, count] of Object.entries(counts)) {
    total += count;
    const card = registry?.resolve(code);
    if (!card) continue;
    known += count;
    if (!card.parse?.full) partial += count;
    if (['creature', 'evolution'].includes(card.type)) {
      creatures += count;
      if (card.cost <= 3) cheap += count;
    }
    if (card.cost >= 6) expensive += count;
    for (const civ of card.civs || []) civCounts[civ] = (civCounts[civ] || 0) + count;
    for (const label of card.labels || []) labelCounts[label] = (labelCounts[label] || 0) + count;
  }
  const order = map => Object.keys(map).sort((a, b) => map[b] - map[a] || a.localeCompare(b));
  const civs = order(civCounts), labels = order(labelCounts);
  const defense = (labelCounts.blocker || 0) + (labelCounts.removal || 0);
  const risk = known ? Math.max(-0.35, Math.min(0.35, (cheap - defense) / known)) : 0;
  return {
    source: 'generated',
    generatedFrom: signature(counts, registry),
    summary: `${total}-card draft with ${creatures} creatures${civs.length ? ' across ' + civs.join(', ') : ''}. General advice based on the saved card definitions; review individual effects before playing.`,
    manaPriorities: [
      civs.length ? `Develop ${civs.map(civ => `${civ} (${civCounts[civ]} cards)`).join(', ')}; multicolor cards count toward each civilization.` : 'Choose cards for mana after adding known card definitions.',
      expensive ? `${expensive} cards cost six or more. Charge redundant high-cost cards while retaining a useful next play.` : 'Keep enough low-cost cards in hand to use the mana you develop.'
    ],
    early: [
      cheap ? `${cheap} creatures cost three or less. Establish a legal early play while building civilization coverage.` : 'This list has no known creatures costing three or less; preserve shields while developing mana.',
      labelCounts.blocker ? 'Use available blockers to protect shields; check which creatures are allowed to attack.' : 'Avoid exposing every attacker at once when an opponent can counterattack.'
    ],
    middle: [
      labelCounts.draw ? 'Use the available draw effects to maintain options without drawing from an empty deck.' : 'Keep useful cards in hand instead of charging every remaining card.',
      labelCounts.removal ? 'Reserve removal for threats or blockers that prevent your plan.' : 'Compare public power and abilities before choosing creature battles.',
      labelCounts.ramp ? 'Use mana acceleration when it enables a later play; check what each effect moves into mana.' : 'Keep developing mana only when it supports the cards left in your hand.'
    ],
    finish: [
      labelCounts.finisher || labelCounts.beater ? 'Coordinate larger attackers with surviving small creatures rather than committing a single attacker.' : 'Build enough legal attackers to break shields and follow with a direct attack.',
      'Breaking the last shield does not win by itself. Keep another attacker available and allow shield triggers to resolve.'
    ],
    cautions: [
      'This is general deck guidance, not a translation of printed rules or a guarantee of a winning sequence.',
      'Most newly summoned creatures cannot attack that turn; verify exceptions and required targets.',
      ...(total !== 40 ? [`This saved draft contains ${total} cards; readiness requires exactly 40 and at most four copies per identity.`] : []),
      ...(known < total ? [`${total - known} copies have unavailable definitions; advice excludes those cards.`] : []),
      ...(partial ? [`${partial} copies have incomplete engine effects; match availability is checked separately.`] : [])
    ],
    ai: { risk, taste: { civs, labels } }
  };
}

/** Readiness is deliberately independent of ownership, era and effect support. */
export function deckStatus(cards, { registry, definitions = [], inventory = {}, year = 2009, engineRegistry } = {}) {
  const canonicalize = registry ? (code) => registry.canonicalize(code) || code : (code) => code;
  const readiness = validateDeckCounts(cards, canonicalize);
  const byCode = new Map(definitions.map((card) => [card.id, card]));
  const owned = {};
  for (const [code, count] of Object.entries(inventory)) {
    const id = canonicalize(code);
    owned[id] = (owned[id] || 0) + count;
  }
  const availability = { missing: [], unknown: [], future: [], partial: [] };
  for (const [code, count] of Object.entries(readiness.counts || {})) {
    if (!count) continue;
    const def = byCode.get(code);
    if (count > (owned[code] || 0)) availability.missing.push({ code, count: count - (owned[code] || 0) });
    if (!def) {
      availability.unknown.push(code);
      continue;
    }
    const years = (def.printings || []).map((p) => Number(String(p.date || '').slice(0, 4))).filter((y) => y >= 2002);
    if (!years.length || Math.min(...years) > year) availability.future.push(code);
    const compiled = engineRegistry?.defs?.[code];
    if (!def.parse?.full || (engineRegistry && (!compiled || compiled.unsupported.length || compiled.evoError))) availability.partial.push(code);
  }
  return { ...readiness, availability };
}

/** Presentation only. Accept a card registry, definitions array/Map, or both. */
export function deckCover(cards, cover, source = {}) {
  const registry = source?.registry || (source?.resolve ? source : null);
  const definitions = source?.definitions || source;
  const byId = definitions instanceof Map ? definitions : new Map((Array.isArray(definitions) ? definitions : []).map((c) => [c.id, c]));
  const canonical = (id) => typeof id === 'string' ? registry?.canonicalize(id) || id : null;
  const candidates = new Map();
  for (const [code, count] of Object.entries(cards || {})) {
    if (!Number.isSafeInteger(count) || count <= 0) continue;
    const id = canonical(code), def = registry?.resolve(id) || byId.get(id);
    if (def) candidates.set(id, def);
  }
  const manual = canonical(cover);
  if (candidates.has(manual)) return { id: manual, manual: true };
  const rarity = { SR: 5, VR: 4, R: 3, U: 2, UC: 2, 'U(C)': 2, C: 1 };
  const rank = (c) => rarity[c.rarity || c.printings?.[0]?.rarity] || 0;
  const ids = [...candidates.keys()].sort((a, b) => {
    const x = candidates.get(a), y = candidates.get(b);
    return (Number(y.cost) || 0) - (Number(x.cost) || 0) || rank(y) - rank(x) || (a < b ? -1 : a > b ? 1 : 0);
  });
  return ids.length ? { id: ids[0], manual: false } : null;
}

export function saveDeck(store, profileId, deck, { registry, copy = false, expectedRevision } = {}) {
  if (!deck || typeof deck.name !== 'string' || !deck.name.trim()) throw new Error('Give the deck a name.');
  const counts = {};
  for (const [code, count] of Object.entries(deck.cards || {})) {
    if (!Number.isSafeInteger(count) || count < 0) throw new Error('Card quantities must be whole nonnegative numbers.');
    if (!count) continue;
    // Keep imported/future references in editable drafts; match availability
    // reports unresolved definitions separately from the 40/four-copy rules.
    const id = registry ? registry.canonicalize(code) || code : code;
    counts[id] = (counts[id] || 0) + count;
  }
  const id = !copy && deck.id ? deck.id : crypto.randomUUID();
  const saved = { id, name: deck.name.trim(), cards: counts };
  const cover = deckCover(counts, deck.cover, registry);
  if (cover?.manual) saved.cover = cover.id;
  store.updateProfile(profileId, (profile) => {
    const previous = profile.decks.find((d) => d.id === deck.id);
    const proposedGuide = deck.guide || previous?.guide;
    const currentSignature = signature(counts, registry);
    const unchanged = previous && signature(previous.cards || previous.counts, registry) === currentSignature;
    const validGenerated = proposedGuide?.source !== 'generated' || proposedGuide.generatedFrom === currentSignature;
    // Only explicitly user-authored advice survives an arbitrary composition
    // change. Product guides remain intact while their recipe is unchanged.
    saved.guide = proposedGuide?.source === 'user' || (proposedGuide && unchanged && validGenerated)
      ? clone(proposedGuide) : generateGuide(counts, registry);
    if (saved.guide.ai) saved.strategy = clone(saved.guide.ai);
    const i = profile.decks.findIndex((d) => d.id === id);
    if (i < 0) profile.decks.push(saved);
    else profile.decks[i] = saved;
  }, expectedRevision === undefined ? {} : { expectedRevision });
  return clone(saved);
}

export function deleteDeck(store, profileId, deckId, options = {}) {
  return store.updateProfile(profileId, (profile) => {
    if (!profile.decks.some((d) => d.id === deckId)) throw new Error('Deck no longer exists.');
    profile.decks = profile.decks.filter((d) => d.id !== deckId);
  }, options);
}
