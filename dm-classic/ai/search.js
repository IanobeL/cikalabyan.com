// Sampling search. The AI only ever sees an observed state (hidden cards have
// def: null). `determinize` deals the unknown cards (own deck and shields, the
// opponent's hand, deck and shields) from the open decklists minus every card
// already visible, so the engine can simulate on a complete state. Candidate
// actions are scored on K such samples by simulating with the engine itself:
// the action, the choices it opens (fast policies for both sides), optional
// follow-up plays, and, as the rank asks, the opponent's reply turn.
// Budgets are counted in samples and simulated steps, never in milliseconds.

import { act, getRegistry, legalActions, power } from '../engine/index.js';
import { WIN, evaluate } from './evaluate.js';
import { fastAction, pendingPolicy, playValue } from './policies.js';
import { clone, makeRng, nextSeed, PLAY_ACTIONS, shuffle } from './util.js';

const SETTLE_CAP = 64;
const PLAYOUT_CAP = 300;
/**
 * Weight of the position right after the action when a reply is simulated:
 * it breaks ties between lines whose replies end alike (for example, every
 * line loses to the simulated reply, yet some lines resist better).
 */
const TIE = 0.15;

/**
 * A complete state for simulation from `me`'s point of view. `lists[p]` is
 * player p's decklist (card ids). Hidden instances of p get the cards of the
 * list that are not visible anywhere, dealt at random; when the list does not
 * account for every hidden card, the rest is drawn from the list (or from the
 * cards p has shown). The engine RNG is reseeded from `rng`.
 */
export function determinize(view, lists, rng) {
  const s = clone(view);
  const reg = getRegistry(s);
  const ids = Object.keys(s.cards);
  for (const p of [0, 1]) {
    const list = (lists[p] || []).filter((id) => reg.defs[id]);
    const counts = new Map();
    for (const id of list) counts.set(id, (counts.get(id) || 0) + 1);
    const hidden = [];
    const seen = [];
    for (const iid of ids) {
      const c = s.cards[iid];
      if (c.owner !== p) continue;
      if (c.def === null) {
        hidden.push(iid);
      } else {
        seen.push(c.def);
        const n = counts.get(c.def);
        if (n) counts.set(c.def, n - 1);
      }
    }
    if (!hidden.length) continue;
    const pool = [];
    for (const id of [...counts.keys()].sort()) for (let k = 0; k < counts.get(id); k++) pool.push(id);
    shuffle(pool, rng);
    const fallback = list.length ? list : seen.length ? seen : [Object.keys(reg.defs)[0]];
    while (pool.length < hidden.length) pool.push(fallback[Math.floor(rng() * fallback.length)]);
    for (let i = 0; i < hidden.length; i++) s.cards[hidden[i]].def = pool[i];
  }
  // Only masked identities are reconstructed. Public/authorized last-known
  // snapshots can contain granted races no longer present on the physical card.
  // Unknown snapshots use the sampled card, never the inaccessible real state.
  for (const scr of Object.values(s.scratch || {})) {
    if (!Array.isArray(scr.chosen)) continue;
    scr.chosen = scr.chosen.map((snapshot, i) => {
      if (snapshot !== null) return snapshot;
      const def = reg.defs[s.cards[scr.it?.[i]]?.def];
      if (!def) return null;
      return { id: def.id, ids: [def.id], type: def.type, civs: def.civs.slice(), races: def.races.slice(), raceFamilies: [], cost: def.cost };
    });
  }
  s.rng = nextSeed(rng) || 1;
  return s;
}

/** K determinized samples, each with its own seed for the simulation policies. */
export function makeSamples(view, lists, k, rng) {
  const out = [];
  for (let i = 0; i < k; i++) out.push({ state: determinize(view, lists, rng), seed: nextSeed(rng) });
  return out;
}

function personaFor(st, me, o) {
  return st.pending.player === me ? o.Pme : o.Popp;
}

/** Resolve pending choices with the fast policies until none is left (or the game ends). */
export function settle(st, me, o, rng) {
  for (let i = 0; i < SETTLE_CAP && st.winner === null && st.pending; i++) {
    const r = act(st, pendingPolicy(st, personaFor(st, me, o), rng));
    if (!r.ok) break;
    st = r.state;
  }
  return st;
}

/** Greedily play up to n more cards by static value (used to compare play sequences). */
export function followUp(st, me, o, rng, n) {
  for (let i = 0; i < n && st.winner === null && st.active === me && !st.pending; i++) {
    if (st.phase !== 'charge' && st.phase !== 'main') break;
    const a = fastAction(st, o.Pme, rng, { info: o.info });
    if (!a || !PLAY_ACTIONS.has(a.type) || playValue(st, me, a, o.Pme) <= 0) break;
    const r = act(st, a);
    if (!r.ok) break;
    st = settle(r.state, me, o, rng);
  }
  return st;
}

/**
 * The "alpha strike" continuation: after the candidate attack, every creature
 * of `me` that can still attack the player does so, weakest first (weak
 * attackers draw the blockers out), until none is left or the game ends.
 */
