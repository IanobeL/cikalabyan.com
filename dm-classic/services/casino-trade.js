import { compileDef } from '../engine/compile.js';
import { makeRng } from '../engine/rng.js';
import { cardValue } from './shop.js';

const VERSION = 'casino-trade-v1';
const NAMES = ['The Collector', 'The Archivist', 'The Wayfarer'];
const copy = value => structuredClone(value);
const own = (object, key) => Object.prototype.hasOwnProperty.call(object, key);
const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const integer = value => Number.isSafeInteger(value) && value >= 0;
const require = (condition, message) => { if (!condition) throw new Error('Casino trade: ' + message); };

function canonical(value, seen = new Set()) {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return JSON.stringify(value);
  if (typeof value === 'number') { require(Number.isFinite(value), 'Invalid quote number'); return JSON.stringify(value); }
  require(value && typeof value === 'object' && !seen.has(value) && seen.size < 60, 'Invalid quote JSON');
  require(Array.isArray(value) || [Object.prototype, null].includes(Object.getPrototypeOf(value)), 'Invalid quote object');
  require(!Object.getOwnPropertySymbols(value).length, 'Invalid quote keys');
  for (const [key, d] of Object.entries(Object.getOwnPropertyDescriptors(value))) {
    require(!['__proto__', 'constructor', 'prototype'].includes(key) && !d.get && !d.set
      && (d.enumerable || Array.isArray(value) && key === 'length'), 'Invalid quote property');
  }
  seen.add(value);
  const result = Array.isArray(value)
    ? '[' + Array.from(value, item => canonical(item, seen)).join(',') + ']'
    : '{' + Object.keys(value).sort().map(key => JSON.stringify(key) + ':' + canonical(value[key], seen)).join(',') + '}';
  seen.delete(value);
  return result;
}

// Content fingerprints, not authentication: this is an offline save.
function fingerprint(value) {
  const text = canonical(value);
  let a = 2166136261, b = 3339675911;
  for (let i = 0; i < text.length; i++) {
    a = Math.imul(a ^ text.charCodeAt(i), 16777619);
    b = Math.imul(b ^ text.charCodeAt(i), 2246822519);
  }
  return [a, b].map(n => (n >>> 0).toString(16).padStart(8, '0')).join('');
}

const scaled = (value, numerator, denominator, ceil = false) => {
  const n = BigInt(value) * BigInt(numerator), d = BigInt(denominator);
  const result = Number((n + (ceil ? d - 1n : 0n)) / d);
  require(integer(result), 'Trade value overflow');
  return result;
};

/**
 * board(profileId) opens/refreshes the day through a ledger transaction.
 * quote(profileId, { traderId?, offerId?, give, take }) is read-only; open board first.
 * trade(profileId, { requestId, quoteId|quote, traderId?, offerId?, give?, take? }).
 * Give/take are positive count maps. Omit trader/offer only for an unambiguous take.
 * Full quotes supply their own maps/IDs; quoteId-only calls repeat those inputs.
 * Board refreshes advance the save revision, so request quotes after refreshing.
 */
