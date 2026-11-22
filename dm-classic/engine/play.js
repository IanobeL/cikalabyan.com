// Playing cards: charge, summon (every evolution kind), cast, and the free
// plays (S・トリガー, ニンジャ・ストライク, G・ゼロ, effects). Cross gear and
// castles are in gear.js.

import { allOfTotal, EVO_KINDS, srcProblem } from './compile.js';
import { condHolds } from './conditions.js';
import { emit } from './events.js';
import { ANSWERS, ENTER, TASKS, ask, enterTriggerTasks, otherTriggers, observedTriggers, pushFront, reportUnsupported, sideTriggers, triggerTasks } from './effects.js';
import { resolvePayment, spend } from './mana.js';
import { eraCastTasks, eraEnterTasks, prepareEraPlay } from './era.js';
import { anyOf, countSel } from './select.js';
import { castBarred, characteristics, effective, hasKw, playCost, replacesOf } from './statics.js';
import { GOD, askLink } from './gods.js';
import {
  defOf, detach, fail, godMembers, isCreatureType, isEvolutionDef, needInHand, needMain, needNoPending, opp, place, moveCard, removeFrom, setPhase, zoneOf
} from './state.js';

export { EVO_KINDS, srcProblem };

const SRC_ZONE = { battle: 'battle', mana: 'mana', hand: 'hand', grave: 'grave', gear: 'gear' };

/** Does card `iid` satisfy an evolution source condition? All given keys must hold. */
export function srcMatches(g, src, iid) {
  const def = zoneOf(g.s, iid) === 'battle' ? characteristics(g, iid) : defOf(g, iid);
  // 「どんな種族の進化クリーチャーを、このクリーチャーの上に置いてもよい」
  if (src.evolution === undefined && zoneOf(g.s, iid) === 'battle' && hasKw(g, iid, 'any_evolution_base')) return true;
  if (src.race !== undefined && !anyOf(src.race, (r) => def.races.includes(r))) return false;
  if (src.raceFamily !== undefined && !def.races.some((r) => g.reg.families[src.raceFamily].has(r))) return false;
  if (src.family !== undefined && !def.races.some((r) => g.reg.families[src.family].has(r))) return false;
  if (src.civ !== undefined && !anyOf(src.civ, (c) => def.civs.includes(c))) return false;
  if (src.multicolor && def.civs.length < 2) return false;
  if (src.has !== undefined && !(zoneOf(g.s, iid) === 'battle' ? hasKw(g, iid, src.has) : def.kw[src.has])) return false;
  if (src.evolution !== undefined && isEvolutionDef(def) !== src.evolution) return false;
  if (src.ids !== undefined && !(def.ids || [def.id]).some((id) => src.ids.includes(id))) return false;
  if (src.anyOf !== undefined && !src.anyOf.some((sub) => srcMatches(g, sub, iid))) return false;
  if (src.allOf !== undefined && !src.allOf.some((sub) => srcMatches(g, sub, iid))) return false;
  return true;
}

/** Cards of player p that may be evolution sources for `def` (iid = the evolution card itself). */
export function evoCandidates(g, p, def, iid) {
  const ev = def.evo;
  if (!ev || ev.from === 'deck') return [];
  const pl = g.s.players[p];
  const zone = SRC_ZONE[ev.from];
  const wantGear = ev.from === 'gear';
  return pl[zone].filter((c) => {
    if (c === iid) return false;
    const d = defOf(g, c);
    if (wantGear ? d.type !== 'gear' && d.type !== 'evolution_gear' : !isCreatureType(d)) return false;
    return srcMatches(g, ev.src, c);
  });
}

/** allOf: can the chosen cards be split so each part gets its count? (small backtracking) */
function allOfFits(g, src, ids) {
  const need = src.allOf.map((sub) => (sub.count === undefined ? 1 : sub.count));
  const rec = (i) => {
    if (i === ids.length) return need.every((n) => n === 0);
    for (let k = 0; k < src.allOf.length; k++) {
      if (need[k] > 0 && srcMatches(g, src.allOf[k], ids[i])) {
        need[k]--;
        if (rec(i + 1)) return true;
        need[k]++;
      }
    }
    return false;
  };
  return ids.length === allOfTotal(src) && rec(0);
}

