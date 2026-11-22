// Duel Hall (Casual, Custom) and Colosseum (Tournament). Ported from the approved design/modes.html.

import * as E from '../../engine/index.js';
import { think, RANKS } from '../../ai/index.js';
import { card, KANJI, CIVS, nameOf, art, scanOf } from '../core/cards.js';
import { motion, A, wait, put, div, esc, FRAME, skip } from '../core/motion.js';
import { SFX, sfx } from '../core/sfx.js';
import * as F from '../core/fx.js';
import { deckStatus, deckCover } from '../../services/deck-library.js';
import * as Match from '../../services/match-session.js';
import { rollCasual, customOpponent, opponentDecks, matchOptionsFor } from '../../services/opponents.js';
import * as Tour from '../../services/tournament.js';
import { boot, go, mountStage, fatal } from '../core/boot.js';
import { hideLoader } from '../core/loader.js';
import { AVATARS, CELL, drawAvatarAt, T, mix } from '../art/avatars.js';
import { NEW, hash } from '../art/town-art.js';
import { bindEscape } from '../core/esc-back.js';
import { deckPlate, mountDeckPlateStyles } from '../core/deck-plate.js';
import { MAP_COLS, MAP_ROWS, parseSpot } from '../core/town-spot.js';

const $ = (s) => document.querySelector(s);
const stage = $('#stage');
mountStage(stage);
mountDeckPlateStyles();
const RANKN = { rookie: 'Rookie', regular: 'Regular', shop_champion: 'Shop Champion', legend: 'Legend' };

// ---------- the real save ----------
const G = await boot().catch((err) => { fatal(stage, err); throw err; });
const { cards, cardRegistry, engineRegistry, store } = G;
if (!G.requireProfile()) throw new Error('No profile');
const P = { id: G.profileId };
const prof = () => G.profile();
const ctx = { engineRegistry, cardRegistry };
const Q0 = new URLSearchParams(location.search);
const streetChallenge = Q0.has('who') || Q0.get('from') === 'street';
const streetSpot = Q0.get('spot');
const usableDecks = () => prof().decks.filter((d) => { const s = deckStatus(d.cards, { registry: cardRegistry, definitions: cards, inventory: prof().inventory, year: prof().selectedYear, engineRegistry }); const v = s.availability; return s.ready && !v.missing.length && !v.future.length && !v.partial.length && !v.unknown.length; });
const S = { screen: 'hall', seed: crypto.getRandomValues(new Uint32Array(1))[0], rerolls: 1, opp: null, who: Q0.get('who') || 'cool_strategist', rank: 'regular', era: Math.min(2004, prof().selectedYear), oppDeck: null, myDeck: usableDecks()[0]?.id || null, t: null };
const avatarOf = (pid) => AVATARS.find((a) => a.id === pid);
function purse() { $('#purse').textContent = prof().currency.toLocaleString() + ' G'; }

