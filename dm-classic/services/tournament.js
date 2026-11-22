// Tournament mode (plan §7): an 8-player single-elimination bracket saved in
// the profile (profile.tournaments[id]) through store.updateProfile.
//
//   createTournament(store, profileId, { requestId, deckId, format, era?, seed?, cardRegistry, engineRegistry })
//   getTournament(store, profileId, id)
//   activeTournament(store, profileId)                 -> the bracket the player is still in, or null
//   nextMatch(store, profileId, id)                    -> the player's match this round, or null
//   simulationSpecs(store, profileId, id, ctx)         -> [{ matchKey, spec }] AI-vs-AI duels to run
//   recordResult(store, profileId, id, { requestId, matchKey, winner, result })
//   runSimulations(store, profileId, id, ctx)          -> Node convenience: simulate + record
//   startTournamentMatch(store, profileId, id, ctx)    -> match-session view of the player's match
//   recordHumanResult(store, profileId, id, { requestId })
//   withdrawTournament(store, profileId, id, { requestId })
//
// Rules:
// * Entrants: the player plus 7 opponents rolled with services/opponents.js
//   (distinct personalities, premade shop decks legal in the era). Seats are a
//   seeded shuffle; the same seed and data give the same bracket.
// * Ranks climb: round 1 Rookie/Regular (drawn per entrant), semifinal Shop
//   Champion, final Legend (ai/opponent.js roundRanks).
// * Every write is one profile transaction. Results are recorded exactly once:
//   a request ID is a receipt (profile.receipts['tournament:<requestId>']), a
//   retry with the same request returns the stored answer, and a decided match
//   rejects a second result.
// * The player's match result is never taken from the caller: it is read from
//   the linked match-session record.
// * Prize: paid once in the same save as the result that fixes the player's
//   place. Numbers: data/tournament.json (GAME DESIGN).
// * Quit and resume: everything lives in the profile; the bracket waits between
//   rounds. withdrawTournament forfeits the current match (a loss in that round).

import CONFIG from '../data/tournament.json' with { type: 'json' };
import { checkDeck } from '../ai/deck-resolver.js';
import { ERA_MAX, ERA_MIN, roundRanks } from '../ai/opponent.js';
import { simulateDuel } from '../ai/simulate.js';
import { hashStr, makeRng, mix, shuffle, toSeed } from '../ai/util.js';
import { getMatch, resumeMatch, startMatch, surrenderMatch } from './match-session.js';
import { aiPersonality, matchOptionsFor, RESTRICTED, rollCasual } from './opponents.js';

export const TOURNAMENT_VERSION = 1;
export const TOURNAMENT_CONFIG = Object.freeze(CONFIG);
const ROUNDS = 3;
const PLACE_BY_LOSS = { 1: 'quarterfinal', 2: 'semifinal', 3: 'runnerUp' };

const copy = (value) => JSON.parse(JSON.stringify(value));
const now = () => new Date().toISOString();
const safeId = (value) => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,95}$/.test(value);

function fail(message, code = 'INVALID_TOURNAMENT') {
  const error = new Error(message);
  error.code = code;
  throw error;
}

function profileOf(store, profileId) {
  const profile = store.getProfile(profileId);
  if (!profile) fail('Profile does not exist.', 'PROFILE_NOT_FOUND');
  return profile;
}

function tournamentOf(profile, id) {
  const t = profile.tournaments?.[id];
  if (!t) fail('Tournament does not exist.', 'TOURNAMENT_NOT_FOUND');
  return t;
}

const isOpen = (t) => t.player.place === null;

export function getTournament(store, profileId, id) {
  return copy(tournamentOf(profileOf(store, profileId), id));
}

/** The tournament the player is still competing in (at most one), or null. */
export function activeTournament(store, profileId) {
  const all = Object.values(profileOf(store, profileId).tournaments || {});
  const open = all.find(isOpen);
  return open ? copy(open) : null;
}

function receiptFor(profile, requestId, signature) {
  const r = profile.receipts?.['tournament:' + requestId];
  if (!r) return null;
  if (r.signature !== signature) fail('Request ID was already used for a different tournament action.', 'REQUEST_REUSED');
  return copy(r.response);
}

function deckOf(profile, deckId) {
  const deck = Array.isArray(profile.decks) ? profile.decks.find((d) => d.id === deckId) : null;
  if (!deck) fail('Choose one of your saved decks.', 'DECK_NOT_FOUND');
  return deck;
}

