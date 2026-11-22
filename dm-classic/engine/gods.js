// 804: G-Link geometry and the identity of linked creatures. No printed text.
import { ANSWERS, ENTER, TASKS, ask, otherTriggers, pushFront, triggerTasks } from './effects.js';
import { emit } from './events.js';
import { effective } from './statics.js';
import { MOVE_HOOKS, clone, defOf, godMembers, inBattle, reconstructUnder, place, removeFrom, rootOf } from './state.js';

const DELTA = { left: [-1, 0], right: [1, 0], top: [0, -1], bottom: [0, 1] };
const cells = (s, id) => s.cards[id].god || [{ id, x: 0, y: 0 }];
const key = (a) => a.slice().sort((x, y) => x.id.localeCompare(y.id)).map((m) => `${m.id}:${m.x}:${m.y}`).join('|');

function edge(g, a, b) {
  const kw = defOf(g, a.id).kw.god_link;
  return !!kw?.links.some((l) => l.ids.includes(defOf(g, b.id).id)
    && a.x - b.x === DELTA[l.side][0] && a.y - b.y === DELTA[l.side][1]);
}

function adjacent(g, a, b) {
  return edge(g, a, b) || edge(g, b, a);
}

function components(g, items) {
  const todo = items.slice(), out = [];
  while (todo.length) {
    const part = [todo.shift()];
    for (let i = 0; i < part.length; i++) {
      for (let j = todo.length - 1; j >= 0; j--) if (adjacent(g, part[i], todo[j])) part.push(...todo.splice(j, 1));
    }
    out.push(part);
  }
  return out;
}

function departureTriggers(g, root, destroyed) {
  const members = godMembers(g.s, root);
  return effective(g, root).triggers.filter((ab) => ab.on === 'leave' || (destroyed && ab.on === 'destroyed')).map((ab) => {
    // Keep the physical ability source: 「他のゴッド」 must not return
    // Indra itself when Indra is the constituent that actually left.
    const source = members.find((id) => {
      const d = defOf(g, id);
      return d.triggers.includes(ab) || d.conds.some((cd) => cd.parts.triggers.includes(ab));
    }) || root;
    return { t: 'ability', ab: clone(ab), ctl: g.s.cards[root].owner, src: source };
  });
}

/** Placements are coordinates relative to the entering God at (0,0). */
export function linkOptions(g, iid) {
  const kw = defOf(g, iid).kw.god_link;
  if (!kw) return [];
  const s = g.s, incoming = { id: iid, x: 0, y: 0 }, groups = [];
  for (const root of s.players[s.cards[iid].owner].battle) {
    if (root === iid || !defOf(g, root).kw.god_link) continue;
    const group = cells(s, root), variants = [];
    for (const m of group) for (const l of kw.links) {
      if (!l.ids.includes(defOf(g, m.id).id)) continue;
      const [dx, dy] = DELTA[l.side];
      const moved = group.map((q) => ({ id: q.id, x: q.x - m.x - dx, y: q.y - m.y - dy }));
      if (!moved.some((q) => q.x === 0 && q.y === 0)) variants.push(moved);
      else if (kw.insert && dy === 0) {
        // Tri-G-Link inserts between already joined left/right partners.
        const shifted = moved.map((q) => ({ ...q, x: q.x >= 0 ? q.x + 1 : q.x }));
        if (components(g, [incoming, ...shifted]).length === 1) variants.push(shifted);
      }
    }
    if (variants.length) groups.push({ root, variants });
  }
  const out = [], seen = new Set();
  const visit = (at, members, roots) => {
    if (out.length >= 256) return;
    if (at === groups.length) {
      if (!roots.length) return;
      const k = key(members);
      if (!seen.has(k)) { seen.add(k); out.push({ members, roots }); }
      return;
    }
    visit(at + 1, members, roots);
    for (const variant of groups[at].variants) {
      if (variant.some((m) => members.some((n) => m.x === n.x && m.y === n.y))) continue;
      visit(at + 1, members.concat(variant), roots.concat(groups[at].root));
    }
  };
  visit(0, [incoming], []);
  return out;
}