export function alphaStrike(st, me, o, rng) {
  const turn = st.turn;
  for (let i = 0; i < 40 && st.winner === null && st.active === me && st.turn === turn; i++) {
    st = settle(st, me, o, rng);
    if (st.winner !== null || st.pending) break;
    let best = null;
    let bp = Infinity;
    for (const a of legalActions(st)) {
      if (a.type !== 'attack' || a.target !== 'player') continue;
      const pw = power(st, a.attacker, true);
      if (pw < bp) {
        bp = pw;
        best = a;
      }
    }
    if (!best) break;
    const r = act(st, best);
    if (!r.ok) break;
    st = r.state;
  }
  return settle(st, me, o, rng);
}

/**
 * Play on from `st` (me to act on turn T): me ends the turn, the opponent plays
 * its turn with the fast player ('attacks' = no charge or plays), and the
 * simulation stops once me has untapped and drawn on turn T+2. With
 * o.ownTurn, me also plays turn T+2 with the fast player and the simulation
 * stops after the opponent's untap and draw on turn T+3.
 */
export function playOut(st, me, o, rng) {
  if (o.mode === 'none' || st.winner !== null) return st;
  const start = st.turn;
  const stopTurn = start + (o.ownTurn ? 3 : 2);
  const attacksOnly = o.mode === 'attacks';
  for (let i = 0; i < PLAYOUT_CAP && st.winner === null; i++) {
    if (!st.pending && st.turn >= stopTurn && st.phase !== 'untap') break;
    let a;
    if (st.pending) {
      a = pendingPolicy(st, personaFor(st, me, o), rng);
    } else if (st.active === me && st.turn === start) {
      a = { type: 'endTurn' };
      const r = act(st, a);
      if (r.ok) {
        st = r.state;
        continue;
      }
      a = fastAction(st, o.Pme, rng, { plays: false, info: o.info });
    } else if (st.active === me) {
      a = fastAction(st, o.Pme, rng, { info: o.info });
    } else {
      a = fastAction(st, o.Popp, rng, { plays: !attacksOnly, info: o.info });
    }
    if (!a) break;
    const r = act(st, a);
    if (!r.ok) break;
    st = r.state;
  }
  return st;
}

/** Combine per-sample values: mean, leaning to the worst (risk < 0) or best (risk > 0) sample. */
export function aggregate(vals, risk) {
  if (!vals.length) return -WIN;
  let sum = 0;
  let mn = Infinity;
  let mx = -Infinity;
  for (const v of vals) {
    sum += v;
    if (v < mn) mn = v;
    if (v > mx) mx = v;
  }
  const mean = sum / vals.length;
  if (!risk) return mean;
  return (1 - Math.abs(risk)) * mean + Math.abs(risk) * (risk < 0 ? mn : mx);
}

/**
 * Score candidate actions on the samples. o = { Pme, Popp, info, mode,
 * ownTurn, follow, plans }. Each sample's baseline is the position after
 * doing nothing more (mode 'none') or after ending the turn and the reply;
 * every candidate uses the same random stream per sample (common random
 * numbers). o.plans lists how the turn continues after the candidate:
 * 'stop' (end the turn) and/or 'alpha' (alphaStrike); a candidate scores the
 * better plan. Returns [{ a, vals, score, plan }] in candidate order.
 */
export function scoreCandidates(samples, cands, me, o) {
  const plans = o.plans && o.plans.length ? o.plans : ['stop'];
  const res = cands.map((a) => ({ a, vals: [], score: 0, plan: plans[0], byPlan: plans.map(() => []) }));
  const reply = o.mode !== 'none';
  const value = (st, immediate) => evaluate(st, me, o.Pme, o.info)
    + (reply ? TIE * evaluate(immediate, me, o.Pme, o.info) : 0);
  for (const smp of samples) {
    const dz = smp.state;
    const base = value(reply ? playOut(dz, me, o, makeRng(smp.seed + 1)) : dz, dz);
    // Table actions must earn their value over the same attack continuation
    // without that action. Otherwise a pointless re-cross can claim credit
    // for attacks or unrelated plays that were already available.
    const bases = plans.map((plan, i) => {
      if (!o.baselinePlans || plan !== 'alpha') return base;
      const rng = makeRng(smp.seed + i + 1);
      const st = alphaStrike(dz, me, o, rng);
      return value(playOut(st, me, o, rng), st);
    });
    for (const r of res) {
      const out = act(dz, r.a);
      if (!out.ok) {
        for (const v of r.byPlan) v.push(-WIN);
        continue;
      }
      const rng = makeRng(smp.seed);
      const immediate = settle(out.state, me, o, rng);
      let after = immediate;
      if (o.follow) after = followUp(after, me, o, rng, o.follow);
      plans.forEach((plan, i) => {
        const prng = makeRng(smp.seed + i + 1);
        const st = plan === 'alpha' ? alphaStrike(after, me, o, prng) : after;
        r.byPlan[i].push(value(playOut(st, me, o, prng), immediate) - bases[i]);
      });
    }
  }
  for (const r of res) {
    let best = -Infinity;
    r.byPlan.forEach((vals, i) => {
      const sc = aggregate(vals, o.Pme.risk);
      if (sc > best) {
        best = sc;
        r.score = sc;
        r.vals = vals;
        r.plan = plans[i];
      }
    });
  }
  return res;
}
