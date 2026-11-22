// Combat (505-509): attack, ニンジャ・ストライク windows, block, battle,
// shield breaks, S・トリガー, direct attack.

import { emit } from './events.js';
import { ANSWERS, ENTER, TASKS, ask, destroy, pushFront, sideTriggers, triggerTasks, observedTriggers } from './effects.js';
import { attackCost, attackTargets, blockersFor, breakCount, canAttackAtAll, canAttackUntapped, canBeAttackedBy, canPayAttackCost, castBarred, characteristics, denied, effective, hasKw, isAttacking, isSick, kwValue, power, replacesOf, shieldChooser, triggerDenied } from './statics.js';
import { canEnter, castSpell, freeSummon } from './play.js';
import { freeEvolutionGear, freeGearSources } from './gear.js';
import { breakBonusTasks, dynamoBattleTasks } from './era.js';
import { clone, defOf, endGame, fail, inBattle, isCreatureType, moveCard, needNoPending, opp, setPhase, setTapped } from './state.js';

/** Action `attack {attacker, target}` (506). Attacking from the main step ends it. */
/** スレイヤー: a plain スレイヤー, or a civilization-restricted one against a matching defender. */
function slays(g, attacker, defender) {
  if (hasKw(g, attacker, 'slayer')) return true;
  const civs = kwValue(g, attacker, 'slayer_civ');
  return !!civs && characteristics(g, defender).civs.some((c) => civs.includes(c));
}

export function actAttack(g, a) {
  const s = g.s;
  needNoPending(g);
  if (s.attack) fail('an attack is in progress');
  if (s.phase === 'untap') fail('untap your tapped cards first (501.1)');
  if (!['charge', 'main', 'attack'].includes(s.phase)) fail('cannot attack now');
  const p = s.active;
  const id = a.attacker;
  if (typeof id !== 'string' || !s.cards[id] || !s.players[p].battle.includes(id)) fail('attacker is not your creature in the battle zone');
  if (s.cards[id].tapped) fail('attacker must be untapped (506.1)');
  if (isSick(g, id)) fail('summoning sickness (301.5)');
  const target = a.target;
  const cost = attackCost(g, id);
  const playerOverride = (target === 'player' || target === undefined) && hasKw(g, id, 'unlock_attack_player');
  if ((hasKw(g, id, 'cannot_attack') && !hasKw(g, id, 'unlock_attack') && !playerOverride) || denied(g, id, 'attack')) fail('this creature cannot attack');
  if (cost && !canPayAttackCost(g, id) && !(target === 'player' && hasKw(g, id, 'unlock_attack'))) fail('cannot pay attack cost');
  if (target === undefined && cost) {
    if (!canAttackAtAll(g, id)) fail('this creature cannot attack');
  } else {
    if (target === 'player') {
      if ((hasKw(g, id, 'cannot_attack_player') && !hasKw(g, id, 'unlock_attack') && !playerOverride) || denied(g, id, 'attack_player')) fail('this creature cannot attack players');
    } else {
      if (typeof target !== 'string' || !s.cards[target] || !s.players[opp(p)].battle.includes(target)) fail('target must be the player or an opposing creature');
      if (!s.cards[target].tapped && !canAttackUntapped(g, id, target)) fail('only tapped creatures can be attacked (505.2)');
      if (!canBeAttackedBy(g, target, id)) fail('that creature cannot be attacked');
    }
    if (!attackTargets(g, id).includes(target)) fail('illegal attack target');
  }
  if (cost && !(target === 'player' && hasKw(g, id, 'unlock_attack'))) {
    // Attack prerequisites precede declaration and its target-trigger window.
    // An attempted movement pays even if a replacement redirects it (FAQ 35096).
    pushFront(g, [{ t: 'op', node: clone(cost), ctl: p, src: id },
      { t: 'attackPaid', attacker: id, ...(target !== undefined ? { target } : {}), refs: [id] }]);
    return;
  }
  declareAttack(g, id, target);
}

TASKS.attackPaid = (g, task) => {
  if (!task.refs.includes(task.attacker)) return;
  const targets = attackTargets(g, task.attacker, { paid: true });
  if (!targets.length) return;
  if (task.target !== undefined && targets.includes(task.target)) return declareAttack(g, task.attacker, task.target);
  if (targets.length === 1) return declareAttack(g, task.attacker, targets[0]);
  ask(g, { kind: 'target', player: g.s.active, options: targets, min: 1, max: 1,
    prompt: { key: 'target', params: { op: 'attack', min: 1, max: 1 } }, src: task.attacker,
    task: { t: 'attackTargetAnswer', attacker: task.attacker } });
};

ANSWERS.attackTargetAnswer = (g, task, picks) => declareAttack(g, task.attacker, picks[0]);

