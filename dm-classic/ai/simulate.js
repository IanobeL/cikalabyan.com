// Headless AI-vs-AI duel for tournament matches the player does not play
// (plan §7). Pure and deterministic: the same spec gives the same result.
// Plain-JSON in, plain-JSON out, so ai/worker.js can run it off the main
// thread ({ type: 'simulate', spec }) after its usual { type: 'init' }.
//
//   simulateDuel(spec) -> { winner, turns, actions, capped, reason, shields }
//
// spec = {
//   dataVersion   registry loaded with loadRegistry (Node) or worker 'init'
//   registry?     a loaded registry object (Node convenience; wins over dataVersion)
//   decks         [ids0, ids1]  engine card ids, 40 each (open lists)
//   sides         [{ personality, rank }, { personality, rank }]
//                 personality: id or record; rank: id or rank-like object
//   seed          match seed; the game shuffle and the AI sampling seeds are
//                 derived from it under different hash labels
//   turnCap       game turns before the cap decides (default 40)
//   actionCap     engine actions before the cap decides (default 4000)
// }
//
// Each AI sees only observe(state, me) and both open decklists, exactly as in
// a human match. At the cap the winner is the side with more shields, then
// more creatures in the battle zone, then more cards in hand, then a seeded
// coin; `capped: true` marks such results.

import * as E from '../engine/index.js';
import { think as defaultThink } from './index.js';
import { hashStr, makeRng, mix, toSeed } from './util.js';

export const SIM_DEFAULTS = Object.freeze({ turnCap: 40, actionCap: 4000 });

function capWinner(s, seed) {
  const score = (p) => [s.players[p].shields.length, s.players[p].battle.length, s.players[p].hand.length];
  const a = score(0), b = score(1);
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] > b[i] ? 0 : 1;
  return makeRng(mix(seed, hashStr('cap-coin')))() < 0.5 ? 0 : 1;
}

export function simulateDuel(spec, { thinkFn = defaultThink, onAction = null } = {}) {
  const registry = spec.registry || E.getRegistry(spec.dataVersion);
  const decks = spec.decks;
  if (!Array.isArray(decks) || decks.length !== 2) throw new Error('simulateDuel: two decks are required');
  const seed = toSeed(spec.seed ?? 1);
  const turnCap = Number.isFinite(spec.turnCap) ? spec.turnCap : SIM_DEFAULTS.turnCap;
  const actionCap = Number.isFinite(spec.actionCap) ? spec.actionCap : SIM_DEFAULTS.actionCap;
  const sides = spec.sides || [{}, {}];
  const aiSeed = mix(seed, hashStr('sim-ai'));
  let s = E.createGame({ registry, decks, seed: mix(seed, hashStr('sim-game')) });
  let actions = 0;
  while (s.winner === null && s.turn <= turnCap && actions < actionCap) {
    const me = E.actor(s);
    const view = E.observe(s, me);
    const action = thinkFn(view, {
      me, myDeckList: decks[me], oppDeckList: decks[1 - me],
      personality: sides[me]?.personality, rank: sides[me]?.rank,
      seed: mix(aiSeed, actions)
    });
    if (!action) throw new Error('simulateDuel: AI returned no action at turn ' + s.turn);
    const r = E.act(s, action);
    if (!r.ok) throw new Error('simulateDuel: AI action rejected: ' + r.reason);
    s = r.state;
    actions++;
    if (onAction) onAction(s, action, r.events);
  }
  // A bracket needs a winner: a cap or an engine draw falls to the tiebreak.
  const capped = s.winner === null || s.winner === 'draw';
  const winner = capped ? capWinner(s, seed) : s.winner;
  return {
    winner, turns: s.turn, actions, capped,
    reason: s.winner === 'draw' ? 'draw' : capped ? (actions >= actionCap ? 'action-cap' : 'turn-cap') : (s.reason || 'win'),
    shields: [s.players[0].shields.length, s.players[1].shields.length]
  };
}
