/**
 * Casino 52, service only. All writes go through the shared Casino transaction.
 * startBlackjack(profileId, { requestId, stake });
 * blackjackAction(profileId, { requestId, handId, expectedActionIndex, action });
 * resumeBlackjack(profileId); rules(). Finish & leave sends action: 'stand'.
 * practiceStartBlackjack / practiceBlackjackAction / practiceResumeBlackjack
 * have the same arguments; practice stake defaults to 10 and is nominal only.
 * Practice uses casino.blackjackPractice (its own ordinal and one saved hand),
 * because the ledger has no practice hooks. It never calls paid hooks.
 * Baseline calibration: 200000 hands, root seed 0xc4522003, day 2026-10-27:
 * house edge +2.0246666667% of initial wagers (+1.9838910918% of total exposure).
 * Equal hand counts at 10/20/30/40/50 G, 10000 G purse, fresh daily allowances;
 * approximate 95% sampling half-width 0.48424 percentage points. This is a
 * strategy-dependent estimate, not an optimal-play guarantee. Reproduce with
 * node tools/casino-blackjack-edge.js (same production service and ledger).
 */
import CONFIG from '../data/casino.json' with { type: 'json' };
import JA from '../data/i18n/ja.json' with { type: 'json' };
import { shuffle } from '../engine/rng.js';

const C = CONFIG.caps;
const copy = value => structuredClone(value);
const integer = value => Number.isSafeInteger(value) && value >= 0;
const require = (condition, message) => { if (!condition) throw new Error('Blackjack: ' + message); };
const slotCards = CONFIG.shoe.cards.flatMap(card => Array(card.copies).fill(card));
const fullShoe = () => Array.from({ length: slotCards.length }, (_, i) => i);
const stakeOK = stake => integer(stake) && stake >= C.stakeMin && stake <= C.stakeMax && stake % C.stakeStep === 0;

function score(cards) {
  let total = 0, aces = 0;
  for (const slot of cards) {
    const card = slotCards[slot];
    require(card, 'Invalid card slot');
    total += card.value;
    if (card.id === CONFIG.shoe.aceId) aces++;
  }
  const soft = aces > 0 && total + 10 <= 21;
  if (soft) total += 10;
  return { total, soft, natural: cards.length === 2 && total === 21, bust: total > 21 };
}

function validateHand(hand) {
  const slots = list => Array.isArray(list) && list.every(n => integer(n) && n < 52);
  require(hand && hand.ruleVersion === CONFIG.ruleVersion && slots(hand.shoe) && hand.shoe.length === 52
    && new Set(hand.shoe).size === 52 && integer(hand.cursor) && hand.cursor >= 4 && hand.cursor <= 52
    && slots(hand.player) && hand.player.length >= 2 && slots(hand.dealer) && hand.dealer.length >= 2,
  'Invalid saved hand or shoe');
  const dealt = [...hand.player, ...hand.dealer];
  require(dealt.length === hand.cursor && new Set(dealt).size === dealt.length
    && dealt.every(slot => hand.shoe.slice(0, hand.cursor).includes(slot))
    && hand.player[0] === hand.shoe[0] && hand.dealer[0] === hand.shoe[1]
    && hand.player[1] === hand.shoe[2] && hand.dealer[1] === hand.shoe[3], 'Invalid saved deal');
  require(integer(hand.actionIndex) && Array.isArray(hand.actions) && hand.actionIndex === hand.actions.length
    && hand.actions.every(action => ['hit', 'stand', 'double'].includes(action))
    && typeof hand.doubled === 'boolean' && typeof hand.peekComplete === 'boolean'
    && typeof hand.dealerRevealed === 'boolean' && stakeOK(hand.initialStake)
    && hand.totalStake === hand.initialStake * (hand.doubled ? 2 : 1) && hand.totalStake <= C.roundExposure
    && ['active', 'win', 'loss', 'push', 'natural'].includes(hand.status)
    && hand.phase === (hand.status === 'active' ? 'player' : 'settled'), 'Invalid saved hand state');
}

function draw(hand, side) {
  require(hand.cursor < hand.shoe.length, 'Shoe exhausted; hand was not changed');
  hand[side].push(hand.shoe[hand.cursor++]);
}

