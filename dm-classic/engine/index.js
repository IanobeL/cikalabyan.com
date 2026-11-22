// DM Classic rules engine v2 (docs/ENGINE.md). Pure ES modules, no DOM, no
// dependencies. Public API:
//   loadRegistry(cards, races)   card registry keyed by dataVersion
//   createGame(opts)             initial state (turn 1, first player's charge step)
//   act(state, action)           { ok: true, state, events } | { ok: false, reason, state: <input> }
//   legalActions(state)          every action the current actor may take
//   observe(state, viewer)       copy with hidden cards as def: null
//   checkInvariants(state)       list of problems ([] when sound)
//   describeAction(state, action, nameOf?)  English label for the UI and log

import { compileDef } from './compile.js';
import { cardInFamily } from './races.js';
import { redactEvents } from './events.js';
import { actChoose, nodeProblem, runQueue, triggerProblem } from './effects.js';
import './year04-replacements.js';
import { actCross, actFortify, actGenerate } from './gear.js';
import { checkInvariants as structuralInvariants } from './invariants.js';
import * as KW from './statics.js';
import { actTapMana, actUntapMana, autoPay as autoPayFor, effectiveCost, poolPays } from './mana.js';
import { EVO_KINDS, actCast, actCharge, actSummon, gZeroOk, sourceSets, srcProblem, summonVariants } from './play.js';
import { actAttack, actTapAbility, tapAbilityActions } from './combat.js';
import { actDynamo, dynamoActions } from './era.js';
import { actEndMain, actEndTurn, actSilentSkill, actUntap, actUntapAll, beginTurn, silentSkillCards, tappedCards } from './turn.js';
import { next, shuffle, toSeed } from './rng.js';
import {
  RuleError, actor, clone, defOf, isCreatureType, isGearType, newPlayer, transitCards, zoneOf
} from './state.js';

export { redactEvents, actor, zoneOf, effectiveCost, nodeProblem, triggerProblem, srcProblem, EVO_KINDS };

const DECK_SIZE = 40;
const MAX_COPIES = 4;
const SHIELDS = 5;
const HAND = 5;
const COMBO_CAP = 256;

// ------------------------------------------------------------- registry

const REGISTRIES = new Map();
let lastRegistry = null;

