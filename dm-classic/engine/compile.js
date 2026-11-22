// Compiles a card's ability tags (docs/EFFECT-TAGS.md, §3 and §7) into a
// registry definition, and validates every tag shape. Anything the engine
// cannot run is listed in `def.unsupported` (the whole ability), so the engine
// reports it and plays the rest. Accepted shapes: docs/ENGINE.md §7.
//
// A definition holds "parts": { kw, triggers, statics, replaces }.
//   kw        keywords (flags true; breaker n | 'all'; power_attacker n; ninja_strike n; …)
//   triggers  triggered abilities { on, who?, if?, may?, do } — and the activated
//             ones (`tap_ability`, `silent_skill`), which no event fires
//   statics   { static: 'power' | 'grant' | 'cost', … } ('grant' is the compiled
//             `static: 'gain'` and the ability-level `grant` with a scope)
//   replaces  { replace, with, may?, if? }
// plus card-level fields:
//   conds     [{ when, n, parts }]  gated abilities (§7.3): metamorph, wave_striker,
//             accel, turbo_rush, shield_force
//   grants    parts a cross gear gives the creature it is crossed to
//   share     parts a サバイバー shares with your other survivors
//   evo       { kind, count: {min, max}, src, from } for evolution cards

import { valueChoiceProblem } from './value-choice.js';
import { condProblem } from './conditions.js';
import { FAMILIES, SEL_ZONES } from './select.js';

const CIV_LIST = ['light', 'water', 'darkness', 'fire', 'nature'];

/** Evolution keywords and their default source count. */
export const EVO_KINDS = {
  evolution: 1, evolution_v: 2, evolution_gv: 3, ultimate_evolution: 1, evolution_gear: 1, evolution_cross_gear: 1
};
const GEAR_EVO = new Set(['evolution_gear', 'evolution_cross_gear']);

/** Keywords that are plain flags (markers included: their abilities are gated or triggered tags). */
export const FLAG_KW = new Set([
  'unblockable_creature', 'cannot_be_attacked_same_civ',
  'blocker', 'speed_attacker', 'shield_trigger', 'slayer', 'cannot_attack', 'cannot_attack_player',
  'must_attack', 'unblockable', 'tapped_in_mana', 'attack_untapped', 'charger', 'survivor', 'night_magic',
  'soul_shift', 'cross_gear', 'castle', 'cannot_be_attacked', 'cannot_attack_creature', 'cannot_block',
  'meteorburn', 'silent_skill', 'accel', 'wave_striker', 'turbo_rush', 'shield_force', 'lost_prism', 'samurai_generate',
  'shield_saver', 'untargetable', 'must_block', 'any_evolution_base', 'cyclone', 'shield_trigger_x', 'bakushin_double',
  'dynamo', 'wins_battles', 'attack_focus', 'attackable_untapped', 'untap_after_block', 'blocker_dies', 'unlock_attack',
  'summon_after_cast', 'deny_trigger_all', 'evolutions_enter_tapped', 'choose_shield_break',
  'blocked_no_battle', 'blocking_no_battle', 'unlock_attack_player', 'unblockable_creature',
  'silent_enter_tapped', 'no_mana_untap', 'cannot_be_tapped_by_opp', 'deny_tap_abilities',
  'shield_owner_chooses', 'shield_opponent_chooses', 'attack_focus_once', 'cast_more_opp_shields',
  'steal_trigger_spells', 'no_creature_untap'
]);
/** Gates (§7.3) the engine runs, with their default threshold. */
export const GATES = { wave_striker: 2, metamorph: 7, accel: 0, turbo_rush: 0, shield_force: 0 };

export const TRIGGERS = new Set([
  'creature_enter', 'creature_destroyed', 'creature_attacked', 'creature_block', 'creature_evolved', 'creature_summoned',
  'enter', 'cast', 'attack', 'destroyed', 'turn_end', 'turn_start', 'leave', 'attacked', 'block', 'blocked', 'unblocked',
  'battle_win', 'break_shield', 'shield_broken', 'opp_summon', 'opp_cast', 'evolve', 'crossed', 'tap_ability', 'silent_skill',
  'battle', 'other_enter', 'other_destroyed', 'link', 'fortify', 'opp_attack', 'opp_unblocked', 'creature_attack', 'any_cast', 'normal_draw',
  'opp_play', 'break_each_shield', 'battle_to_grave',
  'opp_shield_trigger', 'broken_shield_trigger', 'hand_to_grave', 'own_mana_destroyed_by_opp'
]);
const WHO_TRIGGERS = new Set(['turn_start', 'turn_end', 'other_enter', 'other_destroyed', 'creature_attack', 'any_cast', 'creature_enter', 'creature_destroyed', 'creature_attacked', 'creature_block', 'creature_evolved', 'creature_summoned']);
export const WHILE = new Set(['attacking', 'blocking', 'battling', 'my_turn', 'opp_turn', 'tapped', 'linked']);
export const OPS = new Set([
  'watch',
  'draw', 'tap', 'untap', 'destroy', 'move', 'power', 'discard_random', 'discard', 'look', 'reveal', 'search', 'shuffle',
  'choose', 'if_done', 'put_into_battle', 'cast_free', 'break_shield', 'grant', 'grant_scope', 'deny', 'extra_turn', 'win', 'lose', 'delayed', 'redraw_hand', 'move_evolution_top', 'choose_value', 'swap_hand_mana', 'reveal_until',
  'stay', 'shield_peek', 'shield_reveal', 'shield_cast', 'equalize_shields', 'force_block', 'untap_with_mana', 'pay_mana_races'
]);
export const MOVE_TO = {
  grave: ['grave'], mana: ['mana'], hand: ['hand'], shield: ['shields'], deck_bottom: ['deck', 'bottom'], deck_top: ['deck', 'top'],
  battle: ['battle'], shield_stack: ['shield_stack']
};
const DENY = new Set(['attack', 'attack_player', 'block', 'untap']);
const UNTIL = new Set(['turn_end', 'leave', 'next_turn']);
const SEL_KEYS = new Set([
  'canAttack',
  'self', 'side', 'zone', 'type', 'civ', 'notCiv', 'multicolor', 'race', 'raceFamily', 'family', 'ids', 'evolution', 'power', 'cost',
  'tapped', 'has', 'notSelf', 'anyOf', 'not', 'ref', 'count', 'upTo', 'chooser', 'extreme', 'totalPowerMax', 'sameNameAs', 'nameGroups', 'distinct', 'min', 'blind', 'exclude', 'costMaxCount', 'costChosen'
]);
const OP_KEYS = {
  choose_value: ['kind', 'options', 'max', 'do'],
  swap_hand_mana: ['side'],
  reveal_until: ['side', 'filter', 'to', 'rest'],
  pay_mana_races: ['races'],
  stay: [],
  shield_peek: ['sel'],
  shield_reveal: ['sel'],
  shield_cast: ['sel'],
  equalize_shields: [],
  force_block: ['sel'],
  untap_with_mana: [],
  watch: ['ability', 'until'],
  redraw_hand: ['side'],
  move_evolution_top: ['sel', 'to'],
  draw: ['n', 'upTo', 'side'],
  discard_random: ['n', 'side'],
  discard: ['sel'],
  tap: ['sel'],
  untap: ['sel'],
  destroy: ['sel'],
  move: ['sel', 'to', 'noTrigger', 'order', 'tapped'],
  power: ['sel', 'n', 'until', 'per'],
  look: ['sel'],
  reveal: ['sel'],
  search: ['sel', 'to', 'tapped', 'allowEvolution'],
  shuffle: ['sel', 'side'],
  choose: ['sel', 'save'],
  if_done: ['cost', 'do'],
  put_into_battle: ['sel', 'tapped', 'allowEvolution'],
  cast_free: ['sel'],
  break_shield: ['n', 'side'],
  grant: ['sel', 'ability', 'kw', 'n', 'until', 'per'],
  grant_scope: ['scope', 'ability', 'until', 'starts'],
  deny: ['sel', 'action', 'until'],
  extra_turn: ['then'],
  win: ['side'],
  lose: ['side'],
  delayed: ['when', 'do']
};
const COMMON_KEYS = new Set(['op', 'may', 'if']);

