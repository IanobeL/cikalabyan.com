import { bindChoice } from './value-choice.js';
// Ability interpreter: the task queue, pending choices, triggers -> ops,
// replacements, and selectors (docs/ENGINE.md §7). Validation of tag shapes
// lives in compile.js; anything it rejects is listed as unsupported by the
// registry and reported instead of run.

import { clone, isIfNode, MOVE_TO, modesOf, seqSteps, grantedOf, dynCount } from './compile.js';
import { condHolds } from './conditions.js';
import { emit } from './events.js';
import { sample, shuffle } from './rng.js';
import { candidates, countSel, matches, SEL_ZONES } from './select.js';
import { characteristics, effective, hasKw, isAttacking, kwValue, power, replacesOf, shieldChooser } from './statics.js';
import {
  MOVE_HOOKS, moveEvolutionTop, defOf, detach, endGame, fail, inBattle, isCreatureType, isEvolutionDef, leaveBattle, moveCard, opp, place, removeFrom, rootOf, setTapped, zoneOf
} from './state.js';

export { nodeProblem, selProblem, triggerProblem } from './compile.js';
export { candidates } from './select.js';
export { FAMILIES } from './select.js';

/**
 * The PE1 trigger and op surface (docs/ENGINE.md §7, PE1). Kept under these
 * names because the compiler's acceptance test pins them; the full PE2 surface
 * is `TRIGGERS` / `OPS` in compile.js.
 */
export const TRIGGERS = new Set(['enter', 'cast', 'attack', 'destroyed', 'turn_end']);
export const OPS = new Set(['draw', 'tap', 'untap', 'destroy', 'move', 'power', 'discard_random']);

/** Task handlers by `task.t`, filled in by the modules that own them. */
export const TASKS = Object.create(null);
/** Handlers that receive the picks of a pending choice, by `pending.task.t`. */
export const ANSWERS = Object.create(null);

// ------------------------------------------------------------- the queue

export function pushFront(g, tasks) {
  if (tasks.length) g.s.queue = tasks.concat(g.s.queue);
}

/**
 * Open a pending choice. `task` receives the picks through ANSWERS[task.t].
 * `reveal`: the options are cards the chooser may look at while choosing
 * (a searched deck, an opponent's hand); observe() shows them to the chooser.
 * `valid`: when only some combinations are legal (evolution sources with
 * allOf or a variable count), the list of legal pick sets.
 */
export function ask(g, { kind, player, options, min, max, optional = false, prompt, src = null, task, reveal = false, valid = null }) {
  g.s.pending = { kind, player, options, min, max, optional, prompt, src, task };
  if (reveal) g.s.pending.reveal = true;
  if (valid) g.s.pending.valid = valid;
  if (task.node?.sel?.totalPowerMax !== undefined) {
    g.s.pending.totalPowerMax = task.node.sel.totalPowerMax;
    g.s.pending.optionPowers = Object.fromEntries(options.map((id) => [id, power(g, id, isAttacking(g, id))]));
  }
}

function sameSet(a, b) {
  return a.length === b.length && a.every((x) => b.includes(x));
}

/** Resolve queued tasks until the queue is empty, a choice is pending or the game ends. */
export function runQueue(g) {
  checkState(g);
  while (g.s.winner === null && !g.s.pending && g.s.queue.length) {
    const t = g.s.queue.shift();
    const h = TASKS[t.t];
    if (!h) throw new Error('unknown task ' + t.t);
    h(g, t);
    checkState(g);
  }
  if (!g.s.pending && !g.s.queue.length) {
    if (g.s.looking) g.s.looking = null;
    if (g.s.scratch) g.s.scratch = null;
  }
}

/**
 * State-based checks after every step:
 *   104.2b deck-out: a player whose deck reaches 0 cards loses at once (both: draw);
 *   a creature with power 0 or less is destroyed;
 *   304: a castle whose fortified shield left the shield zone goes to the graveyard.
 */
export function checkState(g) {
  const s = g.s;
  if (s.winner !== null) return;
  for (const pl of s.players) for (const id of pl.battle) if (s.cards[id].god) setTapped(g, id, s.cards[id].tapped);
  const out = [0, 1].filter((p) => s.players[p].deck.length === 0);
  if (out.length === 2) return endGame(g, 'draw', 'deck_out');
  if (out.length === 1) return endGame(g, opp(out[0]), 'deck_out');
  const dead = [];
  const waiting = awaitingDestroy(s);
  const entering = s.pending?.kind === 'godLink' || s.queue.some((t) => t.t === 'putBatchEnd');
  if (!entering) for (const pl of s.players) for (const id of pl.battle) if (!waiting.has(id) && power(g, id, isAttacking(g, id)) <= 0) dead.push(id);
  if (dead.length) destroy(g, dead, { sba: true });
  for (const pl of s.players) {
    for (const c of pl.castle.slice()) {
      const held = s.queue.some((t) => t.t === 'castleRelease' && t.castles.includes(c));
      if (!held && !pl.shields.includes(s.cards[c].fortify)) moveCard(g, c, 'grave');
    }
  }
  return undefined;
}

/** Creatures whose destruction is being decided or replaced right now (queued or pending). */
function awaitingDestroy(s) {
  const out = new Set();
  const scan = (t) => {
    if (t && t.rid) out.add(t.rid);
  };
  if (s.pending) scan(s.pending.task);
  for (const t of s.queue) scan(t);
  return out;
}

/** Action `choose {picks}`: answer the pending choice. */
export function actChoose(g, a) {
  const pd = g.s.pending;
  if (!pd) fail('nothing to choose now');
  const picks = a.picks;
  if (!Array.isArray(picks)) fail('picks must be a list');
  if (new Set(picks).size !== picks.length) fail('the same pick is listed twice');
  for (const x of picks) if (!(pd.kind === 'value' && pd.valueType === 'number' ? Number.isSafeInteger(x) && x >= 0 && (pd.maxValue === null || x <= pd.maxValue) : pd.options.includes(x))) fail('not a legal choice: ' + x);
  const declined = picks.length === 0 && pd.optional;
  if (!declined && (picks.length < pd.min || picks.length > pd.max)) {
    fail(pd.min === pd.max ? 'choose exactly ' + pd.min : 'choose between ' + pd.min + ' and ' + pd.max);
  }
  if (!declined && pd.valid && !pd.valid.some((v) => sameSet(v, picks))) fail('not a valid combination');
  if (pd.totalPowerMax !== undefined && picks.reduce((n, id) => n + power(g, id, isAttacking(g, id)), 0) > pd.totalPowerMax) fail('total selected power exceeds limit');
  g.s.pending = null;
  // The resolver clears pending before applying the choice. Keep its visibility
  // context locally while selection snapshots are recorded; never serialize it.
  const previousChoice = g.choiceView;
  g.choiceView = { player: pd.player, reveal: pd.reveal, options: pd.options };
  try { ANSWERS[pd.task.t](g, pd.task, picks, pd); }
  finally {
    if (previousChoice === undefined) delete g.choiceView;
    else g.choiceView = previousChoice;
  }
}

// ------------------------------------------------------------- triggers

/** Live triggered abilities of `iid` (printed abilities outside the battle zone). */
function triggersOf(g, iid) {
  return inBattle(g.s, iid) ? effective(g, iid).triggers : defOf(g, iid).triggers;
}

/** Tasks for the abilities of `iid` that trigger on `on` (optionally filtered). */
export function triggerTasks(g, iid, on, pred) {
  const owner = g.s.cards[iid].owner;
  return triggersOf(g, iid)
    .filter((ab) => ab.on === on && (!pred || pred(ab)))
    .map((ab) => ({ t: 'ability', ab: clone(ab), ctl: owner, src: iid }));
}

/** Entry abilities belong to the physical entering card, even when it joins a God. */
export function enterTriggerTasks(g, iid) {
  const root = rootOf(g.s, iid), d = defOf(g, iid);
  const own = new Set(d.triggers.concat(d.conds.flatMap((cd) => cd.parts.triggers)));
  return effective(g, root).triggers.filter((ab) => ab.on === 'enter' && own.has(ab))
    .map((ab) => ({ t: 'ability', ab: clone(ab), ctl: g.s.cards[iid].owner, src: root }));
}

/** Tasks for `on` abilities of every battle-zone creature of player p (active player first when p is null). */
export function sideTriggers(g, p, on, pred) {
  const s = g.s;
  const order = p === null ? [s.active, opp(s.active)] : [p];
  const out = [];
  for (const q of order) for (const id of s.players[q].battle.concat(s.players[q].castle)) out.push(...triggerTasks(g, id, on, pred));
  return out;
}

