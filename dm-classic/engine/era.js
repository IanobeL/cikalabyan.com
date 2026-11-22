// 2006–2009 mechanics. This module consumes reviewed, language-free tags.
// Effects stay in the normal queue: neither animation nor card text is read here.
import { ANSWERS, ENTER, TASKS, ask, pushFront } from './effects.js';
import { emit } from './events.js';
import { coversCivs, spend } from './mana.js';
import { shuffle } from './rng.js';
import { candidates, matches } from './select.js';
import { attackTargets, effective, hasKw, isSick, power } from './statics.js';
import { clone, defOf, fail, inBattle, needNoPending, opp, removeFrom, setPhase, setTapped } from './state.js';

function abilities(g, iid, kw) {
  return (effective(g, iid).era || defOf(g, iid).era || []).filter((ab) => ab.kw === kw);
}

function opTask(p, iid, node, optional = false) {
  return { t: 'ability', ctl: p, src: iid, ab: { on: 'enter', may: optional, do: clone(node) } };
}

/** Suspend a summon/cast for its optional extra mana, before paying its base cost. */
export function prepareEraPlay(g, p, iid, pay, continuation) {
  const groups = (defOf(g, iid).era || []).map((ab, i) => ({ ab, i })).filter(({ ab }) => ab.kw === 'o_drive');
  if (!groups.length) return false;
  pushFront(g, [{ t: 'eraOverdrive', p, card: iid, reserved: pay.slice(), groups, done: [], continuation }]);
  return true;
}

TASKS.eraOverdrive = (g, t) => {
  if (!t.groups.length) {
    pushFront(g, [Object.assign({}, t.continuation, { eraPaid: t.done })]);
    return;
  }
  const { ab } = t.groups[0];
  const civs = ab.mana.flatMap(({ civ, n }) => Array(n).fill(civ));
  const pl = g.s.players[t.p];
  const options = pl.mana.filter((id) => !t.reserved.includes(id) &&
    (!g.s.cards[id].tapped || pl.pool.includes(id)));
  if (options.length < civs.length || !coversCivs(g, civs, options)) {
    pushFront(g, [Object.assign({}, t, { groups: t.groups.slice(1) })]);
    return;
  }
  ask(g, {
    kind: 'target', player: t.p, options, min: civs.length, max: civs.length, optional: true,
    src: t.card, prompt: { key: 'overdrive', params: { mana: ab.mana } },
    task: Object.assign({}, t, { t: 'eraOverdriveAnswer', civs })
  });
};

ANSWERS.eraOverdriveAnswer = (g, t, picks) => {
  const done = t.done.slice();
  if (picks.length) {
    if (!coversCivs(g, t.civs, picks)) fail('O-Drive payment does not cover its extra civilizations');
    spend(g, t.p, picks);
    done.push(t.groups[0].i);
    emit(g, 'overdrive', { card: t.card, mana: picks.slice() });
  }
  pushFront(g, [Object.assign({}, t, { t: 'eraOverdrive', done, groups: t.groups.slice(1) })]);
};

/** Enter triggers; payment is the mana actually spent for this summon only. */
export function eraEnterTasks(g, p, iid, { summon = false, pay = [], eraPaid = [] } = {}) {
  const out = [];
  (defOf(g, iid).era || []).forEach((ab, i) => {
    if (ab.kw === 'fort_e' && summon && pay.some((m) => matches(g, m, ab.filter, 'mana'))) {
      out.push(opTask(p, iid, ab.do));
    }
    if (ab.kw === 'o_drive' && eraPaid.includes(i)) out.push(opTask(p, iid, ab.do));
    if (ab.kw === 'thrilling_three') out.push({ t: 'eraThrilling', p, card: iid, ab: clone(ab) });
  });
  return out;
}

/** Launcher is resolved before the spell's other effects; each tagged ability has its own payload. */
export function eraCastTasks(g, p, iid, { eraPaid = [] } = {}) {
  const out = [];
  (defOf(g, iid).era || []).forEach((ab, i) => {
    if (ab.kw === 'launcher_e') out.push({ t: 'eraLauncher', p, card: iid, ab: clone(ab) });
    if (ab.kw === 'o_drive' && eraPaid.includes(i)) out.push(opTask(p, iid, ab.do));
  });
  return out;
}

