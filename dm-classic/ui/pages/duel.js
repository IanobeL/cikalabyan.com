// The duel page: the approved table (motion board v4) on a saved match. ?match=<id>&vs=1&back=<page>&<back params>.
// AI decisions run in the worker on observed information only; every accepted action is saved by match-session.
import * as Match from '../../services/match-session.js';
import * as E from '../../engine/index.js';
import { PERSONALITIES } from '../../ai/index.js';
import { boot, go, mountStage, fatal, url } from '../core/boot.js';
import { motion, A, wait, put, div, esc, FRAME } from '../core/motion.js';
import { sfx } from '../core/sfx.js';
import { thinkDelay } from '../core/pacing.js';
import * as F from '../core/fx.js';
import { createTable } from '../table.js';
import { bindEscape } from '../core/esc-back.js';
import { deckPlate, mountDeckPlateStyles } from '../core/deck-plate.js';

const stage = document.getElementById('stage');
mountStage(stage);
mountDeckPlateStyles();
const Q = new URLSearchParams(location.search);
const RANKN = { rookie: 'Rookie', regular: 'Regular', shop_champion: 'Shop Champion', legend: 'Legend' };

let G, table = null, aiToken = 0;
const matchId = Q.get('match');
let announcing = false, leaving = false;
function pageEscape() { return bindEscape({
  blocked: () => !G || leaving || (!announcing && (!table || Match.getMatch(G.store, G.profileId, matchId).status === 'active')),
  layers: () => {
    const inspect = [...stage.querySelectorAll('.inspect')].at(-1);
    return [inspect && (() => inspect.click())];
  },
  back: () => leave
}); }
let stopEscape = pageEscape();

// ---------- AI worker ----------
let worker = null, ready = null;
const waiting = new Map();
function ensureWorker() {
  if (ready) return ready;
  worker = new Worker(url('ai/worker.js'), { type: 'module' });
  ready = new Promise((resolve, reject) => {
    worker.onmessage = (e) => {
      const m = e.data;
      if (m.type === 'ready') { resolve(); return; }
      const w = waiting.get(m.id); waiting.delete(m.id);
      if (w) (m.error ? w.reject(new Error(m.error)) : w.resolve(m.action));
    };
    worker.onerror = (e) => { reject(new Error(e.message || 'AI worker failed')); for (const w of waiting.values()) w.reject(new Error('AI worker stopped')); waiting.clear(); };
  });
  worker.postMessage({ type: 'init', cards: G.cards, races: G.races });
  return ready;
}
async function think(request) {
  await ensureWorker();
  const id = crypto.randomUUID();
  return new Promise((resolve, reject) => { waiting.set(id, { resolve, reject }); worker.postMessage({ id, view: request.view, ctx: request.ctx }); });
}
const step = () => Match.getMatch(G.store, G.profileId, matchId).step;
let tempo = {};
function pacingInput(request, action) {
  const { view, ctx } = request;
  const turn = `${request.matchId}:${view.turn}:${view.active}`;
  if (tempo.turn !== turn || request.step <= tempo.lastStep) tempo = { turn, planned: false, previousType: null, chainLength: 0 };
  let legalActions;
  try { legalActions = E.legalActions(view); } catch { /* The observed choice count is still available. */ }
  return {
    ...tempo, view, action, legalActions, legalCount: view.pending?.options?.length ?? 1,
    phase: view.phase, personality: typeof ctx.personality === 'object' ? ctx.personality : PERSONALITIES.find((p) => p.id === ctx.personality),
    rank: ctx.rank, seed: ctx.seed, step: request.step, speed: table.settings.speed,
    spellCost: action?.type === 'cast' ? G.engineRegistry.defs[view.cards[action.card]?.def]?.cost : 0
  };
}
function rememberTempo(request, action) {
  tempo.lastStep = request.step;
  // Resolving a shield or a human block does not interrupt an attack chain.
  if (request.view.pending) return;
  tempo.chainLength = tempo.previousType === action.type ? tempo.chainLength + 1 : 1;
  tempo.previousType = action.type;
  if (['charge', 'main', 'attack'].includes(request.view.phase)
    && !['charge', 'tapMana', 'untapMana'].includes(action.type)) tempo.planned = true;
}
async function runAI() {
  const token = ++aiToken;
  while (token === aiToken) {
    const request = Match.getAIRequest(G.store, G.profileId, matchId);
    if (!request) return;
    let action;
    const t0 = performance.now();
    try { action = await think(request); } catch (err) { table?.logStep({ actor: 'ai', action, error: err }); console.error(err); return; }
    if (token !== aiToken || !table) return;
    const delay = thinkDelay(pacingInput(request, action));
    const ms = Math.max(0, delay - (performance.now() - t0));
    // wait() scales animation time; tempo has already applied the table speed.
    await wait(ms * motion.speed * (motion.reduce ? 4 : 1));
    if (token !== aiToken || !table) return;
    let res;
    try { res = Match.applyAIAction(G.store, G.profileId, matchId, action, { expectedStep: request.step }); }
    catch (err) { table.logStep({ actor: 'ai', action, error: err }); console.error(err); return; }
    table.logStep({ actor: 'ai', action, res });
    await table.present(res, res.ok ? res.events : []);
    if (!res.ok) { console.warn('AI action rejected', res.reason); return; }
    rememberTempo(request, action);
    await wait(140);
  }
}

