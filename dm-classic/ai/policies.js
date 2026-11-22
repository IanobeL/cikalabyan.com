// Fast policies, parameterised by personality: pending choices (block,
// S・トリガー, breakShields, target, yesNo, evolveSource), the mana charge,
// a static play value, an attack heuristic, and `fastAction`, a complete cheap
// player used inside simulations (the opponent's reply turn, settling choices).
//
// Every policy works on any state: an observed view (hidden cards have
// def: null and are valued as average cards) or a determinized full state.

import { act, attackTargets, getRegistry, legalActions, power, zoneOf } from '../engine/index.js';
import { characteristics, effective } from '../engine/statics.js';
import { launcherValues } from '../engine/era.js';
import { breaks, creatureValue, evaluate, hasKw } from './evaluate.js';
import { BASE_WEIGHTS } from './personalities.js';
import { bestOf, breakerOf, defIn, effCost, isCreatureDef, labelsOf, opsOf, PLAY_ACTIONS } from './util.js';

const SEL_ZONES = { battle: 'battle', mana: 'mana', hand: 'hand', grave: 'grave', shield: 'shields', deck: 'deck' };

const choose = (picks) => ({ type: 'choose', picks });

// ------------------------------------------------------------- card values

/** Value of a creature definition that is not on the battlefield yet. */
export function staticCreatureValue(def, w = BASE_WEIGHTS) {
  if (!isCreatureDef(def)) return 0;
  const k = def.kw;
  const base = Math.max(0, def.power || 0) / 1000;
  let v = 1 + base + (breakerOf(def) - 1) * w.breaker;
  if (k.power_attacker) v += k.power_attacker / 2000;
  if (k.blocker) v += 0.8;
  if (k.unblockable) v += 1;
  if (k.slayer) v += 1.5;
  if (k.speed_attacker) v += 0.5;
  if (k.cannot_attack) v -= 0.4 * base;
  else if (k.cannot_attack_player) v -= 0.25 * base;
  return v;
}

/** Rough value of the card `iid` where it is now (hidden cards count as an average card). */
export function cardValueIn(s, iid, zone, w = BASE_WEIGHTS) {
  if (zone === 'battle') return creatureValue(s, iid, w);
  const def = defIn(s, iid);
  if (!def) return 1.5;
  return 1 + effCost(def) * 0.35 + (isCreatureDef(def) ? (def.power || 0) / 4000 : 0.5);
}

/** How well a definition matches a personality's taste (preferred labels + civilizations). */
export function tasteScore(P, def) {
  if (!def || !P || !P.taste) return 0;
  let n = 0;
  if (P.taste.labels.length) {
    const L = labelsOf(def);
    for (const l of P.taste.labels) if (L.includes(l)) n++;
  }
  if (P.taste.civs.length && def.civs.some((c) => P.taste.civs.includes(c))) n++;
  return n;
}

// ------------------------------------------------------------- effect estimates

function inRange(v, r) {
  if (typeof r === 'number') return v === r;
  const [lo, hi] = r;
  return (typeof lo !== 'number' || v >= lo) && (typeof hi !== 'number' || v <= hi);
}

function anyOf(v, fn) {
  return (Array.isArray(v) ? v : [v]).some(fn);
}

