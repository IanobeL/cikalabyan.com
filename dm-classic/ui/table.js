// The live duel table: design/motion-board.html v4 (approved) driven by the real engine through
// services/match-session.js. Every accepted action's events play as the approved motions; after each
// action the table is redrawn from the saved state, so it always ends true even if a motion is skipped.
import * as E from '../engine/index.js';
import { createProfileStore } from '../services/profile-store.js';
import { motion, A, wait, skip, cancelAll, rel, put, div, esc, FRAME, mulberry } from './core/motion.js';
import { SFX, sfx } from './core/sfx.js';
import { racesOnBattle } from './core/race-filter.js';
import { makeCard, manaToken, card, nameOf, raceNameOf, inspect, KANJI, CIV } from './core/cards.js';
import * as F from './core/fx.js';
import { mountAtmosphere } from './core/atmosphere.js';
import { splitCardOptions, createCardList } from './core/card-list.js';
import { handStackLayout } from './core/hand-stack.js';
import { openingDealPlan, DEAL_FLIGHT, DEAL_STAGGER } from './core/opening-deal.js';
import { clampEndPos as clampPosition, createEndturnEditor } from './core/endturn-editor.js';
import { END_KEY_DEFAULT, judgeEndKey, sameKey, validEndKey, keyLabel, menuHtml, menuSummaryHtml, logHtml, logRowsHtml, KEY_MESSAGES } from './core/table-menu.js';
import { logEntry, logError, pushLog, logJsonLines, logText, logFileName, mistakeRateText } from './core/debug-log.js';
import { duelEscapeTarget } from './core/duel-escape.js';
import { createTurnClock, safeTimeoutAction, TURN_TIMER_DEFAULT } from '../services/turn-clock.js';

const PHASES = ['untap', 'draw', 'charge', 'main', 'attack', 'end'];
const PHASE_LABEL = ['Untap', 'Draw', 'Charge', 'Main', 'Attack', 'End'];
const TURN_PACE = 4 / 3; // Turn start at 0.75x (user 2026-10-27).
const PLAYS = new Set(['summon', 'cast', 'generate', 'fortify', 'cross']);
const PROMPT = {
  block: 'Block with one of your blockers?', trigger: 'S・トリガー · use it now?', breakShields: 'Choose the shields to break',
  target: 'Choose a target', search: 'Choose from the cards shown', may: 'Use this ability?', mode: 'Choose a mode',
  evolveSource: 'Choose what it evolves on', ninja: 'ニンジャ・ストライク · put a ninja into play?', saver: 'セイバー · destroy one instead?',
  drawUpTo: 'Draw how many cards?', bottomOrder: 'Order the cards for the bottom of the deck', putIntoBattle: 'Choose a creature to put into the battle zone',
  castFree: 'Cast a spell for free?', shieldForce: 'シールド・フォース · choose a shield', fortify: 'Choose a shield to fortify',
  sBack: 'S・バック · discard to cast?', sBackDiscard: 'Choose the card to discard', shieldSaver: 'Save the shield?', replace: 'Use the replacement?',
  redrawPlayer: 'Choose a player', nightMagic: 'ナイト・マジック?', samuraiGenerate: 'Generate a gear?', crossFree: 'Cross a gear for free?',
  shieldStack: 'Choose a shield', godLink: 'Link the God?', godLeave: 'Which God stays?', launcher: 'Choose creatures', overdrive: 'Choose mana'
};
const SETTINGS_KEY = 'dm-classic.table-settings.v1';
const DEFAULTS = { back: 1, arena: 1, orient: 'up', manaSide: 'right', speed: '1', reduce: null,
  autoUntapMana: false, autoUntapBattle: false, volume: 100, autoDraw: true, autoDrawEffect: true, swipe: true, tapToCharge: true, pay: 'manual', turnTimer: TURN_TIMER_DEFAULT, dressing: 'full', tilt: true, endPos: null, endKey: END_KEY_DEFAULT };
// Table dressing: light keeps frames, full adds lamp and props; tilt has its own toggle.
const DRESSING = { full: ['light', 'props', 'frames'], light: ['frames'], off: [] };

function loadSettings() {
  try {
    const saved = JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}');
    if (saved.sound === false && saved.volume === undefined) saved.volume = 0;
    const all = { ...DEFAULTS, ...saved };
    if (!validEndKey(all.endKey)) all.endKey = END_KEY_DEFAULT;
    return all;
  } catch { return { ...DEFAULTS }; }
}
function saveSettings(s) { try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(s)); } catch { /* private window */ } }

const STAGE_HTML = `
  <div class="zone opp" style="top:18px;height:124px" data-label="Mana"><div class="mrow" id="opp-mana"></div></div>
  <div class="zone opp" style="top:148px;height:124px" data-label="Shields"><div class="row shields" id="opp-shields"></div></div>
  <div class="zone opp" style="top:278px;height:132px" data-label="Battle zone"><div class="row battle" id="opp-battle"></div>
    <div class="oppid" id="oppid">${F.CREST_OPP}<span id="opp-name"></span><small id="opp-hand-n">Hand 0</small><span class="opp-status" id="opp-status" hidden></span></div></div>
  <div class="band" style="top:460px;height:40px">
    <div class="turn"><span class="t-n" id="turn-n">Turn 1</span><span class="t-w" id="turn-w"></span></div>
    <span class="turn-clock" id="turn-clock" hidden aria-label="Turn countdown">01:00</span>
    <ol class="phases" id="phases">${PHASE_LABEL.map((p) => `<li>${p}</li>`).join('')}</ol>
    <div class="bprompt" id="bprompt" hidden></div>
    <div class="mbar"><button type="button" class="tbtn" id="tmenu" aria-pressed="false">Menu</button><button type="button" class="tbtn" id="tlog" aria-pressed="false">Log<i class="dot" hidden></i></button></div>
  </div>
  <button type="button" class="log-corner" id="tlog-corner" aria-pressed="false" aria-label="Log">Log<i class="dot" hidden></i></button>
  <div class="zone me" style="top:550px;height:132px" data-label="Battle zone"><div class="row battle" id="my-battle"></div></div>
  <div class="zone me" style="top:688px;height:124px" data-label="Shields"><div class="row shields" id="my-shields"></div></div>
  <div class="zone me" style="top:818px;height:124px" data-label="Mana"><div class="mrow" id="my-mana"></div></div>
  <div class="col" style="top:18px;height:124px" data-label="Grave" id="opp-grave-col"></div>
  <div class="col" style="top:148px;height:124px" data-label="Deck" id="opp-deck-col"></div>
  <div class="col handcol" style="top:278px;height:176px" data-label="Hand"><div class="ostack" id="opp-hand"></div></div>
  <div class="col handcol" style="top:460px;height:222px"><div class="hstack" id="my-hand"></div><div class="hhit" id="my-hand-hit"></div></div>
  <button type="button" class="hand-toggle" id="hand-toggle" aria-pressed="false" aria-controls="hand-drawer">Hand ▲</button>
  <div class="hand-drawer closed" id="hand-drawer" hidden aria-label="Expanded hand"></div>
  <div class="col" style="top:688px;height:124px" data-label="Deck" id="my-deck-col"></div>
  <div class="col" style="top:818px;height:124px" data-label="Grave" id="my-grave-col"></div>
  <div class="fx" id="fx"></div><div class="ov" id="ov"></div><div class="vignette"></div><div class="grain"></div>`;

/**
 * host: the scaled 540 × 960 stage element. ctl: {
 *   dispatch(action) -> Promise<view>,   // human action through the match service (view.ok false = rejected)
 *   surrender() -> Promise<view>, leave(), names: { me, opp }, record?: string }
 */
