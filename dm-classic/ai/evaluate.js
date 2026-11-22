// Position score from one player's perspective, weighted by personality.
// Features (rewritten from the old dm-engine ai.js evaluate()):
//   shields (concave: the last shields matter most), board value, biggest
//   creature, the opponent's biggest threat, untapped blockers, exposed tapped
//   creatures, mana count and civilization coverage, hand sizes, graveyard
//   creatures, lethal next turn (ours and theirs), and deck size.
// Only public information and the player's own cards are needed; on a
// determinized state the sampled hidden cards are consistent with the view.

import { getRegistry, power } from '../engine/index.js';
import { breakCount, denied, effective } from '../engine/statics.js';
import { defIn, isCreatureDef } from './util.js';

export const WIN = 100000;

const SHIELD_VALUE = [0, 6, 10.5, 14, 17, 19.5, 21.5, 23.5, 25.5, 27.5, 29.5];

export function shieldValue(n) {
  if (n < SHIELD_VALUE.length) return SHIELD_VALUE[n];
  return SHIELD_VALUE[SHIELD_VALUE.length - 1] + 2 * (n - SHIELD_VALUE.length + 1);
}

function powerOf(s, iid, attacking, q) {
  if (!q) return power(s, iid, attacking);
  const key = iid + ':' + attacking;
  if (!q.power.has(key)) q.power.set(key, power(s, iid, attacking));
  return q.power.get(key);
}

function kwOf(s, iid, q) {
  if (q?.kw.has(iid)) return q.kw.get(iid);
  const def = defIn(s, iid);
  const value = def ? effective(q?.g || { s, reg: getRegistry(s) }, iid).kw : {};
  if (q) q.kw.set(iid, value);
  return value;
}

export function canHitPlayers(s, iid, q) {
  const k = kwOf(s, iid, q);
  const g = { s, reg: getRegistry(s) };
  return !k.cannot_attack && !k.cannot_attack_player && !denied(g, iid, 'attack') && !denied(g, iid, 'attack_player');
}

export function canAttackAtAll(s, iid, q) {
  return !kwOf(s, iid, q).cannot_attack && !denied({ s, reg: getRegistry(s) }, iid, 'attack');
}

export function hasKw(s, iid, k, q) {
  return !!kwOf(s, iid, q)[k];
}

/** Live breaker count, capped at five for positional scoring. */
export function breaks(s, iid, q) {
  if (q?.breaks.has(iid)) return q.breaks.get(iid);
  const def = defIn(s, iid);
  const value = def ? breakCount(q?.g || { s, reg: getRegistry(s) }, iid, 5) : 1;
  if (q) q.breaks.set(iid, value);
  return value;
}

/** Value of a battle-zone creature, in "thousands of power" units. */
export function creatureValue(s, iid, w, q) {
  if (q?.value.has(iid)) return q.value.get(iid);
  const def = defIn(s, iid);
  if (!def) return 1;
  const k = kwOf(s, iid, q);
  const base = Math.max(0, powerOf(s, iid, false, q)) / 1000;
  let v = 1 + base;
  v += (breaks(s, iid, q) - 1) * w.breaker;
  if (k.power_attacker) v += k.power_attacker / 2000;
  if (k.blocker) v += 0.8;
  if (k.unblockable) v += 1;
  if (k.slayer) v += 1.5;
  if (k.attack_untapped) v += 0.6;
  if (k.cannot_attack) v -= 0.4 * base;
  else if (k.cannot_attack_player) v -= 0.25 * base;
  if (k.must_attack) v -= 0.2;
  for (const ab of effective({ s, reg: getRegistry(s) }, iid).triggers) {
    if (ab.on === 'attack') v += 0.6;
    else if (ab.on === 'turn_end') v += 0.3;
    else if (ab.on === 'destroyed') v += 0.4;
    else if (ab.on === 'tap_ability') v += 0.6;
    else if (ab.on === 'silent_skill') v += 0.3;
  }
  v += 0.2 * s.cards[iid].under.length;
  if (q) q.value.set(iid, v);
  return v;
}

/**
 * Can `att` make a direct attack on its next turn? Assumes every attacker of
 * `att` attacks and `dfn` blocks the biggest breakers with its blockers
 * (only the untapped ones when `untappedOnly`). Returns 0 or 1.
 */
export function lethalNext(s, att, dfn, untappedOnly, q) {
  const attackers = s.players[att].battle.filter((c) => canHitPlayers(s, c, q));
  if (!attackers.length) return 0;
  let blockers = 0;
  for (const c of s.players[dfn].battle) if (hasKw(s, c, 'blocker', q) && (!untappedOnly || !s.cards[c].tapped)) blockers++;
  const unbl = [];
  let bl = [];
  for (const c of attackers) (hasKw(s, c, 'unblockable', q) ? unbl : bl).push(breaks(s, c, q));
  bl.sort((a, b) => b - a);
  bl = bl.slice(Math.min(blockers, bl.length));
  const all = unbl.concat(bl).sort((a, b) => b - a);
  const need = s.players[dfn].shields.length;
  let sum = 0;
  let h = 0;
  while (h < all.length && sum < need) sum += all[h++];
  if (sum < need) return 0;
  return all.length >= h + 1 ? 1 : 0;
}