/** Approximate selector candidates (hidden cards match when no card filter applies). */
export function selCands(s, ctl, src, sel) {
  const zone = SEL_ZONES[sel.zone || 'battle'];
  if (!zone) return [];
  if (sel.self) return src && zoneOf(s, src) === zone ? [src] : [];
  const side = sel.side || (zone === 'battle' ? 'any' : 'self');
  const players = side === 'self' ? [ctl] : side === 'opp' ? [1 - ctl] : [ctl, 1 - ctl];
  const srcDef = src && s.cards[src] ? defIn(s, src) : null;
  const srcIsSpell = !!srcDef && srcDef.type === 'spell';
  const filtered = sel.type !== undefined || sel.civ !== undefined || sel.race !== undefined || sel.raceFamily !== undefined
    || sel.power !== undefined || sel.cost !== undefined || sel.has !== undefined;
  const out = [];
  for (const p of players) {
    for (const id of s.players[p][zone]) {
      if (id === src && (sel.notSelf || srcIsSpell)) continue;
      const def = zone === 'battle' && defIn(s, id) ? characteristics({ s, reg: getRegistry(s) }, id) : defIn(s, id);
      if (!def) {
        if (!filtered) out.push(id);
        continue;
      }
      if (sel.type !== undefined && !anyOf(sel.type, (t) => (t === 'creature' ? isCreatureDef(def) : def.type === t))) continue;
      if (sel.civ !== undefined && !anyOf(sel.civ, (v) => def.civs.includes(v))) continue;
      if (sel.race !== undefined && !anyOf(sel.race, (r) => def.races.includes(r))) continue;
      if (sel.power !== undefined) {
        if (!isCreatureDef(def)) continue;
        const pw = zone === 'battle' ? power(s, id, false) : def.power;
        if (!inRange(pw, sel.power)) continue;
      }
      if (sel.cost !== undefined && !inRange(def.cost, sel.cost)) continue;
      if (sel.tapped !== undefined && !!s.cards[id].tapped !== !!sel.tapped) continue;
      if (sel.has !== undefined && !def.kw[sel.has]) continue;
      out.push(id);
    }
  }
  return out;
}

/** Value change for the controller `ctl` when op `node` hits card `id`. */
export function effectGain(s, ctl, node, id) {
  const c = s.cards[id];
  if (!c) return 0;
  const zone = zoneOf(s, id);
  const val = cardValueIn(s, id, zone);
  let delta = 0; // value change for the card's owner
  switch (node.op) {
    case 'destroy':
      delta = zone === 'battle' ? -val : 0;
      break;
    case 'move': {
      const to = node.to;
      if (zone === 'battle') delta = to === 'hand' ? -0.6 * val : to === 'mana' ? -0.75 * val : to === 'shield' ? -0.5 * val : -val;
      else if (zone === 'mana') delta = to === 'hand' ? -0.3 : -1.2;
      else if (zone === 'hand') delta = to === 'shield' ? 0.4 : to === 'mana' ? 0.2 : -val;
      else if (zone === 'grave') delta = to === 'hand' ? val : to === 'mana' ? 0.6 : to === 'shield' ? 1.5 : 0.1;
      else if (zone === 'shields') delta = to === 'hand' ? -1.5 : -3;
      break;
    }
    case 'tap':
      if (zone === 'battle' && !c.tapped) delta = -0.3 * val;
      else if (zone === 'mana' && !c.tapped) delta = -0.5;
      break;
    case 'untap':
      if (c.tapped) delta = zone === 'battle' ? 0.3 * val : 0.5;
      break;
    case 'power': {
      const n = Number(node.n) || 0;
      if (zone === 'battle') {
        if (n < 0 && power(s, id, false) + n <= 0) delta = -val;
        else delta = n / 2500;
      }
      break;
    }
    default:
      delta = 0;
  }
  return c.owner === ctl ? delta : -delta;
}

/** A count the board decides (「…1体につき」) is guessed as two for scoring. */
const fixed = (v) => (typeof v === 'number' ? v : 2);