/**
 * `other_enter` / `other_destroyed` abilities of the other battle-zone
 * creatures about creature `iid`: who = 'self' (your other creature), 'opp'
 * (an opponent's creature) or 'any'. Active player first.
 */
export function otherTriggers(g, iid, on) {
  return observedTriggers(g, iid, on === 'other_enter' ? 'creature_enter' : 'creature_destroyed', on);
}

/** Creature-event observers include the provider itself and capture the event creature. */
export function observedTriggers(g, iid, on, legacy = null) {
  const s = g.s, owner = s.cards[iid].owner, out = [];
  for (const p of [s.active, opp(s.active)]) {
    for (const watcher of s.watchers || []) {
      const ab = watcher.ab, who = ab.who || 'self';
      if (watcher.ctl === p && ab.on === on && (who === 'any' || (who === 'self') === (p === owner))
        && (!ab.filter || matches(g, iid, ab.filter, zoneOf(s, iid)))) {
        out.push({ t: 'ability', ab: clone(ab), ctl: p, src: watcher.src, eventCards: [iid] });
      }
    }
    for (const src of s.players[p].battle.concat(s.players[p].castle)) {
      for (const ab of triggersOf(g, src)) {
        if (ab.on !== on && ab.on !== legacy) continue;
        if (ab.on === legacy && src === iid) continue;
        const who = ab.who || 'self';
        if ((who === 'any' || (who === 'self') === (p === owner))
          && (!ab.filter?.notSelf || src !== iid)
          && (!ab.filter || matches(g, iid, ab.filter, zoneOf(s, iid)))) {
          out.push({ t: 'ability', ab: clone(ab), ctl: p, src, ...(ab.on === on ? { eventCards: [iid] } : {}) });
        }
      }
    }
  }
  return out;
}

/** Report the abilities of a card this engine does not support. */
export function reportUnsupported(g, iid) {
  for (const ab of defOf(g, iid).unsupported) emit(g, 'unsupported', { card: iid, ability: clone(ab) });
}

function ctxOf(t) {
  return { ctl: t.ctl, src: t.src, aid: t.aid };
}

/** Per-ability scratch (§7.4): the cards a step chose (`ref: 'it'`) and whether the last cost was done (`if_done`). */
function newAid(g) {
  const s = g.s;
  if (!s.scratch) s.scratch = {};
  const aid = 'a' + (Object.keys(s.scratch).length + 1);
  s.scratch[aid] = { it: [], done: 0 };
  return aid;
}

function selectionVisibility(g, id, toAll) {
  if (toAll) return [0, 1];
  const s = g.s, c = s.cards[id], z = zoneOf(s, id);
  const shieldBase = z === 'under' && s.players[c.owner].shields.some(sh => s.cards[sh].under.includes(id));
  const publicZone = ['battle', 'linked', 'mana', 'grave', 'gear', 'castle'].includes(z) || (z === 'under' && !shieldBase);
  const seen = new Set(publicZone || c.faceUp ? [0, 1] : []);
  if (z === 'hand') seen.add(c.owner);
  for (const p of c.peekedBy || []) seen.add(p);
  if (s.looking?.cards.includes(id)) for (const p of s.looking.visibleTo || [s.looking.p]) seen.add(p);
  if (g.choiceView?.reveal && g.choiceView.options.includes(id)) seen.add(g.choiceView.player);
  for (const ev of g.ev) if (ev.t === 'reveal' && ev.cards?.includes(id)) {
    for (const p of ev.to === 'all' ? [0, 1] : [ev.to]) if (p === 0 || p === 1) seen.add(p);
  }
  return [...seen].sort();
}

function record(g, ctx, ids, n = ids ? ids.length : 0, toAll = false) {
  const scr = g.s.scratch && ctx.aid ? g.s.scratch[ctx.aid] : null;
  if (!scr) return;
  if (ids) {
    scr.it = ids.slice();
    scr.moved = {};
    if (ids.length) scr.chosenOwner = g.s.cards[ids[0]].owner;
    else delete scr.chosenOwner;
    // Keep identity at selection time: a bounced creature can lose its granted races.
    // Its entitlement travels separately, so public last-known information can
    // survive a move into a private zone without exposing private selections.
    scr.chosenVisibility = ids.map(id => selectionVisibility(g, id, toAll));
    scr.chosen = ids.map((id) => {
      const def = inBattle(g.s, id) ? characteristics(g, id) : defOf(g, id);
      return { id: def.id, ids: def.ids || [def.id], type: def.type, civs: def.civs.slice(), races: def.races.slice(), raceFamilies: (def.raceFamilies || []).slice(), cost: def.cost };
    });
  }
  scr.done += n;
}

TASKS.ability = (g, t) => {
  const ab = t.ab;
  const ctx = { ctl: t.ctl, src: t.src, aid: newAid(g) };
  if (t.refs) g.s.scratch[ctx.aid].it = t.refs.slice();
  if (t.eventCards) record(g, ctx, t.eventCards);
  if (ab.if !== undefined && !condHolds(g, ab.if, ctx)) return undefined;
  if (ab.may) return askMay(g, ab.do, ctx);
  return execNode(g, ab.do, ctx);
};

// 「Aしてもよい。そうした場合、B」: B runs only when the cost A was done.
TASKS.ifDone = (g, t) => {
  const scr = g.s.scratch && g.s.scratch[t.aid];
  if (scr && scr.done > 0) execNode(g, t.node, ctxOf(t));
};

// An op task outside an ability (replacements, delayed effects) gets its own scratch.
TASKS.op = (g, t) => execNode(g, t.node, t.aid ? ctxOf(t) : { ctl: t.ctl, src: t.src, aid: newAid(g) });

ANSWERS.mayAnswer = (g, task, picks) => {
  if (picks[0] === 'yes') execNode(g, task.node, ctxOf(task));
};

ANSWERS.selAnswer = (g, task, picks) => applyOp(g, task.node, ctxOf(task), picks);

ANSWERS.drawAnswer = (g, task, picks) => {
  record(g, ctxOf(task), null, picks[0]);
  draw(g, task.p, picks[0]);
};

ANSWERS.modeAnswer = (g, task, picks) => execNode(g, picks[0] === 'all' ? { seq: task.modes } : task.modes[picks[0]], ctxOf(task));

function opTask(node, ctx, rid) {
  const t = { t: 'op', node, ctl: ctx.ctl, src: ctx.src, aid: ctx.aid };
  if (rid) t.rid = rid;
  return t;
}

function askMay(g, node, ctx) {
  if (node?.op === 'draw' && typeof node.n === 'object' && drawNumber(g, node.n, ctx) === 0) return;
  // 「相手はカードを1枚引いてもよい」: the opponent decides their own draw.
  const decider = node && ((node.op === 'draw' && node.side === 'opp') || node.sel?.chooser === 'opp') ? opp(ctx.ctl) : ctx.ctl;
  ask(g, {
    kind: 'yesNo',
    player: decider,
    options: ['yes', 'no'],
    min: 1,
    max: 1,
    prompt: { key: 'may', params: { op: (node && node.op) || 'seq' } },
    src: ctx.src,
    task: { t: 'mayAnswer', node, ctl: ctx.ctl, src: ctx.src, aid: ctx.aid }
  });
}

/** Run one effect node: compositions push sub-tasks, ops act now or ask for a choice. */
export function execNode(g, node, ctx) {
  const steps = seqSteps(node);
  if (steps) return pushFront(g, steps.map((n) => opTask(n, ctx)));
  const modes = modesOf(node);
  if (modes) {
    const options = modes.map((_, i) => i);
    // 爆進ダブル: with an evolution creature of yours in the battle zone, both modes may be chosen ('all').
    const src = g.s.cards[ctx.src] ? defOf(g, ctx.src) : null;
    if (src && src.kw.bakushin_double && candidates(g, { zone: 'battle', side: 'self', type: 'evolution' }, ctx).length) options.push('all');
    const modeSides = modes.map(mode => seqSteps(mode)?.[0]).map(first => first?.op === 'look' && first.sel?.zone === 'deck' ? first.sel.side : null);
    const params = { n: modes.length, ops: modes.map((m) => m.op || 'seq') };
    if (modeSides.every(side => side === 'self' || side === 'opp')) params.modeSides = modeSides;
    return ask(g, {
      kind: 'mode',
      player: ctx.ctl,
      options,
      min: 1,
      max: 1,
      prompt: { key: 'mode', params },
      src: ctx.src,
      task: { t: 'modeAnswer', modes, ctl: ctx.ctl, src: ctx.src, aid: ctx.aid }
    });
  }
  if (isIfNode(node)) {
    if (condHolds(g, node.if, ctx)) return execNode(g, node.do, ctx);
    return node.else !== undefined ? execNode(g, node.else, ctx) : undefined;
  }
  if (node.if !== undefined) {
    if (!condHolds(g, node.if, ctx)) return undefined;
    const inner = Object.assign({}, node);
    delete inner.if;
    return execNode(g, inner, ctx);
  }
  if (node.may && typeof node.may === 'object') return askMay(g, node.may, ctx);
  if (node.op === 'may') return askMay(g, node.do, ctx);
  if (node.may === true && node.op !== 'search') {
    const inner = Object.assign({}, node);
    delete inner.may;
    return askMay(g, inner, ctx);
  }
  if (node.op === 'if_done') {
    const scr = g.s.scratch && ctx.aid ? g.s.scratch[ctx.aid] : null;
    if (scr) scr.done = 0;
    return pushFront(g, [opTask(node.cost, ctx), { t: 'ifDone', node: node.do, ctl: ctx.ctl, src: ctx.src, aid: ctx.aid }]);
  }
  const h = OP_HANDLERS[node.op];
  if (!h) return emit(g, 'unsupported', { card: ctx.src, ability: clone(node) });
  return h(g, node, ctx);
}

