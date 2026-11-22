// Skill ranks (plan §5, variable 3 "origin"). A rank sets the mistake rate,
// the number of determinized samples per decision, how far the opponent's
// reply is simulated, and (for the deck resolver, later) how well substitute
// cards are chosen. Budgets are counted in samples, never in milliseconds, so
// a replay with the same seeds makes the same decisions.
//
// reply:
//   'none'      evaluate right after the action resolves
//   'attacks'   simulate the opponent's next turn, attacks only
//   'full'      simulate the opponent's whole next turn (charge, plays, attacks)
//   '2ply-key'  'full', and on key turns (lethal in sight for either side, or
//               few shields left) also our own following turn

export const RANKS = Object.freeze({
  rookie: Object.freeze({ id: 'rookie', name: 'Rookie', epsilon: 0.12, samples: 1, reply: 'none', substitutes: 'random' }),
  regular: Object.freeze({ id: 'regular', name: 'Regular', epsilon: 0.05, samples: 2, reply: 'attacks', substitutes: 'weighted' }),
  shop_champion: Object.freeze({ id: 'shop_champion', name: 'Shop Champion', epsilon: 0.015, samples: 4, reply: 'full', substitutes: 'top-weighted' }),
  legend: Object.freeze({ id: 'legend', name: 'Legend', epsilon: 0, samples: 8, reply: '2ply-key', substitutes: 'best' })
});

/** Ranks from weakest to strongest. */
export const RANK_ORDER = Object.freeze(['rookie', 'regular', 'shop_champion', 'legend']);

const BY_NAME = new Map();
for (const r of Object.values(RANKS)) {
  BY_NAME.set(r.id, r);
  BY_NAME.set(r.name.toLowerCase(), r);
  BY_NAME.set(r.name.toLowerCase().replace(/\s+/g, '_'), r);
}

/**
 * Rank id, display name ('Shop Champion') or a rank-like object -> rank.
 * Objects may override single fields of a named base rank: { base: 'legend', samples: 4 }.
 * Default: Regular.
 */
export function resolveRank(x) {
  if (x === undefined || x === null) return RANKS.regular;
  if (typeof x === 'string') {
    const r = BY_NAME.get(x.trim().toLowerCase());
    if (!r) throw new Error('unknown AI rank: ' + x);
    return r;
  }
  if (typeof x === 'object') {
    const base = x.base ? resolveRank(x.base) : (x.id && BY_NAME.get(String(x.id).toLowerCase())) || RANKS.regular;
    const out = Object.assign({}, base, x);
    delete out.base;
    out.samples = Math.max(1, Math.floor(out.samples || 1));
    out.epsilon = Math.min(1, Math.max(0, Number(out.epsilon) || 0));
    if (!['none', 'attacks', 'full', '2ply-key'].includes(out.reply)) out.reply = 'none';
    return out;
  }
  throw new Error('unknown AI rank: ' + String(x));
}