function maxOf(list, f) {
  let m = 0;
  for (const x of list) {
    const v = f(x);
    if (v > m) m = v;
  }
  return m;
}

/** Civilizations a player's deck uses (from a decklist, else from the cards they show). */
export function deckCivs(reg, list) {
  const out = new Set();
  for (const id of list || []) {
    const d = reg.defs[id];
    if (d) for (const c of d.civs) out.add(c);
  }
  return out;
}

/**
 * Score of `s` for player p (higher is better). `P` is a normalised
 * personality, `info.civs[p]` the civilizations p's deck needs (optional).
 * With `out`, out.parts receives each feature's contribution.
 */
export function evaluate(s, p, P, info, out) {
  const w = P.w;
  // This cache lives only for this read-only evaluation, never across acts.
  const q = { g: { s, reg: getRegistry(s) }, kw: new Map(), breaks: new Map(), power: new Map(), value: new Map() };
  if (s.winner !== null) {
    const v = s.winner === p ? WIN - s.turn : s.winner === 'draw' ? 0 : -WIN + s.turn;
    if (out) out.parts = { over: v };
    return v;
  }
  const o = 1 - p;
  const me = s.players[p];
  const op = s.players[o];
  const parts = {};
  parts.myShields = w.myShield * shieldValue(me.shields.length);
  parts.oppShields = -w.oppShield * shieldValue(op.shields.length);
  let myVal = 0;
  let opVal = 0;
  for (const c of me.battle) myVal += creatureValue(s, c, w, q);
  for (const c of op.battle) opVal += creatureValue(s, c, w, q);
  parts.board = w.board * (myVal - opVal);
  // Gear remains available after its creature dies; castles remain a public
  // resource until their shield leaves. Their live creature bonuses are
  // already counted above, so only count a modest persistent-card value here.
  const supportValue = (pl) => [...(pl.gear || []), ...(pl.castle || [])]
    .reduce((v, iid) => v + 1 + Math.min(6, defIn(s, iid)?.cost || 0) * 0.15, 0);
  parts.support = w.board * (supportValue(me) - supportValue(op));
  parts.big = w.big * maxOf(me.battle, (c) => powerOf(s, c, false, q) / 1000);
  const oppAtk = op.battle.filter((c) => canAttackAtAll(s, c, q));
  const oppMaxAtk = maxOf(oppAtk, (c) => powerOf(s, c, true, q));
  const oppSlayer = oppAtk.some((c) => hasKw(s, c, 'slayer', q));
  parts.threat = -w.threat * oppMaxAtk / 1000;
  let myBlk = 0;
  let opBlk = 0;
  for (const c of me.battle) if (!s.cards[c].tapped && hasKw(s, c, 'blocker', q)) myBlk++;
  for (const c of op.battle) if (hasKw(s, c, 'blocker', q)) opBlk++;
  parts.blockers = w.blockers * Math.min(myBlk, 3) - w.oppBlockers * Math.min(opBlk, 3);
  let exposed = 0;
  for (const c of me.battle) {
    if (!s.cards[c].tapped) continue;
    const mp = powerOf(s, c, false, q);
    if (oppMaxAtk > mp || (oppSlayer && oppAtk.length)) exposed += creatureValue(s, c, w, q);
    else if (oppMaxAtk === mp && mp > 0) exposed += 0.5 * creatureValue(s, c, w, q);
  }
  parts.exposed = -w.exposed * exposed;
  parts.mana = w.mana * Math.min(me.mana.length, 10) - 0.5 * w.mana * Math.min(op.mana.length, 10);
  const want = (info && info.civs && info.civs[p]) || null;
  const civs = new Set();
  for (const m of me.mana) {
    const d = defIn(s, m);
    if (d) for (const c of d.civs) if (!want || want.has(c)) civs.add(c);
  }
  parts.civs = w.civs * civs.size;
  parts.hand = w.hand * Math.min(me.hand.length, 8) - w.oppHand * Math.min(op.hand.length, 8);
  if (w.grave) {
    let g = 0;
    for (const c of me.grave) if (isCreatureDef(defIn(s, c))) g++;
    parts.grave = w.grave * Math.min(g, 8);
  }
  parts.lethal = w.lethal * lethalNext(s, p, o, false, q);
  parts.dead = -w.dead * lethalNext(s, o, p, true, q);
  const dk = me.deck.length;
  const odk = op.deck.length;
  parts.deck = (dk <= 4 ? -w.deckLow * (5 - dk) * (5 - dk) / 2 : 0) + (odk <= 4 ? 0.5 * w.deckLow * (5 - odk) : 0);
  let total = 0;
  for (const k in parts) total += parts[k];
  if (out) out.parts = parts;
  return total;
}
