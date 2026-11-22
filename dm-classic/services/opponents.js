// Opponents for Casual, Custom and Tournament (plan §5 and §7).
//
// Personal historical decks take priority once their era arrives. Shop decks
// remain available as fallbacks and explicit Custom choices. Both pools pass
// the same era, engine-support and copy-limit checks as startMatch.
//
//   premadeDecks({ era, cardRegistry, engineRegistry, banList?, products? })
//       -> [{ id, name, year, eraFrom, cards, guide, taste, template }]
//   rollCasual({ seed, era?, maxYear?, rank?, exclude?, ...ctx })
//       -> { seed, personalityId, personality, rank, era, mbti, deck, guide, aiSeed }
//   customOpponent({ personalityId, rank, era, deckId?, templateId?, seed?, ...ctx })
//       -> same shape
//   matchOptionsFor(opponent) -> { seed, opponentDeck, opponentGuide, aiContext } for startMatch
//   aiPersonality(personalityId, guideAi) -> the personality record startMatch would build
//
// ctx = { cardRegistry, engineRegistry, banList?, products? }

import CATALOG from '../data/shop-products.json' with { type: 'json' };
import HISTORICAL from '../data/opponent-decks.json' with { type: 'json' };
import { ERA_MAX, ERA_MIN, makeOrigin } from '../ai/opponent.js';
import { PERSONALITIES, PERSONALITY_IDS, resolvePersonality } from '../ai/personalities.js';
import { RANKS, resolveRank } from '../ai/ranks.js';
import { checkDeck, deckEraFrom, pickTemplate, resolveDeck, templateFromProduct } from '../ai/deck-resolver.js';
import { hashStr, makeRng, mix, toSeed } from '../ai/util.js';

/** 殿堂 (restricted) list by era: { year: { code: maxCopies } }. None is sourced yet. */
export const RESTRICTED = Object.freeze({});

const copy = (value) => JSON.parse(JSON.stringify(value));

function fail(message, code) {
  const error = new Error(message);
  error.code = code;
  throw error;
}

function checkEra(era) {
  const y = Math.trunc(Number(era));
  if (!Number.isInteger(y) || y < ERA_MIN || y > ERA_MAX) fail('Era must be a year from 2002 to 2009.', 'INVALID_ERA');
  return y;
}

function banFor(ctx, era) {
  return ctx.banList || RESTRICTED[era] || {};
}

const POOL_CACHE = new WeakMap();
const HISTORICAL_CACHE = new WeakMap();

/** Premade shop decks that are legal opponent decks in `era`. */
export function premadeDecks(ctx = {}) {
  const era = checkEra(ctx.era);
  if (!ctx.engineRegistry?.defs) fail('Load the engine card registry first.', 'NO_REGISTRY');
  const products = ctx.products || CATALOG;
  const banList = banFor(ctx, era);
  let cache = POOL_CACHE.get(ctx.engineRegistry);
  if (!cache) POOL_CACHE.set(ctx.engineRegistry, (cache = new Map()));
  const key = era + '|' + JSON.stringify(banList) + '|' + (products === CATALOG ? '' : JSON.stringify(products));
  if (cache.has(key) && ctx.cardRegistry === cache.get(key).cardRegistry) return copy(cache.get(key).list);
  const legality = { era, cardRegistry: ctx.cardRegistry, engineRegistry: ctx.engineRegistry, banList };
  const list = [];
  for (const p of products.products || products) {
    // Real historical shop decks are for players; opponents bring their own researched decks.
    if (p.kind !== 'deck' || p.origin === 'historical' || !(p.year <= era) || !p.guide?.ai) continue;
    const check = checkDeck(p.cards, legality);
    if (!check.ok) continue;
    list.push({
      id: p.id, name: p.name, year: p.year, origin: p.origin,
      eraFrom: Math.max(p.year, deckEraFrom(p.cards, legality) || p.year),
      cards: check.counts, guide: copy(p.guide), taste: copy(p.guide.ai.taste || { civs: [], labels: [] }),
      template: templateFromProduct({ ...p, cards: check.counts })
    });
  }
  cache.set(key, { cardRegistry: ctx.cardRegistry, list });
  return copy(list);
}