export function createTable(host, ctl) {
  const S = loadSettings();
  const stage = host;
  stage.className = 'stage';
  stage.innerHTML = STAGE_HTML;
  const $ = (sel) => stage.querySelector(sel);
  const fx = $('#fx'), ov = $('#ov');
  motion.stage = stage; motion.fx = fx; motion.ov = ov;

  let view = null, me = 0, opp = 1, presenting = false, destroyed = false;
  const U = { mode: 'wait', sel: null, paid: [], variants: [], chip: null, untapped: new Set(), picks: [], swipe: null, swallow: false, drag: null, arrow: null, targets: null };
  U.deferred = []; U.unbroken = new Map(); U.broken = new Set(); U.shieldOrder = [[], []];

  // ---------- multiplayer prep: turn / choice countdown clock & opponent presence ----------
  let lastClockKey = null, lastCritSec = null;
  function renderClock(snap) {
    const el = $('#turn-clock');
    if (!el) return;
    if (!snap.enabled || !view || view.status !== 'active') { el.hidden = true; return; }
    el.hidden = false;
    el.textContent = snap.text;
    el.classList.toggle('warn', snap.warning && !snap.critical);
    el.classList.toggle('crit', snap.critical);
    if (snap.critical && snap.running && view?.isHumanTurn && snap.remainingSec !== lastCritSec) {
      lastCritSec = snap.remainingSec;
      sfx('tock');
    } else if (!snap.critical) {
      lastCritSec = null;
    }
  }
  const clock = createTurnClock({
    limitSec: ctl.clockLimitSec ?? S.turnTimer,
    onTick: renderClock,
    onTimeout: (snap) => {
      if (destroyed || !view || view.status !== 'active') return;
      if (typeof ctl.onTimeout === 'function') { ctl.onTimeout(snap); return; }
      if (!myTurnToDecide()) return;
      const fallback = safeTimeoutAction(view);
      if (fallback) {
        toast('Time up');
        cancelPay(true);
        send(fallback);
      }
    }
  });
  function syncClockForView() {
    if (destroyed || !view || view.status !== 'active') { lastClockKey = null; clock.stop(); return; }
    if (ctl.isRemote) return; // Remote PvP server drives clock via table.syncClock().
    const s = st();
    const actor = s.pending ? s.pending.player : s.active;
    const key = `${view.id}:${s.turn}:${s.active}:${s.pending ? s.pending.kind + ':' + s.pending.player + ':' + (view.step ?? 0) : 'free'}`;
    if (key !== lastClockKey) {
      lastClockKey = key;
      clock.start(actor, ctl.clockLimitSec ?? S.turnTimer);
    }
    if (presenting || endEdit || endEditRequested) clock.pause();
    else clock.resume();
  }
  function setOpponentStatus(label) {
    const el = $('#opp-status');
    if (!el) return;
    if (!label) { el.hidden = true; el.textContent = ''; return; }
    el.textContent = label;
    el.hidden = false;
  }

  // ---------- Option 1 Bottom Fan Hand Drawer (FLIP move + auto-hide during drag) ----------
  let handDrawerOpen = false;
  const handToggleBtn = $('#hand-toggle');
  const handDrawerEl = $('#hand-drawer');
  function syncHandToggleLabel() {
    const n = $('#my-hand')?.children.length || 0;
    handToggleBtn.textContent = handDrawerOpen ? `Hand (${n}) ▼` : `Hand (${n}) ▲`;
    handToggleBtn.setAttribute('aria-pressed', String(handDrawerOpen));
    handToggleBtn.disabled = n === 0 && !handDrawerOpen;
  }
  function renderHandDrawer() {
    if (!handDrawerOpen || !view) return;
    const sideCards = [...$('#my-hand').children].filter((c) => c.dataset.iid && c.style.visibility !== 'hidden');
    if (!sideCards.length) { setHandDrawer(false, { animate: false }); return; }
    handDrawerEl.innerHTML = `<div class="hd-head"><span class="hd-title">Your Hand · ${sideCards.length}</span><button type="button" class="hd-close" data-hd-close>Close</button></div><div class="hd-row${sideCards.length > 4 ? ' scroll' : ''}"></div>`;
    const row = handDrawerEl.querySelector('.hd-row');
    for (const sc of sideCards) {
      const iid = sc.dataset.iid;
      const c = makeCard(defOf(iid), { w: 116, iid });
      if (U.sel === iid) c.classList.add('sel');
      row.appendChild(c);
    }
    syncHandToggleLabel();
  }
  function setHandDrawer(open, { animate = true } = {}) {
    open = !!open;
    if (open && (!$('#my-hand')?.children.length || presenting || endEdit || view?.status !== 'active')) open = false;
    if (open === handDrawerOpen) {
      handDrawerEl.classList.remove('drag-hide');
      if (open) renderHandDrawer();
      syncHandToggleLabel();
      return;
    }
    const beforeRects = new Map();
    if (animate && !motion.instant && !motion.reduce) {
      const srcNodes = open ? [...$('#my-hand').children] : [...handDrawerEl.querySelectorAll('.hd-row > .card')];
      for (const node of srcNodes) if (node.dataset.iid) beforeRects.set(node.dataset.iid, rel(node));
    }
    handDrawerOpen = open;
    handDrawerEl.classList.remove('drag-hide');
    stage.classList.toggle('hand-drawer-open', open);
    if (open) {
      closeMenu({ focus: false });
      closeLog({ focus: false });
      closeGraveList();
      handDrawerEl.hidden = false;
      handDrawerEl.classList.remove('closed');
      renderHandDrawer();
      sfx('swish');
      if (beforeRects.size) {
        for (const el of handDrawerEl.querySelectorAll('.hd-row > .card')) {
          const from = beforeRects.get(el.dataset.iid);
          if (!from) continue;
          const to = rel(el);
          el.style.transformOrigin = '0 0';
          A(el, [{ translate: `${from.x - to.x}px ${from.y - to.y}px`, scale: from.w / to.w }, { translate: '0 0', scale: 1 }], 160, { fill: 'none' });
        }
      }
    } else {
      handDrawerEl.classList.add('closed');
      handDrawerEl.hidden = true;
      handDrawerEl.replaceChildren();
      sfx('tock');
      if (beforeRects.size) {
        for (const el of $('#my-hand').children) {
          const from = beforeRects.get(el.dataset.iid);
          if (!from) continue;
          const to = rel(el);
          el.style.transformOrigin = '0 0';
          A(el, [{ translate: `${from.x - to.x}px ${from.y - to.y}px`, scale: from.w / to.w }, { translate: '0 0', scale: 1 }], 150, { fill: 'none' });
        }
      }
    }
    syncHandToggleLabel();
  }
  handToggleBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    if (presenting || endEdit || !view || view.status !== 'active') return;
    setHandDrawer(!handDrawerOpen, { animate: true });
  });
  handDrawerEl.addEventListener('click', (e) => {
    e.stopPropagation();
    if (U.swallow) { U.swallow = false; return; }
    if (e.target.closest('[data-hd-close]')) { setHandDrawer(false, { animate: true }); return; }
    const cardEl = e.target.closest('.hd-row > .card');
    if (!cardEl) return;
    const iid = cardEl.dataset.iid;
    const sideEl = elOf(iid);
    if (U.mode === 'free' && sideEl) {
      const canAct = variantsFor(iid).length > 0 || acts().some((a) => a.type === 'charge' && a.card === iid);
      if (canAct) {
        setHandDrawer(false, { animate: true });
        selectSource(sideEl);
        return;
      }
    }
    if (cardEl.dataset.key) inspect(cardEl.dataset.key, ov);
  });
  const manaOrd = new Map(); let ORD = 0, GATHER = 0;
  const loc = new Map(); // iid -> rect where an animation left a card that is no longer drawn
  let sickLastDraw = new Set();
  let endEdit = null, endEditRequested = false;
  const END_BTN = Object.assign(document.createElement('button'), { className: 'endturn', type: 'button', textContent: 'End turn' });
  const atm = mountAtmosphere(stage, { layers: {} });
  let graveList = null, graveSide = null, graveIds = '';
  function closeGraveList(restore = false) {
    graveList?.remove(); graveList = null;
    for (const side of ['my', 'opp']) $(`#${side}-grave`)?.setAttribute('aria-expanded', 'false');
    if (restore) $(`#${graveSide}-grave`)?.focus({ preventScroll: true });
  }
  function showGraveList(side) {
    if (!view || destroyed || endEdit || U.drag || U.swipe || U.swallow) return;
    closeGraveList(); graveSide = side;
    const ids = [...st().players[side === 'my' ? me : opp].grave].reverse();
    graveIds = JSON.stringify(ids);
    const title = (side === 'my' ? 'Your' : 'Rival') + ' grave · ' + ids.length;
    graveList = createCardList(ov, { ids, title, defOf, onClose: () => closeGraveList(true) }).panel;
    graveList.dataset.view = 'grave'; graveList.style.maxHeight = '600px';
    $(`#${side}-grave`)?.setAttribute('aria-expanded', 'true');
  }
  function attachGraves() {
    for (const side of ['my', 'opp']) {
      const pile = $(`#${side}-grave`);
      pile.setAttribute('role', 'button'); pile.tabIndex = 0;
      pile.setAttribute('aria-label', (side === 'my' ? 'Your' : 'Rival') + ' grave');
      pile.setAttribute('aria-expanded', String(!!graveList && graveSide === side));
      pile.onkeydown = event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); event.stopPropagation(); showGraveList(side); } };
    }
    if (graveList && graveIds !== JSON.stringify([...st().players[graveSide === 'my' ? me : opp].grave].reverse())) showGraveList(graveSide);
  }

  // Placement is measured in logical stage pixels, including the full button bounds.
  function clampEndPos(pos) {
    return clampPosition(pos, { w: END_BTN.offsetWidth, h: END_BTN.offsetHeight });
  }
  function placeEndButton() {
    const pos = S.endPos;
    const parent = pos ? stage : $('#my-deck-col');
    if (END_BTN.parentElement !== parent) parent.appendChild(END_BTN);
    stage.classList.toggle('end-positioned', !!pos);
    END_BTN.style.left = pos ? pos.x + 'px' : '';
    END_BTN.style.top = pos ? pos.y + 'px' : '';
  }
  // Measure the existing 62 px deck variant before accepting a stored position.
  $('#my-deck-col').appendChild(END_BTN);
  if (S.endPos !== null) {
    const p = S.endPos;
    S.endPos = p && Number.isFinite(p.x) && Number.isFinite(p.y) && p.x >= 0 && p.y >= 0
      && p.x + END_BTN.offsetWidth <= 540 && p.y + END_BTN.offsetHeight <= 960 ? clampEndPos(p) : null;
  }
  placeEndButton();

  function finishEndEdit(save) {
    if (!endEdit) return;
    const edit = endEdit;
    if (save) { S.endPos = edit.editor.pos; saveSettings(S); }
    edit.editor.destroy();
    edit.inert.forEach(([node, value]) => { node.inert = value; });
    edit.animations.forEach(a => { if (a.playState === 'paused') a.play(); });
    endEdit = null;
    placeEndButton();
    if (!destroyed) {
      // Let the current presentation finish before restoring choices or auto-untap.
      if (presenting) {
        U.mode = 'busy'; stage.dataset.mode = 'busy'; END_BTN.disabled = true;
        setPrompt(null);
      } else refreshMode();
      if (U.deckWait) setPrompt('Draw · click your deck');
      $('#tmenu').focus({ preventScroll: true });
    }
    edit.resolve();
  }
  function beginEndEdit() {
    if (endEdit || destroyed || !view) return;
    endEditRequested = false;
    closeGraveList();
    cancelPay(true);
    U.drag?.ghost?.remove();
    if (U.drag?.el) U.drag.el.style.visibility = '';
    U.drag = null; U.swipe = null; U.swallow = false; U.mode = 'busy';
    stage.querySelectorAll('.hov').forEach((el) => el.classList.remove('hov'));
    const animations = stage.getAnimations({ subtree: true }).filter(a => a.playState === 'running');
    animations.forEach(a => a.pause());
    const inert = [...stage.children].map(node => [node, node.inert]);
    let resolve;
    const closed = new Promise(r => { resolve = r; });
    endEdit = { closed, resolve, animations, inert };
    endEdit.editor = createEndturnEditor(stage, END_BTN, S.endPos, finishEndEdit);
    inert.forEach(([node]) => { node.inert = true; });
    refreshMode();
  }
  function editEndButton() {
    if (endEdit || destroyed || !view) return;
    endEditRequested = true;
    // A deck draw is already waiting. Otherwise finish the active presentation/AI action first.
    if (U.deckWait || (!presenting && !U.untapping && !U.finishing && U.mode !== 'busy' && view.isHumanTurn)) beginEndEdit();
  }
  async function settleEndEdit() {
    if (endEditRequested && !destroyed) beginEndEdit();
    if (endEdit) await endEdit.closed;
  }

  // ---------- settings ----------
  function applySettings() {
    const on = DRESSING[S.dressing] || DRESSING.full;
    for (const layer of DRESSING.full) atm.set(layer, on.includes(layer));
    atm.set('tilt', S.tilt);
    stage.classList.remove('ar-1', 'ar-2', 'ar-3', 'ar-4', 'bk-1', 'bk-2', 'bk-3', 'bk-4');
    stage.classList.add('ar-' + S.arena, 'bk-' + S.back);
    stage.classList.toggle('opp-rot', S.orient === 'rot');
    motion.instant = S.speed === 'instant';
    motion.speed = S.speed === '2' ? 2 : 1;
    const reduce = S.reduce === null ? matchMedia('(prefers-reduced-motion: reduce)').matches : S.reduce;
    motion.reduce = reduce;
    stage.classList.toggle('cues-static', motion.instant || motion.reduce);
    stage.style.setProperty('--spd', motion.speed * (reduce ? 4 : 1));
    SFX.enabled = S.volume > 0;
    SFX.volume = S.volume / 100;
    if (ctl.clockLimitSec === undefined && !ctl.isRemote) clock.setLimit(S.turnTimer);
    if (U.deckWait && (motion.instant || (U.deckPhase === 'draw' ? S.autoDraw : S.autoDrawEffect))) U.deckWait();
    if (motion.instant && U.deferred.length && !presenting) {
      U.deferred = []; U.unbroken.clear(); U.broken.clear(); U.shieldOrder = [[], []];
      if (view) draw();
    }
  }
  stage.style.setProperty('--stone', stoneTile());
  applySettings();

  // ---------- small helpers ----------
  const st = () => view.state;
  const acts = () => (view.legalActions || []).map((x) => x.action);
  const defOf = (iid) => st()?.cards[iid]?.def ?? null;
  const elOf = (iid) => iid && stage.querySelector(`.card[data-iid="${CSS.escape(iid)}"]`);
  const cardAt = (target) => { const strip = target.closest('[data-hiid]'); return strip ? elOf(strip.dataset.hiid) : target.closest('.card'); };
  const myTurnToDecide = () => view && view.status === 'active' && view.isHumanTurn && !presenting;
  function setPhase(phase) { const i = PHASES.indexOf(phase); [...$('#phases').children].forEach((li, j) => li.classList.toggle('on', j === i)); }
  function setPrompt(t) {
    if (endEdit) t = null;
    const p = $('#bprompt'), ph = $('#phases');
    if (t) { if (p.textContent !== t || p.hidden) { p.textContent = t; p.hidden = false; ph.hidden = true; A(p, [{ opacity: 0 }, { opacity: 1 }], FRAME * 2, { easing: 'steps(2)', fill: 'none' }); } }
    else { p.hidden = true; ph.hidden = false; }
  }
  function toast(text) {
    const r = { cx: 209, cy: 480 };
    const s = F.stamp(esc(text), r.cx, r.cy - 60, '', ov);
    s.style.maxWidth = '380px'; s.style.whiteSpace = 'normal'; s.style.fontSize = '13px'; s.style.rotate = '-3deg';
    sfx('thunk');
    setTimeout(() => A(s, [{ opacity: 1 }, { opacity: 0 }], FRAME * 3, { easing: 'steps(3)' }).then(() => s.remove()), 1800);
  }
  function nudge(el) { if (!el) return; sfx('thunk'); A(el, [{ translate: '0 0' }, { translate: '-2px 0' }, { translate: '2px 0' }, { translate: '0 0' }], 200, { easing: 'steps(4)', fill: 'none' }); }

  // ---------- drawing the state ----------
  function manaCards(row) { return [...row.children].filter((c) => c.classList.contains('card')).sort((a, b) => ordOf(a.dataset.iid) - ordOf(b.dataset.iid)); }
  function ordOf(iid) { if (!manaOrd.has(iid)) manaOrd.set(iid, ++ORD); return manaOrd.get(iid); }
  function layoutMana(row, instant) {
    const cards = manaCards(row), avail = row.clientWidth || 376, gap = 10;
    if (!cards.length) return;
    const ws = cards.map((c) => (c.classList.contains('tapped') ? 98 : 70));
    const nat = []; let x = 0;
    ws.forEach((w) => { nat.push(x); x += w + gap; });
    const total = x - gap, last = ws[ws.length - 1];
    let k = 1, off = 0;
    if (total > avail) k = (avail - last) / (total - last); else off = (avail - total) / 2;
    cards.forEach((c, i) => {
      if (instant) { c.classList.add('noanim'); c._tok?.classList.add('noanim'); }
      const vx = off + nat[i] * k;
      c.style.left = vx + (ws[i] - 70) / 2 + 'px';
      c.style.zIndex = 2 * i + 1;
      if (c._tok) { c._tok.style.left = vx + 3 + 'px'; c._tok.style.top = (ws[i] === 98 ? 17 : 3) + 'px'; c._tok.style.zIndex = 2 * i + 2; }
    });
    requestAnimationFrame(() => requestAnimationFrame(() => row.querySelectorAll('.noanim').forEach((e) => e.classList.remove('noanim'))));
  }
  function gatherUsed(side, used) {
    // Mana that has paid for a card slides to the chosen end (your right is the opponent's left on screen).
    const right = (S.manaSide === 'right') === (side === me);
    used.forEach((iid, i) => manaOrd.set(iid, right ? 1e6 + GATHER + i : -1e6 - GATHER - (used.length - i)));
    GATHER += used.length;
  }
  function layoutHand(instant) {
    const stk = $('#my-hand'), cards = [...stk.children], rows = handStackLayout(cards.length);
    const rival = [...$('#opp-hand').children], rivalRows = handStackLayout(rival.length, true);
    rival.forEach((c, i) => { c.style.top = rivalRows[i].top - 278 + 'px'; c.style.zIndex = i + 1; });
    cards.forEach((c, i) => { if (instant) c.classList.add('noanim'); c.style.top = rows[i].top - 460 + 'px'; c.style.zIndex = i + 1; });
    $('#my-hand-hit').replaceChildren(...cards.map((c, i) => {
      const strip = document.createElement('i'); strip.dataset.hiid = c.dataset.iid;
      strip.style.top = rows[i].top - 460 + 'px'; strip.style.height = rows[i].hit + 'px';
      return strip;
    }));
    requestAnimationFrame(() => requestAnimationFrame(() => stk.querySelectorAll('.noanim').forEach((e) => e.classList.remove('noanim'))));
  }
  function cardFor(iid, o = {}) {
    const c = st().cards[iid];
    const el = makeCard(c?.def ?? null, { w: o.w || 70, back: !c?.def, tapped: o.tapped ?? c?.tapped, iid, cls: o.cls });
    return el;
  }
  function battleEl(iid, pre) {
    const c = st().cards[iid];
    const top = cardFor(iid, { tapped: pre?.tapped.has(iid) ? pre.tapped.get(iid) : c.tapped });
    // The observed state retains the registry and public battle data needed by this query.
    const sick = E.isSick(st(), iid);
    top.classList.toggle('is-sick', sick);
    if (!pre && !sick && sickLastDraw.has(iid) && !motion.instant && !motion.reduce && !motion.skipping) {
      const sparkle = div('sickness-wake');
      sparkle.setAttribute('aria-hidden', 'true');
      top.appendChild(sparkle);
      sparkle.addEventListener('animationend', () => sparkle.remove(), { once: true });
    }
    const under = c.under || [], gears = c.gears || [];
    if (!under.length && !gears.length) return top;
    const slot = div('slot');
    gears.forEach((g) => slot.appendChild(cardFor(g, { cls: 'gearcard', tapped: false })));
    under.forEach((u, i) => { const e = cardFor(u, { cls: 'under', tapped: false }); e.style.translate = `${-4 * (under.length - i)}px ${-6 * (under.length - i)}px`; slot.appendChild(e); });
    if (under.length) slot.appendChild(div('cnt evo-count', '進化' + (under.length > 1 ? ' ' + under.length : '')));
    slot.appendChild(top);
    return slot;
  }
  function pile(id, ids, label, faceTop) {
    const p = div('pile'); p.id = id;
    const n = ids.length;
    for (let i = 0; i < Math.min(3, Math.max(1, n)); i++) {
      const face = faceTop && i === Math.min(3, n) - 1 ? defOf(ids[n - 1]) : null;
      const b = makeCard(face, { w: 70, back: !face });
      if (!n) b.style.opacity = '.18';
      b.style.left = i * 2 + 'px'; b.style.top = -i * 2 + 'px';
      if (face) b.dataset.iid = ids[n - 1];
      p.appendChild(b);
    }
    const c = document.createElement('span'); c.className = 'cnt'; c.innerHTML = `${label} <b>${n}</b>`;
    p.appendChild(c);
    return p;
  }
  /**
   * Draw the whole table from `view`. `pre` (during an animated update): {tapped: Map iid->bool from the old
   * table, hidden: Set of iids that arrive by animation, keepPiles: true}.
   */
  function draw(pre = null) {
    const s = st();
    stage.classList.toggle('cues-static', motion.instant || motion.reduce);
    me = view.playerIndex; opp = 1 - me;
    const P = s.players;
    const tapOf = (iid) => (pre?.tapped.has(iid) ? pre.tapped.get(iid) : s.cards[iid].tapped);
    const hide = (el) => { if (pre?.hidden.has(el.dataset.iid)) el.style.visibility = 'hidden'; return el; };
    for (const [side, pfx] of [[opp, 'opp'], [me, 'my']]) {
      const pl = P[side];
      const crossed = new Set(pl.battle.flatMap((b) => s.cards[b].gears || []));
      const loose = (pl.gear || []).filter((g) => !crossed.has(g));
      $(`#${pfx}-battle`).replaceChildren(...pl.battle.map((iid) => { const e = battleEl(iid, pre); hide(e.classList.contains('card') ? e : e.lastElementChild); return e; }),
        ...loose.map((g) => hide(cardFor(g, { tapped: tapOf(g) }))));
      const castles = new Map((pl.castle || []).map((c) => [s.cards[c].fortify, c]));
      const shields = [...new Set([...pl.shields.filter((iid) => !U.broken.has(iid)),
        ...[...U.unbroken].filter(([, p]) => p === side).map(([iid]) => iid)])];
      const order = U.shieldOrder[side];
      shields.sort((a, b) => (order.includes(a) ? order.indexOf(a) : order.length) - (order.includes(b) ? order.indexOf(b) : order.length));
      $(`#${pfx}-shields`).replaceChildren(...shields.map((iid) => {
        if (U.unbroken.has(iid)) return makeCard(null, { w: 70, back: true, iid });
        const sh = hide(cardFor(iid, { tapped: false }));
        const stack = s.cards[iid].under?.length || 0;
        if (!castles.has(iid) && !stack) return sh;
        const slot = div('slot');
        if (castles.has(iid)) slot.appendChild(hide(cardFor(castles.get(iid), { cls: 'castlecard', tapped: false })));
        slot.appendChild(sh);
        if (castles.has(iid)) slot.appendChild(div('crown'));
        if (stack) { const n = div('cnt', '<b>+' + stack + '</b>'); n.style.bottom = '-5px'; slot.appendChild(n); }
        return slot;
      }));
      const row = $(`#${pfx}-mana`);
      row.replaceChildren();
      for (const iid of pl.mana) {
        const el = hide(cardFor(iid, { tapped: tapOf(iid) }));
        el._tok = manaToken(s.cards[iid].def); el._tok.style.visibility = el.style.visibility;
        row.append(el, el._tok);
      }
      layoutMana(row, true);
      if (!pre?.keepPiles) {
        $(`#${pfx}-grave-col`).replaceChildren(pile(`${pfx}-grave`, pl.grave, 'Grave', true));
        $(`#${pfx}-deck-col`).replaceChildren(pile(`${pfx}-deck`, pl.deck, 'Deck', false));
      }
    }
    placeEndButton();
    const hand = (side) => [...P[side].hand.filter((iid) => !U.unbroken.has(iid)),
      ...P[side].shields.filter((iid) => U.broken.has(iid))];
    $('#opp-hand').replaceChildren(...hand(opp).map((iid) => hide(makeCard(null, { w: 58, back: true, iid }))));
    if (!pre?.keepPiles) $('#opp-hand-n').textContent = 'Hand ' + hand(opp).length;
    $('#my-hand').replaceChildren(...hand(me).map((iid) => hide(cardFor(iid, { w: 90 }))));
    layoutHand(true);
    syncHandToggleLabel();
    if (handDrawerOpen) renderHandDrawer();
    $('#opp-name').textContent = ctl.names?.opp || 'Opponent';
    $('#turn-n').textContent = 'Turn ' + s.turn;
    $('#turn-w').textContent = s.winner !== null ? 'Match over' : s.active === me ? 'Your turn' : "Opponent's turn";
    atm.turn(s.winner === null && s.active === me);
    setPhase(s.phase);
    if (!pre) {
      sickLastDraw = new Set(P.flatMap((p) => p.battle).filter((iid) => E.isSick(s, iid)));
      attachGraves();
      refreshMode();
    }
  }

  // ---------- modes: what the player can do now ----------
  function clearMarks() {
    stage.querySelectorAll('.tgt, .sel, .raised').forEach((e) => e.classList.remove('tgt', 'sel', 'raised'));
    stage.classList.remove('untapping');
    if (U.chip) { U.chip.remove(); U.chip = null; }
    if (U.arrow) { U.arrow.remove(0); U.arrow = null; }
    ov.querySelectorAll('.prompt-box, .ctray:not([data-view]), .trigger-lift').forEach((e) => e.remove());
    stage.querySelectorAll('.trigger-source').forEach((e) => e.classList.remove('trigger-source'));
  }
  function refreshMode() {
    clearMarks();
    stage.dataset.mode = 'busy';
    U.sel = null; U.paid = []; U.variants = []; U.picks = []; U.targets = null; U.untapped.clear();
    END_BTN.disabled = true;
    if (endEdit || endEditRequested) { U.mode = 'busy'; setPrompt(null); clock.pause(); return; }
    if (!view || destroyed) return;
    const s = st();
    if (!s.attack) U.wantShield = null;
    if (view.status !== 'active') { U.mode = 'over'; stage.dataset.mode = 'over'; setPrompt(null); setHandDrawer(false, { animate: false }); syncClockForView(); return; }
    syncClockForView();
    if (!view.isHumanTurn) { U.mode = 'wait'; stage.dataset.mode = 'wait'; setHandDrawer(false, { animate: false }); setPrompt(s.pending ? 'Opponent is choosing…' : 'Opponent is thinking…'); return; }
    if (s.pending) { U.mode = 'choose'; stage.dataset.mode = 'choose'; setHandDrawer(false, { animate: false }); openChoice(); return; }
    if (s.phase === 'untap') { U.mode = 'untap'; stage.dataset.mode = 'untap'; setHandDrawer(false, { animate: false }); stage.classList.add('untapping'); setPrompt('Untap your cards · click or swipe across them'); untapButtons(); autoUntap(); return; }
    U.mode = 'free'; stage.dataset.mode = 'free';
    END_BTN.disabled = !acts().some((a) => a.type === 'endTurn');
    const must = !END_BTN.disabled ? '' : acts().some((a) => a.type === 'attack') ? ' · a creature must attack' : '';
    setPrompt(s.phase === 'charge' && !s.charged ? 'Charge a card to mana, then play' + must : must ? 'Attack' + must : null);
  }

  // Untap step (§7): the player untaps their own cards; the game waits. One untapAll is sent at the end.
  function tappedMine() {
    return [...stage.querySelectorAll('#my-battle .card.tapped, #my-mana > .card.tapped')].filter((c) => c.dataset.iid && !c.classList.contains('under') && !c.classList.contains('gearcard'));
  }
  function untapButtons() {
    const silent = acts().filter((a) => a.type === 'silentSkill');
    if (!silent.length) return;
    box('サイレントスキル · keep a creature tapped to use it', silent.map((a) => [nameOf(defOf(a.card)), () => send(a)]));
  }
  function untapOne(el) {
    if (destroyed || U.mode !== 'untap' || !tappedMine().includes(el)) return;
    el.classList.remove('tapped'); sfx('tock');
    if (el.parentElement?.classList.contains('mrow')) layoutMana(el.parentElement);
    if (!tappedMine().length) finishUntap();
  }
  async function autoUntap() {
    if (destroyed || U.untapping || U.finishing || U.mode !== 'untap') return;
    const battle = S.autoUntapBattle && !acts().some((a) => a.type === 'silentSkill');
    if (!S.autoUntapMana && !battle) return;
    const left = tappedMine(), cards = left.filter((c) => c.closest('#my-mana') ? S.autoUntapMana : battle);
    if (cards.length === left.length) { finishUntap(true); return; }
    if (!cards.length) return;
    const current = view;
    U.untapping = true;
    try {
      await F.ghostPath(cards, (c) => {
        if (destroyed || view !== current || U.mode !== 'untap' || !c.classList.contains('tapped')) return;
        c.classList.remove('tapped'); sfx('tock'); if (c.parentElement?.classList.contains('mrow')) layoutMana(c.parentElement);
      }, TURN_PACE);
    } finally { U.untapping = false; }
    if (endEditRequested) await settleEndEdit();
    if (!destroyed && view === current && !tappedMine().length) finishUntap();
  }
  async function finishUntap(auto) {
    if (destroyed || U.finishing || U.mode !== 'untap') return;
    const current = view;
    U.mode = 'busy'; U.finishing = true;
    try {
      if (auto) {
        const left = tappedMine();
        await F.ghostPath(left, (c) => { if (destroyed || view !== current) return; c.classList.remove('tapped'); sfx('tock'); if (c.parentElement?.classList.contains('mrow')) layoutMana(c.parentElement); }, TURN_PACE);
      }
      if (destroyed || view !== current) return;
      stage.classList.remove('untapping');
      await send({ type: 'untapAll' });
    } finally { U.finishing = false; }
  }

  // Paying (§7): select, tap mana one by one or swipe, then the play goes out with an explicit pay list.
  function variantsFor(iid) { return acts().filter((a) => PLAYS.has(a.type) && (a.card === iid || a.gear === iid)); }
  function costFor(v) {
    const iid = v.card || v.gear;
    try { return E.costOf(st(), me, iid, v.evo ? { evo: v.evo } : undefined); } catch { return card(defOf(iid))?.cost ?? 0; }
  }
  function civOK(req, have) {
    const used = new Set();
    const bt = (i) => {
      if (i === req.length) return true;
      for (let j = 0; j < have.length; j++) if (!used.has(j) && have[j].includes(req[i])) { used.add(j); if (bt(i + 1)) return true; used.delete(j); }
      return false;
    };
    return bt(0);
  }
  function payState() {
    const c = card(defOf(U.sel)), paidCivs = U.paid.map((m) => card(defOf(m))?.civs || []);
    return { n: U.paid.length, cost: U.cost, civ: c.civs, ok: civOK(c.civs, paidCivs) };
  }
  function pays(v, pay) {
    return pay.length === costFor(v) && (!pay.length || civOK(card(defOf(v.card || v.gear)).civs, pay.map((m) => card(defOf(m))?.civs || [])));
  }
  function selectSource(el, dropped = null) {
    const iid = el.dataset.iid;
    if (U.sel === iid && !dropped) { cancelPay(); return; }
    if (U.sel) cancelPay();
    const vars = dropped || variantsFor(iid), paidVars = vars.filter((v) => !v.free), freeVars = vars.filter((v) => v.free);
    const charge = acts().find((a) => a.type === 'charge' && a.card === iid);
    if (!vars.length && !charge) { inspect(defOf(iid), ov); return; }
    const prepaid = U.paid.length > 0;
    const exact = paidVars.filter((v) => pays(v, U.paid));
    const go = (vs, pay) => { cancelPay(true); chooseVariant(vs, pay); };
    if (prepaid && exact.length) { go(exact, U.paid.slice()); return; }
    const zero = paidVars.filter((v) => costFor(v) === 0);
    if ((dropped || S.pay === 'auto') && zero.length) { go(zero, []); return; }
    if (dropped && freeVars.length) { go(freeVars, []); return; }
    if (S.pay === 'auto' && paidVars.length) {
      const pay = E.autoPay(st(), me, iid);
      const payable = Array.isArray(pay) ? paidVars.filter((v) => pays(v, pay)) : [];
      if (payable.length) { go(payable, pay); return; }
      if (dropped) { cancelPay(); nudge(el); toast('Not enough mana'); return; }
    }
    U.sel = iid; U.variants = paidVars; U.cost = paidVars.length ? costFor(paidVars[0]) : 0;
    U.paid.slice(U.cost).forEach((m) => elOf(m)?.classList.remove('tapped'));
    U.paid = U.paid.slice(0, U.cost); layoutMana($('#my-mana'));
    el.classList.add('raised', 'sel'); sfx('tick');
    const c = card(defOf(iid));
    const buttons = [];
    if (charge) buttons.push(['Charge to mana', () => { cancelPay(); send(charge); }]);
    if (freeVars.length) buttons.push(['Play free (G・ゼロ)', () => { cancelPay(); chooseVariant(freeVars, []); }]);
    if (paidVars.length && U.cost === 0) buttons.push(['Play', () => { const v = U.variants; cancelPay(); chooseVariant(v, []); }]);
    if (paidVars.length && U.cost > 0) {
      setPrompt(`Tap ${U.cost} mana · include ${c.civs.map((x) => KANJI[x]).join(' + ')}${charge ? (S.tapToCharge ? ' · or tap mana / drag to charge' : ' · or drag to mana') : ''}`);
      U.chip = put(div('paychip'), 0, 0);
    } else setPrompt(charge ? (S.tapToCharge ? 'Tap or drag to your mana to charge it' : 'Drag to your mana to charge it') : 'Choose how to play it');
    if (charge && S.tapToCharge) $('#my-mana')?.parentElement?.classList.add('tgt');
    if (buttons.length) box(nameOf(c.id), buttons, true);
    if (U.chip) updatePay();
  }
  function cancelPay(keepPrompt) {
    if (!U.sel && !U.paid.length && !U.targets) return;
    U.paid.forEach((m) => { const e = elOf(m); if (e) e.classList.remove('tapped'); });
    layoutMana($('#my-mana'));
    elOf(U.sel)?.classList.remove('raised', 'sel');
    U.sel = null; U.paid = []; U.variants = [];
    if (U.chip) { U.chip.remove(); U.chip = null; }
    clearTargets();
    ov.querySelectorAll('.prompt-box').forEach((e) => e.remove());
    if (!keepPrompt) refreshMode();
  }
  function updatePay() {
    const p = payState(), src = elOf(U.sel);
    if (!src || !U.chip) return;
    const r = rel(src);
    U.chip.style.left = r.cx + 'px'; U.chip.style.top = r.y - 4 + 'px';
    U.chip.innerHTML = `<b>${p.n}/${p.cost}</b> <span class="${p.ok ? 'ok' : 'no'}">${p.civ.map((x) => KANJI[x]).join('')}${p.ok ? ' ✓' : ''}</span>`;
    A(U.chip, [{ scale: 1.25 }, { scale: 1 }], FRAME * 2, { easing: 'steps(2)', fill: 'none' });
    if (p.n === p.cost && p.ok) { sfx('chime'); chooseVariant(U.variants, U.paid.slice()); }
  }
  function tapForPay(el, action) {
    if (U.mode !== 'free') return;
    if (!U.sel) { prePay(el, action); return; }
    if (!U.variants.length || U.cost === 0) { if (action === 'tap') nudge(el); return; }
    const iid = el.dataset.iid;
    if (action === 'tap') {
      if (el.classList.contains('tapped') || U.paid.length >= U.cost) return;
      el.classList.add('tapped'); sfx('click'); U.paid.push(iid);
    } else {
      if (!U.paid.includes(iid)) return;
      el.classList.remove('tapped'); sfx('tock'); U.paid = U.paid.filter((m) => m !== iid);
    }
    clearTargets();
    layoutMana($('#my-mana'));
    updatePay();
  }
  function prePay(el, action) {
    const iid = el.dataset.iid;
    if (action === 'tap') {
      if (el.classList.contains('tapped')) return;
      el.classList.add('tapped'); U.paid.push(iid); sfx('click');
    } else {
      if (!U.paid.includes(iid)) return;
      el.classList.remove('tapped'); U.paid = U.paid.filter((m) => m !== iid); sfx('tock');
    }
    layoutMana($('#my-mana'));
    setPrompt(U.paid.length ? U.paid.length + ' mana tapped · choose a card to play' : null);
  }
  function autoPay() {
    if (!U.sel || !U.variants.length || U.cost === 0) return;
    const pay = E.autoPay(st(), me, U.sel);
    if (!Array.isArray(pay)) return;
    U.paid.forEach((m) => elOf(m)?.classList.remove('tapped'));
    U.paid = pay.slice(); U.paid.forEach((m) => elOf(m)?.classList.add('tapped'));
    clearTargets(); layoutMana($('#my-mana')); sfx('click'); updatePay();
  }
  /** Several ways to play the paid card: let the player point at the evolution base, shield or creature. */
  function chooseVariant(vars, pay) {
    const strip = (v) => { const a = { ...v }; delete a.pay; if (a.free) return a; if (pay.length) a.pay = pay; return a; };
    const go = (v) => { const used = pay.slice(); if (used.length) gatherUsed(me, used); send(strip(v)); };
    if (vars.length === 1) return go(vars[0]);
    const byTarget = new Map();
    for (const v of vars) {
      const t = v.type === 'fortify' ? v.shield : v.type === 'cross' ? v.creature : v.evo ? v.evo[0] : null;
      if (t && !byTarget.has(t)) byTarget.set(t, v);
    }
    if (!byTarget.size) return go(vars[0]);
    U.targets = byTarget;
    setPrompt(vars[0].type === 'fortify' ? 'Choose the shield to fortify' : vars[0].type === 'cross' ? 'Choose the creature to cross onto' : 'Choose what it evolves on');
    for (const t of byTarget.keys()) elOf(t)?.classList.add('tgt');
    U.onTarget = (t) => { const v = byTarget.get(t); clearTargets(); go(v); };
  }
  function clearTargets() { U.targets = null; U.onTarget = null; stage.querySelectorAll('.tgt').forEach((e) => e.classList.remove('tgt')); if (U.arrow) { U.arrow.remove(0); U.arrow = null; } }

  // Attack: click a creature, then its target (an opposing creature, or the shields / crest for the player).
  function selectAttacker(el) {
    const iid = el.dataset.iid;
    const atks = acts().filter((a) => a.type === 'attack' && a.attacker === iid);
    const taps = acts().filter((a) => (a.type === 'tapAbility' || a.type === 'dynamo') && a.card === iid);
    if (!atks.length && !taps.length) { inspect(defOf(iid), ov); return; }
    cancelPay(true); clearTargets();
    U.sel = iid; el.classList.add('sel'); sfx('tick');
    const byTarget = new Map();
    for (const a of atks) {
      if (a.target === undefined) continue;
      if (a.target === 'player') {
        for (const sh of st().players[opp].shields) byTarget.set(sh, a);
        byTarget.set('oppid', a); byTarget.set('oppshields', a);
      }
      else byTarget.set(a.target, a);
    }
    U.targets = byTarget;
    for (const t of byTarget.keys()) (t === 'oppid' ? $('#oppid') : t === 'oppshields' ? $('#opp-shields').closest('.zone') : elOf(t))?.classList.add('tgt');
    setPrompt(atks.length ? 'Choose what to attack · the shield zone attacks the player' : 'Use its ability');
    U.onTarget = (t) => {
      const a = byTarget.get(t);
      U.wantShield = a.target === 'player' && st().players[opp].shields.includes(t) ? { id: t, attacker: iid } : null;
      clearTargets(); elOf(iid)?.classList.remove('sel'); U.sel = null; send(a);
    };
    const buttons = taps.map((a) => [a.type === 'dynamo' ? 'ダイナモ → ' + nameOf(defOf(a.target)) : 'Use tap ability', () => { clearTargets(); send(a); }]);
    const payAttack = atks.find((a) => a.target === undefined);
    if (payAttack) buttons.unshift(['Pay attack cost', () => { clearTargets(); elOf(iid)?.classList.remove('sel'); U.sel = null; send(payAttack); }]);
    if (buttons.length) box(nameOf(defOf(iid)), buttons, true);
  }

  // ---------- pending choices: everything comes from the engine's options ----------
  function promptText(pd) {
    const src = pd.src && defOf(pd.src) ? nameOf(defOf(pd.src)) + ' · ' : '';
    const base = pd.kind === 'value' ? 'Choose a ' + ({ civ: 'civilization', race: 'race', number: 'number' }[pd.valueType] || 'value')
      : pd.prompt?.key === 'bottomOrder' && pd.prompt?.params?.to === 'deck_top'
      ? 'Order the cards for the top of the deck'
      : PROMPT[pd.prompt?.key] || PROMPT[pd.kind] || (pd.prompt?.key || pd.kind || 'Choose').replace(/([A-Z])/g, ' $1').toLowerCase();
    const range = pd.max > 1 ? ` (${pd.min === pd.max ? pd.min : pd.min + '–' + pd.max})` : '';
    return src + base + range;
  }
  function optionLabel(pd, x) {
    if (pd.kind === 'value') {
      if (pd.valueType === 'race') return raceNameOf(x);
      if (pd.valueType === 'civ') return String(x).charAt(0).toUpperCase() + String(x).slice(1);
      return String(x);
    }
    if (pd.kind === 'mode') {
      const side = pd.prompt?.params?.modeSides?.[x];
      if (side) return side === 'self' ? 'Your deck' : 'Opponent deck';
      return x === 'all' ? 'Every mode' : 'Mode ' + (x + 1);
    }
    if (x === 'yes') return 'Yes'; if (x === 'no') return 'No';
    if (pd.prompt?.key === 'drawUpTo') return `Draw ${x}`;
    if (pd.prompt?.key === 'lookUpTo') return `Look at ${x}`;
    if (pd.prompt?.key === 'redrawPlayer') return x === me ? 'You' : 'Opponent';
    if (x === 'player') return 'The player';
    return typeof x === 'number' ? 'Option ' + (x + 1) : String(x);
  }
  function openChoice() {
    const pd = st().pending;
    if (pd.kind === 'value') return openValueChoice(pd);
    if (pd.kind === 'breakShields' && pd.player === me && U.wantShield && pd.options.includes(U.wantShield.id)) {
      const id = U.wantShield.id; U.wantShield = null;
      if (pd.max === 1) { send({ type: 'choose', picks: [id] }); return; }
      U.picks = [id];
    }
    if (pd.kind === 'breakShields' && pd.player === me && pd.min === pd.max) {
      const marks = new Map(pd.options.map((id) => [id, elOf(id)]));
      const update = () => {
        const left = pd.max - U.picks.length;
        setPrompt(U.picks.length ? `Choose ${left} more ${left === 1 ? 'shield' : 'shields'}` : `Choose ${pd.max} shields to break`);
        for (const [id, el] of marks) {
          el?.classList.add('tgt');
          el?.classList.toggle('sel', U.picks.includes(id));
        }
      };
      U.onPick = (id) => {
        if (!marks.has(id)) return;
        const i = U.picks.indexOf(id);
        if (i >= 0) U.picks.splice(i, 1); else U.picks.push(id);
        sfx('tick');
        if (U.picks.length === pd.max) {
          const picks = U.picks.slice();
          U.picks = []; U.onPick = null;
          send({ type: 'choose', picks });
        } else update();
      };
      update();
      return;
    }
    const ordered = !!(pd.task?.ordered || pd.prompt?.key === 'bottomOrder');
    const handTrigger = pd.kind === 'trigger' && pd.player === me;
    setPrompt(promptText(pd));
    const split = splitCardOptions(st(), pd.options);
    const onTable = handTrigger ? [] : split.inPlace;
    const offTable = handTrigger ? pd.options.filter(x => typeof x === 'string' && st().cards[x]) : split.list;
    const other = split.other;
    if (pd.kind === 'trigger' && offTable.length) { const r = { cx: 209, cy: 380 }; F.stamp('S・<br>トリガー', r.cx + 120, r.cy - 40, 'wax', ov); sfx('trigger'); F.shake(); }
    const marks = new Map();
    const toggle = (x, el) => {
      const i = U.picks.indexOf(x);
      if (i >= 0) U.picks.splice(i, 1);
      else {
        if (U.picks.length >= pd.max) { if (pd.max === 1) { const old = U.picks.pop(); marks.get(old)?.classList.remove('sel'); } else { nudge(el); return; } }
        U.picks.push(x);
      }
      sfx('tick');
      for (const [k, e] of marks) { e.classList.toggle('sel', U.picks.includes(k)); if (ordered) e.dataset.ord = U.picks.includes(k) ? U.picks.indexOf(k) + 1 : ''; }
      if (pd.max === 1 && pd.min === 1 && !ordered && U.picks.length === 1 && pd.options.length > 1) { confirm(); return; }
      update();
    };
    for (const x of onTable) { const e = elOf(x); if (e) { e.classList.add('tgt'); marks.set(x, e); } }
    U.onPick = (x) => { if (marks.has(x)) toggle(x, marks.get(x)); };
    let tray = null;
    if (offTable.length && !handTrigger) {
      const list = createCardList(ov, { ids: offTable, title: 'Choose cards', defOf, onPick: toggle });
      tray = list.panel;
      for (const [iid, el] of list.cards) marks.set(iid, el);
    } else if (offTable.length) {
      // Trigger copies lift out of the hand without changing shield-break deferral or hand hit strips.
      tray = put(div('trigger-lift'), 14, 150, ov);
      for (const x of offTable) {
        elOf(x)?.classList.add('trigger-source');
        const e = makeCard(defOf(x), { w: 90, back: !defOf(x), iid: x, cls: 'trigger' });
        e.addEventListener('click', (ev) => { ev.stopPropagation(); toggle(x, e); });
        e.addEventListener('contextmenu', (ev) => { ev.preventDefault(); ev.stopPropagation(); if (defOf(x)) inspect(defOf(x), ov); });
        tray.appendChild(e); marks.set(x, e);
      }
    }
    const buttons = other.map((x) => [optionLabel(pd, x), () => { U.picks = [x]; confirm(); }]);
    const cnt = document.createElement('div');
    function update() {
      const ok = U.picks.length >= Math.max(pd.min, 1) && U.picks.length <= pd.max;
      for (const [k, e] of marks) e.classList.toggle('sel', U.picks.includes(k));
      cnt.textContent = (onTable.length || offTable.length) ? `Chosen ${U.picks.length}${pd.max > 1 ? ' / ' + pd.max : ''}` : '';
      const c = pbox?.querySelector('[data-confirm]'); if (c) c.classList.toggle('off', !ok);
    }
    function confirm() {
      if (U.picks.length < Math.max(pd.min, 1) || U.picks.length > pd.max) { sfx('thunk'); return; }
      const picks = U.picks.slice();
      U.picks = []; U.onPick = null;
      send({ type: 'choose', picks });
    }
    if (pd.kind === 'trigger' && pd.options.length === 1) buttons.push(['Use S・トリガー', () => { U.picks = [pd.options[0]]; confirm(); }]);
    else if (onTable.length || offTable.length) buttons.push(['Confirm', confirm, 'confirm']);
    if (pd.min === 0 || pd.optional || pd.kind === 'trigger') buttons.push([pd.kind === 'block' ? 'No block' : pd.kind === 'trigger' ? 'Skip' : 'None', () => { U.picks = []; send({ type: 'choose', picks: [] }); }]);
    if (tray && !handTrigger) buttons.push(['Show cards', () => {
      tray.hidden = false; pbox.querySelector('[data-reopen-list]').hidden = true;
      tray.scrollTop = Number(tray.dataset.scrollTop || 0);
    }, 'reopenList']);
    // The prompt sits in the middle strip, between the two battle zones, so it never covers a target.
    const pbox = box(promptText(pd), buttons, false, cnt, 418);
    const reopen = pbox.querySelector('[data-reopen-list]');
    if (reopen) reopen.hidden = true;
    update();
    // The tray ends above the prompt box and scrolls inside, so no button ever covers a card to pick.
    if (!handTrigger && tray) tray.style.maxHeight = Math.max(0, pbox.offsetTop - 8 - 150) + 'px';
    if (handTrigger && tray) {
      const hand = rel($('#my-hand'));
      const width = Math.min(offTable.length, 4) * 102;
      // Match the draft's 100 px lift; wrap additional options leftwards, clear of the prompt.
      const right = Math.min(stage.clientWidth - 6, hand.x + 12 - 100 + 90 + 6);
      const top = Math.max(hand.y + 30, pbox.offsetTop + pbox.offsetHeight + 12);
      tray.style.width = width + 'px';
      tray.style.left = Math.max(6, right - width) + 'px';
      tray.style.top = top + 'px';
      tray.style.maxHeight = Math.max(0, stage.clientHeight - top - 6) + 'px';
    }
  }

  // Typed choices use the existing prompt buttons. Page long race lists, and
  // permit legal numbers beyond the representative options enumerated for AI.
  function openValueChoice(pd) {
    setPrompt(promptText(pd));
    let page = 0;
    const size = 6;
    // Race choices can narrow to the races on the player's own battle zone.
    const mine = pd.valueType === 'race' ? racesOnBattle(st(), me, card) : null;
    const onBattle = mine ? pd.options.filter((value) => mine.has(value)) : [];
    let only = onBattle.length > 0;
    const submit = (value) => send({ type: 'choose', picks: [value] });
    const showPage = () => {
      const options = only ? onBattle : pd.options;
      const pages = Math.max(1, Math.ceil(options.length / size));
      const buttons = options.slice(page * size, (page + 1) * size)
        .map((value) => [optionLabel(pd, value), () => submit(value)]);
      if (page > 0) buttons.push(['Previous', () => { page--; showPage(); }]);
      if (page + 1 < pages) buttons.push(['Next', () => { page++; showPage(); }]);
      if (pd.valueType === 'number') buttons.push(['Choose another number', showNumber]);
      const count = document.createElement('div');
      if (pages > 1) count.textContent = `Page ${page + 1} / ${pages}`;
      const pb = box(promptText(pd), buttons, false, count, 418);
      if (mine) {
        const label = document.createElement('label'); label.className = 'pb-filter';
        const check = document.createElement('input'); check.type = 'checkbox'; check.checked = only; check.disabled = !onBattle.length;
        check.addEventListener('change', () => { only = check.checked; page = 0; showPage(); ov.querySelector('.pb-filter input')?.focus(); });
        label.append(check, ' Only races on my battle zone' + (onBattle.length ? '' : ' (none on your battle zone)'));
        pb.appendChild(label);
      }
    };
    const showNumber = () => {
      let digits = '';
      const count = document.createElement('div');
      const valid = () => digits.length > 0 && Number.isSafeInteger(Number(digits))
        && Number(digits) >= (pd.minValue ?? 0) && (pd.maxValue == null || Number(digits) <= pd.maxValue);
      const refresh = () => {
        count.textContent = (digits || '0') + (pd.maxValue == null ? '' : ` · Maximum ${pd.maxValue}`);
        prompt.querySelector('[data-confirm]').classList.toggle('off', !valid());
      };
      const buttons = Array.from({ length: 10 }, (_, n) => [String(n), () => {
        const next = digits === '0' ? String(n) : digits + n;
        if (Number.isSafeInteger(Number(next))) digits = next;
        refresh();
      }]);
      buttons.push(['Backspace', () => { digits = digits.slice(0, -1); refresh(); }],
        ['Confirm', () => { if (valid()) submit(Number(digits)); }, 'confirm'], ['Back', showPage]);
      const prompt = box(promptText(pd), buttons, false, count, 418);
      refresh();
    };
    showPage();
  }
  /** The prompt box from motion 9 (S・トリガー): text plus brass choices. */
  function box(text, buttons, small, extra, y) {
    ov.querySelectorAll('.prompt-box').forEach((e) => e.remove());
    const pb = div('prompt-box', `<div class="pb-t">${esc(text)}</div>`);
    if (extra) pb.appendChild(extra);
    const row = div('acts');
    for (const [label, fn, tag] of buttons) {
      const b = document.createElement('span'); b.textContent = label; b.setAttribute('role', 'button'); b.tabIndex = 0;
      if (tag) b.dataset[tag] = '1';
      b.addEventListener('click', (e) => { e.stopPropagation(); if (!b.classList.contains('off')) fn(); });
      b.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); b.click(); } });
      row.appendChild(b);
    }
    pb.appendChild(row);
    pb.style.width = '300px'; pb.style.pointerEvents = 'auto';
    put(pb, 209 - 150, y ?? (small ? 384 : 300), ov);
    A(pb, [{ opacity: 0, translate: '0 8px' }, { opacity: 1, translate: '0 0' }], 160);
    return pb;
  }

  // ---------- input ----------
  // The End turn button and its keybind share this path.
  function pressEndTurn() {
    const end = acts().find((a) => a.type === 'endTurn');
    if (end && U.mode === 'free') { cancelPay(true); sfx('tock'); send(end); } else nudge(END_BTN);
  }
  async function send(action) {
    if (presenting || destroyed || endEdit) return;
    U.mode = 'busy'; stage.dataset.mode = 'busy';
    clearMarks();
    setPrompt(null);
    const next = await dispatchLogged(action, () => ctl.dispatch(action));
    if (destroyed) return;
    if (next && next.ok === false) { toast(next.reason || 'Not allowed'); if (next.id) await present(next, []); else refreshMode(); }
  }
  stage.addEventListener('pointerdown', (e) => {
    if (e.target.closest('#my-grave, #opp-grave') && !U.drag && !U.swipe) U.swallow = false;
    if (e.button !== 0 || presenting || destroyed || endEdit || !view || e.target.closest('.inspect, .prompt-box, .ctray, .trigger-lift, .mp, .lg, .log-corner, #my-grave, #opp-grave, .end-editor')) return;
    U.swallow = false;
    const hit = cardAt(e.target);
    if (U.mode === 'untap') {
      const c = hit && tappedMine().includes(hit) ? hit : null;
      if (!c) return;
      e.preventDefault(); U.swallow = true;
      if (e.shiftKey) {
        const zone = c.closest('#my-mana, #my-battle');
        tappedMine().filter((x) => zone.contains(x)).forEach(untapOne);
        return;
      }
      U.swipe = { action: 'untap', seen: new Set([c]) }; untapOne(c);
      try { stage.setPointerCapture(e.pointerId); } catch { /* */ }
      return;
    }
    if (U.mode !== 'free') return;
    const m = hit?.matches('#my-mana > .card') ? hit : null;
    if (m && (!U.sel || U.variants.length)) {
      e.preventDefault();
      if (e.shiftKey && U.sel) { U.swallow = true; autoPay(); return; }
      const action = m.classList.contains('tapped') ? 'untap' : 'tap';
      U.swipe = { action, seen: new Set([m]) }; U.swallow = true; tapForPay(m, action);
      try { stage.setPointerCapture(e.pointerId); } catch { /* */ }
      return;
    }
    const dh = e.target.closest('#hand-drawer .hd-row > .card');
    if (dh) {
      const iid = dh.dataset.iid;
      const sideEl = elOf(iid);
      if (sideEl && (variantsFor(iid).length || acts().some((a) => a.type === 'charge' && a.card === iid))) {
        const row = dh.parentElement;
        U.drag = { el: sideEl, drawerEl: dh, fromDrawer: true, scrollable: row.scrollWidth > row.clientWidth + 4, x: e.clientX, y: e.clientY, ghost: null, id: e.pointerId };
      }
      return;
    }
    const h = hit?.matches('#my-hand > .card') ? hit : null;
    if (h && (variantsFor(h.dataset.iid).length || acts().some((a) => a.type === 'charge' && a.card === h.dataset.iid))) U.drag = { el: h, x: e.clientX, y: e.clientY, ghost: null, id: e.pointerId };
  });
  stage.addEventListener('pointermove', (e) => {
    if (U.swipe) {
      if (!S.swipe || presenting || destroyed || !['free', 'untap'].includes(U.mode)) return;
      const hit = document.elementFromPoint(e.clientX, e.clientY);
      const c = hit && hit.closest(U.mode === 'untap' ? '#my-battle .card, #my-mana > .card' : '#my-mana > .card');
      if (c && !U.swipe.seen.has(c)) { U.swipe.seen.add(c); if (U.mode === 'untap') untapOne(c); else tapForPay(c, U.swipe.action); }
      return;
    }
    const d = U.drag;
    if (!d || e.pointerId !== d.id) return;
    const dx = (e.clientX - d.x) / motion.K, dy = (e.clientY - d.y) / motion.K;
    if (!d.ghost && d.fromDrawer && d.scrollable && Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy) * 1.15) {
      U.drag = null;
      return;
    }
    if (!d.ghost && Math.hypot(dx, dy) > 8) {
      closeGraveList();
      if (U.sel || U.targets) cancelPay(true);
      const r = rel(d.fromDrawer ? d.drawerEl : d.el);
      if (d.fromDrawer) handDrawerEl.classList.add('drag-hide');
      d.r = r; d.ghost = put(makeCard(defOf(d.el.dataset.iid), { w: 90 }), r.x, r.y); d.ghost.style.zIndex = 56; d.el.style.visibility = 'hidden';
      try { stage.setPointerCapture(e.pointerId); } catch { /* */ }
      const charge = acts().some((a) => a.type === 'charge' && a.card === d.el.dataset.iid);
      const playable = variantsFor(d.el.dataset.iid).length;
      setPrompt(charge && playable ? 'Drop on your mana to charge · on the battle zone to play'
        : charge ? 'Drop on your mana to charge' : 'Drop on the battle zone to play');
    }
    if (d.ghost) d.ghost.style.translate = `${dx}px ${dy}px`;
  });
  const endPointer = (e) => {
    if (U.swipe) { U.swipe = null; try { stage.releasePointerCapture(e.pointerId); } catch { /* */ } }
    const d = U.drag;
    if (d && e.pointerId !== d.id) return;
    U.drag = null;
    if (!d || !d.ghost) return;
    U.swallow = true;
    try { stage.releasePointerCapture(e.pointerId); } catch { /* */ }
    const p = rel(d.ghost);
    const bounds = stage.getBoundingClientRect(), point = { cx: (e.clientX - bounds.left) / motion.K, cy: (e.clientY - bounds.top) / motion.K };
    const charge = acts().find((a) => a.type === 'charge' && a.card === d.el.dataset.iid);
    const inside = (el, pad = 0, at = point) => {
      const r = rel(el);
      return at.cx >= r.x - pad && at.cx <= r.x + r.w + pad && at.cy >= r.y - pad && at.cy <= r.y + r.h + pad;
    };
    const manaZone = $('#my-mana').parentElement;
    const inMana = inside(manaZone, 24, p) || inside(manaZone, 24, point);
    let vars = variantsFor(d.el.dataset.iid);
    const shield = st().players[me].shields.find((iid) => elOf(iid) && inside(elOf(iid)));
    const creature = st().players[me].battle.find((iid) => elOf(iid) && inside(elOf(iid)));
    if (shield) vars = vars.filter((v) => v.type === 'fortify' && v.shield === shield);
    else if (inside($('#my-battle').parentElement) || inside($('.band'))) {
      const targeted = vars.filter((v) => creature && (v.evo?.[0] === creature || v.creature === creature));
      if (targeted.length) vars = targeted;
    } else vars = [];
    d.ghost.remove(); d.el.style.visibility = '';
    if (e.type !== 'pointercancel' && inMana && charge) {
      if (d.fromDrawer) setHandDrawer(false, { animate: false });
      cancelPay(true); send(charge);
    } else if (e.type !== 'pointercancel' && vars.length) {
      if (d.fromDrawer) setHandDrawer(false, { animate: false });
      selectSource(d.el, vars);
    } else {
      if (d.fromDrawer && handDrawerOpen) {
        handDrawerEl.classList.remove('drag-hide');
        nudge(d.drawerEl);
        setPrompt(null);
      } else {
        nudge(d.el); cancelPay(); refreshMode();
      }
    }
  };
  stage.addEventListener('pointerup', endPointer);
  stage.addEventListener('pointercancel', endPointer);
  stage.addEventListener('click', (e) => {
    if (endEdit || e.target.closest('.end-editor')) return;
    const grave = e.target.closest('#my-grave, #opp-grave');
    if (grave) {
      const side = grave.id === 'my-grave' ? 'my' : 'opp';
      if (graveList && graveSide === side) closeGraveList(true); else showGraveList(side);
      return;
    }
    SFX.unlock();
    if (U.deckWait) { if (e.target.closest('#my-deck-col')) U.deckWait(); return; }
    if (U.swallow) { U.swallow = false; return; }
    if (e.target.closest('.inspect')) return;
    if (e.target.closest('.prompt-box, .ctray, .trigger-lift, .mp, .lg')) return;
    if (presenting) { skip(); return; }
    if (e.target === END_BTN) { pressEndTurn(); return; }
    const cardEl = cardAt(e.target);
    const iid = cardEl?.dataset.iid;
    if (U.mode === 'untap') { if (!cardEl) finishUntap(true); return; }
    if (U.mode === 'choose') {
      if (iid && U.onPick) U.onPick(iid);
      else if (cardEl?.dataset.key) inspect(cardEl.dataset.key, ov);
      return;
    }
    if (U.mode === 'free') {
      if (U.targets) {
        const key = e.target.closest('#oppid') ? 'oppid' : iid || ($('#opp-shields').closest('.zone').contains(e.target) ? 'oppshields' : null);
        if (key && U.targets.has(key)) { U.onTarget(key); return; }
        if (iid && iid === U.sel) { cancelPay(); return; }
      }
      if (cardEl && $('#my-hand').contains(cardEl)) { selectSource(cardEl); return; }
      if (cardEl && $('#my-battle').contains(cardEl) && !cardEl.classList.contains('under')) {
        if (variantsFor(iid).length) { selectSource(cardEl); return; }
        if (iid === U.sel) { cancelPay(); return; }
        selectAttacker(cardEl); return;
      }
      const myManaZone = $('#my-mana')?.parentElement;
      if (S.tapToCharge && U.sel && myManaZone?.contains(e.target)) {
        const charge = acts().find((a) => a.type === 'charge' && a.card === U.sel);
        if (charge && (!cardEl || !U.variants.length)) {
          cancelPay(true); send(charge); return;
        }
      }
      if (!cardEl && (U.sel || U.paid.length || U.targets)) { cancelPay(); return; }
    }
    if (cardEl?.dataset.key) inspect(cardEl.dataset.key, ov);
  });
  stage.addEventListener('contextmenu', (e) => {
    if (endEdit || e.target.closest('#my-grave, #opp-grave, .end-editor')) { e.preventDefault(); return; }
    const c = cardAt(e.target);
    if (c?.dataset.key) { e.preventDefault(); inspect(c.dataset.key, ov); }
  });
  $('#my-hand-hit').addEventListener('pointerover', (e) => {
    if (endEdit) return;
    const c = cardAt(e.target);
    $('#my-hand').querySelectorAll('.card').forEach((x) => x.classList.toggle('hov', x === c));
  });
  $('#my-hand-hit').addEventListener('pointerleave', () => $('#my-hand').querySelectorAll('.hov').forEach((c) => c.classList.remove('hov')));
  const onKey = (e) => {
    if (e.key !== 'Escape' || e.defaultPrevented || destroyed) return;
    e.preventDefault();
    if (e.repeat) return;
    const inspector = [...ov.querySelectorAll(':scope > .inspect')].at(-1);
    const cardList = [...ov.querySelectorAll('.card-list:not([hidden])')].at(-1);
    const panel = ov.querySelector('.lg, .mp');
    const target = duelEscapeTarget({ inspector, cardList, panel, editor: endEdit, handDrawer: handDrawerOpen });
    if (target === 'inspector') inspector.remove();
    else if (target === 'cardList') {
      if (cardList === graveList) closeGraveList(true);
      else {
        cardList.dataset.scrollTop = cardList.scrollTop;
        cardList.hidden = true;
        const reopen = ov.querySelector('[data-reopen-list]');
        if (reopen) { reopen.hidden = false; reopen.focus({ preventScroll: true }); }
      }
    } else if (target === 'panel') { if (panel.classList.contains('lg')) closeLog(); else closeMenu(); }
    else if (target === 'editor') finishEndEdit(false);
    else if (target === 'handDrawer') setHandDrawer(false, { animate: true });
    else openMenu();
  };
  addEventListener('keydown', onKey, true);
  const onMenuOutside = (e) => {
    if (e.target.closest?.('.inspect')) return;
    const panel = ov.querySelector('.mp, .lg');
    if (e.target.closest?.('#tmenu, #tlog, #tlog-corner') && panel) return; // the plates toggle and swap the panels themselves
    if (!panel) {
      if (!graveList || graveList.contains(e.target) || e.target.closest('#my-grave, #opp-grave, #tmenu, #tlog, #tlog-corner')) return;
      e.preventDefault(); e.stopPropagation();
      if (e.type === 'click') closeGraveList();
      return;
    }
    if (panel.contains(e.target)) return;
    // Consume the whole click so closing cannot play a card or skip a motion.
    e.preventDefault(); e.stopPropagation();
    if (e.type === 'click') { if (panel.classList.contains('lg')) closeLog(); else closeMenu(); }
  };
  addEventListener('pointerdown', onMenuOutside, true);
  addEventListener('click', onMenuOutside, true);
  $('#tmenu').addEventListener('click', (e) => { e.stopPropagation(); openMenu(); });
  $('#tlog').addEventListener('click', (e) => { e.stopPropagation(); openLog(); });
  $('#tlog-corner').addEventListener('click', (e) => { e.stopPropagation(); openLog(); });

  // ---------- menu and log (design/table-menu-v2.html, Package C, approved 2026-10-28) ----------
  const LOG = []; // Developer steps of this session, oldest first, newest 300 kept.
  const debugStore = createProfileStore(localStorage);
  let humanStep = null, unread = 0, shownNew = 0, listening = false;
  function syncLogDot() { for (const d of stage.querySelectorAll('#tlog .dot, #tlog-corner .dot')) d.hidden = unread === 0 || !!ov.querySelector('.lg'); }
  function setPlate(id, on) { const b = $(id); b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); }
  function logStep({ actor = 'you', action = null, res, error, entry = null, step = view?.step ?? 0 }) {
    if (destroyed) return entry;
    let saved, readError;
    if (res?.ok === true && !ctl.isRemote) {
      try { saved = debugStore.getSelectedProfile()?.matches?.[res.id]; }
      catch (err) { readError = logError(err, 'read raw events'); }
    }
    const next = logEntry({ actor, action, res, error, step }, saved);
    if (readError) next.errors.push(readError);
    if (entry) {
      if (entry.step === next.step && entry.eventSource === 'raw' && next.eventSource === 'view') { next.events = entry.events; next.eventSource = 'raw'; }
      next.errors = [...entry.errors, ...next.errors]; Object.assign(entry, next);
    }
    else { entry = pushLog(LOG, next); if (ov.querySelector('.lg')) shownNew++; else unread = Math.min(unread + 1, LOG.length); }
    syncLogDot(); renderLog();
    return entry;
  }
  function recordError(error, context) {
    const entry = humanStep || LOG.findLast(row => row.step === view?.step)
      || logStep({ actor: view?.isHumanTurn === false ? 'ai' : 'you' });
    if (!entry) return;
    entry.errors.push(logError(error, context));
    renderLog();
  }
  async function dispatchLogged(action, dispatch) {
    const entry = logStep({ action });
    humanStep = entry;
    try {
      const res = await dispatch();
      logStep({ actor: 'you', action, res, entry });
      return res;
    } catch (error) {
      const res = { ok: false, reason: String(error?.message ?? error), step: view?.step };
      logStep({ actor: 'you', action, res, error, entry });
      refreshMode();
      return res;
    } finally { if (humanStep === entry) humanStep = null; }
  }
  // Header lines of the downloaded .txt: which match the steps belong to.
  function logMeta() {
    let saved = null;
    if (!ctl.isRemote) {
      try { saved = debugStore.getSelectedProfile()?.matches?.[view?.id] || null; } catch { /* the steps still download */ }
    }
    const ai = saved?.aiContext, personality = ai?.personality;
    return {
      saved: new Date().toISOString(), match: view?.id, turn: view?.state?.turn,
      'your deck': saved?.deckNames?.player, 'opponent deck': saved?.deckNames?.opponent,
      opponent: personality ? [personality.id || personality, personality.name].filter(Boolean).join(' · ') : null, rank: ai?.rank,
      'mistake rate': mistakeRateText(ai?.rank)
    };
  }
  function renderLog() {
    const list = ov.querySelector('.lg .lg-list');
    if (list) list.innerHTML = logRowsHtml(LOG, { unread: shownNew });
  }

  // The Change control listens for one key; Esc cancels, reserved keys are refused with the reason and it keeps listening.
  function setKeyUi(panel, state, msg, kind) {
    const kc = panel.querySelector('.keyctl'), km = panel.querySelector('.kmsg');
    kc.dataset.s = state;
    kc.querySelector('.kcap').textContent = state === 'listen' || state === 'bad' ? 'Press a key…' : keyLabel(S.endKey);
    km.textContent = msg; km.className = 'kmsg' + (kind ? ' ' + kind : '');
  }
  function refreshSummaries(panel) { menuSummaryHtml(S).forEach((t, i) => { const el = panel.querySelectorAll('.mp-ah small')[i]; if (el) el.innerHTML = t; }); }
  const onKeyListen = (e) => {
    const panel = ov.querySelector('.mp');
    if (!listening || !panel) { stopListen(); return; }
    e.preventDefault(); e.stopPropagation();
    const j = judgeEndKey(e);
    if (j.kind === 'ignore') return;
    if (j.kind === 'cancel') { stopListen(); setKeyUi(panel, 'idle', KEY_MESSAGES.cancel); return; }
    if (j.kind === 'refuse') { setKeyUi(panel, 'bad', j.reason, 'bad'); return; }
    S.endKey = j.key; saveSettings(S); stopListen();
    setKeyUi(panel, 'saved', KEY_MESSAGES.saved(j.key), 'ok'); refreshSummaries(panel); sfx('tick');
  };
  function startListen(panel) { if (!listening) { listening = true; addEventListener('keydown', onKeyListen, true); } setKeyUi(panel, 'listen', KEY_MESSAGES.listen); }
  function stopListen() { if (listening) { listening = false; removeEventListener('keydown', onKeyListen, true); } }

  // The End turn keybind goes through the same path as clicking the button, only when that click would be allowed.
  const onEndKey = (e) => {
    if (destroyed || listening || e.repeat || e.defaultPrevented || e.ctrlKey || e.altKey || e.metaKey || !sameKey(e.key, S.endKey)) return;
    if (!myTurnToDecide() || endEdit || END_BTN.disabled || U.mode !== 'free' || U.deckWait) return;
    if (stage.querySelector('.mp, .lg, .prompt-box, .ctray, .trigger-lift, .inspect, .scan-zoom, .end-editor, .result')) return;
    const focus = document.activeElement;
    if (focus?.matches?.('input, textarea, select, [contenteditable]')) return;
    // Space also presses whichever button has focus, so it must not fire a second action there.
    if (S.endKey === ' ' && focus?.closest?.('button, a[href], summary, [role="button"]')) return;
    e.preventDefault();
    pressEndTurn();
  };
  addEventListener('keydown', onEndKey);

  function openMenu() {
    if (endEdit || destroyed) return;
    if (ov.querySelector('.mp')) { closeMenu(); return; }
    setHandDrawer(false, { animate: false });
    closeLog({ focus: false });
    closeGraveList();
    const panel = put(div('mp mpC', menuHtml(S, { open: 0, active: view?.status === 'active' })), 40, 120, ov);
    panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-label', 'Menu');
    setPlate('#tmenu', true);
    sfx('swish');
    A(panel, [{ opacity: 0 }, { opacity: 1 }], FRAME * 2, { easing: 'steps(2)' });
    panel.querySelector('.mp-ah[aria-expanded="true"]').focus({ preventScroll: true });
    panel.addEventListener('click', onMenuClick);
  }
  async function onMenuClick(e) {
    e.stopPropagation();
    const panel = e.currentTarget;
    const ah = e.target.closest('.mp-ah');
    if (ah) {
      panel.querySelectorAll('.mp-ah').forEach((x) => x.setAttribute('aria-expanded', String(x === ah)));
      panel.querySelectorAll('.mp-body').forEach((x) => { x.hidden = x.dataset.b !== ah.dataset.g; });
      return;
    }
    const set = (k, v) => { S[k] = v; saveSettings(S); applySettings(); sfx('tick'); refreshSummaries(panel); };
    const b = e.target.closest('.seg2 button[data-v]');
    if (b) {
      const k = b.parentElement.dataset.k, raw = b.dataset.v;
      set(k, raw === 'true' ? true : raw === 'false' ? false : /^\d+$/.test(raw) && k !== 'speed' ? Number(raw) : raw);
      b.parentElement.querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
      return;
    }
    const sb = e.target.closest('.step button');
    if (sb) {
      const s = sb.parentElement, o = JSON.parse(s.dataset.o);
      const i = (Number(s.dataset.i) + Number(sb.dataset.d) + o.length) % o.length;
      s.dataset.i = i; s.querySelector('b').textContent = o[i];
      set(s.dataset.k, i + 1);
      return;
    }
    const a = e.target.closest('[data-a]')?.dataset.a;
    if (a === 'close') closeMenu();
    else if (a === 'end-edit') { closeMenu(); editEndButton(); }
    else if (a === 'end-default') { S.endPos = null; saveSettings(S); placeEndButton(); }
    else if (a === 'key-change') startListen(panel);
    else if (a === 'key-default') { stopListen(); S.endKey = END_KEY_DEFAULT; saveSettings(S); setKeyUi(panel, 'idle', KEY_MESSAGES.dflt); refreshSummaries(panel); sfx('tick'); }
    else if (a === 'leave') { closeMenu(); ctl.leave(); }
    else if (a === 'surrender') {
      const s = e.target.closest('[data-a]');
      if (s.dataset.sure) { closeMenu(); await dispatchLogged({ type: 'surrender' }, () => ctl.surrender()); }
      else { s.dataset.sure = '1'; s.textContent = 'Tap again to surrender'; }
    }
  }
  function closeMenu({ focus = true } = {}) {
    stopListen();
    ov.querySelector('.mp')?.remove();
    setPlate('#tmenu', false);
    if (focus) $('#tmenu').focus({ preventScroll: true });
  }
  function openLog() {
    if (endEdit || destroyed) return;
    if (ov.querySelector('.lg')) { closeLog(); return; }
    setHandDrawer(false, { animate: false });
    closeMenu({ focus: false });
    closeGraveList();
    shownNew = unread; unread = 0;
    const panel = put(div('lg', logHtml(LOG, { unread: shownNew })), 40, 60, ov);
    panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-label', 'Log');
    setPlate('#tlog', true); setPlate('#tlog-corner', true); syncLogDot();
    sfx('swish');
    A(panel, [{ opacity: 0 }, { opacity: 1 }], FRAME * 2, { easing: 'steps(2)' });
    panel.querySelector('.mp-x').focus({ preventScroll: true });
    panel.addEventListener('click', async (e) => {
      e.stopPropagation();
      if (e.target.closest('[data-a="close"]')) closeLog();
      if (e.target.closest('[data-a="copy"]')) {
        try { await navigator.clipboard.writeText(logJsonLines(LOG)); panel.querySelector('.lg-foot').textContent = 'Copied JSON lines.'; }
        catch (error) { recordError(error, 'copy log'); panel.querySelector('.lg-foot').textContent = 'Copy failed. Select the rows to copy manually.'; }
      }
      if (e.target.closest('[data-a="download"]')) {
        try {
          const a = document.createElement('a');
          a.href = URL.createObjectURL(new Blob([logText(LOG, logMeta())], { type: 'text/plain;charset=utf-8' }));
          a.download = logFileName(view?.id); a.click();
          setTimeout(() => URL.revokeObjectURL(a.href), 0);
          panel.querySelector('.lg-foot').textContent = 'Saved ' + a.download + '.';
        } catch (error) { recordError(error, 'download log'); panel.querySelector('.lg-foot').textContent = 'Download failed. Use Copy instead.'; }
      }
    });
  }
  function closeLog({ focus = true } = {}) {
    ov.querySelector('.lg')?.remove();
    shownNew = 0;
    setPlate('#tlog', false); setPlate('#tlog-corner', false); syncLogDot();
    if (focus) $('#tlog').focus({ preventScroll: true });
  }


  // ---------- presenting a new view: animate its events, then draw the truth ----------
  function snapshot() {
    const rects = new Map(), tapped = new Map();
    stage.querySelectorAll('.card[data-iid]').forEach((el) => {
      if (el.closest('.fx, .ov')) return;
      rects.set(el.dataset.iid, rel(el));
      tapped.set(el.dataset.iid, el.classList.contains('tapped'));
    });
    return { rects, tapped };
  }
  const zoneEl = (side, z) => $(`#${side === me ? 'my' : 'opp'}-${z}`);
  function anchor(side, zone) {
    const map = { battle: 'battle', shields: 'shields', mana: 'mana', hand: 'hand', deck: 'deck', grave: 'grave', gear: 'battle', castle: 'shields' };
    const z = map[zone] || 'grave';
    const el = zoneEl(side, z);
    if (!el) return { x: 200, y: 460, w: 70, h: 98, cx: 235, cy: 509 };
    const r = rel(el);
    if (z === 'deck' || z === 'grave') return { x: r.x, y: r.y, w: 70, h: 98, cx: r.x + 35, cy: r.y + 49 };
    return { x: r.cx - 35, y: r.cy - 49, w: 70, h: 98, cx: r.cx, cy: r.cy };
  }
  function ownerOf(iid, s) { return s.cards[iid]?.owner ?? me; }
  async function flyGhost(def, from, to, o = {}) {
    const w = o.w || 70;
    const el = put(makeCard(def, { w, back: !def || o.back }), to.x, to.y);
    el.style.transformOrigin = '0 0'; el.style.zIndex = 5;
    const kf = [{ translate: `${from.x - to.x}px ${from.y - to.y}px`, scale: from.w / w }, { translate: '0 0', scale: 1 }];
    if (o.lift) kf.splice(1, 0, { translate: '0 -10px', scale: 1, offset: 0.8 });
    const jobs = [A(el, kf, o.ms || 280)];
    if (o.faceTo !== undefined) jobs.push(A(el.firstChild, [{ rotate: '0deg' }, { rotate: o.faceTo + 'deg' }], o.ms || 280));
    await Promise.all(jobs);
    return el;
  }
  function reveal(iid) { U.arrivals?.delete(iid); const e = elOf(iid); if (e) { e.style.visibility = ''; if (e._tok) e._tok.style.visibility = ''; } }

  async function presentOpening(next, batches) {
    view = next; presenting = true; clock.pause(); U.mode = 'busy'; stage.dataset.mode = 'busy';
    END_BTN.disabled = true;
    clearMarks(); closeGraveList();
    U.deferred = []; U.unbroken.clear(); U.broken.clear(); U.shieldOrder = [[], []];
    U.arrivals = new Set(batches.flat(2).map(card => card.iid));
    draw({ tapped: new Map(), hidden: U.arrivals });
    setPrompt(null);
    try {
      for (const rounds of batches) {
        const flights = [];
        for (let i = 0; i < rounds.length; i++) {
          if (destroyed) break;
          sfx('swish');
          for (const card of rounds[i]) flights.push((async () => {
            const dst = elOf(card.iid);
            const ghost = await flyGhost(null, anchor(card.side, 'deck'), rel(dst), { w: card.width, ms: DEAL_FLIGHT });
            ghost.remove();
            if (destroyed) return;
            reveal(card.iid);
            await A(dst, [{ translate: '0 2px' }, { translate: '0 0' }], 120, { fill: 'none' });
          })());
          if (i < rounds.length - 1) await wait(DEAL_STAGGER);
        }
        await Promise.all(flights);
        if (destroyed) break;
      }
    } catch (err) { recordError(err, 'table opening deal'); console.error('table opening deal', err); }
    fx.replaceChildren(); U.arrivals.clear();
    motion.skipping = false; presenting = false;
    if (destroyed) return;
    draw();
    await settleEndEdit();
  }

  async function present(next, events) {
    if (endEdit) await endEdit.closed;
    if (destroyed) return;
    const prev = view;
    if (prev && prev.id !== next.id) { LOG.length = 0; unread = shownNew = 0; syncLogDot(); renderLog(); }
    if (humanStep?.ok === null && next.id === view?.id) logStep({ ...humanStep, res: next, entry: humanStep });
    const opening = openingDealPlan(next, prev);
    if (opening.length && !motion.instant) { await presentOpening(next, opening); return; }
    if (!prev || prev.id !== next.id || prev.playerIndex !== next.playerIndex || next.state.turn < prev.state.turn) sickLastDraw.clear();
    const matching = prev && prev.id === next.id && prev.playerIndex === next.playerIndex && next.status === 'active' && !motion.instant;
    const shown = new Set(U.broken);
    if (!matching) {
      U.deferred = []; U.unbroken.clear(); U.broken.clear(); U.shieldOrder = [[], []];
    } else {
      // A rejected action can re-present the same step; it must not release later shields.
      if (next.step !== undefined && next.step === prev.step && !(events || []).length) { view = next; draw(); await settleEndEdit(); return; }
      const incoming = events || [];
      const moved = new Set(incoming.flatMap((ev) => [ev.card, ev.shield].filter(Boolean)));
      const deferred = U.deferred.filter((ev) => {
        const iid = ev.shield || ev.card;
        return !iid || (next.state.cards[iid] && (['shields', 'hand'].includes(E.zoneOf(next.state, iid)) || moved.has(iid)));
      });
      events = [...deferred, ...incoming];
      U.deferred = [];
      U.broken = new Set([...U.broken].filter((iid) => E.zoneOf(next.state, iid) === 'shields'));
      const pd = next.state.pending;
      const stop = pd?.kind === 'trigger' && pd.player === next.playerIndex
        ? events.findIndex((ev) => ev.t === 'break' && pd.options.includes(ev.shield)) : -1;
      if (stop >= 0) {
        const later = new Set(events.slice(stop + 1).filter((ev) => ev.t === 'break').map((ev) => ev.shield));
        events = events.filter((ev, i) => {
          if (i <= stop || !(ev.t === 'break' || (ev.t === 'move' && later.has(ev.card)))) return true;
          U.deferred.push(ev); return false;
        });
      }
      const breaks = [...events, ...U.deferred].filter((ev) => ev.t === 'break');
      U.unbroken = new Map(breaks.map((ev) => [ev.shield, ev.p]));
      for (const side of [0, 1]) {
        const ids = breaks.filter((ev) => ev.p === side).map((ev) => ev.shield);
        U.shieldOrder[side] = [...new Set([...U.shieldOrder[side], ...prev.state.players[side].shields, ...ids])];
      }
    }
    const animate = events && events.length && prev && prev.id === next.id && !motion.instant;
    if (!animate) { view = next; motion.skipping = false; draw(); await settleEndEdit(); maybeResult(); return; }
    presenting = true; clock.pause(); stage.dataset.mode = 'busy';
    clearMarks(); setPrompt(null);
    const before = snapshot(), oldState = prev.state;
    view = next;
    const s = next.state;
    const arrivals = new Set();
    U.arrivals = arrivals;
    for (const ev of events) {
      if (['draw', 'charge', 'summon', 'generate', 'ninja', 'fortify'].includes(ev.t) && ev.card) arrivals.add(ev.card);
      if (ev.t === 'cross' && ev.gear) arrivals.add(ev.gear);
      if (ev.t === 'move' && ev.card && ['battle', 'mana', 'hand', 'shields'].includes(ev.to)) arrivals.add(ev.card);
    }
    // Paid mana slides to the chosen end once it has paid for a card.
    const payTaps = []; let tapRun = [];
    for (const ev of events) {
      if (ev.t === 'tap' && s.players.some((p) => p.mana.includes(ev.card))) tapRun.push(ev.card);
      else if (['summon', 'cast', 'generate', 'cross', 'fortify'].includes(ev.t)) { if (tapRun.length) payTaps.push([ownerOf(tapRun[0], s), tapRun]); tapRun = []; }
    }
    for (const [side, ids] of payTaps) if (side !== me) gatherUsed(side, ids);
    draw({ tapped: before.tapped, hidden: arrivals, keepPiles: true });
    const ctx = { before, oldState, s, arrivals, broken: shown, phase: oldState.phase, defOf: (iid) => s.cards[iid]?.def ?? oldState.cards[iid]?.def ?? null, src: (iid) => loc.get(iid) || before.rects.get(iid) };
    loc.clear();
    try {
      let broke = false;
      for (const ev of events) {
        if (destroyed) return;
        if (ev.t === 'break') { if (broke) await wait(250); broke = true; }
        if (ev.t === 'phase') ctx.phase = ev.phase;
        await play(ev, ctx);
      }
    } catch (err) { recordError(err, 'table motion'); console.error('table motion', err); }
    if (U.arrow) { U.arrow.remove(); U.arrow = null; }
    await wait(120);
    fx.replaceChildren();
    ov.querySelectorAll('.ribbon, .seal, .stamp, .bigc').forEach((e) => e.remove());
    motion.skipping = false;
    presenting = false;
    if (destroyed) return;
    if (motion.instant) { U.deferred = []; U.unbroken.clear(); U.broken.clear(); }
    draw();
    await settleEndEdit();
    if (!U.deferred.length && !U.broken.size) U.shieldOrder = [[], []];
    maybeResult();
  }

  // One engine event → one approved motion. Unknown events are skipped; the final draw shows their result.
  async function play(ev, c) {
    const s = c.s;
    switch (ev.t) {
      case 'turn': {
        $('#turn-n').textContent = 'Turn ' + ev.n;
        $('#turn-w').textContent = ev.p === me ? 'Your turn' : "Opponent's turn";
        await F.scrollBanner(ev.p === me ? 'あなたのターン' : '相手のターン', `Turn ${ev.n}`, undefined, undefined, TURN_PACE);
        return;
      }
      case 'phase': setPhase(ev.phase); return;
      case 'tap': case 'untap': {
        const el = elOf(ev.card);
        if (!el) return;
        const on = ev.t === 'tap';
        if (el.classList.contains('tapped') === on) return;
        el.classList.toggle('tapped', on); sfx(on ? 'click' : 'tock');
        if (el.parentElement?.classList.contains('mrow')) layoutMana(el.parentElement);
        await wait(on ? 120 : 60 * (c.phase === 'untap' ? TURN_PACE : 1));
        return;
      }
      case 'draw': {
        const side = ev.p, dst = ev.card && elOf(ev.card);
        if (side === me && !motion.instant && (c.phase === 'draw' ? !S.autoDraw : !S.autoDrawEffect)) {
          const deck = $('#my-deck'); deck.classList.add('tgt');
          setPrompt('Draw · click your deck'); U.deckPhase = c.phase;
          await new Promise((resolve) => { U.deckWait = () => { U.deckWait = null; deck.classList.remove('tgt'); setPrompt(null); resolve(); }; });
          if (destroyed) return;
        }
        const from = anchor(side, 'deck');
        sfx('swish');
        if (side === me && dst) {
          const to = rel(dst);
          const g = await flyGhost(null, from, to, { w: 90, ms: 450 });
          await F.flipTo(g, c.defOf(ev.card));
          reveal(ev.card); g.remove(); await F.settle(dst);
          await wait(120);
        } else {
          const hand = $('#opp-hand'), last = hand.lastElementChild;
          const to = last ? rel(last) : anchor(side, 'hand');
          const g = await flyGhost(null, from, to, { w: 58, ms: 400 });
          g.remove();
          hand.querySelectorAll('.card').forEach((e) => { e.style.visibility = ''; });
          $('#opp-hand-n').textContent = 'Hand ' + s.players[opp].hand.length;
        }
        return;
      }
      case 'charge': {
        const dst = elOf(ev.card), from = c.src(ev.card) || anchor(ev.p, 'hand');
        if (!dst) return;
        const g = await flyGhost(c.defOf(ev.card), from, rel(dst), { faceTo: 180, ms: 300 });
        sfx('thunk'); F.puff(rel(dst));
        reveal(ev.card); g.remove();
        if (ev.tapped) { await wait(FRAME * 2); dst.classList.add('tapped'); sfx('click'); layoutMana(dst.parentElement); await wait(200); }
        return;
      }
      case 'summon': return summon(ev, c);
      case 'generate': {
        const dst = elOf(ev.card); if (!dst) return;
        sfx('swish');
        const g = await flyGhost(c.defOf(ev.card), c.src(ev.card) || anchor(ev.p, 'hand'), rel(dst), { ms: 320 });
        sfx('click'); sfx('thunk', 40); reveal(ev.card); g.remove(); await F.settle(dst);
        return;
      }
      case 'cross': {
        const dst = elOf(ev.gear) || elOf(ev.creature); if (!dst) return;
        sfx('swish');
        const g = await flyGhost(c.defOf(ev.gear), c.src(ev.gear) || rel(dst), rel(dst), { ms: 320 });
        sfx('click'); sfx('thunk', 40); reveal(ev.gear); g.remove();
        return;
      }
      case 'fortify': {
        const dst = elOf(ev.card); if (!dst) return;
        sfx('swish');
        const g = await flyGhost(c.defOf(ev.card), c.src(ev.card) || anchor(ev.p, 'hand'), rel(dst), { ms: 320 });
        reveal(ev.card); g.remove(); sfx('fortify');
        const crown = dst.parentElement?.querySelector('.crown');
        if (crown) await A(crown, [{ scale: '1 0' }, { scale: '1 1' }], FRAME * 3, { easing: 'steps(3)' });
        const r = rel(dst.parentElement || dst);
        await F.particles({ x: r.cx, y: r.y + 2, n: 8, colors: ['#B9AE97', '#8E8473'], size: 3, spread: 30, dy: 6, ms: FRAME * 4, steps: 4 });
        return;
      }
      case 'cast': return cast(ev, c);
      case 'reveal': {
        const ids = (ev.cards || []).filter((x, i) => x && (ev.defs?.[i] || c.defOf(x)));
        if (!ids.length) return;
        const w = ids.length > 3 ? 70 : 100, gap = 8, total = ids.length * (w + gap) - gap, x0 = 209 - total / 2;
        const els = ids.map((x, i) => { const e = put(makeCard(ev.defs?.[ev.cards.indexOf(x)] || c.defOf(x), { w }), x0 + i * (w + gap), 400 - w * 0.7, ov); e.classList.add('bigc'); return e; });
        sfx('swish');
        await Promise.all(els.map((e, i) => A(e, [{ opacity: 0, translate: '0 10px' }, { opacity: 1, translate: '0 0' }], 200, { delay: i * FRAME })));
        // readable hold; a tap on the table ends it early (capture + stop so the stage click handler does not skip() the whole sequence)
        let tap;
        try {
          await Promise.race([wait(1400 + 300 * ids.length), new Promise((r) => { tap = (e) => { e.stopImmediatePropagation(); e.preventDefault(); r(); }; stage.addEventListener('click', tap, true); })]);
        } finally { stage.removeEventListener('click', tap, true); }
        await Promise.all(els.map((e) => A(e, [{ opacity: 1 }, { opacity: 0 }], FRAME * 2, { easing: 'steps(2)' })));
        els.forEach((e) => e.remove());
        return;
      }
      case 'attack': {
        const a = elOf(ev.attacker);
        if (!a) return;
        if (!a.classList.contains('tapped')) { a.classList.add('tapped'); sfx('click'); await wait(170); }
        const tside = ownerOf(ev.attacker, s) === me ? opp : me;
        const t = ev.target === 'player' ? anchor(tside, 'shields') : (elOf(ev.target) ? rel(elOf(ev.target)) : anchor(tside, 'battle'));
        if (U.arrow) U.arrow.remove(0);
        U.arrow = F.arrow(rel(a), t);
        await U.arrow.draw(240);
        if (ev.target !== 'player' && elOf(ev.target)) await F.pulse(elOf(ev.target), 2);
        return;
      }
      case 'block': {
        const b = elOf(ev.blocker); if (!b) return;
        const dir = ownerOf(ev.blocker, s) === me ? -14 : 14;
        A(b, [{ translate: '0 0' }, { translate: `0 ${dir}px` }, { translate: '0 0' }], 360, { fill: 'none' });
        if (!b.classList.contains('tapped')) { b.classList.add('tapped'); sfx('click'); }
        await wait(170);
        const r = rel(b);
        const stp = F.stamp('ブロック', r.cx, r.cy, '', fx); sfx('block');
        const att = s.attack?.attacker || null;
        if (U.arrow) { U.arrow.remove(80); U.arrow = null; }
        const aEl = att && elOf(att);
        if (aEl) { U.arrow = F.arrow(rel(aEl), r); await U.arrow.draw(140); }
        await wait(380); stp.remove();
        return;
      }
      case 'battle': return battle(ev, c);
      case 'break': return breakShield(ev, c);
      case 'trigger': {
        const r = c.src(ev.card) || anchor(ownerOf(ev.card, s), 'shields');
        const seal = F.stamp('S・<br>トリガー', Math.min(470, r.cx + 40), r.cy - 30, 'wax', ov);
        sfx('trigger'); F.shake();
        await wait(FRAME * 6); seal.remove();
        return;
      }
      case 'destroy': {
        const r = c.src(ev.card);
        if (!r || c.crumbled?.has(ev.card)) return;
        const g = put(makeCard(c.defOf(ev.card), { w: 70 }), r.x, r.y); g.style.zIndex = 5;
        await F.crumble(g); g.remove();
        loc.set(ev.card, anchor(ownerOf(ev.card, s), 'grave'));
        return;
      }
      case 'move': return move(ev, c);
      case 'ninja': {
        const dst = elOf(ev.card); if (!dst) return;
        const r = rel(dst);
        F.smoke(r.cx, r.cy); await wait(FRAME * 2);
        reveal(ev.card); sfx('thunk');
        await A(dst, [{ scale: 0.6, opacity: 0 }, { scale: 1.08, opacity: 1, offset: 0.66 }, { scale: 1, opacity: 1 }], FRAME * 3, { easing: 'steps(3)' });
        const stp = F.stamp('ニンジャ・ストライク', r.cx, r.y - 4, '', fx); sfx('wax');
        await wait(500); stp.remove();
        return;
      }
      case 'shuffle': sfx('swish'); { const d = zoneEl(ev.p, 'deck'); if (d) await A(d, [{ translate: '0 0' }, { translate: '2px 0' }, { translate: '-2px 0' }, { translate: '0 0' }], FRAME * 4, { easing: 'steps(4)', fill: 'none' }); } return;
      case 'extraTurn': { const rb = F.ribbon('もう一度 · Extra turn', 209, 440); sfx('hichime'); await wait(600); rb.remove(); return; }
      case 'replace': case 'shieldSaver': {
        const r = c.src(ev.card) || (elOf(ev.card) && rel(elOf(ev.card)));
        if (!r) return;
        const stp = F.stamp(ev.kind === 'saver' || ev.kind === 'shield_saver' ? 'セイバー' : '置換', r.cx, r.cy, '', fx); sfx('wax');
        await wait(420); stp.remove();
        return;
      }
      case 'win': return;
      default: return;
    }
  }
  async function summon(ev, c) {
    const s = c.s, side = ev.p, dst = elOf(ev.card);
    const def = c.defOf(ev.card);
    const from = c.src(ev.card) || anchor(side, 'hand');
    if (!dst) { // it entered and left again in the same action: land it at the zone, the next event takes it on
      const to = anchor(side, 'battle');
      const g = await flyGhost(def, from, to, { ms: 360, lift: true }); g.remove();
      loc.set(ev.card, to);
      return;
    }
    const to = rel(dst);
    if (ev.evo && ev.evo.length) {
      sfx('swish'); sfx('rise');
      const g = await flyGhost(def, from, to, { ms: 380, lift: true });
      SFX.civ('evolve', card(def)?.civs || ['fire']);
      reveal(ev.card); g.remove();
      await Promise.all([F.glint(rel(dst.parentElement?.classList.contains('slot') ? dst.parentElement : dst)), F.placeFx(dst, def, 'evolution')]);
      return;
    }
    if (side === me) { F.rune(to.cx, to.cy + 4, (card(def)?.civs || []).map((x) => CIV[x])); sfx('chime'); }
    sfx('swish');
    const g = await flyGhost(def, from, to, { ms: side === me ? 400 : 320, lift: true });
    const back = [...dst.parentElement.children].indexOf(dst.closest('.slot') || dst) >= 5;
    sfx(back ? 'backrow' : 'thunk');
    reveal(ev.card); g.remove();
    await Promise.all([F.settle(dst), F.placeFx(dst, def)]);
  }
  async function cast(ev, c) {
    const side = ev.p, def = c.defOf(ev.card), Wd = 150, cx = 209, cy = 480;
    const from = c.src(ev.card) || anchor(side, 'hand');
    const el = put(makeCard(side === me ? def : null, { w: Wd, back: side !== me }), cx - Wd / 2, cy - Wd * 0.7, ov);
    el.classList.add('bigc'); el.style.transformOrigin = '0 0'; el.style.zIndex = 6;
    sfx('swish');
    await A(el, [{ translate: `${from.x - (cx - Wd / 2)}px ${from.y - (cy - Wd * 0.7)}px`, scale: from.w / Wd }, { translate: '0 0', scale: 1 }], 240);
    let seal = null;
    if (side === me) SFX.civ('cast', card(def)?.civs || ['light']);
    else {
      await F.flipTo(el, def);
      const r = rel(el);
      seal = put(div('seal', 'D'), r.x + r.w - 6, r.y + 8, ov);
      SFX.civ('reveal', card(def)?.civs || ['light']);
      A(seal, [{ scale: 2, opacity: 0 }, { scale: 1, opacity: 1 }], FRAME * 3, { easing: 'steps(3)' });
    }
    const rb = F.ribbon(esc((side === me ? '' : 'Opponent casts · ') + nameOf(def)), cx, cy + Wd * 0.7 + 8);
    await wait(side === me ? 240 : 440);
    seal?.remove();
    await F.burn(el, anchor(side, 'grave'), 280);
    el.remove();
    A(rb, [{ opacity: 1 }, { opacity: 0 }], FRAME * 2, { easing: 'steps(2)' }).then(() => rb.remove());
    loc.set(ev.card, anchor(side, 'grave'));
  }
  async function battle(ev, c) {
    const s = c.s, ra = c.src(ev.a) || (elOf(ev.a) && rel(elOf(ev.a))), rb = c.src(ev.b) || (elOf(ev.b) && rel(elOf(ev.b)));
    if (!ra || !rb) return;
    if (U.arrow) { U.arrow.remove(60); U.arrow = null; }
    const aSide = ownerOf(ev.a, s), cx = 209, BY = 480;
    const ya = aSide === me ? BY + 6 : BY - 104, yb = aSide === me ? BY - 104 : BY + 6;
    const ca = put(makeCard(c.defOf(ev.a), { w: 70 }), ra.cx - 35, ra.cy - 49), cb = put(makeCard(c.defOf(ev.b), { w: 70 }), rb.cx - 35, rb.cy - 49);
    ca.style.zIndex = cb.style.zIndex = 6;
    [ev.a, ev.b].forEach((x) => { const e = elOf(x); if (e) e.style.visibility = 'hidden'; });
    const ta = { x: cx - 35 - (ra.cx - 35), y: ya - (ra.cy - 49) }, tb = { x: cx - 35 - (rb.cx - 35), y: yb - (rb.cy - 49) };
    sfx('whoosh');
    await Promise.all([
      A(ca, [{ translate: '0 0', rotate: '90deg' }, { translate: `${ta.x}px ${ta.y}px`, rotate: '0deg' }], 220),
      A(cb, [{ translate: '0 0' }, { translate: `${tb.x}px ${tb.y}px` }], 220)
    ]);
    const chip = (n, y) => { const d = put(div('chip', String(n ?? '')), cx + 66, y); A(d, [{ scale: 1.6, opacity: 0 }, { scale: 1, opacity: 1 }], FRAME * 2, { easing: 'steps(2)' }); return d; };
    const c1 = chip(ev.pa, ya + 49), c2 = chip(ev.pb, yb + 49);
    sfx('clash');
    const f = put(div('flash'), 0, 0);
    await A(f, [{ opacity: 0 }, { opacity: 0.55 }, { opacity: 0 }], FRAME * 2, { easing: 'steps(2)' });
    f.remove();
    const winners = ev.winners || (ev.winner ? [ev.winner] : []);
    c.crumbled ||= new Set();
    const dies = [ev.a, ev.b].filter((x) => !winners.includes(x) && E.zoneOf(s, x) !== 'battle');
    await Promise.all(dies.map((x) => { c.crumbled.add(x); loc.set(x, anchor(ownerOf(x, s), 'grave')); return F.crumble(x === ev.a ? ca : cb); }));
    c1.remove(); c2.remove();
    const back = [];
    if (!dies.includes(ev.a)) back.push(A(ca, [{ translate: `${ta.x}px ${ta.y}px`, rotate: '0deg' }, { translate: '0 0', rotate: '90deg' }], 200));
    if (!dies.includes(ev.b)) back.push(A(cb, [{ translate: `${tb.x}px ${tb.y}px` }, { translate: '0 0' }], 200));
    await Promise.all(back);
    ca.remove(); cb.remove();
    [ev.a, ev.b].forEach((x) => { const e = elOf(x); if (e && !dies.includes(x)) e.style.visibility = ''; });
  }
  async function breakShield(ev, c) {
    const s = c.s, r = c.src(ev.shield) || (elOf(ev.shield) && rel(elOf(ev.shield)));
    if (!r) return;
    if (U.arrow) { U.arrow.remove(60); U.arrow = null; }
    const old = elOf(ev.shield);
    const cr = F.crack(r);
    for (let i = 0; i < 3; i++) { cr.show(i); sfx('crack'); await wait(FRAME); }
    cr.remove();
    if (old && old.closest('.row.shields')) old.style.visibility = 'hidden';
    F.shards(r);
    U.unbroken.delete(ev.shield); c.broken.add(ev.shield);
    const actual = E.zoneOf(s, ev.shield), zone = actual === 'shields' ? 'hand' : actual, def = c.defOf(ev.shield);
    if (actual === 'shields') U.broken.add(ev.shield);
    c.arrivals.add(ev.shield);
    draw({ tapped: snapshot().tapped, hidden: c.arrivals, keepPiles: true });
    if (ev.p === me && def) { // your own shield turns face up for you on its way to your hand
      const g = put(makeCard(null, { w: 70, back: true }), r.x, r.y); g.style.zIndex = 6;
      await F.flipTo(g, def);
      const dst = elOf(ev.shield), to = dst && zone === 'hand' ? rel(dst) : anchor(me, zone || 'hand');
      sfx('swish');
      await A(g, [{ translate: '0 0' }, { translate: `${to.x - r.x}px ${to.y - r.y}px` }], 260);
      g.remove(); reveal(ev.shield); loc.set(ev.shield, to);
    } else { // the opponent's broken shield stays hidden from you
      const hand = $('#opp-hand'), dst = elOf(ev.shield);
      const to = dst ? rel(dst) : anchor(ev.p, zone || 'hand');
      sfx('swish');
      const g = await flyGhost(zone === 'hand' || !def ? null : def, r, to, { w: zone === 'hand' ? 58 : 70, ms: 260 });
      g.remove(); reveal(ev.shield); loc.set(ev.shield, to);
      $('#opp-hand-n').textContent = 'Hand ' + $('#opp-hand').children.length;
      hand.querySelectorAll('.card').forEach((e) => { if (e.dataset.iid === ev.shield) e.style.visibility = ''; });
    }
  }
  async function move(ev, c) {
    const s = c.s;
    if (!ev.card) { // a hidden card moved between zones you cannot see: a back slides between the piles
      return;
    }
    if (ev.from === 'shields' && ev.to === 'hand' && c.broken.has(ev.card)) { reveal(ev.card); return; }
    const side = ownerOf(ev.card, s), from = c.src(ev.card) || anchor(side, ev.from === 'shield_stack' ? 'shields' : ev.from);
    const def = c.defOf(ev.card), dst = elOf(ev.card);
    if (ev.from === 'battle' && ev.to === 'grave' && !c.crumbled?.has(ev.card)) {
      const g = put(makeCard(def, { w: 70 }), from.x, from.y); g.style.zIndex = 5;
      await F.crumble(g); g.remove(); loc.set(ev.card, anchor(side, 'grave'));
      return;
    }
    if (c.crumbled?.has(ev.card)) return;
    const to = dst ? rel(dst) : anchor(side, ev.to);
    const hidden = ev.to === 'hand' && side !== me;
    sfx('swish');
    const g = await flyGhost(hidden ? null : def, from, to, { w: dst ? to.w : (hidden ? 58 : 70), ms: 280, faceTo: ev.to === 'mana' ? 180 : undefined, back: hidden || ev.to === 'shields' || ev.to === 'deck' });
    if (ev.to === 'mana') { sfx('thunk'); F.puff(to); }
    g.remove(); reveal(ev.card); loc.set(ev.card, to);
  }

  // ---------- the end of the match: approved motion 16, then the reward plate ----------
  let resultShown = false;
  async function maybeResult() {
    if (!view || view.status === 'active' || resultShown) { if (view?.status === 'active') resultShown = false; return; }
    resultShown = true;
    const won = view.status !== 'surrendered' && view.state.winner === view.playerIndex;
    const dim = put(div('dim'), 0, 0, ov);
    await A(dim, [{ opacity: 0 }, { opacity: 0.72 }], 200, { easing: 'steps(4)' });
    const cr = put(div('crest', `${F.laurel()}<div class="big">${won ? 'Victory' : 'Defeat'}</div><div class="jp">${won ? '勝利' : '敗北'}</div>`), 270, won ? 250 : 260, ov);
    if (won) {
      sfx('victory');
      await A(cr, [{ translate: '-50% -260px' }, { translate: '-50% 3px', offset: 0.85 }, { translate: '-50% 0' }], 420);
      for (let i = 0; i < 26; i++) {
        const coin = put(div('coin'), 20 + motion.rand() * 500, -12, ov), dl = motion.rand() * 400;
        A(coin, [{ translate: '0 0' }, { translate: `${motion.rand() * 30 - 15}px ${940 + motion.rand() * 40}px` }], 800 + motion.rand() * 400, { easing: 'steps(10)', delay: dl }).then(() => coin.remove());
        if (i % 4 === 0) sfx('coin', 300 + dl);
      }
    } else {
      sfx('defeat');
      A(stage, [{ filter: 'none' }, { filter: 'sepia(.85) saturate(.5) brightness(.8)' }], 500, { easing: 'ease-out', fill: 'forwards' });
      await A(cr, [{ opacity: 0 }, { opacity: 1 }], FRAME * 3, { easing: 'steps(3)' });
      cr.querySelector('.cr').style.visibility = ''; sfx('crack');
      F.shards({ cx: 270, cy: 320, w: 60, h: 60 }, ov);
    }
    const reason = view.status === 'surrendered' ? 'Surrendered' : ({ deck_out: 'Deck out', direct_attack: 'Direct attack', surrender: 'Surrendered', turn_cap: 'Turn limit' }[view.state.reason] || String(view.state.reason || 'Card effect').replace(/_/g, ' '));
    const plate = put(div('origin result', `<div class="ok">Match result</div><div class="on">${won ? 'You won' : 'You lost'}</div>` +
      `<dl><dt>Turn</dt><dd>${view.state.turn}</dd><dt>How</dt><dd>${esc(reason)}</dd><dt>Reward</dt><dd>+${view.reward?.amount || 0} G</dd></dl>` +
      `<div class="acts"><span role="button" tabindex="0" class="sec" data-a="log">Log</span><span role="button" tabindex="0" data-a="leave">Return</span></div>`), 160, 560, ov);
    plate.style.pointerEvents = 'auto';
    A(plate, [{ opacity: 0, translate: '0 20px' }, { opacity: 1, translate: '0 0' }], 260);
    plate.querySelector('[data-a="leave"]').addEventListener('click', (e) => { e.stopPropagation(); ctl.leave(); });
    plate.querySelector('[data-a="log"]').addEventListener('click', (e) => { e.stopPropagation(); openLog(); });
    // The plate's buttons are spans, so Enter and Space press them like buttons.
    plate.addEventListener('keydown', (e) => {
      if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('.acts [role="button"]')) { e.preventDefault(); e.stopPropagation(); e.target.click(); }
    });
  }

  return {
    /** Show a view. `events` (from the action that produced it) play first. */
    present: (next, events = next.events) => present(next, events),
    logStep,
    setOpponentStatus,
    syncClock: (snap) => clock.sync(snap),
    get busy() { return presenting || !!endEdit; },
    get settings() { return S; },
    destroy() { destroyed = true; clock.stop(); endEditRequested = false; finishEndEdit(false); closeGraveList(); stopListen(); atm.destroy(); U.deferred = []; U.unbroken.clear(); U.broken.clear(); U.deckWait?.(); cancelAll(); removeEventListener('keydown', onKey, true); removeEventListener('keydown', onEndKey); removeEventListener('pointerdown', onMenuOutside, true); removeEventListener('click', onMenuOutside, true); stage.replaceChildren(); }
  };
}

