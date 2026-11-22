// Grants the three practice starter decks (and their required owned card copies)
// when a player creates a new profile in town. Pure & idempotent.

export const STARTER_DECK_IDS = Object.freeze([
  'classic-fire-nature',
  'classic-water-light',
  'classic-darkness-water'
]);

const copy = (value) => JSON.parse(JSON.stringify(value));

/**
 * Add the three default starter decks to a profile and ensure its inventory owns
 * enough copies for every starter deck to be immediately playable and editable.
 */
export function grantStarterDecks(store, profileId, products, registry = null, ids = STARTER_DECK_IDS) {
  const byId = new Map((products || []).map((p) => [p.id, p]));
  const starters = ids.map((id) => byId.get(id)).filter((p) => p && p.kind === 'deck' && p.cards);
  if (!starters.length) return { addedDecks: [], profile: store.getProfile(profileId) };

  const addedDecks = [];
  const profile = store.updateProfile(profileId, (p) => {
    p.inventory ||= {};
    p.decks ||= [];
    const existingProductIds = new Set(p.decks.map((d) => d.productId).filter(Boolean));
    const existingDeckIds = new Set(p.decks.map((d) => d.id));

    for (const starter of starters) {
      const normalized = {};
      for (const [rawCode, qty] of Object.entries(starter.cards)) {
        const code = registry?.canonicalize(rawCode) || rawCode;
        normalized[code] = (normalized[code] || 0) + qty;
      }
      // Guarantee ownership of at least the copies needed by each starter deck.
      for (const [code, qty] of Object.entries(normalized)) {
        p.inventory[code] = Math.max(p.inventory[code] || 0, qty);
      }
      if (existingProductIds.has(starter.id)) continue;
      let deckId = `starter_${starter.id}`;
      let suffix = 2;
      while (existingDeckIds.has(deckId)) { deckId = `starter_${starter.id}_${suffix++}`; }
      existingDeckIds.add(deckId);
      existingProductIds.add(starter.id);
      const deck = {
        id: deckId,
        name: starter.name,
        cards: copy(normalized),
        year: starter.year,
        productId: starter.id,
        ...(starter.guide ? { guide: copy(starter.guide) } : {}),
        ...(starter.guide?.ai ? { strategy: copy(starter.guide.ai) } : {})
      };
      p.decks.push(deck);
      addedDecks.push(deck.id);
    }
  });
  return { addedDecks, profile };
}
