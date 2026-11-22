// Approved Casino screens. Services commit first; motions only present their receipts.
import { boot, go, mountStage, fatal, viewerSettings } from '../core/boot.js';
import { hideLoader } from '../core/loader.js';
import { makeCard, nameOf } from '../core/cards.js';
import { motion, A, wait, skip, cancelAll, esc } from '../core/motion.js';
import { SFX } from '../core/sfx.js';
import { T, mix, AVATARS, drawAvatarAt } from '../art/avatars.js';
import { NEW, hash } from '../art/town-art.js';
import { render as renderFigure, FIG } from '../../design/figures.js';
import { createCasino } from '../../services/casino.js';
import { createCasinoTrade } from '../../services/casino-trade.js';
import { createCasinoBlackjack } from '../../services/casino-blackjack.js';
import { createCasinoBetting } from '../../services/casino-betting.js';
import { cardValue } from '../../services/shop.js';

const $ = selector => document.querySelector(selector);
const stage = $('#stage'), screen = $('#screen');
const END = 'Gold play is finished for today. Trade, watch, or play a practice hand.';
const requestId = () => 'ui-' + crypto.randomUUID();
const money = n => n.toLocaleString('en') + ' G';
const signed = n => (n >= 0 ? '+' : '') + n + ' G';
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
mountStage(stage);
let G, casino, trade, betting, blackjack, status, tradeBoard, betBoard;
let page = 'hub', traderIndex = 0, givePage = 0, give = {}, offerId = null, quote = null;
let matchIndex = 0, side = 0, stake = 20, bjStake = 20, practice = false, bj = null;
let busy = false, motionToken = 0, teaching = null;
let notice = '', tradeNotice = '', betNotice = '', roundNotice = '';
const logs = new Map();
const pid = () => G.profileId;
const trader = () => tradeBoard.traders[traderIndex];
const match = () => betBoard.matches[matchIndex];
const cardId = code => G.cardRegistry.resolve(code)?.id;
const cardName = code => nameOf(cardId(code)) || code;
const act = (id, text, disabled = false, cls = '') => `<button id="${id}" class="${cls}"${disabled ? ' disabled' : ''}>${text}</button>`;

function preferences() {
  const settings = viewerSettings();
  motion.reduce = reduced.matches || !!settings.reduce;
  motion.instant = settings.speed === 'instant' || settings.speed === 0;
  motion.speed = Number(settings.speed) === 2 ? 2 : 1;
  SFX.volume = (settings.volume ?? 0) / 100;
  SFX.enabled = settings.sound !== false && SFX.volume > 0;
  stage.classList.toggle('reduce', motion.reduce || motion.instant);
}
function stopMotion() {
  motionToken++;
  cancelAll(); motion.skipping = false; busy = false; teaching = null;
}
function header(label, title, left, right) {
  return `<div class="topline"><span class="micro">${label}</span><span class="gold" id="purse">${money(status.currency)}</span></div>
    <h1 tabindex="-1">${title}</h1><div class="ribbon"><span>${left}</span><span>${right}</span></div>`;
}
function refreshStatus() { status = casino.status(pid()); }
function allowedStakes(kind, odds = 0) {
  const b = status.budgets;
  if (status.activeSession || status.cooldownRemainingMs || !b[kind === 'bet' ? 'bets' : 'blackjack'].left) return [];
  return [10, 20, 30, 40, 50].filter(n => n <= status.stakeMax && status.currency - n >= status.reserve
    && n <= b.loss.left && n <= b.turnover.left
    && (kind === 'bet' ? Math.floor(n * odds / 100) - n : n * 1.5) <= b.profit.left);
}
function allowance() {
  const b = status.budgets;
  $('#allowance').innerHTML = `Today · loss ${b.loss.left} G · profit ${b.profit.left} G · turnover ${b.turnover.left} G left<br>
    ${b.trades.left} trades · ${b.bets.left} tickets · ${b.blackjack.left} paid hands left · reserve ${status.reserve} G`;
  const noStake = !status.activeSession && !status.cooldownRemainingMs && status.stakeMax >= 10
    && !allowedStakes('blackjack').length && !betBoard.matches.some(m => m.bettable && m.oddsHundredths.some(odds => allowedStakes('bet', odds).length));
  const exhausted = b.loss.left < 10 || b.profit.left < 1 || b.turnover.left < 10 || (!b.bets.left && !b.blackjack.left) || noStake;
  const seconds = Math.ceil(status.cooldownRemainingMs / 1000);
  $('#house-message').textContent = notice || (status.activeSession
    ? 'Your paid game is saved. Finish it before starting another.' : exhausted ? END : seconds
      ? `Take a quiet pause. Gold play returns in ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}. Trade, watch, or practice meanwhile.`
      : page === 'blackjack' ? 'Fresh shoe each hand · baseline house edge about 2.02% (strategy estimate).'
        : 'Game gold only · daily allowance shared by duels and blackjack.');
  if ($('#purse')) $('#purse').textContent = money(status.currency);
}
function backButtons() { return `<div class="actions">${act('back-hub', 'Back upstairs')}${act('back-town', 'Back to the Inn')}</div>`; }
function hub() {
  screen.innerHTML = header('Inn / upstairs', 'The Lantern Loft', `${status.dayKey} · OPEN`, 'Game gold only') + `
    <div class="room"><canvas id="interior" width="254" height="230" aria-label="Trading counter, match board and blackjack table"></canvas>
      <button class="station" data-station="trade">Trading desk</button><button class="station" data-station="bet">Duel board</button>
      <button class="station" data-station="blackjack">Blackjack table</button></div>
    <div class="paper keeper"><canvas id="keeper" width="64" height="80" aria-label="The Steward"></canvas><div><strong>The Steward</strong>
      <p>“Take your time. There is always a seat for a friendly game.”</p><small>${status.blackjackUnlocked ? 'Trade and free play stay open after your gold limit.' : 'Blackjack · Available in 2003'}</small></div></div>
    <div class="actions">${act('back-town', 'Back to the Inn')}${status.activeSession?.kind === 'blackjack' ? '<button data-station="blackjack">Resume saved hand</button>' : ''}</div>`;
  room();
}