// ---------- the hall: stone walls, banners, the clerk at the counter ----------
const sc = $('#scene'), g = sc.getContext('2d');
function rect(x, y, w, h, c) { g.fillStyle = c; g.fillRect(x, y, w, h); }
function drawHall(arena) {
  rect(0, 0, 180, 100, NEW.grout);
  for (let row = 0; row < 7; row++) for (let x = -(row % 2) * 8; x < 180; x += 16) {
    const c = hash(x, row, 5) < 0.5 ? NEW.stone : NEW['stone-lo'];
    rect(x + 1, row * 9 + 1, 15, 8, c); rect(x + 1, row * 9 + 1, 15, 1, NEW['stone-hi']);
  }
  // banners: oxblood and navy, with brass rods
  // Either side of the counter, clear of the title and the purse.
  for (const [x, c] of [[58, T.ox], [110, T.navy]]) { rect(x - 2, 6, 16, 2, T.gold); rect(x, 8, 12, 30, c); rect(x, 38, 6, 4, c); rect(x + 6, 38, 6, 2, c); rect(x + 4, 16, 4, 8, T.gold); }
  if (arena) { // the Colosseum: sand floor, tiers behind
    for (let y = 0; y < 3; y++) rect(0, 40 + y * 6, 180, 5, mix(NEW['stone-lo'], NEW.grout, y * 0.3));
    rect(0, 58, 180, 42, NEW.sand); for (let i = 0; i < 60; i++) rect(hash(i, 1) * 180, 58 + hash(i, 2) * 42, 1, 1, NEW.dirt);
    drawAvatarAt(g, 'ENTJ', 'down', 1, 90, 80, 1);
  } else {
    rect(0, 64, 180, 36, mix(NEW.wood, NEW['wood-lo'], 0.4));
    for (let y = 64; y < 100; y += 6) rect(0, y, 180, 1, NEW['wood-lo']);
    drawAvatarAt(g, 'ESTJ', 'down', 1, 90, 66, 1);
    rect(40, 58, 100, 4, mix(NEW.wood, T.gold, 0.3)); rect(40, 62, 100, 14, NEW.wood); rect(40, 76, 100, 2, NEW['wood-lo']);
    for (const [x, c] of [[50, T.ox], [80, T.forest], [110, T.navy]]) { rect(x, 64, 20, 10, c); rect(x, 64, 20, 1, T.gold); }
  }
  const grd = g.createRadialGradient(90, 30, 6, 90, 50, 120);
  grd.addColorStop(0, 'rgba(232,190,120,.16)'); grd.addColorStop(1, 'rgba(12,8,4,.4)');
  g.fillStyle = grd; g.fillRect(0, 0, 180, 100);
}
function say(who, text) { $('#say').innerHTML = `<b>${esc(who)}</b>${esc(text)}`; }
function avatarCanvas(pid, w, h, scale, rank = 'rookie') {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const a = avatarOf(pid);
  c.dataset.rank = rank; c.dataset.code = a?.code || '';
  c.setAttribute('role', 'img'); c.setAttribute('aria-label', `${a?.en || 'Opponent'} · ${RANKN[rank] || rank}`);
  if (a) drawAvatarAt(c.getContext('2d'), a.code, 'down', 1, w / 2, h - (CELL.h - CELL.footY) * scale, scale, rank);
  return c;
}
const civTok = (cs) => cs.map((x) => `<i class="ctok" style="background:var(--c-${x})">${KANJI[x]}</i>`).join('');
function deckCivs(cardsMap) { const set = new Set(); for (const id of Object.keys(cardsMap)) for (const c of card(id)?.civs || []) set.add(c); return [...set]; }