const posInt = (n) => Number.isInteger(n) && n > 0;
/** `{ count: <selector> }` (「…1体につき」) or `{ chosen: true }` (「その枚数と同じ数」): a count worked out when the step runs. */
export function dynCount(v) {
  const timesOk = (x) => x.times === undefined || (Number.isInteger(x.times) && x.times > 0);
  const chosen = isObj(v) && v.chosen === true && Object.keys(v).every((k) => k === 'chosen' || k === 'times') && timesOk(v);
  const counted = isObj(v) && isObj(v.count) && !selProblem(v.count)
    && Object.keys(v).every((k) => k === 'count' || k === 'times' || k === 'add') && timesOk(v) && (v.add === undefined || (Number.isInteger(v.add) && v.add >= 0));
  return chosen || counted || (isObj(v) && Object.keys(v).length === 1 && v.history === 'opponent_shields_broken_by_creatures');
}
const rangeOk = (r) => typeof r === 'number' || (Array.isArray(r) && r.length === 2 && r.every((x) => x === null || x === 'any' || typeof x === 'number'));
const isObj = (x) => !!x && typeof x === 'object' && !Array.isArray(x);
const referenceName = x => typeof x === 'string' && /^[a-z][a-z0-9_]*$/.test(x) && !['constructor', 'prototype'].includes(x);

function drawNumberOk(n) {
  if (posInt(n)) return true;
  if (isObj(n) && n.chosen === true && Object.keys(n).every((k) => k === 'chosen' || k === 'times')
    && (n.times === undefined || posInt(n.times))) return true;
  if (isObj(n) && isObj(n.count) && Object.keys(n).every((k) => k === 'count' || k === 'times')
    && (n.times === undefined || posInt(n.times)) && !selProblem(n.count)) return true;
  if (!isObj(n) || Object.keys(n).length !== 1) return false;
  const selectors = n.count ? [n.count] : n.difference;
  if (!Array.isArray(selectors) || (n.difference && selectors.length !== 2)) return false;
  return selectors.every((sel) => isObj(sel) && ['self', 'opp', 'any'].includes(sel.side)
    && ['battle', 'hand'].includes(sel.zone)
    && Object.keys(sel).every((k) => ['side', 'zone', 'type', 'race', 'raceFamily', 'family', 'civ'].includes(k))
    && !selProblem(sel)
    && ['race', 'civ'].every((key) => sel[key] === undefined || (Array.isArray(sel[key]) ? sel[key] : [sel[key]]).every((v) => typeof v === 'string'))
    && (sel.type === undefined || sel.type === 'creature'));
}

export function clone(x) {
  return JSON.parse(JSON.stringify(x));
}

// ------------------------------------------------------------- selectors

/** Why a selector is outside the engine (null when supported). */
export function selProblem(sel) {
  if (!isObj(sel)) return 'missing selector';
  for (const k of Object.keys(sel)) if (!SEL_KEYS.has(k)) return 'unsupported selector key ' + k;
  if (sel.self !== undefined && sel.self !== true) return 'bad self';
  if (sel.side !== undefined && !['self', 'opp', 'any', 'chosen_owner'].includes(sel.side)) return 'bad side ' + sel.side;
  if (sel.costMaxCount !== undefined && (!isObj(sel.costMaxCount) || Object.keys(sel.costMaxCount).some(k => !['side', 'zone'].includes(k)) || sel.costMaxCount.zone !== 'mana' || !['self', 'opp', 'chosen_owner'].includes(sel.costMaxCount.side))) return 'bad mana cost limit';
  if (sel.costChosen !== undefined && sel.costChosen !== true) return 'bad chosen cost';
  if ([sel.cost, sel.costMaxCount, sel.costChosen].filter(x => x !== undefined).length > 1) return 'ambiguous cost limit';
  if (sel.zone !== undefined) {
    const zones = Array.isArray(sel.zone) ? sel.zone : [sel.zone];
    if (!zones.length || zones.some((z) => typeof z !== 'string' || (z !== 'under' && !SEL_ZONES[z]))) return 'unsupported zone ' + sel.zone;
  }
  if (sel.count !== undefined && sel.count !== 'all' && !posInt(sel.count) && !dynCount(sel.count)) return 'bad count';
  if (sel.upTo !== undefined && sel.upTo !== 'all' && !posInt(sel.upTo) && !dynCount(sel.upTo)) return 'bad upTo';
  if (sel.nameGroups !== undefined && (sel.sameNameAs !== 'it' || !Array.isArray(sel.nameGroups) || sel.nameGroups.some((a) => !Array.isArray(a) || a.some((id) => typeof id !== 'string')))) return 'bad name groups';
  if (sel.sameNameAs !== undefined && sel.sameNameAs !== 'it') return 'bad name reference';
  if (sel.distinct !== undefined && sel.distinct !== 'civ') return 'bad distinct count';
  if (sel.min !== undefined && (sel.min !== 1 || sel.upTo === undefined)) return 'bad selection minimum';
  if (sel.blind !== undefined && (sel.blind !== true || sel.zone !== 'hand')) return 'bad blind selection';
  if (sel.count !== undefined && sel.upTo !== undefined) return 'count and upTo together';
  if (sel.chooser !== undefined && !['self', 'opp', 'random'].includes(sel.chooser)) return 'bad chooser';
  for (const key of ['raceFamily', 'family']) {
    const families = Array.isArray(sel[key]) ? sel[key] : [sel[key]];
    if (sel[key] !== undefined && (!families.length || !families.every((f) => FAMILIES.has(f)))) return 'unknown race family';
  }
  if (sel.extreme !== undefined && (sel.extreme !== 'lowest_power' || sel.zone !== 'battle' || sel.type !== 'creature')) return 'bad selector extreme';
  if (sel.totalPowerMax !== undefined && (!posInt(sel.totalPowerMax) || sel.zone !== 'battle' || sel.type !== 'creature' || sel.upTo !== 'all' || sel.chooser !== undefined || sel.self !== undefined || sel.ref !== undefined)) return 'bad total power limit';
  if (sel.power !== undefined && !rangeOk(sel.power)) return 'bad power range';
  if (sel.cost !== undefined && !rangeOk(sel.cost)) return 'bad cost range';
  if (sel.has !== undefined && typeof sel.has !== 'string') return 'bad has';
  if (sel.canAttack !== undefined && (sel.canAttack !== true || sel.zone !== 'battle')) return 'bad canAttack filter';
  if (sel.ref !== undefined && !['it', 'rest', 'attacker', 'blocker', 'attack_target'].includes(sel.ref) && !(typeof sel.ref === 'string' && sel.ref.startsWith('saved:') && referenceName(sel.ref.slice(6)))) return 'bad ref';
  if (sel.exclude !== undefined && !referenceName(sel.exclude)) return 'bad excluded reference';
  if (sel.ids !== undefined && !(Array.isArray(sel.ids) && sel.ids.every((x) => typeof x === 'string'))) return 'bad ids';
  for (const k of ['anyOf']) {
    if (sel[k] === undefined) continue;
    if (!Array.isArray(sel[k]) || !sel[k].length) return 'bad ' + k;
    for (const sub of sel[k]) {
      const why = filterProblem(sub);
      if (why) return why;
    }
  }
  if (sel.not !== undefined) {
    const why = filterProblem(sel.not);
    if (why) return why;
  }
  return null;
}