// ------------------------------------------------------------- moving cards

/** Draw n cards for player p (stops at an empty deck; checkState then ends the game). */
export function draw(g, p, n) {
  const pl = g.s.players[p];
  for (let k = 0; k < n && pl.deck.length; k++) {
    const iid = pl.deck.shift();
    pl.hand.push(iid);
    g.s.drawHistory ||= [0, 0];
    g.s.drawHistory[p] += 1;
    emit(g, 'draw', { p, card: iid });
  }
}

/** Replacements of `iid` for `kind` whose condition holds now. */
function liveReplacements(g, iid, kinds) {
  const ctx = { ctl: g.s.cards[iid].owner, src: iid };
  return replacesOf(g, iid).filter((r) => kinds.includes(r.replace) && (r.if === undefined || condHolds(g, r.if, ctx))
    && (r.with?.op !== 'if_done' || r.with.cost?.op !== 'pay_mana_races' || replacementPayments(g, iid, r.with.cost).length));
}

function replacementPayments(g, iid, cost, ctl = g.s.cards[iid]?.owner) {
  const ctx = { ctl, src: iid };
  const sets = cost.races.map((race) => candidates(g, { side: 'self', zone: 'mana', race }, ctx));
  const out = [];
  for (const a of sets[0]) for (const b of sets[1]) if (a !== b && !out.some((pair) => pair.includes(a) && pair.includes(b))) out.push([a, b]);
  return out;
}

/** Own creatures with セイバー that may be destroyed instead of `iid`. */
function saversFor(g, iid) {
  const s = g.s;
  const owner = s.cards[iid].owner;
  const ctx = { ctl: owner, src: iid };
  return s.players[owner].battle.filter((x) => {
    if (x === iid) return false;
    const f = kwValue(g, x, 'saver');
    if (f === undefined) return false;
    return !Object.keys(f).length || candidates(g, Object.assign({}, f, { zone: 'battle', side: 'self' }), ctx).includes(iid);
  });
}

/**
 * Destroy creatures (破壊). For each one, in order:
 *   a mandatory replacement (self_destroyed, then self_leave) runs instead;
 *   an optional one, or a セイバー, opens a choice first (destroyAsk);
 *   otherwise its stack goes to the owner's graveyard and destroyed / leave abilities trigger.
 */
export function destroy(g, ids, opts = {}) {
  const s = g.s;
  const tasks = [];
  // Simultaneous destruction sees continuous replacements before any provider leaves.
  const ownReplacements = new Map([...new Set(ids)].filter((id) => inBattle(s, id))
    .map((id) => [id, liveReplacements(g, id, ['self_destroyed', 'self_leave'])]));
  for (const id of [...new Set(ids)]) {
    if (!inBattle(s, id)) continue;
    // A creature at power 0 or less that a replacement already kept in play
    // this turn is destroyed for good (keeps the state checks finite).
    const force = opts.force || (opts.sba && s.sbaSaved.includes(id));
    if (!force) {
      const other = otherReplacement(g, id);
      if (other && !ownReplacements.get(id).some((r) => !r.may)) {
        if (opts.sba) s.sbaSaved.push(id);
        if (!other.rep.may) {
          tasks.push(otherReplaceTask(g, id, other));
        } else {
          tasks.push({ t: 'destroyAsk', id, rid: id, stage: 'other' });
        }
        continue;
      }
      const reps = ownReplacements.get(id);
      const must = reps.find((r) => !r.may);
      if (must || reps.length || saversFor(g, id).length) {
        if (opts.sba) s.sbaSaved.push(id);
        if (must) {
          emit(g, 'replace', { card: id, kind: must.replace });
          tasks.push(opTask(must.with, { ctl: s.cards[id].owner, src: id }, id));
        } else {
          tasks.push({ t: 'destroyAsk', id, rid: id, stage: 'may' });
        }
        continue;
      }
    }
    tasks.push(...destroyNow(g, id));
  }
  pushFront(g, tasks);
}

/** A replacement on another creature of the owner (`other_destroyed`) that covers destroyed creature `id`: { src, rep } or null. */
function otherReplacement(g, id) {
  const s = g.s;
  const owner = s.cards[id].owner;
  for (const x of s.players[owner].battle) {
    if (x === id) continue;
    for (const rep of replacesOf(g, x)) {
      if (rep.replace !== 'other_destroyed') continue;
      if (rep.if !== undefined && !condHolds(g, rep.if, { ctl: owner, src: x })) continue;
      if (matches(g, id, rep.scope, 'battle')) return { src: x, rep };
    }
  }
  return null;
}

/** The op task of an `other_destroyed` replacement: its `with` acts on the destroyed creature. */
function otherReplaceTask(g, id, other) {
  const aid = newAid(g);
  g.s.scratch[aid].it = [id];
  emit(g, 'replace', { card: id, kind: other.rep.replace, by: other.src });
  return { t: 'op', node: other.rep.with, ctl: g.s.cards[id].owner, src: other.src, aid, rid: id };
}

/** Destroy one creature now: stack to the graveyard, events, and the trigger tasks (returned). */
function destroyNow(g, id) {
  if (ENTER.godLeave && ENTER.godLeave(g, id, 'grave', undefined, true)) return [];
  const tasks = triggerTasks(g, id, 'destroyed').concat(triggerTasks(g, id, 'battle_to_grave'), triggerTasks(g, id, 'leave'), otherTriggers(g, id, 'other_destroyed'));
  const stack = leaveBattle(g, id);
  for (const x of stack) place(g, x, 'grave');
  if (MOVE_HOOKS.after) for (const x of stack) MOVE_HOOKS.after(g, x, 'battle', 'grave');
  emit(g, 'destroy', { card: id });
  for (const x of stack) if (x !== id) emit(g, 'move', { card: x, from: 'battle', to: 'grave' });
  return tasks;
}

TASKS.destroyAsk = (g, t) => {
  const s = g.s;
  const id = t.id;
  if (!inBattle(s, id)) return undefined;
  const owner = s.cards[id].owner;
  if (t.stage === 'other') {
    const other = otherReplacement(g, id);
    if (other) {
      return ask(g, {
        kind: 'yesNo',
        player: owner,
        options: ['yes', 'no'],
        min: 1,
        max: 1,
        prompt: { key: 'replace', params: { kind: 'other_destroyed', op: (other.rep.with && other.rep.with.op) || 'seq' } },
        src: other.src,
        task: { t: 'replaceOtherAnswer', id, rid: id, src: other.src }
      });
    }
  }
  if (t.stage === 'may' || t.stage === 'other') {
    const rep = liveReplacements(g, id, ['self_destroyed', 'self_leave'])[0];
    if (rep) {
      if (rep.with?.op === 'if_done' && rep.with.cost?.op === 'pay_mana_races') {
        const valid = replacementPayments(g, id, rep.with.cost);
        return ask(g, { kind: 'target', player: owner, options: [...new Set(valid.flat())], min: 2, max: 2, optional: true, valid,
          prompt: { key: 'replacementManaPayment', params: { n: 2 } }, src: id,
          task: { t: 'replacementPaid', id, rid: id, node: rep.with.do } });
      }
      return ask(g, {
        kind: 'yesNo',
        player: owner,
        options: ['yes', 'no'],
        min: 1,
        max: 1,
        prompt: { key: 'replace', params: { kind: rep.replace, op: (rep.with && rep.with.op) || 'seq' } },
        src: id,
        task: { t: 'replaceAnswer', id, rid: id, node: rep.with, kind: rep.replace }
      });
    }
  }
  const savers = saversFor(g, id);
  if (savers.length) {
    return ask(g, {
      kind: 'saver',
      player: owner,
      options: savers,
      min: 0,
      max: 1,
      optional: true,
      prompt: { key: 'saver', params: { card: id } },
      src: id,
      task: { t: 'saverAnswer', id, rid: id }
    });
  }
  return pushFront(g, destroyNow(g, id));
};

