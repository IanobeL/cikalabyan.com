// Instance ids, zones, moves between zones and lookups.
//
// Internal functions take a context `g = { s, reg, ev }`: the working copy of
// the state, the card registry for `s.dataVersion`, and the event list.

import { emit } from './events.js';

/**
 * Per-player zone arrays, in lookup order. `pool` is a marker subset of `mana`.
 * `gear` holds cross gear in the battle zone (crossed or not); `castle` holds
 * castles fortifying one of the owner's shields (PE2).
 */
export const ZONES = ['deck', 'hand', 'mana', 'shields', 'battle', 'grave', 'gear', 'castle'];
export const PHASES = ['untap', 'draw', 'charge', 'main', 'attack', 'end', 'over'];

/** A rule violation: `act` turns it into `{ ok: false, reason }`. */
export class RuleError extends Error {
  constructor(message) {
    super(message);
    this.name = 'RuleError';
  }
}

export function fail(reason) {
  throw new RuleError(reason);
}

export function clone(x) {
  return JSON.parse(JSON.stringify(x));
}

export function opp(p) {
  return 1 - p;
}

export function removeFrom(arr, x) {
  const i = arr.indexOf(x);
  if (i >= 0) arr.splice(i, 1);
  return i >= 0;
}

export function newPlayer() {
  return { deck: [], hand: [], mana: [], shields: [], battle: [], grave: [], pool: [], gear: [], castle: [] };
}

/** Registry definition of an instance. */
export function defOf(g, iid) {
  return g.reg.defs[g.s.cards[iid].def];
}

/** A linked God is one creature, represented by one battle-zone instance. */
export function rootOf(s, iid) {
  return s.cards[iid]?.godRoot || iid;
}

export function godMembers(s, iid) {
  const root = rootOf(s, iid);
  return s.cards[root]?.god?.map((m) => m.id) || [root];
}

export function setTapped(g, iid, tapped) {
  for (const id of godMembers(g.s, iid)) g.s.cards[id].tapped = tapped;
}

export function isCreatureType(def) {
  return def.type === 'creature' || def.type === 'evolution';
}

export function isGearType(def) {
  return def.type === 'gear' || def.type === 'evolution_gear';
}

export function isEvolutionDef(def) {
  return def.type === 'evolution' || def.type === 'evolution_gear' || !!def.evo;
}

/** Zone name of an instance: one of ZONES, 'under' (evolution source), or null. */
export function zoneOf(s, iid) {
  const c = s.cards[iid];
  if (!c) return null;
  const pl = s.players[c.owner];
  for (const z of ZONES) if (pl[z] && pl[z].includes(iid)) return z;
  if (c.godRoot && pl.battle.includes(c.godRoot)) return 'linked';
  return stackTop(s, iid) ? 'under' : null;
}

/**
 * The card whose stack holds `iid`, or null: an evolution creature or gear
 * (its sources), or a shield (シールド・プラス: cards stacked under it).
 */
export function stackTop(s, iid) {
  const c = s.cards[iid];
  if (!c) return null;
  const pl = s.players[c.owner];
  for (const top of pl.battle.flatMap((id) => godMembers(s, id)).concat(pl.gear || [], pl.shields)) if (s.cards[top].under.includes(iid)) return top;
  return null;
}

export function inBattle(s, iid) {
  const c = s.cards[iid];
  return !!c && s.players[c.owner].battle.includes(iid);
}

/** Who has to act: the pending chooser, else the active player; null when over. */
export function actor(s) {
  if (s.winner !== null) return null;
  return s.pending ? s.pending.player : s.active;
}

export function setPhase(g, phase) {
  if (g.s.phase === phase) return;
  g.s.phase = phase;
  emit(g, 'phase', { p: g.s.active, phase });
}

export function needNoPending(g) {
  const pd = g.s.pending;
  if (pd) fail('waiting for ' + pd.kind + ' by P' + (pd.player + 1));
}

/** 504.1: open (or stay in) the main step. Charge closes once any main-step action happens. */
export function needMain(g) {
  const s = g.s;
  needNoPending(g);
  if (s.attack) fail('an attack is in progress');
  if (s.phase === 'untap') fail('untap your tapped cards first (501.1)');
  if (s.phase !== 'charge' && s.phase !== 'main') fail('only in the main step (504.1)');
  setPhase(g, 'main');
}