/** Personal historical decks resolved for this era, rank and seed. */
export function historicalDecks(ctx = {}) {
  const era = checkEra(ctx.era);
  if (!ctx.engineRegistry?.defs) fail('Load the engine card registry first.', 'NO_REGISTRY');
  const rank = resolveRank(ctx.rank).id;
  const seed = toSeed(ctx.seed ?? 0);
  const banList = banFor(ctx, era);
  let cache = HISTORICAL_CACHE.get(ctx.engineRegistry);
  if (!cache) HISTORICAL_CACHE.set(ctx.engineRegistry, (cache = new Map()));
  const key = era + '|' + rank + '|' + seed + '|' + JSON.stringify(banList);
  if (cache.has(key) && ctx.cardRegistry === cache.get(key).cardRegistry) return copy(cache.get(key).list);
  const legality = { era, rank, seed, cardRegistry: ctx.cardRegistry, engineRegistry: ctx.engineRegistry, banList };
  const list = [];
  for (const deck of HISTORICAL.decks) {
    if (deck.era > era) continue;
    const { id, name, core, flex, source, personality } = deck;
    const resolved = resolveDeck({ id, name, core, flex, provenance: 'historical', source }, legality);
    const check = checkDeck(resolved.cards, legality);
    if (!check.ok) continue;
    const taste = copy(resolvePersonality(personality).taste);
    list.push({
      id, name, year: era, eraFrom: deck.era, origin: 'historical',
      cards: check.counts, guide: { ai: { personality, taste } }, taste,
      template: {
        id, name, eraFrom: deck.era, provenance: 'historical', source, taste,
        core: Object.entries(check.counts).map(([card, n]) => ({ card, n })), flex: []
      },
      personality, source, substitutions: resolved.substitutions
    });
  }
  // Bound the cache as new Casual seeds are drawn.
  if (cache.size >= 64) cache.delete(cache.keys().next().value);
  cache.set(key, { cardRegistry: ctx.cardRegistry, list });
  return copy(list);
}

/** The personality's own deck, once its historical era arrives. */
export function personalDeck(personalityId, ctx = {}) {
  return historicalDecks(ctx).find((deck) => deck.personality === personalityId) || null;
}

/** Custom choices, with historical decks before shop decks. */
export function opponentDecks(ctx = {}) {
  return [
    ...historicalDecks(ctx).map((deck) => ({ ...deck, kind: 'historical' })),
    ...premadeDecks(ctx).map((deck) => ({ ...deck, kind: 'premade' }))
  ];
}

/** MBTI label, drawn in its own hash namespace exactly as design/opponent-mindmap.html does. */
export function makeMbti(seed) {
  const rng = makeRng(mix(toSeed(seed), hashStr('mbti')));
  return [['E', 'I'], ['S', 'N'], ['T', 'F'], ['J', 'P']].map(([a, b]) => (rng() < 0.5 ? a : b)).join('');
}

/** The personality record startMatch builds from a guide's AI plan (same merge as match-session). */
export function aiPersonality(personalityId, guideAi) {
  const base = PERSONALITIES.find((p) => p.id === personalityId);
  if (!base) fail('Unknown AI personality: ' + personalityId, 'UNKNOWN_PERSONALITY');
  const result = copy(base);
  if (!guideAi) return result;
  if (guideAi.taste) {
    result.taste = {
      labels: [...new Set([...(base.taste?.labels || []), ...(guideAi.taste.labels || [])])],
      civs: [...new Set([...(base.taste?.civs || []), ...(guideAi.taste.civs || [])])]
    };
  }
  if (Number.isFinite(guideAi.risk)) result.risk = Math.max(-1, Math.min(1, guideAi.risk));
  if (guideAi.weights) {
    result.weights = { ...base.weights };
    for (const [k, n] of Object.entries(guideAi.weights)) if (Number.isFinite(n)) result.weights[k] = n;
  }
  return result;
}

function build({ seed, personalityId, rank, era, deck, ctx }) {
  const personality = resolvePersonality(personalityId);
  const resolved = resolveDeck(deck.template, {
    era, rank, seed, cardRegistry: ctx.cardRegistry, engineRegistry: ctx.engineRegistry, banList: banFor(ctx, era)
  });
  const guide = copy(deck.guide);
  guide.ai = { ...guide.ai, personality: personalityId };
  return {
    seed,
    personalityId,
    personality: { id: personality.id, name: personality.name, lines: personality.lines.slice() },
    rank,
    era,
    mbti: makeMbti(seed),
    deck: {
      id: deck.id, name: deck.name, origin: deck.origin, cards: resolved.cards,
      provenance: resolved.provenance, substitutions: [...(deck.substitutions || []), ...resolved.substitutions]
    },
    guide,
    // Numeric uint32 shuffle seed for startMatch/createGame (the engine turns
    // non-numeric seeds into 1, so string seeds must never reach it).
    gameSeed: mix(toSeed(seed), hashStr('game-seed')),
    // AI sampling seed; never the game's shuffle seed (see match-session).
    aiSeed: 'opp:' + mix(toSeed(seed), hashStr('ai-seed'))
  };
}