function referenceCredit(code) {
  const wanted = trader().wants.find(c => c.code === code);
  if (wanted) return wanted.credit;
  const price = cardValue(code, G.cardRegistry);
  return price ? Math.floor((price.singlePrice + price.sellPrice) / 2) : 0;
}
function tradeRequest() {
  const offer = trader().offers.find(o => o.id === offerId);
  return { traderId: trader().id, offerId, give, take: { [offer.code]: 1 } };
}
function quoteTrade() {
  quote = null;
  if (!offerId || !Object.keys(give).length) return 'Choose spare copies and one offered card.';
  try { quote = trade.quote(pid(), tradeRequest()); return `${quote.unusedValue} value left over. There is no change.`; }
  catch (err) { return err.message.replace(/^Casino trade: /, ''); }
}
function tradeAllowed() {
  const b = tradeBoard.budgets;
  return quote && b.trades.left > 0 && b.takenCopies.left > 0 && quote.givenCopies <= b.givenCopies.left && quote.takenSingleValue <= b.takenSingleValue.left;
}
function cardPick(item, kind) {
  const count = give[item.code] || 0, selected = kind === 'give' ? count > 0 : item.id === offerId;
  const button = document.createElement('button');
  button.className = 'pick'; button.dataset[kind] = kind === 'give' ? item.code : item.id;
  button.setAttribute('aria-pressed', String(selected));
  button.disabled = kind === 'give' ? !item.available || !item.eligible : item.disabled;
  const face = makeCard(cardId(item.code), { w: 84 });
  face.classList.remove('sm'); button.append(face);
  const small = document.createElement('small');
  small.textContent = kind === 'give' ? `Give ${count} · ${referenceCredit(item.code)} each\nOwned ${item.owned} · spare ${item.available}\nProtected ${item.protectedCopies}`
    : `Asks ${item.ask} · ${item.quantity ? item.disabled ? 'Later era' : '1 available' : 'Traded'}`;
  small.style.whiteSpace = 'pre-line'; button.append(small);
  button.setAttribute('aria-label', `${kind === 'give' ? 'Give' : 'Take'} ${cardName(item.code)}. ${small.textContent}`);
  return button;
}
function tradeScreen() {
  const t = trader(), items = tradeBoard.inventory.filter(c => c.owned > 0);
  const pages = Math.max(1, Math.ceil(items.length / 3)); givePage = Math.min(givePage, pages - 1);
  const message = quoteTrade(), ask = quote?.ask ?? t.offers.find(o => o.id === offerId)?.ask ?? 0;
  const credit = quote?.credit ?? Object.entries(give).reduce((sum, [code, n]) => sum + referenceCredit(code) * n, 0);
  screen.innerHTML = header('Casino / card exchange', 'A fair exchange', `<select id="trader" aria-label="Daily trader">${tradeBoard.traders.map((t, i) => `<option value="${i}"${i === traderIndex ? ' selected' : ''}>${esc(t.name)}</option>`).join('')}</select>`, `<span id="wants">Wants · ${t.wants.map(c => `${esc(cardName(c.code))} · ${c.credit}`).join(' / ')}</span>`) + `
    <div class="row-label"><span>Your spare copies · tap to add / cycle</span><span>${act('give-prev', '‹', !givePage)} ${givePage + 1}/${pages} ${act('give-next', '›', givePage + 1 >= pages)}</span></div>
    <div class="card-row" id="give-row"></div><div class="row-label">The trader's binder · choose one</div><div class="card-row" id="take-row"></div>
    <div class="paper"><strong>Trade values · not a gold payment</strong><div class="scale"><span>${credit} offered</span><span>${ask} asked</span></div>
      <meter min="0" max="${Math.max(credit, ask, 200)}" value="${credit}" aria-label="Offered trade value"></meter><p id="trade-quote">${esc(message)}</p></div>
    <div class="actions">${act('trade-confirm', 'Confirm trade', !tradeAllowed(), 'primary')}${act('trade-clear', 'Clear selection')}${act('back-hub', 'Back upstairs')}</div>
    <p id="trade-status" role="status" tabindex="0">${esc(tradeNotice || (!tradeBoard.budgets.trades.left || !tradeBoard.budgets.givenCopies.left ? 'Today’s trading allowance is complete.' : 'Saved-deck copies and unopened cards are protected. C / U / R only.'))}</p>`;
  $('#give-row').replaceChildren(...items.slice(givePage * 3, givePage * 3 + 3).map(c => cardPick(c, 'give')));
  if (!items.length) $('#give-row').textContent = 'No revealed copies yet. Cards in unopened packs stay protected.';
  $('#take-row').replaceChildren(...t.offers.map(c => cardPick(c, 'take')));
}