function declareAttack(g, id, target) {
  const s = g.s, p = s.active;
  setPhase(g, 'attack');
  setTapped(g, id, true);
  s.attack = { attacker: id, target, blocked: null, ninja: [], later: [] };
  if (target !== 'player') s.cards[target].attackedTurn = s.turn;
  emit(g, 'attack', { attacker: id, target });
  const tasks = triggerTasks(g, id, 'attack', (ab) => !ab.target || (ab.target === 'player') === (target === 'player'));
  tasks.push(...sideTriggers(g, p, 'creature_attack', (ab) => ab.who !== 'opp'));
  tasks.push(...sideTriggers(g, opp(p), 'opp_attack'));
  tasks.push(...sideTriggers(g, opp(p), 'creature_attack', (ab) => ab.who === 'opp' || ab.who === 'any'));
  if (target !== 'player') tasks.push(...triggerTasks(g, target, 'attacked'));
  if (target !== 'player') tasks.push(...observedTriggers(g, target, 'creature_attacked'));
  tasks.push({ t: 'ninjaWindow', p: opp(p) }, { t: 'blockStep' }, { t: 'unblockedStep' }, { t: 'resolveAttack' }, { t: 'attackEnd' });
  pushFront(g, tasks);
}

// ニンジャ・ストライク (DM-29): when an opposing creature attacks or blocks,
// a player with at least n mana cards may summon one ninja from hand for
// free, once per attack. At the end of that turn it goes to the deck bottom.
TASKS.ninjaWindow = (g, t) => {
  const s = g.s;
  const a = s.attack;
  if (!a || !inBattle(s, a.attacker) || a.ninja.includes(t.p)) return undefined;
  const pl = s.players[t.p];
  const options = pl.hand.filter((c) => {
    const d = defOf(g, c);
    return d.kw.ninja_strike !== undefined && pl.mana.length >= d.kw.ninja_strike && canEnter(g, t.p, d, c);
  });
  if (!options.length) return undefined;
  return ask(g, {
    kind: 'ninja',
    player: t.p,
    options,
    min: 0,
    max: 1,
    optional: true,
    prompt: { key: 'ninja', params: { attacker: a.attacker } },
    src: a.attacker,
    task: { t: 'ninjaAnswer', p: t.p },
    reveal: false
  });
};

ANSWERS.ninjaAnswer = (g, task, picks) => {
  const s = g.s;
  if (!picks.length || !s.attack) return undefined;
  const card = picks[0];
  s.attack.ninja.push(task.p);
  emit(g, 'ninja', { p: task.p, card });
  s.delayed.push({ turn: s.turn, ctl: task.p, src: card, ab: { on: 'turn_end', do: { op: 'move', to: 'deck_bottom', sel: { self: true } } } });
  return freeSummon(g, task.p, card, false);
};

// 507.1 block step
TASKS.blockStep = (g) => {
  const s = g.s;
  const a = s.attack;
  if (!a || !inBattle(s, a.attacker)) return;
  let options = blockersFor(g, a.attacker);
  if (!options.length) return;
  // 「可能であればブロックする」: a must_block creature that can block has to.
  const forced = s.until.filter((u) => u.iid === a.attacker && u.forceBlock).at(-1);
  const must = options.filter((b) => hasKw(g, b, 'must_block') || forced?.forceBlock === b);
  if (must.length) options = must;
  ask(g, {
    kind: 'block',
    player: opp(s.cards[a.attacker].owner),
    options,
    min: must.length ? 1 : 0,
    max: 1,
    optional: !must.length,
    prompt: { key: 'block', params: { attacker: a.attacker, target: a.target } },
    src: a.attacker,
    task: { t: 'blockAnswer' }
  });
};

ANSWERS.blockAnswer = (g, task, picks) => {
  const s = g.s;
  const b = picks[0];
  if (!b || !s.attack || !inBattle(s, b) || s.cards[b].tapped) return;
  setTapped(g, b, true);
  s.attack.blocked = b;
  emit(g, 'block', { blocker: b });
  // 「ブロックのためにタップしたときは、バトルのあとでアンタップする」
  // 「このターン、自分のクリーチャーをブロックした相手クリーチャーは、バトルに勝っても墓地に置かれる」
  if (hasKw(g, s.attack.attacker, 'blocker_dies')) s.attack.later.push({ when: 'battle_end', node: { op: 'destroy', sel: { self: true } }, ctl: s.cards[s.attack.attacker].owner, src: b });
  if (hasKw(g, b, 'untap_after_block')) s.attack.later.push({ when: 'battle_end', node: { op: 'untap', sel: { self: true } }, ctl: s.cards[b].owner, src: b });
  const att = s.attack.attacker;
  pushFront(g, triggerTasks(g, att, 'blocked', (ab) => !ab.target || (ab.target === 'player') === (s.attack.target === 'player'))
    .concat(triggerTasks(g, b, 'block'), observedTriggers(g, b, 'creature_block'), [{ t: 'ninjaWindow', p: s.cards[att].owner }]));
};