export function createCasinoTrade({ casino, store, registry, products } = {}) {
  require(casino?.transact && store?.getProfile && registry?.entries && registry?.resolve && registry?.canonicalize,
    'A casino ledger, profile store and enumerable card registry are required');

  function profileFor(id) {
    const profile = store.getProfile(id);
    require(profile, 'Profile not found');
    return profile;
  }

  function counts(input) {
    require(record(input) && Object.keys(input).length, 'Give and take must be nonempty count maps');
    const result = {};
    for (const [alias, count] of Object.entries(input)) {
      const code = registry.canonicalize(alias);
      require(code && registry.resolve(code), 'Unknown card: ' + alias);
      require(integer(count) && count > 0, 'Quantities must be positive safe integers');
      const total = (result[code] || 0) + count;
      require(integer(total), 'Quantity overflow');
      result[code] = total;
    }
    return Object.fromEntries(Object.entries(result).sort(([a], [b]) => a.localeCompare(b)));
  }

  let content;
  function catalog() {
    if (content) return content;
    const values = {}, definitions = [];
    const codes = [...new Set(registry.entries().map(entry => registry.canonicalize(entry.code)).filter(Boolean))].sort();
    for (const code of codes) {
      const card = registry.resolve(code);
      if (!card?.parse?.full || !['C', 'U', 'R'].includes(card.printings?.[0]?.rarity)
        || compileDef(card).unsupported.length) continue;
      const price = cardValue(code, registry, products);
      if (!price || price.sellPrice <= 0) continue;
      const midpoint = Number((BigInt(price.singlePrice) + BigInt(price.sellPrice)) / 2n);
      require(integer(midpoint) && midpoint > 0, 'Invalid reference value');
      values[code] = { ...price, midpoint, wantedCredit: scaled(midpoint, 110, 100), ask: scaled(midpoint, 120, 100, true) };
      definitions.push([code, card]);
    }
    content = { values, contentVersion: fingerprint(definitions), pricingVersion: fingerprint(values) };
    return content;
  }

  function initialize(day, ctx) {
    if (day.tradeBoard) return;
    require(day.traders.length === 0, 'Saved traders lack a pricing snapshot');
    const source = catalog();
    const values = Object.fromEntries(Object.entries(source.values).filter(([, value]) => value.year <= day.era));
    const pool = Object.keys(values).sort();
    require(pool.length >= 5, 'At least five supported, priced C/U/R cards are needed');
    const signature = VERSION + ':' + fingerprint({ era: day.era, content: source.contentVersion, pricing: source.pricingVersion, pool });
    day.tradeBoard = { version: VERSION, signature, contentVersion: source.contentVersion,
      pricingVersion: source.pricingVersion, values };
    // The ledger supplies the persisted root/day namespace shared by C2/C3/C4.
    const random = makeRng(ctx.subSeed('trade', 0, VERSION));
    day.traders = NAMES.map((name, index) => {
      const remaining = pool.slice(), chosen = [];
      for (let i = 0; i < 5; i++) chosen.push(remaining.splice(Math.floor(random() * remaining.length), 1)[0]);
      const wants = chosen.slice(0, 2);
      return { id: 'trader-' + (index + 1), name, wants,
        offers: chosen.slice(2).map((code, i) => ({ id: 'offer-' + (i + 1), code, quantity: 1, ask: values[code].ask })),
        creditByCode: Object.fromEntries(pool.map(code => [code, wants.includes(code) ? values[code].wantedCredit : values[code].midpoint])) };
    });
  }

  function snapshot(day) {
    const saved = day?.tradeBoard;
    require(saved?.version === VERSION && record(saved.values) && day.traders.length === 3, 'Open a supported trading board first');
    return saved;
  }

  function protection(profile) {
    const owned = {}, hidden = {}, decks = {}, known = new Set();
    const add = (map, alias, count) => {
      const code = registry.canonicalize(alias) || alias;
      require(integer(count) && integer((map[code] || 0) + count), 'Invalid saved card count');
      map[code] = (map[code] || 0) + count;
    };
    for (const [code, count] of Object.entries(profile.inventory)) add(owned, code, count);
    for (const [alias, seen] of Object.entries(profile.discovered || {})) {
      const code = registry.canonicalize(alias);
      if (seen === 1 && code) known.add(code);
    }
    for (const pack of profile.unopened || []) {
      require(Array.isArray(pack.codes) && integer(pack.revealed) && pack.revealed <= pack.codes.length, 'Invalid unopened pack');
      for (const alias of pack.codes.slice(0, pack.revealed)) {
        const code = registry.canonicalize(alias);
        if (code) known.add(code);
      }
      for (const code of pack.codes.slice(pack.revealed)) add(hidden, code, 1);
    }
    for (const deck of profile.decks || []) {
      const recipe = {};
      for (const [code, count] of Object.entries(deck.cards || deck.counts || {})) add(recipe, code, count);
      for (const [code, count] of Object.entries(recipe)) decks[code] = Math.max(decks[code] || 0, count);
    }
    for (const [code, count] of Object.entries(owned)) if (count > (hidden[code] || 0)) known.add(code);
    return { owned, hidden, decks, known };
  }

  function cardView(code, profile, saved, protectedState) {
    const { owned, hidden, decks } = protectedState;
    const visible = Math.max(0, (owned[code] || 0) - (hidden[code] || 0));
    const reserved = decks[code] || 0;
    const price = saved.values[code];
    const card = registry.resolve(code);
    const partial = !!card && (!card.parse?.full || compileDef(card).unsupported.length > 0);
    const eligible = !!price && !partial;
    const available = eligible ? Math.max(0, visible - reserved) : 0;
    return { code, owned: visible, protectedCopies: visible - available, reservedForDecks: reserved,
      partial, eligible, available, protected: visible > available };
  }

  function budgets(value) {
    return Object.fromEntries(['trades', 'givenCopies', 'takenCopies', 'takenSingleValue'].map(key => [key, copy(value[key])]));
  }

  function view(profile, day, ctx) {
    const saved = snapshot(day), state = protection(profile);
    return { dayKey: ctx.dayKey, era: day.era, selectedYear: profile.selectedYear, boardVersion: saved.signature,
      pricingVersion: saved.pricingVersion, budgets: budgets(ctx.allowance()),
      unopenedProtected: Object.values(state.hidden).some(n => n > 0),
      inventory: [...state.known].sort().map(code => cardView(code, profile, saved, state)),
      traders: day.traders.map(trader => ({ id: trader.id, name: trader.name,
        wants: trader.wants.map(code => ({ ...cardView(code, profile, saved, state), credit: trader.creditByCode[code] })),
        offers: trader.offers.map(offer => ({ ...cardView(offer.code, profile, saved, state),
          id: offer.id, quantity: offer.quantity, ask: offer.ask, singlePrice: saved.values[offer.code].singlePrice,
          disabled: offer.quantity === 0 || saved.values[offer.code].year > profile.selectedYear })) })) };
  }

  function requestFields(request) {
    require(record(request), 'Invalid trade request');
    const give = counts(request.give), take = counts(request.take);
    require(Object.keys(take).length === 1 && Object.values(take)[0] === 1, 'Take exactly one offered copy');
    require(!own(give, Object.keys(take)[0]), 'Cannot give and take the same card');
    for (const key of ['traderId', 'offerId']) require(request[key] === undefined || typeof request[key] === 'string', 'Invalid ' + key);
    return { give, take, traderId: request.traderId ?? null, offerId: request.offerId ?? null };
  }

  function quoteFor(profile, day, dayKey, fields) {
    const saved = snapshot(day), state = protection(profile);
    const code = Object.keys(fields.take)[0];
    const matches = day.traders.flatMap(trader => trader.offers.map(offer => ({ trader, offer })))
      .filter(({ trader, offer }) => offer.code === code && (fields.traderId === null || trader.id === fields.traderId)
        && (fields.offerId === null || offer.id === fields.offerId));
    require(matches.length === 1, 'Select one trader and offer for this card');
    const { trader, offer } = matches[0];
    require(offer.quantity === 1, 'Offer stock is gone');
    const takeView = cardView(code, profile, saved, state);
    require(takeView.eligible && saved.values[code].year <= profile.selectedYear, 'Offer is outside the selected year or unsupported');
    require(integer((state.owned[code] || 0) + 1), 'Inventory count overflow');
    const lines = Object.entries(fields.give).map(([code, count]) => {
      const available = cardView(code, profile, saved, state);
      require(available.eligible, 'Card is outside the trading pool: ' + code);
      require(available.available >= count, 'Not enough unprotected copies: ' + code);
      const credit = trader.creditByCode[code];
      require(integer(credit) && credit > 0 && integer(credit * count), 'Invalid give value');
      return { ...available, count, credit, total: credit * count, wanted: trader.wants.includes(code) };
    });
    const givenCopies = lines.reduce((sum, line) => sum + line.count, 0);
    const credit = lines.reduce((sum, line) => sum + line.total, 0);
    require(integer(givenCopies) && integer(credit), 'Trade total overflow');
    require(credit >= offer.ask, 'Insufficient trade value');
    const payload = { profileId: profile.id, revision: profile.revision, dayKey, version: VERSION,
      boardVersion: saved.signature, pricingVersion: saved.pricingVersion,
      traderId: trader.id, offerId: offer.id, give: fields.give, take: fields.take, lines,
      givenCopies, takenCopies: 1, takenSingleValue: saved.values[code].singlePrice,
      credit, ask: offer.ask, unusedValue: credit - offer.ask,
      resultingInventory: Object.fromEntries([...lines.map(line => [line.code, line.owned - line.count]), [code, takeView.owned + 1]]) };
    return { ...payload, quoteId: 'trade-quote:' + fingerprint(payload) };
  }

  return Object.freeze({
    board(profileId) {
      const profile = profileFor(profileId);
      let result;
      const opened = casino.transact(profileId, { requestId: 'trade-board:' + profile.revision, op: 'tradeBoard', ruleVersion: VERSION,
        expectedRevision: profile.revision }, (draft, day, ctx) => {
        initialize(day, ctx);
        result = view(draft, day, ctx);
        // Do not duplicate the player's whole binder in every opening receipt.
        return { dayKey: ctx.dayKey, budgets: result.budgets };
      });
      return result || view(profile, profile.casino.days[opened.dayKey],
        { dayKey: opened.dayKey, allowance: () => opened.budgets });
    },

    quote(profileId, request) {
      const fields = requestFields(request), profile = profileFor(profileId);
      const dayKey = profile.casino?.latestDayKey;
      return quoteFor(profile, profile.casino?.days[dayKey], dayKey, fields);
    },

    trade(profileId, request = {}) {
      const quoted = request.quote;
      if (quoted !== undefined) {
        require(record(quoted), 'Invalid quote');
        const { quoteId, ...payload } = quoted;
        require(quoteId === 'trade-quote:' + fingerprint(payload), 'Quote values were changed');
      }
      const fields = requestFields({ ...quoted, ...request });
      const quoteId = request.quoteId ?? quoted?.quoteId;
      require(typeof quoteId === 'string' && /^trade-quote:[0-9a-f]{16}$/.test(quoteId), 'A valid quote ID is required');
      require(!quoted || quoteId === quoted.quoteId, 'Conflicting quote IDs');
      return casino.transact(profileId, { requestId: request.requestId, op: 'trade', ruleVersion: VERSION,
        fields: { ...fields, quoteId } }, (draft, day, ctx) => {
        const current = quoteFor(draft, day, ctx.dayKey, fields);
        require(current.quoteId === quoteId, 'Stale quote; request a fresh quote');
        const code = Object.keys(fields.take)[0];
        const owned = protection(draft).owned;
        const allowance = ctx.recordTrade(current);
        // Stores normally canonicalize inventory; also handle legacy alias keys.
        for (const alias of Object.keys(draft.inventory)) {
          const canonicalCode = registry.canonicalize(alias);
          if (own(fields.give, canonicalCode) || canonicalCode === code) delete draft.inventory[alias];
        }
        for (const [given, count] of Object.entries(fields.give)) {
          if (owned[given] > count) draft.inventory[given] = owned[given] - count;
        }
        draft.inventory[code] = (owned[code] || 0) + 1;
        draft.discovered ||= {};
        draft.discovered[code] = 1;
        const trader = day.traders.find(item => item.id === current.traderId);
        trader.offers.find(item => item.id === current.offerId).quantity = 0;
        return { id: request.requestId, quoteId, dayKey: ctx.dayKey, traderId: trader.id, offerId: current.offerId,
          given: fields.give, taken: fields.take, credit: current.credit, ask: current.ask, unusedValue: current.unusedValue,
          currency: draft.currency, budgets: budgets(allowance) };
      });
    }
  });
}