function resultText(m, result) {
  if (!result) return '';
  const summary = result.capped || result.winner === null ? 'Duel void · ' + result.reason : m.entrants[result.winner].name + ' wins';
  return `${summary} · ${result.turns} turns · shields ${(result.shields || []).join(' / ')} · battle ${(result.battle || []).join(' / ')}`;
}
function receiptText(m) {
  const t = m.ticket;
  if (!t) return m.result ? resultText(m, m.result) : m.status === 'watched' ? 'Watched · betting is closed for this match.' : 'Odds include returned stake. Free viewing closes betting first.';
  return t.status === 'pending' ? `Ticket sealed · ${t.stake} G debited. Leaving preserves your ticket.`
    : `${resultText(m, t.result)}. ${t.grossReturn} G returned · net ${signed(t.grossReturn - t.stake)}. Receipt filed.`;
}
function renderLog(entries, count = entries.length) {
  const log = $('#duel-log'); if (!log) return;
  log.replaceChildren(...entries.slice(0, count).map(e => {
    const li = document.createElement('li');
    li.textContent = `Turn ${e.turn} · ${e.event} · ${e.players.map(p => `${match().entrants[p.side].name}: ${p.shields} shields, ${p.battle.length} in battle`).join(' / ')}`;
    return li;
  }));
  if (!entries.length) log.innerHTML = '<li>Public events appear after the duel. Hidden cards stay hidden.</li>';
}
function betScreen() {
  const m = match(), t = m.ticket;
  if (t) { side = t.side; stake = t.stake; }
  const valid = m.bettable ? allowedStakes('bet', m.oddsHundredths[side]) : [];
  if (!t && valid.length && !valid.includes(stake)) stake = valid.at(-1);
  const odds = m.oddsHundredths[side], payout = Math.floor(stake * odds / 100);
  screen.innerHTML = header('Casino / duel ledger', 'Follow the duel', `${betBoard.dayKey} · THREE MATCHES`, `Era ${betBoard.era}`) + `
    <div class="matches">${betBoard.matches.map((m, i) => `<button class="match" data-match="${i}" aria-pressed="${i === matchIndex}"><span class="match-entrants">${m.entrants.map(e => `<span class="match-entrant"><canvas width="20" height="28" data-personality="${esc(e.personalityId)}" data-rank="${esc(e.rankId)}" role="img" aria-label="${esc(e.name)} · ${esc(e.rankId)}"></canvas><span>${esc(e.name)}</span></span>`).join('')}</span>
      <b>${m.oddsHundredths.every(n => n > 0) ? m.oddsHundredths.map(n => (n / 100).toFixed(2) + '×').join(' / ') : 'Watch only'}</b>
      <small>${m.entrants.map(e => esc(e.rankId)).join(' / ')} · ${m.era} · ${m.ticket ? m.ticket.status === 'pending' ? 'ticket sealed' : 'receipt filed' : m.status === 'watched' ? 'watched / betting closed' : m.bettable ? 'betting open' : 'watch only'}</small></button>`).join('')}</div>
    <div class="paper bet-controls"><label for="side">Back <select id="side"${t ? ' disabled' : ''}>${m.entrants.map((e, i) => `<option value="${i}"${side === i ? ' selected' : ''}>${esc(e.name)} · ${esc(e.deckName)}</option>`).join('')}</select></label>
      <p><label for="stake">Stake <strong id="stake-label">${stake} G</strong></label></p><input id="stake" type="range" min="10" max="${valid.at(-1) || 10}" step="10" value="${stake}"${!valid.length || t ? ' disabled' : ''}>
      <p id="bet-quote">${odds ? `${stake} G at ${(odds / 100).toFixed(2)}× returns ${payout} G · profit ${payout - stake} G.` : 'Watch only · current calibrated odds are unavailable.'}</p>
      <small>10–50 G · at most 5% of purse · positive profit limit 200 G/day</small></div>
    <div class="actions">${act('place-bet', 'Place bet', !!t || !valid.includes(stake), 'primary')}${act('watch', 'Watch log · 2×', !t)}${act('result', 'Instant result', !t)}</div>
    <p id="bet-receipt" role="status">${esc(betNotice || receiptText(m))}</p><ol id="duel-log" tabindex="0" aria-label="Public duel log"></ol>
    <div class="actions">${act('back-hub', 'Leave & return')}${act('free-watch', m.result ? 'Read public log' : 'Watch free', !!t)}</div>`;
  for (const c of screen.querySelectorAll('canvas[data-personality]')) {
    const a = AVATARS.find(a => a.id === c.dataset.personality);
    if (a) drawAvatarAt(c.getContext('2d'), a.code, 'down', 1, 10, 25, 1, c.dataset.rank);
  }
  renderLog(logs.get(m.matchId) || t?.publicLog || []);
}