function checkPlayerDeck(profile, deck, era, ctx) {
  const legal = checkDeck(deck.cards || deck.counts, { era, cardRegistry: ctx.cardRegistry, engineRegistry: ctx.engineRegistry, banList: RESTRICTED[era] || {} });
  if (!legal.ok) {
    const error = new Error('This deck cannot enter a ' + era + ' tournament: ' + legal.problems.map((p) => (p.code ? p.code + ' ' : '') + p.reason).join(', '));
    error.code = 'PLAYER_DECK_ILLEGAL';
    error.problems = legal.problems;
    throw error;
  }
  const inventory = {};
  for (const [code, n] of Object.entries(profile.inventory || {})) {
    const c = ctx.cardRegistry?.canonicalize(code) || code;
    inventory[c] = (inventory[c] || 0) + n;
  }
  for (const [code, n] of Object.entries(legal.counts)) {
    if ((inventory[code] || 0) < n) fail('Your collection does not contain enough copies of ' + code + '.', 'CARD_NOT_OWNED');
  }
  return legal.counts;
}

function matchSeed(seed, key) {
  return mix(toSeed(seed), hashStr('match:' + key));
}

function newMatch(t, round, slot, a, b) {
  const key = 'r' + round + 'm' + slot;
  return { key, round, slot, a, b, status: 'pending', winner: null, result: null, matchId: null, seed: matchSeed(t.seed, key) };
}

/** Rolls the 7 opponents. Pure in (seed, era, data). */
function rollEntrants(seed, era, ctx) {
  const used = [];
  const out = [];
  for (let k = 1; k <= CONFIG.size - 1; k++) {
    const opp = rollCasual({ ...ctx, seed: mix(toSeed(seed), hashStr('entrant:' + k)), era, round: 1, exclude: used });
    used.push(opp.personalityId);
    out.push({
      index: k, kind: 'ai', name: opp.personality.name, personalityId: opp.personalityId, mbti: opp.mbti,
      ranks: [opp.rank, ...roundRanks(2), ...roundRanks(3)],
      deck: { id: opp.deck.id, name: opp.deck.name, cards: opp.deck.cards, provenance: opp.deck.provenance, substitutions: opp.deck.substitutions },
      guide: opp.guide, aiSeed: opp.aiSeed
    });
  }
  return out;
}

export function createTournament(store, profileId, opts = {}) {
  const { requestId } = opts;
  if (!safeId(requestId)) fail('A request ID of at most 96 safe characters is required.', 'INVALID_REQUEST');
  if (!opts.engineRegistry?.defs) fail('Load the engine card registry first.', 'NO_REGISTRY');
  const format = opts.format || 'open';
  if (!['open', 'era'].includes(format)) fail('Format must be open or era.', 'INVALID_FORMAT');
  const signature = JSON.stringify(['create', format, opts.era ?? null, opts.deckId, opts.seed ?? null]);
  const profile = profileOf(store, profileId);
  const previous = receiptFor(profile, requestId, signature);
  if (previous) return getTournament(store, profileId, previous.id);
  const era = format === 'open' ? profile.selectedYear : Math.trunc(Number(opts.era));
  if (!Number.isInteger(era) || era < ERA_MIN || era > ERA_MAX) fail('Era Cup year must be from 2002 to 2009.', 'INVALID_ERA');
  if (era > profile.selectedYear) fail('An Era Cup cannot be after your selected year.', 'ERA_AFTER_PROFILE_YEAR');
  if (Object.values(profile.tournaments || {}).some(isOpen)) fail('Finish or withdraw from your current tournament first.', 'TOURNAMENT_ACTIVE');
  const deck = deckOf(profile, opts.deckId);
  checkPlayerDeck(profile, deck, era, opts);
  const fee = CONFIG.entryFee;
  if (profile.currency < fee) fail('Not enough currency for the entry fee.', 'INSUFFICIENT_CURRENCY');
  const seed = toSeed(opts.seed ?? requestId);
  const id = 't-' + requestId;
  if (!safeId(id)) fail('Request ID is too long.', 'INVALID_REQUEST');
  const entrants = [{ index: 0, kind: 'human', name: profile.name, deckId: deck.id }, ...rollEntrants(seed, era, opts)];
  const seats = shuffle(entrants.map((e) => e.index), makeRng(mix(seed, hashStr('seats'))));
  const t = {
    id, version: TOURNAMENT_VERSION, seed, format, era, createdAt: now(), updatedAt: now(),
    status: 'active', round: 1, entryFee: fee, prizes: copy(CONFIG.prizes),
    simulation: copy(CONFIG.simulation), playerDeckId: deck.id, seats, entrants, rounds: [],
    player: { place: null, withdrawn: false }, champion: null,
    prize: { amount: 0, place: null, claimed: false, claimedAt: null }
  };
  t.rounds.push([0, 1, 2, 3].map((slot) => newMatch(t, 1, slot, seats[slot * 2], seats[slot * 2 + 1])));
  store.updateProfile(profileId, (draft) => {
    draft.receipts ||= {};
    const key = 'tournament:' + requestId;
    if (Object.hasOwn(draft.receipts, key)) {
      if (draft.receipts[key].signature !== signature) fail('Request ID was already used for a different tournament action.', 'REQUEST_REUSED');
      return;
    }
    draft.tournaments ||= {};
    if (Object.hasOwn(draft.tournaments, id)) fail('Tournament already exists.', 'TOURNAMENT_EXISTS');
    if (Object.values(draft.tournaments).some(isOpen)) fail('Finish or withdraw from your current tournament first.', 'TOURNAMENT_ACTIVE');
    if (draft.currency < fee) fail('Not enough currency for the entry fee.', 'INSUFFICIENT_CURRENCY');
    draft.currency -= fee;
    draft.tournaments[id] = t;
    draft.receipts[key] = { signature, response: { id } };
  });
  return getTournament(store, profileId, id);
}