/** A selector fragment (inside `not` / `anyOf`): filter keys only. */
function filterProblem(f) {
  if (!isObj(f)) return 'bad selector fragment';
  for (const k of ['zone', 'side', 'count', 'upTo', 'chooser', 'self', 'ref', 'extreme', 'totalPowerMax', 'exclude', 'costMaxCount', 'costChosen']) if (f[k] !== undefined) return 'bad selector fragment key ' + k;
  return selProblem(f);
}

const cond = (c) => condProblem(c, selProblem);

// ------------------------------------------------------------- effect nodes

export function seqSteps(node) {
  if (Array.isArray(node)) return node;
  if (Array.isArray(node.seq)) return node.seq;
  if (node.op === 'seq') return node.steps || node.do;
  return null;
}

/** `{ modes: [...] }` or `{ op: 'modes', modes: [...] }`. */
export function modesOf(node) {
  return Array.isArray(node.modes) && (node.op === undefined || node.op === 'modes') ? node.modes : null;
}

/** `{ op: 'if', if, do, else? }` or `{ if, do, else? }` (no op). */
export function isIfNode(node) {
  return node.op === 'if' || (node.op === undefined && node.if !== undefined && node.do !== undefined);
}

function firstProblem(nodes) {
  for (const n of nodes) {
    const why = nodeProblem(n);
    if (why) return why;
  }
  return null;
}

