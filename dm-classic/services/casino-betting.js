// Casino C3: sealed daily fixtures, real AI duels, and ledger-only payouts.
// engine is a loaded engine registry; registry is the canonical card registry.
// simulate(spec) is an internal pure adapter, never a UI DTO or payout input.
import * as E from '../engine/index.js';
import * as AI from '../ai/index.js';
import * as OPPONENTS from './opponents.js';
import { simulateDuel } from '../ai/simulate.js';
import { checkDeck } from '../ai/deck-resolver.js';
import { hashStr, makeRng, mix } from '../ai/util.js';

export const BETTING_RULES = Object.freeze({
  version: 'casino-betting-v1', samples: 1, reply: 'none', turnCap: 40, actionCap: 4000,
  games: 512, holdoutGames: 512, minDecisive: 480, returnPercent: 92
});
const copy = value => structuredClone(value);
const require = (ok, message) => { if (!ok) throw new Error('Casino betting: ' + message); };
const canonical = value => Array.isArray(value) ? '[' + value.map(canonical).join(',') + ']'
  : value && typeof value === 'object' ? '{' + Object.keys(value).sort().map(k => JSON.stringify(k) + ':' + canonical(value[k])).join(',') + '}'
    : JSON.stringify(value);
// A replay identifier, not a security signature. Source fingerprints use SHA-256.
export const casinoDigest = value => hashStr(canonical(value)).toString(16).padStart(8, '0');
const same = (a, b) => canonical(a) === canonical(b);
const payout = (stake, odds) => Number(BigInt(stake) * BigInt(odds) / 100n);

/** Hash actual source dependencies, never the version claims in the odds file. */
export async function readCasinoFingerprints(readText) {
  const root = new URL('../', import.meta.url);
  if (!readText) {
    if (typeof process !== 'undefined' && process.versions?.node) {
      const { readFile } = await import('node:fs/promises');
      readText = url => readFile(url, 'utf8');
    } else {
      readText = async url => {
        const r = await fetch(url, { cache: 'no-store' });
        if (!r.ok) throw new Error('Cannot fingerprint ' + url);
        return r.text();
      };
    }
  }
  const cache = new Map();
  const read = async path => {
    if (!cache.has(path)) cache.set(path, Promise.resolve(readText(new URL(path, root))).then(s => s.replace(/\r\n/g, '\n')));
    return cache.get(path);
  };
  async function group(paths, recursive = true) {
    const files = new Map();
    async function visit(path) {
      if (files.has(path)) return;
      const source = await read(path);
      files.set(path, source);
      if (!recursive || !path.endsWith('.js')) return;
      // Static ES imports/exports, including side-effect imports and JSON data.
      const imports = source.matchAll(/(?:\bfrom\s*|\bimport\s*)['"](\.[^'"]+)['"]/g);
      for (const [, name] of imports) {
        const url = new URL(name, new URL(path, root));
        require(url.href.startsWith(root.href), 'Fingerprint dependency outside app');
        await visit(decodeURI(url.href.slice(root.href.length)));
      }
    }
    for (const path of paths) await visit(path);
    const bytes = new TextEncoder().encode(canonical([...files].sort(([a], [b]) => a.localeCompare(b))));
    const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes);
    return 'sha256:' + Array.from(new Uint8Array(digest), n => n.toString(16).padStart(2, '0')).join('');
  }
  return {
    engine: await group(['engine/index.js']),
    ai: await group(['ai/index.js', 'ai/simulate.js']),
    cards: await group(['data/cards.json', 'data/races.json']),
    opponents: await group(['services/opponents.js', 'services/card-codes.js']),
    casinoRules: await group(['services/casino-betting.js', 'services/casino.js', 'data/casino.json'], false),
    pricing: await group(['tools/calibrate-casino.js'], false),
    simulationMode: canonical(BETTING_RULES)
  };
}

// A missing/unreadable source fails closed for paid play; free watching survives.
export const CASINO_FINGERPRINTS = await readCasinoFingerprints().catch(() => null);

function snapshot(opponent, registry) {
  const cards = Object.entries(opponent.deck.cards).sort(([a], [b]) => a.localeCompare(b))
    .flatMap(([id, n]) => Array(n).fill(registry.resolve(id).id));
  return {
    personalityId: opponent.personalityId, name: opponent.personality.name, rankId: opponent.rank,
    deckId: opponent.deck.id, deckName: opponent.deck.name, cards, guide: copy(opponent.guide),
    provenance: copy(opponent.deck.provenance), substitutions: copy(opponent.deck.substitutions)
  };
}

