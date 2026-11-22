// Opponent deck legality and the seeded deck resolver (plan §5, variable 2).
//
// Opponent decks today are the premade shop decks (data/shop-products.json,
// kind "deck"; user decision 2026-10-20). Each one is treated as a template
// whose cards are all `core`. The resolver stays generic so later templates
// can add `flex` slots and so a premade deck that loses a card (a new 殿堂
// list, a support regression) is still repaired instead of breaking a mode.
//
//   cardStatus(code, ctx)            -> { ok, code, id, year, civs, labels, reason }
//   checkDeck(cards, ctx)            -> { ok, counts, total, problems: [{ code, reason }] }
//   resolveDeck(template, ctx)       -> { cards: {code: n}, substitutions: [...], provenance }
//   pickTemplate({ personality, era, seed, templates, ...ctx }) -> template | null
//
// ctx = { era, rank, seed, cardRegistry, engineRegistry, banList }
//   cardRegistry   services/card-codes.js registry (aliases -> canonical code)
//   engineRegistry engine loadRegistry(cards, races) result
//   banList        { code: maxCopies } (殿堂 = 1, プレミアム殿堂 = 0). No list
//                  is sourced yet, so callers pass {} (see docs/OPPONENTS.md).
//
// The legality rules mirror services/match-session.js checkAvailability, so a
// deck that passes checkDeck is accepted by startMatch for that era:
//   * the code is known and has an engine definition;
//   * raw.parse.full, no unsupported ability, no evolution-source error;
//   * the card's first verified printing year (>= 2002) is <= era.
// Template shape (plan §5):
//   { id, name, archetype, eraFrom, provenance, source?, core: [{card, n}],
//     flex: [{ slots, role, candidates: [{card, w}] }] }

import { resolveRank } from './ranks.js';
import { hashStr, labelsOf, makeRng, mix, toSeed } from './util.js';

export const DECK_SIZE = 40;
export const MAX_COPIES = 4;
const RANK_SUB = { random: 'random', weighted: 'weighted', 'top-weighted': 'top-weighted', best: 'best' };

function firstYear(raw) {
  const years = (raw.printings || []).map((p) => Number(String(p.date || '').slice(0, 4)))
    .filter((year) => Number.isInteger(year) && year >= 2002);
  return years.length ? Math.min(...years) : Infinity;
}

/** Whether one card may enter a match of this era; `code` is canonical. */
export function cardStatus(code, ctx = {}) {
  const { cardRegistry, engineRegistry } = ctx;
  if (!engineRegistry?.defs) throw new Error('cardStatus requires engineRegistry');
  const canonical = cardRegistry ? cardRegistry.canonicalize(code) : code;
  if (!canonical) return { ok: false, code, reason: 'UNKNOWN_CARD_CODE' };
  const raw = cardRegistry ? cardRegistry.resolve(canonical) : null;
  const id = raw ? raw.id : canonical;
  const def = engineRegistry.defs[id];
  if (!def) return { ok: false, code: canonical, reason: 'UNKNOWN_CARD_CODE' };
  const source = raw || def;
  const year = firstYear(source);
  const base = { code: canonical, id, year, civs: def.civs || [], labels: labelsOf(def), cost: def.cost || 0, type: def.type };
  if (!(source.parse?.full) || (def.unsupported || []).length || def.evoError) return { ok: false, ...base, reason: 'ENGINE_SUPPORT_INCOMPLETE' };
  const era = Number(ctx.era);
  if (Number.isFinite(era) && year > era) return { ok: false, ...base, reason: 'CARD_OUTSIDE_YEAR' };
  const ban = ctx.banList && Object.hasOwn(ctx.banList, canonical) ? ctx.banList[canonical] : null;
  if (ban === 0) return { ok: false, ...base, reason: 'BANNED' };
  return { ok: true, ...base, reason: null, maxCopies: ban === null ? MAX_COPIES : Math.min(MAX_COPIES, ban) };
}

function countsOf(cards, cardRegistry) {
  const source = cards?.cards || cards?.counts || cards;
  const counts = {};
  const add = (code, n) => {
    const c = (cardRegistry && cardRegistry.canonicalize(code)) || code;
    counts[c] = (counts[c] || 0) + n;
  };
  if (Array.isArray(source)) for (const code of source) add(code, 1);
  else for (const [code, n] of Object.entries(source || {})) add(code, n);
  return counts;
}

