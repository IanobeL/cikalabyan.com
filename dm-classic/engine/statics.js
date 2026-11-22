// The live abilities of a card in play (PE2): its own tags, conditional
// keyword groups (ウェーブストライカー, メタモーフ, アクセル, ターボラッシュ,
// シールド・フォース), abilities shared by サバイバー, granted by its cross
// gear, by `grant` effects that last a while, and by scoped statics of other
// cards (castles, "your creatures get…"). Power, keywords, cost modifiers and
// restrictions are all read through here.
//
// Every query recomputes from the state (no caches), so `act` stays pure.
// Mutual dependencies (a static whose condition reads power, a scope that
// reads keywords) are cut by a re-entry guard: a query that is already being
// computed for a card falls back to its printed values.

import { compileParts, mergeKw } from './compile.js';
import { condHolds } from './conditions.js';
import { candidates, countSel, matches, matchesDef, selPlayers } from './select.js';
import { defOf, godMembers, inBattle, isEvolutionDef, opp, rootOf } from './state.js';

const PROVIDER_ZONES = ['battle', 'gear', 'castle'];
const grantCache = new Map();

function guarded(g, key, fallback, fn) {
  const busy = g.busy || (g.busy = new Set());
  if (busy.has(key)) return fallback();
  busy.add(key);
  try {
    return fn();
  } finally {
    busy.delete(key);
  }
}

/** Compiled parts of a granted ability stored in state (`until` entries). */
export function grantParts(ab) {
  const key = JSON.stringify(ab);
  let parts = grantCache.get(key);
  if (!parts) {
    parts = compileParts([].concat(ab), null);
    grantCache.set(key, parts);
  }
  return parts;
}

export function isAttacking(g, iid) {
  return !!g.s.attack && g.s.attack.attacker === iid;
}

export function isBlocking(g, iid) {
  return !!g.s.attack && g.s.attack.blocked === iid;
}

/** `while` of a static (a state string or a condition, §7.7), for card `iid`. */
function whileOk(g, iid, w, attacking) {
  if (!w) return true;
  const s = g.s;
  const owner = s.cards[iid].owner;
  if (typeof w === 'object') return guarded(g, 'wh:' + iid, () => false, () => condHolds(g, w, { ctl: owner, src: iid }));
  switch (w) {
    case 'tapped': return !!s.cards[iid].tapped;
    case 'attacking': return !!attacking;
    case 'blocking': return isBlocking(g, iid);
    case 'battling': return !!attacking || isBlocking(g, iid) || (!!s.attack && s.attack.target === iid && !s.attack.blocked);
    case 'my_turn': return s.active === owner;
    case 'opp_turn': return s.active !== owner;
    case 'linked': return godMembers(s, iid).length > 1;
    default: return false;
  }
}

/** Does a conditional keyword group hold for battle-zone card `iid`? */
function groupHolds(g, iid, cd) {
  const s = g.s;
  const c = s.cards[iid];
  const owner = c.owner;
  switch (cd.when) {
    case 'wave_striker': {
      let n = 0;
      for (const pl of s.players) for (const x of pl.battle) if (x !== iid && defOf(g, x).kw.wave_striker) n++;
      return n >= cd.n;
    }
    case 'metamorph': return s.players[owner].mana.length >= cd.n;
    case 'accel': return c.gears.length > 0;
    case 'turbo_rush': return (s.breakers || []).some((x) => x !== iid && s.cards[x] && s.cards[x].owner === owner);
    case 'shield_force': return !!c.force && s.players[owner].shields.includes(c.force);
    default: return false;
  }
}

// Avoid recursive live-characteristic queries when no effect can add a race.
// Registry definitions never mutate; cache only their capability, never live state.
const raceSourceCache = new WeakMap();
function canAddRace(parts) {
  return (parts.statics || []).some((st) => st.static === 'add_race' || (st.parts && canAddRace(st.parts)))
    || (parts.conds || []).some((cd) => canAddRace(cd.parts))
    || (parts.grants || []).some(canAddRace);
}
function raceCanChange(g) {
  let sources = raceSourceCache.get(g.reg);
  if (!sources) {
    sources = new Set(Object.values(g.reg.defs).filter(canAddRace).map((d) => d.id));
    raceSourceCache.set(g.reg, sources);
  }
  return g.s.players.some((pl) => PROVIDER_ZONES.some((zone) => (pl[zone] || []).some((id) => {
    const linked = g.s.cards[id].god;
    return linked ? linked.some((member) => sources.has(defOf(g, member.id).id)) : sources.has(defOf(g, id).id);
  })))
    || g.s.until.some((u) => (u.grant && canAddRace(grantParts(u.grant))) || (u.dynamoParts && canAddRace(u.dynamoParts)));
}