/** Is `ids` a valid set of sources for `def` from player p? */
export function validSources(g, p, def, ids, iid) {
  const ev = def.evo;
  if (!Array.isArray(ids) || ids.length < ev.count.min || ids.length > ev.count.max) return false;
  if (new Set(ids).size !== ids.length) return false;
  const cands = evoCandidates(g, p, def, iid);
  if (!ids.every((x) => cands.includes(x))) return false;
  if (ev.src.allOf && !allOfFits(g, ev.src, ids)) return false;
  return true;
}

/** Reject an explicit source list with the most specific reason. */
function checkSources(g, p, def, evo, iid) {
  const { min, max } = def.evo.count;
  const need = min === max ? 'exactly ' + min : (max === Infinity ? min + ' or more' : 'between ' + min + ' and ' + max);
  if (!Array.isArray(evo) || evo.length < min || evo.length > max) fail('evolution needs ' + need + ' source creature(s)');
  if (new Set(evo).size !== evo.length) fail('same evolution source twice');
  const cands = evoCandidates(g, p, def, iid);
  for (const x of evo) if (!cands.includes(x)) fail('not a valid evolution source: ' + x);
  if (!validSources(g, p, def, evo, iid)) fail('not a valid set of evolution sources');
}

/** Every valid source set (up to `cap`), smallest sets first. */
export function sourceSets(g, p, def, iid, cap = 256) {
  const ev = def.evo;
  const cands = evoCandidates(g, p, def, iid);
  const out = [];
  const max = Math.min(ev.count.max, cands.length);
  const pick = [];
  const rec = (start, k) => {
    if (out.length >= cap) return;
    if (pick.length === k) {
      if (!ev.src.allOf || allOfFits(g, ev.src, pick)) out.push(pick.slice());
      return;
    }
    for (let i = start; i <= cands.length - (k - pick.length); i++) {
      pick.push(cands[i]);
      rec(i + 1, k);
      pick.pop();
      if (out.length >= cap) return;
    }
  };
  for (let k = ev.count.min; k <= max && out.length < cap; k++) rec(0, k);
  return out;
}

/** Can `def` (card `iid`) be put into the battle zone by player p right now (sources included)? */
export function canEnter(g, p, def, iid) {
  if (!isCreatureType(def) || def.evoError) return false;
  if (def.kw.summon_after_cast && g.s.castTurn[p] !== g.s.turn) return false;
  if (!isEvolutionDef(def)) return true;
  if (def.evo.from === 'deck') return g.s.players[p].deck.length > 0;
  return sourceSets(g, p, def, iid, 1).length > 0;
}

/** G・ゼロ: may `iid` be played for free by player p now? */
export function gZeroOk(g, p, iid) {
  const c = defOf(g, iid).kw.g_zero;
  return c !== undefined && condHolds(g, c, { ctl: p, src: iid });
}

/** Action `charge {card}` (503): once per turn, hand -> mana. */
export function actCharge(g, a) {
  const s = g.s;
  needNoPending(g);
  if (s.phase === 'untap') fail('untap your tapped cards first (501.1)');
  if (s.phase !== 'charge') fail('charge only in the charge step (503.1)');
  if (s.charged) fail('already charged mana this turn (503.2)');
  const p = s.active;
  needInHand(g, p, a.card);
  removeFrom(s.players[p].hand, a.card);
  place(g, a.card, 'mana');
  s.charged = true;
  emit(g, 'charge', { p, card: a.card, tapped: s.cards[a.card].tapped });
  setPhase(g, 'main');
}

/**
 * Put a creature into the battle zone (summon, S・トリガー, ninja, or an
 * effect). Evolution: the card goes on top of `sources` (from any zone),
 * takes the place of the first battle-zone source, keeps the tapped state
 * (tapped if any battle source is tapped), their `until` effects and their
 * cross gear (801.2). Triggers: シールド・フォース choice, `evolve` (on the
 * sources), `enter`, then the opponent's `opp_summon` for a summon.
 */