/** Approximate value of running effect `node` for its controller `ctl` now. */
export function nodeBenefit(s, ctl, src, node) {
  if (!node || typeof node !== 'object') return 0;
  if (Array.isArray(node)) return node.reduce((k, n) => k + nodeBenefit(s, ctl, src, n), 0);
  if (Array.isArray(node.seq)) return nodeBenefit(s, ctl, src, node.seq);
  if (node.op === 'seq') return nodeBenefit(s, ctl, src, node.steps || node.do);
  if (node.may && typeof node.may === 'object') return Math.max(0, nodeBenefit(s, ctl, src, node.may));
  if (node.op === 'may') return Math.max(0, nodeBenefit(s, ctl, src, node.do));
  switch (node.op) {
    case 'draw': {
      const p = node.side === 'opp' ? 1 - ctl : ctl;
      const n = fixed(node.upTo !== undefined ? node.upTo : (node.n === undefined ? 1 : node.n));
      const deck = s.players[p].deck.length;
      const v = deck - n <= 2 ? -10 : 0.7 * n;
      return p === ctl ? (node.upTo !== undefined ? Math.max(0, v) : v) : -0.5 * n;
    }
    case 'discard_random': {
      const p = node.side === 'self' ? ctl : 1 - ctl;
      const n = fixed(node.n === undefined ? 1 : node.n);
      const v = 0.7 * Math.min(n, s.players[p].hand.length);
      return p === ctl ? -v : v;
    }
    case 'tap': case 'untap': case 'destroy': case 'move': case 'power': {
      const sel = node.sel || {};
      const gains = selCands(s, ctl, src, sel).map((id) => effectGain(s, ctl, node, id));
      if (!gains.length) return 0;
      if (sel.self || sel.count === 'all') return gains.reduce((a, b) => a + b, 0);
      const n = fixed(sel.upTo !== undefined ? sel.upTo : (sel.count === undefined ? 1 : sel.count));
      const sorted = gains.slice().sort((a, b) => b - a);
      if (sel.chooser === 'random') return (gains.reduce((a, b) => a + b, 0) / gains.length) * Math.min(n, gains.length);
      const take = sel.chooser === 'opp' ? sorted.slice(-n) : sorted.slice(0, n);
      return take.reduce((a, b) => a + (sel.upTo !== undefined ? Math.max(0, b) : b), 0);
    }
    default:
      return 0;
  }
}

/** Benefit of the abilities that trigger `on` for a card of `ctl`. */
export function abilitiesBenefit(s, ctl, iid, on) {
  const def = defIn(s, iid);
  if (!def) return 0;
  let v = 0;
  for (const ab of effective({ s, reg: getRegistry(s) }, iid).triggers) {
    if (ab.on !== on) continue;
    const b = nodeBenefit(s, ctl, iid, ab.do);
    v += ab.may ? Math.max(0, b) : b;
  }
  return v;
}

// ------------------------------------------------------------- pending policies

function sortByOptions(pd, picks) {
  return picks.slice().sort((a, b) => pd.options.indexOf(a) - pd.options.indexOf(b));
}

/** Block policy (507): survive, guard an attacker with a wall, trade, protect, chump, or take the hit. */
export function blockPolicy(s, P, rng) {
  const pd = s.pending;
  const me = pd.player;
  const bp = P.bp;
  const w = P.w;
  const a = s.attack;
  const opts = pd.options.slice();
  if (!a || !opts.length) return choose([]);
  const atk = power(s, a.attacker, true);
  const atkSlayer = hasKw(s, a.attacker, 'slayer');
  const shields = s.players[me].shields.length;
  const strongest = bestOf(opts, (b) => power(s, b, false));
  const cheapest = bestOf(opts, (b) => -creatureValue(s, b, w));
  if (a.target === 'player' && shields === 0) return choose([strongest]); // lethal direct attack
  if (bp.forget && rng && rng() < bp.forget) return choose([]);
  const survivors = atkSlayer ? [] : opts.filter((b) => power(s, b, false) > atk);
  if (bp.survive && survivors.length) return choose([bestOf(survivors, (b) => -power(s, b, false))]);
  const atkVal = creatureValue(s, a.attacker, w);
  if (a.target !== 'player') {
    const tv = s.cards[a.target] ? creatureValue(s, a.target, w) : 0;
    // A blocker that cannot attack is there to block: at every personality it
    // saves a creature that can attack and would lose the battle.
    const walls = opts.filter((b) => hasKw(s, b, 'cannot_attack'));
    if (walls.length && s.cards[a.target] && !hasKw(s, a.target, 'cannot_attack')
      && (atkSlayer || atk >= power(s, a.target, false))) return choose([bestOf(walls, (b) => -creatureValue(s, b, w))]);
    if (bp.protect && creatureValue(s, cheapest, w) < tv) return choose([cheapest]);
    return choose([]);
  }
  const trades = opts.filter((b) => (power(s, b, false) === atk && !atkSlayer) || (hasKw(s, b, 'slayer') && creatureValue(s, b, w) <= atkVal));
  if (trades.length && atk >= bp.tradeMin) return choose([bestOf(trades, (b) => -creatureValue(s, b, w))]);
  const left = shields - Math.min(breaks(s, a.attacker), shields);
  if (shields <= bp.chumpAt || (left === 0 && bp.chumpAt > 0)) return choose([cheapest]);
  return choose([]);
}