function handCard(c) {
  const wrap = document.createElement('div'); wrap.className = 'hand-card';
  wrap.append(makeCard(c.hidden ? null : c.id, { w: 90, back: !!c.hidden }));
  const label = document.createElement('span'); label.className = 'value';
  label.textContent = c.hidden ? 'Hidden' : c.values?.length === 2 ? 'A · 1 / 11' : `${c.value} points`;
  wrap.append(label); return wrap;
}
function drawHands(hand) {
  for (const who of ['dealer', 'player']) {
    $('#' + who + '-hand').replaceChildren(...(hand?.[who].cards || []).map(handCard));
    $('#' + who + '-total').textContent = !hand ? '—' : hand[who].total === null ? `${hand[who].cards[0].value} + hidden`
      : `${hand[who].total}${hand[who].soft ? ' · soft' : ''}`;
  }
}
function blackjackScreen() {
  const hand = bj?.hand, active = hand?.status === 'active';
  const available = status.blackjackUnlocked || active;
  const stakes = practice ? [10, 20, 30, 40, 50] : allowedStakes('blackjack');
  if (stakes.length && !stakes.includes(bjStake)) bjStake = stakes.at(-1);
  const permitted = hand?.allowedActions || [];
  const message = roundNotice || (active ? 'Your hand is saved. Hit, stand, or double with one final card.' : hand
    ? `${hand.status === 'natural' ? 'Natural 21 · 3:2 profit' : hand.status === 'push' ? 'Push' : hand.status === 'win' ? 'You win' : 'Dealer wins'}. ${practice ? 'Practice · no gold changed.' : `${hand.grossReturn} G returned · net ${signed(hand.profit)}.`}`
    : status.blackjackUnlocked ? 'Choose a stake, then deal a hand.' : 'Available in 2003');
  screen.innerHTML = header('Casino / twenty-one', 'One more card?', `${practice ? 'PRACTICE' : 'STAKE ' + (hand?.totalStake || bjStake) + ' G'}${hand ? ' · ' + (active ? 'IN PLAY' : 'SETTLED') : ''}`, '52 CARDS · S17 · 3:2') + `
    <div class="hands"><div class="hand-title"><span>Dealer · stands on soft 17</span><strong id="dealer-total"></strong></div><div id="dealer-hand" class="hand"></div>
      <div class="hand-title"><span>Your hand</span><strong id="player-total"></strong></div><div id="player-hand" class="hand"></div></div>
    <div class="blackjack-controls">${act('hit', 'Hit', !permitted.includes('hit'))}${act('stand', 'Stand', !permitted.includes('stand'))}${act('double', `Double · +${hand?.initialStake || bjStake} G`, !permitted.includes('double'))}</div>
    <div class="paper blackjack-paper"><strong id="round-status" role="status">${esc(message)}</strong><p>Mana cost is the value; 10+ counts as 10.<br>Blaze Claw is the Ace, 1 or 11. Abilities do not resolve.</p></div>
    <div class="actions"><label>Bet <select id="bj-stake"${active || !stakes.length ? ' disabled' : ''}>${[10, 20, 30, 40, 50].map(n => `<option${n === bjStake ? ' selected' : ''}${!stakes.includes(n) ? ' disabled' : ''}>${n}</option>`).join('')}</select> G</label>
      ${act('deal', 'Deal hand', active || !available || !stakes.length, 'primary')}<label><input id="practice" type="checkbox"${practice ? ' checked' : ''}${active ? ' disabled' : ''}> Practice · no gold</label></div>
    <div class="actions">${act('finish-leave', 'Finish & leave', !active)}${act('back-hub', active ? 'Leave · save hand' : 'Back upstairs')}${act('replay-bj', 'Replay one round', active || !status.blackjackUnlocked)}</div>
    <small class="finish-note">Finish & leave means Stand. No split, insurance or surrender.</small>`;
  drawHands(teaching || hand);
}