/** Abilities a card has by itself (no scoped grants from other cards). */
function localParts(g, iid) {
  const s = g.s;
  const def = defOf(g, iid);
  if (!inBattle(s, iid)) return [def];
  const c = s.cards[iid];
  const out = [];
  for (const member of godMembers(s, iid)) {
    const d = defOf(g, member);
    out.push(d);
    for (const cd of d.conds) if (groupHolds(g, iid, cd)) out.push(cd.parts);
  }
  // The race receives shared abilities; the keyword only marks a sharing source.
  // Check eligibility only when another creature actually shares an ability.
  // Most boards have no donor, so avoid recursive race queries on that hot path.
  let receivesShare;
  for (const x of s.players[c.owner].battle) {
    if (x === iid) continue;
    const share = defOf(g, x).share;
    if (!share) continue;
    if (receivesShare === undefined) {
      const survivorRace = g.reg.survivorRace;
      receivesShare = !!(def.kw.survivor || (survivorRace && (def.races.includes(survivorRace)
        || (raceCanChange(g) && characteristics(g, iid).races.includes(survivorRace)))));
    }
    if (!receivesShare) break;
    out.push(share);
  }
  for (const gear of c.gears) out.push(...defOf(g, gear).grants);
  for (const u of s.until) {
    if (!u.grant) continue;
    if (u.iid === iid && (u.expires !== 'next_opp_turn_end' || u.active)) out.push(grantParts(u.grant));
    else if (u.scope && u.active && selPlayers(u.scope, u.owner, 'battle').includes(c.owner)
      && !(u.scope.notSelf && iid === u.src)
      && guarded(g, 'scope-grant:' + iid, () => false, () => matches(g, iid, u.scope, 'battle'))) out.push(grantParts(u.grant));
  }
  for (const u of s.until) if (u.iid === iid && u.dynamoParts) out.push(u.dynamoParts);
  return out;
}

/** Cards in play that may give scoped statics or cost modifiers. */
function providers(g) {
  const s = g.s;
  const out = [];
  let scopedModifier = false, dynamo = null;
  for (const u of s.until) {
    if (u.dynamoParts) { dynamo ||= new Set(); dynamo.add(u.iid); }
    if (!scopedModifier && u.scope && u.active) scopedModifier = grantParts(u.grant).statics.some((st) => st.scope !== undefined || st.static === 'cost');
  }
  for (const pl of s.players) {
    for (const z of PROVIDER_ZONES) {
      for (const id of pl[z]) {
        const d = defOf(g, id);
        const linked = s.cards[id].god;
        if ((linked ? linked.some((m) => defOf(g, m.id).provides) : d.provides) || (z === 'battle' && d.kw.survivor)
          || scopedModifier || dynamo?.has(id)) out.push(id);
      }
    }
  }
  return out;
}

/** Scoped statics and cost modifiers in play: [{ st, src, ctl }]. Turn-based `while` and `if` are checked here. */
export function scopedStatics(g) {
  const s = g.s;
  const out = [];
  for (const id of providers(g)) {
    const ctl = s.cards[id].owner;
    const ctx = { ctl, src: id };
    for (const parts of guarded(g, 'loc:' + id, () => [defOf(g, id)], () => localParts(g, id))) {
      for (const st of parts.statics) {
        if (st.scope === undefined && st.static !== 'cost') continue;
        if (!whileOk(g, id, st.while, isAttacking(g, id))) continue;
        if (st.if !== undefined && !guarded(g, 'if:' + id, () => false, () => condHolds(g, st.if, ctx))) continue;
        out.push({ st, src: id, ctl });
      }
    }
  }
  return out;
}

/** `each: 'attacking'` (「攻撃中、…のパワーは」): the static covers a scoped creature only while that creature attacks. */
function eachOk(st, attacking) {
  return st.each !== 'attacking' || !!attacking;
}