/** Why an effect node is outside the engine (null when supported). */
export function nodeProblem(node) {
  if (!node || typeof node !== 'object') return 'effect is not an object';
  const steps = seqSteps(node);
  if (steps !== null) {
    if (!Array.isArray(node)) {
      const allowed = node.op === 'seq' ? ['op', 'steps', 'do'] : ['seq'];
      for (const k of Object.keys(node)) if (!allowed.includes(k)) return 'unsupported seq field ' + k;
      if (node.steps !== undefined && node.do !== undefined) return 'ambiguous seq steps';
    }
    return Array.isArray(steps) && steps.length ? firstProblem(steps) : 'seq without steps';
  }
  const modes = modesOf(node);
  if (modes) {
    if (modes.length < 2) return 'modes needs two or more choices';
    for (const k of Object.keys(node)) if (!['op', 'modes', 'n'].includes(k)) return 'unsupported modes field ' + k;
    if (node.n !== undefined && node.n !== 1) return 'only one mode can be chosen';
    return firstProblem(modes);
  }
  if (isIfNode(node)) {
    for (const k of Object.keys(node)) if (!['op', 'if', 'do', 'else'].includes(k)) return 'unsupported if field ' + k;
    return cond(node.if) || nodeProblem(node.do) || (node.else !== undefined ? nodeProblem(node.else) : null);
  }
  if (node.may && typeof node.may === 'object') {
    if (Object.keys(node).some((k) => k !== 'may')) return 'unsupported may wrapper field';
    return nodeProblem(node.may);
  }
  if (node.op === 'may') {
    if (Object.keys(node).some((k) => !['op', 'do'].includes(k))) return 'unsupported may wrapper field';
    return nodeProblem(node.do);
  }
  if (typeof node.op === 'string' && node.op.startsWith('special:')) return 'special ' + node.op.slice(8) + ' is not implemented';
  if (!OPS.has(node.op)) return 'unsupported op ' + node.op;
  if (Array.isArray(node.sel?.zone) && !['tap', 'untap', 'destroy', 'move', 'power', 'discard', 'grant', 'deny', 'choose'].includes(node.op)) return 'union zones unsupported for ' + node.op;
  const allowed = OP_KEYS[node.op];
  for (const k of Object.keys(node)) if (!COMMON_KEYS.has(k) && !allowed.includes(k)) return 'unsupported ' + node.op + ' field ' + k;
  if (node.may !== undefined && node.may !== true && node.may !== false) return 'bad may';
  if (node.if !== undefined) {
    const why = cond(node.if);
    if (why) return why;
  }
  switch (node.op) {
    case 'choose_value': return valueChoiceProblem(node, nodeProblem);
    case 'reveal_until':
      if (!['self', 'opp', 'chosen_owner'].includes(node.side) || node.to !== 'battle' || node.rest !== 'grave') return 'bad reveal-until destination';
      return !node.filter || node.filter.type !== 'creature' || node.filter.evolution !== false || Object.keys(node.filter).length !== 2 ? 'bad reveal-until filter' : null;
    case 'choose':
      if (node.save !== undefined && !referenceName(node.save)) return 'bad saved reference';
      return selProblem(node.sel);
    case 'swap_hand_mana':
      return ['self', 'opp', 'any'].includes(node.side) ? null : 'bad exchange side';
    case 'pay_mana_races':
      return Array.isArray(node.races) && node.races.length === 2 && node.races.every((r) => typeof r === 'string' && r.startsWith('race_')) ? null : 'bad mana race payment';
    case 'stay':
    case 'equalize_shields':
    case 'untap_with_mana':
      return null;
    case 'shield_peek':
    case 'shield_reveal':
    case 'shield_cast':
      return node.sel?.zone === 'shield' ? selProblem(node.sel) : 'requires shield selector';
    case 'watch':
      if (node.until !== 'turn_end' || !node.ability || !['creature_destroyed', 'creature_summoned'].includes(node.ability.on)) return 'bad watcher';
      return triggerProblem(node.ability);
    case 'draw':
      if (node.upTo !== undefined && !posInt(node.upTo) && !dynCount(node.upTo)) return 'bad upTo';
      if (node.n !== undefined && !drawNumberOk(node.n)) return 'bad n';
      if (node.side !== undefined && !['self', 'opp'].includes(node.side)) return 'bad side';
      return null;
    case 'redraw_hand':
      return ['self', 'opp', 'choose'].includes(node.side) ? null : 'bad redraw side';
    case 'discard_random':
      if (node.n !== undefined && !posInt(node.n) && !dynCount(node.n)) return 'bad n';
      if (node.side !== undefined && !['self', 'opp'].includes(node.side)) return 'bad side';
      return null;
    case 'move_evolution_top':
      if (!['mana', 'grave'].includes(node.to)) return 'bad evolution top destination';
      if (!node.sel || node.sel.zone !== 'battle' || node.sel.evolution !== true) return 'evolution top requires an evolution battle selector';
      return selProblem(node.sel);
    case 'move':
      if (node.tapped !== undefined && (typeof node.tapped !== 'boolean' || node.to !== 'mana')) return 'bad tapped move';
      if (!MOVE_TO[node.to]) return 'unsupported move destination ' + node.to;
      if (node.to === 'battle') return 'move to the battle zone is put_into_battle';
      if (node.noTrigger !== undefined && typeof node.noTrigger !== 'boolean') return 'bad noTrigger';
      if (node.order !== undefined && (node.order !== 'choose' || !['deck_top', 'deck_bottom'].includes(node.to))) return 'bad move order';
      return selProblem(node.sel);
    case 'power':
      if (typeof node.n !== 'number') return 'bad power n';
      if (node.until !== undefined && !UNTIL.has(node.until)) return 'unsupported until ' + node.until;
      if (node.per !== undefined && selProblem(node.per)) return 'bad per';
      return selProblem(node.sel);
    case 'search':
      if (node.allowEvolution !== undefined && (node.allowEvolution !== true || node.to !== 'battle')) return 'bad evolution entry';
      if (node.to !== undefined && !['hand', 'battle', 'mana', 'grave', 'deck_top', 'deck_bottom', 'shield'].includes(node.to)) return 'unsupported search destination ' + node.to;
      if (node.tapped !== undefined && typeof node.tapped !== 'boolean') return 'bad tapped';
      return node.sel === undefined ? null : selProblem(node.sel);
    case 'put_into_battle':
      if (node.allowEvolution !== undefined && node.allowEvolution !== true) return 'bad evolution entry';
      if (node.tapped !== undefined && typeof node.tapped !== 'boolean') return 'bad tapped';
      return selProblem(node.sel);
    case 'shuffle':
      if (node.side !== undefined && !['self', 'opp'].includes(node.side)) return 'bad side';
      return node.sel === undefined ? null : selProblem(node.sel);
    case 'if_done':
      return nodeProblem(node.cost) || nodeProblem(node.do);
    case 'delayed':
      if (!['battle_end', 'attack_end', 'turn_end'].includes(node.when)) return 'unsupported delayed when ' + node.when;
      return nodeProblem(node.do);
    case 'break_shield':
      if (node.n !== undefined && node.n !== 'all' && !posInt(node.n)) return 'bad n';
      if (node.side !== undefined && !['self', 'opp'].includes(node.side)) return 'bad side';
      return null;
    case 'grant_scope': {
      if (!isObj(node.scope) || selProblem(node.scope) || (node.scope.zone !== undefined && node.scope.zone !== 'battle')) return 'bad grant scope';
      if (['self', 'ref', 'count', 'upTo', 'chooser'].some((key) => node.scope[key] !== undefined)) return 'grant scope must be a live filter';
      if (!['turn_end', 'next_opp_turn_end', 'next_turn', 'leave'].includes(node.until)) return 'bad scoped expiry';
      if (node.starts !== undefined && (node.starts !== 'next_opp_turn' || node.until !== 'next_opp_turn_end')) return 'bad scoped start';
      if (!node.ability || compileParts([].concat(node.ability), null).unsupported.length) return 'unsupported scoped ability';
      return null;
    }
    case 'grant': {
      if (node.until !== undefined && node.until !== 'next_opp_turn_end' && !UNTIL.has(node.until)) return 'unsupported until ' + node.until;
      const ab = grantedOf(node);
      if (!ab) return 'grant needs an ability';
      const parts = compileParts([].concat(ab), null);
      if (parts.unsupported.length) return 'unsupported granted ability';
      if (node.per !== undefined && (selProblem(node.per) || !isObj(ab) || typeof ab.n !== 'number')) return 'bad per';
      return selProblem(node.sel);
    }
    case 'deny':
      if (!DENY.has(node.action)) return 'unsupported deny ' + node.action;
      if (node.until !== undefined && !UNTIL.has(node.until)) return 'unsupported until ' + node.until;
      return selProblem(node.sel);
    case 'extra_turn':
      if (node.then !== undefined) {
        if (!isObj(node.then) || node.then.on !== 'turn_end') return 'extra_turn then must be a turn_end ability';
        for (const k of Object.keys(node.then)) if (!['on', 'do', 'may'].includes(k)) return 'unsupported then field ' + k;
        return nodeProblem(node.then.do);
      }
      return null;
    case 'win':
    case 'lose':
      if (node.side !== undefined && !['self', 'opp'].includes(node.side)) return 'bad side';
      return null;
    default:
      return selProblem(node.sel);
  }
}

/** The ability a `grant` op gives: `ability: <ability>` (§7.4), or `{ kw, n? }`. */
export function grantedOf(node) {
  if (node.ability !== undefined) return node.ability;
  if (typeof node.kw === 'string') return node.n === undefined ? { kw: node.kw } : { kw: node.kw, n: node.n };
  return null;
}

// ------------------------------------------------------------- abilities