/** Finite exact snapshots. Identical resolved matchups share samples across eras. */
export function buildCasinoCatalog({ registry, engine, opponents = OPPONENTS }) {
  const catalog = [];
  for (let era = 2002; era <= 2009; era++) {
    for (let slot = 0; slot < 3; slot++) {
      const ctx = { era, cardRegistry: registry, engineRegistry: engine };
      const a = opponents.rollCasual({ ...ctx, seed: 123 + slot });
      const b = opponents.rollCasual({ ...ctx, seed: 456 + slot, exclude: [a.personalityId] });
      require(a.personalityId !== b.personalityId, 'Opposing personalities must differ');
      const entrants = [a, b].map(o => snapshot(o, registry));
      const id = 'pair-' + casinoDigest(entrants);
      const existing = catalog.find(c => c.id === id);
      if (existing) {
        require(same(existing.entrants, entrants), 'Catalog digest collision');
        existing.eras.push(era);
      } else catalog.push({ id, eras: [era], entrants });
    }
  }
  return catalog;
}

/** Internal spec. Seat order is sealed; public side numbers refer to entrants. */
export function casinoSpec(pair, { seed, seat = 0, versions = CASINO_FINGERPRINTS, dataVersion, opponents = OPPONENTS } = {}) {
  const sides = seat ? [1, 0] : [0, 1];
  return {
    seed, decks: sides.map(i => copy(pair.entrants[i].cards)), sides,
    policies: sides.map(i => ({
      personality: opponents.aiPersonality(pair.entrants[i].personalityId, pair.entrants[i].guide?.ai),
      rank: { base: pair.entrants[i].rankId, samples: BETTING_RULES.samples, reply: BETTING_RULES.reply }
    })),
    turnCap: BETTING_RULES.turnCap, actionCap: BETTING_RULES.actionCap,
    versions: copy(versions), dataVersion
  };
}

function emptyResult(reason, turns = 0, actions = 0) {
  return { winner: null, turns, actions, capped: true, reason, shields: [0, 0], battle: [0, 0] };
}

/** Real simulator with public-only logs; errors/caps/draws have no winner. */
export function simulateCasino(spec, { engine, ai = AI, captureLog = true } = {}) {
  const publicLog = [];
  let last = null, count = 0, digest = 2166136261;
  try {
    require(Number.isInteger(spec.seed) && spec.seed >= 0 && spec.seed <= 0xffffffff, 'Invalid seed');
    require(same([...spec.sides].sort(), [0, 1]), 'Invalid seats');
    require(Number.isSafeInteger(spec.turnCap) && spec.turnCap > 0 && spec.turnCap <= BETTING_RULES.turnCap
      && Number.isSafeInteger(spec.actionCap) && spec.actionCap > 0 && spec.actionCap <= BETTING_RULES.actionCap, 'Invalid caps');
    const reg = engine || E.getRegistry(spec.dataVersion);
    require(reg.dataVersion === spec.dataVersion, 'Card data changed');
    for (const deck of spec.decks) for (const id of deck) {
      const def = reg.defs[id];
      require(def && !(def.unsupported || []).length && !def.evoError, 'Unsupported card');
    }
    const result = simulateDuel({ ...spec, registry: reg, sides: spec.policies }, {
      thinkFn: ai.think,
      onAction(state, action) {
        last = state;
        count++;
        digest = mix(digest, hashStr(canonical(action)));
        if (!captureLog) return;
        // Whitelist only aggregate public information. Never serialize a state,
        // action payload, instance ID, draw, shield identity, or private choice.
        const seats = spec.sides;
        const publicPlayer = p => ({
          side: seats[p], shields: state.players[p].shields.length,
          battle: state.players[p].battle.map(id => state.cards[id].def),
          mana: state.players[p].mana.map(id => state.cards[id].def),
          grave: state.players[p].grave.map(id => state.cards[id].def)
        });
        publicLog.push({ action: count, turn: state.turn, phase: state.phase,
          event: ['charge', 'summon', 'cast', 'attack', 'endTurn', 'untapAll', 'generate', 'cross', 'fortify'].includes(action.type)
            ? action.type : 'resolve',
          players: [publicPlayer(0), publicPlayer(1)].sort((a, b) => a.side - b.side) });
      }
    });
    const voided = result.capped || result.winner === 'draw' || ![0, 1].includes(result.winner) || result.reason === 'draw';
    const reorder = list => spec.sides.map((_, participant) => list[spec.sides.indexOf(participant)]);
    return { result: {
      winner: voided ? null : spec.sides[result.winner], turns: result.turns, actions: result.actions,
      capped: voided, reason: result.reason, shields: reorder(result.shields),
      battle: reorder(last ? last.players.map(p => p.battle.length) : [0, 0])
    }, publicLog, replayDigest: digest.toString(16).padStart(8, '0') };
  } catch {
    // Error text can contain private card IDs or action data.
    return { result: emptyResult('simulation-error', last?.turn || 0, count), publicLog,
      replayDigest: digest.toString(16).padStart(8, '0') };
  }
}

