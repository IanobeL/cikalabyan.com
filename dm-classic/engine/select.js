// Selectors (docs/EFFECT-TAGS.md §3): which cards an effect, a condition, a
// static's `per` / `scope`, or a cost modifier is about. Matching reads tags
// only; power and keywords of battle-zone cards are the live values (statics,
// cross gear, granted abilities), everything else uses the printed tags.
//
// Defaults: zone 'battle'; side 'any' in the battle zone and 'self' in every
// other zone (an unqualified クリーチャー means any creature, an unqualified
// 手札 / マナ / シールド means your own); count 1; chooser 'self'.

import { attackTargets, characteristics, hasKw, isAttacking, power } from './statics.js';
import { defOf, godMembers, inBattle, isCreatureType, isEvolutionDef, isGearType, opp, rootOf, transitCards, zoneOf } from './state.js';

export const SEL_ZONES = {
  battle: 'battle', mana: 'mana', hand: 'hand', grave: 'grave', shield: 'shields', deck: 'deck', gear: 'gear', castle: 'castle'
};
export const FAMILIES = new Set(['dragon', 'cyber', 'knight']);

export function anyOf(v, fn) {
  return (Array.isArray(v) ? v : [v]).some(fn);
}

export function inRange(v, r) {
  if (typeof r === 'number') return v === r;
  const [lo, hi] = r;
  return (typeof lo !== 'number' || v >= lo) && (typeof hi !== 'number' || v <= hi);
}

function typeIs(def, t) {
  if (t === 'creature') return isCreatureType(def);
  if (t === 'gear' || t === 'cross_gear') return isGearType(def);
  if (t === 'card') return true;
  return def.type === t;
}

/** Printed-tag filters of a selector against a definition (no zone, no live values). */
export function matchesDef(g, def, sel, skipAnyOf = false) {
  if (sel.type !== undefined && !anyOf(sel.type, (t) => typeIs(def, t))) return false;
  if (sel.civ !== undefined && !anyOf(sel.civ, (v) => def.civs.includes(v))) return false;
  if (sel.notCiv !== undefined && anyOf(sel.notCiv, (v) => def.civs.includes(v))) return false;
  if (sel.multicolor !== undefined && (def.civs.length > 1) !== !!sel.multicolor) return false;
  if (sel.race !== undefined && !anyOf(sel.race, (r) => def.races.includes(r))) return false;
  if (sel.raceFamily !== undefined || sel.family !== undefined) {
    for (const key of ['raceFamily', 'family']) {
      if (sel[key] !== undefined && !anyOf(sel[key], (f) => def.raceFamilies?.includes(f) || def.races.some((r) => g.reg.families[f] && g.reg.families[f].has(r)))) return false;
    }
  }
  if (sel.ids !== undefined && !(def.ids || [def.id]).some((id) => sel.ids.includes(id))) return false;
  if (sel.evolution !== undefined && isEvolutionDef(def) !== !!sel.evolution) return false;
  if (sel.cost !== undefined && !inRange(def.cost, sel.cost)) return false;
  if (!skipAnyOf && sel.anyOf !== undefined && !sel.anyOf.some((sub) => matchesDef(g, def, sub))) return false;
  return true;
}

/** Does card `id` (in `zone`) match the selector filters? */
export function matches(g, id, sel, zone) {
  if (sel.canAttack && !attackTargets(g, id).length) return false;
  const def = zone === 'battle' ? characteristics(g, id) : defOf(g, id);
  const c = g.s.cards[id];
  if (!matchesDef(g, def, sel, true)) return false;
  if (sel.power !== undefined) {
    if (!isCreatureType(def)) return false;
    const pw = zone === 'battle' ? power(g, id, isAttacking(g, id)) : def.power;
    if (!inRange(pw || 0, sel.power)) return false;
  }
  if (sel.tapped !== undefined && !!c.tapped !== !!sel.tapped) return false;
  if (sel.has !== undefined && !(zone === 'battle' ? hasKw(g, id, sel.has) : !!def.kw[sel.has])) return false;
  if (sel.anyOf !== undefined && !sel.anyOf.some((sub) => matches(g, id, sub, zone))) return false;
  if (sel.not !== undefined && matches(g, id, sel.not, zone)) return false;
  return true;
}

/** Players a selector looks at, from the controller's point of view. */
export function selPlayers(sel, ctl, zone) {
  const side = sel.side || (zone === 'battle' ? 'any' : 'self');
  return side === 'self' ? [ctl] : side === 'opp' ? [opp(ctl)] : [ctl, opp(ctl)];
}

