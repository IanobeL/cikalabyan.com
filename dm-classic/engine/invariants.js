// checkInvariants(state, registry?): structural checks, returns a list of
// problems (empty when the state is sound). The registry, when given, adds
// card-type checks.

import { nodeProblem } from './compile.js';
import { PHASES, ZONES, isCreatureType, isEvolutionDef, isGearType } from './state.js';

const KINDS = new Set(['value', 'block', 'breakShields', 'trigger', 'target', 'yesNo', 'evolveSource', 'ninja', 'mode', 'saver', 'godLink', 'godLeave', 'godAttack']);
const LISTS = ['delayed', 'breakers', 'silenced', 'sbaSaved'];
const EXPIRES = new Set(['turn_end', 'leave', 'next_turn', 'next_opp_turn_end']);

export function checkInvariants(s, reg) {
  const errs = [];
  const err = (m) => errs.push(m);
  if (!s || typeof s !== 'object') return ['state is not an object'];
  if (s.v !== 2) err('state version must be 2');
  if (typeof s.dataVersion !== 'string') err('dataVersion missing');
  if (!Number.isInteger(s.rng) || s.rng < 0 || s.rng > 0xFFFFFFFF) err('rng must be a uint32');
  if (!Number.isInteger(s.turn) || s.turn < 1) err('bad turn ' + s.turn);
  if (s.active !== 0 && s.active !== 1) err('bad active player');
  if (s.firstPlayer !== 0 && s.firstPlayer !== 1) err('bad first player');
  if (!Array.isArray(s.extraTurns) || s.extraTurns.some((p) => p !== 0 && p !== 1)) err('bad extraTurns');
  if (!PHASES.includes(s.phase)) err('bad phase ' + s.phase);
  if (typeof s.charged !== 'boolean') err('charged must be a boolean');
  if (s.shieldBreakHistory !== undefined && (!Array.isArray(s.shieldBreakHistory) || s.shieldBreakHistory.length !== 2 || s.shieldBreakHistory.some((n) => !Number.isInteger(n) || n < 0))) err('bad shield break history');
  if (!Array.isArray(s.until)) err('until must be a list');
  if (s.watchers !== undefined && (!Array.isArray(s.watchers) || s.watchers.some((w) => !w || !s.cards?.[w.src] || ![0, 1].includes(w.ctl) || w.turn !== s.turn || nodeProblem({ op: 'watch', until: 'turn_end', ability: w.ab })))) err('bad event watchers');
  if (s.battle && (!s.cards?.[s.battle.a] || !s.cards?.[s.battle.b] || s.battle.a === s.battle.b)) err('bad battle context');
  if (s.drawHistory !== undefined && (!Array.isArray(s.drawHistory) || s.drawHistory.length !== 2 || s.drawHistory.some((n) => !Number.isInteger(n) || n < 0))) err('bad draw history');
  if (!Array.isArray(s.queue)) err('queue must be a list');
  for (const k of LISTS) if (!Array.isArray(s[k])) err(k + ' must be a list');
  if (!s.cards || typeof s.cards !== 'object') return errs.concat('cards missing');
  if (!Array.isArray(s.players) || s.players.length !== 2) return errs.concat('need two players');

  // Every instance sits in exactly one zone of its owner.
  const where = new Map();
  const seen = (id, label, p) => {
    if (where.has(id)) err(id + ' in two zones: ' + where.get(id) + ' and ' + label);
    where.set(id, label);
    const c = s.cards[id];
    if (!c) err('unknown instance ' + id);
    else if (c.owner !== p) err(id + ' is in P' + (p + 1) + ' ' + label + ' but owned by P' + (c.owner + 1));
  };
  s.players.forEach((pl, p) => {
    for (const z of ZONES.concat(['pool'])) if (!Array.isArray(pl[z])) err('P' + (p + 1) + ' zone ' + z + ' missing');
    for (const z of ZONES) for (const id of pl[z] || []) seen(id, z, p);
    const gods = [];
    for (const id of pl.battle || []) {
      const c = s.cards[id];
      if (!c?.god) continue;
      if (!Array.isArray(c.god) || c.god.length < 2 || !c.god.some((m) => m.id === id)) { err('invalid God group ' + id); continue; }
      const occupied = new Set();
      if (new Set(c.god.map((m) => m.id)).size !== c.god.length) err('duplicate God member ' + id);
      for (const m of c.god) {
        if (!Number.isInteger(m.x) || !Number.isInteger(m.y) || occupied.has(m.x + ':' + m.y)) err('overlapping/invalid God geometry ' + id);
        occupied.add(m.x + ':' + m.y);
        if (m.id === id) continue;
        seen(m.id, 'linked', p);
        gods.push(m.id);
        if (s.cards[m.id]?.godRoot !== id) err('invalid God root pointer ' + m.id);
        if (s.cards[m.id]?.god) err('nested God root ' + m.id);
      }
      if (reg) {
        const delta = { left: [-1, 0], right: [1, 0], top: [0, -1], bottom: [0, 1] };
        const joins = (a, b) => {
          const da = reg.defs[s.cards[a.id]?.def], db = reg.defs[s.cards[b.id]?.def];
          return !!da?.kw.god_link?.links.some((l) => l.ids.includes(db?.id)
            && a.x - b.x === delta[l.side][0] && a.y - b.y === delta[l.side][1]);
        };
        const connected = new Set([c.god[0].id]);
        for (let n = 0; n < c.god.length; n++) for (const a of c.god) {
          if (connected.has(a.id)) for (const b of c.god) if (joins(a, b) || joins(b, a)) connected.add(b.id);
        }
        if (connected.size !== c.god.length) err('disconnected God group ' + id);
      }
    }
    for (const top of (pl.battle || []).concat(gods, pl.gear || [], pl.shields || [])) {
      const c = s.cards[top];
      if (!c) continue;
      for (const u of c.under) {
        seen(u, 'under', p);
        const uc = s.cards[u];
        if (uc && uc.under.length) err('evolution source ' + u + ' has its own sources');
        if (uc && uc.tapped) err('evolution source ' + u + ' is tapped');
      }
    }
    for (const z of ['deck', 'hand', 'shields', 'grave']) {
      for (const id of pl[z] || []) {
        const c = s.cards[id];
        if (c && c.tapped) err(id + ' is tapped in ' + z);
      }
    }
    for (const z of ['deck', 'hand', 'mana', 'grave', 'castle']) {
      for (const id of pl[z] || []) {
        const c = s.cards[id];
        if (c && c.under.length) err(id + ' has evolution sources outside the battle zone');
      }
    }
    for (const top of pl.battle || []) {
      const c = s.cards[top];
      if (!c || !Array.isArray(c.gears)) continue;
      if (new Set(c.gears).size !== c.gears.length) err(top + ' has the same gear twice');
      for (const gr of c.gears) if (!(pl.gear || []).includes(gr)) err(top + ' is crossed with ' + gr + ', which is not in the owner gear zone');
    }
    for (const gr of pl.gear || []) {
      const n = (pl.battle || []).filter((cr) => s.cards[cr] && (s.cards[cr].gears || []).includes(gr)).length;
      if (n > 1) err('gear ' + gr + ' is crossed to two creatures');
    }
    for (const id of pl.castle || []) {
      const c = s.cards[id];
      const resolving = (s.queue || []).some((t) => t.t === 'castleRelease' && (t.castles || []).includes(id));
      if (c && !(pl.shields || []).includes(c.fortify) && !resolving) err('castle ' + id + ' does not fortify a shield of its owner');
    }
    const pool = pl.pool || [];
    if (new Set(pool).size !== pool.length) err('P' + (p + 1) + ' pool has duplicates');
    for (const id of pool) {
      if (!(pl.mana || []).includes(id)) err('pool card ' + id + ' is not in the mana zone');
      else if (!s.cards[id].tapped) err('pool card ' + id + ' is untapped');
    }
    if (pool.length && p !== s.active) err('P' + (p + 1) + ' has a pool outside their turn');
  });
  for (const id of Object.keys(s.cards)) {
    const c = s.cards[id];
    if (!where.has(id)) err(id + ' is in no zone');
    if (c.owner !== 0 && c.owner !== 1) err(id + ' has a bad owner');
    if (typeof c.tapped !== 'boolean') err(id + ' tapped must be a boolean');
    if (!Number.isInteger(c.enteredTurn) || c.enteredTurn > s.turn) err(id + ' has a bad enteredTurn');
    if (!Array.isArray(c.under)) err(id + ' under must be a list');
    if (c.godRoot && where.get(id) !== 'linked') err('God member outside linked group ' + id);
    if (c.god && where.get(id) !== 'battle') err('God root outside battle ' + id);
    if (!Array.isArray(c.gears)) err(id + ' gears must be a list');
    else if (c.gears.length && where.get(id) !== 'battle') err(id + ' has cross gear outside the battle zone');
    if (reg) {
      const def = reg.defs[c.def];
      if (!def) err(id + ' has unknown card ' + c.def);
      else if (where.get(id) === 'battle') {
        if (!isCreatureType(def)) err(id + ' in the battle zone is not a creature');
        // 801.4 reconstruction can leave a non-evolution creature above retained cards.
      } else if (where.get(id) === 'gear') {
        if (!isGearType(def)) err(id + ' in the gear zone is not a cross gear');
      } else if (where.get(id) === 'castle') {
        if (def.type !== 'castle') err(id + ' in the castle zone is not a castle');
      }
    }
  }
  for (const u of s.until || []) {
    if (u && u.scope) {
      if (u.iid !== undefined || ![0, 1].includes(u.owner) || !s.cards[u.src] || typeof u.active !== 'boolean'
        || (u.expires === 'turn_end' && !u.active)
        || nodeProblem({ op: 'grant_scope', scope: u.scope, ability: u.grant, until: u.expires })) err('bad scoped modifier');
      continue;
    }
    if (!u || where.get(u.iid) !== 'battle') err('modifier on a card outside the battle zone: ' + (u && u.iid));
    else {
      const kinds = (typeof u.power === 'number' ? 1 : 0) + (u.grant && typeof u.grant === 'object' ? 1 : 0) + (typeof u.deny === 'string' ? 1 : 0) + (typeof u.forceBlock === 'string' && !!s.cards[u.forceBlock] ? 1 : 0);
      if (kinds !== 1) err('modifier needs exactly one of power / grant / deny');
      if (u.forceBlockGone !== undefined && (!u.forceBlock || typeof u.forceBlockGone !== 'boolean')) err('bad departed forced blocker marker');
      if (u.expires === 'next_opp_turn_end' && (!u.grant || ![0, 1].includes(u.owner) || typeof u.active !== 'boolean')) err('bad next opponent turn modifier');
      if (!EXPIRES.has(u.expires)) err('bad modifier expiry ' + u.expires);
    }
  }

  // Game over, flow and pending choice.
  const over = s.winner !== null;
  if (![null, 0, 1, 'draw'].includes(s.winner)) err('bad winner ' + s.winner);
  if (over !== (s.phase === 'over')) err('phase "over" must match the winner');
  if (over) {
    if (s.pending) err('pending choice after the game is over');
    if (s.queue && s.queue.length) err('queued tasks after the game is over');
    if (s.attack) err('attack after the game is over');
    if (!s.reason) err('game over without a reason');
  } else {
    if (s.reason !== null) err('reason set while the game runs');
    if (!s.pending && s.queue && s.queue.length) err('queued tasks with no pending choice');
    if ((s.phase === 'draw' || s.phase === 'end') && !s.pending) err('transient phase ' + s.phase + ' with no pending choice');
    if (s.phase === 'untap' && !s.pending) {
      const pl = s.players[s.active];
      if (!pl.battle.concat(pl.mana).some((c) => s.cards[c] && s.cards[c].tapped)) err('untap step with nothing left to untap');
    }
  }
  const pd = s.pending;
  if (pd) {
    if (pd.kind === 'value' && (!['race', 'civ', 'number'].includes(pd.valueType) || pd.min !== 1 || pd.max !== 1 || (pd.valueType === 'number' && (pd.minValue !== 0 || (pd.maxValue !== null && (!Number.isSafeInteger(pd.maxValue) || pd.maxValue < 0)))))) err('bad scalar choice');
    if (!KINDS.has(pd.kind)) err('bad pending kind ' + pd.kind);
    if (pd.player !== 0 && pd.player !== 1) err('bad pending player');
    if (!Array.isArray(pd.options)) err('pending options must be a list');
    else if (!Number.isInteger(pd.min) || !Number.isInteger(pd.max) || pd.min < 0 || pd.min > pd.max || pd.max > pd.options.length) err('bad pending min/max');
    if (typeof pd.optional !== 'boolean') err('pending optional must be a boolean');
    if (!pd.prompt || typeof pd.prompt.key !== 'string') err('pending prompt missing');
    if (!pd.task || typeof pd.task.t !== 'string') err('pending task missing');
    if (pd.totalPowerMax !== undefined && (!Number.isInteger(pd.totalPowerMax) || pd.totalPowerMax <= 0
      || !pd.optionPowers || pd.options.some((id) => !Number.isFinite(pd.optionPowers[id])))) err('bad pending power budget');
    if (pd.valid !== undefined && (!Array.isArray(pd.valid) || !pd.valid.length || pd.valid.some((v) => !Array.isArray(v) || v.some((x) => !pd.options.includes(x))))) err('bad pending valid sets');
  }
  const a = s.attack;
  if (a) {
    if (s.phase !== 'attack') err('attack outside the attack step');
    if (!s.cards[a.attacker]) err('attack with unknown attacker');
    if (a.target !== 'player' && !s.cards[a.target]) err('attack on unknown target');
    if (a.blocked !== null && !s.cards[a.blocked]) err('unknown blocker');
  }
  return errs;
}