/** 508: a battle starts: `battle` abilities of both creatures (attacker first), the battle, then 「バトルの後」 effects. */
export function battle(g, a, b) {
  pushFront(g, dynamoBattleTasks(g).concat([{ t: 'eraBattleTriggers', a, b }]));
}

TASKS.eraBattleTriggers = (g, t) => {
  if (!inBattle(g.s, t.a) || !inBattle(g.s, t.b)) return;
  g.s.battle = { a: t.a, b: t.b };
  pushFront(g, triggerTasks(g, t.a, 'battle').concat(triggerTasks(g, t.b, 'battle'), [{ t: 'battleNow', a: t.a, b: t.b }, { t: 'battleCleanup' }, { t: 'later', when: 'battle_end' }]));
};

TASKS.battleCleanup = (g) => { g.s.battle = null; };

TASKS.battleNow = (g, t) => {
  if (inBattle(g.s, t.a) && inBattle(g.s, t.b)) fight(g, t.a, t.b);
};

/** Run the delayed effects of the current attack for `when`. */
TASKS.later = (g, t) => {
  const a = g.s.attack;
  if (!a || !a.later) return;
  const due = a.later.filter((x) => x.when === t.when);
  a.later = a.later.filter((x) => x.when !== t.when);
  pushFront(g, due.map((x) => ({ t: 'ability', ab: { on: 'battle', do: x.node }, ctl: x.ctl, src: x.src, ...(x.refs ? { refs: x.refs } : {}) })));
};

/**
 * 115.3 battle: lower power is destroyed, a tie destroys both; スレイヤー
 * destroys its opponent. The winner's `battle_win` abilities trigger.
 */
function fight(g, a, b) {
  const pa = power(g, a, isAttacking(g, a));
  const pb = power(g, b, isAttacking(g, b));
  const fa = hasKw(g, a, 'wins_battles');
  const fb = hasKw(g, b, 'wins_battles');
  const winners = fa || fb ? [a, b].filter((id) => id === a ? fa : fb) : pa > pb ? [a] : pb > pa ? [b] : [];
  const winner = winners.length === 1 ? winners[0] : null;
  emit(g, 'battle', { a, b, winner, pa, pb, ...(winners.length === 2 ? { winners } : {}) });
  const wins = winners.flatMap((id) => triggerTasks(g, id, 'battle_win'));
  const dead = [];
  if (!winners.includes(a)) dead.push(a);
  if (!winners.includes(b)) dead.push(b);
  if (slays(g, a, b) && !dead.includes(b)) dead.push(b);
  if (slays(g, b, a) && !dead.includes(a)) dead.push(a);
  pushFront(g, wins);
  destroy(g, dead);
}

// 「相手プレイヤーを攻撃してブロックされなかった時」
TASKS.unblockedStep = (g) => {
  const s = g.s;
  const a = s.attack;
  if (!a || a.blocked || !inBattle(s, a.attacker)) return;
  pushFront(g, (a.target === 'player' ? triggerTasks(g, a.attacker, 'unblocked') : [])
    .concat(sideTriggers(g, opp(s.cards[a.attacker].owner), 'opp_unblocked')));
};

TASKS.resolveAttack = (g) => {
  const s = g.s;
  const a = s.attack;
  if (!a || !inBattle(s, a.attacker)) return;
  if (a.blocked) {
    // 「バトルは行われない」: the block still taps both creatures, but neither
    // fights. The attacker stays tapped because it attacked; the blocker was
    // tapped when it blocked.
    if (hasKw(g, a.attacker, 'blocked_no_battle') || hasKw(g, a.blocked, 'blocking_no_battle')) return;
    if (inBattle(s, a.blocked)) battle(g, a.attacker, a.blocked);
    return;
  }
  if (a.target !== 'player') {
    if (inBattle(s, a.target)) battle(g, a.attacker, a.target);
    return;
  }
  const ap = s.cards[a.attacker].owner;
  const d = opp(ap);
  const shields = s.players[d].shields;
  if (!shields.length) {
    endGame(g, ap, 'direct_attack'); // 509.1
    return;
  }
  const n = breakCount(g, a.attacker, shields.length);
  if (n >= shields.length) {
    breakShields(g, d, shields.slice(), a.attacker);
    return;
  }
  const chooser = s.players[d].battle.some((id) => hasKw(g, id, 'choose_shield_break')) ? d : shieldChooser(g, ap, d);
  ask(g, {
    kind: 'breakShields',
    player: chooser,
    options: shields.slice(),
    min: n,
    max: n,
    prompt: { key: 'breakShields', params: { n } },
    src: a.attacker,
    task: { t: 'breakAnswer', p: d, by: a.attacker }
  });
};