/** Value of using S・トリガー `iid` for player p (a free card). */
export function triggerValue(s, p, iid, P) {
  const def = defIn(s, iid);
  if (!def) return 0;
  let v = P.w.triggerBias || 0;
  if (def.type === 'spell') v += 1 + abilitiesBenefit(s, p, iid, 'cast');
  else v += staticCreatureValue(def, P.w) + abilitiesBenefit(s, p, iid, 'enter');
  return v;
}

/** S・トリガー policy (113.6): use the most valuable trigger first; decline only harmful ones. */
export function triggerPolicy(s, P) {
  const pd = s.pending;
  const p = pd.player;
  const best = bestOf(pd.options, (c) => triggerValue(s, p, c, P));
  if (best === null) return choose([]);
  return triggerValue(s, p, best, P) > -0.5 ? choose([best]) : choose([]);
}

/** Shield choice: every opposing shield is hidden, so any choice is as good; seeded when rng is given. */
export function breakPolicy(s, P, rng) {
  const pd = s.pending;
  const n = pd.min;
  const opts = pd.options.slice();
  if (!rng) return choose(opts.slice(-n));
  const out = [];
  while (out.length < n && opts.length) out.push(opts.splice(Math.floor(rng() * opts.length), 1)[0]);
  return choose(sortByOptions(pd, out));
}

/** Option gains for the chooser of a `target` choice (numbers for draw-up-to). */
export function targetGains(s, pd) {
  const task = pd.task || {};
  if (task.t === 'drawAnswer') {
    const deck = s.players[pd.player].deck.length;
    return pd.options.map((k) => (typeof k === 'number' ? (deck - k >= 4 ? k : -10 - k) : 0));
  }
  const node = task.node || { op: (pd.prompt && pd.prompt.params && pd.prompt.params.op) || 'destroy' };
  const ctl = task.ctl === undefined ? pd.player : task.ctl;
  const sign = pd.player === ctl ? 1 : -1;
  return pd.options.map((id) => (typeof id === 'string' ? sign * effectGain(s, ctl, node, id) : 0));
}

/** Pick min..max options by gain: only positive ones beyond the minimum. */
export function picksByGain(pd, gains) {
  const idx = pd.options.map((_, i) => i).sort((a, b) => gains[b] - gains[a] || a - b);
  const picks = [];
  for (const i of idx) {
    if (picks.length >= pd.max) break;
    if (picks.length >= pd.min && gains[i] <= 0) break;
    if (pd.totalPowerMax !== undefined && picks.reduce((n, id) => n + pd.optionPowers[id], 0) + pd.optionPowers[pd.options[i]] > pd.totalPowerMax) continue;
    picks.push(pd.options[i]);
  }
  if (pd.optional && pd.min > 0 && picks.length && picks.every((x) => gains[pd.options.indexOf(x)] <= 0)) return [];
  return sortByOptions(pd, picks);
}

export function targetPolicy(s) {
  const pd = s.pending;
  return choose(picksByGain(pd, targetGains(s, pd)));
}

/** yesNo for a `may` effect: yes unless the effect looks harmful (e.g. drawing into deck-out). */
export function yesNoPolicy(s) {
  const pd = s.pending;
  const task = pd.task || {};
  const ctl = task.ctl === undefined ? pd.player : task.ctl;
  const b = task.node ? nodeBenefit(s, ctl, task.src, task.node) : 0;
  const yes = pd.options.includes('yes') ? 'yes' : pd.options[0];
  const no = pd.options.includes('no') ? 'no' : pd.options[pd.options.length - 1];
  return choose([b >= 0 ? yes : no]);
}