/** Laplace price and Wilson interval, including paired-sample uncertainty. */
export function calibrationStats(wins, voids, pairScores = []) {
  const decisive = wins[0] + wins[1], games = decisive + voids;
  const p = (wins[0] + 1) / (decisive + 2);
  const z = 1.959963984540054, n = decisive || 1, observed = wins[0] / n;
  const den = 1 + z * z / n, centre = (observed + z * z / (2 * n)) / den;
  const half = z * Math.sqrt(observed * (1 - observed) / n + z * z / (4 * n * n)) / den;
  const mean = pairScores.length ? pairScores.reduce((a, b) => a + b, 0) / pairScores.length : 0.5;
  const variance = pairScores.length > 1 ? pairScores.reduce((sum, x) => sum + (x - mean) ** 2, 0) / (pairScores.length - 1) : 0.25;
  const pairHalf = z * Math.sqrt(variance / Math.max(1, pairScores.length));
  return { games, wins: [...wins], voids, decisive, voidRate: games ? voids / games : 1,
    probability: [p, 1 - p], wilson95: [Math.max(0, centre - half), Math.min(1, centre + half)],
    paired95: [Math.max(0, mean - pairHalf), Math.min(1, mean + pairHalf)] };
}

export function priceCasino(training, holdout) {
  const oddsHundredths = training.wins.map(w => Number(BigInt(BETTING_RULES.returnPercent)
    * BigInt(training.decisive + 2) / BigInt(w + 1)));
  const hold = training.probability.map((p, i) => 1 - p * oddsHundredths[i] / 100);
  const holdoutHold = holdout.wins.map((w, i) => 1 - w / Math.max(1, holdout.decisive) * oddsHundredths[i] / 100);
  const reason = training.games !== 512 || holdout.games !== 512 ? 'sample-count'
    : training.decisive < 480 || holdout.decisive < 480 ? 'too-many-voids'
      : training.probability.some(p => p < 0.25 || p > 0.75) ? 'unbalanced'
        : holdoutHold.some(h => h < 0) ? 'holdout-player-edge' : null;
  const lo = Math.min(holdout.wilson95[0], holdout.paired95[0]);
  const hi = Math.max(holdout.wilson95[1], holdout.paired95[1]);
  return { oddsHundredths, hold, holdoutHold, eligible: reason === null, reason,
    holdoutHold95: [[1 - hi * oddsHundredths[0] / 100, 1 - lo * oddsHundredths[0] / 100],
      [1 - (1 - lo) * oddsHundredths[1] / 100, 1 - (1 - hi) * oddsHundredths[1] / 100]] };
}