/** Why a triggered (or activated) ability is outside the engine (null when supported). */
export function triggerProblem(ab) {
  if (!TRIGGERS.has(ab.on)) return 'unsupported trigger ' + ab.on;
  for (const k of Object.keys(ab)) if (!['on', 'who', 'may', 'do', 'if', 'cost', 'target', 'filter'].includes(k)) return 'unsupported trigger field ' + k;
  if (ab.filter !== undefined && (!['other_enter', 'other_destroyed', 'creature_enter', 'creature_destroyed', 'creature_attacked', 'creature_block', 'creature_evolved', 'creature_summoned'].includes(ab.on) || filterProblem(ab.filter))) return 'bad trigger filter';
  if (ab.target !== undefined && (!['attack', 'blocked'].includes(ab.on) || !['player', 'creature'].includes(ab.target))) return 'bad trigger target';
  if (ab.cost !== undefined) {
    if (ab.on !== 'tap_ability' || !isObj(ab.cost)) return 'bad cost';
    for (const k of Object.keys(ab.cost)) if (k !== 'tap_mana') return 'unsupported tap ability cost ' + k;
    if (ab.cost.tap_mana !== undefined && !posInt(ab.cost.tap_mana)) return 'bad tap_mana';
  }
  if (ab.who !== undefined) {
    if (WHO_TRIGGERS.has(ab.on) ? !['self', 'opp', 'any'].includes(ab.who) : ab.who !== 'self') return 'unsupported who ' + ab.who;
  }
  if (ab.may !== undefined && typeof ab.may !== 'boolean') return 'bad may';
  if (ab.if !== undefined) {
    const why = cond(ab.if);
    if (why) return why;
  }
  return nodeProblem(ab.do);
}

/** `while`: a state string or a condition (§7.7). */
function whileProblem(w) {
  if (w === undefined) return null;
  if (typeof w === 'string') return WHILE.has(w) ? null : 'unsupported while ' + w;
  return cond(w);
}

function staticProblem(ab) {
  const common = ['static', 'while', 'if', 'scope', 'each'];
  const allowed = { power: ['n', 'per'], gain: ['ability'], add_race: ['race', 'family'], break_multiplier: ['n'], cost: ['action', 'n', 'per', 'upTo', 'may', 'floor'] }[ab.static];
  if (!allowed) return 'unsupported static ' + ab.static;
  for (const k of Object.keys(ab)) if (!common.includes(k) && !allowed.includes(k)) return 'unsupported ' + ab.static + ' field ' + k;
  if (ab.each !== undefined && (ab.each !== 'attacking' || ab.scope === undefined)) return 'bad each';
  const why = whileProblem(ab.while) || (ab.if !== undefined ? cond(ab.if) : null) || (ab.scope !== undefined ? selProblem(ab.scope) : null);
  if (why) return why;
  switch (ab.static) {
    case 'break_multiplier':
      return posInt(ab.n) ? null : 'bad break multiplier';
    case 'add_race':
      if (ab.family !== undefined) return ab.race === undefined && FAMILIES.has(ab.family) ? null : 'bad added race family';
      return typeof ab.race === 'string' || (Array.isArray(ab.race) && ab.race.length && ab.race.every((r) => typeof r === 'string')) ? null : 'bad added race';
    case 'power':
      if (typeof ab.n !== 'number') return 'bad power n';
      return ab.per !== undefined ? selProblem(ab.per) : null;
    case 'gain': {
      const sub = compileParts([].concat(ab.ability), null);
      return sub.unsupported.length ? 'unsupported gained ability' : null;
    }
    case 'cost':
      if (!Number.isInteger(ab.n)) return 'bad cost n';
      if (ab.action !== undefined && ab.action !== 'summon' && ab.action !== 'cast') return 'bad cost action';
      if (ab.floor !== undefined && !(Number.isInteger(ab.floor) && ab.floor >= 0)) return 'bad floor';
      if (ab.upTo !== undefined && typeof ab.upTo !== 'boolean') return 'bad upTo';
      if (ab.may !== undefined && typeof ab.may !== 'boolean') return 'bad may';
      return ab.per !== undefined ? selProblem(ab.per) : null;
    default:
      return null;
  }
}

function replaceProblem(ab) {
  if (ab.replace === 'shield_break') {
    const node = ab.with, cost = node?.cost, sel = cost?.sel;
    return Object.keys(ab).every((k) => ['replace', 'with', 'may'].includes(k)) && ab.may === true
      && !nodeProblem(node) && node.op === 'if_done' && cost?.op === 'discard'
      && Object.keys(cost).length === 2 && sel?.side === 'self' && sel.zone === 'hand' && sel.count === 2 && Object.keys(sel).length === 3
      && node.do?.op === 'stay' && Object.keys(node.do).length === 1 ? null : 'bad shield break replacement';
  }
  if (ab.replace === 'discarded') return Object.keys(ab).every((k) => ['replace', 'with', 'may'].includes(k)) && ab.with === 'battle' && (ab.may === undefined || typeof ab.may === 'boolean') ? null : 'bad discard replacement';
  for (const k of Object.keys(ab)) if (!['replace', 'with', 'may', 'if', 'scope'].includes(k)) return 'unsupported replacement field ' + k;
  if (ab.may !== undefined && typeof ab.may !== 'boolean') return 'bad may';
  if (ab.if !== undefined) {
    const why = cond(ab.if);
    if (why) return why;
  }
  if (ab.replace === 'shield_trigger_spell_end') return ab.with === 'hand' && ab.may === undefined && ab.if === undefined && ab.scope === undefined ? null : 'bad shield trigger spell replacement';
  if (ab.replace === 'self_destroyed' || ab.replace === 'self_leave') return ab.scope === undefined ? nodeProblem(ab.with) : 'unsupported replacement field scope';
  // 「自分の他の闇のクリーチャーがバトルゾーンから墓地に置かれるとき、その…を手札に戻してよい」: `with` acts on the creature (ref 'it')
  if (ab.replace === 'other_destroyed') {
    if (!isObj(ab.scope) || selProblem(ab.scope)) return 'bad replacement scope';
    return nodeProblem(ab.with);
  }
  if (ab.replace === 'fortified_shield_break') {
    return ab.with === 'own_shield_to_hand' && ab.may === true && ab.if === undefined
      ? null : 'unsupported fortified shield replacement';
  }
  if (ab.replace === 'broken_shield_to_hand') {
    if (ab.with !== 'to_grave' && ab.with !== 'grave') return 'unsupported broken shield replacement ' + JSON.stringify(ab.with);
    if (ab.may || ab.if) return 'broken shield replacement takes no may / if';
    return null;
  }
  return 'unsupported replacement ' + ab.replace;
}

// ------------------------------------------------------------- evolution sources

const SRC_KEYS = new Set(['race', 'raceFamily', 'family', 'anyOf', 'allOf', 'civ', 'multicolor', 'has', 'evolution', 'ids', 'count', 'from']);
const SRC_FROM = new Set(['battle', 'mana', 'hand', 'grave', 'deck']);

function countProblem(c) {
  if (c === undefined) return null;
  if (Number.isInteger(c) && c >= 1) return null;
  if (isObj(c) && Number.isInteger(c.min) && c.min >= 1 && (c.max === 'any' || (Number.isInteger(c.max) && c.max >= c.min))) return null;
  return 'unsupported evolution count';
}