export function putCreature(g, p, iid, sources, opts = {}) {
  const s = g.s;
  const c = s.cards[iid];
  const pl = s.players[p];
  const from = zoneOf(s, iid);
  const evolutionTapped = sources && sources.length && s.players.some((side) => side.battle.some((id) => hasKw(g, id, 'evolutions_enter_tapped')));
  if (from) detach(s, iid, from);
  c.under = [];
  c.gears = [];
  c.tapped = false;
  c.enteredTurn = s.turn;
  const evo = sources && sources.length ? sources.slice() : null;
  if (evo) {
    const inPlay = evo.filter((x) => pl.battle.includes(x));
    const pos = inPlay.length ? Math.min(...inPlay.map((x) => pl.battle.indexOf(x))) : pl.battle.length;
    let tapped = false;
    for (const src of evo) {
      const sc = s.cards[src];
      const z = zoneOf(s, src);
      if (z === 'battle') {
        if (sc.tapped) tapped = true;
        for (const member of godMembers(s, src)) {
          c.under.push(...s.cards[member].under, member);
          s.cards[member].under = [];
          s.cards[member].tapped = false;
          delete s.cards[member].godRoot;
        }
        delete sc.god;
        c.gears.push(...sc.gears);
        sc.under = [];
        sc.gears = [];
        delete sc.force;
        removeFrom(pl.battle, src);
        for (const u of s.until) if (u.iid === src) u.iid = iid;
      } else {
        detach(s, src, z);
        sc.enteredTurn = s.turn;
        c.under.push(src);
      }
      sc.tapped = false;
    }
    c.tapped = tapped;
    if (evolutionTapped) c.tapped = true;
    pl.battle.splice(Math.min(pos, pl.battle.length), 0, iid);
  } else {
    pl.battle.push(iid);
  }
  if (hasKw(g, iid, 'silent_skill') && pl.battle.some((id) => hasKw(g, id, 'silent_enter_tapped'))) c.tapped = true;
  emit(g, 'summon', opts.put ? { p, card: iid, evo, put: true } : { p, card: iid, evo });
  reportUnsupported(g, iid);
  const continuation = { evo, opts };
  if (askLink(g, iid, continuation)) return;
  creatureEntered(g, iid, iid, continuation, false);
}

function creatureEntered(g, iid, root, { evo, opts }, linked) {
  const s = g.s, p = s.cards[iid].owner, pl = s.players[p];
  const tasks = [];
  const kw = defOf(g, iid).kw;
  if (kw.shield_force && pl.shields.length) tasks.push({ t: 'forceAsk', card: root });
  if (evo) for (const src of evo) tasks.push(...triggerTasks(g, src, 'evolve'));
  if (evo) tasks.push(...observedTriggers(g, root, 'creature_evolved'));
  // Only the physical entering card's own enter abilities trigger (804.1c).
  tasks.push(...(opts.batch ? [{ t: 'batchEnterSnapshot', card: iid }] : enterTriggerTasks(g, iid)));
  tasks.push(...eraEnterTasks(g, p, iid, opts));
  tasks.push(...(opts.batch ? [{ t: 'batchOtherSnapshot', card: iid }] : otherTriggers(g, root, 'other_enter')));
  if (linked) tasks.push(...triggerTasks(g, root, 'link'));
  if (kw.lost_prism) tasks.push({ t: 'lostPrism', p, card: iid });
  if (kw.samurai_generate) tasks.push({ t: 'samuraiGenerate', p, card: iid });
  if (opts.summon) tasks.push(...sideTriggers(g, opp(p), 'opp_summon'), ...sideTriggers(g, opp(p), 'opp_play'));
  if (opts.summon) tasks.push(...observedTriggers(g, iid, 'creature_summoned'));
  const batch = opts.batch && s.queue.find((t) => t.t === 'putBatchEnd');
  if (batch) batch.tasks.push(...tasks);
  else pushFront(g, tasks);
}
GOD.entered = creatureEntered;

