// Small shared helpers for the AI: seeded randomness, hashing, card
// definitions from the engine registry, and AI-side card labels derived from
// the compiled ability tags (never from printed text).

import { getRegistry } from '../engine/index.js';

/** Plays the AI can deliberately choose, including PE2 table actions. */
export const PLAY_ACTIONS = new Set(['summon', 'cast', 'generate', 'cross', 'fortify', 'tapAbility', 'dynamo']);

/** FNV-1a over a string, as a uint32. */
export function hashStr(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** Mix two uint32 values into one. */
export function mix(a, b) {
  let h = (a ^ Math.imul(b >>> 0, 0x9e3779b1)) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0;
  return (h ^ (h >>> 16)) >>> 0;
}

/** Normalise any seed-like value to a uint32. */
export function toSeed(x) {
  if (typeof x === 'string') return hashStr(x);
  const n = Number(x);
  return Number.isFinite(n) ? (Math.trunc(n) >>> 0) : 0;
}

/** mulberry32 generator: () => float in [0, 1). */
export function makeRng(seed) {
  let a = toSeed(seed);
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A uint32 drawn from a generator. */
export function nextSeed(rng) {
  return Math.floor(rng() * 4294967296) >>> 0;
}

/** Fisher-Yates shuffle in place. */
export function shuffle(arr, rng) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const t = arr[i];
    arr[i] = arr[j];
    arr[j] = t;
  }
  return arr;
}

export function clone(x) {
  return JSON.parse(JSON.stringify(x));
}

export function pick(arr, rng) {
  return arr[Math.floor(rng() * arr.length)];
}

/** Index of the maximum of `score` over `list` (first one on ties), or -1. */
export function argmax(list, score) {
  let best = -1;
  let bs = -Infinity;
  for (let i = 0; i < list.length; i++) {
    const v = score(list[i], i);
    if (v > bs) {
      bs = v;
      best = i;
    }
  }
  return best;
}

export function bestOf(list, score) {
  const i = argmax(list, score);
  return i < 0 ? null : list[i];
}

/** Registry definition behind instance `iid` of state `s` (null when hidden or unknown). */
export function defIn(s, iid) {
  const c = s.cards[iid];
  if (!c || c.def === null) return null;
  return getRegistry(s).defs[c.def] || null;
}

export function isCreatureDef(def) {
  return !!def && (def.type === 'creature' || def.type === 'evolution');
}

export function effCost(def) {
  return Math.max(def.cost || 0, def.civs.length);
}

/** Breaker count of a definition ('all' counts as 3 for scoring). */
export function breakerOf(def) {
  const b = def.kw.breaker;
  if (b === 'all') return 3;
  return b || 1;
}

const LABEL_CACHE = new WeakMap();

function walkOps(node, out) {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) {
    for (const n of node) walkOps(n, out);
    return;
  }
  if (Array.isArray(node.seq)) walkOps(node.seq, out);
  if (node.op === 'seq') walkOps(node.steps || node.do, out);
  if (node.may && typeof node.may === 'object') walkOps(node.may, out);
  if (node.op === 'may') walkOps(node.do, out);
  if (typeof node.op === 'string' && node.op !== 'seq' && node.op !== 'may') out.push(node);
}

/** Every op node of a compiled definition's triggered abilities, with its trigger. */
export function opsOf(def) {
  const out = [];
  for (const ab of def.triggers || []) {
    const ops = [];
    walkOps(ab.do, ops);
    for (const op of ops) out.push({ on: ab.on, op });
  }
  return out;
}

/**
 * AI-side labels for a compiled definition, following the classify() table of
 * docs/EFFECT-TAGS.md §4 (plus the AI-only labels `discard` and `recursion`).
 * Derived from tags only, so cards without stored labels still get a taste.
 */
export function labelsOf(def) {
  if (!def) return [];
  if (LABEL_CACHE.has(def)) return LABEL_CACHE.get(def);
  const L = new Set();
  const kw = def.kw || {};
  if (kw.blocker) L.add('blocker').add('defense');
  if (kw.shield_trigger) L.add('shield_trigger');
  if (def.evo || kw.evolution || kw.evolution_v) L.add('evolution');
  if (isCreatureDef(def) && (def.power || 0) >= 5000) L.add('beater');
  if (kw.breaker === 'all' || (kw.breaker || 0) >= 2) L.add('finisher');
  if (kw.speed_attacker || kw.must_attack || (isCreatureDef(def) && effCost(def) <= 2 && (def.power || 0) >= 2000)) L.add('aggro');
  for (const { op } of opsOf(def)) {
    const sel = op.sel || {};
    const zone = sel.zone || 'battle';
    const side = sel.side || (zone === 'battle' ? 'any' : 'self');
    const hitsOpp = side === 'opp' || side === 'any';
    if (op.op === 'draw' && op.side !== 'opp') L.add('draw');
    if (op.op === 'discard_random' && op.side !== 'self') L.add('discard');
    if ((op.op === 'destroy' || (op.op === 'move' && op.to !== 'hand' && zone === 'battle')) && hitsOpp && zone === 'battle') {
      L.add(sel.count === 'all' ? 'mass_removal' : 'removal');
      if (sel.has === 'blocker') L.add('blocker_hate');
    }
    if (op.op === 'move' && zone === 'mana' && side === 'opp') L.add('mana_hate');
    if (op.op === 'move' && op.to === 'mana' && side === 'self' && zone !== 'mana') L.add('ramp');
    if ((op.op === 'tap' || (op.op === 'move' && op.to === 'hand')) && hitsOpp && zone === 'battle') L.add('tempo');
    if (op.op === 'move' && zone === 'grave' && op.to === 'hand') L.add('recursion');
  }
  const out = [...L];
  LABEL_CACHE.set(def, out);
  return out;
}
