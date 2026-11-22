import { ANSWERS, ENTER, OP_HANDLERS, TASKS, applyOp, ask, pushFront } from './effects.js';
import { emit } from './events.js';
import { castBarred, hasKw, shieldChooser } from './statics.js';
import { MOVE_HOOKS, defOf, detach, moveCard, opp, place, zoneOf } from './state.js';

// Discard replacement is checked before movement: no graveyard/discard trigger.
MOVE_HOOKS.before = (g, id, from, to) => {
  const card = g.s.cards[id];
  if (from !== 'hand' || to !== 'grave' || g.s.active === card.owner) return false;
  const rep = defOf(g, id).replaces.find((r) => r.replace === 'discarded');
  if (!rep) return false;
  pushFront(g, [{ t: 'discardReplacement', id, may: !!rep.may }]);
  return true;
};
TASKS.discardReplacement = (g, t) => {
  if (zoneOf(g.s, t.id) !== 'hand') return;
  if (!t.may) return ENTER.put(g, g.s.cards[t.id].owner, t.id, null, { put: true });
  ask(g, { kind: 'yesNo', player: g.s.cards[t.id].owner, options: ['yes', 'no'], min: 1, max: 1,
    prompt: { key: 'discardReplacement', params: {} }, src: t.id, task: { ...t, t: 'discardReplacementAnswer' } });
};
ANSWERS.discardReplacementAnswer = (g, t, picks) => {
  if (zoneOf(g.s, t.id) !== 'hand') return;
  if (picks[0] === 'yes') return ENTER.put(g, g.s.cards[t.id].owner, t.id, null, { put: true });
  detach(g.s, t.id, 'hand');
  place(g, t.id, 'grave');
  emit(g, 'move', { card: t.id, from: 'hand', to: 'grave' });
  if (MOVE_HOOKS.after) MOVE_HOOKS.after(g, t.id, 'hand', 'grave', null);
};

OP_HANDLERS.equalize_shields = (g, node, ctx) => {
  const p = opp(ctx.ctl), options = g.s.players[p].shields.slice();
  const n = Math.min(options.length, g.s.players[ctx.ctl].shields.length);
  if (n === options.length) return;
  if (!n) return ENTER.shieldToHand(g, p, options);
  ask(g, { kind: 'target', player: p, options, min: n, max: n,
    prompt: { key: 'keepShields', params: { n } }, src: ctx.src, task: { t: 'equalizeShields', p } });
};
ANSWERS.equalizeShields = (g, t, picks) => ENTER.shieldToHand(g, t.p, g.s.players[t.p].shields.filter((id) => !picks.includes(id)));

export function revealShield(g, ids, ctl, public0) {
  for (const id of ids) {
    const c = g.s.cards[id];
    if (public0) c.faceUp = true;
    else c.peekedBy = [...new Set((c.peekedBy || []).concat(ctl))];
  }
  emit(g, 'reveal', { to: public0 ? 'all' : ctl, cards: ids, defs: ids.map((id) => g.s.cards[id].def) });
}

export function shieldCastSelected(g, ids, ctx) {
  revealShield(g, ids, ctx.ctl, false);
  const id = ids[0];
  if (!id || defOf(g, id).type !== 'spell' || castBarred(g, defOf(g, id), ctx.ctl, id)) return;
  ask(g, { kind: 'yesNo', player: ctx.ctl, options: ['yes', 'no'], min: 1, max: 1,
    prompt: { key: 'castShield', params: {} }, src: id, task: { t: 'castShield', id, ctl: ctx.ctl } });
}
ENTER.revealShield = revealShield;
ENTER.shieldCastSelected = shieldCastSelected;
ENTER.adjustShieldPicks = (g, node, ctx, picks) => {
  const chooser = node.sel.chooser === 'opp' ? opp(ctx.ctl) : ctx.ctl;
  const owner = opp(chooser);
  if (shieldChooser(g, chooser, owner) === chooser) return false;
  const selected = picks.filter((id) => g.s.cards[id].owner === owner);
  const options = g.s.players[owner].shields.slice();
  if (!selected.length || selected.length === options.length) return false;
  ask(g, { kind: 'target', player: owner, options, min: selected.length, max: selected.length,
    prompt: { key: 'chooseOwnShields', params: { n: selected.length } }, src: ctx.src,
    task: { t: 'adjustShieldPicks', node, ctx, kept: picks.filter((id) => g.s.cards[id].owner !== owner) } });
  return true;
};
ANSWERS.adjustShieldPicks = (g, t, picks) => applyOp(g, t.node, { ...t.ctx, shieldChoiceAdjusted: true }, t.kept.concat(picks));
ANSWERS.castShield = (g, t, picks) => {
  if (picks[0] === 'yes' && zoneOf(g.s, t.id) === 'shields') ENTER.cast(g, t.ctl, t.id);
};

OP_HANDLERS.untap_with_mana = (g, node, ctx) => {
  const p = g.s.active;
  const options = g.s.players[p].mana.filter((id) => !g.s.cards[id].tapped);
  if (!options.length) return;
  ask(g, { kind: 'target', player: p, options, min: 0, max: options.length, optional: true,
    prompt: { key: 'tapManaForUntap', params: {} }, src: ctx.src, task: { t: 'untapManaPaid', p, src: ctx.src } });
};
ANSWERS.untapManaPaid = (g, t, picks) => {
  for (const id of picks) { g.s.cards[id].tapped = true; emit(g, 'tap', { card: id }); }
  const options = g.s.players[t.p].battle.filter((id) => g.s.cards[id].tapped);
  const n = Math.min(options.length, Math.floor(picks.length / 2));
  if (!n) return;
  ask(g, { kind: 'target', player: t.p, options, min: n, max: n,
    prompt: { key: 'untapCreatures', params: { n } }, src: t.src, task: { t: 'untapManaCreatures' } });
};
ANSWERS.untapManaCreatures = (g, t, picks) => {
  for (const id of picks) { g.s.cards[id].tapped = false; emit(g, 'untap', { card: id }); }
};