ANSWERS.breakAnswer = (g, task, picks) => breakShields(g, task.p, picks, task.by === undefined ? (g.s.attack && g.s.attack.attacker) : task.by, task.cause);

TASKS.attackEnd = (g) => {
  const a = g.s.attack;
  if (a && !a.eraBonusQueued) {
    a.eraBonusQueued = true;
    const bonus = breakBonusTasks(g, a);
    if (bonus.length) {
      pushFront(g, bonus.concat([{ t: 'attackEnd' }]));
      return;
    }
  }
  if (a && a.later && a.later.some((x) => x.when === 'attack_end')) {
    // 「攻撃の後」 effects first, then the attack ends.
    const due = a.later.filter((x) => x.when === 'attack_end');
    a.later = a.later.filter((x) => x.when !== 'attack_end');
    pushFront(g, due.map((x) => ({ t: 'ability', ab: { on: 'attack', do: x.node }, ctl: x.ctl, src: x.src, ...(x.refs ? { refs: x.refs } : {}) })).concat([{ t: 'attackEnd' }]));
    return;
  }
  g.s.attack = null;
};

/**
 * 509.2: break shields of player d (by creature `by`, or by an effect when
 * null). They wait in the shield zone until every S・トリガー is decided. A
 * breaker with "broken shields go to the graveyard" sends them there instead
 * (no S・トリガー). `break_shield` (the breaker) and `shield_broken` (the
 * defender's creatures) abilities trigger after the break.
 */
export function breakShields(g, d, ids, by, cause = null, discardChecked = false) {
  const s = g.s;
  if (!discardChecked && s.players[d].hand.length >= 2 && s.players[d].battle.some((id) => replacesOf(g, id).some((r) => r.replace === 'shield_break'))) {
    return pushFront(g, [{ t: 'discardShieldBreak', d, ids: ids.slice(), broken: [], by, cause }]);
  }
  if (by && s.cards[by].owner !== d && ids.some((id) => protectingCastle(g, d, id))) {
    return pushFront(g, [{ t: 'castleProtect', d, ids: ids.slice(), broken: [], by, cause }]);
  }
  const savers = by ? s.players[d].battle.filter((c) => hasKw(g, c, 'shield_saver')) : [];
  if (savers.length) return pushFront(g, [{ t: 'shieldSaver', d, ids: ids.slice(), by, cause }]);
  return doBreak(g, d, ids, by, cause);
}

function protectingCastle(g, p, shield) {
  const castles = g.s.players[p].castle.filter((id) => g.s.cards[id].fortify === shield);
  return castles.length === 1 && defOf(g, castles[0]).replaces.some((r) => r.replace === 'fortified_shield_break') ? castles[0] : null;
}

TASKS.discardShieldBreak = (g, t) => {
  t.ids = t.ids.filter((id) => g.s.players[t.d].shields.includes(id));
  if (!t.ids.length) return breakShields(g, t.d, t.broken, t.by, t.cause, true);
  const options = g.s.players[t.d].hand.slice();
  const provider = g.s.players[t.d].battle.find((id) => replacesOf(g, id).some((r) => r.replace === 'shield_break'));
  if (options.length < 2 || !provider) return breakShields(g, t.d, t.broken.concat(t.ids), t.by, t.cause, true);
  ask(g, { kind: 'target', player: t.d, options, min: 2, max: 2, optional: true,
    prompt: { key: 'discardToSaveShield', params: { shield: t.ids[0], n: 2 } }, src: provider,
    task: { ...t, t: 'discardShieldBreakAnswer', provider } });
};
ANSWERS.discardShieldBreakAnswer = (g, t, picks) => {
  pushFront(g, [{ t: 'discardShieldBreak', d: t.d, by: t.by, cause: t.cause, ids: t.ids.slice(1),
    broken: picks.length ? t.broken : t.broken.concat(t.ids[0]) }]);
  if (picks.length) {
    emit(g, 'replace', { card: t.ids[0], kind: 'shield_break', by: t.provider });
    for (const id of picks) moveCard(g, id, 'grave', undefined, { ctl: t.d, src: t.provider });
  }
};

TASKS.stealShields = (g, t) => {
  const cards = t.cards.filter((id) => g.s.players[g.s.cards[id].owner].shields.includes(id));
  const spells = cards.filter((id) => defOf(g, id).type === 'spell' && defOf(g, id).kw.shield_trigger);
  for (const id of cards.filter((id) => !spells.includes(id))) moveCard(g, id, 'hand');
  if (!spells.length) return;
  if (spells.length === 1) return stealCast(g, t.p, spells[0], []);
  ask(g, { kind: 'target', player: t.p, options: spells, min: 1, max: 1,
    prompt: { key: 'castStolenShield', params: {} }, src: null,
    task: { t: 'stealShieldsAnswer', p: t.p, cards: spells }, reveal: true });
};
ANSWERS.stealShieldsAnswer = (g, t, picks) => stealCast(g, t.p, picks[0], t.cards.filter((id) => id !== picks[0]));
function stealCast(g, p, card, rest) {
  pushFront(g, [{ t: 'stealShields', p, cards: rest }]);
  if (castBarred(g, defOf(g, card), p, card)) return moveCard(g, card, 'grave');
  return castSpell(g, p, card);
}

