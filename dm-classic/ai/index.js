// DM Classic AI (plan §5). Pure ES module: Node tests import it directly and
// ai/worker.js wraps it for the browser.
//
//   think(view, ctx) -> one action from legalActions(view), or null when it is
//                       not ctx.me's decision (or the game is over).
//
//   view = observe(state, me): the only game input. Cards `me` may not see
//          have def: null; the RNG seed is hidden.
//   ctx  = { me, myDeckList, oppDeckList, personality, rank, seed }
//          myDeckList / oppDeckList: card ids of both 40-card lists (open on
//          the VS screen); personality: id from data/personalities.json (or a
//          record); rank: 'rookie' | 'regular' | 'shop_champion' | 'legend'
//          (or the display names); seed: per-decision seed (any number).
//
// The decision is deterministic in (view, ctx). Hidden cards are sampled from
// the decklists minus the visible cards with an RNG derived from the view and
// ctx.seed, so the real hidden cards can never influence the choice.
//
// Flow: untap phase -> silent skill or untapAll; an unstoppable direct attack
// is always taken; a rank-dependent chance of a mistake, which only ever picks
// the runner-up of a play or of a target / evolveSource / mode / value choice
// (attacks, blocks, S・トリガー and the end of turn are never mistakes);
// pending choices (fast policies for block / S・トリガー / breakShields, simulation for target / yesNo /
// evolveSource / ninja / saver / mode); charge (policy); plays (simulated, paid with the explicit
// `pay` lists of legalActions, never with manual tapMana); attacks or end of
// turn (simulated, with the opponent's reply as the rank asks).

import { actor, getRegistry, legalActions, power } from '../engine/index.js';
import { breaks, deckCivs, hasKw, lethalNext } from './evaluate.js';
import { NEUTRAL, resolvePersonality } from './personalities.js';
import {
  blockPolicy, breakPolicy, chargePolicy, evolvePolicy, pendingPolicy, picksByGain, targetGains, tasteScore, triggerPolicy, yesNoPolicy
} from './policies.js';
import { resolveRank } from './ranks.js';
import { makeSamples, scoreCandidates } from './search.js';
import { defIn, effCost, hashStr, makeRng, mix, PLAY_ACTIONS, toSeed } from './util.js';

export { evaluate } from './evaluate.js';
export { RANKS, RANK_ORDER, resolveRank } from './ranks.js';
export { PERSONALITIES, PERSONALITY_IDS, resolvePersonality } from './personalities.js';
export { determinize } from './search.js';

/** Most candidates that get the full sample budget; the rest are screened out on one sample first. */
const FULL_CANDIDATES = 5;
/** Most choice options simulated for a generic pending choice. */
const CHOICE_CAP = 16;
/** Follow-up plays simulated after a play, so play sequences compare fairly. */
const FOLLOW_UPS = 2;
/** Least standalone gain (evaluation units) for an evolution play to be worth making. */
const EVOLUTION_MIN_GAIN = 0.05;
/** Pending choices that are real judgments, where a rank mistake may pick the runner-up. */
const SLIP_CHOICES = new Set(['target', 'evolveSource', 'mode', 'value']);

// ------------------------------------------------------------- helpers

function sameAction(a, b) {
  if (a.type !== b.type) return false;
  if (a.type === 'choose') {
    const x = a.picks || [];
    const y = b.picks || [];
    return x.length === y.length && x.every((v, i) => v === y[i]);
  }
  return JSON.stringify(a) === JSON.stringify(b);
}

/** The legal action equal to `a` (picks compared as sets), or null. */
function matchLegal(legal, a) {
  if (!a) return null;
  return legal.find((l) => sameAction(l, a)) || null;
}