ANSWERS.replaceOtherAnswer = (g, task, picks) => {
  const other = inBattle(g.s, task.id) ? otherReplacement(g, task.id) : null;
  if (picks[0] === 'yes' && other) return pushFront(g, [otherReplaceTask(g, task.id, other)]);
  return pushFront(g, [{ t: 'destroyAsk', id: task.id, rid: task.id, stage: 'may' }]);
};

ANSWERS.replaceAnswer = (g, task, picks) => {
  if (picks[0] === 'yes') {
    emit(g, 'replace', { card: task.id, kind: task.kind });
    return execNode(g, task.node, { ctl: g.s.cards[task.id].owner, src: task.id, aid: newAid(g) });
  }
  return pushFront(g, [{ t: 'destroyAsk', id: task.id, rid: task.id, stage: 'saver' }]);
};

ANSWERS.replacementPaid = (g, task, picks) => {
  if (!picks.length) return pushFront(g, [{ t: 'destroyAsk', id: task.id, rid: task.id, stage: 'saver' }]);
  const ctx = { ctl: g.s.cards[task.id].owner, src: task.id, aid: newAid(g) };
  for (const id of picks) moveCard(g, id, 'grave', undefined, ctx);
  emit(g, 'replace', { card: task.id, kind: 'self_destroyed' });
  execNode(g, task.node, ctx);
};

ANSWERS.saverAnswer = (g, task, picks) => {
  const s = g.s;
  if (!inBattle(s, task.id)) return undefined;
  if (!picks.length) return pushFront(g, destroyNow(g, task.id));
  emit(g, 'replace', { card: task.id, kind: 'saver', by: picks[0] });
  return destroy(g, [picks[0]]);
};

/**
 * Move a card to a zone, with the battle-zone rules: a creature that would go
 * from the battle zone to the graveyard may be replaced (self_leave), and
 * `leave` abilities trigger. Returns the moved ids.
 */
export function moveOut(g, iid, zone, where, cause = null, topOnly = false, replacementSnapshot = null) {
  const s = g.s;
  const from = zoneOf(s, iid);
  if (from !== 'battle') return moveCard(g, iid, zone, where, cause);
  if (zone === 'grave') {
    const selfReps = replacementSnapshot || liveReplacements(g, iid, ['self_leave']);
    // Another creature's `other_destroyed` replacement also covers a move to
    // the graveyard, unless this creature has a mandatory self replacement.
    if (!selfReps.some((r) => !r.may)) {
      const other = otherReplacement(g, iid);
      if (other) {
        if (!other.rep.may) {
          pushFront(g, [otherReplaceTask(g, iid, other)]);
          return [];
        }
        ask(g, {
          kind: 'yesNo',
          player: s.cards[iid].owner,
          options: ['yes', 'no'],
          min: 1,
          max: 1,
          prompt: { key: 'replace', params: { kind: 'other_destroyed', op: (other.rep.with && other.rep.with.op) || 'seq' } },
          src: other.src,
          task: { t: 'moveReplaceAnswer', id: iid, rid: iid, src: other.src, zone, where, topOnly }
        });
        return [];
      }
    }
    const reps = selfReps;
    const must = reps.find((r) => !r.may);
    if (must) {
      emit(g, 'replace', { card: iid, kind: 'self_leave' });
      pushFront(g, [opTask(must.with, { ctl: s.cards[iid].owner, src: iid }, iid)]);
      return [];
    }
    if (reps.length) {
      pushFront(g, [{ t: 'moveSelfReplace', id: iid, rid: iid, node: reps[0].with, zone, where, topOnly }]);
      return [];
    }
  }
  return moveOutNow(g, iid, zone, where, topOnly);
}

/** Completes a battle-zone move after its replacement checks (leave abilities, then the move). */
function moveOutNow(g, iid, zone, where, topOnly = false) {
  if (ENTER.godLeave && ENTER.godLeave(g, iid, zone, where, topOnly && zone === 'grave', topOnly)) return [iid];
  const tasks = triggerTasks(g, iid, 'leave').concat(zone === 'grave' ? triggerTasks(g, iid, 'battle_to_grave') : [])
    .concat(!topOnly && zone === 'grave' ? observedTriggers(g, iid, 'creature_destroyed') : [])
    .concat(topOnly && zone === 'grave' ? triggerTasks(g, iid, 'destroyed').concat(otherTriggers(g, iid, 'other_destroyed')) : []);
  const moved = topOnly ? moveEvolutionTop(g, iid, zone) : moveCard(g, iid, zone, where);
  pushFront(g, tasks);
  return moved;
}

ANSWERS.moveReplaceAnswer = (g, task, picks) => {
  if (!inBattle(g.s, task.id)) return undefined;
  const other = otherReplacement(g, task.id);
  if (picks[0] === 'yes' && other) return pushFront(g, [otherReplaceTask(g, task.id, other)]);
  return moveOutNow(g, task.id, task.zone, task.where, task.topOnly);
};

TASKS.moveSelfReplace = (g, task) => {
  if (!inBattle(g.s, task.id)) return;
  ask(g, {
    kind: 'yesNo', player: g.s.cards[task.id].owner, options: ['yes', 'no'], min: 1, max: 1,
    prompt: { key: 'replace', params: { kind: 'self_leave', op: task.node.op || 'seq' } },
    src: task.id, task: { ...task, t: 'moveSelfReplaceAnswer' }
  });
};

ANSWERS.moveSelfReplaceAnswer = (g, task, picks) => {
  if (!inBattle(g.s, task.id)) return;
  if (picks[0] !== 'yes') return moveOutNow(g, task.id, task.zone, task.where, task.topOnly);
  emit(g, 'replace', { card: task.id, kind: 'self_leave' });
  return execNode(g, task.node, { ctl: g.s.cards[task.id].owner, src: task.id, aid: newAid(g) });
};

// ------------------------------------------------------------- ops

function drawOp(g, node, ctx) {
  const p = node.side === 'opp' ? opp(ctx.ctl) : ctx.ctl;
  if (node.upTo === undefined) {
    const requested = drawNumber(g, node.n, ctx);
    const n = Math.min(requested, g.s.players[p].deck.length);
    record(g, ctx, null, n);
    return draw(g, p, requested);
  }
  const max = Math.min(resolveNum(g, node.upTo, ctx), g.s.players[p].deck.length);
  if (max <= 0) return undefined;
  const options = [];
  for (let k = max; k >= 0; k--) options.push(k);
  return ask(g, {
    kind: 'target',
    player: p,
    options,
    min: 1,
    max: 1,
    prompt: { key: 'drawUpTo', params: { max } },
    src: ctx.src,
    task: { t: 'drawAnswer', p, ctl: ctx.ctl, src: ctx.src, aid: ctx.aid }
  });
}

/** A count that may depend on the board (`{ count: <selector> }`) or on the cards the step before chose (`{ chosen: true }`). */
function resolveNum(g, v, ctx) {
  if (!dynCount(v)) return v;
  if (v.history === 'opponent_shields_broken_by_creatures') return (g.s.shieldBreakHistory || [0, 0])[ctx.ctl];
  if (v.chosen) {
    const scr = g.s.scratch && ctx.aid ? g.s.scratch[ctx.aid] : null;
    return (scr ? scr.it.length : 0) * (v.times || 1);
  }
  return countSel(g, v.count, ctx) * (v.times || 1) + (v.add || 0);
}