function remap(g, old, next) {
  const s = g.s;
  for (const u of s.until) if (u.iid === old) u.iid = next;
  for (const k of ['breakers', 'silenced', 'sbaSaved']) s[k] = [...new Set(s[k].map((x) => x === old ? next : x))];
  if (s.attack) for (const k of ['attacker', 'target', 'blocked']) if (s.attack[k] === old) s.attack[k] = next;
}

/** Join roots without entering again or retriggering their old enter abilities. */
export function joinGod(g, iid, plan) {
  const s = g.s, pl = s.players[s.cards[iid].owner];
  const root = plan.roots[0], roots = plan.roots.concat(iid);
  const tapped = roots.some((x) => s.cards[x].tapped);
  const gears = [...new Set(roots.flatMap((x) => s.cards[x].gears))];
  for (const id of roots) {
    if (id !== root) { removeFrom(pl.battle, id); remap(g, id, root); }
    s.cards[id].gears = [];
    delete s.cards[id].god;
  }
  for (const m of plan.members) {
    const c = s.cards[m.id];
    c.tapped = tapped;
    if (m.id !== root) c.godRoot = root;
    else delete c.godRoot;
  }
  s.cards[root].god = plan.members;
  s.cards[root].gears = gears;
  emit(g, 'godLink', { card: iid, root, members: plan.members.map((m) => m.id) });
  return root;
}

/** Enter handling is resumed by play.js once a placement has been chosen. */
export const GOD = { entered: null };

export function askLink(g, card, continuation) {
  const plans = linkOptions(g, card);
  if (!plans.length) return false;
  ask(g, {
    kind: 'godLink', player: g.s.cards[card].owner, options: plans.map((_, i) => i),
    min: 0, max: 1, optional: true, src: card,
    prompt: { key: 'godLink', params: { plans } },
    task: { t: 'godLinkAnswer', card, plans, continuation }
  });
  return true;
}

ANSWERS.godLinkAnswer = (g, t, picks) => {
  const root = picks.length ? joinGod(g, t.card, t.plans[picks[0]]) : t.card;
  GOD.entered(g, t.card, root, t.continuation, picks.length > 0);
};

/** Queue departure rather than replacing a pending choice from another effect. */
export function queueGodLeave(g, id, zone, where, destroyed, topOnly = false) {
  if (!g.s.cards[id]?.god) return false;
  pushFront(g, [{ t: 'godLeave', id, rid: id, zone, where, destroyed, topOnly }]);
  return true;
}
ENTER.godLeave = queueGodLeave;

TASKS.godLeave = (g, t) => {
  if (!inBattle(g.s, t.id)) return;
  const ids = godMembers(g.s, t.id);
  ask(g, {
    kind: 'godLeave', player: g.s.cards[t.id].owner, options: ids, min: 1, max: 1,
    src: t.id, prompt: { key: 'godLeave', params: { to: t.zone } }, task: { ...t, t: 'godLeaveAnswer' }
  });
};

