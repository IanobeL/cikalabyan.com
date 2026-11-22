// Seeded randomness. The generator state is a uint32 kept in `state.rng`, so a
// game replays identically from the same seed and actions. No Math.random.

/** Normalise any number to a uint32 seed. */
export function toSeed(x) {
  const n = Number(x);
  return Number.isFinite(n) ? (Math.trunc(n) >>> 0) : 1;
}

/** One mulberry32 step on `s.rng`; returns a float in [0, 1). Mutates `s`. */
export function next(s) {
  let t = (s.rng + 0x6D2B79F5) >>> 0;
  s.rng = t;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

/** Integer in [0, n). */
export function int(s, n) {
  return Math.floor(next(s) * n);
}

/** Fisher-Yates shuffle of `arr` in place, driven by `s.rng`. */
export function shuffle(s, arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = int(s, i + 1);
    const t = arr[i];
    arr[i] = arr[j];
    arr[j] = t;
  }
  return arr;
}

/** Pick `n` distinct items of `arr` at random (order of the result follows the draws). */
export function sample(s, arr, n) {
  const pool = arr.slice();
  const out = [];
  while (out.length < n && pool.length) out.push(pool.splice(int(s, pool.length), 1)[0]);
  return out;
}

/** Stand-alone mulberry32 generator for callers outside the state (tests, AI). */
export function makeRng(seed) {
  const box = { rng: toSeed(seed) };
  return () => next(box);
}