/** The card must be in player p's hand. */
export function needInHand(g, p, iid) {
  if (typeof iid !== 'string' || !g.s.cards[iid] || !g.s.players[p].hand.includes(iid)) fail('card not in your hand');
}

/**
 * Broken shields waiting for their S・トリガー decisions. They stay in the
 * shield zone until every trigger is decided (113.6), and their owner may see them.
 */
export function transitCards(s) {
  const out = [];
  const scan = (t) => {
    if (!t) return;
    if (['shieldBreak', 'sBack', 'sBackAnswer', 'sBackDiscard'].includes(t.t)) out.push(...t.cards);
    if ((t.t === 'evoAnswer' || t.t === 'useTrigger') && t.free && t.fromShield !== false) out.push(t.card); // an S・トリガー evolution choosing its sources
    if (t.t === 'eraOverdriveAnswer') out.push(t.card);
    if (t.t === 'freeGearSource' || t.t === 'triggerFortify') out.push(t.card);
  };
  if (s.pending) scan(s.pending.task);
  for (const t of s.queue) scan(t);
  return out;
}

/** 405.1 / tapped_in_mana: does this card enter the mana zone tapped? */
export function entersManaTapped(def) {
  return !!def.kw.tapped_in_mana || def.civs.length > 1;
}

/**
 * Remove a creature (and its evolution sources) from the battle zone. Its
 * cross gear stays in the battle zone, uncrossed (303). Returns the stack, top card last.
 */
export function leaveBattle(g, iid) {
  const s = g.s;
  const c = s.cards[iid];
  removeFrom(s.players[c.owner].battle, iid);
  const stack = c.under.concat([iid]);
  // A card that leaves and returns is a new creature for a delayed reference.
  for (const d of s.delayed.concat(s.queue, s.attack?.later || [])) if (d.refs) d.refs = d.refs.filter((id) => !stack.includes(id));
  c.under = [];
  c.gears = [];
  delete c.force;
  for (const x of stack) {
    s.cards[x].tapped = false;
    delete s.cards[x].attackedTurn;
  }
  // The restriction remains on the attacker, but a returned target is a new creature.
  for (const u of s.until) if (stack.includes(u.forceBlock)) u.forceBlockGone = true;
  s.until = s.until.filter((u) => !stack.includes(u.iid) && !(u.scope && u.expires === 'leave' && stack.includes(u.src)));
  return stack;
}

/** Take a gear (and its evolution sources) out of the gear zone; it is uncrossed first. */
function leaveGear(g, iid) {
  const s = g.s;
  const c = s.cards[iid];
  const pl = s.players[c.owner];
  removeFrom(pl.gear, iid);
  for (const cr of pl.battle) removeFrom(s.cards[cr].gears, iid);
  const stack = c.under.concat([iid]);
  c.under = [];
  for (const x of stack) s.cards[x].tapped = false;
  return stack;
}

/** Take an evolution source out from under its stack. */
export function detachUnder(s, iid) {
  const top = stackTop(s, iid);
  if (top) removeFrom(s.cards[top].under, iid);
}

/** Take a card out of whatever non-battle zone holds it (pool membership included). */
export function detach(s, iid, from) {
  if (from === 'shields') {
    delete s.cards[iid].faceUp;
    delete s.cards[iid].peekedBy;
  }
  if (from === 'under') return detachUnder(s, iid);
  const pl = s.players[s.cards[iid].owner];
  removeFrom(pl[from], iid);
  if (from === 'mana') removeFrom(pl.pool, iid);
  if (from === 'castle') delete s.cards[iid].fortify;
}

