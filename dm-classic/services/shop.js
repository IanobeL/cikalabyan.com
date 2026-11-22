import CATALOG from '../data/shop-products.json' with { type: 'json' };
import { compileDef } from '../engine/compile.js';

const copy = (value) => structuredClone(value);
const own = (object, key) => Object.prototype.hasOwnProperty.call(object, key);
const safeId = (value) => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,95}$/.test(value);
const positive = (value) => Number.isSafeInteger(value) && value > 0;
const fail = (message) => { throw new Error(message); };

function randomUnit() {
  const value = new Uint32Array(1);
  globalThis.crypto.getRandomValues(value);
  return value[0] / 4294967296;
}

function firstYear(card) {
  const years = (card.printings || []).map((p) => Number(String(p.date).slice(0, 4))).filter((y) => y >= 2002 && y <= 2009);
  return years.length ? Math.min(...years) : Infinity;
}

function rarity(card) {
  return card.printings?.[0]?.rarity || 'C';
}

/** Pure first-printing prices; no discovery, product availability or save writes. */
export function cardValue(code, registry, products = CATALOG) {
  const canonical = registry.canonicalize(code);
  const card = canonical && registry.resolve(canonical);
  if (!card) return null;
  const pricing = products.pricing || CATALOG.pricing;
  const value = pricing.rarityValues?.[rarity(card)];
  const year = firstYear(card);
  if (!positive(value) || !Number.isFinite(year)) return null;
  if (!Number.isFinite(pricing.singleMultiplier) || pricing.singleMultiplier <= 0
    || !Number.isFinite(pricing.sellMultiplier) || pricing.sellMultiplier < 0 || pricing.sellMultiplier > 1) fail('Invalid shop pricing policy');
  const singlePrice = Math.ceil(value * pricing.singleMultiplier);
  const sellPrice = Math.floor(value * pricing.sellMultiplier);
  if (!positive(singlePrice) || !Number.isSafeInteger(sellPrice)) fail('Card price overflow');
  return { code: canonical, rarity: rarity(card), year, value, singlePrice, sellPrice };
}

/**
 * Shared saved shop. No animation owns a transaction: all paid cards and their
 * reveal order are committed in one profile update before purchase returns.
 * Supply deterministic random() in tests, not as a user-facing pack seed.
 */