// The defender chooses between competing replacements for each shield.
TASKS.castleProtect = (g, t) => {
  t.ids = t.ids.filter((id) => g.s.players[t.d].shields.includes(id));
  if (!t.ids.length) return doBreak(g, t.d, t.broken, t.by, t.cause);
  const shield = t.ids[0];
  const castle = protectingCastle(g, t.d, shield);
  const options = g.s.players[t.d].battle.filter((id) => hasKw(g, id, 'shield_saver'));
  if (castle) options.push(castle);
  if (!options.length) return pushFront(g, [{ ...t, ids: t.ids.slice(1), broken: t.broken.concat(shield) }]);
  ask(g, { kind: 'saver', player: t.d, options, min: 0, max: 1, optional: true,
    prompt: { key: 'shieldReplacement', params: { shield } }, src: t.by,
    task: { ...t, t: 'castleProtectAnswer', castle } });
};

ANSWERS.castleProtectAnswer = (g, t, picks) => {
  const rest = { t: 'castleProtect', d: t.d, ids: t.ids.slice(1), broken: t.broken, by: t.by, cause: t.cause };
  if (!picks.length) return pushFront(g, [{ ...rest, broken: rest.broken.concat(t.ids[0]) }]);
  if (picks[0] !== t.castle) {
    emit(g, 'replace', { card: t.ids[0], kind: 'shield_saver', by: picks[0] });
    pushFront(g, [rest]);
    return destroy(g, picks);
  }
  ask(g, { kind: 'target', player: t.d, options: g.s.players[t.d].shields.slice(), min: 1, max: 1,
    prompt: { key: 'castleShieldToHand', params: { shield: t.ids[0] } }, src: t.castle,
    task: { t: 'castleShieldAnswer', castle: t.castle, shield: t.ids[0], rest } });
};

ANSWERS.castleShieldAnswer = (g, t, picks) => {
  const id = picks[0], p = t.rest.d;
  emit(g, 'replace', { card: t.shield, kind: 'fortified_shield_break', by: t.castle, shield: id });
  const cards = expandShields(g, p, [id]);
  const grant = triggerGrants(g, p, [id], cards);
  pushFront(g, [
    { t: 'shieldBreak', p, cards, grant },
    { t: 'castleRelease', castles: g.s.players[p].castle.filter((c) => g.s.cards[c].fortify === id) },
    { ...t.rest, ids: t.rest.ids.filter((x) => x !== id), broken: t.rest.broken.filter((x) => x !== id) }
  ]);
};

TASKS.castleRelease = () => {};

function triggerGrants(g, p, shields, cards) {
  return g.s.players[p].castle.some((id) => shields.includes(g.s.cards[id].fortify)
    && defOf(g, id).kw.fortified_shield_trigger) ? cards.slice() : [];
}

function expandShields(g, p, ids0) {
  const s = g.s, pl = s.players[p], ids = [];
  for (const id of ids0) {
    if (!pl.shields.includes(id)) continue;
    ids.push(id);
    const under = s.cards[id].under;
    if (under.length) {
      pl.shields.splice(pl.shields.indexOf(id) + 1, 0, ...under);
      ids.push(...under);
      s.cards[id].under = [];
    }
  }
  return ids;
}

// シールド・セイバー: when a shield would be broken by a creature, its owner may destroy a saver instead (one shield each).
TASKS.shieldSaver = (g, t) => {
  const s = g.s;
  const savers = s.players[t.d].battle.filter((c) => hasKw(g, c, 'shield_saver'));
  if (!savers.length || !t.ids.length) return doBreak(g, t.d, t.ids, t.by, t.cause);
  return ask(g, {
    kind: 'saver',
    player: t.d,
    options: savers,
    min: 0,
    max: 1,
    optional: true,
    prompt: { key: 'shieldSaver', params: { n: t.ids.length } },
    src: t.by,
    task: { t: 'shieldSaverAnswer', d: t.d, ids: t.ids, by: t.by, cause: t.cause }
  });
};

ANSWERS.shieldSaverAnswer = (g, task, picks) => {
  if (!picks.length) return doBreak(g, task.d, task.ids, task.by, task.cause);
  emit(g, 'replace', { card: task.ids[task.ids.length - 1], kind: 'shield_saver', by: picks[0] });
  pushFront(g, [{ t: 'shieldSaver', d: task.d, ids: task.ids.slice(0, -1), by: task.by, cause: task.cause }]);
  return destroy(g, [picks[0]]);
};