ENTER.put = putCreature;
// Explicit effect-entry support; this is not a summon and does not check
// summon-only prerequisites or fire opposing summon watchers.
ENTER.canPutEvolution = (g, id) => {
  const def = defOf(g, id), p = g.s.cards[id].owner;
  if (def.evoError || !def.evo) return false;
  return def.evo.from === 'deck' ? g.s.players[p].deck.length > 0 : sourceSets(g, p, def, id, 1).length > 0;
};
ENTER.putEvolution = (g, id, tapped) => {
  const def = defOf(g, id), p = g.s.cards[id].owner;
  if (!ENTER.canPutEvolution(g, id)) return;
  if (def.evo.from === 'deck') return deckEvolve(g, p, id, { put: true, batch: true, summon: false });
  const sets = sourceSets(g, p, def, id);
  if (sets.length === 1) return finishEffectEvolution(g, id, sets[0], tapped);
  const sizes = sets.map(s => s.length);
  ask(g, { kind: 'evolveSource', player: p, options: [...new Set(sets.flat())], min: Math.min(...sizes), max: Math.max(...sizes),
    valid: sets, prompt: { key: 'evolveSource', params: { n: Math.min(...sizes), max: Math.max(...sizes) } }, src: id,
    task: { t: 'effectEvolution', card: id, tapped: !!tapped } });
};
function finishEffectEvolution(g, card, sources, tapped) {
  putCreature(g, g.s.cards[card].owner, card, sources, { put: true, batch: true });
  if (tapped) g.s.cards[card].tapped = true;
}
ANSWERS.effectEvolution = (g, task, picks) => finishEffectEvolution(g, task.card, picks, task.tapped);

// ロスト・プリズム: on enter, you may reveal your deck top; a multicolor card goes to your hand.
TASKS.lostPrism = (g, t) => {
  if (!g.s.players[t.p].deck.length) return undefined;
  return ask(g, {
    kind: 'yesNo', player: t.p, options: ['yes', 'no'], min: 1, max: 1,
    prompt: { key: 'lostPrism', params: {} }, src: t.card, task: { t: 'lostPrismAnswer', p: t.p }
  });
};

ANSWERS.lostPrismAnswer = (g, task, picks) => {
  const s = g.s;
  const top = s.players[task.p].deck[0];
  if (picks[0] !== 'yes' || top === undefined) return undefined;
  emit(g, 'reveal', { to: 'all', cards: [top], defs: [s.cards[top].def] });
  if (defOf(g, top).civs.length > 1) {
    s.players[task.p].deck.shift();
    place(g, top, 'hand');
    emit(g, 'move', { card: top, from: 'deck', to: 'hand' });
  }
  return undefined;
};

// 侍流ジェネレート: on enter, you may generate a cross gear from your hand for free.
TASKS.samuraiGenerate = (g, t) => {
  const s = g.s;
  const gears = s.players[t.p].hand.filter((c) => defOf(g, c).type === 'gear');
  if (!gears.length) return undefined;
  return ask(g, {
    kind: 'target', player: t.p, options: gears, min: 0, max: 1, optional: true,
    prompt: { key: 'samuraiGenerate', params: {} }, src: t.card, task: { t: 'samuraiAnswer', p: t.p }, reveal: false
  });
};

ANSWERS.samuraiAnswer = (g, task, picks) => {
  if (!picks.length) return undefined;
  const s = g.s;
  const c = s.cards[picks[0]];
  removeFrom(s.players[task.p].hand, picks[0]);
  c.under = [];
  c.gears = [];
  c.tapped = false;
  c.enteredTurn = s.turn;
  s.players[task.p].gear.push(picks[0]);
  emit(g, 'generate', { p: task.p, card: picks[0], evo: null, free: true });
  return undefined;
};

// シールド・フォース: choose one of your shields (optional).
TASKS.forceAsk = (g, t) => {
  const s = g.s;
  const c = s.cards[t.card];
  if (!c || zoneOf(s, t.card) !== 'battle') return undefined;
  const shields = s.players[c.owner].shields.slice();
  if (!shields.length) return undefined;
  return ask(g, {
    kind: 'target',
    player: c.owner,
    options: shields,
    min: 0,
    max: 1,
    optional: true,
    prompt: { key: 'shieldForce', params: {} },
    src: t.card,
    task: { t: 'forceAnswer', card: t.card }
  });
};

ANSWERS.forceAnswer = (g, task, picks) => {
  if (picks.length && zoneOf(g.s, task.card) === 'battle') {
    g.s.cards[task.card].force = picks[0];
    emit(g, 'shieldForce', { card: task.card, shield: picks[0] });
  }
};

/**
 * Cast a spell (from hand, a shield, or by an effect): it goes to the
 * graveyard and its `cast` abilities resolve; then ナイト・マジック may repeat
 * them, チャージャー puts it into mana, and the opponent's `opp_cast` fire.
 */