/** The node with the counts of its selector worked out now. */
function withCounts(g, node, ctx) {
  let sel = node.sel;
  if (sel && (sel.side === 'chosen_owner' || sel.costMaxCount || sel.costChosen)) {
    const scr = g.s.scratch?.[ctx.aid];
    sel = { ...sel };
    if (sel.side === 'chosen_owner') {
      if (scr?.chosenOwner === undefined) return { ...node, none: true };
      sel.side = scr.chosenOwner === ctx.ctl ? 'self' : 'opp';
    }
    if (sel.costMaxCount) { sel.cost = [null, countSel(g, sel.costMaxCount, ctx)]; delete sel.costMaxCount; }
    if (sel.costChosen) { sel.cost = scr?.chosen?.[0]?.cost ?? -1; delete sel.costChosen; }
    node = { ...node, sel };
  }
  if (!sel || !(dynCount(sel.count) || dynCount(sel.upTo))) return node;
  const out = Object.assign({}, sel);
  if (dynCount(sel.count)) out.count = resolveNum(g, sel.count, ctx);
  if (dynCount(sel.upTo)) out.upTo = resolveNum(g, sel.upTo, ctx);
  for (const k of ['count', 'upTo']) if (out[k] === 0) delete out[k];
  return Object.assign({}, node, { sel: out, none: out.count === undefined && out.upTo === undefined && (dynCount(sel.count) || dynCount(sel.upTo)) });
}

function drawNumber(g, n, ctx) {
  if (n === undefined) return 1;
  if (typeof n === 'number') return n;
  if (n.chosen) return resolveNum(g, n, ctx);
  if (n.count) return countSel(g, n.count, ctx) * (n.times || 1);
  return Math.max(0, countSel(g, n.difference[0], ctx) - countSel(g, n.difference[1], ctx));
}

function redrawHand(g, p) {
  const cards = g.s.players[p].hand.slice();
  for (const id of cards) moveCard(g, id, 'deck', 'bottom');
  shuffle(g.s, g.s.players[p].deck);
  emit(g, 'shuffle', { p });
  draw(g, p, cards.length);
}

function redrawHandOp(g, node, ctx) {
  if (node.side !== 'choose') return redrawHand(g, node.side === 'opp' ? opp(ctx.ctl) : ctx.ctl);
  ask(g, { kind: 'target', player: ctx.ctl, options: [0, 1], min: 1, max: 1,
    prompt: { key: 'redrawPlayer', params: {} }, src: ctx.src, task: { t: 'redrawPlayer' } });
}

ANSWERS.redrawPlayer = (g, task, picks) => redrawHand(g, picks[0]);

/** 山札を見る: a look at the deck top (count) is remembered for the next `search`; other looks reveal to the controller. */
function lookOp(g, node, ctx, toAll = false) {
  if (node.sel.upTo !== undefined) {
    const p = node.sel.side === 'opp' ? opp(ctx.ctl) : ctx.ctl;
    const max = Math.min(node.sel.upTo, g.s.players[p].deck.length);
    return ask(g, { kind: 'target', player: ctx.ctl, options: Array.from({ length: max + 1 }, (_, i) => i), min: 1, max: 1,
      prompt: { key: 'lookUpTo', params: { max } }, src: ctx.src, task: { t: 'lookCount', node, ctx, toAll } });
  }
  const s = g.s;
  const sel = node.sel;
  const zone = SEL_ZONES[sel.zone || 'deck'];
  const p = (sel.side || 'self') === 'opp' ? opp(ctx.ctl) : ctx.ctl;
  const list = s.players[p][zone];
  const n = sel.count === undefined || sel.count === 'all' ? list.length : sel.count;
  const cards = zone === 'deck' ? list.slice(0, n) : list.slice();
  if (zone === 'deck') s.looking = { p: ctx.ctl, cards: cards.slice(), visibleTo: toAll ? [0, 1] : [ctx.ctl] };
  if (cards.length) emit(g, 'reveal', { to: toAll ? 'all' : ctx.ctl, cards, defs: cards.map((c) => s.cards[c].def) });
}

ANSWERS.lookCount = (g, task, picks) => {
  const sel = { ...task.node.sel, count: picks[0] };
  delete sel.upTo;
  lookOp(g, { ...task.node, sel }, task.ctx, task.toAll);
};

function swapHandMana(g, node, ctx) {
  const players = node.side === 'any' ? [g.s.active, opp(g.s.active)] : [node.side === 'opp' ? opp(ctx.ctl) : ctx.ctl];
  // Capture both zones before moving anything. A resolving spell in the hand
  // is not part of the exchange.
  const snapshots = players.map(p => ({ p, hand: g.s.players[p].hand.filter(id => id !== ctx.src || defOf(g, id).type !== 'spell'), mana: g.s.players[p].mana.slice() }));
  for (const { hand, mana } of snapshots) {
    for (const id of mana) moveCard(g, id, 'hand', undefined, ctx);
    for (const id of hand) {
      moveCard(g, id, 'mana', undefined, ctx);
      setTapped(g, id, true);
    }
  }
}

function revealUntil(g, node, ctx) {
  const owner = node.side === 'chosen_owner' ? g.s.scratch?.[ctx.aid]?.chosenOwner : node.side === 'opp' ? opp(ctx.ctl) : ctx.ctl;
  if (owner === undefined) return;
  const deck = g.s.players[owner].deck;
  const end = deck.findIndex(id => matchesFilter(g, id, node.filter));
  const cards = deck.slice(0, end < 0 ? deck.length : end + 1);
  g.s.looking = { p: ctx.ctl, cards: cards.slice(), visibleTo: [0, 1] };
  if (cards.length) emit(g, 'reveal', { to: 'all', cards, defs: cards.map(id => g.s.cards[id].def) });
  const scr = g.s.scratch[ctx.aid];
  (scr.saved ||= {}).revealed = cards.slice();
  return execNode(g, { seq: [
    { op: 'put_into_battle', sel: { ref: 'saved:revealed', zone: 'deck', ...node.filter, count: 'all' } },
    { op: 'move', to: 'grave', sel: { ref: 'saved:revealed', zone: 'deck', count: 'all' } }
  ] }, ctx);
}

/** サーチ: choose cards from the deck (or the cards just looked at) and move them. */
function searchOp(g, node, ctx) {
  node = withCounts(g, node, ctx);
  if (node.none) return undefined;
  const s = g.s;
  const sel = node.sel || {};
  const p = (sel.side || 'self') === 'opp' ? opp(ctx.ctl) : ctx.ctl;
  const zone = SEL_ZONES[sel.zone || 'deck'];
  let pool = s.players[p][zone].slice();
  if (zone === 'deck' && s.looking && s.looking.p === ctx.ctl) pool = s.looking.cards.filter((c) => pool.includes(c));
  const filt = Object.assign({}, sel, { side: undefined, zone: undefined, count: undefined, upTo: undefined, chooser: undefined });
  const named = sel.sameNameAs ? new Set(candidates(g, { ...sel, zone: sel.zone || 'deck' }, ctx)) : null;
  const cands = pool.filter((id) => (!named || named.has(id)) && matchesFilter(g, id, filt))
    .filter(id => node.to !== 'battle' || !isEvolutionDef(defOf(g, id)) || (node.allowEvolution && ENTER.canPutEvolution(g, id)));
  const optional = !!node.may || sel.upTo !== undefined;
  let max = sel.upTo !== undefined ? (sel.upTo === 'all' ? cands.length : sel.upTo) : (sel.count === 'all' ? cands.length : (sel.count || 1));
  max = Math.min(max, cands.length);
  if (max <= 0) return undefined;
  const min = optional ? 0 : max;
  const task = { t: 'searchAnswer', to: node.to || 'hand', tapped: !!node.tapped, allowEvolution: !!node.allowEvolution, ctl: ctx.ctl, src: ctx.src, aid: ctx.aid };
  if (!optional && cands.length === max) return searchMove(g, task, cands);
  return ask(g, {
    kind: 'target',
    player: ctx.ctl,
    options: cands,
    min,
    max,
    optional,
    prompt: { key: 'search', params: { to: task.to, min, max } },
    src: ctx.src,
    task,
    reveal: true
  });
}

/** Selector filters only (no zone, side or count) against one card. */
function matchesFilter(g, id, filt) {
  return matches(g, id, filt, zoneOf(g.s, id));
}

ANSWERS.searchAnswer = (g, task, picks) => searchMove(g, task, picks);

function searchMove(g, task, ids) {
  const s = g.s;
  record(g, ctxOf(task), ids, ids.length, true);
  if (!ids.length) return undefined;
  emit(g, 'reveal', { to: 'all', cards: ids.slice(), defs: ids.map((c) => s.cards[c].def) });
  if (task.to === 'battle') return putIntoBattle(g, ids, task);
  const [to, where] = MOVE_TO[task.to];
  for (const id of ids) {
    const moved = moveCard(g, id, to, where, { ctl: task.ctl, src: task.src });
    if (task.tapped && to === 'mana') {
      for (const card of moved) {
        if (s.cards[card].tapped) continue;
        s.cards[card].tapped = true;
        emit(g, 'tap', { card });
      }
    }
  }
  return undefined;
}