function doBreak(g, d, ids0, by, cause = null) {
  const s = g.s;
  const pl = s.players[d];
  if (s.attack && s.attack.attacker === by && !s.attack.eraBonusQueued) {
    s.attack.eraBroken = (s.attack.eraBroken || 0) + ids0.filter((id) => pl.shields.includes(id)).length;
  }
  // シールド・プラス bundles: every card of a broken bundle is a broken shield of its own.
  const brokenCount = ids0.filter((id) => pl.shields.includes(id)).length;
  const grants = new Set();
  const ids = ids0.flatMap((id) => {
    const cards = expandShields(g, d, [id]);
    for (const c of triggerGrants(g, d, [id], cards)) grants.add(c);
    return cards;
  });
  if (!ids.length) return;
  const breakerOwner = by && s.cards[by] ? s.cards[by].owner
    : cause && s.cards[cause.src] && isCreatureType(defOf(g, cause.src)) ? cause.ctl : null;
  if (breakerOwner !== null && breakerOwner !== d) {
    s.shieldBreakHistory ||= [0, 0];
    s.shieldBreakHistory[breakerOwner] += ids0.filter((id) => pl.shields.includes(id)).length;
  }
  for (const id of ids) emit(g, 'break', { p: d, shield: id });
  const toGrave = !!by && inBattle(s, by) && replacesOf(g, by).some((r) => r.replace === 'broken_shield_to_hand');
  const tasks = [];
  if (toGrave) {
    for (const id of ids) moveCard(g, id, 'grave');
  } else if (by && inBattle(s, by) && hasKw(g, by, 'steal_trigger_spells')) {
    ENTER.revealShield(g, ids, s.cards[by].owner, true);
    tasks.push({ t: 'stealShields', p: s.cards[by].owner, cards: ids.slice() },
      { t: 'castleRelease', castles: pl.castle.filter((c) => ids0.includes(s.cards[c].fortify)) });
  } else {
    tasks.push({ t: 'shieldBreak', p: d, cards: ids.slice(), grant: [...grants], by },
      { t: 'castleRelease', castles: pl.castle.filter((c) => ids0.includes(s.cards[c].fortify)) });
  }
  if (by && inBattle(s, by)) {
    if (!s.breakers.includes(by)) s.breakers.push(by);
    tasks.push(...triggerTasks(g, by, 'break_shield'));
    for (let i = 0; i < brokenCount; i++) tasks.push(...triggerTasks(g, by, 'break_each_shield'));
  }
  tasks.push(...sideTriggers(g, d, 'shield_broken'));
  pushFront(g, tasks);
}

ENTER.breakShields = breakShields;
ENTER.shieldToHand = (g, p, shields) => {
  const grants = [];
  const cards = shields.flatMap((id) => {
    const packet = expandShields(g, p, [id]);
    grants.push(...triggerGrants(g, p, [id], packet));
    return packet;
  });
  pushFront(g, [{ t: 'shieldBreak', p, cards, grant: grants },
    { t: 'castleRelease', castles: g.s.players[p].castle.filter((c) => shields.includes(g.s.cards[c].fortify)) }]);
};

/** Can broken shield `iid` be used as an S・トリガー by its owner p right now? */
export function triggerUsable(g, p, iid, granted = false) {
  const def = defOf(g, iid);
  if (triggerDenied(g, def, p) || castBarred(g, def, p, iid)) return false;
  if (def.type === 'gear' && def.kw.shield_trigger_x) return true;
  if (!def.kw.shield_trigger && !granted) return false;
  if (def.type === 'spell') return true;
  if (def.type === 'gear') return true;
  if (def.type === 'evolution_gear') return freeGearSources(g, p, iid).length > 0;
  if (def.type === 'castle') return g.s.players[p].shields.some((id) => id !== iid);
  return isCreatureType(def) && canEnter(g, p, def, iid);
}

// 113.6: the owner uses S・トリガー one at a time in the order they choose;
// picking nothing declines the rest. Then the broken shields go to hand.
TASKS.shieldBreak = (g, t) => {
  const s = g.s;
  const cards = t.cards.filter((c) => s.players[t.p].shields.includes(c));
  const usable = cards.filter((c) => triggerUsable(g, t.p, c, (t.grant || []).includes(c)));
  if (!usable.length) return pushFront(g, [{ t: 'sBack', p: t.p, cards }]);
  ask(g, {
    kind: 'trigger',
    player: t.p,
    options: usable,
    min: 0,
    max: 1,
    optional: true,
    prompt: { key: 'trigger', params: { n: usable.length } },
    src: null,
    task: { t: 'shieldBreak', p: t.p, cards, grant: t.grant || [], by: t.by || null }
  });
};