/** Why an evolution `src` (or a §7.1 filter, with top = false) is outside the engine (null when supported). */
export function srcProblem(src, top = true) {
  if (!isObj(src)) return 'evolution source missing';
  for (const k of Object.keys(src)) if (!SRC_KEYS.has(k)) return 'unsupported evolution source kind ' + k;
  if (src.from !== undefined && (!top || !SRC_FROM.has(src.from))) return 'unsupported evolution source zone ' + src.from;
  const why = countProblem(src.count);
  if (why) return why;
  if (src.raceFamily !== undefined && !FAMILIES.has(src.raceFamily)) return 'unknown race family ' + src.raceFamily;
  if (src.family !== undefined && !FAMILIES.has(src.family)) return 'unknown race family ' + src.family;
  if (src.multicolor !== undefined && src.multicolor !== true) return 'bad multicolor';
  if (src.evolution !== undefined && typeof src.evolution !== 'boolean') return 'bad evolution';
  if (src.has !== undefined && typeof src.has !== 'string') return 'bad has';
  if (src.ids !== undefined && !(Array.isArray(src.ids) && src.ids.length && src.ids.every((x) => typeof x === 'string'))) return 'bad ids';
  if (src.anyOf !== undefined) {
    if (!Array.isArray(src.anyOf) || !src.anyOf.length) return 'bad anyOf';
    for (const sub of src.anyOf) {
      const w = srcProblem(sub, false);
      if (w) return w;
    }
  }
  if (src.allOf !== undefined) {
    if (!top) return 'nested allOf';
    if (!Array.isArray(src.allOf) || src.allOf.length < 2) return 'bad allOf';
    if (src.count !== undefined && src.count !== allOfTotal(src)) return 'allOf count mismatch';
    for (const sub of src.allOf) {
      if (sub.allOf !== undefined) return 'nested allOf';
      if (sub.count !== undefined && !(Number.isInteger(sub.count) && sub.count >= 1)) return 'bad allOf part count';
      const w = srcProblem(Object.assign({}, sub, { count: undefined }), false);
      if (w) return w;
    }
  }
  return null;
}

export function allOfTotal(src) {
  return src.allOf.reduce((k, sub) => k + (sub.count === undefined ? 1 : sub.count), 0);
}

function evoCount(kind, src) {
  if (src.allOf) {
    const n = allOfTotal(src);
    return { min: n, max: n };
  }
  const c = src.count === undefined ? EVO_KINDS[kind] : src.count;
  if (typeof c === 'number') return { min: c, max: c };
  return { min: c.min, max: c.max === 'any' ? Infinity : c.max };
}

/** A §7.1 filter as a battle-zone selector fragment (filters and selectors share the keys, except `anyOf` of filters). */
export function filterSel(f) {
  const out = {};
  for (const [k, v] of Object.entries(f || {})) {
    if (k === 'anyOf') out.anyOf = v.map(filterSel);
    else out[k] = v;
  }
  return out;
}

function filterBad(f) {
  return !isObj(f) || !!srcProblem(f, false) || f.count !== undefined || f.from !== undefined || f.allOf !== undefined;
}

// ------------------------------------------------------------- compiling parts

export function newParts() {
  return { kw: {}, triggers: [], statics: [], replaces: [], era: [] };
}

// Launcher E substitutes numbers only after the player chooses tapped creatures.
// Validate the remaining effect shape now, without accepting arbitrary expressions.
function launcherTemplate(node, key = '') {
  if (Array.isArray(node)) return node.map((value) => launcherTemplate(value, key));
  if (!isObj(node)) return node;
  if (node.launcher !== undefined) {
    if (!['n', 'count', 'upTo', 'power'].includes(key)
      || !['count', 'power'].includes(node.launcher)
      || Object.keys(node).some((k) => !['launcher', 'times'].includes(k))
      || (node.times !== undefined && !posInt(node.times))) throw new Error('bad launcher placeholder');
    return 1;
  }
  return Object.fromEntries(Object.entries(node).map(([k, value]) => [k, launcherTemplate(value, k)]));
}

export function eraProblem(ab) {
  const allowed = {
    fort_e: ['filter', 'do'], thrilling_three: ['filter', 'do'],
    launcher_e: ['filter', 'do'], o_drive: ['mana', 'do'], break_bonus: ['do']
  }[ab.kw];
  if (!allowed || Object.keys(ab).some((k) => k !== 'kw' && !allowed.includes(k))) return 'unsupported era field';
  if (allowed.includes('filter') && filterBad(ab.filter)) return 'bad era filter';
  if (ab.kw === 'o_drive' && (!Array.isArray(ab.mana) || !ab.mana.length || ab.mana.some((m) =>
    !isObj(m) || Object.keys(m).some((k) => !['civ', 'n'].includes(k))
    || !['light', 'water', 'darkness', 'fire', 'nature'].includes(m.civ) || !posInt(m.n)))) return 'bad extra mana';
  try {
    if (ab.kw === 'launcher_e' && ab.do?.op === 'launcher_clones') {
      if (Object.keys(ab.do).some((k) => !['op', 'groups'].includes(k))) return 'bad launcher clones field';
      if (ab.do.groups !== undefined && (!Array.isArray(ab.do.groups)
        || ab.do.groups.some((group) => !Array.isArray(group) || !group.length || group.some((id) => typeof id !== 'string')))) return 'bad clone groups';
      return null;
    }
    return nodeProblem(ab.kw === 'launcher_e' ? launcherTemplate(ab.do) : ab.do);
  } catch {
    return 'bad launcher placeholder';
  }
}

function maxBreaker(a, b) {
  if (a === 'all' || b === 'all') return 'all';
  return Math.max(a || 0, b);
}

/** Merge keyword `k` with value `v` into a kw object (breaker max, power_attacker sum, lists concat, others first wins). */
export function mergeKw(kw, k, v) {
  if (k === 'breaker') kw.breaker = maxBreaker(kw.breaker, v);
  else if (k === 'power_attacker' || k === 'extra_breaks') kw[k] = (kw[k] || 0) + v;
  else if (k === 'breakerPer' || k === 'unblockable_by' || k === 'cannot_be_attacked_by' || k === 'stealth'
    || k === 'attack_untapped_of' || k === 'deny_trigger' || k === 'cast_only' || k === 'blocker_civ' || k === 'blocker_of' || k === 'slayer_civ') kw[k] = (kw[k] || []).concat(v);
  else if (kw[k] === undefined) kw[k] = v;
}

/**
 * Compile a list of abilities into parts. `card` (null for granted abilities)
 * receives the card-level fields (evo, conds, grants). Returns the parts plus
 * the unsupported abilities.
 */