// Castle flagstone: a seamless tile of warm ashlar blocks (motion board v4, table surface 4).
function stoneTile() {
  const TW = 256, TH = 192, rows = 4, rh = TH / rows, R = mulberry(2009);
  const tones = ['#5A534B', '#524B44', '#605850', '#4A443E', '#57504A', '#4E4741', '#5C5349'];
  let s = `<svg xmlns="http://www.w3.org/2000/svg" width="${TW}" height="${TH}" shape-rendering="crispEdges"><rect width="${TW}" height="${TH}" fill="#2B2622"/>`;
  for (let r = 0; r < rows; r++) {
    const y = r * rh, widths = [];
    let sum = 0;
    while (sum < TW) { const w = Math.round(46 + R() * 58); widths.push(w); sum += w; }
    widths[widths.length - 1] -= sum - TW;
    if (widths[widths.length - 1] < 24) { const last = widths.pop(); widths[widths.length - 1] += last; }
    let x = Math.round(R() * TW);
    for (const w of widths) {
      const fill = tones[Math.floor(R() * tones.length)], crack = R() < 0.22, moss = R() < 0.14, specks = [];
      for (let i = 0; i < 7; i++) specks.push([Math.round(4 + R() * (w - 10)), Math.round(4 + R() * (rh - 10)), R() < 0.6]);
      const cx = [Math.round(R() * (w - 12) + 6), Math.round(R() * (w - 12) + 6), Math.round(R() * (w - 12) + 6)];
      for (const ox of [x, x - TW]) {
        if (ox + w < 0 || ox > TW) continue;
        const bx = ox + 1, by = y + 1, bw = w - 2, bh = rh - 2;
        s += `<rect x="${bx}" y="${by}" width="${bw}" height="${bh}" fill="${fill}"/>`;
        s += `<rect x="${bx}" y="${by}" width="${bw}" height="2" fill="rgba(255,236,204,.11)"/><rect x="${bx}" y="${by}" width="2" height="${bh}" fill="rgba(255,236,204,.08)"/>`;
        s += `<rect x="${bx}" y="${by + bh - 2}" width="${bw}" height="2" fill="rgba(0,0,0,.24)"/><rect x="${bx + bw - 2}" y="${by}" width="2" height="${bh}" fill="rgba(0,0,0,.18)"/>`;
        for (const [sx, sy, dark] of specks) s += `<rect x="${bx + sx}" y="${by + sy}" width="2" height="2" fill="${dark ? 'rgba(0,0,0,.14)' : 'rgba(255,230,190,.07)'}"/>`;
        if (crack) s += `<polyline points="${bx + cx[0]},${by + 3} ${bx + cx[1]},${by + bh / 2} ${bx + cx[2]},${by + bh - 4}" fill="none" stroke="rgba(0,0,0,.38)" stroke-width="1"/>`;
        if (moss) for (let i = 0; i < 5; i++) s += `<rect x="${bx + 2 + i * 3}" y="${by + bh - 4 - (i % 2) * 2}" width="2" height="2" fill="rgba(94,107,74,.45)"/>`;
      }
      x += w; if (x >= TW) x -= TW;
    }
  }
  return `url("data:image/svg+xml;utf8,${encodeURIComponent(s + '</svg>')}")`;
}