ANSWERS.shieldBreak = (g, task, picks) => {
  const s = g.s;
  if (!picks.length) return pushFront(g, [{ t: 'sBack', p: task.p, cards: task.cards }]);
  const card = picks[0];
  emit(g, 'trigger', { card });
  const triggered = sideTriggers(g, opp(task.p), 'opp_shield_trigger');
  if (task.by && inBattle(s, task.by) && s.cards[task.by].owner !== task.p) triggered.push(...triggerTasks(g, task.by, 'broken_shield_trigger'));
  pushFront(g, [
    { t: 'useTrigger', p: task.p, card, free: true },
    ...triggered,
    { t: 'shieldBreak', p: task.p, cards: task.cards.filter((c) => c !== card), grant: task.grant || [], by: task.by || null }
  ]);
};

// Use an S・トリガー for free: cast the spell, or summon the creature (with 召喚酔い).
TASKS.useTrigger = (g, t) => {
  const def = defOf(g, t.card);
  if (def.type === 'spell') return castSpell(g, t.p, t.card, { shieldTrigger: true });
  if (def.type === 'gear') return triggerGear(g, t.p, t.card);
  if (def.type === 'evolution_gear') return freeEvolutionGear(g, t.p, t.card);
  if (def.type === 'castle') {
    const options = g.s.players[t.p].shields.filter((id) => id !== t.card);
    if (!options.length) return moveCard(g, t.card, 'hand');
    return ask(g, { kind: 'target', player: t.p, options, min: 1, max: 1,
      prompt: { key: 'fortify', params: {} }, src: t.card, task: { ...t, t: 'triggerFortify' } });
  }
  if (!canEnter(g, t.p, def, t.card)) return moveCard(g, t.card, 'hand'); // its sources are gone
  return freeSummon(g, t.p, t.card, true);
};

ANSWERS.triggerFortify = (g, t, picks) => {
  moveCard(g, t.card, 'castle');
  g.s.cards[t.card].fortify = picks[0];
  emit(g, 'fortify', { p: t.p, card: t.card, shield: picks[0], free: true });
  pushFront(g, triggerTasks(g, t.card, 'fortify'));
};

// ------------------------------------------------------------- tap abilities

/** 「このクリーチャーで攻撃するかわりに、タップして次の能力を使ってもよい」 abilities of `iid`. */
export function tapAbilities(g, iid) {
  return effective(g, iid).triggers.filter((ab) => ab.on === 'tap_ability');
}

/** May `iid` use a tap ability now? (it could attack: untapped, not summoning sick, the active player's main or attack step) */
export function canTapAbility(g, iid) {
  const s = g.s;
  const c = s.cards[iid];
  if (!c || s.pending || s.attack || !['charge', 'main', 'attack'].includes(s.phase)) return false;
  if (s.players.some((pl) => pl.battle.some((id) => hasKw(g, id, 'deny_tap_abilities')))) return false;
  return c.owner === s.active && inBattle(s, iid) && !c.tapped && !isSick(g, iid);
}

function freeMana(g, p) {
  const s = g.s;
  return s.players[p].mana.filter((m) => !s.cards[m].tapped);
}

/** Action `tapAbility {card, ability?, pay?}`: tap the creature (and `cost.tap_mana` untapped mana cards) and resolve the ability. */
export function actTapAbility(g, a) {
  const s = g.s;
  needNoPending(g);
  if (s.attack) fail('an attack is in progress');
  if (s.phase === 'untap') fail('untap your tapped cards first (501.1)');
  if (typeof a.card !== 'string' || !s.cards[a.card] || !s.players[s.active].battle.includes(a.card)) fail('not your creature in the battle zone');
  if (!canTapAbility(g, a.card)) fail('this creature cannot use a tap ability now');
  const list = tapAbilities(g, a.card);
  const idx = a.ability === undefined ? 0 : a.ability;
  if (!Number.isInteger(idx) || !list[idx]) fail('no such tap ability');
  const ab = list[idx];
  const n = (ab.cost && ab.cost.tap_mana) || 0;
  const free = freeMana(g, s.active);
  let pay;
  if (a.pay !== undefined && a.pay !== null) {
    if (!Array.isArray(a.pay) || a.pay.length !== n || new Set(a.pay).size !== n || !a.pay.every((m) => free.includes(m))) fail('tap exactly ' + n + ' untapped mana card(s)');
    pay = a.pay.slice();
  } else {
    if (free.length < n) fail('needs ' + n + ' untapped mana card(s)');
    pay = free.slice(0, n);
  }
  setPhase(g, 'attack');
  setTapped(g, a.card, true);
  emit(g, 'tap', { card: a.card });
  for (const m of pay) {
    s.cards[m].tapped = true;
    emit(g, 'tap', { card: m });
  }
  emit(g, 'tapAbility', { card: a.card });
  pushFront(g, [{ t: 'ability', ab: { on: 'tap_ability', do: ab.do }, ctl: s.active, src: a.card }]);
}