/** Evolution sources: prefer untapped (the evolution keeps the tapped state) and less valuable creatures. */
export function evolvePolicy(s, P) {
  const pd = s.pending;
  const n = pd.min;
  const cost = (c) => (s.cards[c] && s.cards[c].tapped ? 100 : 0) + creatureValue(s, c, P.w);
  const picks = pd.options.slice().sort((a, b) => cost(a) - cost(b) || pd.options.indexOf(a) - pd.options.indexOf(b)).slice(0, n);
  return choose(sortByOptions(pd, picks));
}

/** Answer any pending choice with the fast policies. */
function preferredPending(s, P, rng) {
  const pd = s.pending, task = pd.task || {};
  const legal = () => legalActions(s);
  if (task.t === 'eraOverdriveAnswer') {
    const benefit = nodeBenefit(s, pd.player, pd.src, task.groups[0].ab.do);
    if (benefit < 0) return choose([]);
    return legal().find((a) => a.picks.length) || choose([]);
  }
  if (task.t === 'eraLauncherAnswer') {
    return bestOf(legal(), (a) => {
      const n = a.picks.length;
      const total = a.picks.reduce((v, id) => v + power(s, id), 0);
      const node = launcherValues(task.ab.do, n, total);
      const benefit = node.op === 'launcher_clones' ? n * 4 : nodeBenefit(s, pd.player, pd.src, node);
      // Search effects are valuable even though their exact hidden targets
      // cannot be known by a cheap policy.
      const search = JSON.stringify(node).includes('"search"') ? n * 0.8 : 0;
      return benefit + search - a.picks.reduce((v, id) => v + (attackTargets(s, id).length ? 0.6 : 0.05), 0);
    }) || choose([]);
  }
  if (task.t === 'eraLauncherCloneAnswer') {
    return choose([bestOf(pd.options, (id) => staticCreatureValue(defIn(s, id), P.w))]);
  }
  if (pd.kind === 'godLeave') {
    return choose([bestOf(pd.options, (id) => -staticCreatureValue(defIn(s, id), P.w))]);
  }
  if (pd.kind === 'godAttack' || task.t === 'eraDynamoTarget') {
    return choose([bestOf(pd.options, (id) => {
      const fighting = s.attack && [s.attack.attacker, s.attack.blocked || s.attack.target].includes(id);
      return (fighting ? 100 : 0) + creatureValue(s, id, P.w);
    })]);
  }
  if (task.t === 'eraDynamoSource') {
    const a = s.attack;
    if (!a) return choose([]);
    const target = a.blocked || a.target;
    const ours = s.cards[a.attacker]?.owner === pd.player ? a.attacker : target;
    const theirs = ours === a.attacker ? target : a.attacker;
    if (!s.cards[ours] || !s.cards[theirs]) return choose([]);
    const deficit = power(s, theirs, theirs === a.attacker) - power(s, ours, ours === a.attacker);
    if (deficit < 0) return choose([]);
    return choose([bestOf(pd.options, (id) => power(s, id))]);
  }
  if (pd.kind === 'godLink') {
    return bestOf(legal(), (a) => {
      const r = act(s, a);
      if (!r.ok) return -Infinity;
      return evaluate(r.state, pd.player, P) + (a.picks.length ? 0.1 : 0);
    }) || choose([]);
  }
  switch (s.pending.kind) {
    case 'block': return blockPolicy(s, P, rng);
    case 'trigger': return triggerPolicy(s, P);
    case 'breakShields': return breakPolicy(s, P, rng);
    case 'yesNo': return yesNoPolicy(s);
    case 'evolveSource': return evolvePolicy(s, P);
    case 'target': return targetPolicy(s);
    default: {
      const pd = s.pending;
      return choose(pd.options.slice(0, pd.min));
    }
  }
}

/** Keep simulation policies inside the engine's valid combination contract. */
export function pendingPolicy(s, P, rng) {
  const legal = legalActions(s);
  const preferred = preferredPending(s, P, rng);
  const ordered = s.pending.task.ordered || s.pending.prompt.key === 'bottomOrder';
  const match = legal.find((a) => a.picks.length === preferred.picks.length
    && a.picks.every((p, i) => ordered ? p === preferred.picks[i] : preferred.picks.includes(p)));
  if (match) return match;
  // An evolution with allOf requirements must use a valid source set; a
  // must-block choice must never silently terminate the simulated attack.
  if (s.pending.kind === 'evolveSource') {
    return bestOf(legal.filter((a) => a.picks.length), (a) => -a.picks.reduce((sum, id) =>
      sum + (s.cards[id]?.tapped ? 100 : 0) + cardValueIn(s, id, zoneOf(s, id), P.w), 0)) || legal[0];
  }
  return legal[0] || preferred;
}