/** Does a scoped static apply to battle-zone creature `iid`? (its `while` was checked on the source) */
function applies(g, e, iid) {
  const sc = e.st.scope;
  if (!sc) return false;
  if (sc.zone !== undefined && sc.zone !== 'battle') return false;
  if (sc.self) return iid === e.src;
  if (sc.notSelf && iid === e.src) return false;
  const owner = g.s.cards[iid].owner;
  if (!selPlayers(sc, e.ctl, 'battle').includes(owner)) return false;
  return guarded(g, 'sc:' + iid, () => false, () => matches(g, iid, sc, 'battle'));
}

function mergeParts(list) {
  if (list.length === 1) return list[0];
  const out = { kw: {}, triggers: [], statics: [], replaces: [], era: [] };
  for (const p of list) {
    for (const [k, v] of Object.entries(p.kw)) mergeKw(out.kw, k, v);
    out.triggers.push(...p.triggers);
    out.statics.push(...p.statics);
    out.replaces.push(...p.replaces);
    out.era.push(...(p.era || []));
  }
  return out;
}

/**
 * Live abilities of `iid`: { kw, triggers, statics, replaces }. Cards
 * outside the battle zone have their printed abilities.
 */
export function effective(g, iid) {
  iid = rootOf(g.s, iid);
  const s = g.s;
  const def = defOf(g, iid);
  if (!inBattle(s, iid)) return def;
  return guarded(g, 'eff:' + iid, () => def, () => {
    const list = localParts(g, iid);
    const owner = s.cards[iid].owner;
    const ctx = { ctl: owner, src: iid };
    const extra = [];
    for (const parts of list) {
      for (const st of parts.statics) {
        if (st.static !== 'grant' || st.scope !== undefined) continue;
        if (!whileOk(g, iid, st.while, isAttacking(g, iid))) continue;
        if (st.if !== undefined && !condHolds(g, st.if, ctx)) continue;
        extra.push(st.parts);
      }
    }
    for (const e of scopedStatics(g)) if (e.st.static === 'grant' && eachOk(e.st, isAttacking(g, iid)) && applies(g, e, iid)) extra.push(e.st.parts);
    return mergeParts(list.concat(extra));
  });
}

/** Value of keyword `k` on `iid` (undefined when it does not have it). */
export function kwValue(g, iid, k) {
  return effective(g, iid).kw[k];
}

export function hasKw(g, iid, k) {
  const v = kwValue(g, iid, k);
  return v !== undefined && v !== false;
}

/**
 * Statics of kind `kind` that apply to battle-zone card `iid`: its own
 * (unscoped) ones and scoped ones from cards in play. [{ st, ctl, src }]
 */
export function staticsOn(g, iid, kind, attacking = isAttacking(g, iid)) {
  const s = g.s;
  if (!inBattle(s, iid)) return [];
  const out = [];
  const owner = s.cards[iid].owner;
  const ctx = { ctl: owner, src: iid };
  for (const st of effective(g, iid).statics) {
    if (st.static !== kind || st.scope !== undefined) continue;
    if (!whileOk(g, iid, st.while, attacking)) continue;
    if (st.if !== undefined && !guarded(g, 'if:' + iid, () => false, () => condHolds(g, st.if, ctx))) continue;
    out.push({ st, ctl: owner, src: iid });
  }
  for (const e of scopedStatics(g)) if (e.st.static === kind && eachOk(e.st, attacking) && applies(g, e, iid)) out.push(e);
  return out;
}

/** Current power (301): printed + statics + `until` modifiers + パワーアタッカー while attacking. */
export function power(g, iid, attacking = isAttacking(g, iid)) {
  iid = rootOf(g.s, iid);
  const s = g.s;
  const def = defOf(g, iid);
  let p = godMembers(s, iid).reduce((n, m) => n + (defOf(g, m).power || 0), 0);
  for (const u of s.until) if (u.iid === iid && typeof u.power === 'number') p += u.power;
  if (!inBattle(s, iid)) return p;
  return guarded(g, 'pow:' + iid, () => p, () => {
    for (const e of staticsOn(g, iid, 'power', attacking)) {
      p += e.st.n * (e.st.per ? countSel(g, e.st.per, { ctl: e.ctl, src: e.src }) : 1);
    }
    if (attacking) {
      const pa = kwValue(g, iid, 'power_attacker');
      if (pa) p += pa;
    }
    return p;
  });
}

