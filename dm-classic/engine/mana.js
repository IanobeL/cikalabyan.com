// Mana: the pool, tapMana / untapMana, cost and civilization checks
// (bipartite matching), and an auto-payer for the AI.
//
// `players[p].pool` lists mana cards tapped for the payment in progress. They
// are tapped but not yet spent, so they can be untapped again. Spending a
// payment removes its cards from the pool; they stay tapped (107.2).

import { emit } from './events.js';
import { defOf, fail, needMain, removeFrom } from './state.js';

const CIV_EN = { light: 'light', water: 'water', darkness: 'darkness', fire: 'fire', nature: 'nature' };

/** 112.2b: the civilizations must be paid even when the cost is lower. */
export function effectiveCost(def) {
  return Math.max(def.cost, def.civs.length);
}

/** 112.2a: can each civilization get its own distinct mana card from `ids`? (Kuhn's matching) */
export function coversCivs(g, civs, ids) {
  const civsOf = ids.map((id) => defOf(g, id).civs);
  const holder = new Array(ids.length).fill(-1);
  const augment = (ci, seen) => {
    for (let k = 0; k < ids.length; k++) {
      if (seen[k] || !civsOf[k].includes(civs[ci])) continue;
      seen[k] = true;
      if (holder[k] < 0 || augment(holder[k], seen)) {
        holder[k] = ci;
        return true;
      }
    }
    return false;
  };
  for (let ci = 0; ci < civs.length; ci++) if (!augment(ci, [])) return false;
  return true;
}

function civText(def) {
  return def.civs.map((c) => CIV_EN[c] || c).join('/');
}

/**
 * Why `ids` is not an exact payment for `def` by player p (null when it is).
 * `cost` is the cost after modifiers (statics.playCost); default: the printed cost.
 */
export function paymentProblem(g, p, def, ids, cost = effectiveCost(def)) {
  const s = g.s;
  const pl = s.players[p];
  if (!Array.isArray(ids)) return 'pay must be a list of mana card ids';
  const seen = new Set();
  for (const id of ids) {
    if (seen.has(id)) return 'mana card listed twice';
    seen.add(id);
    if (typeof id !== 'string' || !s.cards[id] || !pl.mana.includes(id)) return 'not your mana card: ' + id;
    if (s.cards[id].tapped && !pl.pool.includes(id)) return 'mana card already tapped (spent)';
  }
  if (ids.length !== cost) return 'payment must be exact: cost ' + cost + ', paying ' + ids.length;
  if (cost > 0 && !coversCivs(g, def.civs, ids)) return 'mana does not cover civilizations ' + civText(def);
  return null;
}

/**
 * Cards that pay for `def`: the explicit `pay` list, else the pool (which
 * must be exact). A free play (cost 0) pays nothing and leaves the pool alone.
 */
export function resolvePayment(g, p, def, pay, cost = effectiveCost(def)) {
  if (cost === 0) {
    if (pay !== undefined && pay !== null && (!Array.isArray(pay) || pay.length)) fail('this play is free: pay nothing');
    return [];
  }
  if (pay !== undefined && pay !== null) {
    const why = paymentProblem(g, p, def, pay, cost);
    if (why) fail(why);
    return pay.slice();
  }
  const pool = g.s.players[p].pool;
  if (pool.length !== cost) fail('payment must be exact: cost ' + cost + ', pool has ' + pool.length);
  if (!coversCivs(g, def.civs, pool)) fail('mana does not cover civilizations ' + civText(def));
  return pool.slice();
}

/** Does the current pool pay `def` exactly (at `cost`)? */
export function poolPays(g, p, def, cost = effectiveCost(def)) {
  const pool = g.s.players[p].pool;
  return pool.length === cost && coversCivs(g, def.civs, pool);
}

/** Spend a validated payment: tap what is not tapped yet, and take the cards out of the pool. */
export function spend(g, p, ids) {
  const s = g.s;
  for (const id of ids) {
    if (!s.cards[id].tapped) {
      s.cards[id].tapped = true;
      emit(g, 'tap', { card: id });
    }
    removeFrom(s.players[p].pool, id);
  }
}

/**
 * Auto-payer (AI path): pool cards first, then single-civilization cards for
 * the civilizations, then filler that keeps useful multicolor cards free.
 * Returns a list of mana ids or null.
 */
export function autoPay(g, p, def, cost = effectiveCost(def)) {
  const s = g.s;
  const pl = s.players[p];
  const avail = pl.pool.concat(pl.mana.filter((m) => !s.cards[m].tapped && !pl.pool.includes(m)));
  if (avail.length < cost) return null;
  const order = new Map(avail.map((m, i) => [m, i]));
  const civsOf = (m) => defOf(g, m).civs;
  const inPool = (m) => (pl.pool.includes(m) ? 0 : 1);
  const byPref = avail.slice().sort((a, b) => inPool(a) - inPool(b) || civsOf(a).length - civsOf(b).length || order.get(a) - order.get(b));
  const chosen = [];
  const match = (i) => {
    if (i === def.civs.length) return true;
    for (const m of byPref) {
      if (chosen.includes(m) || !civsOf(m).includes(def.civs[i])) continue;
      chosen.push(m);
      if (match(i + 1)) return true;
      chosen.pop();
    }
    return false;
  };
  if (!match(0)) return null;
  const useful = (m) => (civsOf(m).some((c) => def.civs.includes(c)) ? 1 : 0);
  const rest = byPref.filter((m) => !chosen.includes(m))
    .sort((a, b) => inPool(a) - inPool(b) || civsOf(a).length - civsOf(b).length || useful(a) - useful(b) || order.get(a) - order.get(b));
  while (chosen.length < cost) chosen.push(rest.shift());
  return chosen;
}

/** Action `tapMana {card}`: tap one of your untapped mana cards into the pool. */
export function actTapMana(g, a) {
  needMain(g);
  const s = g.s;
  const p = s.active;
  const id = a.card;
  if (typeof id !== 'string' || !s.cards[id] || !s.players[p].mana.includes(id)) fail('not your mana card');
  if (s.cards[id].tapped) fail('mana card is already tapped');
  s.cards[id].tapped = true;
  s.players[p].pool.push(id);
  emit(g, 'tap', { card: id });
}

/** Action `untapMana {card}`: return a pool card (tapped, not yet spent). */
export function actUntapMana(g, a) {
  needMain(g);
  const s = g.s;
  const p = s.active;
  const id = a.card;
  if (typeof id !== 'string' || !s.cards[id] || !s.players[p].mana.includes(id)) fail('not your mana card');
  if (!s.players[p].pool.includes(id)) fail(s.cards[id].tapped ? 'mana card is spent; it untaps next turn' : 'mana card is not tapped');
  s.cards[id].tapped = false;
  removeFrom(s.players[p].pool, id);
  emit(g, 'untap', { card: id });
}
