// Conditions (`if`) on triggered abilities, effect nodes, statics, keywords,
// replacements and G・ゼロ. A condition is an object; every key must hold:
//
//   <zone>: { side?, <selector filters>, min?, max?, every? }   zone = battle | mana | hand | grave | shield | deck | gear
//            count of matching cards (selector defaults: side 'any' in the
//            battle zone, 'self' elsewhere); min defaults to 1 unless max is
//            given; `every: <filter>` = every such card matches the filter
//   self:    { <selector filters> }  the source itself matches (「パワーがN以上の時」 = { power: [N, null] })
//   power:   [lo, hi] | n     the source creature's current power
//   turn:    'self' | 'opp'   whose turn it is (from the controller's view)
//   crossed: boolean          the source creature has cross gear / the source gear is crossed
//   tapped:  boolean          the source is tapped
//   compare: { gt: [<selector>, <selector>] }   the first selector counts more cards than the second
//   not:     <condition>
//   anyOf:   [<condition>…]   at least one holds
//   allOf:   [<condition>…]   all hold
//
// ctx = { ctl, src }: the controller and the card the ability belongs to.

import { candidates, countSel, inRange, matches, matchesDef, SEL_ZONES } from './select.js';
import { isAttacking, power } from './statics.js';
import { defOf, godMembers, inBattle, rootOf, zoneOf } from './state.js';

const COUNT_FIELDS = new Set(['min', 'max', 'every']);
const SEL_FILTERS = new Set([
  'self', 'side', 'type', 'civ', 'notCiv', 'multicolor', 'race', 'raceFamily', 'family', 'ids', 'evolution', 'power', 'cost', 'tapped', 'has', 'notSelf', 'anyOf', 'not'
]);

function isCrossed(g, src) {
  const s = g.s;
  const c = s.cards[src];
  if (!c) return false;
  if (c.gears && c.gears.length) return true;
  const pl = s.players[c.owner];
  return pl.gear.includes(src) && pl.battle.some((cr) => s.cards[cr].gears.includes(src));
}

/** Does `cond` hold now? (null / undefined = always) */
export function condHolds(g, cond, ctx) {
  if (!cond) return true;
  const s = g.s;
  ctx = { ...ctx, src: rootOf(s, ctx.src) };
  for (const [k, v] of Object.entries(cond)) {
    if (SEL_ZONES[k]) {
      const sel = Object.assign({ zone: k }, v);
      delete sel.min;
      delete sel.max;
      delete sel.every;
      if (v.every !== undefined) {
        const all = candidates(g, sel, ctx);
        if (!all.every((id) => matches(g, id, v.every, SEL_ZONES[k]))) return false;
        if (v.min === undefined && v.max === undefined) continue;
      }
      const n = countSel(g, sel, ctx);
      const min = v.min !== undefined ? v.min : (v.max !== undefined ? 0 : 1);
      if (n < min) return false;
      if (v.max !== undefined && n > v.max) return false;
    } else if (k === 'compare') {
      const [a, b] = v.gt;
      if (!(countSel(g, a, ctx) > countSel(g, b, ctx))) return false;
    } else if (k === 'linked') {
      const members = godMembers(s, ctx.src);
      if (typeof v === 'boolean') { if ((members.length > 1) !== v) return false; }
      else {
        if (members.length < (v.min || 2)) return false;
        if (v.ids && !v.ids.every((id) => members.some((m) => defOf(g, m).id === id))) return false;
      }
    } else if (k === 'highestPower') {
      const best = (p) => Math.max(0, ...s.players[p].battle.map((id) => power(g, id)));
      if (best(ctx.ctl) <= best(1 - ctx.ctl)) return false;
    } else if (k === 'chosenPowerLessThanSelf') {
      const ids = s.scratch?.[ctx.aid]?.it || [];
      if (!inBattle(s, ctx.src) || ids.reduce((n, id) => n + power(g, id), 0) >= power(g, ctx.src)) return false;
    } else if (k === 'chosenMovedTo') {
      const scr = s.scratch?.[ctx.aid], ids = scr?.it || [];
      if (!ids.length || !ids.every(id => scr.moved?.[id]?.includes(SEL_ZONES[v]))) return false;
    } else if (k === 'chosen') {
      const chosen = s.scratch?.[ctx.aid]?.chosen || [];
      if (!chosen.length || !chosen.every((def) => matchesDef(g, def, v))) return false;
    } else if (k === 'attack_target' || k === 'battle_opponent') {
      const attack = s.attack;
      let id = attack?.target;
      if (k === 'battle_opponent') {
        const battle = s.battle;
        id = ctx.src === battle?.a ? battle.b : ctx.src === battle?.b ? battle.a : null;
      }
      if (!id || !inBattle(s, id) || !matches(g, id, v, 'battle')) return false;
    } else if (k === 'drawn') {
      const player = v.side === 'opp' ? 1 - ctx.ctl : ctx.ctl;
      if ((s.drawHistory?.[player] || 0) < v.min) return false;
    } else if (k === 'self') {
      if (!s.cards[ctx.src] || !matches(g, ctx.src, v, zoneOf(s, ctx.src))) return false;
    } else if (k === 'power') {
      if (!inBattle(s, ctx.src) || !inRange(power(g, ctx.src, isAttacking(g, ctx.src)), v)) return false;
    } else if (k === 'turn') {
      if ((s.active === ctx.ctl) !== (v === 'self')) return false;
    } else if (k === 'crossed') {
      if (isCrossed(g, ctx.src) !== !!v) return false;
    } else if (k === 'tapped') {
      if (!s.cards[ctx.src] || !!s.cards[ctx.src].tapped !== !!v) return false;
    } else if (k === 'not') {
      if (condHolds(g, v, ctx)) return false;
    } else if (k === 'anyOf') {
      if (!v.some((c) => condHolds(g, c, ctx))) return false;
    } else if (k === 'allOf') {
      if (!v.every((c) => condHolds(g, c, ctx))) return false;
    } else {
      return false;
    }
  }
  return true;
}