function shuffleOp(g, node, ctx) {
  const s = g.s;
  const side = node.side || (node.sel && node.sel.side) || 'self';
  const p = side === 'opp' ? opp(ctx.ctl) : ctx.ctl;
  shuffle(s, s.players[p].deck);
  if (s.looking && s.looking.p === ctx.ctl) s.looking = null;
  emit(g, 'shuffle', { p });
}

/** Cards from a selector's zone that `put_into_battle` / `cast_free` may take. */
function filteredSelect(g, node, ctx, keep) {
  const sel = node.sel;
  const zone = SEL_ZONES[sel.zone || 'hand'];
  const s = g.s;
  let cands;
  if (sel.ref) cands = candidates(g, sel, ctx);
  else if (zone === 'deck') {
    const p = (sel.side || 'self') === 'opp' ? opp(ctx.ctl) : ctx.ctl;
    const n = sel.count === 'all' ? s.players[p].deck.length : (sel.count || sel.upTo || 1);
    const top = s.looking && s.looking.p === ctx.ctl ? s.looking.cards : s.players[p].deck.slice(0, n);
    const filt = Object.assign({}, sel, { side: undefined, zone: undefined, count: undefined, upTo: undefined, chooser: undefined });
    cands = top.filter((id) => s.players[p].deck.includes(id) && matchesFilter(g, id, filt));
  } else {
    cands = candidates(g, Object.assign({}, sel, { zone: sel.zone || 'hand' }), ctx);
  }
  return cands.filter((id) => keep(defOf(g, id)));
}

function selectFrom(g, node, ctx, cands, answer) {
  const sel = node.sel;
  let min;
  let max;
  if (sel.count === 'all') return answer(cands);
  if (sel.upTo !== undefined) {
    max = Math.min(sel.upTo === 'all' ? cands.length : sel.upTo, cands.length);
    min = 0;
  } else {
    max = Math.min(sel.count === undefined ? 1 : sel.count, cands.length);
    min = node.may ? 0 : max;
    if (!node.may && cands.length <= max) return answer(cands);
  }
  if (max <= 0) return undefined;
  if (sel.chooser === 'random') return answer(sample(g.s, cands, max));
  return null; // the caller asks
}

function putIntoBattleOp(g, node, ctx) {
  node = withCounts(g, node, ctx);
  if (node.none) return;
  const cands = filteredSelect(g, node, ctx, (d) => (isCreatureType(d) && (!isEvolutionDef(d) || node.allowEvolution)) || d.type === 'gear')
    .filter(id => !isEvolutionDef(defOf(g, id)) || ENTER.canPutEvolution(g, id));
  const task = { t: 'putAnswer', tapped: !!node.tapped, allowEvolution: !!node.allowEvolution, ctl: ctx.ctl, src: ctx.src, aid: ctx.aid };
  const done = selectFrom(g, node, ctx, cands, (ids) => putIntoBattle(g, ids, task));
  if (done !== null) return done;
  const sel = node.sel;
  const max = Math.min(sel.upTo !== undefined ? (sel.upTo === 'all' ? cands.length : sel.upTo) : (sel.count || 1), cands.length);
  const min = sel.upTo !== undefined || node.may ? 0 : max;
  return ask(g, {
    kind: 'target', player: sel.chooser === 'opp' ? opp(ctx.ctl) : ctx.ctl, options: cands, min, max, optional: min === 0,
    prompt: { key: 'putIntoBattle', params: { min, max } }, src: ctx.src, task,
    reveal: ['deck', 'hand'].includes(sel.zone || 'hand')
  });
}

ANSWERS.putAnswer = (g, task, picks) => putIntoBattle(g, picks, task);

/** Put creature cards into their owners' battle zones (not a summon): they enter with 召喚酔い and `enter` fires. */
function putIntoBattle(g, ids, task) {
  record(g, ctxOf(task), ids);
  pushFront(g, ids.map((id) => ({ t: 'putOne', id, tapped: !!task.tapped, allowEvolution: !!task.allowEvolution })).concat({ t: 'putBatchEnd', tasks: [] }));
}

TASKS.putOne = (g, task) => {
  const id = task.id;
  const z = zoneOf(g.s, id);
  const d = defOf(g, id);
  if (!z || z === 'battle' || z === 'gear') return;
  if (d.type === 'gear') {
    moveCard(g, id, 'gear');
    return;
  }
  if (!isCreatureType(d)) return;
  if (isEvolutionDef(d)) return task.allowEvolution ? ENTER.putEvolution(g, id, task.tapped) : undefined;
  ENTER.put(g, g.s.cards[id].owner, id, null, { put: true, batch: true });
  if (task.tapped) g.s.cards[id].tapped = true;
};
TASKS.putBatchEnd = (g, task) => {
  // Snapshot every simultaneous entry before resolving any of their effects.
  const tasks = task.tasks.flatMap((t) => {
    if (t.t === 'batchEnterSnapshot') return enterTriggerTasks(g, t.card);
    if (t.t === 'batchOtherSnapshot') return otherTriggers(g, rootOf(g.s, t.card), 'other_enter');
    return [t];
  });
  pushFront(g, tasks);
};

/** Hooks filled by play.js and combat.js (avoids an import cycle at load time). */
export const ENTER = { put: null, cast: null, breakShields: null, godLeave: null };

function castFreeOp(g, node, ctx) {
  const cands = filteredSelect(g, node, ctx, (d) => d.type === 'spell');
  const task = { t: 'castAnswer', ctl: ctx.ctl, src: ctx.src, aid: ctx.aid };
  const done = selectFrom(g, node, ctx, cands, (ids) => castFree(g, ids, task));
  if (done !== null) return done;
  const sel = node.sel;
  const max = Math.min(sel.upTo !== undefined ? (sel.upTo === 'all' ? cands.length : sel.upTo) : (sel.count || 1), cands.length);
  const min = sel.upTo !== undefined || node.may ? 0 : max;
  return ask(g, {
    kind: 'target', player: ctx.ctl, options: cands, min, max, optional: min === 0,
    prompt: { key: 'castFree', params: { min, max } }, src: ctx.src, task,
    reveal: ['deck', 'hand'].includes(sel.zone || 'hand')
  });
}

ANSWERS.castAnswer = (g, task, picks) => castFree(g, picks, task);

function castFree(g, ids, task) {
  const tasks = ids.map((id) => ({ t: 'castNow', p: task.ctl, card: id }));
  pushFront(g, tasks);
}

TASKS.castNow = (g, t) => {
  const z = zoneOf(g.s, t.card);
  if (!z || z === 'battle' || defOf(g, t.card).type !== 'spell') return undefined;
  return ENTER.cast(g, t.p, t.card);
};

function breakShieldOp(g, node, ctx) {
  const s = g.s;
  const d = node.side === 'self' ? ctx.ctl : opp(ctx.ctl);
  const shields = s.players[d].shields;
  if (!shields.length) return undefined;
  const n = node.n === 'all' ? shields.length : Math.min(node.n || 1, shields.length);
  const by = ctx.src && isCreatureType(defOf(g, ctx.src)) ? ctx.src : null;
  const chooser = by && g.s.cards[by].owner !== d && s.players[d].battle.some((id) => hasKw(g, id, 'choose_shield_break')) ? d : shieldChooser(g, ctx.ctl, d);
  if (n >= shields.length) return ENTER.breakShields(g, d, shields.slice(), by, ctx);
  return ask(g, {
    kind: 'breakShields',
    player: chooser,
    options: shields.slice(),
    min: n,
    max: n,
    prompt: { key: 'breakShields', params: { n } },
    src: ctx.src,
    task: { t: 'breakAnswer', p: d, by, cause: { ctl: ctx.ctl, src: ctx.src } }
  });
}

/** 「バトルの後」「攻撃の後」: run `do` when the current battle / attack ends. */
function delayedOp(g, node, ctx) {
  if (node.when === 'turn_end') {
    // The ability's scratch is cleared once its queue finishes. Retain the
    // chosen instances now; leaveBattle invalidates them if they leave play.
    const refs = g.s.scratch?.[ctx.aid]?.it.slice() || [];
    g.s.delayed.push({ turn: g.s.turn, ctl: ctx.ctl, src: ctx.src, refs, ab: { on: 'turn_end', do: clone(node.do) } });
    return;
  }
  const a = g.s.attack;
  if (!a) return;
  a.later.push({ when: node.when, node: clone(node.do), ctl: ctx.ctl, src: ctx.src, refs: g.s.scratch?.[ctx.aid]?.it.slice() || [] });
}