/** Put a card that is in no zone into a zone of its owner. `where` = 'top' | 'bottom' for the deck. */
export function place(g, iid, zone, where) {
  const s = g.s;
  const c = s.cards[iid];
  const pl = s.players[c.owner];
  c.under = [];
  c.gears = [];
  delete c.god;
  delete c.godRoot;
  delete c.force;
  if (zone === 'mana') {
    c.tapped = entersManaTapped(defOf(g, iid));
    pl.mana.push(iid);
  } else if (zone === 'battle' || zone === 'gear') {
    c.tapped = false;
    c.enteredTurn = s.turn;
    pl[zone].push(iid);
  } else if (zone === 'deck') {
    c.tapped = false;
    if (where === 'top') pl.deck.unshift(iid);
    else pl.deck.push(iid);
  } else {
    c.tapped = false;
    pl[zone].push(iid);
  }
}

/**
 * Move a card to a zone of its owner. A battle-zone card takes its whole
 * evolution stack along. Emits one `move` event per card. Returns moved ids.
 */
export const MOVE_HOOKS = {};

export function moveCard(g, iid, zone, where, cause = null) {
  const s = g.s;
  const from = zoneOf(s, iid);
  if (!from || (from === zone && zone !== 'deck')) return [];
  if (MOVE_HOOKS.before && MOVE_HOOKS.before(g, iid, from, zone, where, cause)) return [];
  delete s.cards[iid].faceUp;
  delete s.cards[iid].peekedBy;
  delete s.cards[iid].attackedTurn;
  const parent = from === 'under' ? stackTop(s, iid) : null;
  const eventFrom = parent && s.players[s.cards[iid].owner].shields.includes(parent) ? 'shield_stack' : from;
  let stack;
  if (from === 'battle') stack = leaveBattle(g, iid);
  else if (from === 'gear') stack = leaveGear(g, iid);
  else if (from === 'shields' && s.cards[iid].under.length) {
    detach(s, iid, from);
    stack = s.cards[iid].under.concat([iid]);
    s.cards[iid].under = [];
  } else {
    detach(s, iid, from);
    stack = [iid];
  }
  for (const x of stack) {
    place(g, x, zone, where);
    emit(g, 'move', { card: x, from: eventFrom, to: zone });
    if (MOVE_HOOKS.after) MOVE_HOOKS.after(g, x, eventFrom, zone, cause);
  }
  return stack;
}

/** 104.2: finish the game. `winner` is 0, 1 or 'draw'. */
export function endGame(g, winner, reason) {
  const s = g.s;
  if (s.winner !== null) return;
  s.winner = winner;
  s.reason = reason;
  s.phase = 'over';
  s.pending = null;
  s.queue = [];
  s.attack = null;
  emit(g, 'win', { p: winner, reason });
}

// 801.4: rebuild from the uppermost creature, retaining every lower card.
// Reconstruction is not entry: preserve the exposed card's enteredTurn.
export function reconstructUnder(g, oldId, under, { pos, tapped, effects = [], gears = [] }) {
  const s = g.s, pl = s.players[s.cards[oldId].owner];
  const rest = under.slice();
  while (rest.length && !isCreatureType(defOf(g, rest[rest.length - 1]))) {
    const id = rest.pop();
    place(g, id, 'grave');
    emit(g, 'move', { card: id, from: 'under', to: 'grave' });
  }
  if (!rest.length) return null;
  const next = rest.pop(), card = s.cards[next];
  card.under = rest;
  card.gears = gears.slice();
  card.tapped = tapped;
  delete card.god;
  delete card.godRoot;
  delete card.force;
  pl.battle.splice(Math.min(pos, pl.battle.length), 0, next);
  s.until.push(...effects.map((u) => ({ ...clone(u), iid: next })));
  for (const field of ['breakers', 'silenced', 'sbaSaved']) {
    if (s[field].includes(oldId) && !s[field].includes(next)) s[field].push(next);
  }
  emit(g, 'reconstruct', { card: next, from: oldId, under: rest.slice() });
  return next;
}

export function moveEvolutionTop(g, iid, zone) {
  const s = g.s, card = s.cards[iid], pl = s.players[card.owner];
  const under = card.under.slice();
  const snapshot = { pos: pl.battle.indexOf(iid), tapped: card.tapped,
    effects: s.until.filter((u) => u.iid === iid), gears: card.gears.slice() };
  card.under = [];
  moveCard(g, iid, zone);
  reconstructUnder(g, iid, under, snapshot);
  return [iid];
}