const rangeOk = (r) => typeof r === 'number' || (Array.isArray(r) && r.length === 2 && r.every((x) => x === null || x === 'any' || typeof x === 'number'));

/** Why a condition is outside the engine (null when supported). `selProblem` checks the selector part. */
export function condProblem(cond, selProblem) {
  if (!cond || typeof cond !== 'object' || Array.isArray(cond)) return 'bad condition';
  const keys = Object.keys(cond);
  if (!keys.length) return 'empty condition';
  for (const k of keys) {
    const v = cond[k];
    if (SEL_ZONES[k]) {
      if (!v || typeof v !== 'object' || Array.isArray(v)) return 'bad condition count';
      for (const f of Object.keys(v)) if (!COUNT_FIELDS.has(f) && !SEL_FILTERS.has(f)) return 'unsupported condition field ' + f;
      if (v.min !== undefined && !(Number.isInteger(v.min) && v.min >= 0)) return 'bad condition min';
      if (v.max !== undefined && !(Number.isInteger(v.max) && v.max >= 0)) return 'bad condition max';
      const sel = Object.assign({ zone: k }, v);
      delete sel.min;
      delete sel.max;
      delete sel.every;
      const why = selProblem(sel) || (v.every !== undefined ? selProblem(v.every) : null);
      if (why) return why;
    } else if (k === 'compare') {
      if (!v || typeof v !== 'object' || Object.keys(v).join() !== 'gt' || !Array.isArray(v.gt) || v.gt.length !== 2) return 'bad condition compare';
      for (const sub of v.gt) {
        const why = selProblem(sub);
        if (why) return why;
      }
    } else if (k === 'linked') {
      if (typeof v !== 'boolean' && (!v || typeof v !== 'object' || Array.isArray(v)
        || Object.keys(v).some((x) => !['ids', 'min'].includes(x))
        || (v.ids !== undefined && (!Array.isArray(v.ids) || !v.ids.length || v.ids.some((id) => typeof id !== 'string')))
        || (v.min !== undefined && (!Number.isInteger(v.min) || v.min < 2)))) return 'bad linked condition';
    } else if (k === 'highestPower' || k === 'chosenPowerLessThanSelf') {
      if (v !== true) return 'bad power comparison';
    } else if (k === 'chosenMovedTo') {
      if (!['grave', 'mana', 'hand', 'battle'].includes(v)) return 'bad chosen zone';
    } else if (k === 'chosen') {
      if (!v || typeof v !== 'object' || Array.isArray(v) || !Object.keys(v).length) return 'bad chosen condition';
      const identity = new Set(['type', 'civ', 'notCiv', 'multicolor', 'race', 'raceFamily', 'family', 'ids', 'evolution', 'cost']);
      if (Object.keys(v).some((key) => !identity.has(key))) return 'unsupported chosen filter';
      const why = selProblem(v);
      if (why) return why;
    } else if (k === 'attack_target' || k === 'battle_opponent') {
      if (!v || typeof v !== 'object' || Array.isArray(v) || !Object.keys(v).length
        || Object.keys(v).some((key) => !['type', 'civ', 'race', 'raceFamily', 'family', 'power', 'cost', 'has', 'evolution'].includes(key))) return 'bad combat condition';
      const why = selProblem(v);
      if (why) return why;
    } else if (k === 'drawn') {
      if (!v || Object.keys(v).some((key) => !['side', 'min'].includes(key)) || !['self', 'opp'].includes(v.side) || !Number.isInteger(v.min) || v.min < 1) return 'bad drawn condition';
    } else if (k === 'self') {
      const why = selProblem(v);
      if (why) return why;
    } else if (k === 'power') {
      if (!rangeOk(v)) return 'bad condition power';
    } else if (k === 'turn') {
      if (v !== 'self' && v !== 'opp') return 'bad condition turn';
    } else if (k === 'crossed' || k === 'tapped') {
      if (typeof v !== 'boolean') return 'bad condition ' + k;
    } else if (k === 'not') {
      const why = condProblem(v, selProblem);
      if (why) return why;
    } else if (k === 'anyOf' || k === 'allOf') {
      if (!Array.isArray(v) || !v.length) return 'bad condition ' + k;
      for (const c of v) {
        const why = condProblem(c, selProblem);
        if (why) return why;
      }
    } else {
      return 'unsupported condition ' + k;
    }
  }
  return null;
}