const currentMatches = (t) => t.rounds[t.round - 1] || [];
const humanIn = (m) => m.a === 0 || m.b === 0;

/** The player's match of the current round (pending or being played), or null. */
export function nextMatch(store, profileId, id) {
  const t = tournamentOf(profileOf(store, profileId), id);
  if (!isOpen(t)) return null;
  const m = currentMatches(t).find(humanIn);
  if (!m || m.status === 'done') return null;
  const opp = t.entrants[m.a === 0 ? m.b : m.a];
  return { tournamentId: t.id, round: t.round, match: copy(m), opponent: copy(opp), rank: opp.ranks[t.round - 1] };
}

function toIds(cards, cardRegistry) {
  const ids = [];
  for (const [code, n] of Object.entries(cards)) {
    const id = cardRegistry ? cardRegistry.resolve(code)?.id : code;
    if (!id) fail('Unknown card code: ' + code, 'UNKNOWN_CARD_CODE');
    for (let i = 0; i < n; i++) ids.push(id);
  }
  return ids;
}

function simRank(t, entrant) {
  const base = entrant.ranks[t.round - 1];
  const sim = t.simulation || CONFIG.simulation;
  return sim.mode === 'full' ? base : { base, ...sim.quick };
}

/** Plain-JSON specs for this round's undecided AI-vs-AI matches (send each to the worker). */
export function simulationSpecs(store, profileId, id, ctx = {}) {
  const t = tournamentOf(profileOf(store, profileId), id);
  if (t.status !== 'active') return [];
  const dataVersion = ctx.engineRegistry?.dataVersion ?? null;
  return currentMatches(t).filter((m) => m.status === 'pending' && !humanIn(m)).map((m) => {
    const ea = t.entrants[m.a], eb = t.entrants[m.b];
    return {
      matchKey: m.key,
      entrants: [m.a, m.b],
      spec: {
        dataVersion,
        decks: [toIds(ea.deck.cards, ctx.cardRegistry), toIds(eb.deck.cards, ctx.cardRegistry)],
        sides: [
          { personality: aiPersonality(ea.personalityId, ea.guide?.ai), rank: simRank(t, ea) },
          { personality: aiPersonality(eb.personalityId, eb.guide?.ai), rank: simRank(t, eb) }
        ],
        seed: m.seed,
        turnCap: (t.simulation || CONFIG.simulation).turnCap,
        actionCap: (t.simulation || CONFIG.simulation).actionCap
      }
    };
  });
}

function cleanResult(result) {
  const r = result && typeof result === 'object' ? result : {};
  const out = {};
  for (const k of ['turns', 'actions']) if (Number.isSafeInteger(r[k])) out[k] = r[k];
  if (typeof r.capped === 'boolean') out.capped = r.capped;
  if (typeof r.reason === 'string') out.reason = r.reason.slice(0, 40);
  if (Array.isArray(r.shields) && r.shields.every(Number.isSafeInteger)) out.shields = r.shields.slice(0, 2);
  return out;
}

