// Thin Web Worker wrapper around ai/index.js. Start it as a module worker:
//   const w = new Worker(new URL('./ai/worker.js', import.meta.url), { type: 'module' });
//
// Messages in -> out:
//   { type: 'init', cards, races }  -> { type: 'ready', dataVersion }
//       loads the card registry (data/cards.json + data/races.json) in the worker;
//       send it once before the first decision.
//   { id?, view, ctx }               -> { id, action }   (or { id, error })
//       view = observe(state, me): the worker never receives the real state.
//   { type: 'simulate', id?, spec }  -> { id, result }   (or { id, error })
//       a headless AI-vs-AI tournament duel (ai/simulate.js); spec comes from
//       services/tournament.js simulationSpecs and carries the dataVersion.
//
// `handle` is the whole protocol as a pure function, so Node tests can call it
// without a Worker; the binding at the bottom only runs inside a worker.

import { loadRegistry } from '../engine/index.js';
import { think } from './index.js';
import { simulateDuel } from './simulate.js';

export function handle(msg) {
  const m = msg || {};
  try {
    if (m.type === 'init') {
      const reg = loadRegistry(m.cards || [], m.races || {});
      return { type: 'ready', id: m.id, dataVersion: reg.dataVersion };
    }
    if (m.type === 'simulate') return { id: m.id, result: simulateDuel(m.spec || {}) };
    if (m.view) return { id: m.id, action: think(m.view, m.ctx || {}) };
    return { id: m.id, error: 'unknown message' };
  } catch (e) {
    return { id: m.id, error: String((e && e.message) || e) };
  }
}

const scope = typeof self !== 'undefined' ? self : null;
if (scope && typeof scope.postMessage === 'function' && typeof document === 'undefined') {
  scope.onmessage = (e) => scope.postMessage(handle(e.data));
}