/** 509.2: shields this creature breaks, capped at the shields left. */
export function breakCount(g, iid, shieldsLeft) {
  const b = kwValue(g, iid, 'breaker');
  let n = b === 'all' ? shieldsLeft : (b || 1);
  const per = kwValue(g, iid, 'breakerPer');
  if (b !== 'all' && per) {
    const ctx = { ctl: g.s.cards[iid].owner, src: iid };
    for (const sel of per) n += countSel(g, sel, ctx);
  }
  n += kwValue(g, iid, 'extra_breaks') || 0;
  for (const e of staticsOn(g, iid, 'break_multiplier')) n *= e.st.n;
  return Math.min(n, shieldsLeft);
}

/**
 * Cost to play card `iid` for player p (112): printed cost + cost statics
 * (`{ static: 'cost', action, n, scope?, per?, floor? }`: scoped ones from
 * cards in play, unscoped ones on the card itself) + シンパシー + ソウルシフト
 * (`opts.evo` = the chosen sources), never below the floor of a reduction
 * that applied (default 1), and never below the number of civilizations
 * (112.2b). Optional (`may`) and "up to" reductions are always taken in full.
 * `opts.free` (G・ゼロ, effects) costs 0.
 */
export function playCost(g, p, iid, opts = {}) {
  if (opts.free) return 0;
  const s = g.s;
  const def = defOf(g, iid);
  const action = def.type === 'spell' ? 'cast' : (def.type === 'creature' || def.type === 'evolution') ? 'summon' : null;
  let c = def.cost;
  let floor = 0;
  let reduced = false;
  const apply = (st, ctl, src) => {
    if (st.action !== undefined && st.action !== action) return;
    const n = st.n * (st.per ? countSel(g, st.per, { ctl, src }) : 1);
    c += n;
    if (n < 0) {
      floor = Math.max(floor, st.floor === undefined ? 1 : st.floor);
      reduced = true;
    }
  };
  for (const e of scopedStatics(g)) {
    if (e.st.static !== 'cost' || !e.st.scope) continue;
    if (!selPlayers(e.st.scope, e.ctl, 'hand').includes(p)) continue;
    if (!matchesDef(g, def, e.st.scope)) continue;
    apply(e.st, e.ctl, e.src);
  }
  for (const st of def.statics) {
    if (st.static !== 'cost' || st.scope) continue;
    if (st.if !== undefined && !condHolds(g, st.if, { ctl: p, src: iid })) continue;
    apply(st, p, iid);
  }
  const sym = def.kw.sympathy;
  if (sym) {
    const k = countSel(g, Object.assign({}, sym.filter, { zone: 'battle', side: 'self' }), { ctl: p, src: iid });
    if (k) {
      c -= k;
      floor = Math.max(floor, sym.min);
      reduced = true;
    }
  }
  if (def.kw.soul_shift && opts.evo && opts.evo.length) {
    let k = 0;
    for (const x of opts.evo) if (s.cards[x]) k += characteristics(g, x).cost;
    c -= k;
    floor = Math.max(floor, 1);
    reduced = true;
  }
  if (reduced) c = Math.max(c, floor);
  return Math.max(c, def.civs.length);
}

/** Replacement abilities of `iid` (live). */
export function replacesOf(g, iid) {
  return effective(g, iid).replaces;
}

/** Is `iid` denied action `what` ('attack' | 'attack_player' | 'block' | 'untap') by a lasting effect? */
export function denied(g, iid, what) {
  return g.s.until.some((u) => u.iid === iid && u.deny === what);
}

// ------------------------------------------------------------- attack and block legality

/** 301.5 召喚酔い: entered this turn, unless スピードアタッカー or evolution (801.3). */
export function isSick(g, iid) {
  iid = rootOf(g.s, iid);
  if (godMembers(g.s, iid).length > 1) return false;
  const def = defOf(g, iid);
  if (g.s.cards[iid].enteredTurn !== g.s.turn || isEvolutionDef(def)) return false;
  const kw = effective(g, iid).kw;
  return !kw.speed_attacker && !kw.unlock_attack;
}