export function createCasinoBetting({ casino, store, registry, engine, ai = AI, opponents = OPPONENTS, odds = null } = {}) {
  require(casino?.transact && store?.getProfile && registry?.resolve && engine?.defs && ai?.think, 'Missing dependencies');
  const catalog = buildCasinoCatalog({ registry, engine, opponents });
  const data = copy(odds);
  const versions = CASINO_FINGERPRINTS || Object.fromEntries(['engine', 'ai', 'cards', 'opponents', 'casinoRules', 'pricing', 'simulationMode'].map(k => [k, 'unverified']));
  const current = () => CASINO_FINGERPRINTS && data?.schemaVersion === 1 && data.dataVersion === engine.dataVersion
    && same(data.fingerprints, CASINO_FINGERPRINTS) && same(data.rules, BETTING_RULES);
  function calibration(pair) {
    if (!current()) return null;
    const entry = data.matchups?.find(c => c.id === pair.id && same(c.entrants, pair.entrants));
    if (!entry?.training || !entry?.holdout) return null;
    const prices = priceCasino(entry.training, entry.holdout);
    return prices.eligible && same(prices.oddsHundredths, entry.oddsHundredths) ? entry : null;
  }
  const simulate = spec => simulateCasino(spec, { engine, ai });
  const profile = id => { const p = store.getProfile(id); require(p, 'Profile not found'); return p; };
  function legal(entrants, era) {
    return entrants.every(e => checkDeck(e.cards, { era, cardRegistry: registry, engineRegistry: engine }).ok);
  }
  function ensureBoard(draft, day, ctx) {
    if (day.matches.length) return;
    const pool = catalog.filter(c => c.eras.includes(day.era));
    require(pool.length >= 3, 'No era matchup catalog');
    const rng = makeRng(ctx.subSeed('bet-board', 0, BETTING_RULES.version));
    const choices = pool.slice();
    for (let slot = 0; slot < 3; slot++) {
      const pair = choices.splice(Math.floor(rng() * choices.length), 1)[0];
      const calibrated = calibration(pair);
      const spec = casinoSpec(pair, { seed: ctx.subSeed('bet-game', slot, BETTING_RULES.version),
        seat: ctx.subSeed('bet-seat', slot, BETTING_RULES.version) & 1,
        versions, dataVersion: engine.dataVersion, opponents });
      day.matches.push({ id: 'duel-' + ctx.dayKey + '-' + slot, era: day.era, status: 'open',
        spec, entrants: copy(pair.entrants), pairId: pair.id,
        calibrationId: calibrated ? data.version + ':' + pair.id : null,
        oddsHundredths: calibrated ? copy(calibrated.oddsHundredths) : [0, 0], ticketId: null });
    }
  }
  function matchFor(draft, matchId) {
    for (const day of Object.values(draft.casino.days)) {
      const match = day.matches.find(m => m.id === matchId);
      if (match) return match;
    }
    throw new Error('Casino betting: Match not found');
  }
  function available(match, selectedYear) {
    const pair = catalog.find(c => c.id === match.pairId && same(c.entrants, match.entrants));
    const entry = pair && calibration(pair);
    return match.status === 'open' && match.ticketId === null && match.calibrationId !== null
      && entry && match.calibrationId === data.version + ':' + pair.id
      && same(match.spec.versions, versions) && same(match.oddsHundredths, entry.oddsHundredths)
      && legal(match.entrants, Math.min(match.era, selectedYear));
  }
  function ticketView(ticket) {
    return { ticketId: ticket.id, matchId: ticket.matchId, dayKey: ticket.dayKey, side: ticket.side,
      stake: ticket.stake, oddsHundredths: ticket.oddsHundredths,
      potentialGrossReturn: payout(ticket.stake, ticket.oddsHundredths), status: ticket.status,
      grossReturn: ticket.grossReturn, result: copy(ticket.result), publicLog: copy(ticket.publicLog) };
  }
  function fixResult(match) {
    if (match.resolution) return;
    // Re-running a changed engine is not the same match. Refund instead.
    match.resolution = same(match.spec.versions, versions) && CASINO_FINGERPRINTS
      ? simulate(match.spec) : { result: emptyResult('versions-changed'), publicLog: [], replayDigest: 'unavailable' };
  }
  function settleInside(draft, ctx, ticketId) {
    const ticket = Object.hasOwn(draft.casino.tickets, ticketId) && draft.casino.tickets[ticketId];
    require(ticket, 'Ticket not found');
    if (ticket.status !== 'pending') return ticketView(ticket);
    const match = matchFor(draft, ticket.matchId);
    require(match.ticketId === ticket.id && ticket.specHash === casinoDigest(match.spec), 'Ticket spec changed');
    fixResult(match);
    const { result, publicLog, replayDigest } = match.resolution;
    ticket.result = copy(result);
    ticket.publicLog = copy(publicLog);
    ticket.replayDigest = replayDigest;
    const voided = result.capped || result.winner === null;
    ctx.settlePaid(ticket.id, voided ? ticket.stake : result.winner === ticket.side ? payout(ticket.stake, ticket.oddsHundredths) : 0,
      { status: voided ? 'void' : 'settled' });
    match.status = ticket.status;
    // Keep paid logs in the ledger's bounded ticket log store only.
    delete match.resolution;
    return ticketView(ticket);
  }
  function transaction(profileId, requestId, op, fields, fn) {
    return casino.transact(profileId, { requestId, op: 'bet-' + op, fields, ruleVersion: BETTING_RULES.version }, fn);
  }
  function board(profileId) {
    // An internal revision-scoped request allows board() to initialize/advance
    // exclusively through transact, without exposing the ledger's mutating status.
    let p = profile(profileId);
    if (p.casino?.activeSession?.kind === 'bet') {
      const ticketId = p.casino.activeSession.id;
      transaction(profileId, 'bet-resume:' + casinoDigest(ticketId) + ':' + p.revision, 'resume', { ticketId },
        (draft, day, ctx) => settleInside(draft, ctx, ticketId));
      p = profile(profileId);
    }
    return transaction(profileId, 'bet-board:' + p.revision, 'board', {}, (draft, day, ctx) => {
      ensureBoard(draft, day, ctx);
      return { dayKey: ctx.dayKey, era: day.era, boardVersion: day.boardVersion, currency: draft.currency,
        budgets: ctx.allowance(), matches: day.matches.map(match => ({
          matchId: match.id, era: match.era, status: match.status, entrants: copy(match.entrants),
          oddsHundredths: copy(match.oddsHundredths), bettable: Boolean(available(match, draft.selectedYear)),
          ticket: match.ticketId ? ticketView(draft.casino.tickets[match.ticketId]) : null,
          result: copy(match.ticketId ? draft.casino.tickets[match.ticketId].result : match.resolution?.result || null)
        })) };
    });
  }
  function placeBet(profileId, { requestId, matchId, side, stake, dayKey = null, boardVersion = null } = {}) {
    return transaction(profileId, requestId, 'place', { matchId, side, stake, dayKey, boardVersion }, (draft, day, ctx) => {
      const match = day.matches.find(m => m.id === matchId);
      require(match, 'Today\'s match not found; open the board first');
      require(dayKey === null || dayKey === ctx.dayKey, 'Stale day');
      require(boardVersion === null || boardVersion === day.boardVersion, 'Stale board');
      require([0, 1].includes(side), 'Side must be 0 or 1');
      require(available(match, draft.selectedYear), 'Match is watch-only, watched, stale, or already ticketed');
      const oddsHundredths = match.oddsHundredths[side];
      require(Number.isSafeInteger(stake) && stake >= 10 && stake <= 50 && stake % 10 === 0, 'Invalid stake');
      const ticket = ctx.openPaid({ kind: 'bet', stake, maxProfit: payout(stake, oddsHundredths) - stake,
        details: { matchId, side, oddsHundredths, seed: match.spec.seed, specHash: casinoDigest(match.spec) } });
      match.ticketId = ticket.id;
      match.status = 'ticketed';
      return ticketView(ticket);
    });
  }
  function settle(profileId, { requestId, ticketId } = {}) {
    return transaction(profileId, requestId, 'settle', { ticketId }, (draft, day, ctx) => settleInside(draft, ctx, ticketId));
  }
  function watch(profileId, { matchId } = {}) {
    require(typeof matchId === 'string' && /^duel-\d{4}-\d{2}-\d{2}-[0-2]$/.test(matchId), 'Invalid match ID');
    // Close betting in a committed transaction BEFORE executing or exposing the
    // simulation. A crash between these transactions cannot reopen the match.
    transaction(profileId, 'bet-close:' + matchId, 'close', { matchId }, draft => {
      const match = matchFor(draft, matchId);
      if (match.status === 'open') match.status = 'watched';
      return { matchId };
    });
    return transaction(profileId, 'bet-watch:' + matchId, 'watch', { matchId }, (draft, day, ctx) => {
      const match = matchFor(draft, matchId);
      if (match.ticketId) {
        const ticket = settleInside(draft, ctx, match.ticketId);
        return { matchId, result: ticket.result, publicLog: ticket.publicLog };
      }
      fixResult(match);
      return { matchId, result: copy(match.resolution.result), publicLog: copy(match.resolution.publicLog) };
    });
  }
  return Object.freeze({ board, placeBet, settle, watch, simulate });
}