// Civilization sleeves, approved in design/deck-cover.html (C).
const coverArt = new Map();
function sleeve(deck, width = 58, ribbon = true, automatic = false) {
  const chosen = deckCover(deck?.cards, automatic ? null : deck?.cover, cardRegistry);
  const c = chosen && cardRegistry.resolve(chosen.id), name = c ? nameOf(c.id) : 'No cover';
  const civ = CIVS.find((v) => deckCivs(deck?.cards || {}).includes(v));
  return `<span class="cover-token${width < 64 ? ' small-cover' : ''}" style="--cover-w:${width}px;--sleeve:var(${civ ? '--c-' + civ : '--gold-lo'})" title="${esc(name)}"><span class="deck-object"><span class="cover-cost">${c?.cost ?? '—'}</span><canvas width="52" height="43" data-cover="${esc(chosen?.id || '')}" role="img" aria-label="${esc(name)}" hidden></canvas><span class="cover-crest"><b>DM</b><span>${esc(name)}</span></span><span class="cover-foot">${c ? `${esc(c.printings?.[0]?.rarity || '')} · ${esc(c.power || '呪文')}` : 'DM'}</span></span>${ribbon ? `<span class="cover-ribbon">${esc(deck?.name || 'No cover')}</span>` : ''}</span>`;
}
function paintCovers(root = stage) {
  for (const cv of root.querySelectorAll('canvas[data-cover]')) {
    const c = cardRegistry.resolve(cv.dataset.cover), src = scanOf(c);
    if (!src) { cv.dataset.loaded = 'fallback'; continue; }
    if (!coverArt.has(src)) coverArt.set(src, new Promise((resolve) => {
      const im = new Image(); im.onload = () => resolve(art(c)); im.onerror = () => resolve(null); im.src = src;
    }));
    coverArt.get(src).then((image) => {
      cv.dataset.loaded = image ? 'true' : 'fallback';
      if (!image) return;
      cv.getContext('2d').drawImage(image, 0, 0); cv.hidden = false; cv.nextElementSibling.hidden = true;
    });
  }
}
function deckReadiness(d) {
  const p = prof(), s = deckStatus(d.cards, { registry: cardRegistry, definitions: cards, inventory: p.inventory, year: p.selectedYear, engineRegistry });
  const av = s.availability, why = [s.total !== 40 && `${s.total}/40 cards`, s.errors.some((e) => e.includes('4 copies')) && 'over 4 copies',
    av.missing.length && `${av.missing.reduce((n, m) => n + m.count, 0)} not owned`, av.future.length && `${av.future.length} after ${p.selectedYear} (change the year in town)`,
    av.partial.length && `${av.partial.length} with effects incomplete`, av.unknown.length && `${av.unknown.length} unknown`].filter(Boolean);
  const ready = s.ready && !av.missing.length && !av.future.length && !av.partial.length && !av.unknown.length;
  return { ready, why: ready ? 'Owned · in era · effects encoded' : why.join(' · ') || 'Invalid deck' };
}
function selectedDeckLine() {
  const d = prof().decks.find((x) => x.id === S.myDeck), s = d && deckReadiness(d);
  return d && s.ready ? `<strong>${esc(d.name)} · Ready to play</strong><br>${esc(s.why)}` : '<strong>Choose a ready deck</strong><br>Repair a deck in the workshop to continue.';
}
function pickPanel(details, actions) {
  const panel = $('#panel'), scroll = panel.querySelector('.opponent-scroll')?.scrollTop || 0;
  const stripScroll = panel.querySelector('.deck-strip')?.scrollLeft || 0;
  panel.classList.add('picking');
  panel.innerHTML = `<div class="fixed-panel">${myDecks()}<div class="opponent-scroll" tabindex="0" aria-label="Opponent and event details">${details}</div></div><div class="fixed-actions">${actions}</div>`;
  panel.querySelector('.opponent-scroll').scrollTop = scroll;
  panel.querySelector('.deck-strip')?.scrollTo(stripScroll, 0);
  paintCovers(panel);
}