// ---------- leaving: back to where the duel was started ----------
function stopDuel() {
  aiToken++;
  table?.destroy(); table = null;
  worker?.terminate(); worker = null;
}
addEventListener('pagehide', stopDuel);
// A cached page has already disposed its table and worker; resume from the saved match.
addEventListener('pageshow', (event) => { if (event.persisted) location.reload(); });
function leave() {
  leaving = true;
  stopDuel();
  const back = Q.get('back') || 'hall';
  const params = {};
  for (const [k, v] of Q) if (k.startsWith('b_')) params[k.slice(2)] = v;
  params.from = matchId;
  go(back, params);
}

// ---------- VS announcement (approved motion 14) ----------
function oppName(m) {
  const p = m.aiContext?.personality;
  return (typeof p === 'object' ? p.name : PERSONALITIES.find((x) => x.id === p)?.name) || '対戦相手';
}
async function vs(m, p) {
  stage.className = 'stage ar-1 bk-1';
  stage.innerHTML = '<div class="fx"></div><div class="ov"></div><div class="vignette"></div><div class="grain"></div>';
  mountStage(stage);
  const ov = motion.ov;
  stage.addEventListener('click', () => { motion.skipping = true; }, { once: true });
  const deck = p.decks.find((d) => d.id === m.deckId);
  const done = Object.values(p.matches || {}).filter((x) => x.status !== 'active');
  const won = done.filter((x) => x.status !== 'surrendered' && x.state.winner === x.playerIndex).length;
  const name = oppName(m), rank = RANKN[typeof m.aiContext.rank === 'object' ? m.aiContext.rank.base : m.aiContext.rank] || 'Regular';
  const dim = put(div('dim'), 0, 0, ov);
  await A(dim, [{ opacity: 0 }, { opacity: 0.88 }], 240, { easing: 'steps(4)' });
  const bo = put(div('banner opp', `${F.CREST_OPP}<span class="bn">${esc(name)}</span>`), 540 - 172, 36, ov);
  const bm = put(div('banner me', `${F.CREST_ME}<span class="bn">${esc(p.name)}</span>`), 32, 670, ov);
  const oo = put(div('origin', `<div class="ok">Opponent origin</div><div class="on">${esc(name)}</div><dl><dt>Rank</dt><dd>${esc(rank)}</dd><dt>Era</dt><dd>${m.selectedYear ?? p.selectedYear}</dd><dt>Deck</dt><dd>${esc(Q.get('odeck') || '—')}</dd></dl>`), 540 - 172 - 236, 104, ov);
  const om = put(div('origin deck-plate', deckPlate({ name: deck?.name || 'Your deck', cards: 40, won, lost: done.length - won, format: Q.get('format') || 'Casual' })), 188, 724, ov);
  oo.style.opacity = om.style.opacity = '0';
  sfx('whoosh');
  await Promise.all([A(bo, [{ translate: '0 -320px' }, { translate: '0 3px', offset: 0.85 }, { translate: '0 0' }], 420), A(bm, [{ translate: '0 320px' }, { translate: '0 -3px', offset: 0.85 }, { translate: '0 0' }], 420)]);
  sfx('swish');
  A(oo, [{ translate: '60px 0', opacity: 0 }, { translate: '0 0', opacity: 1 }], 260);
  await A(om, [{ translate: '-60px 0', opacity: 0 }, { translate: '0 0', opacity: 1 }], 260, { delay: 80 });
  const v = put(div('vs', 'VS'), 270, 480, ov);
  A(v, [{ scale: 3, opacity: 0 }, { scale: 1, opacity: 1 }], FRAME * 3, { easing: 'steps(3)' });
  await wait(FRAME * 2); sfx('vs'); await wait(FRAME);
  F.particles({ x: 270, y: 480, n: 20, colors: [F.GOLD, F.EMBER, F.EMBER2], size: 5, spread: 120, ms: FRAME * 6, steps: 6, layer: ov });
  await wait(900);
  await A(ov, [{ opacity: 1 }, { opacity: 0 }], 200);
  motion.skipping = false;
}

// ---------- start ----------
try {
  G = await boot();
  const p = G.requireProfile();
  if (!p) throw new Error('No profile.');
  if (!matchId) { go('town'); throw new Error('No match.'); }
  const saved = Match.getMatch(G.store, G.profileId, matchId);
  // Completed saves retain history, not a resumable board. Feed tournament results on return.
  if (saved.summary) { leave(); throw new Error('No match.'); }
  if (Q.get('vs') === '1' && saved.step === 0) {
    announcing = true;
    await vs(saved, p);
    announcing = false;
  }
  // Drop ?vs=1 so a reload resumes without replaying the announcement.
  if (Q.get('vs')) { Q.delete('vs'); history.replaceState(null, '', location.pathname + '?' + Q.toString()); }
  if (!leaving) table = createTable(stage, {
    names: { opp: oppName(saved) },
    dispatch: async (action) => {
      let res;
      try { res = Match.dispatchMatch(G.store, G.profileId, matchId, action, { expectedStep: step() }); }
      catch (err) { console.error(err); return { ok: false, reason: err.message }; }
      if (!res.ok) return res;
      await table.present(res, res.events);
      runAI();
      return res;
    },
    surrender: async () => {
      aiToken++;
      const res = Match.surrenderMatch(G.store, G.profileId, matchId, { expectedStep: step() });
      await table.present(res, []);
      return res;
    },
    leave
  });
  if (!leaving) {
    stopEscape(); stopEscape = pageEscape();
    await table.present(Match.resumeMatch(G.store, G.profileId, matchId), []);
    ensureWorker().catch((err) => console.error(err));
    runAI();
  }
} catch (err) { if (String(err.message) !== 'No match.') fatal(stage, err); }