function eraFor(seed, era, maxYear) {
  if (era !== undefined && era !== null) {
    const y = checkEra(era);
    if (maxYear !== undefined && maxYear !== null && y > maxYear) fail('That era is after the profile year.', 'ERA_AFTER_PROFILE_YEAR');
    return y;
  }
  const top = maxYear === undefined || maxYear === null ? ERA_MAX : checkEra(maxYear);
  const rng = makeRng(mix(toSeed(seed), hashStr('casual-era')));
  return ERA_MIN + Math.floor(rng() * (top - ERA_MIN + 1));
}

/**
 * Casual: one seeded opponent. `era` fixes the year; otherwise it is drawn
 * from 2002..maxYear (pass the profile's selectedYear as maxYear, because
 * startMatch rejects cards printed after it). `round` draws a tournament rank.
 */
export function rollCasual(opts = {}) {
  const seed = opts.seed ?? 1;
  const era = eraFor(seed, opts.era, opts.maxYear);
  const origin = makeOrigin(seed, { eraYear: era, round: opts.round, exclude: opts.exclude });
  const rank = opts.rank ? resolveRank(opts.rank).id : origin.rank;
  let deck = personalDeck(origin.personalityId, { ...opts, era, rank, seed });
  if (!deck) {
    const pool = premadeDecks({ ...opts, era });
    if (!pool.length) fail('No premade deck is legal in ' + era + '.', 'NO_OPPONENT_DECK');
    const personality = resolvePersonality(origin.personalityId);
    const template = pickTemplate({ personality, era, seed, templates: pool.map((d) => ({ ...d.template, taste: d.taste })) });
    deck = pool.find((d) => d.id === template.id);
  }
  return build({ seed, personalityId: origin.personalityId, rank, era, deck, ctx: opts });
}

/** Custom: the player chooses personality, rank, era and (optionally) the deck. */
export function customOpponent(opts = {}) {
  const personalityId = opts.personalityId;
  if (!PERSONALITY_IDS.includes(personalityId)) fail('Unknown AI personality: ' + personalityId, 'UNKNOWN_PERSONALITY');
  const rank = resolveRank(opts.rank ?? 'regular').id;
  if (!RANKS[rank]) fail('Unknown rank.', 'UNKNOWN_RANK');
  const era = checkEra(opts.era);
  const seed = opts.seed ?? hashStr('custom:' + personalityId + ':' + rank + ':' + era + ':' + (opts.deckId || opts.templateId || ''));
  const wanted = opts.deckId || opts.templateId;
  let deck;
  if (wanted) {
    deck = opponentDecks({ ...opts, era, rank, seed }).find((d) => d.id === wanted);
    if (!deck) fail('That deck is not a legal opponent deck in ' + era + '.', 'DECK_NOT_AVAILABLE');
  } else {
    deck = personalDeck(personalityId, { ...opts, era, rank, seed });
  }
  if (!deck) {
    const pool = premadeDecks({ ...opts, era });
    if (!pool.length) fail('No premade deck is legal in ' + era + '.', 'NO_OPPONENT_DECK');
    const t = pickTemplate({ personality: resolvePersonality(personalityId), era, seed, templates: pool.map((d) => ({ ...d.template, taste: d.taste })) });
    deck = pool.find((d) => d.id === t.id);
  }
  return build({ seed, personalityId, rank, era, deck, ctx: opts });
}

/** startMatch options for an opponent from rollCasual / customOpponent / a tournament entrant. */
export function matchOptionsFor(opponent, rank = opponent.rank) {
  return {
    seed: opponent.gameSeed,
    opponentDeck: copy(opponent.deck.cards),
    opponentGuide: copy(opponent.guide),
    aiContext: { rank, personality: opponent.personalityId, seed: opponent.aiSeed }
  };
}