/** Deduplicate identical hand plays, retaining battlefield instance choices. */
function uniqueActions(s, list) {
  const seen = new Set();
  return list.filter((a) => {
    let k = a.type + '|';
    if (a.type === 'attack') k += a.attacker + '>' + a.target;
    else if ((a.type === 'summon' || a.type === 'cast') && a.card) k += s.cards[a.card].def + '|' + (a.evo ? a.evo.join('+') : '') + '|' + !!a.free;
    else k += JSON.stringify(a);
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

function makeInfo(reg, me, ctx) {
  const lists = [];
  lists[me] = Array.isArray(ctx.myDeckList) ? ctx.myDeckList : [];
  lists[1 - me] = Array.isArray(ctx.oppDeckList) ? ctx.oppDeckList : [];
  const civs = [deckCivs(reg, lists[0]), deckCivs(reg, lists[1])];
  const maxCost = lists.map((l) => l.reduce((m, id) => (reg.defs[id] ? Math.max(m, effCost(reg.defs[id])) : m), 0));
  return { lists, civs: civs.map((c) => (c.size ? c : null)), maxCost };
}

/** A direct attack that cannot be stopped: 0 shields and an unblockable attacker, or more attackers than blockers. */
function guaranteedLethal(s, attacks) {
  const o = 1 - s.active;
  if (s.players[o].shields.length !== 0) return null;
  const hits = attacks.filter((a) => a.target === 'player');
  if (!hits.length) return null;
  const blockers = s.players[o].battle.filter((c) => !s.cards[c].tapped && hasKw(s, c, 'blocker'));
  const free = hits.find((a) => !blockers.length || hasKw(s, a.attacker, 'unblockable'));
  if (free) return free;
  if (new Set(hits.map((a) => a.attacker)).size > blockers.length) {
    return hits.slice().sort((x, y) => power(s, x.attacker, true) - power(s, y.attacker, true))[0];
  }
  return null;
}

/** Key turn for the Legend's 2-ply: lethal in sight for either side, or few shields left. */
function keyTurn(s, me) {
  const o = 1 - me;
  return s.players[me].shields.length <= 2 || s.players[o].shields.length <= 2
    || lethalNext(s, me, o, false) === 1 || lethalNext(s, o, me, true) === 1;
}

/** With ctx.explain (an array), record the scored candidates of this decision. */
function explain(D, res) {
  if (!Array.isArray(D.explain)) return;
  for (const r of res) D.explain.push({ action: r.a, score: Math.round(r.score * 100) / 100, plan: r.plan, vals: r.vals.map((v) => Math.round(v * 100) / 100) });
}

function bestScored(res) {
  let best = null;
  for (const r of res) if (!best || r.score > best.score) best = r;
  return best;
}

/** The best result; on a rank mistake (D.slip) the runner-up, a near-optimal variation. */
function pickScored(D, res) {
  const order = res.slice().sort((x, y) => y.score - x.score);
  return (D.slip && order.length > 1 ? order[1] : order[0]) || null;
}

// ------------------------------------------------------------- decisions

function samplesOf(D) {
  if (!D.samples) D.samples = makeSamples(D.view, D.info.lists, D.R.samples, D.rng);
  return D.samples;
}

function searchOpts(D, extra) {
  return Object.assign({ Pme: D.P, Popp: NEUTRAL, info: D.info, mode: 'none', ownTurn: false, follow: 0 }, extra);
}

/** Screen many candidates on one sample without reply, then give the best few the full budget. */
function ranked(D, cands, extra) {
  const samples = samplesOf(D);
  let pool = cands;
  if (cands.length > FULL_CANDIDATES && samples.length > 1) {
    const quick = scoreCandidates(samples.slice(0, 1), cands, D.me, searchOpts(D, Object.assign({}, extra, { mode: 'none', ownTurn: false, plans: ['stop'] })));
    pool = quick.slice().sort((x, y) => y.score - x.score).slice(0, FULL_CANDIDATES).map((r) => r.a);
  }
  return scoreCandidates(samples, pool, D.me, searchOpts(D, extra));
}

function decidePending(D) {
  const { view, legal, P, rng } = D;
  const pd = view.pending;
  let policy;
  switch (pd.kind) {
    case 'block': policy = blockPolicy(view, P, rng); break;
    case 'trigger': policy = triggerPolicy(view, P); break;
    case 'breakShields': policy = breakPolicy(view, P, rng); break;
    default: policy = null;
  }
  if (policy) return matchLegal(legal, policy) || legal[0];
  // Generic choices (target / yesNo / evolveSource): simulate each option.
  const fallback = pd.kind === 'yesNo' ? yesNoPolicy(view) : pd.kind === 'evolveSource' ? evolvePolicy(view, P) : pendingPolicy(view, P, rng);
  const pref = matchLegal(legal, fallback);
  let cands = legal;
  if (cands.length > CHOICE_CAP) {
    const gains = pd.kind === 'target' ? targetGains(view, pd) : pd.options.map(() => 0);
    const g = new Map(pd.options.map((x, i) => [x, gains[i]]));
    const sum = (a) => a.picks.reduce((k, x) => k + (g.get(x) || 0), 0);
    cands = legal.slice().sort((x, y) => sum(y) - sum(x)).slice(0, CHOICE_CAP);
    if (pref && !cands.includes(pref)) cands[cands.length - 1] = pref;
  }
  const res = scoreCandidates(samplesOf(D), cands, D.me, searchOpts(D, { mode: 'none' }));
  for (const r of res) if (r.a === pref) r.score += 0.01; // the policy breaks ties
  const best = SLIP_CHOICES.has(pd.kind) ? pickScored(D, res) : bestScored(res);
  if (best) return best.a;
  if (pd.kind === 'target') return matchLegal(legal, { type: 'choose', picks: picksByGain(pd, targetGains(view, pd)) }) || legal[0];
  return pref || legal[0];
}

function decidePlay(D) {
  const { view, legal, P } = D;
  const plays = legal.filter((a) => PLAY_ACTIONS.has(a.type));
  if (!plays.length) return null;
  const cands = uniqueActions(view, plays);
  const tactical = (a) => a.type === 'cross' || a.type === 'tapAbility' || a.type === 'dynamo';
  const regular = cands.filter((a) => !tactical(a));
  const table = cands.filter(tactical);
  const res = regular.length ? ranked(D, regular, { mode: 'none', follow: FOLLOW_UPS }) : [];
  if (table.length) res.push(...ranked(D, table, { mode: 'none', follow: 0,
    plans: ['stop', 'alpha'], baselinePlans: true }));
  const kept = withoutPointlessEvolutions(D, res);
  for (const r of kept) r.score += (P.w.taste || 0) * tasteScore(P, defIn(view, r.a.card));
  explain(D, kept);
  const best = pickScored(D, kept.filter((r) => r.score > 0.05));
  return best ? best.a : null;
}

/**
 * Drop evolution plays that gain nothing. A play's score includes the follow-up
 * plays that come after it, and those do not depend on the evolution, so an
 * evolution that adds nothing ties with (or beats) the real play it precedes.
 * The evolution must therefore earn its own value: scored alone, without
 * follow-ups, against the same continuation without it (the alpha plan counts
 * attacks it enables), it has to beat doing nothing with it.
 */
function withoutPointlessEvolutions(D, res) {
  const evos = res.filter((r) => Array.isArray(r.a.evo) && r.a.evo.length);
  if (!evos.length) return res;
  const solo = ranked(D, evos.map((r) => r.a), { mode: 'none', follow: 0, plans: ['stop', 'alpha'], baselinePlans: true });
  const gain = new Map(solo.map((r) => [r.a, r.score]));
  return res.filter((r) => !evos.includes(r) || gain.get(r.a) > EVOLUTION_MIN_GAIN);
}

function decideAttack(D) {
  const { view, legal, P, R, me } = D;
  const attacks = legal.filter((a) => a.type === 'attack');
  const end = legal.find((a) => a.type === 'endTurn') || null;
  if (!attacks.length) return end || legal.find((a) => a.type === 'endMain') || legal[0];
  const cands = uniqueActions(view, attacks);
  const mode = R.reply === '2ply-key' ? 'full' : R.reply;
  const ownTurn = R.reply === '2ply-key' && keyTurn(view, me);
  const plans = R.reply === 'none' ? ['stop'] : ['stop', 'alpha'];
  const res = ranked(D, cands, { mode, ownTurn, plans });
  for (const r of res) if (r.a.target === 'player') r.score += P.w.face || 0;
  explain(D, res);
  const best = bestScored(res);
  if (end && (!best || best.score <= 0)) return end;
  return best ? best.a : attacks[0];
}

// ------------------------------------------------------------- think

/** One action for ctx.me from legalActions(view); null when it is not ctx.me's decision. */
export function think(view, ctx = {}) {
  if (!view || view.winner !== null) return null;
  const who = actor(view);
  const me = ctx.me === undefined || ctx.me === null ? who : ctx.me;
  if (who !== me) return null;
  const legal = legalActions(view);
  if (!legal.length) return null;
  if (legal.length === 1) return legal[0];
  const P = resolvePersonality(ctx.personality);
  const R = resolveRank(ctx.rank);
  const reg = getRegistry(view);
  const info = makeInfo(reg, me, ctx);
  const seed = mix(mix(hashStr(JSON.stringify(view)), toSeed(ctx.seed)), hashStr(P.id + '/' + R.id + '/' + me));
  const rng = makeRng(seed);
  const D = { view, me, legal, P, R, info, rng, samples: null, explain: ctx.explain };
  if (!view.pending && view.phase === 'untap') {
    const cands = legal.filter((a) => a.type === 'silentSkill' || a.type === 'untapAll');
    if (cands.length === 1) return cands[0];
    const best = bestScored(ranked(D, cands, { mode: 'none' }));
    return best ? best.a : cands[0];
  }
  // The win condition comes first: an unstoppable direct attack is taken at once, at every rank.
  const lethal = !view.pending && guaranteedLethal(view, legal.filter((a) => a.type === 'attack'));
  if (lethal) return lethal;
  // Its own stream, so a mistake never changes the sampled worlds of the decision.
  D.slip = R.epsilon > 0 && makeRng(mix(seed, hashStr('slip')))() < R.epsilon;
  if (view.pending) return decidePending(D);
  if (view.phase === 'charge' && !view.charged) {
    const c = matchLegal(legal, chargePolicy(view, me, P, info));
    if (c) return c;
  }
  if (view.phase === 'charge' || view.phase === 'main' || view.phase === 'attack') {
    const play = decidePlay(D);
    if (play) return play;
  }
  return decideAttack(D);
}

/** Talk line for the UI: one of the personality's lines, chosen by seed. */
export function lineFor(personality, seed) {
  const P = resolvePersonality(personality);
  if (!P.lines.length) return null;
  return P.lines[Math.floor(makeRng(seed)() * P.lines.length)];
}

export { breaks };