function extraTurnOp(g, node, ctx) {
  const s = g.s;
  s.extraTurns.unshift(ctx.ctl);
  for (const d of s.delayed) if (d.turn > s.turn) d.turn += 1;
  if (node.then) s.delayed.push({ turn: s.turn + 1, ctl: ctx.ctl, src: ctx.src, ab: clone(node.then) });
  emit(g, 'extraTurn', { p: ctx.ctl });
}

function endOp(g, node, ctx, win) {
  const target = node.side === 'opp' ? opp(ctx.ctl) : ctx.ctl;
  endGame(g, win ? target : opp(target), win ? 'effect_win' : 'effect_lose');
}

/** Internal expansion of a validated two-race L・ゲート keyword. */
function lGateReturn(g, node, ctx) {
  const options = candidates(g, { side: 'self', zone: 'grave', type: 'creature', anyOf: node.groups }, ctx);
  const valid = options.map((id) => [id]);
  const inGroup = (id, n) => matches(g, id, node.groups[n], 'grave');
  for (let i = 0; i < options.length; i++) {
    for (let j = i + 1; j < options.length; j++) {
      const a = options[i];
      const b = options[j];
      if ((inGroup(a, 0) && inGroup(b, 1)) || (inGroup(a, 1) && inGroup(b, 0))) valid.push([a, b]);
    }
  }
  if (!valid.length) return pushFront(g, destroyNow(g, ctx.src));
  const task = { t: 'lGateReturn', ctl: ctx.ctl, src: ctx.src, rid: ctx.src, aid: ctx.aid };
  if (options.length === 1) return ANSWERS.lGateReturn(g, task, options);
  return ask(g, {
    kind: 'target', player: ctx.ctl, options, min: 1, max: valid.some((v) => v.length === 2) ? 2 : 1,
    prompt: { key: 'target', params: { op: 'move', to: 'hand' } }, src: ctx.src, task, valid
  });
}

ANSWERS.lGateReturn = (g, task, picks) => {
  for (const id of picks) moveCard(g, id, 'hand');
  record(g, ctxOf(task), picks);
  return moveOut(g, task.src, 'deck', 'bottom');
};

ANSWERS.valueChoice = (g, task, picks) => {
  emit(g, 'valueChoice', { p: task.ctl, kind: task.kind, value: picks[0], card: task.src });
  pushFront(g, [{ t: 'op', node: bindChoice(task.node, picks[0]), ctl: task.ctl, src: task.src, aid: task.aid }]);
};

function chooseValue(g, node, ctx) {
  // Representative numeric options depend only on the public registry/board,
  // never on hidden hands. The action validator accepts every legal integer.
  let options = node.options;
  if (node.kind === 'number') {
    const values = node.max === undefined ? Object.values(g.reg.defs).map((d) => d.cost) : g.s.players.flatMap((p) => p.battle.map((id) => power(g, id)));
    options = [...new Set([0, ...values, node.max === undefined ? Math.max(0, ...values) + 1 : node.max])].filter((n) => Number.isSafeInteger(n) && n >= 0 && (node.max === undefined || n <= node.max)).sort((a, b) => a - b);
  }
  ask(g, { kind: 'value', player: ctx.ctl, options, min: 1, max: 1, prompt: { key: 'chooseValue', params: { kind: node.kind } }, src: ctx.src,
    task: { t: 'valueChoice', node: node.do, kind: node.kind, ...ctx } });
  g.s.pending.valueType = node.kind;
  if (node.kind === 'number') { g.s.pending.minValue = 0; g.s.pending.maxValue = node.max ?? null; }
}

export const OP_HANDLERS = {
  choose_value: chooseValue,
  reveal_until: revealUntil,
  swap_hand_mana: swapHandMana,
  pay_mana_races(g, node, ctx) {
    const valid = replacementPayments(g, ctx.src, node, ctx.ctl);
    if (!valid.length) return;
    ask(g, { kind: 'target', player: ctx.ctl, options: [...new Set(valid.flat())], min: 2, max: 2, valid,
      prompt: { key: 'replacementManaPayment', params: { n: 2 } }, src: ctx.src,
      task: { t: 'manaRacesOp', ctx } });
  },
  stay() {},
  shield_peek: selectThen,
  shield_reveal: selectThen,
  shield_cast: selectThen,
  force_block: selectThen,
  watch(g, node, ctx) {
    g.s.watchers ||= [];
    g.s.watchers.push({ src: ctx.src, ctl: ctx.ctl, turn: g.s.turn, ab: clone(node.ability) });
  },
  redraw_hand: redrawHandOp,
  _l_gate_return: lGateReturn,
  draw: drawOp,
  discard_random(g, node, ctx) {
    const p = node.side === 'self' ? ctx.ctl : opp(ctx.ctl);
    const hand = g.s.players[p].hand;
    for (const id of sample(g.s, hand, node.n === undefined ? 1 : resolveNum(g, node.n, ctx))) moveCard(g, id, 'grave', undefined, ctx);
  },
  tap: selectThen,
  untap: selectThen,
  destroy: selectThen,
  move: selectThen,
  move_evolution_top: selectThen,
  power: selectThen,
  discard: selectThen,
  grant: selectThen,
  grant_scope(g, node, ctx) {
    if (node.until === 'leave' && !inBattle(g.s, ctx.src)) return;
    g.s.until.push({ scope: clone(node.scope), grant: clone(node.ability), owner: ctx.ctl, src: ctx.src,
      expires: node.until, active: node.until !== 'next_opp_turn_end' });
  },
  deny: selectThen,
  look: (g, node, ctx) => lookOp(g, node, ctx, false),
  reveal: (g, node, ctx) => lookOp(g, node, ctx, true),
  choose: selectThen,
  search: searchOp,
  shuffle: shuffleOp,
  put_into_battle: putIntoBattleOp,
  cast_free: castFreeOp,
  break_shield: breakShieldOp,
  extra_turn: extraTurnOp,
  delayed: delayedOp,
  win: (g, node, ctx) => endOp(g, node, ctx, true),
  lose: (g, node, ctx) => endOp(g, node, ctx, false)
};

ANSWERS.manaRacesOp = (g, t, picks) => {
  record(g, t.ctx, picks);
  for (const id of picks) moveCard(g, id, 'grave', undefined, t.ctx);
};

// ------------------------------------------------------------- selector ops

/** The top cards of a deck that a deck selector takes (山札の上から n 枚). */
function deckTop(g, sel, ctx) {
  const s = g.s;
  const p = (sel.side || 'self') === 'opp' ? opp(ctx.ctl) : ctx.ctl;
  const deck = s.players[p].deck;
  const n = sel.count === 'all' ? deck.length : (sel.count || sel.upTo || 1);
  return deck.slice(0, n);
}

/** 「相手が…クリーチャーを選ぶ時、このクリーチャーを選ぶことはできない」: drop the opponent's untargetable creatures from a choice. */
function targetable(g, ids, ctx) {
  return ids.filter((id) => g.s.cards[id].owner === ctx.ctl || !inBattle(g.s, id) || !hasKw(g, id, 'untargetable'));
}

function selectThen(g, node, ctx) {
  node = withCounts(g, node, ctx);
  if (node.none) return undefined;
  const sel = node.sel;
  if (sel.ref && (sel.count === undefined || sel.count === 'all') && sel.upTo === undefined) return applyOp(g, node, ctx, candidates(g, sel, ctx));
  if ((sel.zone || 'battle') === 'deck' && !sel.self && !sel.ref) {
    const top = deckTop(g, sel, ctx);
    const filt = Object.assign({}, sel, { side: undefined, zone: undefined, count: undefined, upTo: undefined, chooser: undefined });
    return applyOp(g, node, ctx, top.filter((id) => matchesFilter(g, id, filt)));
  }
  const all = candidates(g, sel, ctx);
  if (sel.self || sel.count === 'all') return applyOp(g, node, ctx, all);
  const cands = targetable(g, all, ctx).filter((id) => sel.totalPowerMax === undefined || power(g, id, isAttacking(g, id)) <= sel.totalPowerMax);
  const random = sel.chooser === 'random';
  let min;
  let max;
  if (sel.upTo !== undefined) {
    max = Math.min(sel.upTo === 'all' ? cands.length : sel.upTo, cands.length);
    min = Math.min(sel.min || 0, max);
    if (max === 0) return undefined;
    if (random) return applyOp(g, node, ctx, sample(g.s, cands, max));
  } else {
    const n = sel.count === undefined ? 1 : sel.count;
    if (cands.length <= n) return applyOp(g, node, ctx, cands);
    if (random) return applyOp(g, node, ctx, sample(g.s, cands, n));
    min = n;
    max = n;
  }
  let chooser = sel.chooser === 'opp' ? opp(ctx.ctl) : ctx.ctl;
  if (sel.zone === 'shield' && sel.side !== 'any') chooser = shieldChooser(g, chooser, sel.side === 'opp' ? opp(ctx.ctl) : ctx.ctl);
  const zone = SEL_ZONES[sel.zone || 'battle'];
  const hiddenFromChooser = zone === 'deck' || (zone === 'hand' && cands.some((c) => g.s.cards[c].owner !== chooser));
  return ask(g, {
    kind: 'target',
    player: chooser,
    options: cands,
    min,
    max,
    prompt: { key: 'target', params: { op: node.op, to: node.to === undefined ? null : node.to, min, max } },
    src: ctx.src,
    task: { t: 'selAnswer', node, ctl: ctx.ctl, src: ctx.src, aid: ctx.aid },
    reveal: hiddenFromChooser && !sel.blind
  });
}

