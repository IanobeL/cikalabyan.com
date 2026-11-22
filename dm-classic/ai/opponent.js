// Opponent origin (plan §5, variable 3): a seeded personality, skill rank and
// era year. The deck template (variable 2) and the deck resolver come later.
//
//   makeOrigin(seed, { round?, eraYear?, exclude? }) -> { personalityId, rank, eraYear }
//
// rank is a rank id ('rookie' | 'regular' | 'shop_champion' | 'legend', see
// ai/ranks.js). Tournament rounds climb ranks: the first round draws Rookie or
// Regular, the semifinal Shop Champion, the final Legend. Without a round
// (casual), the rank is weighted toward the middle. eraYear is 2002–2009.

import { PERSONALITY_IDS } from './personalities.js';
import { hashStr, makeRng, mix, toSeed } from './util.js';

export const ERA_MIN = 2002;
export const ERA_MAX = 2009;

/** Casual rank odds (GAME DESIGN). */
export const CASUAL_RANKS = Object.freeze([['rookie', 0.3], ['regular', 0.4], ['shop_champion', 0.22], ['legend', 0.08]]);

const ROUND_RANKS = {
  1: ['rookie', 'regular'],
  2: ['shop_champion'],
  3: ['legend']
};
const ROUND_NAMES = { r1: 1, first: 1, quarter: 1, quarterfinal: 1, semi: 2, semifinal: 2, final: 3 };

/** Rank ids a tournament round may draw from (null for casual / unknown). */
export function roundRanks(round) {
  if (round === undefined || round === null) return null;
  const k = typeof round === 'string' ? ROUND_NAMES[round.trim().toLowerCase()] : Math.trunc(Number(round));
  if (!k || k < 1) return null;
  return ROUND_RANKS[Math.min(k, 3)].slice();
}

function weighted(table, rng) {
  const total = table.reduce((k, [, w]) => k + w, 0);
  let x = rng() * total;
  for (const [id, w] of table) {
    x -= w;
    if (x < 0) return id;
  }
  return table[table.length - 1][0];
}

/** Seeded origin of an AI opponent. */
export function makeOrigin(seed, opts = {}) {
  const rng = makeRng(mix(toSeed(seed), hashStr('origin')));
  const exclude = new Set(Array.isArray(opts.exclude) ? opts.exclude : []);
  const ids = PERSONALITY_IDS.filter((id) => !exclude.has(id));
  const pool = ids.length ? ids : PERSONALITY_IDS;
  const personalityId = pool[Math.floor(rng() * pool.length)];
  const ranks = roundRanks(opts.round);
  const rank = ranks ? ranks[Math.floor(rng() * ranks.length)] : weighted(CASUAL_RANKS, rng);
  const draw = ERA_MIN + Math.floor(rng() * (ERA_MAX - ERA_MIN + 1));
  const y = Math.trunc(Number(opts.eraYear));
  const eraYear = Number.isFinite(y) && opts.eraYear !== undefined && opts.eraYear !== null ? Math.min(ERA_MAX, Math.max(ERA_MIN, y)) : draw;
  return { personalityId, rank, eraYear };
}