/** Live creature characteristics; individual cards still retain printed definitions. */
export function characteristics(g, iid) {
  iid = rootOf(g.s, iid);
  const d = defOf(g, iid);
  if (!inBattle(g.s, iid)) return d;
  const defs = godMembers(g.s, iid).map((id) => defOf(g, id));
  const out = { ...d, ids: defs.map((x) => x.id), cost: defs.reduce((n, x) => n + x.cost, 0),
    civs: [...new Set(defs.flatMap((x) => x.civs))], races: [...new Set(defs.flatMap((x) => x.races))] };
  if (defs.some(isEvolutionDef)) out.type = 'evolution';
  if (!raceCanChange(g)) return out;
  return guarded(g, 'race:' + iid, () => out, () => {
    for (const e of staticsOn(g, iid, 'add_race')) {
      if (e.st.family) out.raceFamilies = [...new Set([...(out.raceFamilies || []), e.st.family])];
      else out.races.push(...[].concat(e.st.race));
    }
    out.races = [...new Set(out.races)];
    return out;
  });
}

/** 506.1: may this creature attack at all right now (ignoring targets)? */
export function attackCost(g, iid) {
  return kwValue(g, iid, 'attack_cost');
}

export function canPayAttackCost(g, iid) {
  const cost = attackCost(g, iid);
  return !cost || candidates(g, cost.sel, { ctl: g.s.cards[iid].owner, src: iid }).length >= cost.sel.count;
}

export function canAttackAtAll(g, iid, { paid = false } = {}) {
  const s = g.s;
  const c = s.cards[iid];
  if (!c || c.owner !== s.active || !inBattle(s, iid) || c.tapped || isSick(g, iid)) return false;
  const kw = effective(g, iid).kw;
  return (!kw.cannot_attack || !!kw.unlock_attack || !!kw.unlock_attack_player)
    && !denied(g, iid, 'attack') && (paid || !kw.attack_cost
      || candidates(g, kw.attack_cost.sel, { ctl: c.owner, src: iid }).length >= kw.attack_cost.sel.count || !!kw.unlock_attack);
}

/** Can `target` be attacked by `attacker`? (「攻撃されない」, 「クリーチャーを攻撃できない」) */
export function canBeAttackedBy(g, target, attacker) {
  const kw = effective(g, target).kw;
  if (kw.cannot_be_attacked_same_civ && characteristics(g, target).civs.some((c) => characteristics(g, attacker).civs.includes(c))) return false;
  if (kw.cannot_be_attacked || hasKw(g, attacker, 'cannot_attack_creature')) return false;
  return !(kw.cannot_be_attacked_by || []).some((by) => matches(g, attacker, by, 'battle'));
}

/** May `attacker` attack untapped `target`? (「タップされていないクリーチャーを攻撃できる」, or the target allows it) */
export function canAttackUntapped(g, attacker, target) {
  const kw = effective(g, attacker).kw;
  if (kw.attack_untapped || hasKw(g, target, 'attackable_untapped')) return true;
  return (kw.attack_untapped_of || []).some((by) => matches(g, target, by, 'battle'));
}

/** 「誰も闇のカードの「S・トリガー」を使えない」: is a card of this definition barred from S・トリガー by a creature in play? */
export function triggerDenied(g, def, player) {
  for (const pl of g.s.players) {
    for (const id of pl.battle) {
      const kw = effective(g, id).kw;
      if (g.s.cards[id].owner !== player && kw.deny_trigger_all) return true;
      const civs = kw.deny_trigger;
      if (civs && civs.some((c) => def.civs.includes(c))) return true;
    }
  }
  return false;
}

/** 「誰も光以外の呪文を唱えることができない」: is this spell barred from being cast by a creature in play? */
export function castBarred(g, def, p, iid) {
  if (def.type !== 'spell') return false;
  if (def.kw.cast_more_opp_shields && p !== undefined && g.s.players[opp(p)].shields.length <= g.s.players[p].shields.length) return true;
  if (def.kw.cast_cost && p !== undefined && candidates(g, def.kw.cast_cost.sel, { ctl: p, src: iid }).length < (typeof def.kw.cast_cost.sel.count === 'number' ? def.kw.cast_cost.sel.count : 1)) return true;
  for (const pl of g.s.players) {
    for (const id of pl.battle) {
      const only = kwValue(g, id, 'cast_only');
      if (only && !only.some((c) => def.civs.includes(c))) return true;
    }
  }
  return false;
}