export function compileParts(list, card) {
  const parts = newParts();
  const unsupported = [];
  const bad = (ab) => unsupported.push(ab);
  for (const ab of list) {
    if (!isObj(ab)) {
      bad(ab);
      continue;
    }
    if (typeof ab.kw === 'string') compileKw(parts, ab, card, bad);
    else if (typeof ab.on === 'string') {
      if (triggerProblem(ab)) bad(ab);
      else parts.triggers.push(clone(ab));
    } else if (typeof ab.static === 'string') {
      if (staticProblem(ab)) bad(ab);
      else parts.statics.push(compileStatic(ab, card));
    } else if (typeof ab.replace === 'string') {
      if (replaceProblem(ab)) bad(ab);
      else parts.replaces.push(clone(ab));
    } else if (typeof ab.gate === 'string') {
      compileGate(ab, card, bad);
    } else if (ab.grant !== undefined) {
      compileGrant(parts, ab, card, bad);
    } else {
      bad(ab);
    }
  }
  return Object.assign(parts, { unsupported });
}

function compileStatic(ab, card) {
  const st = clone(ab);
  if (ab.static === 'gain') {
    st.static = 'grant';
    const sub = compileParts([].concat(ab.ability), null);
    delete sub.unsupported;
    st.parts = sub;
    delete st.ability;
  }
  if (card && card.type === 'castle' && st.scope === undefined && st.static !== 'cost') st.scope = { side: 'self', type: 'creature' };
  return st;
}

/** `{ gate: '<kw>', ability }` (§7.3): the ability holds only while the gate's condition holds. */
function compileGate(ab, card, bad) {
  if (!card || GATES[ab.gate] === undefined || ab.ability === undefined) return bad(ab);
  for (const k of Object.keys(ab)) if (!['gate', 'ability'].includes(k)) return bad(ab);
  const sub = compileParts([].concat(ab.ability), null);
  if (sub.unsupported.length) return bad(ab);
  delete sub.unsupported;
  card.conds.push({ when: ab.gate, n: GATES[ab.gate], parts: sub });
  return undefined;
}

/** `{ grant: ability | [abilities], scope?, while?, if? }`: to the crossed creature (gear), all your creatures (castle), or a scope. */
function compileGrant(parts, ab, card, bad) {
  for (const k of Object.keys(ab)) if (!['grant', 'scope', 'while', 'if'].includes(k)) return bad(ab);
  const sub = compileParts([].concat(ab.grant), null);
  if (sub.unsupported.length || whileProblem(ab.while) || (ab.if !== undefined && cond(ab.if)) || (ab.scope !== undefined && selProblem(ab.scope))) return bad(ab);
  delete sub.unsupported;
  const type = card && card.type;
  if (ab.scope === undefined && ab.while === undefined && ab.if === undefined && (type === 'gear' || type === 'evolution_gear')) {
    card.grants.push(sub);
    return undefined;
  }
  const st = { static: 'grant', parts: sub };
  if (ab.scope !== undefined) st.scope = clone(ab.scope);
  else if (type === 'castle') st.scope = { side: 'self', type: 'creature' };
  if (ab.while !== undefined) st.while = clone(ab.while);
  if (ab.if !== undefined) st.if = clone(ab.if);
  parts.statics.push(st);
  return undefined;
}