export function castSpell(g, p, iid, opts = {}) {
  if (opts.eraPaid === undefined && prepareEraPlay(g, p, iid, [], { t: 'eraFreeCast', p, card: iid, opts })) return;
  const s = g.s;
  const z = zoneOf(s, iid);
  if (z) detach(s, iid, z);
  place(g, iid, 'grave');
  s.castTurn[p] = s.turn;
  emit(g, 'cast', { p, card: iid });
  reportUnsupported(g, iid);
  const def = defOf(g, iid);
  const tasks = triggerTasks(g, iid, 'cast').map((task) => ({ ...task, ctl: p }));
  if (def.kw.cast_cost) tasks.unshift({ t: 'op', node: def.kw.cast_cost, ctl: p, src: iid });
  tasks.push(...eraCastTasks(g, p, iid, opts));
  if (def.kw.night_magic) tasks.push({ t: 'nightMagic', p, card: iid });
  if (opts.shieldTrigger) tasks.push({ t: 'shieldSpellEnd', card: iid, p, charger: !!def.kw.charger });
  else if (def.kw.charger) tasks.push({ t: 'charger', card: iid });
  // サイクロン: a creature was summoned just before this spell → it returns to hand instead.
  if (opts.cyclone) tasks.push({ t: 'cyclone', card: iid });
  tasks.push(...sideTriggers(g, opp(p), 'opp_cast'), ...sideTriggers(g, opp(p), 'opp_play'));
  tasks.push(...sideTriggers(g, p, 'any_cast', (ab) => ab.who !== 'opp'));
  tasks.push(...sideTriggers(g, opp(p), 'any_cast', (ab) => ab.who === 'opp' || ab.who === 'any'));
  pushFront(g, tasks);
}

ENTER.cast = castSpell;
TASKS.eraFreeCast = (g, t) => castSpell(g, t.p, t.card, Object.assign({}, t.opts, { eraPaid: t.eraPaid }));

// ナイト・マジック: with a Knight of yours in the battle zone, the spell's abilities may resolve once more.
TASKS.nightMagic = (g, t) => {
  if (!countSel(g, { zone: 'battle', side: 'self', raceFamily: 'knight' }, { ctl: t.p, src: t.card })) return undefined;
  return ask(g, {
    kind: 'yesNo',
    player: t.p,
    options: ['yes', 'no'],
    min: 1,
    max: 1,
    prompt: { key: 'nightMagic', params: {} },
    src: t.card,
    task: { t: 'nightAnswer', p: t.p, card: t.card }
  });
};

ANSWERS.nightAnswer = (g, task, picks) => {
  if (picks[0] === 'yes') pushFront(g, triggerTasks(g, task.card, 'cast').map((x) => Object.assign(x, { ctl: task.p })));
};

// チャージャー: after resolving, the spell goes to mana instead of the graveyard.
TASKS.charger = (g, t) => {
  const s = g.s;
  if (zoneOf(s, t.card) !== 'grave') return;
  removeFrom(s.players[s.cards[t.card].owner].grave, t.card);
  place(g, t.card, 'mana');
  emit(g, 'move', { card: t.card, from: 'grave', to: 'mana' });
};

/** Summon for free (S・トリガー, ニンジャ・ストライク, effects): asks for evolution sources when there is a choice. */
export function freeSummon(g, p, iid, fromShield) {
  const def = defOf(g, iid);
  if (!canEnter(g, p, def, iid)) return undefined;
  if (!isEvolutionDef(def)) return completeFreeSummon(g, p, iid, null);
  if (def.evo.from === 'deck') return completeDeckSummon(g, p, iid, [], true);
  const sets = sourceSets(g, p, def, iid);
  if (!sets.length) return undefined;
  if (sets.length === 1) return completeFreeSummon(g, p, iid, sets[0]);
  return askSources(g, p, iid, sets, { pay: [], free: true, fromShield, optional: false });
}