/** 505.2: legal targets: 'player' and/or tapped opposing creatures (any with attack_untapped). */
export function attackTargets(g, iid, { paid = false } = {}) {
  if (!canAttackAtAll(g, iid, { paid })) return [];
  const s = g.s;
  const out = [];
  // These reads share one immutable position; reuse its live keyword bundle.
  const kw = effective(g, iid).kw, only = kw.attack_only;
  if (!only && (!kw.cannot_attack_player || kw.unlock_attack || kw.unlock_attack_player) && !denied(g, iid, 'attack_player')) out.push('player');
  const creatureAttackAllowed = (paid || !kw.attack_cost
    || candidates(g, kw.attack_cost.sel, { ctl: s.cards[iid].owner, src: iid }).length >= kw.attack_cost.sel.count)
    && (!kw.cannot_attack || kw.unlock_attack);
  for (const t of s.players[opp(s.cards[iid].owner)].battle) {
    if (only && !matches(g, t, only, 'battle')) continue;
    if (creatureAttackAllowed
      && (s.cards[t].tapped || canAttackUntapped(g, iid, t)) && canBeAttackedBy(g, t, iid)) out.push(t);
  }
  const focused = out.filter((t) => t !== 'player' && attackFocus(g, t));
  return focused.length ? focused : out;
}

/** May `blocker` block `attacker`? */
export function canBlock(g, blocker, attacker) {
  const s = g.s;
  if (s.cards[blocker].tapped) return false;
  const kw = effective(g, blocker).kw;
  if (kw.cannot_block || denied(g, blocker, 'block')) return false;
  if (!kw.blocker
    && !(kw.blocker_civ && matches(g, attacker, { civ: kw.blocker_civ }, 'battle'))
    && !(kw.blocker_of && kw.blocker_of.some((filter) => matches(g, attacker, filter, 'battle')))) return false;
  for (const by of kwValue(g, attacker, 'unblockable_by') || []) if (matches(g, blocker, by, 'battle')) return false;
  return true;
}

/** ステルス: the attacker is unblockable while the opponent has a mana card of the civilization. */
function stealthy(g, attacker, civs = kwValue(g, attacker, 'stealth')) {
  if (!civs) return false;
  const s = g.s;
  return s.players[opp(s.cards[attacker].owner)].mana.some((m) => civs.some((c) => defOf(g, m).civs.includes(c)));
}

/** 507.1: untapped ブロッカー of the defender that may block, unless the attacker is unblockable. */
export function blockersFor(g, attacker) {
  const kw = effective(g, attacker).kw;
  if (kw.unblockable || (g.s.attack && g.s.attack.target !== 'player' && kw.unblockable_creature) || stealthy(g, attacker, kw.stealth || null)) return [];
  const s = g.s;
  const forced = s.until.filter((u) => u.iid === attacker && u.forceBlock).at(-1);
  return s.players[opp(s.cards[attacker].owner)].battle.filter((c) => (!forced || (!forced.forceBlockGone && forced.forceBlock === c)) && canBlock(g, c, attacker));
}

export function attackFocus(g, id) {
  const kw = effective(g, id).kw;
  return !!kw.attack_focus || (!!kw.attack_focus_once && g.s.active !== g.s.cards[id].owner
    && g.s.cards[id].tapped && g.s.cards[id].attackedTurn !== g.s.turn);
}

/** A shield owner's choice-changing rule never reveals the shield's identity. */
export function shieldChooser(g, chooser, owner) {
  if (chooser === owner) return chooser;
  if (g.s.players[owner].battle.some((id) => hasKw(g, id, 'shield_owner_chooses'))
    || g.s.players[chooser].battle.some((id) => hasKw(g, id, 'shield_opponent_chooses'))) return owner;
  return chooser;
}

/** must_attack creatures of the active player that can legally attack now. */
export function mustAttackers(g) {
  const s = g.s;
  return s.players[s.active].battle.filter((c) => {
    const targets = attackTargets(g, c);
    return targets.length > 0 && (hasKw(g, c, 'must_attack') || targets.some((t) => t !== 'player' && attackFocus(g, t)));
  });
}