function fnv1a(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

/**
 * Build (or reuse) the registry for a card list. `races` is data/races.json
 * ({ raceId: { ja, families? } }); Dragon membership comes from explicit
 * metadata. Legacy cyber/knight families and the survivor race still use
 * race names here, once at load time.
 */
export function loadRegistry(cards, races = {}) {
  if (!Array.isArray(cards)) throw new TypeError('loadRegistry: cards must be an array');
  const dataVersion = 'cards@' + fnv1a(JSON.stringify(cards) + '\u0000' + JSON.stringify(races || {}));
  if (REGISTRIES.has(dataVersion)) {
    lastRegistry = REGISTRIES.get(dataVersion);
    return lastRegistry;
  }
  const families = { dragon: new Set(), cyber: new Set(), knight: new Set() };
  let survivorRace = null;
  for (const [raceId, r] of Object.entries(races || {})) {
    const ja = (r && typeof r.ja === 'string') ? r.ja : '';
    if (cardInFamily({ races: [raceId] }, 'dragon', races)) families.dragon.add(raceId);
    if (ja.includes('サイバー')) families.cyber.add(raceId);
    if (ja === 'ナイト') families.knight.add(raceId);
    if (ja === 'サバイバー') survivorRace = raceId;
  }
  const defs = Object.create(null);
  for (const card of cards) {
    if (!card || typeof card.id !== 'string') throw new TypeError('loadRegistry: every card needs a string id');
    if (defs[card.id]) throw new Error('loadRegistry: duplicate card id ' + card.id);
    defs[card.id] = compileDef(card);
  }
  const reg = { dataVersion, defs, families, survivorRace, size: cards.length };
  REGISTRIES.set(dataVersion, reg);
  lastRegistry = reg;
  return reg;
}

/** The registry a state was created with (throws when it has not been loaded). */
export function getRegistry(stateOrVersion) {
  const v = typeof stateOrVersion === 'string' ? stateOrVersion : stateOrVersion && stateOrVersion.dataVersion;
  const reg = REGISTRIES.get(v);
  if (!reg) throw new Error('card registry ' + v + ' is not loaded (call loadRegistry first)');
  return reg;
}

function ctx(state) {
  return { s: state, reg: getRegistry(state), ev: [] };
}

// ------------------------------------------------------------- game setup

function validateDeck(reg, deck, i, strict) {
  const who = 'player ' + (i + 1) + ' deck';
  if (!Array.isArray(deck)) throw new Error(who + ' must be an array of card ids');
  for (const id of deck) if (!reg.defs[id]) throw new Error(who + ': unknown card id ' + id);
  if (strict) {
    if (deck.length !== DECK_SIZE) throw new Error(who + ' must have exactly ' + DECK_SIZE + ' cards (has ' + deck.length + ')');
    const counts = new Map();
    for (const id of deck) counts.set(id, (counts.get(id) || 0) + 1);
    for (const [id, n] of counts) if (n > MAX_COPIES) throw new Error(who + ': more than ' + MAX_COPIES + ' copies of ' + id);
  } else if (deck.length < SHIELDS + HAND + 1) {
    throw new Error(who + ' needs at least ' + (SHIELDS + HAND + 1) + ' cards');
  }
}

/**
 * createGame({ registry?, decks: [ids, ids], seed = 1, firstPlayer?, shuffle = true, validate = true })
 * Deck lists are top first. Decks are shuffled (seeded) first, then instance
 * ids "c1", "c2", … are given in deck order, so an id says nothing about the
 * card behind it. 103.3: top 5 to shields, next 5 to hand. 103.4: the first
 * player is `firstPlayer` or a seeded coin. Returns the state at turn 1.
 */
export function createGame(opts = {}) {
  const reg = opts.registry || lastRegistry;
  if (!reg) throw new Error('createGame: load a card registry first');
  const decks = opts.decks;
  if (!Array.isArray(decks) || decks.length !== 2) throw new Error('createGame: two decks required');
  decks.forEach((d, i) => validateDeck(reg, d, i, opts.validate !== false));
  const s = {
    v: 2,
    dataVersion: reg.dataVersion,
    rng: toSeed(opts.seed === undefined ? 1 : opts.seed),
    turn: 1,
    active: 0,
    firstPlayer: 0,
    extraTurns: [],
    phase: 'untap',
    charged: false,
    players: [newPlayer(), newPlayer()],
    cards: {},
    until: [],
    delayed: [],
    breakers: [],
    shieldBreakHistory: [0, 0],
    drawHistory: [0, 0],
    watchers: [],
    silenced: [],
    sbaSaved: [],
    looking: null,
    scratch: null,
    lastPlay: null,
    castTurn: [null, null],
    pending: null,
    queue: [],
    attack: null,
    battle: null,
    winner: null,
    reason: null
  };
  const lists = decks.map((d) => d.slice());
  if (opts.shuffle !== false) lists.forEach((l) => shuffle(s, l));
  let n = 1;
  lists.forEach((list, p) => {
    for (const id of list) {
      const iid = 'c' + n++;
      s.cards[iid] = { def: id, owner: p, tapped: false, enteredTurn: 0, under: [], gears: [] };
      s.players[p].deck.push(iid);
    }
  });
  for (const pl of s.players) {
    pl.shields = pl.deck.splice(0, SHIELDS);
    pl.hand = pl.deck.splice(0, HAND);
  }
  const fp = opts.firstPlayer === 0 || opts.firstPlayer === 1 ? opts.firstPlayer : (next(s) < 0.5 ? 0 : 1);
  s.firstPlayer = fp;
  s.active = fp;
  const g = { s, reg, ev: [] };
  beginTurn(g);
  runQueue(g);
  return s;
}

// ------------------------------------------------------------- actions

const ACTIONS = {
  untap: actUntap,
  untapAll: actUntapAll,
  silentSkill: actSilentSkill,
  charge: actCharge,
  tapMana: actTapMana,
  untapMana: actUntapMana,
  summon: actSummon,
  cast: actCast,
  generate: actGenerate,
  cross: actCross,
  fortify: actFortify,
  endMain: actEndMain,
  attack: actAttack,
  tapAbility: actTapAbility,
  dynamo: actDynamo,
  endTurn: actEndTurn,
  choose: actChoose
};

function needsUpgrade(s) {
  return !Array.isArray(s.delayed) || !Array.isArray(s.breakers) || !Array.isArray(s.silenced) || !Array.isArray(s.sbaSaved)
    || s.looking === undefined || s.scratch === undefined || s.lastPlay === undefined || !Array.isArray(s.castTurn)
    || s.players.some((pl) => !Array.isArray(pl.gear) || !Array.isArray(pl.castle));
}

/** Fill state fields added after PE1, so older saved states still play. */
function upgrade(s) {
  for (const k of ['delayed', 'breakers', 'silenced', 'sbaSaved']) if (!Array.isArray(s[k])) s[k] = [];
  if (s.looking === undefined) s.looking = null;
  if (s.scratch === undefined) s.scratch = null;
  if (s.lastPlay === undefined) s.lastPlay = null;
  if (!Array.isArray(s.castTurn)) s.castTurn = [null, null];
  for (const pl of s.players) {
    if (!Array.isArray(pl.gear)) pl.gear = [];
    if (!Array.isArray(pl.castle)) pl.castle = [];
  }
}

/** Apply an action. Never mutates `state`. */
export function act(state, action) {
  if (!action || typeof action.type !== 'string' || !Object.hasOwn(ACTIONS, action.type)) return { ok: false, reason: 'unknown action', state };
  if (state.winner !== null) return { ok: false, reason: 'the game is over', state };
  if (action.player !== undefined && action.player !== actor(state)) {
    return { ok: false, reason: 'not P' + (Number(action.player) + 1) + "'s decision", state };
  }
  const g = { s: clone(state), reg: getRegistry(state), ev: [] };
  if (needsUpgrade(g.s)) upgrade(g.s);
  try {
    ACTIONS[action.type](g, action);
    runQueue(g);
  } catch (e) {
    if (e instanceof RuleError) return { ok: false, reason: e.message, state };
    throw e;
  }
  return { ok: true, state: g.s, events: g.ev };
}

// ------------------------------------------------------------- legal actions

/** Up to `cap` k-subsets of `arr`, in lexicographic order. */
function combos(arr, k, cap = COMBO_CAP) {
  const out = [];
  const pick = [];
  const rec = (start) => {
    if (out.length >= cap) return;
    if (pick.length === k) {
      out.push(pick.slice());
      return;
    }
    for (let i = start; i <= arr.length - (k - pick.length); i++) {
      pick.push(arr[i]);
      rec(i + 1);
      pick.pop();
      if (out.length >= cap) return;
    }
  };
  rec(0);
  return out;
}

function pendingActions(pd, g) {
  const lists = [];
  if (pd.optional && pd.min > 0) lists.push([]);
  if (pd.task.t === 'eraOverdriveAnswer') {
    const selected = [];
    const seen = new Set();
    const assign = (i) => {
      if (lists.length >= COMBO_CAP) return;
      if (i === pd.task.civs.length) {
        const key = selected.slice().sort().join(',');
        if (!seen.has(key)) {
          seen.add(key);
          lists.push(selected.slice());
        }
        return;
      }
      for (const id of pd.options) {
        if (selected.includes(id) || !defOf(g, id).civs.includes(pd.task.civs[i])) continue;
        selected.push(id);
        assign(i + 1);
        selected.pop();
        if (lists.length >= COMBO_CAP) return;
      }
    };
    assign(0);
    return lists.map((picks) => ({ type: 'choose', picks }));
  }
  if (pd.task.ordered || pd.prompt.key === 'bottomOrder') {
    const pick = [];
    const permute = () => {
      if (lists.length >= COMBO_CAP) return;
      if (pick.length >= pd.min) lists.push(pick.slice());
      if (pick.length === pd.max) return;
      for (const x of pd.options) if (!pick.includes(x)) {
        pick.push(x);
        permute();
        pick.pop();
        if (lists.length >= COMBO_CAP) return;
      }
    };
    permute();
    return lists.map((picks) => ({ type: 'choose', picks }));
  }
  if (pd.totalPowerMax !== undefined) {
    const walk = (start, picks, sum) => {
      if (lists.length >= COMBO_CAP) return;
      if (picks.length >= pd.min) lists.push(picks.slice());
      if (picks.length >= pd.max) return;
      for (let i = start; i < pd.options.length; i++) {
        const id = pd.options[i], next = sum + pd.optionPowers[id];
        if (next <= pd.totalPowerMax) walk(i + 1, picks.concat(id), next);
        if (lists.length >= COMBO_CAP) return;
      }
    };
    walk(0, [], 0);
    return lists.map((picks) => ({ type: 'choose', picks }));
  }
  if (pd.valid) {
    lists.push(...pd.valid.slice(0, COMBO_CAP).map((v) => pd.options.filter((x) => v.includes(x))));
    return lists.map((picks) => ({ type: 'choose', picks }));
  }
  for (let k = pd.min; k <= pd.max && lists.length < COMBO_CAP; k++) lists.push(...combos(pd.options, k, COMBO_CAP - lists.length));
  return lists.map((picks) => ({ type: 'choose', picks }));
}

/** A payment for card `iid` at `cost`: null = the pool pays exactly, false = cannot pay, else a mana list. */
function payFor(g, p, iid, cost) {
  const def = defOf(g, iid);
  if (cost === 0) return null;
  if (poolPays(g, p, def, cost)) return null;
  return autoPayFor(g, p, def, cost) || false;
}

function withPay(base, pay) {
  return pay ? Object.assign({}, base, { pay }) : base;
}

function playActions(g, p, iid) {
  const def = defOf(g, iid);
  const out = [];
  if (def.type === 'spell') {
    if (KW.castBarred(g, def, p, iid)) return out;
    const pay = payFor(g, p, iid, KW.playCost(g, p, iid));
    if (pay !== false) out.push(withPay({ type: 'cast', card: iid }, pay));
    if (gZeroOk(g, p, iid)) out.push({ type: 'cast', card: iid, free: true });
    return out;
  }
  if (isGearType(def)) {
    if (def.evoError) return out;
    const pay = payFor(g, p, iid, KW.playCost(g, p, iid));
    if (pay === false) return out;
    if (def.type === 'evolution_gear') {
      for (const evo of sourceSets(g, p, def, iid)) out.push(withPay({ type: 'generate', card: iid, evo }, pay));
    } else {
      out.push(withPay({ type: 'generate', card: iid }, pay));
    }
    return out;
  }
  if (def.type === 'castle') {
    const pay = payFor(g, p, iid, KW.playCost(g, p, iid));
    if (pay === false) return out;
    for (const sh of g.s.players[p].shields) out.push(withPay({ type: 'fortify', card: iid, shield: sh }, pay));
    return out;
  }
  if (!isCreatureType(def) || def.evoError) return out;
  if (def.kw.summon_after_cast && g.s.castTurn[p] !== g.s.turn) return out;
  const free = gZeroOk(g, p, iid);
  for (const v of summonVariants(g, p, iid)) {
    const base = v.evo ? { type: 'summon', card: iid, evo: v.evo } : { type: 'summon', card: iid };
    const pay = payFor(g, p, iid, KW.playCost(g, p, iid, { evo: v.evo }));
    if (pay !== false) out.push(withPay(base, pay));
    if (free) out.push(Object.assign({}, base, { free: true }));
    if (out.length >= COMBO_CAP) break;
  }
  return out;
}

function crossActions(g, p) {
  const s = g.s;
  const pl = s.players[p];
  const out = [];
  for (const gear of pl.gear) {
    const pay = payFor(g, p, gear, KW.playCost(g, p, gear));
    if (pay === false) continue;
    for (const cr of pl.battle) if (!s.cards[cr].gears.includes(gear)) out.push(withPay({ type: 'cross', gear, creature: cr }, pay));
  }
  return out;
}

/** Every action the current actor may take (every pick when a choice is pending). */
export function legalActions(state) {
  if (!state || state.winner !== null) return [];
  let s = state;
  if (needsUpgrade(s)) {
    s = clone(state);
    upgrade(s);
  }
  const g = { s, reg: getRegistry(state), ev: [] };
  if (s.pending) return pendingActions(s.pending, g);
  const out = [];
  const p = s.active;
  const pl = s.players[p];
  if (s.phase === 'untap') {
    for (const id of tappedCards(g, p)) out.push({ type: 'untap', cards: [id] });
    for (const id of silentSkillCards(g)) out.push({ type: 'silentSkill', card: id });
    out.push({ type: 'untapAll' });
    return out;
  }
  if (s.phase === 'charge' || s.phase === 'main') {
    if (s.phase === 'charge' && !s.charged) for (const c of pl.hand) out.push({ type: 'charge', card: c });
    for (const m of pl.mana) if (!s.cards[m].tapped) out.push({ type: 'tapMana', card: m });
    for (const m of pl.pool) out.push({ type: 'untapMana', card: m });
    for (const c of pl.hand) out.push(...playActions(g, p, c));
    out.push(...crossActions(g, p));
    out.push({ type: 'endMain' });
  }
  if (s.phase === 'charge' || s.phase === 'main' || s.phase === 'attack') {
    for (const c of pl.battle) {
      for (const t of KW.attackTargets(g, c)) out.push({ type: 'attack', attacker: c, target: t });
      if (KW.attackCost(g, c) && KW.canAttackAtAll(g, c) && KW.canPayAttackCost(g, c)) out.push({ type: 'attack', attacker: c });
    }
    out.push(...tapAbilityActions(g));
    out.push(...dynamoActions(g));
    if (!KW.mustAttackers(g).length) out.push({ type: 'endTurn' });
  }
  return out;
}

// ------------------------------------------------------------- hidden information

/**
 * What `viewer` may see. Hidden cards keep their instance id but get
 * def: null: both decks, both players' shields (except the viewer's own broken
 * shields while they decide S・トリガー), and the opponent's hand. A pending
 * choice with `reveal` shows its options to the chooser (a searched deck, an
 * opponent's hand), and the deck cards a player is looking at stay visible to
 * them until the effect ends. The RNG seed is hidden too (rng: 0), so future
 * random outcomes cannot be predicted.
 */
export function observe(state, viewer) {
  const o = clone(state);
  const transit = new Set(transitCards(state));
  const shown = new Set();
  if (state.pending && state.pending.reveal && state.pending.player === viewer) {
    for (const x of state.pending.options) if (typeof x === 'string') shown.add(x);
  }
  if (state.looking && (state.looking.visibleTo || [state.looking.p]).includes(viewer)) for (const x of state.looking.cards) shown.add(x);
  for (const [iid, c] of Object.entries(o.cards)) {
    const z = zoneOf(state, iid);
    let visible;
    if (z === 'under' && state.players[c.owner].shields.some((sh) => state.cards[sh].under.includes(iid))) visible = false;
    else if (z === 'battle' || z === 'linked' || z === 'under' || z === 'mana' || z === 'grave' || z === 'gear' || z === 'castle') visible = true;
    else if (z === 'hand') visible = c.owner === viewer;
    else if (z === 'shields') visible = c.faceUp === true || (c.peekedBy || []).includes(viewer) || (c.owner === viewer && transit.has(iid));
    else visible = false;
    if (shown.has(iid)) visible = true;
    if (!visible) c.def = null;
  }
  // Last-known identity is public only when the selection was public, or this
  // viewer was entitled to see it. Null placeholders retain instance alignment
  // for fair AI determinization without leaking definition IDs or attributes.
  for (const scr of Object.values(o.scratch || {})) {
    if (!Array.isArray(scr.chosen)) continue;
    scr.chosen = scr.chosen.map((snapshot, i) => {
      const visibleNow = o.cards[scr.it?.[i]]?.def != null;
      return visibleNow || scr.chosenVisibility?.[i]?.includes(viewer) ? snapshot : null;
    });
  }
  o.rng = 0;
  return o;
}

// ------------------------------------------------------------- invariants

/** Structural invariants plus card-type checks against the loaded registry. */
export function checkInvariants(state) {
  const reg = state && REGISTRIES.get(state.dataVersion);
  return structuralInvariants(state, reg || null);
}

// ------------------------------------------------------------- queries for UI / AI

export function power(state, iid, attacking = false) {
  return KW.power(ctx(state), iid, attacking);
}

export function characteristics(state, iid) {
  return KW.characteristics(ctx(state), iid);
}

export function isSick(state, iid) {
  return KW.isSick(ctx(state), iid);
}

export function attackTargets(state, iid) {
  return KW.attackTargets(ctx(state), iid);
}

/** Live keyword check (statics, gear, granted abilities included). */
export function hasKeyword(state, iid, k) {
  return KW.hasKw(ctx(state), iid, k);
}

/** Cost to play card `iid` for player p now (modifiers included). */
export function costOf(state, p, iid, opts) {
  return KW.playCost(ctx(state), p, iid, opts);
}

/** AI auto-payer: mana ids that pay for the card `iid` by player p, or null. */
export function autoPay(state, p, iid) {
  const g = ctx(state);
  return autoPayFor(g, p, defOf(g, iid), KW.playCost(g, p, iid));
}

// ------------------------------------------------------------- describe

/** English label for an action. `nameOf(cardId)` supplies card names (default: the card id). */
export function describeAction(state, action, nameOf) {
  const label = (iid) => {
    const c = iid && state.cards[iid];
    if (!c) return String(iid);
    return (c.def === null ? 'hidden card' : (nameOf ? nameOf(c.def) : c.def)) + ' (' + iid + ')';
  };
  const list = (ids) => ids.map(label).join(', ');
  const free = action && action.free ? ' for free (G・ゼロ)' : '';
  switch (action && action.type) {
    case 'untap': return 'Untap ' + list(action.cards || []);
    case 'untapAll': return 'Untap all';
    case 'silentSkill': return 'Use サイレントスキル of ' + label(action.card);
    case 'charge': return 'Charge ' + label(action.card) + ' to mana';
    case 'tapMana': return 'Tap ' + label(action.card) + ' for mana';
    case 'untapMana': return 'Untap ' + label(action.card);
    case 'summon': return 'Summon ' + label(action.card) + (action.evo ? ' on ' + list(action.evo) : '') + free;
    case 'cast': return 'Cast ' + label(action.card) + free;
    case 'generate': return 'Generate ' + label(action.card) + (action.evo ? ' on ' + list(action.evo) : '');
    case 'cross': return 'Cross ' + label(action.gear) + ' onto ' + label(action.creature);
    case 'fortify': return 'Fortify ' + label(action.shield) + ' with ' + label(action.card);
    case 'endMain': return 'End main step';
    case 'attack': return action.target === undefined ? 'Pay the attack cost of ' + label(action.attacker)
      : 'Attack ' + (action.target === 'player' ? 'the player' : label(action.target)) + ' with ' + label(action.attacker);
    case 'endTurn': return 'End turn';
    case 'tapAbility': return 'Use the tap ability of ' + label(action.card);
    case 'dynamo': return 'Use Dynamo of ' + label(action.card) + ' on ' + label(action.target);
    case 'choose': {
      const pd = state.pending;
      const picks = action.picks || [];
      if (!pd) return 'Choose';
      switch (pd.kind) {
        case 'block': return picks.length ? 'Block with ' + label(picks[0]) : 'No block';
        case 'breakShields': return 'Break ' + list(picks);
        case 'trigger': return picks.length ? 'Use S・トリガー ' + label(picks[0]) : 'Skip remaining S・トリガー';
        case 'yesNo': return picks[0] === 'yes' ? 'Yes' : 'No';
        case 'evolveSource': return picks.length ? 'Evolve on ' + list(picks) : 'Cancel summon';
        case 'ninja': return picks.length ? 'ニンジャ・ストライク ' + label(picks[0]) : 'No ニンジャ・ストライク';
        case 'saver': return picks.length ? 'Destroy ' + label(picks[0]) + ' instead (セイバー)' : 'No セイバー';
        case 'mode': return picks[0] === 'all' ? 'Choose every mode (爆進ダブル)' : picks.length ? 'Choose mode ' + (picks[0] + 1) : 'Choose a mode';
        default: return picks.length ? 'Choose ' + picks.map((x) => (typeof x === 'number' ? String(x) : label(x))).join(', ') : 'Choose none';
      }
    }
    default: return String(action && action.type);
  }
}