ANSWERS.godLeaveAnswer = (g, t, picks) => {
  const s = g.s, root = t.id, gone = picks[0], old = s.cards[root], pl = s.players[old.owner];
  if (!inBattle(s, root)) return;
  const tasks = departureTriggers(g, root, t.destroyed).concat(t.destroyed ? otherTriggers(g, root, 'other_destroyed') : []);
  const remaining = cells(s, root).filter((m) => m.id !== gone);
  const parts = components(g, remaining), pos = pl.battle.indexOf(root);
  const effects = s.until.filter((u) => u.iid === root), gears = old.gears.slice(), tapped = old.tapped;
  const wasAttacking = s.attack?.attacker === root;
  removeFrom(pl.battle, root);
  s.until = s.until.filter((u) => u.iid !== root);
  for (const m of cells(s, root)) { delete s.cards[m.id].god; delete s.cards[m.id].godRoot; s.cards[m.id].gears = []; }
  const roots = [];
  for (const part of parts) {
    const next = part.some((m) => m.id === root) ? root : part[0].id;
    roots.push(next);
    const c = s.cards[next];
    c.tapped = tapped;
    c.gears = parts.length === 1 ? gears : [];
    if (part.length > 1) c.god = part;
    for (const m of part) {
      s.cards[m.id].tapped = tapped;
      if (m.id !== next) s.cards[m.id].godRoot = next;
    }
    pl.battle.splice(pos + roots.length - 1, 0, next);
    s.until.push(...effects.map((u) => ({ ...clone(u), iid: next })));
  }
  if (!roots.includes(root)) remap(g, root, roots[0]);
  const under = s.cards[gone].under.slice();
  s.cards[gone].under = [];
  for (const id of (t.topOnly ? [gone] : under.concat(gone))) {
    place(g, id, t.zone, t.where);
    emit(g, id === gone && t.destroyed ? 'destroy' : 'move', { card: id, from: 'battle', to: t.zone });
  }
  if (MOVE_HOOKS.after) MOVE_HOOKS.after(g, root, 'battle', t.zone);
  if (t.topOnly) {
    const rebuilt = reconstructUnder(g, gone, under, { pos: pos + roots.length, tapped, effects });
    if (rebuilt) roots.push(rebuilt);
    if (roots.length > 1) for (const id of roots) s.cards[id].gears = [];
    else if (roots.length === 1) s.cards[roots[0]].gears = gears;
  }
  emit(g, 'godUnlink', { card: gone, roots });
  const decisions = [];
  if (roots.length > 1) for (const gear of gears) decisions.push({ t: 'godGear', roots, gear });
  for (const part of parts) for (const m of part) {
    const relink = defOf(g, m.id).kw.god_relink;
    if (relink && relink.when === defOf(g, gone).id && remaining.some((n) => defOf(g, n.id).id === relink.with)) {
      decisions.push({ t: 'godRelink', card: m.id, with: relink.with, roots });
    }
  }
  if (wasAttacking && roots.length > 1) decisions.push({ t: 'godAttack', roots });
  tasks.unshift(...decisions);
  pushFront(g, tasks);
};

TASKS.godGear = (g, t) => {
  const options = t.roots.filter((id) => inBattle(g.s, id));
  if (!options.length) return;
  if (options.length === 1) { g.s.cards[options[0]].gears.push(t.gear); return; }
  ask(g, { kind: 'target', player: g.s.cards[t.gear].owner, options, min: 1, max: 1,
    prompt: { key: 'godGear', params: { gear: t.gear } }, task: { ...t, t: 'godGearAnswer' } });
};
ANSWERS.godGearAnswer = (g, t, picks) => { g.s.cards[picks[0]].gears.push(t.gear); };

TASKS.godRelink = (g, t) => {
  const root = rootOf(g.s, t.card);
  if (!inBattle(g.s, root)) return;
  const plans = linkOptions(g, root).filter((plan) => plan.roots.every((id) => t.roots.includes(id))
    && plan.members.some((m) => defOf(g, m.id).id === t.with));
  if (!plans.length) return;
  ask(g, { kind: 'godLink', player: g.s.cards[root].owner, options: plans.map((_, i) => i), min: 0, max: 1,
    optional: true, src: root, prompt: { key: 'godRelink', params: { plans } }, task: { t: 'godRelinkAnswer', card: root, plans } });
};
ANSWERS.godRelinkAnswer = (g, t, picks) => {
  if (picks.length) {
    const root = joinGod(g, t.card, t.plans[picks[0]]);
    pushFront(g, triggerTasks(g, root, 'link'));
  }
};

TASKS.godAttack = (g, t) => {
  const options = t.roots.filter((id) => inBattle(g.s, id));
  if (options.length < 2) return;
  ask(g, { kind: 'godAttack', player: g.s.active, options, min: 1, max: 1,
    prompt: { key: 'godAttack', params: {} }, task: { t: 'godAttackAnswer' } });
};
ANSWERS.godAttackAnswer = (g, t, picks) => { if (g.s.attack) g.s.attack.attacker = picks[0]; };