/** Full legality of a 40-card deck for an era (count, copies, engine support, year, ban list). */
export function checkDeck(cards, ctx = {}) {
  const counts = countsOf(cards, ctx.cardRegistry);
  const problems = [];
  let total = 0;
  for (const [code, n] of Object.entries(counts)) {
    total += n;
    const st = cardStatus(code, ctx);
    if (!st.ok) problems.push({ code, reason: st.reason });
    else if (n > st.maxCopies) problems.push({ code, reason: n > MAX_COPIES ? 'TOO_MANY_COPIES' : 'RESTRICTED' });
  }
  if (total !== DECK_SIZE) problems.push({ code: null, reason: 'DECK_SIZE' });
  return { ok: problems.length === 0, counts, total, problems };
}

/** Earliest era in [2002, 2009] for which the deck is legal, or null. */
export function deckEraFrom(cards, ctx = {}) {
  for (let era = 2002; era <= 2009; era++) if (checkDeck(cards, { ...ctx, era }).ok) return era;
  return null;
}

// ------------------------------------------------------------ substitution

function scoreCandidate(st, want) {
  let s = 0;
  for (const c of st.civs) if (want.civs.has(c)) s += 2;
  for (const l of st.labels) if (want.labels.has(l)) s += 1;
  if (want.type && st.type === want.type) s += 1;
  if (Number.isFinite(want.cost)) s -= Math.min(3, Math.abs((st.cost || 0) - want.cost)) * 0.5;
  return s;
}

/**
 * Choose one candidate by the rank's substitutes rule.
 *   random       uniform over legal candidates (the jank a kid brought)
 *   weighted     proportional to w × (1 + score)
 *   top-weighted weighted pick among the top quarter by score
 *   best         highest score, ties by weight then code (no randomness)
 */
function choose(cands, mode, rng) {
  if (!cands.length) return null;
  if (mode === 'random') return cands[Math.floor(rng() * cands.length)];
  const scored = cands.map((c) => ({ c, v: Math.max(0.01, (c.w || 1) * (1 + Math.max(0, c.score))) }));
  if (mode === 'best') {
    return cands.slice().sort((a, b) => b.score - a.score || (b.w || 1) - (a.w || 1) || (a.code < b.code ? -1 : 1))[0];
  }
  let pool = scored;
  if (mode === 'top-weighted') {
    pool = scored.slice().sort((a, b) => b.c.score - a.c.score || (a.c.code < b.c.code ? -1 : 1));
    pool = pool.slice(0, Math.max(1, Math.ceil(pool.length / 4)));
  }
  const total = pool.reduce((k, x) => k + x.v, 0);
  let r = rng() * total;
  for (const x of pool) {
    r -= x.v;
    if (r < 0) return x.c;
  }
  return pool[pool.length - 1].c;
}

let FILL_CACHE = new WeakMap();

/** Every engine-playable card (canonical code) of the registry, legal in `era`. */
function fillPool(ctx) {
  const reg = ctx.engineRegistry;
  let byEra = FILL_CACHE.get(reg);
  if (!byEra) FILL_CACHE.set(reg, (byEra = new Map()));
  const key = ctx.era + '|' + JSON.stringify(ctx.banList || {}) + '|' + (ctx.cardRegistry ? 'c' : 'n');
  if (byEra.has(key)) return byEra.get(key);
  const seen = new Set();
  const out = [];
  for (const id of Object.keys(reg.defs).sort()) {
    const code = ctx.cardRegistry ? ctx.cardRegistry.canonicalize(id) : id;
    if (!code || seen.has(code)) continue;
    seen.add(code);
    const def = reg.defs[id];
    if (!['creature', 'spell'].includes(def.type)) continue; // no evolution without its base
    const st = cardStatus(code, ctx);
    if (st.ok) out.push(st);
  }
  byEra.set(key, out);
  return out;
}

/**
 * Resolve a template to a legal 40-card list for (era, rank, seed).
 * Core cards are kept when legal; illegal core copies and flex slots are filled
 * by the rank's substitutes rule from the slot's candidates, then from every
 * engine-playable card of the deck's civilizations (same role first).
 */
