// AI personalities (plan §5, variable 1): parameter presets read from
// data/personalities.json and normalised here (base weights and block policy
// filled in), so the rest of the AI can read P.w.<feature> and P.bp.<field>.

import DATA from '../data/personalities.json' with { type: 'json' };

export const BASE_WEIGHTS = Object.freeze(Object.assign({}, DATA.baseWeights));
export const BASE_BLOCK = Object.freeze(Object.assign({}, DATA.baseBlockPolicy));

/** Raw personality records in file order. */
export const PERSONALITIES = Object.freeze(DATA.personalities.map((p) => Object.freeze(p)));
export const PERSONALITY_IDS = Object.freeze(PERSONALITIES.map((p) => p.id));

const BY_ID = new Map(PERSONALITIES.map((p) => [p.id, p]));
const NORM = new Map();

function normalise(raw) {
  const w = Object.assign({}, BASE_WEIGHTS, raw.weights || {});
  const bp = Object.assign({}, BASE_BLOCK, raw.blockPolicy || {});
  if (bp.tradeMin === null || bp.tradeMin === undefined) bp.tradeMin = Infinity;
  const risk = Math.max(-1, Math.min(1, Number(raw.risk) || 0));
  const taste = {
    labels: Array.isArray(raw.taste && raw.taste.labels) ? raw.taste.labels.slice() : [],
    civs: Array.isArray(raw.taste && raw.taste.civs) ? raw.taste.civs.slice() : []
  };
  return Object.freeze({
    id: String(raw.id || 'custom'),
    name: raw.name || raw.id || 'custom',
    w: Object.freeze(w),
    bp: Object.freeze(bp),
    risk,
    taste: Object.freeze(taste),
    lines: Array.isArray(raw.lines) ? raw.lines.slice() : []
  });
}

/** The neutral personality used for simulated opponents and as the default. */
export const NEUTRAL = normalise({ id: 'neutral', name: 'neutral' });

/**
 * id | raw record | normalised personality -> normalised personality.
 * Default (undefined / null): 王者 ('champion').
 */
export function resolvePersonality(x) {
  if (x === undefined || x === null) x = 'champion';
  if (typeof x === 'string') {
    if (NORM.has(x)) return NORM.get(x);
    const raw = BY_ID.get(x);
    if (!raw) throw new Error('unknown AI personality: ' + x);
    const n = normalise(raw);
    NORM.set(x, n);
    return n;
  }
  if (typeof x === 'object') {
    if (x.w && x.bp) return x;
    return normalise(x);
  }
  throw new Error('unknown AI personality: ' + String(x));
}