function awardPlace(draft, t, place) {
  t.player.place = place;
  if (t.prize.claimed) return;
  const amount = t.prizes[place] || 0;
  if (!Number.isSafeInteger(draft.currency + amount)) fail('Profile currency is outside the supported range.');
  draft.currency += amount;
  t.prize = { amount, place, claimed: true, claimedAt: now() };
}

function advance(t) {
  const matches = currentMatches(t);
  if (!matches.every((m) => m.status === 'done')) return;
  if (t.round >= ROUNDS) {
    t.status = 'complete';
    t.champion = matches[0].winner;
    return;
  }
  const next = [];
  for (let slot = 0; slot < matches.length / 2; slot++) {
    next.push(newMatch(t, t.round + 1, slot, matches[slot * 2].winner, matches[slot * 2 + 1].winner));
  }
  t.rounds.push(next);
  t.round++;
}

function applyResult(draft, t, m, winner, result) {
  m.status = 'done';
  m.winner = winner;
  m.result = cleanResult(result);
  if (humanIn(m) && isOpen(t)) {
    if (winner === 0) {
      if (m.round === ROUNDS) awardPlace(draft, t, 'champion');
    } else awardPlace(draft, t, PLACE_BY_LOSS[m.round]);
  }
  advance(t);
  t.updatedAt = now();
}

/** Winner of the player's linked match (entrant index), or null while it is still running. */
function linkedWinner(profile, m) {
  if (!m.matchId) return null;
  const match = profile.matches?.[m.matchId];
  if (!match) fail('The linked match is missing.', 'MATCH_NOT_FOUND');
  if (match.status === 'active') return null;
  const opp = m.a === 0 ? m.b : m.a;
  return match.state.winner === match.playerIndex ? 0 : opp;
}

/**
 * Record one match result exactly once. For AI-vs-AI matches `winner` is the
 * entrant index (or pass `side` 0|1 = a|b). For the player's match the winner
 * comes from the linked saved match; a disagreeing `winner` is rejected.
 */
export function recordResult(store, profileId, id, opts = {}) {
  const { requestId, matchKey } = opts;
  if (!safeId(requestId)) fail('A request ID of at most 96 safe characters is required.', 'INVALID_REQUEST');
  const profile = profileOf(store, profileId);
  const t0 = tournamentOf(profile, id);
  const m0 = currentMatches(t0).find((m) => m.key === matchKey) || t0.rounds.flat().find((m) => m.key === matchKey);
  if (!m0) fail('Unknown match.', 'MATCH_NOT_FOUND');
  let winner = opts.winner ?? (opts.side === 0 ? m0.a : opts.side === 1 ? m0.b : null);
  if (humanIn(m0)) {
    const derived = linkedWinner(profile, m0);
    if (derived === null) fail('The player\'s match is not finished.', 'MATCH_NOT_FINISHED');
    if (winner !== null && winner !== derived) fail('That result does not match the saved duel.', 'RESULT_MISMATCH');
    winner = derived;
  }
  const signature = JSON.stringify(['result', id, matchKey, winner]);
  const previous = receiptFor(profile, requestId, signature);
  if (previous) return previous;
  let response;
  store.updateProfile(profileId, (draft) => {
    draft.receipts ||= {};
    const key = 'tournament:' + requestId;
    if (Object.hasOwn(draft.receipts, key)) {
      if (draft.receipts[key].signature !== signature) fail('Request ID was already used for a different tournament action.', 'REQUEST_REUSED');
      response = copy(draft.receipts[key].response);
      return;
    }
    const t = tournamentOf(draft, id);
    const m = currentMatches(t).find((x) => x.key === matchKey);
    if (!m) fail('That match is not in the current round.', 'MATCH_NOT_CURRENT');
    if (m.status === 'done') fail('That match already has a result.', 'RESULT_EXISTS');
    if (winner !== m.a && winner !== m.b) fail('The winner must be one of the two entrants.', 'INVALID_WINNER');
    applyResult(draft, t, m, winner, opts.result);
    response = { tournamentId: id, matchKey, winner, round: t.round, status: t.status, place: t.player.place, prize: copy(t.prize) };
    draft.receipts[key] = { signature, response: copy(response) };
  });
  return copy(response);
}

/** Node convenience: simulate and record every AI-vs-AI match of the current round. */
export function runSimulations(store, profileId, id, ctx = {}) {
  const out = [];
  for (const { matchKey, entrants, spec } of simulationSpecs(store, profileId, id, ctx)) {
    const result = simulateDuel({ ...spec, registry: ctx.engineRegistry }, ctx.thinkFn ? { thinkFn: ctx.thinkFn } : {});
    const winner = entrants[result.winner];
    out.push(recordResult(store, profileId, id, { requestId: 'sim-' + id + '-' + matchKey, matchKey, winner, result }));
  }
  return out;
}

