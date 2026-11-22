// Phase machine: untap -> (start of turn) -> draw -> charge -> main -> attack -> end; extra turns.
//
// The untap step is hands-on (501.1): the active player untaps their own
// tapped cards with `untap {cards}` or `untapAll`. A tapped creature with
// サイレントスキル may instead stay tapped and use its skill (`silentSkill
// {card}`). When nothing is left to untap the engine moves on by itself:
// start-of-turn triggers, then the draw. If nothing is tapped when the turn
// starts, the untap step is skipped.

import { emit } from './events.js';
import { TASKS, draw, pushFront, sideTriggers, triggerTasks } from './effects.js';
import { denied, effective, hasKw, mustAttackers } from './statics.js';
import { fail, needNoPending, opp, setPhase } from './state.js';

/** Tapped cards of player p that the untap step untaps (battle zone, gear and mana zone). */
export function tappedCards(g, p) {
  const s = g.s;
  const pl = s.players[p];
  const silenced = s.silenced || [];
  const noMana = pl.battle.some((id) => hasKw(g, id, 'no_mana_untap'));
  const noCreatures = s.players.some((side) => side.battle.some((id) => hasKw(g, id, 'no_creature_untap')));
  return (noCreatures ? [] : pl.battle).concat(pl.gear, noMana ? [] : pl.mana).filter((c) => s.cards[c].tapped && !silenced.includes(c) && !denied(g, c, 'untap'));
}

/** Tapped creatures of the active player that may use サイレントスキル now. */
export function silentSkillCards(g) {
  const s = g.s;
  if (s.phase !== 'untap' || s.pending) return [];
  return s.players[s.active].battle.filter((c) => s.cards[c].tapped && !(s.silenced || []).includes(c)
    && effective(g, c).triggers.some((ab) => ab.on === 'silent_skill'));
}

/** Start the turn of `s.active`. */
export function beginTurn(g) {
  const s = g.s;
  // 「自分の次のターンが始まるまで」: effects of the player whose turn this is end now.
  s.until = s.until.filter((u) => !(u.expires === 'next_turn' && u.owner === s.active));
  for (const u of s.until) if (u.expires === 'next_opp_turn_end' && s.active !== u.owner) u.active = true;
  emit(g, 'turn', { p: s.active, n: s.turn });
  setPhase(g, 'untap');
  if (!tappedCards(g, s.active).length) pushFront(g, [{ t: 'drawStep' }]);
}

function whoMatches(who, ownersTurn) {
  const w = who || 'self';
  return w === 'any' || (w === 'self') === ownersTurn;
}

// 501.2 start-of-turn triggers (active player first), then 502.1 draw.
TASKS.drawStep = (g) => {
  const s = g.s;
  const tasks = [];
  for (const p of [s.active, opp(s.active)]) {
    tasks.push(...sideTriggers(g, p, 'turn_start', (ab) => whoMatches(ab.who, p === s.active)));
  }
  tasks.push({ t: 'drawNow' });
  pushFront(g, tasks);
};

TASKS.drawNow = (g) => {
  const s = g.s;
  if (!(s.turn === 1 && s.active === s.firstPlayer)) { // 103.5
    setPhase(g, 'draw');
    draw(g, s.active, 1);
    pushFront(g, sideTriggers(g, s.active, 'normal_draw'));
  }
  setPhase(g, 'charge');
};

function needUntapStep(g) {
  needNoPending(g);
  if (g.s.phase !== 'untap') fail('not the untap step (501.1)');
}

/** Action `untap {cards}`. */
export function actUntap(g, a) {
  needUntapStep(g);
  const s = g.s;
  const ids = a.cards;
  if (!Array.isArray(ids) || !ids.length) fail('choose cards to untap');
  if (new Set(ids).size !== ids.length) fail('card listed twice');
  const mine = tappedCards(g, s.active);
  for (const id of ids) if (!mine.includes(id)) fail('not your tapped card: ' + id);
  for (const id of ids) {
    s.cards[id].tapped = false;
    emit(g, 'untap', { card: id });
  }
  if (!tappedCards(g, s.active).length) pushFront(g, [{ t: 'drawStep' }]);
}

/** Action `untapAll` (AI and "finish for me"). */
export function actUntapAll(g) {
  needUntapStep(g);
  const s = g.s;
  for (const id of tappedCards(g, s.active)) {
    s.cards[id].tapped = false;
    emit(g, 'untap', { card: id });
  }
  pushFront(g, [{ t: 'drawStep' }]);
}

/** Action `silentSkill {card}`: the creature stays tapped and its サイレントスキル resolves. */
export function actSilentSkill(g, a) {
  needUntapStep(g);
  const s = g.s;
  if (!silentSkillCards(g).includes(a.card)) fail('no サイレントスキル to use on that card');
  s.silenced.push(a.card);
  emit(g, 'silentSkill', { card: a.card });
  const tasks = triggerTasks(g, a.card, 'silent_skill');
  if (!tappedCards(g, s.active).length) tasks.push({ t: 'drawStep' });
  pushFront(g, tasks);
}

/** Action `endMain`: go to the attack step. */
export function actEndMain(g) {
  const s = g.s;
  needNoPending(g);
  if (s.attack) fail('an attack is in progress');
  if (s.phase === 'untap') fail('untap your tapped cards first (501.1)');
  if (s.phase !== 'charge' && s.phase !== 'main') fail('not in the main step');
  setPhase(g, 'attack');
}

/**
 * Action `endTurn` (511). Rejected while a must_attack creature can attack,
 * as in the old engine. End-of-turn triggers fire (active player first),
 * then delayed abilities for this turn (extra-turn losses, ninjas going
 * back), then `finishTurn`.
 */
export function actEndTurn(g) {
  const s = g.s;
  needNoPending(g);
  if (s.attack) fail('an attack is in progress');
  if (s.phase === 'untap') fail('untap your tapped cards first (501.1)');
  if (!['charge', 'main', 'attack'].includes(s.phase)) fail('cannot end the turn now');
  const must = mustAttackers(g);
  if (must.length) fail(must[0] + ' must attack this turn');
  setPhase(g, 'end');
  const tasks = [];
  for (const p of [s.active, opp(s.active)]) {
    tasks.push(...sideTriggers(g, p, 'turn_end', (ab) => whoMatches(ab.who, p === s.active)));
  }
  for (const d of s.delayed) {
    if (d.turn !== s.turn) continue;
    tasks.push({ t: 'ability', ab: d.ab, ctl: d.ctl, src: d.src, ...(d.refs ? { refs: d.refs.slice() } : {}) });
  }
  tasks.push({ t: 'finishTurn' });
  pushFront(g, tasks);
}

// End of turn: `turn_end` modifiers expire, the pool is cleared (its cards
// stay tapped), per-turn records reset, and the next turn begins (extra turns first).
TASKS.finishTurn = (g) => {
  const s = g.s;
  s.until = s.until.filter((u) => u.expires !== 'turn_end'
    && !(u.expires === 'next_opp_turn_end' && u.active && s.active !== u.owner));
  for (const pl of s.players) pl.pool = [];
  s.attack = null;
  s.battle = null;
  s.delayed = s.delayed.filter((d) => d.turn > s.turn);
  s.breakers = [];
  s.shieldBreakHistory = [0, 0];
  s.drawHistory = [0, 0];
  s.watchers = [];
  s.silenced = [];
  s.sbaSaved = [];
  s.lastPlay = null;
  s.active = s.extraTurns.length ? s.extraTurns.shift() : opp(s.active);
  s.turn += 1;
  s.charged = false;
  beginTurn(g);
};

export { sideTriggers };