/**
 * シールド・プラス: put cards face down under one of the controller's shields
 * (the bundle counts as one shield). With no shield, nothing happens.
 */
function shieldStack(g, ctx, ids) {
  const shields = g.s.players[ctx.ctl].shields;
  if (!ids.length || !shields.length) return undefined;
  if (shields.length === 1) return stackUnder(g, shields[0], ids);
  return ask(g, {
    kind: 'target',
    player: ctx.ctl,
    options: shields.slice(),
    min: 1,
    max: 1,
    prompt: { key: 'shieldStack', params: { n: ids.length } },
    src: ctx.src,
    task: { t: 'stackAnswer', cards: ids.slice() }
  });
}

ANSWERS.stackAnswer = (g, task, picks) => stackUnder(g, picks[0], task.cards);

function stackUnder(g, shield, ids) {
  const s = g.s;
  for (const id of ids) {
    const z = zoneOf(s, id);
    if (!z || z === 'battle' || s.cards[id].owner !== s.cards[shield].owner) continue;
    if (z === 'gear') continue;
    detach(s, id, z);
    s.cards[id].tapped = false;
    s.cards[shield].under.push(id);
    emit(g, 'move', { card: id, from: z, to: 'shield_stack' });
  }
}

/** Apply a selector op to the chosen cards (cards that left the selected zone meanwhile are skipped). */
export function applyOp(g, node, ctx, picks) {
  const s = g.s;
  const zone = SEL_ZONES[(node.sel && node.sel.zone) || 'battle'];
  const want = (node.sel && node.sel.zone) === 'under' ? 'under' : zone;
  const wants = Array.isArray(node.sel?.zone) ? node.sel.zone.map((z) => SEL_ZONES[z]) : [want];
  const ids = [...new Set(picks)].filter((id) => {
    const z = zoneOf(s, id);
    return wants.includes(z) || (wants.includes('battle') && z === 'gear') || (node.sel && node.sel.ref !== undefined);
  });
  if (!ctx.shieldChoiceAdjusted && node.sel?.zone === 'shield' && node.sel.side === 'any'
    && ENTER.adjustShieldPicks(g, node, ctx, ids)) return;
  if (node.op === 'move' && node.order === 'choose' && ids.length > 1) {
    return ask(g, {
      kind: 'target', player: ctx.ctl, options: ids, min: ids.length, max: ids.length,
      prompt: { key: 'bottomOrder', params: { to: node.to } }, src: ctx.src,
      task: { t: 'orderedMove', ordered: true, node: { ...node, order: undefined }, ctx }
    });
  }
  record(g, ctx, ids);
  switch (node.op) {
    case 'shield_reveal':
    case 'shield_peek':
      ENTER.revealShield(g, ids, ctx.ctl, node.op === 'shield_reveal');
      break;
    case 'shield_cast':
      ENTER.shieldCastSelected(g, ids, ctx);
      break;
    case 'force_block':
      if (ids.length && inBattle(s, ctx.src)) s.until.push({ iid: ctx.src, forceBlock: ids[0], expires: 'turn_end' });
      break;
    case 'choose':
      if (node.save && s.scratch?.[ctx.aid]) {
        const scr = s.scratch[ctx.aid];
        (scr.saved ||= {})[node.save] = ids.slice();
      }
      break;
    case 'tap':
      for (const id of ids) {
        if (s.cards[id].owner !== ctx.ctl && inBattle(s, id) && hasKw(g, id, 'cannot_be_tapped_by_opp')) continue;
        if (s.cards[id].tapped) continue;
        s.cards[id].tapped = true;
        emit(g, 'tap', { card: id });
      }
      break;
    case 'untap':
      for (const id of ids) {
        if (!s.cards[id].tapped) continue;
        s.cards[id].tapped = false;
        removeFrom(s.players[s.cards[id].owner].pool, id);
        emit(g, 'untap', { card: id });
      }
      break;
    case 'destroy': {
      const gears = ids.filter((id) => zoneOf(s, id) === 'gear');
      for (const id of gears) moveCard(g, id, 'grave');
      destroy(g, ids.filter((id) => inBattle(s, id)));
      break;
    }
    case 'move_evolution_top': {
      for (const id of ids) if (inBattle(s, id) && isEvolutionDef(defOf(g, id))) moveOut(g, id, node.to, undefined, ctx, true);
      break;
    }
    case 'move': {
      if (node.to === 'shield_stack') {
        shieldStack(g, ctx, ids);
        break;
      }
      const [to, where] = MOVE_TO[node.to];
      if (to === 'hand' && !node.noTrigger && ENTER.shieldToHand) {
        const shields = ids.filter((id) => zoneOf(s, id) === 'shields');
        if (shields.length) {
          for (const id of ids.filter((x) => !shields.includes(x))) moveOut(g, id, to, where, ctx);
          for (const p of [s.active, opp(s.active)].reverse()) {
            const own = shields.filter((id) => s.cards[id].owner === p);
            if (own.length) ENTER.shieldToHand(g, p, own);
          }
          break;
        }
      }
      const replacements = to === 'grave' ? new Map(ids.filter((id) => inBattle(s, id)).map((id) => [id, liveReplacements(g, id, ['self_leave'])])) : new Map();
      for (const id of node.to === 'deck_top' ? ids.slice().reverse() : ids) {
        moveOut(g, id, to, where, ctx, false, replacements.get(id));
        if (node.tapped && zoneOf(s, id) === 'mana') setTapped(g, id, true);
      }
      break;
    }
    case 'discard':
      for (const id of ids) moveCard(g, id, 'grave', undefined, ctx);
      break;
    case 'power':
      for (const id of ids) {
        if (!inBattle(s, id)) continue;
        const u = { iid: id, power: node.n * (node.per ? countSel(g, node.per, ctx) : 1), expires: node.until || 'leave' };
        s.until.push(u);
      }
      break;
    case 'grant': {
      let ab = grantedOf(node);
      if (node.per) ab = Object.assign({}, ab, { n: ab.n * countSel(g, node.per, ctx) });
      for (const id of ids) {
        if (!inBattle(s, id)) continue;
        const u = { iid: id, grant: clone(ab), expires: node.until === 'next_turn' ? 'next_turn' : (node.until || 'turn_end') };
        if (node.until === 'next_turn' || node.until === 'next_opp_turn_end') u.owner = ctx.ctl;
        if (node.until === 'next_opp_turn_end') u.active = false;
        s.until.push(u);
      }
      break;
    }
    case 'deny':
      for (const id of ids) if (inBattle(s, id)) s.until.push({ iid: id, deny: node.action, expires: node.until || 'turn_end' });
      break;
    default:
      emit(g, 'unsupported', { card: ctx.src, ability: clone(node) });
  }
}

ANSWERS.orderedMove = (g, task, picks) => applyOp(g, task.node, task.ctx, picks);

// Nonbattle movement events keep the effect controller separate from card ownership.
MOVE_HOOKS.after = (g, iid, from, to, cause) => {
  for (const scr of Object.values(g.s.scratch || {})) {
    if (scr.it.includes(iid)) {
      (scr.moved ||= {})[iid] ||= [];
      if (!scr.moved[iid].includes(to)) scr.moved[iid].push(to);
    }
  }
  if (to !== 'grave') return;
  const owner = g.s.cards[iid].owner;
  const tasks = [];
  if (from === 'hand') tasks.push(...triggerTasks(g, iid, 'hand_to_grave'));
  if (from === 'mana' && cause && cause.ctl === opp(owner)) {
    tasks.push(...sideTriggers(g, owner, 'own_mana_destroyed_by_opp').map((t) => ({ ...t, eventCards: [iid] })));
  }
  pushFront(g, tasks);
};