function askSources(g, p, iid, sets, { pay, free, fromShield, optional }) {
  const options = [...new Set(sets.flat())];
  const sizes = sets.map((x) => x.length);
  return ask(g, {
    kind: 'evolveSource',
    player: p,
    options,
    min: Math.min(...sizes),
    max: Math.max(...sizes),
    optional,
    prompt: { key: 'evolveSource', params: { n: Math.min(...sizes), max: Math.max(...sizes) } },
    src: iid,
    task: { t: 'evoAnswer', p, card: iid, pay, free, fromShield },
    valid: sets
  });
}

ANSWERS.evoAnswer = (g, task, picks) => {
  if (!picks.length) return undefined; // cancelled
  if (task.free) return completeFreeSummon(g, task.p, task.card, picks);
  return completeSummon(g, task.p, task.card, task.pay, picks);
};

/** デッキ進化: reveal the deck top; a creature becomes the source, anything else sends this card back to hand. */
function deckEvolve(g, p, iid, opts = {}) {
  const s = g.s;
  const top = s.players[p].deck[0];
  if (top === undefined) return undefined;
  emit(g, 'reveal', { to: 'all', cards: [top], defs: [s.cards[top].def] });
  if (isCreatureType(defOf(g, top))) return putCreature(g, p, iid, [top], Object.assign({ summon: true }, opts));
  if (zoneOf(s, iid) !== 'hand') {
    detach(s, iid, zoneOf(s, iid));
    place(g, iid, 'hand');
  }
  return emit(g, 'evolveFailed', { p, card: iid });
}

function completeSummon(g, p, iid, pay, sources, eraPaid = null) {
  if (eraPaid === null && prepareEraPlay(g, p, iid, pay, { t: 'eraSummonComplete', p, card: iid, pay, sources })) return;
  spend(g, p, pay);
  g.s.lastPlay = 'summon';
  putCreature(g, p, iid, sources, { summon: true, pay, eraPaid: eraPaid || [] });
}

TASKS.eraSummonComplete = (g, t) => completeSummon(g, t.p, t.card, t.pay, t.sources, t.eraPaid);

function completeFreeSummon(g, p, iid, sources, eraPaid = null) {
  if (defOf(g, iid).kw.summon_after_cast && g.s.castTurn[p] !== g.s.turn) return undefined;
  if (eraPaid === null && prepareEraPlay(g, p, iid, [], { t: 'eraFreeSummon', p, card: iid, sources })) return;
  putCreature(g, p, iid, sources, { summon: true, pay: [], eraPaid: eraPaid || [] });
}

TASKS.eraFreeSummon = (g, t) => completeFreeSummon(g, t.p, t.card, t.sources, t.eraPaid);

function completeDeckSummon(g, p, iid, pay, free = false, eraPaid = null) {
  if (eraPaid === null && prepareEraPlay(g, p, iid, pay, { t: 'eraDeckSummon', p, card: iid, pay, free })) return;
  spend(g, p, pay);
  if (!free) g.s.lastPlay = 'summon';
  return deckEvolve(g, p, iid, { pay, eraPaid: eraPaid || [] });
}

TASKS.eraDeckSummon = (g, t) => completeDeckSummon(g, t.p, t.card, t.pay, t.free, t.eraPaid);
/**
 * Action `summon {card, evo?, pay?, free?}` (504). `free: true` uses G・ゼロ.
 * Evolution sources: `evo` lists them; without it the engine takes the only
 * valid set or asks (evolveSource). ソウルシフト makes the cost depend on the
 * sources, so it needs `evo` when the sources are ambiguous.
 */