// ------------------------------------------------------------- charge

/**
 * Mana charge (503): returns a charge action, or null to keep the hand.
 * Prefers a card that adds a needed civilization, then expensive or duplicate
 * cards; keeps cheap creatures early and cards that match the taste.
 * `info.civs[p]` / `info.maxCost[p]` come from the decklist when known.
 */
export function chargePolicy(s, p, P, info) {
  const pl = s.players[p];
  if (!pl.hand.length || s.charged) return null;
  const manaN = pl.mana.length;
  const hand = pl.hand.map((id) => ({ id, def: defIn(s, id) })).filter((x) => x.def);
  if (!hand.length) return null;
  let maxCost = (info && info.maxCost && info.maxCost[p]) || 0;
  for (const x of hand) maxCost = Math.max(maxCost, effCost(x.def));
  const limit = Math.max(3, Math.min(12, Math.min(9, Math.max(5, maxCost)) + Math.round(P.w.manaTarget || 0)));
  if (manaN >= limit && pl.hand.length <= 4) return null;
  if (manaN >= limit + 2) return null;
  const manaCivs = new Set();
  for (const m of pl.mana) {
    const d = defIn(s, m);
    if (d) for (const c of d.civs) manaCivs.add(c);
  }
  const want = (info && info.civs && info.civs[p]) || null;
  const needed = new Set(want ? [...want] : []);
  for (const x of hand) for (const c of x.def.civs) needed.add(c);
  const counts = new Map();
  for (const x of hand) counts.set(x.def.id, (counts.get(x.def.id) || 0) + 1);
  const score = (x) => {
    const d = x.def;
    let v = 0;
    if (d.civs.some((c) => !manaCivs.has(c) && needed.has(c))) v += 20;
    v += effCost(d) * (manaN < 5 ? 1 : 0.5);
    if (manaN < 5 && effCost(d) <= manaN + 1 && isCreatureDef(d)) v -= 15;
    if (d.civs.length > 1 && manaN < 4) v += 4;
    v += 3 * ((counts.get(d.id) || 1) - 1);
    v -= 6 * tasteScore(P, d);
    if (d.kw.shield_trigger) v += 1;
    return v;
  };
  const best = bestOf(hand, score);
  return best ? { type: 'charge', card: best.id } : null;
}

// ------------------------------------------------------------- plays and attacks

/** Static value of a summon/cast action (higher first); -Infinity when pointless now. */
export function playValue(s, p, a, P) {
  const def = defIn(s, a.card || a.gear);
  if (!def) return -Infinity;
  const taste = (P ? tasteScore(P, def) * (P.w.taste || 0) : 0);
  if (['generate', 'cross', 'fortify', 'tapAbility', 'dynamo'].includes(a.type)) {
    const r = act(s, a);
    if (!r.ok) return -Infinity;
    const delta = evaluate(r.state, p, P) - evaluate(s, p, P);
    return delta > 0 || r.state.pending ? Math.max(0.1, delta) + taste : -Infinity;
  }
  if (a.type === 'summon') {
    let v = effCost(def) * 10 + staticCreatureValue(def) + abilitiesBenefit(s, p, a.card, 'enter') + taste;
    if (a.evo) for (const src of a.evo) v -= (s.cards[src].tapped ? 8 : 0) + creatureValue(s, src, BASE_WEIGHTS);
    return v;
  }
  if (a.type === 'cast') {
    const b = abilitiesBenefit(s, p, a.card, 'cast');
    const era = (def.era || []).some((ab) => ab.kw === 'launcher_e');
    return b > 0.2 || era ? effCost(def) * 10 + 5 + b + taste : -Infinity;
  }
  return -Infinity;
}