/** Start (or resume) the player's match of the current round through match-session. */
export function startTournamentMatch(store, profileId, id, ctx = {}) {
  const profile = profileOf(store, profileId);
  const t = tournamentOf(profile, id);
  if (!isOpen(t)) fail('You are no longer in this tournament.', 'TOURNAMENT_OVER');
  const m = currentMatches(t).find(humanIn);
  if (!m || m.status === 'done') fail('Your next match is not ready yet.', 'NO_MATCH');
  const matchId = 'tm-' + t.id + '-' + m.key;
  if (!profile.matches?.[matchId]) {
    const deck = deckOf(profile, t.playerDeckId);
    checkPlayerDeck(profile, deck, t.era, ctx);
    const opp = t.entrants[m.a === 0 ? m.b : m.a];
    startMatch(store, profileId, {
      id: matchId, deckId: t.playerDeckId, engineRegistry: ctx.engineRegistry, cardRegistry: ctx.cardRegistry,
      ...matchOptionsFor(opp, opp.ranks[t.round - 1]), opponentDeckName: opp.deck.name, seed: m.seed
    });
  }
  if (m.matchId !== matchId) {
    store.updateProfile(profileId, (draft) => {
      const cur = currentMatches(tournamentOf(draft, id)).find((x) => x.key === m.key);
      cur.matchId = matchId;
      cur.status = 'playing';
      tournamentOf(draft, id).updatedAt = now();
    });
  }
  return { matchId, ...resumeMatch(store, profileId, matchId) };
}

/** Feed the finished linked match into the bracket (exactly once per requestId). */
export function recordHumanResult(store, profileId, id, { requestId } = {}) {
  const profile = profileOf(store, profileId);
  const t = tournamentOf(profile, id);
  const done = profile.receipts?.['tournament:' + requestId];
  if (done) return copy(done.response);
  const m = currentMatches(t).find(humanIn);
  if (!m) fail('No match for the player.', 'NO_MATCH');
  return recordResult(store, profileId, id, { requestId, matchKey: m.key, result: humanSummary(store, profileId, m) });
}

function humanSummary(store, profileId, m) {
  if (!m.matchId) return {};
  try {
    const match = getMatch(store, profileId, m.matchId);
    return { turns: match.state.turn, actions: match.step, reason: String(match.state.reason || match.status) };
  } catch { return {}; }
}

/** Quit the tournament: the current match is a forfeit loss (surrendered if it was started). */
export function withdrawTournament(store, profileId, id, { requestId } = {}) {
  if (!safeId(requestId)) fail('A request ID of at most 96 safe characters is required.', 'INVALID_REQUEST');
  const profile = profileOf(store, profileId);
  const t = tournamentOf(profile, id);
  const done = profile.receipts?.['tournament:' + requestId];
  if (done) {
    if (!done.signature.startsWith(JSON.stringify(['withdraw', id]).slice(0, -1))) fail('Request ID was already used for a different tournament action.', 'REQUEST_REUSED');
    return copy(done.response);
  }
  if (!isOpen(t)) fail('You are no longer in this tournament.', 'TOURNAMENT_OVER');
  const m = currentMatches(t).find(humanIn);
  if (m.matchId && profile.matches?.[m.matchId]?.status === 'active') surrenderMatch(store, profileId, m.matchId);
  const opp = m.a === 0 ? m.b : m.a;
  const signature = JSON.stringify(['withdraw', id, m.key]);
  let response;
  store.updateProfile(profileId, (draft) => {
    draft.receipts ||= {};
    const key = 'tournament:' + requestId;
    if (Object.hasOwn(draft.receipts, key)) fail('Request ID was already used.', 'REQUEST_REUSED');
    const tt = tournamentOf(draft, id);
    const mm = currentMatches(tt).find((x) => x.key === m.key);
    if (mm.status === 'done') fail('That match already has a result.', 'RESULT_EXISTS');
    tt.player.withdrawn = true;
    applyResult(draft, tt, mm, opp, { reason: 'forfeit' });
    response = { tournamentId: id, matchKey: m.key, winner: opp, round: tt.round, status: tt.status, place: tt.player.place, prize: copy(tt.prize) };
    draft.receipts[key] = { signature, response: copy(response) };
  });
  return copy(response);
}