/** Zones a selector scans: a battle-zone selector that names cross gear also scans the gear zone. */
function scanZones(sel, zone) {
  if (zone !== 'battle' || sel.type === undefined) return [zone];
  const types = Array.isArray(sel.type) ? sel.type : [sel.type];
  const out = [];
  if (types.some((t) => t !== 'gear' && t !== 'cross_gear')) out.push('battle');
  if (types.some((t) => t === 'gear' || t === 'cross_gear')) out.push('gear');
  return out;
}

/**
 * Cards matching a selector, from the controller's point of view
 * (ctx = { ctl, src }). Broken shields waiting for S・トリガー decisions are
 * skipped; a resolving spell never selects itself.
 */
export function candidates(g, sel, ctx) {
  const s = g.s;
  if (sel.side === 'chosen_owner') {
    const owner = s.scratch?.[ctx.aid]?.chosenOwner;
    if (owner === undefined) return [];
    sel = { ...sel, side: owner === ctx.ctl ? 'self' : 'opp' };
  }
  ctx = { ...ctx, src: rootOf(s, ctx.src) };
  if (Array.isArray(sel.zone)) return [...new Set(sel.zone.flatMap((zone) => candidates(g, { ...sel, zone }, ctx)))];
  if (sel.zone === 'under') {
    const c = s.cards[ctx.src];
    return c && (zoneOf(s, ctx.src) === 'battle' || zoneOf(s, ctx.src) === 'gear')
      ? godMembers(s, ctx.src).flatMap((id) => s.cards[id].under).filter((id) => matches(g, id, sel, 'under')) : [];
  }
  const zone = SEL_ZONES[sel.zone || 'battle'];
  if (sel.self) return zoneOf(s, ctx.src) === zone ? [ctx.src] : [];
  if (sel.ref === 'attacker') return s.attack && inBattle(s, s.attack.attacker) ? [s.attack.attacker] : [];
  if (sel.ref === 'blocker' || sel.ref === 'attack_target') {
    const id = s.attack && (sel.ref === 'blocker' ? s.attack.blocked : s.attack.target);
    return id && inBattle(s, id) ? [id] : [];
  }
  if (sel.ref === 'rest') {
    // the cards an earlier step looked at or revealed and no step took
    const l = s.looking && s.looking.p === ctx.ctl ? s.looking.cards : [];
    return l.filter((id) => zoneOf(s, id) === 'deck' && matches(g, id, sel, 'deck'));
  }
  if (sel.ref === 'it' || sel.ref?.startsWith('saved:')) {
    const zones = scanZones(sel, zone);
    const scr = s.scratch && ctx.aid ? s.scratch[ctx.aid] : null;
    const refs = sel.ref === 'it' ? scr?.it : scr?.saved?.[sel.ref.slice(6)];
    return (refs || []).filter((id) => s.cards[id] && zones.includes(zoneOf(s, id)) && matches(g, id, sel, zoneOf(s, id)));
  }
  const selectedNames = sel.sameNameAs === 'it' ? (s.scratch?.[ctx.aid]?.chosen || []).map((d) => d.id) : null;
  if (selectedNames && sel.nameGroups) for (const group of sel.nameGroups) if (group.some((id) => selectedNames.includes(id))) selectedNames.push(...group);
  const players = selPlayers(sel, ctx.ctl, zone);
  const hidden = zone === 'shields' ? transitCards(s) : [];
  const srcIsSpell = !!s.cards[ctx.src] && defOf(g, ctx.src).type === 'spell';
  const out = [];
  for (const p of players) {
    for (const z of scanZones(sel, zone)) {
      for (const id of s.players[p][z]) {
        if (sel.exclude && s.scratch?.[ctx.aid]?.saved?.[sel.exclude]?.includes(id)) continue;
        if (hidden.includes(id)) continue;
        if (selectedNames && !selectedNames.includes(defOf(g, id).id)) continue;
        if (id === ctx.src && (sel.notSelf || srcIsSpell)) continue;
        if (matches(g, id, sel, z)) out.push(id);
      }
    }
  }
  if (sel.extreme === 'lowest_power' && out.length) {
    const low = Math.min(...out.map((id) => power(g, id, isAttacking(g, id))));
    return out.filter((id) => power(g, id, isAttacking(g, id)) === low);
  }
  return out;
}

/** Number of cards matching a selector (for `per`, conditions and sympathy). */
export function countSel(g, sel, ctx) {
  const ids = candidates(g, sel, ctx);
  return sel.distinct === 'civ' ? new Set(ids.flatMap((id) => defOf(g, id).civs)).size : ids.length;
}