export function createShop({ store, registry, products = CATALOG, random = randomUnit }) {
  if (!store?.getProfile || !store?.updateProfile || !registry?.resolve || !registry?.canonicalize) fail('Shop requires a profile store and card registry');
  const pricing = copy(products.pricing || CATALOG.pricing);
  if (![pricing.deckMultiplier, pricing.singleMultiplier].every((n) => Number.isFinite(n) && n > 0)
    || !Number.isSafeInteger(pricing.deckConvenience) || pricing.deckConvenience < 0
    || !Number.isFinite(pricing.sellMultiplier) || pricing.sellMultiplier < 0 || pricing.sellMultiplier > 1) fail('Invalid shop pricing policy');
  const catalog = new Map();
  const cards = new Map();

  const playable = (card) => !!card?.parse?.full && !compileDef(card).unsupported.length;
  // Collectible products (year packs) may hold partial cards: owned and sold, never played (2026-10-21).
  function cardFor(code, partialOk = false) {
    const canonical = registry.canonicalize(code);
    if (!canonical) fail('Unknown card code: ' + code);
    if (cards.has(canonical)) {
      const known = cards.get(canonical);
      if (!partialOk && !known.playable) fail('Shop card is not fully supported: ' + canonical);
      return known;
    }
    const card = registry.resolve(canonical);
    if (!card || (!partialOk && !playable(card))) fail('Shop card is not fully supported: ' + canonical);
    const value = pricing.rarityValues[rarity(card)];
    if (!positive(value) || !Number.isFinite(firstYear(card))) fail('Missing card pricing or release year: ' + canonical);
    const result = { code: canonical, card, value, year: firstYear(card), playable: playable(card), single: false };
    cards.set(canonical, result);
    return result;
  }

  for (const raw of products.products || products) {
    const p = copy(raw);
    if (!safeId(p.id) || catalog.has(p.id)) fail('Invalid or duplicate product ID');
    if (!['deck', 'single', 'booster'].includes(p.kind)) fail('Unknown shop product kind');
    if (!Number.isInteger(p.year) || p.year < 2002 || p.year > 2009) fail('Invalid product year');
    const historical = p.origin === 'historical' && p.kind === 'deck';
    if (p.origin !== 'game-designed' && !historical) fail('Invalid product origin');
    if (historical && (!safeId(p.set) || !Array.isArray(p.sources) || !p.sources.length
      || p.sources.some((s) => typeof s.url !== 'string' || !/^https?:\/\//.test(s.url) || typeof s.quote !== 'string' || !s.quote.trim()))) fail('Historical decks require a set and sources');
    if (own(p, 'bonus') && (!historical || !Array.isArray(p.bonus) || !p.bonus.length)) fail('Invalid historical bonus');
    if (p.kind === 'deck' || p.kind === 'single') {
      const counts = {};
      let partialCount = 0;
      for (const [code, n] of Object.entries(p.cards || {})) {
        if (!positive(n)) fail('Invalid product quantity');
        const c = cardFor(code, historical);
        if (!historical) c.single = true;
        if (!c.playable) partialCount += n;
        if (c.year > p.year) fail('Product contains a future card');
        counts[c.code] = (counts[c.code] || 0) + n;
      }
      p.cards = counts;
      const total = Object.values(counts).reduce((a, b) => a + b, 0);
      if (p.kind === 'deck' && (total !== 40 || Object.values(counts).some((n) => n > 4))) fail('Constructed decks require 40 cards and at most four copies');
      if (p.kind === 'single' && total !== 1) fail('Singles require one card');
      if (p.kind === 'deck' && (!p.guide?.summary || !p.guide?.ai)) fail('Constructed decks require a human guide and AI strategy');
      if (historical) {
        p.hasPartial = partialCount > 0;
        p.partialCount = partialCount;
        if (p.bonus) p.bonus = [...new Set(p.bonus.map((code) => {
          // Bonus collectibles need identity and era validation, but no price:
          // some sourced promos have no rarity value and are not sold singly.
          const canonical = registry.canonicalize(code);
          const card = canonical && registry.resolve(canonical);
          if (!card) fail('Unknown bonus card: ' + code);
          if (!Number.isFinite(firstYear(card)) || firstYear(card) > p.year) fail('Bonus contains a future card');
          return canonical;
        }))];
      }
      const cardValue = Object.entries(counts).reduce((sum, [code, n]) => sum + cardFor(code, historical).value * n, 0);
      p.price = Math.ceil(p.kind === 'deck' ? cardValue * pricing.deckMultiplier + pricing.deckConvenience : cardValue * pricing.singleMultiplier);
      p.priceDetail = { cardValue, multiplier: p.kind === 'deck' ? pricing.deckMultiplier : pricing.singleMultiplier, convenience: p.kind === 'deck' ? pricing.deckConvenience : 0 };
      if (p.kind === 'deck') p.strategy = copy(p.guide.ai);
    } else {
      if (own(p, 'set') && !safeId(p.set)) fail('Invalid booster set');
      if (!Array.isArray(p.slots) || !p.slots.length || !p.pool) fail('Booster requires explicit pools and slots');
      for (const [r, pool] of Object.entries(p.pool)) {
        if (!Array.isArray(pool) || !pool.length) fail('Empty booster pool');
        p.pool[r] = [...new Set(pool.map((code) => {
          const c = cardFor(code, p.collectible === true);
          if (!p.collectible) c.single = true;
          if (c.year > p.year) fail('Booster contains a future card');
          if (rarity(c.card) !== r) fail('Booster rarity does not match card');
          return c.code;
        }))];
      }
      p.cardCount = 0;
      for (const slot of p.slots) {
        if (!positive(slot.count) || slot.count > 40 || !slot.rarities || !Object.keys(slot.rarities).length) fail('Invalid booster slot');
        for (const [r, weight] of Object.entries(slot.rarities)) {
          if (!p.pool[r] || !positive(weight)) fail('Invalid rarity weight or pool');
        }
        if (!positive(Object.values(slot.rarities).reduce((sum, n) => sum + n, 0))) fail('Booster rarity weight overflow');
        p.cardCount += slot.count;
      }
      if (p.cardCount > 40) fail('Booster exceeds supported size');
    }
    if (!positive(p.price)) fail('Invalid product price');
    catalog.set(p.id, p);
  }

  const singles = new Map();
  function singleFor(code) {
    const canonical = registry.canonicalize(code);
    if (!canonical) return null;
    if (singles.has(canonical)) return singles.get(canonical);
    const card = cards.get(canonical)?.card || registry.resolve(canonical);
    if (!card || !positive(pricing.rarityValues[rarity(card)]) || !Number.isFinite(firstYear(card))) return null;
    const c = cardFor(canonical, true);
    const p = {
      id: 'single:' + canonical, name: canonical, kind: 'single', origin: 'game-designed', year: c.year,
      cards: { [canonical]: 1 }, price: Math.ceil(c.value * pricing.singleMultiplier),
      sellPrice: Math.floor(c.value * pricing.sellMultiplier),
      description: 'One fixed card; game credits only.',
      ...(c.playable ? {} : { collectible: true })
    };
    singles.set(canonical, p);
    return p;
  }

  // Curated singles remain available before discovery.
  for (const [code, c] of cards) {
    const id = 'single:' + code;
    if (!c.single || catalog.has(id)) continue;
    catalog.set(id, singleFor(code));
  }

  function discoveredCodes(profile) {
    const found = new Set();
    const hidden = new Map();
    const owned = new Map();
    const add = (code) => { const canonical = registry.canonicalize(code); if (canonical) found.add(canonical); };
    for (const [code, seen] of Object.entries(profile.discovered || {})) if (seen === 1) add(code);
    for (const pack of profile.unopened || []) {
      if (!Array.isArray(pack.codes)) continue;
      const revealed = Number.isSafeInteger(pack.revealed) ? Math.max(0, pack.revealed) : 0;
      pack.codes.slice(0, revealed).forEach(add);
      for (const code of pack.codes.slice(revealed)) {
        const canonical = registry.canonicalize(code);
        if (canonical) hidden.set(canonical, (hidden.get(canonical) || 0) + 1);
      }
    }
    for (const [code, count] of Object.entries(profile.inventory || {})) {
      const canonical = registry.canonicalize(code);
      if (canonical) owned.set(canonical, (owned.get(canonical) || 0) + count);
    }
    for (const [code, count] of owned) if (count > (hidden.get(code) || 0)) found.add(code);
    return [...found];
  }

  function discover(profile, codes) {
    profile.discovered ||= {};
    for (const code of codes) {
      const canonical = registry.canonicalize(code);
      if (canonical) profile.discovered[canonical] = 1;
    }
  }

  function profileFor(id) {
    const p = store.getProfile(id);
    if (!p) fail('Profile not found');
    return p;
  }

  function transact(profileId, requestId, signature, operation) {
    if (!safeId(requestId)) fail('A request ID of at most 96 safe characters is required');
    const key = 'shop:' + requestId;
    let response;
    // Fast path avoids both storage writes and random rolls on normal retries.
    const previous = profileFor(profileId).receipts?.[key];
    if (previous) {
      if (previous.signature !== signature) fail('Request ID was already used for a different transaction');
      return copy(previous.response);
    }
    store.updateProfile(profileId, (draft) => {
      draft.receipts ||= {};
      if (own(draft.receipts, key)) {
        if (draft.receipts[key].signature !== signature) fail('Request ID was already used for a different transaction');
        response = copy(draft.receipts[key].response);
        return;
      }
      response = operation(draft);
      draft.receipts[key] = { signature, response: copy(response) };
    });
    return copy(response);
  }

  function roll(pool) {
    const n = random();
    if (!Number.isFinite(n) || n < 0 || n >= 1) fail('Random source must return a number in [0,1)');
    return pool[Math.floor(n * pool.length)];
  }

  function packCards(p, profile) {
    const codes = [];
    const luck = profile.luck ? { pct: profile.luck.pct, upgraded: false } : null;
    if (luck && (!Number.isFinite(luck.pct) || luck.pct < 0 || luck.pct > 100)) fail('Invalid luck percentage');
    const rareSlot = p.slots.find((slot) => own(slot.rarities, 'R'));
    for (const slot of p.slots) {
      const weighted = Object.entries(slot.rarities);
      const total = weighted.reduce((sum, [, n]) => sum + n, 0);
      for (let i = 0; i < slot.count; i++) {
        const u = random();
        if (!Number.isFinite(u) || u < 0 || u >= 1) fail('Random source must return a number in [0,1)');
        let value = u * total;
        const chosen = weighted.find(([, weight]) => { value -= weight; return value < 0; });
        let r = chosen[0];
        if (luck && slot === rareSlot && i === 0) {
          const chance = random();
          if (!Number.isFinite(chance) || chance < 0 || chance >= 1) fail('Random source must return a number in [0,1)');
          const next = { R: 'VR', VR: 'SR', SR: 'UR' }[r];
          if (chance < luck.pct / 100 && p.pool[next]?.length) {
            r = next;
            luck.upgraded = true;
          }
        }
        codes.push(roll(p.pool[r]));
      }
    }
    if (luck) profile.luck = null;
    return { codes, luck };
  }

  function grant(profileId, { requestId, productId, quantity = 1 }, free = false, commit = null, premium = 1) {
    if (!positive(quantity) || quantity > 100) fail('Purchase quantity must be between 1 and 100');
    const signature = JSON.stringify(free ? ['gift', productId, !!commit] : premium === 1 ? ['purchase', productId, quantity] : ['purchase', productId, quantity, premium]);
    return transact(profileId, requestId, signature, (profile) => {
      let p = catalog.get(productId);
      if (!p && typeof productId === 'string' && productId.startsWith('single:')) {
        const code = registry.canonicalize(productId.slice(7));
        if (code && !discoveredCodes(profile).includes(code)) fail('Card not discovered yet');
        p = singleFor(code);
      }
      if (!p) fail('Unknown product');
      if (premium !== 1 && p.kind !== 'single') fail('Premium purchases require a single');
      if (free && p.kind !== 'booster') fail('Only boosters can be gifted');
      if (p.year > profile.selectedYear) fail('Product is outside the selected year');
      const cost = free ? 0 : p.price * quantity * premium;
      if (!Number.isSafeInteger(cost) || profile.currency < cost) fail('Insufficient currency');
      const granted = {};
      let luck = null;
      const packIds = [];
      const deckIds = [];
      profile.unopened ||= [];
      profile.decks ||= [];
      profile.inventory ||= {};
      for (let i = 0; i < quantity; i++) {
        if (p.kind === 'booster') {
          const pack = packCards(p, profile);
          const { codes } = pack;
          if (pack.luck) luck = pack.luck;
          const id = `pack:${requestId}:${i}`;
          if (profile.unopened.some((pack) => pack.id === id)) fail('Pack ID collision');
          profile.unopened.push({ id, productId, requestId, codes, revealed: 0 });
          packIds.push(id);
          for (const code of codes) granted[code] = (granted[code] || 0) + 1;
        } else {
          for (const [code, n] of Object.entries(p.cards)) granted[code] = (granted[code] || 0) + n;
          if (p.bonus) {
            const code = roll(p.bonus);
            granted[code] = (granted[code] || 0) + 1;
          }
          if (p.kind === 'deck') {
            const id = `deck:${requestId}:${i}`;
            if (profile.decks.some((deck) => deck.id === id)) fail('Deck ID collision');
            profile.decks.push({ id, name: p.name, cards: copy(p.cards), year: p.year, productId, guide: copy(p.guide), strategy: copy(p.strategy) });
            deckIds.push(id);
          }
        }
      }
      for (const [code, n] of Object.entries(granted)) {
        const count = (profile.inventory[code] || 0) + n;
        if (!Number.isSafeInteger(count)) fail('Inventory count overflow');
        profile.inventory[code] = count;
      }
      if (p.kind !== 'booster') discover(profile, Object.keys(granted));
      profile.currency -= cost;
      const response = { id: requestId, productId, quantity, paid: cost, granted, packIds, deckIds, deckId: deckIds[0] || null, ...(luck ? { luck } : {}) };
      if (commit && commit(profile, copy(response))?.then) fail('Gift commit must be synchronous');
      return response;
    });
  }

  return {
    discovered(profileId) { return discoveredCodes(profileFor(profileId)); },

    sellPrice(code) { return singleFor(code)?.sellPrice ?? null; },

    listProducts(profileId) {
      const profile = profileFor(profileId);
      const available = [...catalog.values()];
      for (const code of discoveredCodes(profile)) {
        if (catalog.has('single:' + code)) continue;
        const p = singleFor(code);
        if (p) available.push(p);
      }
      return available.filter((p) => p.year <= profile.selectedYear).map(copy);
    },

    purchase(profileId, request) { return grant(profileId, request); },

    buySingle(profileId, { requestId, code, premium = 1 }) {
      if (premium !== 1 && premium !== 2) fail('Single premium must be 1 or 2');
      const canonical = registry.canonicalize(code);
      if (!canonical) fail('Unknown card code: ' + code);
      return grant(profileId, { requestId, productId: 'single:' + canonical }, false, null, premium);
    },

    // The optional synchronous commit joins a caller's claim to the same save.
    gift(profileId, { requestId, productId }, commit = null) {
      if (commit !== null && typeof commit !== 'function') fail('Gift commit must be a function');
      return grant(profileId, { requestId, productId }, true, commit);
    },

    reveal(profileId, { requestId, packId, count = 1 }) {
      if (!positive(count) || count > 40) fail('Reveal count must be between 1 and 40');
      return transact(profileId, requestId, JSON.stringify(['reveal', packId, count]), (profile) => {
        const pack = profile.unopened?.find((p) => p.id === packId);
        if (!pack || !Array.isArray(pack.codes)) fail('Purchased pack not found');
        if (!Number.isSafeInteger(pack.revealed) || pack.revealed < 0 || pack.revealed > pack.codes.length) fail('Purchased pack reveal state is invalid');
        const before = pack.revealed;
        pack.revealed = Math.min(pack.codes.length, before + count);
        discover(profile, pack.codes.slice(before, pack.revealed));
        return { id: requestId, packId, cards: pack.codes.slice(before, pack.revealed), revealed: pack.revealed, complete: pack.revealed === pack.codes.length };
      });
    },

    sell(profileId, { requestId, code, count = 1 }) {
      if (!positive(count)) fail('Sale count must be positive');
      const c = cardFor(code, true);
      return transact(profileId, requestId, JSON.stringify(['sell', c.code, count]), (profile) => {
        if ((profile.inventory[c.code] || 0) < count) fail('Not enough owned copies');
        const earned = Math.floor(c.value * pricing.sellMultiplier) * count;
        if (!Number.isSafeInteger(profile.currency + earned)) fail('Currency overflow');
        discover(profile, [c.code]);
        profile.inventory[c.code] -= count;
        profile.currency += earned;
        // A saved deck is a recipe, not a second set of owned cards.
        const affectedDeckIds = profile.decks.filter((d) => (d.cards || d.counts || {})[c.code] > profile.inventory[c.code]).map((d) => d.id);
        return { id: requestId, code: c.code, count, earned, affectedDeckIds };
      });
    }
  };
}