/** Legal tap-ability actions of the active player. */
export function tapAbilityActions(g) {
  const s = g.s;
  const out = [];
  for (const c of s.players[s.active].battle) {
    if (!canTapAbility(g, c)) continue;
    const list = tapAbilities(g, c);
    list.forEach((ab, i) => {
      const n = (ab.cost && ab.cost.tap_mana) || 0;
      if (freeMana(g, s.active).length < n) return;
      out.push(list.length > 1 ? { type: 'tapAbility', card: c, ability: i } : { type: 'tapAbility', card: c });
    });
  }
  return out;
}

// S・トリガーX: generate the cross gear for free, then cross it to one of your creatures for free (optional).
function triggerGear(g, p, card) {
  const s = g.s;
  moveCard(g, card, 'gear');
  emit(g, 'generate', { p, card, evo: null, free: true });
  if (!defOf(g, card).kw.shield_trigger_x) return;
  const crs = s.players[p].battle.slice();
  if (!crs.length) return undefined;
  return ask(g, {
    kind: 'target', player: p, options: crs, min: 0, max: 1, optional: true,
    prompt: { key: 'crossFree', params: { gear: card } }, src: card, task: { t: 'crossFreeAnswer', gear: card }
  });
}

ANSWERS.crossFreeAnswer = (g, task, picks) => {
  const s = g.s;
  if (!picks.length || !inBattle(s, picks[0]) || !s.players[s.cards[task.gear].owner].gear.includes(task.gear)) return undefined;
  s.cards[picks[0]].gears.push(task.gear);
  emit(g, 'cross', { gear: task.gear, creature: picks[0] });
  return pushFront(g, triggerTasks(g, picks[0], 'crossed'));
};

// S・バック: when a broken shield of the keyword's civilization would go to hand,
// its owner may discard it to play an S・バック card from hand for free. Then
// the remaining broken shields go to hand.
function sBackOptions(g, p, cards) {
  const s = g.s;
  const broken = cards.filter((c) => s.players[p].shields.includes(c));
  return s.players[p].hand.filter((h) => {
    const d = defOf(g, h);
    if (!d.kw.s_back) return false;
    if (d.type !== 'spell' && !(isCreatureType(d) && canEnter(g, p, d, h))) return false;
    return broken.some((b) => defOf(g, b).civs.includes(d.kw.s_back));
  });
}

TASKS.sBack = (g, t) => {
  const s = g.s;
  const options = sBackOptions(g, t.p, t.cards);
  if (!options.length) {
    for (const c of t.cards) if (s.players[t.p].shields.includes(c)) moveCard(g, c, 'hand');
    return undefined;
  }
  return ask(g, {
    kind: 'target', player: t.p, options, min: 0, max: 1, optional: true,
    prompt: { key: 'sBack', params: {} }, src: null, task: { t: 'sBackAnswer', p: t.p, cards: t.cards }
  });
};

ANSWERS.sBackAnswer = (g, task, picks) => {
  const s = g.s;
  if (!picks.length) {
    for (const c of task.cards) if (s.players[task.p].shields.includes(c)) moveCard(g, c, 'hand');
    return undefined;
  }
  const civ = defOf(g, picks[0]).kw.s_back;
  const match = task.cards.filter((c) => s.players[task.p].shields.includes(c) && defOf(g, c).civs.includes(civ));
  if (match.length === 1) return doSBack(g, task.p, task.cards, picks[0], match[0]);
  return ask(g, {
    kind: 'target', player: task.p, options: match, min: 1, max: 1,
    prompt: { key: 'sBackDiscard', params: { card: picks[0] } }, src: picks[0], task: { t: 'sBackDiscard', p: task.p, cards: task.cards, card: picks[0] }
  });
};

ANSWERS.sBackDiscard = (g, task, picks) => doSBack(g, task.p, task.cards, task.card, picks[0]);

function doSBack(g, p, cards, card, shieldCard) {
  moveCard(g, shieldCard, 'grave');
  emit(g, 'sBack', { p, card, shield: shieldCard });
  pushFront(g, [{ t: 'useSBack', p, card }, { t: 'sBack', p, cards: cards.filter((c) => c !== shieldCard) }]);
}

TASKS.useSBack = (g, t) => {
  const s = g.s;
  if (!s.players[t.p].hand.includes(t.card)) return undefined;
  const d = defOf(g, t.card);
  if (d.type === 'spell') return castSpell(g, t.p, t.card);
  if (!canEnter(g, t.p, d, t.card)) return undefined;
  return freeSummon(g, t.p, t.card, false);
};