function renderPage(focus = false) {
  const previous = document.activeElement;
  const identity = previous?.id ? '#' + previous.id : previous?.dataset.give ? `[data-give="${previous.dataset.give}"]` : previous?.dataset.take ? `[data-take="${previous.dataset.take}"]` : null;
  ({ hub, trade: tradeScreen, bet: betScreen, blackjack: blackjackScreen })[page]();
  stage.dataset.page = page; allowance();
  if (focus) screen.querySelector('h1').focus({ preventScroll: true });
  else if (identity) $(identity)?.focus({ preventScroll: true });
}
function openPage(next) {
  stopMotion(); notice = ''; page = next; refreshStatus();
  if (page === 'trade') { tradeBoard = trade.board(pid()); give = {}; offerId = null; tradeNotice = ''; }
  if (page === 'bet') { betBoard = betting.board(pid()); betNotice = ''; }
  if (page === 'blackjack') {
    if (status.activeSession?.kind === 'blackjack') practice = false;
    const resumed = practice ? blackjack.practiceResumeBlackjack(pid()) : blackjack.resumeBlackjack(pid());
    if (resumed.hand || !bj || bj.practice !== practice) bj = resumed;
    roundNotice = '';
  }
  refreshStatus(); renderPage(true);
}
async function present(selector, cards = false) {
  const element = $(selector); if (!element || motion.reduce || motion.instant) return;
  const token = ++motionToken; busy = true;
  if (cards) await A(element, [{ transform: 'translate(24px, -16px)' }, { transform: 'translate(0, 2px)', offset: .85 }, { transform: 'none' }], 333, { fill: 'none' });
  else await A(element, [{ outline: '2px solid var(--gold)', outlineOffset: '4px' }, { outline: '2px solid transparent', outlineOffset: '0px' }], 500, { easing: 'steps(6)', fill: 'none' });
  if (token === motionToken) { busy = false; motion.skipping = false; }
}
async function settleBet(animate) {
  const m = match();
  const t = m.ticket ? betting.settle(pid(), { requestId: requestId(), ticketId: m.ticket.ticketId }) : null;
  const result = t || betting.watch(pid(), { matchId: m.matchId });
  logs.set(m.matchId, result.publicLog); betNotice = '';
  betBoard = betting.board(pid()); refreshStatus(); renderPage();
  if (t) SFX.play('coin');
  if (!animate || motion.reduce || motion.instant) return;
  const token = ++motionToken; busy = true;
  const entries = result.publicLog;
  // Three public-log batches at the draft's 2× pace; settlement is already saved.
  for (let n = 1; n <= 3; n++) {
    if (token !== motionToken) return;
    renderLog(entries, Math.ceil(entries.length * n / 3)); await wait(125);
  }
  if (token === motionToken) { busy = false; motion.skipping = false; }
}
async function teachingRound() {
  const cards = blackjack.rules().cards;
  const c = id => cards.find(c => c.id === id);
  const initial = () => ({ player: { cards: [c('dm01_022'), c('dm01_s05')], total: 11 }, dealer: { cards: [c('dm01_008'), { hidden: true }], total: null } });
  teaching = initial(); busy = true; const token = ++motionToken;
  const show = text => { drawHands(teaching); $('#round-status').textContent = text; };
  const finish = () => {
    teaching = { player: { cards: [c('dm01_022'), c('dm01_s05'), c('dm02_018')], total: 20 }, dealer: { cards: [c('dm01_008'), c('dm01_069'), c('dm03_006')], total: 18 } };
    show('Teaching deal · 20 beats 18. A 20 G stake would return 40 G. No gold changed.');
    busy = false; motion.skipping = false;
  };
  if (motion.reduce || motion.instant) { finish(); return; }
  show('Teaching deal · 4 + 7 = 11. Dealer shows 6.'); SFX.play('swish'); await wait(500);
  if (token !== motionToken) return;
  if (!motion.skipping) {
    teaching.player.cards.push(c('dm02_018')); teaching.player.total = 20;
    show('Teaching Hit · Shell Fortress is 9. Your total is 20.'); SFX.play('swish');
    A($('#player-hand').lastElementChild, [{ transform: 'translate(24px, -16px)' }, { transform: 'translate(0, 2px)', offset: .85 }, { transform: 'none' }], 333, { fill: 'none' });
    await wait(500);
    if (token !== motionToken) return;
    teaching.dealer.cards[1] = c('dm01_069'); teaching.dealer.total = 8;
    show('Teaching Stand · dealer reveals 2, total 8.'); SFX.play('swish'); await wait(500);
    if (token !== motionToken) return;
    teaching.dealer.cards.push(c('dm03_006')); teaching.dealer.total = 18;
    show('Dealer draws 10 and stands on 18.'); await wait(500);
  }
  if (token === motionToken) finish();
}