export function actSummon(g, a) {
  needMain(g);
  const s = g.s;
  const p = s.active;
  needInHand(g, p, a.card);
  const def = defOf(g, a.card);
  if (!isCreatureType(def)) fail('not a creature');
  if (def.kw.summon_after_cast && s.castTurn[p] !== s.turn) fail('this creature can only be summoned in a turn you cast a spell');
  if (def.evoError) fail('unsupported evolution source: this card cannot be summoned yet (' + def.evoError + ')');
  const free = a.free === true;
  if (a.free !== undefined && typeof a.free !== 'boolean') fail('free must be true or false');
  if (free && !gZeroOk(g, p, a.card)) fail('G・ゼロ condition not met');
  const evolution = isEvolutionDef(def);
  if (!evolution && a.evo !== undefined && a.evo !== null) fail('not an evolution creature');
  if (!evolution) return completeSummon(g, p, a.card, resolvePayment(g, p, def, a.pay, playCost(g, p, a.card, { free })), null);
  if (def.evo.from === 'deck') {
    if (a.evo !== undefined && a.evo !== null) fail('デッキ進化 takes its source from the deck top');
    if (!s.players[p].deck.length) fail('no deck to evolve from');
    const pay = resolvePayment(g, p, def, a.pay, playCost(g, p, a.card, { free }));
    return completeDeckSummon(g, p, a.card, pay);
  }
  if (a.evo !== undefined && a.evo !== null) {
    checkSources(g, p, def, a.evo, a.card);
    const pay = resolvePayment(g, p, def, a.pay, playCost(g, p, a.card, { free, evo: a.evo }));
    return completeSummon(g, p, a.card, pay, a.evo.slice());
  }
  const sets = sourceSets(g, p, def, a.card);
  if (!sets.length) fail('no valid evolution source (needs ' + def.evo.count.min + ')');
  if (sets.length === 1) {
    const pay = resolvePayment(g, p, def, a.pay, playCost(g, p, a.card, { free, evo: sets[0] }));
    return completeSummon(g, p, a.card, pay, sets[0]);
  }
  if (def.kw.soul_shift && !free) fail('ソウルシフト: name the evolution sources (evo)');
  const pay = resolvePayment(g, p, def, a.pay, playCost(g, p, a.card, { free }));
  // choosing nothing cancels the summon; nothing is paid
  return askSources(g, p, a.card, sets, { pay, free: false, fromShield: false, optional: true });
}

/** Action `cast {card, pay?, free?}` (504). `free: true` uses G・ゼロ. */
export function actCast(g, a) {
  needMain(g);
  const s = g.s;
  const p = s.active;
  needInHand(g, p, a.card);
  const def = defOf(g, a.card);
  if (def.type !== 'spell') fail('not a spell');
  if (castBarred(g, def, g.s.active, a.card)) fail('this spell cannot be cast now');
  const free = a.free === true;
  if (a.free !== undefined && typeof a.free !== 'boolean') fail('free must be true or false');
  if (free && !gZeroOk(g, p, a.card)) fail('G・ゼロ condition not met');
  const pay = resolvePayment(g, p, def, a.pay, playCost(g, p, a.card, { free }));
  return completeCast(g, p, a.card, pay);
}

function completeCast(g, p, iid, pay, eraPaid = null) {
  if (eraPaid === null && prepareEraPlay(g, p, iid, pay, { t: 'eraCastComplete', p, card: iid, pay })) return;
  const s = g.s, def = defOf(g, iid);
  spend(g, p, pay);
  const cyclone = def.kw.cyclone && s.lastPlay === 'summon';
  s.lastPlay = 'cast';
  castSpell(g, p, iid, { cyclone, eraPaid: eraPaid || [] });
}

TASKS.eraCastComplete = (g, t) => completeCast(g, t.p, t.card, t.pay, t.eraPaid);
TASKS.cyclone = (g, t) => {
  const s = g.s;
  if (zoneOf(s, t.card) !== 'grave') return;
  removeFrom(s.players[s.cards[t.card].owner].grave, t.card);
  place(g, t.card, 'hand');
  emit(g, 'move', { card: t.card, from: 'grave', to: 'hand' });
};

/** Cost of every summon variant for legalActions: [{ evo?, cost }]. */
export function summonVariants(g, p, iid) {
  const def = defOf(g, iid);
  if (!isEvolutionDef(def)) return [{ evo: null }];
  if (def.evo.from === 'deck') return g.s.players[p].deck.length ? [{ evo: null }] : [];
  return sourceSets(g, p, def, iid).map((evo) => ({ evo }));
}

export { EVO_KINDS as EVOLUTION_KINDS };

// 609.1/609.8a: external replacement must exist at spell end; its own Charger wins.
TASKS.shieldSpellEnd = (g, t) => {
  if (zoneOf(g.s, t.card) !== 'grave') return;
  if (t.charger) return TASKS.charger(g, t);
  const returns = g.s.players[t.p].battle.some((id) => replacesOf(g, id).some((r) => r.replace === 'shield_trigger_spell_end'));
  if (returns) moveCard(g, t.card, 'hand');
};