function compileKw(parts, ab, card, bad) {
  const k = ab.kw;
  const only = (...keys) => Object.keys(ab).every((x) => x === 'kw' || keys.includes(x));
  if (['fort_e', 'thrilling_three', 'launcher_e', 'o_drive', 'break_bonus'].includes(k)) {
    if (eraProblem(ab)) return bad(ab);
    parts.era.push(clone(ab));
  } else if (k === 'fortified_shield_trigger') {
    if (!only() || !card || card.type !== 'castle') return bad(ab);
    parts.kw[k] = true;
  } else if (k === 'breaker') {
    if (!only('n') || (ab.n !== undefined && ab.n !== 'all' && !posInt(ab.n))) return bad(ab);
    mergeKw(parts.kw, 'breaker', ab.n === 'all' ? 'all' : (posInt(ab.n) ? ab.n : 2));
  } else if (k === 'extra_breaks') {
    if (!only('n') || !posInt(ab.n)) return bad(ab);
    mergeKw(parts.kw, k, ab.n);
  } else if (k === 'power_attacker') {
    if (!only('n') || typeof ab.n !== 'number') return bad(ab);
    mergeKw(parts.kw, 'power_attacker', ab.n);
  } else if (EVO_KINDS[k]) {
    if (!card) return bad(ab);
    if (!only('src')) {
      card.evoError = 'unsupported evolution field';
      return bad(ab);
    }
    const why = srcProblem(ab.src);
    if (why) {
      card.evoError = why;
      return bad(ab);
    }
    if (GEAR_EVO.has(k) !== (card.type === 'evolution_gear')) {
      card.evoError = k + ' on a card of type ' + card.type;
      return bad(ab);
    }
    card.evo = { kind: k, count: evoCount(k, ab.src), src: clone(ab.src), from: GEAR_EVO.has(k) ? 'gear' : (ab.src.from || 'battle') };
    parts.kw[k] = true;
  } else if (k === 'metamorph') {
    if (!only('n') || (ab.n !== undefined && !posInt(ab.n))) return bad(ab);
    parts.kw.metamorph = ab.n === undefined ? GATES.metamorph : ab.n;
  } else if (FLAG_KW.has(k)) {
    if (!only()) return bad(ab);
    parts.kw[k] = true;
  } else if (k === 'ninja_strike') {
    if (!only('n') || !(Number.isInteger(ab.n) && ab.n >= 0)) return bad(ab);
    parts.kw.ninja_strike = ab.n;
  } else if (k === 'sympathy') {
    if (!only('filter', 'min') || filterBad(ab.filter) || !Object.keys(ab.filter).length) return bad(ab);
    if (ab.min !== undefined && !(Number.isInteger(ab.min) && ab.min >= 0)) return bad(ab);
    parts.kw.sympathy = { filter: filterSel(ab.filter), min: ab.min === undefined ? 2 : ab.min };
  } else if (k === 'saver') {
    if (!only('filter') || filterBad(ab.filter || {})) return bad(ab);
    parts.kw.saver = filterSel(ab.filter || {});
  } else if (k === 'crew_breaker') {
    if (!only('filter') || filterBad(ab.filter)) return bad(ab);
    mergeKw(parts.kw, 'breakerPer', [Object.assign(filterSel(ab.filter), { zone: 'battle', side: 'self', notSelf: true })]);
  } else if (k === 'cast_cost') {
    // 「…墓地に置かなければ、この呪文を唱えることはできない」: an effect done as the spell is cast; without it the spell cannot be cast.
    if (!only('do') || !card || card.type !== 'spell' || !isObj(ab.do) || ab.do.op !== 'move' || nodeProblem(ab.do)) return bad(ab);
    parts.kw.cast_cost = clone(ab.do);
  } else if (k === 'attack_cost') {
    const cost = ab.do, sel = cost?.sel;
    if (!only('do') || !isObj(cost) || cost.op !== 'move' || cost.to !== 'grave' || nodeProblem(cost)
      || cost.may !== undefined || cost.if !== undefined || !sel || sel.side !== 'self'
      || !['battle', 'hand'].includes(sel.zone) || sel.count !== 1 || sel.upTo !== undefined
      || sel.ref !== undefined || sel.self !== undefined || sel.chooser !== undefined
      || (sel.zone === 'battle' && (sel.type !== 'creature' || sel.notSelf !== true))) return bad(ab);
    parts.kw.attack_cost = clone(cost);
  } else if (k === 'deny_trigger' || k === 'cast_only') {
    // 「誰も闇のカードの「S・トリガー」を使えない」「誰も光以外の呪文を唱えることができない」: a civilization the rule is about.
    if (!only('civ') || typeof ab.civ !== 'string') return bad(ab);
    mergeKw(parts.kw, k, [ab.civ]);
  } else if (k === 'unblockable_by' || k === 'cannot_be_attacked_by' || k === 'attack_untapped_of') {
    if (!only('by') || selProblem(ab.by)) return bad(ab);
    mergeKw(parts.kw, k, [clone(ab.by)]);
  } else if (k === 'blocker_of') {
    if (!only('filter') || filterBad(ab.filter) || !Object.keys(ab.filter).length) return bad(ab);
    mergeKw(parts.kw, k, [clone(filterSel(ab.filter))]);
  } else if (k === 'slayer_civ' || k === 'blocker_civ') {
    // 「自然・光スレイヤー」「火・自然ブロッカー」: the keyword only works against those civilizations.
    const civs = Array.isArray(ab.civ) ? ab.civ : [ab.civ];
    if (!only('civ') || !civs.length || civs.some((c) => typeof c !== 'string' || !CIV_LIST.includes(c))) return bad(ab);
    mergeKw(parts.kw, k, civs.slice());
  } else if (k === 'attack_only') {
    if (!only('filter') || filterBad(ab.filter)) return bad(ab);
    parts.kw.attack_only = filterSel(ab.filter);
  } else if (k === 'stealth') {
    if (!only('civ') || typeof ab.civ !== 'string') return bad(ab);
    mergeKw(parts.kw, 'stealth', [ab.civ]);
  } else if (k === 'l_gate') {
    // L・ゲート: when this would be destroyed, you may return a matching creature from your graveyard to
    // your hand instead; if you do, this goes to the bottom of your deck.
    if (!only('filter') || filterBad(ab.filter)) return bad(ab);
    // The two-race version permits one of either race or one of each.
    // Keep that choice distinct from a plain OR selector.
    const groups = ab.filter.anyOf;
    if (groups && (Object.keys(ab.filter).length !== 1 || groups.length !== 2 || groups.some((f) => Object.keys(f).length !== 1 || typeof f.race !== 'string'))) return bad(ab);
    if (Array.isArray(ab.filter.race)) return bad(ab);
    const sel = Object.assign(filterSel(ab.filter), { side: 'self', zone: 'grave', type: 'creature' });
    parts.replaces.push({
      replace: 'self_destroyed',
      may: true,
      if: { grave: Object.assign({}, sel, { zone: undefined, min: 1 }) },
      with: groups
        ? { op: '_l_gate_return', groups: clone(groups) }
        : { op: 'if_done', cost: { op: 'move', to: 'hand', sel: Object.assign({}, sel, { count: 1 }) }, do: { op: 'move', to: 'deck_bottom', sel: { self: true } } }
    });
    parts.replaces[parts.replaces.length - 1].if.grave = JSON.parse(JSON.stringify(parts.replaces[parts.replaces.length - 1].if.grave));
    parts.kw.l_gate = true;
  } else if (k === 's_back') {
    if (!only('civ') || typeof ab.civ !== 'string') return bad(ab);
    parts.kw.s_back = ab.civ;
  } else if (k === 'god_link') {
    if (!only('links', 'match', 'insert') || !Array.isArray(ab.links) || !ab.links.length) return bad(ab);
    if (ab.match !== undefined && !['any', 'all'].includes(ab.match)) return bad(ab);
    if (ab.insert !== undefined && typeof ab.insert !== 'boolean') return bad(ab);
    if (ab.links.some((l) => !isObj(l) || Object.keys(l).some((x) => !['ids', 'side'].includes(x))
      || !['left', 'right', 'top', 'bottom'].includes(l.side) || !Array.isArray(l.ids) || !l.ids.length
      || l.ids.some((id) => typeof id !== 'string'))) return bad(ab);
    parts.kw.god_link = clone(ab);
  } else if (k === 'god_relink') {
    if (!only('when', 'with') || typeof ab.when !== 'string' || !ab.when || typeof ab.with !== 'string' || !ab.with) return bad(ab);
    parts.kw.god_relink = clone(ab);
  } else if (k === 'g_zero') {
    if (!only('if') || ab.if === undefined || cond(ab.if)) return bad(ab);
    parts.kw.g_zero = clone(ab.if);
  } else {
    return bad(ab);
  }
  return undefined;
}

// ------------------------------------------------------------- definitions

/** Compile one card record into a registry definition. */
export function compileDef(card) {
  const def = {
    id: card.id,
    cost: Number.isFinite(card.cost) ? card.cost : 0,
    civs: Array.isArray(card.civs) ? card.civs.slice() : [],
    type: card.type,
    races: Array.isArray(card.races) ? card.races.slice() : [],
    power: typeof card.power === 'number' ? card.power : null,
    kw: {},
    triggers: [],
    statics: [],
    replaces: [],
    era: [],
    conds: [],
    grants: [],
    share: null,
    unsupported: [],
    evo: null,
    evoError: null
  };
  const parts = compileParts(Array.isArray(card.abilities) ? card.abilities : [], def);
  Object.assign(def, { kw: parts.kw, triggers: parts.triggers, statics: parts.statics, replaces: parts.replaces, era: parts.era });
  def.unsupported = parts.unsupported;
  for (const cd of def.conds) if (cd.when === 'metamorph' && typeof def.kw.metamorph === 'number') cd.n = def.kw.metamorph;
  if (def.kw.survivor) {
    const kw = Object.assign({}, def.kw);
    delete kw.survivor;
    def.share = { kw, triggers: def.triggers, statics: def.statics, replaces: def.replaces, era: def.era };
  }
  if ((def.type === 'evolution' || def.type === 'evolution_gear') && !def.evo && !def.evoError) def.evoError = 'evolution source missing';
  const provides = (sts) => sts.some((st) => st.scope !== undefined);
  def.provides = provides(def.statics) || def.conds.some((c) => provides(c.parts.statics));
  return def;
}