TASKS.eraThrilling = (g, t) => {
  const cards = g.s.players[t.p].deck.slice(0, 3);
  emit(g, 'reveal', { to: 'all', cards, defs: cards.map((c) => g.s.cards[c].def) });
  // One match per revealed creature, even when two of its races match.
  const n = cards.filter((c) => matches(g, c, Object.assign({ type: 'creature' }, t.ab.filter), 'deck')).length;
  const tasks = Array.from({ length: n }, () => opTask(t.p, t.card, t.ab.do, true));
  tasks.push({ t: 'eraBottomOrder', p: t.p, card: t.card, cards });
  pushFront(g, tasks);
};

TASKS.eraBottomOrder = (g, t) => {
  const options = t.cards.filter((id) => g.s.players[t.p].deck.includes(id));
  if (!options.length) return;
  if (options.length === 1) return bottom(g, t.p, options);
  // Pick order is the chosen top-to-bottom order of this packet at the bottom.
  ask(g, {
    kind: 'target', player: t.p, options, min: options.length, max: options.length,
    reveal: true, src: t.card, prompt: { key: 'bottomOrder', params: {} },
    task: { t: 'eraBottomAnswer', p: t.p }
  });
};

function bottom(g, p, cards) {
  const deck = g.s.players[p].deck;
  for (const c of cards) removeFrom(deck, c);
  deck.push(...cards);
  emit(g, 'deckOrder', { p, count: cards.length, position: 'bottom' });
}

ANSWERS.eraBottomAnswer = (g, t, picks) => bottom(g, t.p, picks);

/** Numeric launcher expressions are evaluated once, after the chosen creatures tap. */
export function launcherValues(node, count, totalPower) {
  if (Array.isArray(node)) return node.map((x) => launcherValues(x, count, totalPower));
  if (node && typeof node === 'object') {
    if (node.launcher) return (node.launcher === 'count' ? count : totalPower) * (node.times === undefined ? 1 : node.times);
    const out = Object.fromEntries(Object.entries(node).map(([k, v]) => [k, launcherValues(v, count, totalPower)]));
    // A zero-card search is empty; some generic ops use absent counts as one.
    if (out.op && out.sel && (out.sel.count === 0 || out.sel.upTo === 0)) return { seq: [] };
    return out;
  }
  return node;
}

TASKS.eraLauncher = (g, t) => {
  const options = candidates(g, Object.assign({}, t.ab.filter, { side: 'self', zone: 'battle', type: 'creature', tapped: false }), { ctl: t.p, src: t.card });
  if (!options.length) return resolveLauncher(g, t, []);
  ask(g, {
    kind: 'target', player: t.p, options, min: 0, max: options.length, optional: true,
    src: t.card, prompt: { key: 'launcher', params: {} }, task: Object.assign({}, t, { t: 'eraLauncherAnswer' })
  });
};

function resolveLauncher(g, t, picks) {
  const total = picks.reduce((n, id) => n + power(g, id), 0);
  for (const id of picks) {
    setTapped(g, id, true);
    emit(g, 'tap', { card: id });
  }
  emit(g, 'launcher', { card: t.card, creatures: picks.slice(), power: total });
  if (t.ab.do.op === 'launcher_clones') {
    const names = picks.map((id) => {
      const def = g.s.cards[id].def;
      return (t.ab.do.groups || []).find((ids) => ids.includes(def)) || [def];
    });
    pushFront(g, [{ t: 'eraLauncherClones', p: t.p, card: t.card, names }]);
    return;
  }
  pushFront(g, [opTask(t.p, t.card, launcherValues(t.ab.do, picks.length, total))]);
}

ANSWERS.eraLauncherAnswer = resolveLauncher;

TASKS.eraLauncherClones = (g, t) => {
  if (!t.names.length) {
    shuffle(g.s, g.s.players[t.p].deck);
    emit(g, 'shuffle', { p: t.p });
    return;
  }
  const options = g.s.players[t.p].deck.filter((id) => t.names[0].includes(g.s.cards[id].def));
  const next = Object.assign({}, t, { names: t.names.slice(1) });
  if (!options.length) return pushFront(g, [next]);
  ask(g, {
    kind: 'target', player: t.p, options, min: 0, max: 1, optional: true, reveal: true,
    src: t.card, prompt: { key: 'launcherClone', params: {} },
    task: { t: 'eraLauncherCloneAnswer', p: t.p, next }
  });
};

