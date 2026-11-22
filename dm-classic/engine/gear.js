// Cross gear (303, 504.2) and castles (304), PE2.
//
//   generate {card, pay?, evo?}   ジェネレート: pay the cost, the gear goes to your gear zone
//                                 (進化クロスギア: on top of one of your gears, `evo` = [gear])
//   cross {gear, creature, pay?}  クロス: pay the gear's cost again; it is crossed to your creature.
//                                 Re-crossing moves it. When the creature leaves, the gear stays.
//   fortify {card, shield, pay?}  城: pay the cost, the castle fortifies one of your shields.
//                                 It goes to the graveyard when that shield leaves the shield zone.

import { emit } from './events.js';
import { ANSWERS, ask, pushFront, triggerTasks } from './effects.js';
import { resolvePayment, spend } from './mana.js';
import { sourceSets, validSources } from './play.js';
import { playCost } from './statics.js';
import { defOf, detach, fail, isGearType, moveCard, needInHand, needMain, removeFrom, zoneOf } from './state.js';

/** An evolution cross gear granted S・トリガー still requires a legal base. */
export function freeGearSources(g, p, card) {
  const def = defOf(g, card);
  return def.type === 'evolution_gear' && !def.evoError ? sourceSets(g, p, def, card) : [];
}

export function freeEvolutionGear(g, p, card) {
  const sets = freeGearSources(g, p, card);
  if (!sets.length) return moveCard(g, card, 'hand');
  if (sets.length === 1) return finishFreeGear(g, p, card, sets[0]);
  ask(g, { kind: 'evolveSource', player: p, options: [...new Set(sets.flat())], min: 1, max: 1,
    valid: sets, prompt: { key: 'evolveSource', params: {} }, src: card,
    task: { t: 'freeGearSource', p, card } });
}

ANSWERS.freeGearSource = (g, t, picks) => finishFreeGear(g, t.p, t.card, picks);

function finishFreeGear(g, p, card, sources) {
  const s = g.s, pl = s.players[p], base = sources[0];
  const c = s.cards[card], bc = s.cards[base];
  detach(s, card, zoneOf(s, card));
  c.under = bc.under.concat(base);
  c.gears = [];
  c.tapped = bc.tapped;
  c.enteredTurn = s.turn;
  bc.under = [];
  bc.tapped = false;
  pl.gear.splice(pl.gear.indexOf(base), 1, card);
  for (const id of pl.battle) {
    const index = s.cards[id].gears.indexOf(base);
    if (index >= 0) s.cards[id].gears.splice(index, 1, card);
  }
  emit(g, 'generate', { p, card, evo: sources, free: true });
}

/** Action `generate {card, pay?, evo?}`. */
export function actGenerate(g, a) {
  needMain(g);
  const s = g.s;
  const p = s.active;
  needInHand(g, p, a.card);
  const def = defOf(g, a.card);
  if (!isGearType(def)) fail('not a cross gear');
  if (def.evoError) fail('unsupported evolution source: this card cannot be generated yet (' + def.evoError + ')');
  const pl = s.players[p];
  const c = s.cards[a.card];
  if (def.type === 'evolution_gear') {
    let src = a.evo;
    if (src === undefined || src === null) {
      const sets = sourceSets(g, p, def, a.card);
      if (sets.length !== 1) fail(sets.length ? 'name the gear to evolve (evo)' : 'no gear to evolve from');
      src = sets[0];
    }
    if (!validSources(g, p, def, src, a.card)) fail('not a valid gear to evolve from');
    spend(g, p, resolvePayment(g, p, def, a.pay, playCost(g, p, a.card)));
    detach(s, a.card, 'hand');
    const base = src[0];
    const bc = s.cards[base];
    const pos = pl.gear.indexOf(base);
    c.under = bc.under.concat([base]);
    c.gears = [];
    c.tapped = bc.tapped;
    c.enteredTurn = s.turn;
    bc.under = [];
    bc.tapped = false;
    pl.gear.splice(pos, 1, a.card);
    for (const cr of pl.battle) {
      const k = s.cards[cr].gears.indexOf(base);
      if (k >= 0) s.cards[cr].gears.splice(k, 1, a.card);
    }
    s.lastPlay = 'generate';
    emit(g, 'generate', { p, card: a.card, evo: src.slice() });
    return;
  }
  if (a.evo !== undefined && a.evo !== null) fail('not an evolution cross gear');
  spend(g, p, resolvePayment(g, p, def, a.pay, playCost(g, p, a.card)));
  removeFrom(pl.hand, a.card);
  c.under = [];
  c.gears = [];
  c.tapped = false;
  c.enteredTurn = s.turn;
  pl.gear.push(a.card);
  s.lastPlay = 'generate';
  emit(g, 'generate', { p, card: a.card, evo: null });
}

/** The creature a gear is crossed to, or null. */
export function crossedTo(s, gear) {
  const pl = s.players[s.cards[gear].owner];
  return pl.battle.find((cr) => s.cards[cr].gears.includes(gear)) || null;
}

/** Action `cross {gear, creature, pay?}`. */
export function actCross(g, a) {
  needMain(g);
  const s = g.s;
  const p = s.active;
  const pl = s.players[p];
  if (typeof a.gear !== 'string' || !pl.gear.includes(a.gear)) fail('not your cross gear in the battle zone');
  if (typeof a.creature !== 'string' || !pl.battle.includes(a.creature)) fail('not your creature in the battle zone');
  if (s.cards[a.creature].gears.includes(a.gear)) fail('already crossed to that creature');
  const def = defOf(g, a.gear);
  spend(g, p, resolvePayment(g, p, def, a.pay, playCost(g, p, a.gear)));
  const prev = crossedTo(s, a.gear);
  if (prev) removeFrom(s.cards[prev].gears, a.gear);
  s.cards[a.creature].gears.push(a.gear);
  emit(g, 'cross', { gear: a.gear, creature: a.creature });
  pushFront(g, triggerTasks(g, a.creature, 'crossed'));
}

/** Action `fortify {card, shield, pay?}`. */
export function actFortify(g, a) {
  needMain(g);
  const s = g.s;
  const p = s.active;
  needInHand(g, p, a.card);
  const def = defOf(g, a.card);
  if (def.type !== 'castle') fail('not a castle');
  const pl = s.players[p];
  if (typeof a.shield !== 'string' || !pl.shields.includes(a.shield)) fail('choose one of your shields to fortify');
  spend(g, p, resolvePayment(g, p, def, a.pay, playCost(g, p, a.card)));
  removeFrom(pl.hand, a.card);
  const c = s.cards[a.card];
  c.under = [];
  c.gears = [];
  c.tapped = false;
  c.enteredTurn = s.turn;
  c.fortify = a.shield;
  pl.castle.push(a.card);
  s.lastPlay = 'fortify';
  emit(g, 'fortify', { p, card: a.card, shield: a.shield });
  pushFront(g, triggerTasks(g, a.card, 'fortify'));
}