// ---------- screens ----------
function show(screen, street = false) {
  S.screen = screen;
  S.street = street && screen === 'custom';
  $('#panel').classList.remove('picking');
  $('#panel').replaceChildren();
  document.querySelectorAll('#screen button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.v === screen)));
  motion.ov.replaceChildren();
  const arena = screen === 'tourney';
  drawHall(arena);
  $('#title').innerHTML = arena ? 'Colosseum<small>闘技場</small>' : 'Duel Hall<small>決闘場</small>';
  purse();
  ({ hall, casual, custom, tourney })[screen]();
}
function hall() {
  say('規律の師範 · clerk', 'ようこそ決闘場へ。気軽な一戦か、相手を指名するか。大会は闘技場で受け付けている。');
  $('#panel').innerHTML = `
    <button class="mode" data-go="casual"><span class="kj">気</span><div><h3>Casual</h3><p>A random opponent: personality, rank, era and their deck rolled for you.</p></div><span class="rw">Win ${Match.MATCH_REWARDS.win.toLocaleString()} G</span></button>
    <button class="mode navy" data-go="custom"><span class="kj">指</span><div><h3>Custom</h3><p>Choose who you face, how strong, which year and which deck.</p></div><span class="rw">Win ${Match.MATCH_REWARDS.win.toLocaleString()} G</span></button>
    <button class="mode forest" data-go="tourney"><span class="kj">闘</span><div><h3>Tournament</h3><p>An 8-player bracket at the Colosseum. Ranks climb to Legend in the final.</p></div><span class="rw">Entry ${Tour.TOURNAMENT_CONFIG.entryFee.toLocaleString()} G<br>Prize ${Tour.TOURNAMENT_CONFIG.prizes.champion.toLocaleString()} G</span></button>`;
}
async function casual() {
  const opp = rollCasual({ ...ctx, seed: S.seed, maxYear: prof().selectedYear });
  S.opp = opp;
  const a = avatarOf(opp.personalityId);
  say(a ? a.jp : opp.personality.name, opp.personality.lines[0] || '');
  pickPanel(`<div class="sec">Casual · your opponent</div><div class="roll" id="roll"><div id="rc"></div><div><div class="ok">Opponent origin</div><div class="on">${esc(opp.personality.name)}</div>
    <dl><dt>Type</dt><dd>${a ? a.code : opp.mbti}</dd><dt>Rank</dt><dd>${RANKN[opp.rank]}</dd><dt>Era</dt><dd>${opp.era}</dd><dt>Deck</dt><dd>${esc(opp.deck.name)} ${civTok(deckCivs(opp.deck.cards))}</dd></dl>
    <q>「${esc(opp.personality.lines[1] || '')}」</q></div></div>
    <div class="go"><button class="endturn ghost" data-go="hall">Back to the counter</button></div>`,
    `<button class="endturn ghost" data-reroll ${S.rerolls ? '' : 'disabled'}>Reroll (${S.rerolls})</button><button class="endturn" data-duel ${S.myDeck ? '' : 'disabled'}>Duel</button>`);
  $('#rc').replaceWith(avatarCanvas(opp.personalityId, 40, 56, 2, opp.rank));
  sfx('tick');
  await A($('#roll'), [{ scale: '0 1' }, { scale: '1 1' }], FRAME * 3, { easing: 'steps(3)' });
}
function myDecks() {
  const decks = prof().decks;
  const mode = { casual: 'Casual', custom: 'Custom', tourney: 'Open Cup' }[S.screen];
  return `<div class="own-top"><div class="own-heading"><div class="own-title"><span>Your deck</span><small>${mode} · before you begin</small></div><div class="readiness-line" aria-live="polite">${selectedDeckLine()}</div><div class="strip-nav"><button data-strip="-1" aria-label="Previous decks">◂</button><button data-strip="1" aria-label="More decks">▸</button></div></div><div class="deck-strip">${decks.map((d) => {
    const s = deckReadiness(d);
    return `<button class="strip-deck" data-mydeck="${esc(d.id)}" aria-pressed="${S.myDeck === d.id}" aria-disabled="${!s.ready}" ${s.ready ? '' : 'disabled'} title="${esc(s.why)}">${sleeve(d, 36, false)}<span class="strip-copy"><span class="jp">${esc(d.name)}</span><small>${s.ready ? 'Ready to play' : 'Not ready · see why'}</small>${s.ready ? '' : `<small class="deck-reason">${esc(s.why)}</small>`}</span></button>`;
  }).join('') || '<div class="empty">You have no deck yet. The Card Shop sells premade decks.</div>'}</div></div>`;
}
function custom() {
  const pool = opponentDecks({ ...ctx, era: S.era, rank: S.rank, seed: S.seed });
  if (!pool.some((d) => d.id === S.oppDeck)) S.oppDeck = pool.find((d) => d.personality === S.who)?.id || pool[0]?.id || null;
  const a = avatarOf(S.who);
  say(a.jp, a.lines[0]);
  pickPanel(`${S.street ? `<div class="roll challenger"><div id="challenger-avatar"></div><div><div class="ok">Opponent</div><div class="on">${esc(a.jp)}</div><div class="ok">${esc(a.code)}</div></div></div>` : '<div class="sec">Opponent</div><div class="who" id="who"></div>'}
    <div class="sec">Rank</div><div class="chips">${Object.keys(RANKN).map((r) => `<button data-rank="${r}" aria-pressed="${S.rank === r}">${RANKN[r]}</button>`).join('')}</div>
    <div class="sec">Era</div><div class="chips">${Array.from({ length: 8 }, (_, i) => 2002 + i).map((y) => `<button data-era="${y}" aria-pressed="${S.era === y}" ${y > prof().selectedYear ? 'disabled' : ''}>${y}</button>`).join('')}</div>
    <div class="sec">Their deck</div><div class="decks">${pool.map((d) => `<button class="deck" data-odeck="${d.id}" aria-pressed="${S.oppDeck === d.id}"><span>${esc(d.name)} ${civTok(deckCivs(d.cards))}<small>${d.kind === 'historical' ? 'Historical · ' : 'Game-designed · from '}${d.eraFrom}</small></span></button>`).join('')}</div>
    `, `<button class="endturn ghost" data-go="hall">Back</button><button class="endturn" data-duel ${S.oppDeck && S.myDeck ? '' : 'disabled'}>Duel</button>`);
  if (S.street) {
    $('#challenger-avatar').replaceWith(avatarCanvas(S.who, 20, 28, 1, S.rank));
    return;
  }
  const grid = $('#who');
  for (const av of AVATARS) {
    const b = document.createElement('button');
    b.dataset.who = av.id; b.setAttribute('aria-pressed', String(av.id === S.who));
    if (av.isNew) { b.disabled = true; b.title = 'No AI personality data yet'; }
    b.append(avatarCanvas(av.id, 20, 28, 1, S.rank));
    b.insertAdjacentHTML('beforeend', `<span>${esc(av.jp)}</span><small>${av.code}${av.isNew ? ' · soon' : ''}</small>`);
    grid.appendChild(b);
  }
}
async function startDuel() {
  const token = launchToken;
  const opp = S.screen === 'casual' ? S.opp : customOpponent({ ...ctx, personalityId: S.who, rank: S.rank, era: S.era, seed: S.seed, deckId: S.oppDeck });
  const res = Match.startMatch(store, P.id, { ...ctx, deckId: S.myDeck, ...matchOptionsFor(opp), opponentDeckName: opp.deck.name });
  await vs(opp.personality.name, opp.rank, opp.era, opp.deck, prof().name, prof().decks.find((d) => d.id === S.myDeck), S.screen === 'casual' ? 'Casual' : 'Custom', opp.personalityId);
  if (token !== launchToken) return;
  const back = S.street && parseSpot(streetSpot, MAP_COLS, MAP_ROWS) ? { back: 'town', b_spot: streetSpot } : { back: 'hall', b_screen: S.screen };
  go('duel', { match: res.id, ...back, odeck: opp.deck.name, format: S.screen === 'casual' ? 'Casual' : 'Custom' });
}
async function vs(oppName, rank, year, oppDeck, myName, myDeck, format, personalityId) {
  const ov = motion.ov;
  stage.addEventListener('pointerdown', skip, { once: true });
  const dim = put(div('dim'), 0, 0, ov);
  await A(dim, [{ opacity: 0 }, { opacity: 0.88 }], 240, { easing: 'steps(4)' });
  const bo = put(div('banner opp', `${F.CREST_OPP}<span class="bn">${esc(oppName)}</span>`), 540 - 172, 36, ov);
  const bm = put(div('banner me', `${F.CREST_ME}<span class="bn">${esc(myName)}</span>`), 32, 670, ov);
  const oo = put(div('origin cover-origin rival', `<span class="rival-art">${sleeve(oppDeck, 50, false, true)}</span><div><div class="ok">Opponent origin</div><div class="on">${esc(oppName)}</div><dl><dt>Rank</dt><dd>${esc(RANKN[rank])}</dd><dt>Era</dt><dd>${year}</dd><dt>Deck</dt><dd>${esc(oppDeck.name)}</dd></dl></div>`), 540 - 172 - 236, 104, ov);
  oo.querySelector('.rival-art').prepend(avatarCanvas(personalityId, 40, 56, 2, rank));
  const done = Object.values(prof().matches || {}).filter((m) => m.status !== 'active');
  const won = done.filter((m) => m.status !== 'surrendered' && m.state.winner === m.playerIndex).length;
  const om = put(div('origin deck-plate', deckPlate({ name: myDeck.name, cards: Object.values(myDeck.cards).reduce((a, n) => a + n, 0), won, lost: done.length - won, format }, sleeve(myDeck, 48, false))), 188, 724, ov);
  paintCovers(ov);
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
  stage.removeEventListener('pointerdown', skip);
  motion.skipping = false;
}

// ---------- tournament: the real bracket service ----------
function tourney() {
  say('王者 · reigning champion', '挑戦者か。闘技場で待っている。');
  if (!S.t) S.t = Tour.activeTournament(store, P.id);
  if (!S.t) {
    pickPanel(`<div class="mode forest" style="cursor:default"><span class="kj">闘</span><div><h3>Open Cup</h3><p>8 players · ${prof().selectedYear} card pool · single elimination.</p></div><span class="rw">Entry 300 G</span></div>
      <div class="tnote">Prizes: <b>champion ${Tour.TOURNAMENT_CONFIG.prizes.champion.toLocaleString()} G</b> · runner-up ${Tour.TOURNAMENT_CONFIG.prizes.runnerUp.toLocaleString()} · semifinal ${Tour.TOURNAMENT_CONFIG.prizes.semifinal.toLocaleString()} · quarterfinal ${Tour.TOURNAMENT_CONFIG.prizes.quarterfinal.toLocaleString()}, plus ${Match.MATCH_REWARDS.win.toLocaleString()} for each match you win. Quarterfinal opponents are Rookie or Regular, the semifinal Shop Champion, the final Legend.</div>
      <div class="tnote"><b>Your deck locks after entry.</b> Check the cover and name above before paying.</div>`,
      `<button class="endturn ghost" data-go="hall">Back</button><button class="endturn" data-enter ${S.myDeck && prof().currency >= 300 ? '' : 'disabled'}>Pay 300 G and enter</button>`);
    return;
  }
  drawBracket();
}
function plate(t, idx, m) {
  if (idx === null || idx === undefined) return `<div class="pl tbd"><span></span><span>to be decided</span><i></i></div>`;
  const e = t.entrants[idx];
  const cls = m?.status === 'done' ? (m.winner === idx ? 'win' : 'lose') : '';
  const rankId = e.kind === 'human' ? '' : e.ranks[(m?.round || 1) - 1];
  const rank = e.kind === 'human' ? 'You' : RANKN[rankId] || '';
  return `<div class="pl ${cls}" data-pid="${e.personalityId || ''}" data-rank="${rankId}"><canvas width="20" height="28"></canvas><span>${esc(e.kind === 'human' ? e.name : e.name)}</span><i>${esc(rank)}</i></div>`;
}
function drawBracket(stampKeys = []) {
  $('#panel').classList.remove('picking');
  const t = Tour.getTournament(store, P.id, S.t.id);
  S.t = t;
  const names = ['Quarterfinal', 'Semifinal', 'Final'], sub = ['Rookie · Regular', 'Shop Champion', 'Legend'];
  let cols = '';
  for (let r = 0; r < 3; r++) {
    const ms = t.rounds[r] || Array.from({ length: 4 >> r }, () => null);
    cols += `<div class="rcol"><h4>${names[r]}<small>${sub[r]}</small></h4>${ms.map((m) => `<div class="m${m && (m.a === 0 || m.b === 0) ? ' me' : ''}" data-key="${m?.key || ''}">${plate(t, m?.a, m)}${plate(t, m?.b, m)}</div>`).join('')}</div>`;
  }
  const next = Tour.nextMatch(store, P.id, t.id);
  const status = t.status === 'complete' ? `Champion: <b>${esc(t.entrants[t.champion].name)}</b>${t.player.place ? ` · your place: ${t.player.place} · prize ${t.prize.amount} G` : ''}`
    : t.player.place ? `You are out (${t.player.place}). Prize ${t.prize.amount} G. Watch the rest by simulation.` : next ? `Next: your ${names[t.round - 1].toLowerCase()} against <b>${esc(next.opponent.name)}</b> (${RANKN[next.rank]})` : '';
  const pend = (t.rounds[t.round - 1] || []).some((m) => m.status === 'pending' && m.a !== 0 && m.b !== 0);
  $('#panel').innerHTML = `<div class="bracket">${cols}</div><div class="tnote">${status}</div>
    <div class="go">${t.status !== 'complete' && pend ? '<button class="endturn" data-sim>Continue · other matches</button>' : ''}${next && !pend ? '<button class="endturn" data-mine>Play your match</button>' : ''}${t.status === 'complete' ? '<button class="endturn" data-newcup>New cup</button>' : ''}</div>`;
  $('#panel').querySelectorAll('.pl[data-pid]').forEach((p) => { const a = avatarOf(p.dataset.pid); if (a) drawAvatarAt(p.querySelector('canvas').getContext('2d'), a.code, 'down', 1, 10, 25, 1, p.dataset.rank); else if (p.querySelector('canvas') && !p.dataset.pid) drawAvatarAt(p.querySelector('canvas').getContext('2d'), 'HERO_OX', 'down', 1, 10, 26, 1); });
  stampKeys.forEach((k, i) => { const el = $(`.m[data-key="${k}"]`); if (el) { setTimeout(() => { sfx('tock'); A(el, [{ scale: 1.08 }, { scale: 1 }], FRAME * 2, { easing: 'steps(2)', fill: 'none' }); }, i * 120); } });
  purse();
}
async function busyRun(fn) { const p = $('#panel'); p.classList.add('busy'); await wait(30); try { return await fn(); } finally { p.classList.remove('busy'); } }
async function simOthers() {
  const before = new Set((S.t.rounds[S.t.round - 1] || []).filter((m) => m.status === 'done').map((m) => m.key));
  await busyRun(() => Tour.runSimulations(store, P.id, S.t.id, ctx));
  const t = Tour.getTournament(store, P.id, S.t.id);
  const done = t.rounds.flat().filter((m) => m.status === 'done' && !before.has(m.key)).map((m) => m.key);
  drawBracket(done);
}
async function playMine() {
  const token = launchToken;
  const { matchId } = Tour.startTournamentMatch(store, P.id, S.t.id, ctx);
  const next = Tour.nextMatch(store, P.id, S.t.id);
  const m = Match.getMatch(store, P.id, matchId);
  if (m.step === 0) await vs(next.opponent.name, next.rank, S.t.era, next.opponent.deck, prof().name, prof().decks.find((d) => d.id === S.t.playerDeckId), 'Tournament', next.opponent.personalityId);
  if (token !== launchToken) return;
  go('duel', { match: matchId, back: 'hall', b_screen: 'tourney', odeck: next?.opponent?.deck?.name, format: 'Tournament' });
}
// Back from your tournament duel: feed the finished match into the bracket (exactly once per match).
function recordReturn() {
  const t = Tour.activeTournament(store, P.id);
  const from = Q0.get('from');
  if (!t || !from) return;
  const m = (t.rounds[t.round - 1] || []).find((x) => x.matchId === from);
  if (!m || m.status === 'done') return;
  try { if (Match.getMatch(store, P.id, from).status !== 'active') Tour.recordHumanResult(store, P.id, t.id, { requestId: 'human-' + from }); }
  catch (err) { console.error(err); }
}
// ---------- result: approved motion 16 with the reward plate ----------
async function result() {
  say('規律の師範 · clerk', '見事な一戦だった。報酬を受け取るがいい。');
  $('#panel').innerHTML = `<div class="sec">Preview the result for</div><div class="chips"><button data-res="win">Casual win</button><button data-res="lose">Loss</button><button data-res="champ">Tournament champion</button></div>`;
}
async function playResult(kind) {
  const ov = motion.ov; ov.replaceChildren();
  const won = kind !== 'lose';
  const dim = put(div('dim'), 0, 0, ov);
  await A(dim, [{ opacity: 0 }, { opacity: 0.72 }], 200, { easing: 'steps(4)' });
  const cr = put(div('crest', `${F.laurel()}<div class="big">${kind === 'champ' ? 'Champion' : won ? 'Victory' : 'Defeat'}</div><div class="jp">${kind === 'champ' ? '優勝' : won ? '勝利' : '敗北'}</div>`), 270, 220, ov);
  if (won) {
    sfx('victory');
    await A(cr, [{ translate: '-50% -260px' }, { translate: '-50% 3px', offset: 0.85 }, { translate: '-50% 0' }], 420);
    for (let i = 0; i < 26; i++) { const c = put(div('coin'), 20 + Math.random() * 500, -12, ov), dl = Math.random() * 400; A(c, [{ translate: '0 0' }, { translate: `${Math.random() * 30 - 15}px 960px` }], 1000, { easing: 'steps(10)', delay: dl }).then(() => c.remove()); if (i % 4 === 0) sfx('coin', 300 + dl); }
  } else {
    sfx('defeat');
    await A(cr, [{ opacity: 0 }, { opacity: 1 }], FRAME * 3, { easing: 'steps(3)' });
    cr.querySelector('.cr').style.visibility = ''; sfx('crack');
  }
  const { prizes, entryFee, rounds } = Tour.TOURNAMENT_CONFIG;
  const rows = kind === 'champ' ? [['Matches won', `${rounds.length} × ${Match.MATCH_REWARDS.win.toLocaleString()} G`], ['Prize', `${prizes.champion.toLocaleString()} G`], ['Entry', `−${entryFee.toLocaleString()} G`], ['Total', `+${(rounds.length * Match.MATCH_REWARDS.win + prizes.champion - entryFee).toLocaleString()} G`]] : won ? [['Turn', '9'], ['How', 'Direct attack'], ['Reward', `+${Match.MATCH_REWARDS.win.toLocaleString()} G`]] : [['Turn', '11'], ['How', 'Direct attack'], ['Reward', `+${Match.MATCH_REWARDS.loss.toLocaleString()} G`]];
  const pl = put(div('origin result', `<div class="ok">${kind === 'champ' ? 'Open Cup · sample' : 'Match result · sample'}</div><div class="on">${won ? 'You won' : 'You lost'}</div><dl>${rows.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl><div class="acts"><span role="button">Return to town</span></div>`), 160, 540, ov);
  A(pl, [{ opacity: 0, translate: '0 20px' }, { opacity: 1, translate: '0 0' }], 260);
  pl.querySelector('span').onclick = () => show('result');
}

// ---------- wiring ----------
let launching = false, launchToken = 0;
bindEscape({
  layers: () => [launching && (() => { launchToken++; go('hall', { screen: S.screen }); })],
  back: () => () => {
    const back = $('#panel [data-go="hall"]');
    if (back) back.click(); else $('#door').click();
  }
});
async function launch(fn) {
  if (launching) return;
  launching = true; $('#panel').classList.add('busy'); $('#door').disabled = true;
  try { await fn(); }
  catch (err) {
    motion.ov.replaceChildren(); stage.removeEventListener('pointerdown', skip); motion.skipping = false;
    say('規律の師範', err.message); launching = false; $('#panel').classList.remove('busy'); $('#door').disabled = false;
  }
}
$('#panel').addEventListener('click', async (e) => {
  SFX.unlock();
  const b = e.target.closest('button');
  if (!b || b.disabled || launching) return;
  if (b.dataset.go) { sfx('tock'); show(b.dataset.go); }
  else if (b.hasAttribute('data-reroll')) { S.rerolls--; S.seed += 7919; casual(); }
  else if (b.hasAttribute('data-duel')) launch(startDuel);
  else if (b.dataset.who) { if (S.who !== b.dataset.who) S.oppDeck = null; S.who = b.dataset.who; sfx('tick'); custom(); }
  else if (b.dataset.rank) { S.rank = b.dataset.rank; sfx('tick'); custom(); }
  else if (b.dataset.era) { S.era = +b.dataset.era; sfx('tick'); custom(); }
  else if (b.dataset.odeck) { S.oppDeck = b.dataset.odeck; sfx('tick'); custom(); }
  else if (b.dataset.strip) { $('#panel .deck-strip').scrollLeft += Number(b.dataset.strip) * 136; }
  else if (b.dataset.mydeck) {
    const d = prof().decks.find((x) => x.id === b.dataset.mydeck);
    if (!d || !deckReadiness(d).ready) return;
    S.myDeck = d.id; sfx('tick');
    $('#panel').querySelectorAll('[data-mydeck]').forEach((x) => x.setAttribute('aria-pressed', String(x.dataset.mydeck === S.myDeck)));
    $('#panel .readiness-line').innerHTML = selectedDeckLine();
  }
  else if (b.hasAttribute('data-enter')) { try { S.t = Tour.createTournament(store, P.id, { requestId: 'cup' + Date.now(), deckId: S.myDeck, seed: crypto.getRandomValues(new Uint32Array(1))[0], ...ctx }); sfx('coin'); sfx('wax', 120); drawBracket(); } catch (err) { say('王者', err.message); } }
  else if (b.hasAttribute('data-sim')) simOthers();
  else if (b.hasAttribute('data-mine')) launch(playMine);
  else if (b.hasAttribute('data-newcup')) { S.t = null; tourney(); }
  else if (b.dataset.res) playResult(b.dataset.res);
});
$('#door').addEventListener('click', () => go('town', { at: S.screen === 'tourney' ? 'colosseum' : 'duel' }));
recordReturn();
show(Q0.get('screen') || (streetChallenge ? 'custom' : 'hall'), streetChallenge);
hideLoader(stage);