export function createCasinoBlackjack({ casino, store, registry } = {}) {
  require(typeof casino?.transact === 'function' && typeof store?.getProfile === 'function'
    && typeof registry?.resolve === 'function', 'Casino, profile store and card registry are required');
  const manifest = CONFIG.shoe.cards.map(item => {
    const card = registry.resolve(item.id);
    const firstDate = card?.printings?.map(p => p.date).filter(date => /^\d{4}-\d{2}-\d{2}$/.test(date)).sort()[0];
    require(card && Math.min(card.cost, 10) === item.value && firstDate >= '2002-01-01'
      && firstDate <= '2003-12-31', 'Invalid manifest card: ' + item.id);
    const ace = item.id === CONFIG.shoe.aceId;
    return { ...item, name: JA[item.id]?.name || card.name || item.id, cost: card.cost,
      firstDate, civs: [...card.civs], ace, values: ace ? [1, 11] : [item.value] };
  });
  require(manifest.length === 13 && new Set(manifest.map(c => c.id)).size === 13
    && manifest.every(c => c.copies === 4) && slotCards.length === 52, 'Invalid Casino 52 manifest');
  const cardView = slot => {
    const card = manifest[Math.floor(slot / 4)];
    return { id: card.id, name: card.name, cost: card.cost, value: card.value, values: [...card.values] };
  };

  function canDouble(profile, hand, practice) {
    if (hand.status !== 'active' || !hand.peekComplete || hand.doubled || hand.actionIndex !== 0
      || hand.player.length !== 2 || hand.initialStake * 2 > C.roundExposure) return false;
    if (practice) return true;
    const day = profile.casino.days[hand.dayKey], stake = hand.initialStake, total = stake * 2;
    return total <= Math.floor(Math.min(C.stakeMax, hand.preRoundCurrency * C.pursePercent / 100) / C.stakeStep) * C.stakeStep
      && profile.currency - stake >= C.reserve && day.stakeDebited + stake <= C.dailyTurnover
      && day.grossLoss + day.lossReserved - hand.lossReserved + total <= day.lossBudget
      && day.positiveProfit + day.profitReserved - hand.profitReserved + total <= C.dailyProfit
      && Number.isSafeInteger(profile.currency - stake + total * 2);
  }

  function view(profile, hand, practice) {
    const available = profile.selectedYear >= CONFIG.shoe.unlockYear;
    let publicHand = null;
    if (hand) {
      validateHand(hand);
      const revealed = hand.dealerRevealed;
      publicHand = {
        id: hand.id, dayKey: hand.dayKey, ruleVersion: hand.ruleVersion,
        phase: hand.phase, status: hand.status, actionIndex: hand.actionIndex,
        initialStake: hand.initialStake, totalStake: hand.totalStake, doubled: hand.doubled,
        dealerRevealed: revealed,
        player: { cards: hand.player.map(cardView), ...score(hand.player) },
        dealer: { cards: revealed ? hand.dealer.map(cardView) : [cardView(hand.dealer[0]), { hidden: true }],
          ...(revealed ? score(hand.dealer) : { total: null, soft: null, natural: null, bust: null }) },
        allowedActions: hand.status === 'active' ? ['hit', 'stand', ...(canDouble(profile, hand, practice) ? ['double'] : [])] : [],
        grossReturn: hand.grossReturn,
        profit: practice || hand.status === 'active' ? 0 : hand.grossReturn - hand.totalStake
      };
    }
    return { available, message: available ? null : 'Available in 2003', practice,
      currency: profile.currency, hand: publicHand };
  }

  function settle(hand, status, ctx, practice) {
    require(hand.status === 'active', 'Hand already settled');
    const grossReturn = { loss: 0, push: hand.totalStake, win: hand.totalStake * 2,
      natural: hand.initialStake * 5 / 2 }[status];
    hand.dealerRevealed = true;
    if (practice) {
      Object.assign(hand, { status, phase: 'settled', grossReturn: 0, settledAt: ctx.now });
    } else ctx.settlePaid(hand.id, grossReturn, status === 'natural' ? { status } : {});
  }

  function stand(hand, ctx, practice) {
    hand.dealerRevealed = true;
    const player = score(hand.player);
    if (player.bust) { settle(hand, 'loss', ctx, practice); return; }
    while (score(hand.dealer).total < 17) draw(hand, 'dealer');
    const dealer = score(hand.dealer);
    settle(hand, dealer.bust || player.total > dealer.total ? 'win'
      : player.total === dealer.total ? 'push' : 'loss', ctx, practice);
  }

  function practiceState(saved) {
    require(saved && saved.version === 1 && integer(saved.nextHandOrdinal)
      && (saved.hand === null || saved.hand.ordinal < saved.nextHandOrdinal), 'Invalid practice save');
    if (saved.hand) validateHand(saved.hand);
    return saved;
  }

  function start(profileId, { requestId, stake } = {}, practice = false) {
    if (practice && stake === undefined) stake = 10;
    return casino.transact(profileId, { requestId, op: practice ? 'practiceStartBlackjack' : 'startBlackjack',
      fields: { stake: stake ?? null } }, (draft, day, ctx) => {
      require(draft.selectedYear >= CONFIG.shoe.unlockYear, 'Available in 2003');
      require(stakeOK(stake), 'Stake must be 10-50 G in 10 G steps');
      let hand;
      if (practice) {
        const saved = practiceState(draft.casino.blackjackPractice ?? { version: 1, nextHandOrdinal: 0, hand: null });
        require(saved.hand?.status !== 'active', 'A practice hand is already active');
        require(integer(saved.nextHandOrdinal + 1), 'Practice ordinal overflow');
        const ordinal = saved.nextHandOrdinal++;
        hand = { id: 'practice-blackjack:' + requestId, ordinal, ruleVersion: CONFIG.ruleVersion,
          seed: ctx.subSeed('blackjack-practice', ordinal), dayKey: ctx.dayKey, createdAt: ctx.now,
          settledAt: null, initialStake: stake, totalStake: stake, status: 'active', phase: 'player',
          actionIndex: 0, actions: [], dealerRevealed: false, grossReturn: 0 };
        saved.hand = hand;
        draft.casino.blackjackPractice = saved;
      } else {
        hand = ctx.openPaid({ kind: 'blackjack', stake, maxProfit: stake * 3 / 2 });
        // Use the same ledger namespace/ordinal, never request ID or stake.
        hand.seed = ctx.subSeed('blackjack', hand.ordinal);
      }
      Object.assign(hand, { shoe: shuffle({ rng: hand.seed }, fullShoe()), cursor: 0, player: [], dealer: [],
        doubled: false, peekComplete: false });
      for (const side of ['player', 'dealer', 'player', 'dealer']) draw(hand, side);
      const up = slotCards[hand.dealer[0]].value;
      const dealerNatural = (up === 1 || up === 10) && score(hand.dealer).natural;
      const playerNatural = score(hand.player).natural;
      hand.peekComplete = true;
      if (dealerNatural || playerNatural) settle(hand, dealerNatural ? playerNatural ? 'push' : 'loss' : 'natural', ctx, practice);
      return view(draft, hand, practice);
    });
  }

  function action(profileId, { requestId, handId, expectedActionIndex, action } = {}, practice = false) {
    return casino.transact(profileId, { requestId, op: practice ? 'practiceBlackjackAction' : 'blackjackAction',
      fields: { handId: handId ?? null, expectedActionIndex: expectedActionIndex ?? null, action: action ?? null } }, (draft, day, ctx) => {
      require(typeof handId === 'string' && /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/.test(handId), 'Invalid hand ID');
      const hand = practice ? practiceState(draft.casino.blackjackPractice).hand
        : Object.hasOwn(draft.casino.blackjackHands, handId) ? draft.casino.blackjackHands[handId] : null;
      require(hand && hand.id === handId, 'Hand not found');
      validateHand(hand);
      require(hand.status === 'active' && (practice || draft.casino.activeSession?.id === handId), 'Hand already settled or not active');
      require(integer(expectedActionIndex) && expectedActionIndex === hand.actionIndex, 'Action index is stale');
      require(['hit', 'stand', 'double'].includes(action), 'Only hit, stand or double is allowed');
      if (action === 'double') {
        require(hand.peekComplete && hand.actionIndex === 0 && hand.player.length === 2 && !hand.doubled,
          'Double is only allowed on the first two cards after peek');
        if (practice) {
          require(canDouble(draft, hand, true), 'Double exceeds round exposure');
          hand.totalStake += hand.initialStake;
        } else ctx.increasePaid(hand.id, { additionalStake: hand.initialStake, maxProfit: hand.initialStake * 2 });
        hand.doubled = true;
      }
      hand.actions.push(action);
      hand.actionIndex++;
      if (action !== 'stand') draw(hand, 'player');
      if (action !== 'hit' || score(hand.player).total >= 21) stand(hand, ctx, practice);
      return view(draft, hand, practice);
    });
  }

  function resume(profileId, practice = false) {
    const profile = store.getProfile(profileId);
    require(profile, 'Profile not found');
    const saved = profile.casino;
    const hand = practice ? saved?.blackjackPractice ? practiceState(saved.blackjackPractice).hand : null
      : saved?.activeSession?.kind === 'blackjack' ? saved.blackjackHands[saved.activeSession.id] : null;
    return view(profile, hand, practice);
  }

  return Object.freeze({
    startBlackjack: (profileId, options) => start(profileId, options),
    blackjackAction: (profileId, options) => action(profileId, options),
    resumeBlackjack: profileId => resume(profileId),
    practiceStartBlackjack: (profileId, options) => start(profileId, options, true),
    practiceBlackjackAction: (profileId, options) => action(profileId, options, true),
    practiceResumeBlackjack: profileId => resume(profileId, true),
    rules: () => ({ name: CONFIG.shoe.name, ruleVersion: CONFIG.ruleVersion, unlockYear: CONFIG.shoe.unlockYear,
      unavailableMessage: 'Available in 2003', aceId: CONFIG.shoe.aceId, cards: copy(manifest), slots: 52,
      dealerStandsOnSoft17: true, naturalProfit: [3, 2], split: false, insurance: false, surrender: false,
      freshShoePerHand: true, finishAndLeaveAction: 'stand', caps: copy(C) })
  });
}