/** Attack heuristic for simulations: safe shield breaks and winning battles. Returns an action or null. */
export function attackPolicy(s, attacks, P) {
  if (!attacks.length) return null;
  const p = s.active;
  const o = 1 - p;
  const oppShields = s.players[o].shields.length;
  const blockers = s.players[o].battle.filter((c) => !s.cards[c].tapped && hasKw(s, c, 'blocker'));
  const face = (P && P.w.face) || 0;
  const scored = attacks.map((a) => {
    const ap = power(s, a.attacker, true);
    const unbl = hasKw(s, a.attacker, 'unblockable');
    const can = unbl ? [] : blockers;
    const must = hasKw(s, a.attacker, 'must_attack');
    let v = -Infinity;
    if (a.target === undefined) {
      // A prerequisite can change the board before the attack target is chosen.
      v = must ? 1 : 0;
    } else if (a.target === 'player') {
      if (oppShields === 0) v = can.length < attackers(s, attacks) || !can.length ? 1000 : 5;
      else if (!can.some((b) => power(s, b, false) >= ap || hasKw(s, b, 'slayer'))) v = 50 + breaks(s, a.attacker) + face * 5;
      else if (must) v = 1;
    } else {
      const tp = power(s, a.target, false);
      const tSlayer = hasKw(s, a.target, 'slayer');
      if (ap > tp && !tSlayer) v = 60 + tp / 1000;
      else if ((hasKw(s, a.attacker, 'slayer') || tSlayer || ap === tp)
        && creatureValue(s, a.target, BASE_WEIGHTS) > creatureValue(s, a.attacker, BASE_WEIGHTS) + 0.5) v = 40 + tp / 1000;
      else if (must) v = 0;
    }
    return { a, v };
  });
  const b = bestOf(scored, (x) => x.v);
  return b && b.v > -Infinity ? b.a : null;
}

function attackers(s, attacks) {
  return new Set(attacks.filter((a) => a.target === 'player').map((a) => a.attacker)).size;
}

/**
 * A complete cheap player for simulations: the action of actor(s) in a full
 * (determinized) state. opts.plays === false skips charge and plays (the
 * "attacks only" reply). opts.info as in chargePolicy.
 */
export function fastAction(s, P, rng, opts = {}) {
  if (s.winner !== null) return null;
  if (s.pending) return pendingPolicy(s, P, rng);
  const legal = legalActions(s);
  if (!legal.length) return null;
  const p = s.active;
  if (s.phase === 'untap') {
    const skills = legal.filter((a) => a.type === 'silentSkill');
    const skill = bestOf(skills, (a) => abilitiesBenefit(s, p, a.card, 'silent_skill'));
    if (skill && abilitiesBenefit(s, p, skill.card, 'silent_skill') > 0.2) return skill;
    return legal.find((a) => a.type === 'untapAll') || legal[0];
  }
  const main = s.phase === 'charge' || s.phase === 'main';
  if (main && opts.plays !== false) {
    if (s.phase === 'charge' && !s.charged) {
      const c = chargePolicy(s, p, P, opts.info);
      if (c) return c;
    }
    let best = null;
    let bv = -Infinity;
    for (const a of legal) {
      if (!PLAY_ACTIONS.has(a.type)) continue;
      const v = playValue(s, p, a, P);
      if (v > bv) {
        bv = v;
        best = a;
      }
    }
    if (best && bv > 0) return best;
  }
  if (s.phase === 'attack' && opts.plays !== false) {
    const taps = legal.filter((a) => a.type === 'tapAbility' || a.type === 'dynamo');
    const tap = bestOf(taps, (a) => playValue(s, p, a, P));
    if (tap && playValue(s, p, tap, P) > 0) return tap;
  }
  const attacks = legal.filter((a) => a.type === 'attack');
  const at = attackPolicy(s, attacks, P);
  if (at) return at;
  const end = legal.find((a) => a.type === 'endTurn');
  if (end) return end;
  return attacks[0] || legal[legal.length - 1];
}

/** True when `iid` can attack something right now (used to skip pointless searches). */
export function canAttackNow(s, iid) {
  return attackTargets(s, iid).length > 0;
}

export { opsOf };