async function handle(button) {
  const id = button.id;
  if (id === 'back-town') { stopMotion(); go('town', { at: 'inn' }); return; }
  if (id === 'back-hub') { openPage('hub'); return; }
  if (button.dataset.station) { openPage(button.dataset.station); SFX.play('swish'); await present('#screen'); return; }
  if (busy) { skip(); return; }
  notice = ''; SFX.play('click');
  if (button.dataset.give) {
    const code = button.dataset.give, item = tradeBoard.inventory.find(c => c.code === code);
    const max = Math.min(item.available, tradeBoard.budgets.givenCopies.left);
    const n = (give[code] || 0) + 1; if (n > max) delete give[code]; else give[code] = n;
  } else if (button.dataset.take) { offerId = button.dataset.take; delete give[trader().offers.find(o => o.id === offerId).code]; }
  else if (id === 'give-prev') givePage--;
  else if (id === 'give-next') givePage++;
  else if (id === 'trade-clear') give = {};
  else if (id === 'trade-confirm') {
    if (!tradeAllowed()) return;
    const receipt = trade.trade(pid(), { requestId: requestId(), quote });
    tradeNotice = `Received ${cardName(Object.keys(receipt.taken)[0])} · ${receipt.unusedValue} unused value · gold unchanged. Receipt filed.`;
    give = {}; offerId = null; quote = null; tradeBoard = trade.board(pid()); refreshStatus(); renderPage(); SFX.play('coin'); await present('#trade-status'); return;
  } else if (button.dataset.match !== undefined) { matchIndex = Number(button.dataset.match); betNotice = ''; }
  else if (id === 'place-bet') {
    const m = match();
    m.ticket = betting.placeBet(pid(), { requestId: requestId(), matchId: m.matchId, side, stake, dayKey: betBoard.dayKey, boardVersion: betBoard.boardVersion });
    m.status = 'ticketed'; m.bettable = false; betNotice = ''; refreshStatus(); renderPage(); SFX.play('coin'); await present('#bet-receipt'); return;
  } else if (['watch', 'result', 'free-watch'].includes(id)) { await settleBet(id !== 'result'); return; }
  else if (id === 'replay-bj') { await teachingRound(); return; }
  else if (id === 'deal') {
    teaching = null; roundNotice = '';
    bj = blackjack[practice ? 'practiceStartBlackjack' : 'startBlackjack'](pid(), { requestId: requestId(), stake: bjStake });
    refreshStatus(); renderPage(); SFX.play('swish'); await present('#player-hand', true); return;
  } else if (['hit', 'stand', 'double', 'finish-leave'].includes(id)) {
    const hand = bj.hand; teaching = null; roundNotice = '';
    bj = blackjack[practice ? 'practiceBlackjackAction' : 'blackjackAction'](pid(), { requestId: requestId(), handId: hand.id, expectedActionIndex: hand.actionIndex, action: id === 'finish-leave' ? 'stand' : id });
    refreshStatus();
    if (id === 'finish-leave') { openPage('hub'); return; }
    renderPage(); SFX.play(bj.hand.status === 'active' ? 'swish' : 'coin'); await present(bj.hand.status === 'active' ? '#player-hand > :last-child' : '#round-status', bj.hand.status === 'active'); return;
  }
  renderPage();
}
function report(err) {
  stopMotion();
  notice = err.message.replace(/^(Casino(?: trade| betting)?|Blackjack): /, '');
  try {
    if (page === 'trade') tradeBoard = trade.board(pid());
    if (page === 'bet') betBoard = betting.board(pid());
    if (page === 'blackjack') bj = blackjack[practice ? 'practiceResumeBlackjack' : 'resumeBlackjack'](pid());
    refreshStatus(); renderPage();
  } catch { $('#house-message').textContent = notice + ' Reload to read the latest save.'; }
}
stage.addEventListener('click', event => {
  const button = event.target.closest('button');
  if (button && !button.disabled) handle(button).catch(report);
  else if (busy && !event.target.closest('input, select, label')) skip();
});
stage.addEventListener('input', event => {
  if (event.target.id !== 'stake') return;
  stake = Number(event.target.value); const odds = match().oddsHundredths[side], payout = Math.floor(stake * odds / 100);
  $('#stake-label').textContent = stake + ' G';
  $('#bet-quote').textContent = `${stake} G at ${(odds / 100).toFixed(2)}× returns ${payout} G · profit ${payout - stake} G.`;
});
stage.addEventListener('change', event => {
  try {
    if (event.target.id === 'trader') { traderIndex = Number(event.target.value); give = {}; offerId = null; tradeNotice = ''; renderPage(); }
    if (event.target.id === 'side') { side = Number(event.target.value); renderPage(); }
    if (event.target.id === 'bj-stake') bjStake = Number(event.target.value);
    if (event.target.id === 'practice') { practice = event.target.checked; bj = null; teaching = null; openPage('blackjack'); }
  } catch (err) { report(err); }
});
const { bindEscape } = await import('../core/esc-back.js');
bindEscape({
  layers: () => [busy && skip],
  back: () => () => { if (page !== 'hub') openPage('hub'); else $('#back-town').click(); }
});
reduced.addEventListener('change', () => { preferences(); if (busy && motion.reduce) skip(); else if (!busy) motion.skipping = false; });
addEventListener('pagehide', stopMotion);
addEventListener('storage', event => {
  if (!G) return;
  if (event.key === 'dm-classic.table-settings.v1') { preferences(); if (busy) skip(); else motion.skipping = false; return; }
  if (event.key === 'dm-classic.profiles.v1') {
    // A fresh store reads a cross-tab revision before another quote or action.
    location.reload();
  }
});