ANSWERS.eraLauncherCloneAnswer = (g, t, picks) => {
  const id = picks[0];
  if (!id) return pushFront(g, [t.next]);
  emit(g, 'reveal', { to: 'all', cards: [id], defs: [g.s.cards[id].def] });
  pushFront(g, [t.next]);
  ENTER.put(g, t.p, id, null, { put: true });
};

function dynamoTargets(g, iid) {
  const c = g.s.cards[iid];
  if (!c) return [];
  // race_072 is the stable data ID for the Dynamo race. Some receivers
  // (for example Red Jackal) have that race without the activated keyword.
  return g.s.players[c.owner].battle.filter((x) => x !== iid &&
    (defOf(g, x).races.includes('race_072') || hasKw(g, x, 'dynamo')));
}

function dynamoSources(g, p, battleWindow) {
  return g.s.players[p].battle.filter((iid) => {
    if (g.s.cards[iid].tapped || !hasKw(g, iid, 'dynamo') || !dynamoTargets(g, iid).length) return false;
    // Battle-start activation is legal even for a newly summoned creature.
    return battleWindow || (!isSick(g, iid) && attackTargets(g, iid).length > 0);
  });
}

function transferDynamo(g, from, to) {
  const parts = clone(effective(g, from));
  const n = power(g, from);
  setTapped(g, from, true);
  g.s.until.push({
    iid: to, power: n, expires: 'turn_end',
    dynamoParts: { kw: parts.kw, triggers: parts.triggers, statics: parts.statics, replaces: parts.replaces, era: parts.era || [] }
  });
  emit(g, 'tap', { card: from });
  emit(g, 'dynamo', { card: from, target: to, power: n });
}

/** Ordinary Dynamo activation (the attack step, with no other ability resolving). */
export function actDynamo(g, a) {
  needNoPending(g);
  const s = g.s;
  if (s.attack || !['charge', 'main', 'attack'].includes(s.phase)) fail('Dynamo cannot be used now');
  if (!dynamoSources(g, s.active, false).includes(a.card)) fail('Dynamo source cannot attack now');
  if (!dynamoTargets(g, a.card).includes(a.target)) fail('Dynamo needs another friendly Dynamo creature');
  setPhase(g, 'attack');
  transferDynamo(g, a.card, a.target);
}

export function dynamoActions(g) {
  const s = g.s;
  if (s.pending || s.attack || !['charge', 'main', 'attack'].includes(s.phase)) return [];
  return dynamoSources(g, s.active, false).flatMap((card) => dynamoTargets(g, card).map((target) => ({ type: 'dynamo', card, target })));
}

/** Both players receive a battle-start window, active player first. */
export function dynamoBattleTasks(g) {
  return [{ t: 'eraDynamoWindow', p: g.s.active }, { t: 'eraDynamoWindow', p: opp(g.s.active) }];
}

TASKS.eraDynamoWindow = (g, t) => {
  const options = dynamoSources(g, t.p, true);
  if (!options.length) return;
  ask(g, {
    kind: 'target', player: t.p, options, min: 0, max: 1, optional: true,
    src: null, prompt: { key: 'dynamoSource', params: {} }, task: { t: 'eraDynamoSource', p: t.p }
  });
};

ANSWERS.eraDynamoSource = (g, t, picks) => {
  if (!picks.length) return;
  const from = picks[0];
  const options = dynamoTargets(g, from);
  ask(g, {
    kind: 'target', player: t.p, options, min: 1, max: 1,
    src: from, prompt: { key: 'dynamoTarget', params: {} }, task: { t: 'eraDynamoTarget', p: t.p, from }
  });
};

ANSWERS.eraDynamoTarget = (g, t, picks) => {
  transferDynamo(g, t.from, picks[0]);
  // A transfer may be chained through another still-untapped Dynamo.
  pushFront(g, [{ t: 'eraDynamoWindow', p: t.p }]);
};

/** Snapshot all repetitions at attack end; a later repetition survives the source leaving. */
export function breakBonusTasks(g, attack) {
  if (!attack || !inBattle(g.s, attack.attacker) || !attack.eraBroken) return [];
  const p = g.s.cards[attack.attacker].owner;
  return abilities(g, attack.attacker, 'break_bonus').flatMap((ab) =>
    Array.from({ length: attack.eraBroken }, () => opTask(p, attack.attacker, ab.do, true)));
}