export function resolveDeck(template, ctx = {}) {
  if (!template || !Array.isArray(template.core)) throw new Error('resolveDeck: template.core is required');
  const rank = resolveRank(ctx.rank);
  const mode = RANK_SUB[rank.substitutes] || 'weighted';
  const rng = makeRng(mix(toSeed(ctx.seed ?? 0), hashStr('deck:' + (template.id || '') + ':' + rank.id + ':' + ctx.era)));
  const counts = {};
  const caps = {};
  const substitutions = [];
  let total = 0;
  const room = (st) => (counts[st.code] || 0) < (caps[st.code] ?? st.maxCopies);
  const put = (st) => { counts[st.code] = (counts[st.code] || 0) + 1; total++; };
  const civs = new Set();
  const want = [];

  for (const { card, n } of template.core) {
    const st = cardStatus(card, ctx);
    if (st.civs) for (const c of st.civs) civs.add(c);
    let kept = 0;
    if (st.ok) for (let i = 0; i < n && room(st) && total < DECK_SIZE; i++) { put(st); kept++; }
    if (kept < n) want.push({ from: card, missing: n - kept, reason: st.ok ? 'COPY_LIMIT' : st.reason, civs: st.civs || [], labels: st.labels || [], type: st.type, cost: st.cost, role: null, candidates: [] });
  }
  for (const slot of template.flex || []) {
    want.push({ from: null, missing: slot.slots, reason: 'FLEX', civs: [], labels: slot.labels || (slot.role ? [slot.role] : []), role: slot.role || null, candidates: slot.candidates || [] });
  }
  const deckCivs = [...civs];
  for (const w of want) {
    const target = { civs: new Set(w.civs.length ? w.civs : deckCivs), labels: new Set(w.labels), type: w.type, cost: w.cost };
    for (let i = 0; i < w.missing && total < DECK_SIZE; i++) {
      let cands = w.candidates.map((c) => ({ st: cardStatus(c.card, ctx), w: c.w || 1 }))
        .filter((c) => c.st.ok && room(c.st))
        .map((c) => ({ ...c.st, w: c.w, score: scoreCandidate(c.st, target) }));
      if (!cands.length) {
        cands = fillPool(ctx).filter((st) => room(st) && st.civs.some((c) => target.civs.has(c)) && st.civs.every((c) => civs.has(c) || target.civs.has(c)))
          .map((st) => ({ ...st, w: 1, score: scoreCandidate(st, target) }));
      }
      if (!cands.length) cands = fillPool(ctx).filter(room).map((st) => ({ ...st, w: 1, score: scoreCandidate(st, target) }));
      const pick = choose(cands, mode, rng);
      if (!pick) break;
      put(pick);
      if (w.from) substitutions.push({ from: w.from, to: pick.code, reason: w.reason, rule: mode });
      else substitutions.push({ from: null, to: pick.code, reason: 'FLEX', role: w.role, rule: mode });
    }
  }
  // Final top-up (a template with fewer than 40 listed cards).
  while (total < DECK_SIZE) {
    const cands = fillPool(ctx).filter((st) => room(st) && (!civs.size || st.civs.every((c) => civs.has(c))))
      .map((st) => ({ ...st, w: 1, score: scoreCandidate(st, { civs, labels: new Set() }) }));
    const pick = choose(cands.length ? cands : fillPool(ctx).filter(room).map((st) => ({ ...st, w: 1, score: 0 })), mode, rng);
    if (!pick) throw new Error('resolveDeck: no legal card left to fill ' + (template.id || 'template'));
    put(pick);
    substitutions.push({ from: null, to: pick.code, reason: 'FILL', rule: mode });
  }
  const sorted = Object.fromEntries(Object.entries(counts).sort(([a], [b]) => (a < b ? -1 : 1)));
  return {
    id: template.id || null,
    cards: sorted,
    substitutions,
    provenance: template.provenance || 'game-design',
    source: template.source || null
  };
}

/** Template view of a premade shop deck: every card is core. */
export function templateFromProduct(product) {
  return {
    id: product.id,
    name: product.name,
    archetype: product.archetype || null,
    eraFrom: product.year,
    provenance: product.origin || 'game-designed',
    source: null,
    taste: product.guide?.ai?.taste || { civs: [], labels: [] },
    core: Object.entries(product.cards).map(([card, n]) => ({ card, n })),
    flex: []
  };
}

/** Taste fit of a template for a personality (civilization overlap counts double). */
export function tasteFit(personality, template) {
  const taste = personality?.taste || {};
  const tc = template.taste?.civs || [];
  const tl = template.taste?.labels || [];
  let s = 0;
  for (const c of taste.civs || []) if (tc.includes(c)) s += 2;
  for (const l of taste.labels || []) if (tl.includes(l)) s += 1;
  return s;
}

/**
 * Seeded template choice: eligible = eraFrom <= era; weight = 1 + taste fit.
 * A personality with no lean draws evenly.
 */
export function pickTemplate({ personality, era, seed, templates = [] } = {}) {
  const pool = templates.filter((t) => !Number.isFinite(t.eraFrom) || t.eraFrom <= era);
  if (!pool.length) return null;
  const rng = makeRng(mix(toSeed(seed ?? 0), hashStr('template:' + era + ':' + (personality?.id || ''))));
  const weights = pool.map((t) => 1 + tasteFit(personality, t));
  const total = weights.reduce((a, b) => a + b, 0);
  let r = rng() * total;
  for (let i = 0; i < pool.length; i++) {
    r -= weights[i];
    if (r < 0) return pool[i];
  }
  return pool[pool.length - 1];
}

/** Test hook: drop memoised fill pools (e.g. after reloading card data). */
export function clearResolverCache() { FILL_CACHE = new WeakMap(); }