try {
  G = await boot();
  if (G.requireProfile()) {
    const deps = { store: G.store, registry: G.cardRegistry };
    casino = createCasino(deps);
    trade = createCasinoTrade({ ...deps, casino });
    blackjack = createCasinoBlackjack({ ...deps, casino });
    const response = await fetch(new URL('../../data/casino-odds.json', import.meta.url));
    const odds = response.ok ? await response.json() : null;
    betting = createCasinoBetting({ ...deps, casino, engine: G.engineRegistry, odds });
    casino.openDay(pid(), { requestId: requestId() });
    betBoard = betting.board(pid());
    preferences(); await document.fonts.load('14px "Jacquard 24"'); await document.fonts.ready; openPage('hub');
    stage.dataset.ready = 'true';
    hideLoader(stage);
    setInterval(() => {
      if (busy || document.hidden) return;
      try {
        const oldDay = status.dayKey, cooldown = status.cooldownRemainingMs;
        refreshStatus();
        if (oldDay !== status.dayKey) openPage(page);
        else if (cooldown && !status.cooldownRemainingMs) renderPage();
        else allowance();
      } catch (err) { report(err); }
    }, 1000);
  }
} catch (err) { fatal(stage, err); }

function room() {
  const ctx = $('#interior').getContext('2d');
  const r = (x, y, w, h, c) => { ctx.fillStyle = c; ctx.fillRect(x, y, w, h); };
  for (let y = 0; y < 230; y++) for (let x = 0; x < 254; x++) {
    const wall = y < 60;
    const seam = wall ? y % 8 === 7 || (x + Math.floor(y / 8) % 2 * 8) % 16 === 0 : y % 7 === 6 || (x + Math.floor(y / 7) % 2 * 16) % 32 === 0;
    r(x, y, 1, 1, seam ? NEW['wood-lo'] : wall ? mix(NEW.stone, T.ink, .4) : mix(NEW.wood, NEW.sand, hash(x, y, 35) * .22));
  }
  for (const x of [10, 120, 240]) { r(x, 0, 4, 230, NEW['wood-lo']); r(x + 1, 0, 1, 230, NEW.wood); }
  r(90, 10, 74, 18, T.ox2); r(91, 11, 72, 1, T.goldlo);
  ctx.font = '14px "Jacquard 24"'; ctx.fillStyle = T.parch; ctx.textAlign = 'center'; ctx.fillText('The Lantern Loft', 127, 24);
  for (const x of [20, 214]) { r(x, 25, 6, 8, T.goldlo); r(x + 1, 26, 4, 5, T.light); }
  r(12, 50, 90, 26, NEW['wood-lo']); r(14, 51, 86, 20, T.forest); r(16, 53, 82, 1, T.goldlo);
  for (let i = 0; i < 5; i++) { r(23 + i * 12, 58, 8, 11, T.parch2); r(24 + i * 12, 61, 6, 5, [T.fire, T.nature, T.water][i % 3]); }
  r(156, 41, 84, 35, NEW['wood-lo']); r(158, 43, 80, 30, T.navy);
  for (let i = 0; i < 3; i++) { r(163, 48 + i * 8, 48, 2, T.parch2); r(220, 48 + i * 8, 12, 2, T.gold); }
  drawAvatarAt(ctx, 'ISFP', 'down', 1, 56, 50); drawAvatarAt(ctx, 'ESTP', 'down', 1, 192, 42);
  r(67, 119, 120, 62, NEW['wood-lo']); r(69, 121, 116, 58, T.goldlo); r(71, 123, 112, 54, T.forest);
  for (const x of [94, 108, 144]) { r(x, 143, 10, 14, T.parch); r(x + 1, 144, 8, 8, x === 144 ? T.navy : T.fire); }
  drawAvatarAt(ctx, 'ESTJ', 'down', 1, 127, 126); drawAvatarAt(ctx, 'ENFP', 'up', 1, 127, 195);
  r(108, 222, 38, 8, T.ox2);
  renderFigure($('#keeper'), FIG.ESTJ(), 1);
}
