/**
 * Internal C2/C3/C4 API (synchronous; never expose ctx or saved sessions to UI):
 * createCasino({ store, registry, clock = () => new Date(), random, dayZone }).
 * random() supplies [0,1) entropy only for the first committed rootSeed.
 * transact(profileId, { requestId, op, fields = {}, ruleVersion?, expectedRevision? },
 *   (draft, day, ctx) => JSONResponse): one atomic update/receipt. Canonicalize
 *   card aliases in fields before calling; include every quote/version/action input.
 *   Same receipt returns a copy before clock/RNG/callback; conflicts throw.
 * openDay(profileId, { requestId }): initialize/advance and return status.
 * status(profileId): initialize/advance if needed, then return a redacted DTO.
 * ctx.openPaid({ kind: 'bet'|'blackjack', id?, stake, maxProfit, details }):
 *   reserve/debit/count once; return the live saved session. details supplies
 *   game fields from plan section 7 (bet: matchId/side/oddsHundredths/seed/specHash;
 *   hand: shoe/cursor/player/dealer). Ledger fields override details. Default IDs
 *   are kind:requestId. Blackjack allocates ordinal and seed automatically.
 * ctx.increasePaid(id, { additionalStake, maxProfit }): blackjack Double debit;
 *   replace TOTAL liability, retaining the pre-round purse; return live session.
 * ctx.settlePaid(id, grossReturn, { status? } = {}): credit once, release reserves,
 *   charge actual losses/profits, update streak; return a financial DTO. Optional
 *   status is 'void' (bet refund) or 'natural' (hand); otherwise inferred. Game
 *   modules set result/log or final cards/actions in this same callback.
 * ctx.recordTrade({ givenCopies, takenCopies: 1, takenSingleValue }): use quotas.
 * ctx.subSeed(label, ordinal = 0, ruleVersion = current): uint32 namespace of
 *   persisted root/day/label/ordinal/version; never requestId, stake or side.
 * ctx.allowance(day = transactionDay): redacted counters/budgets used/reserved/left.
 * ctx.now: ISO clock snapshot; ctx.dayKey: transaction day. Callbacks may edit
 *   inventory, boards and game data; currency changes MUST use these hooks.
 * Pending sessions pin the old day. Settlement does not roll it inside the
 * callback; the next status/transaction rolls forward. Streak/cool-down carry
 * across midnight; daily quotas do not. Hooks throw, rolling back the whole call.
 * Session publicLog payloads retain the newest 30 logs; receipts and settlement
 * identities remain intact. C3 owns match/ticket links; C4 owns action indices.
 */
import CONFIG from '../data/casino.json' with { type: 'json' };

const C = CONFIG.caps;
const copy = value => structuredClone(value);
const own = (object, key) => Object.prototype.hasOwnProperty.call(object, key);
const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const safeId = value => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,95}$/.test(value)
  && !['constructor', 'prototype', '__proto__'].includes(value);
const safeKey = value => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9_.:+-]{0,127}$/.test(value)
  && !['constructor', 'prototype', '__proto__'].includes(value);
const integer = value => Number.isSafeInteger(value) && value >= 0;
const uint32 = value => integer(value) && value <= 0xffffffff;
const text = value => typeof value === 'string' && value.length > 0;
const era = value => Number.isInteger(value) && value >= 2002 && value <= 2009;
const fail = message => { throw new Error(message); };
const require = (condition, message) => { if (!condition) fail('Casino: ' + message); };
const stakeOK = value => integer(value) && value >= C.stakeMin && value <= C.stakeMax && value % C.stakeStep === 0;
const stakeCeiling = currency => Math.floor(Math.min(C.stakeMax, currency / (100 / C.pursePercent)) / C.stakeStep) * C.stakeStep;
const lossBudget = currency => Math.min(C.dailyLoss, Math.floor(currency / (100 * C.stakeStep / C.openingLossPercent)) * C.stakeStep);
const iso = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value)
  && Number.isFinite(Date.parse(value)) && new Date(value).toISOString() === value;
const dayKeyOK = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && iso(value + 'T00:00:00.000Z');

function zoneFormatter(zone) {
  require(text(zone) && !/^[+-]/.test(zone), 'Invalid IANA day zone');
  return new Intl.DateTimeFormat('en-US', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' });
}

function dateKey(now, zone) {
  const parts = Object.fromEntries(zoneFormatter(zone).formatToParts(now).map(p => [p.type, p.value]));
  const key = `${parts.year}-${parts.month}-${parts.day}`;
  require(dayKeyOK(key), 'Clock must be within years 0001-9999');
  return key;
}

// Strict JSON also makes request signatures independent of caller property order.
function canonical(value, seen = new Set()) {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return JSON.stringify(value);
  if (typeof value === 'number') {
    require(Number.isFinite(value), 'Expected finite JSON');
    return JSON.stringify(value);
  }
  require(typeof value === 'object' && !seen.has(value) && seen.size < 100, 'Expected acyclic JSON');
  require(Array.isArray(value) || [Object.prototype, null].includes(Object.getPrototypeOf(value)), 'Expected plain JSON');
  require(!Object.getOwnPropertySymbols(value).length, 'Invalid JSON symbol');
  seen.add(value);
  const keys = Object.keys(value);
  for (const [key, d] of Object.entries(Object.getOwnPropertyDescriptors(value))) {
    require(!['__proto__', 'constructor', 'prototype'].includes(key) && !d.get && !d.set
      && (d.enumerable || Array.isArray(value) && key === 'length'), 'Unsafe JSON property');
  }
  let result;
  if (Array.isArray(value)) {
    require(keys.length === value.length && keys.every((key, i) => key === String(i)), 'Expected dense JSON array');
    result = '[' + value.map(item => canonical(item, seen)).join(',') + ']';
  } else {
    result = '{' + keys.sort().map(key => JSON.stringify(key) + ':' + canonical(value[key], seen)).join(',') + '}';
  }
  seen.delete(value);
  return result;
}

function namespace(rootSeed, dayKey, label, ordinal, ruleVersion) {
  require(uint32(rootSeed) && dayKeyOK(dayKey) && safeKey(label) && integer(ordinal) && text(ruleVersion), 'Invalid seed namespace');
  const input = JSON.stringify([rootSeed, dayKey, label, ordinal, ruleVersion]);
  let seed = 2166136261;
  for (let i = 0; i < input.length; i++) seed = Math.imul(seed ^ input.charCodeAt(i), 16777619);
  return seed >>> 0;
}

function randomUnit() {
  return globalThis.crypto.getRandomValues(new Uint32Array(1))[0] / 4294967296;
}

function allowance(day) {
  const budget = (limit, used, reserved = 0) => ({ limit, used, reserved, left: limit - used - reserved });
  return {
    loss: budget(day.lossBudget, day.grossLoss, day.lossReserved),
    profit: budget(C.dailyProfit, day.positiveProfit, day.profitReserved),
    turnover: budget(C.dailyTurnover, day.stakeDebited),
    bets: budget(C.betTickets, day.betTicketsUsed),
    blackjack: budget(C.blackjackHands, day.blackjackHandsUsed),
    trades: budget(C.trades, day.tradesUsed),
    givenCopies: budget(C.givenCopies, day.givenCopies),
    takenCopies: budget(C.takenCopies, day.takenCopies),
    takenSingleValue: budget(C.takenSingleValue, day.takenSingleValue)
  };
}

function newDay(profile, now, previous) {
  return {
    era: profile.selectedYear, boardVersion: CONFIG.ruleVersion, createdAt: now,
    openingCurrency: profile.currency, lossBudget: lossBudget(profile.currency),
    tradesUsed: 0, givenCopies: 0, takenCopies: 0, takenSingleValue: 0,
    betTicketsUsed: 0, blackjackHandsUsed: 0, stakeDebited: 0,
    grossLoss: 0, positiveProfit: 0, lossReserved: 0, profitReserved: 0,
    lossStreak: previous?.lossStreak ?? 0, cooldownUntil: previous?.cooldownUntil ?? null,
    traders: [], matches: []
  };
}

// Exported only for profile-store validation; never migrates or changes money.
export function validateCasino(casino, registry = null, receipts = {}) {
  const code = value => safeKey(value) && (!registry || registry.canonicalize(value) === value);
  require(record(casino) && casino.version === 1, 'Unsupported or malformed save version');
  require(uint32(casino.rootSeed) && integer(casino.nextHandOrdinal), 'Invalid seed or ordinal');
  zoneFormatter(casino.dayZone);
  require(dayKeyOK(casino.latestDayKey) && record(casino.days) && own(casino.days, casino.latestDayKey)
    && record(casino.tickets) && record(casino.blackjackHands), 'Invalid day or session maps');
  const totals = {};
  const active = [];
  const ordinals = new Set();
  const sessionIds = new Set();
  for (const [key, day] of Object.entries(casino.days)) {
    require(dayKeyOK(key) && key <= casino.latestDayKey && record(day), 'Invalid saved day');
    require(era(day.era) && text(day.boardVersion) && iso(day.createdAt) && integer(day.openingCurrency)
      && day.lossBudget === lossBudget(day.openingCurrency), 'Invalid opening allowance');
    const counters = ['tradesUsed', 'givenCopies', 'takenCopies', 'takenSingleValue', 'betTicketsUsed',
      'blackjackHandsUsed', 'stakeDebited', 'grossLoss', 'positiveProfit', 'lossReserved', 'profitReserved', 'lossStreak'];
    require(counters.every(name => integer(day[name])), 'Invalid day counters');
    require(Object.values(allowance(day)).every(b => integer(b.left)), 'Daily allowance exceeded');
    require(day.tradesUsed === day.takenCopies && day.givenCopies >= day.tradesUsed
      && day.lossStreak <= C.consecutiveLosses && (day.cooldownUntil === null || iso(day.cooldownUntil))
      && (day.lossStreak === C.consecutiveLosses) === (day.cooldownUntil !== null), 'Invalid trade counters or cool-down');
    require(Array.isArray(day.traders) && day.traders.length <= C.trades && Array.isArray(day.matches)
      && day.matches.length <= C.betTickets, 'Invalid boards');
    const traderIds = new Set();
    for (const trader of day.traders) {
      require(record(trader) && safeKey(trader.id) && !traderIds.has(trader.id), 'Invalid trader identity');
      traderIds.add(trader.id);
      require(Array.isArray(trader.wants) && trader.wants.length === 2 && trader.wants.every(code)
        && new Set(trader.wants).size === 2 && Array.isArray(trader.offers) && trader.offers.length === 3
        && record(trader.creditByCode), 'Invalid trader stock');
      const offerIds = new Set(), offerCodes = new Set();
      for (const offer of trader.offers) {
        require(record(offer) && safeKey(offer.id) && !offerIds.has(offer.id) && code(offer.code)
          && !offerCodes.has(offer.code) && !trader.wants.includes(offer.code) && [0, 1].includes(offer.quantity)
          && integer(offer.ask) && offer.ask > 0, 'Invalid trade offer');
        offerIds.add(offer.id); offerCodes.add(offer.code);
      }
      for (const [id, credit] of Object.entries(trader.creditByCode)) require(code(id) && integer(credit) && credit > 0, 'Invalid trade credit');
    }
    const matchIds = new Set();
    for (const match of day.matches) {
      require(record(match) && safeKey(match.id) && !matchIds.has(match.id) && era(match.era)
        && match.era <= day.era && ['open', 'watched', 'ticketed', 'settled', 'void'].includes(match.status)
        && (match.ticketId === null || safeKey(match.ticketId))
        && (match.calibrationId === null || text(match.calibrationId)), 'Invalid match');
      matchIds.add(match.id);
      const spec = match.spec;
      require(record(spec) && uint32(spec.seed) && Array.isArray(spec.decks) && spec.decks.length === 2
        && spec.decks.every(deck => Array.isArray(deck) && deck.length === 40 && deck.every(safeKey))
        && Array.isArray(spec.sides) && spec.sides.length === 2 && new Set(spec.sides).size === 2
        && spec.sides.every(side => safeKey(side) || side === 0 || side === 1)
        && integer(spec.turnCap) && spec.turnCap > 0 && integer(spec.actionCap) && spec.actionCap > 0
        && record(spec.versions) && ['engine', 'ai', 'cards', 'opponents', 'casinoRules', 'pricing', 'simulationMode']
          .every(name => text(spec.versions[name])), 'Invalid pinned match spec');
      require(Array.isArray(match.oddsHundredths) && match.oddsHundredths.length === 2
        && match.oddsHundredths.every(n => integer(n) && (match.calibrationId === null || n >= 100))
        && Array.isArray(match.entrants) && match.entrants.length === 2, 'Invalid odds or entrants');
      for (const entrant of match.entrants) {
        require(record(entrant) && ['personalityId', 'rankId', 'deckId'].every(name => safeKey(entrant[name]))
          && Array.isArray(entrant.cards) && entrant.cards.length === 40 && entrant.cards.every(safeKey)
          && own(entrant, 'guide') && own(entrant, 'provenance') && Array.isArray(entrant.substitutions), 'Invalid entrant snapshot');
      }
      if (match.ticketId !== null) {
        const ticket = casino.tickets[match.ticketId];
        require(ticket?.matchId === match.id && ticket.dayKey === key
          && match.status === (ticket.status === 'pending' ? 'ticketed' : ticket.status), 'Invalid match ticket link');
      } else require(['open', 'watched'].includes(match.status), 'Missing match ticket');
    }
    totals[key] = { betTicketsUsed: 0, blackjackHandsUsed: 0, stakeDebited: 0,
      grossLoss: 0, positiveProfit: 0, lossReserved: 0, profitReserved: 0 };
  }
  for (const kind of ['bet', 'blackjack']) {
    const sessions = kind === 'bet' ? casino.tickets : casino.blackjackHands;
    for (const [id, session] of Object.entries(sessions)) {
      require(safeKey(id) && !sessionIds.has(id) && record(session) && session.id === id && own(totals, session.dayKey)
        && uint32(session.seed) && iso(session.createdAt) && integer(session.grossReturn)
        && integer(session.lossReserved) && integer(session.profitReserved), 'Invalid paid session');
      sessionIds.add(id);
      const pending = kind === 'bet' ? session.status === 'pending' : session.status === 'active';
      const stake = kind === 'bet' ? session.stake : session.totalStake;
      require(stakeOK(stake) && (pending ? session.settledAt === null && session.grossReturn === 0
        : iso(session.settledAt) && session.settledAt >= session.createdAt), 'Invalid session accounting');
      if (kind === 'bet') {
        require(['pending', 'settled', 'void'].includes(session.status) && safeKey(session.matchId)
          && [0, 1].includes(session.side) && integer(session.oddsHundredths) && session.oddsHundredths >= 100
          && text(session.specHash) && Array.isArray(session.publicLog)
          && (session.replayDigest === null || text(session.replayDigest)), 'Invalid ticket');
        if (session.result !== null) require(record(session.result) && (session.result.winner === null || [0, 1].includes(session.result.winner))
          && integer(session.result.turns) && integer(session.result.actions) && typeof session.result.capped === 'boolean'
          && (session.result.reason === null || typeof session.result.reason === 'string'), 'Invalid ticket result');
        const payout = Number(BigInt(stake) * BigInt(session.oddsHundredths) / 100n);
        require(integer(payout) && (pending ? session.profitReserved >= payout - stake
          : session.status === 'void' ? session.grossReturn === stake : [0, stake, payout].includes(session.grossReturn)), 'Invalid ticket liability or return');
      } else {
        require(integer(session.ordinal) && session.ordinal < casino.nextHandOrdinal && !ordinals.has(session.ordinal)
          && session.ruleVersion === CONFIG.ruleVersion && stakeOK(session.initialStake)
          && [session.initialStake, session.initialStake * 2].includes(stake) && stake <= C.roundExposure
          && integer(session.preRoundCurrency) && stake <= stakeCeiling(session.preRoundCurrency)
          && session.preRoundCurrency - stake >= C.reserve, 'Invalid hand exposure or ordinal');
        ordinals.add(session.ordinal);
        const slots = list => Array.isArray(list) && list.every(n => integer(n) && n < 52);
        require(slots(session.shoe) && session.shoe.length === 52 && new Set(session.shoe).size === 52
          && integer(session.cursor) && session.cursor >= 4 && session.cursor <= 52
          && slots(session.player) && session.player.length >= 2 && slots(session.dealer) && session.dealer.length >= 2
          && typeof session.dealerRevealed === 'boolean' && Array.isArray(session.actions)
          && integer(session.actionIndex) && session.actionIndex === session.actions.length, 'Invalid hand shoe, cursor or actions');
        const dealt = [...session.player, ...session.dealer];
        require(dealt.length === session.cursor && new Set(dealt).size === dealt.length
          && dealt.every(slot => session.shoe.slice(0, session.cursor).includes(slot))
          && session.player[0] === session.shoe[0] && session.dealer[0] === session.shoe[1]
          && session.player[1] === session.shoe[2] && session.dealer[1] === session.shoe[3], 'Invalid dealt slots');
        require(['active', 'win', 'loss', 'push', 'natural'].includes(session.status)
          && session.phase === (pending ? 'player' : 'settled'), 'Invalid hand phase');
        if (pending) require(session.profitReserved >= (stake === session.initialStake ? stake * 3 / 2 : stake), 'Insufficient hand profit liability');
        if (!pending) require(session.grossReturn === ({ loss: 0, push: stake, win: stake * 2,
          natural: session.initialStake * 5 / 2 })[session.status]
          && (session.status !== 'natural' || stake === session.initialStake && session.player.length === 2), 'Invalid hand return');
      }
      require(pending ? session.lossReserved === stake : session.lossReserved === 0 && session.profitReserved === 0, 'Invalid reserved liability');
      if (pending) active.push({ kind, id, dayKey: session.dayKey });
      const total = totals[session.dayKey];
      total[kind === 'bet' ? 'betTicketsUsed' : 'blackjackHandsUsed']++;
      total.stakeDebited += stake;
      total.lossReserved += session.lossReserved;
      total.profitReserved += session.profitReserved;
      if (!pending) {
        total.grossLoss += Math.max(0, stake - session.grossReturn);
        total.positiveProfit += Math.max(0, session.grossReturn - stake);
      }
    }
  }
  for (const [key, total] of Object.entries(totals)) {
    require(Object.entries(total).every(([name, value]) => integer(value) && casino.days[key][name] === value), 'Day totals do not match sessions');
  }
  require(active.length <= 1 && (active.length === 0 ? casino.activeSession === null
    : record(casino.activeSession) && ['kind', 'id', 'dayKey'].every(key => casino.activeSession[key] === active[0][key])
      && casino.activeSession.dayKey === casino.latestDayKey), 'Invalid active session or multiple active sessions');
  for (const [key, receipt] of Object.entries(receipts)) {
    if (key.startsWith('casino:')) require(safeId(key.slice(7)) && record(receipt)
      && text(receipt.signature) && own(receipt, 'response'), 'Invalid receipt');
  }
}

export function createCasino({ store, registry, clock = () => new Date(), random = randomUnit, dayZone } = {}) {
  require(store?.getProfile && store?.updateProfile && registry?.resolve && registry?.canonicalize, 'A profile store and card registry are required');
  require(typeof clock === 'function' && typeof random === 'function', 'Invalid clock or random source');
  const initialZone = dayZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
  zoneFormatter(initialZone);

  function profileFor(id) {
    const profile = store.getProfile(id);
    require(profile, 'Profile not found');
    return profile;
  }

  function clockValue() {
    const now = clock();
    require(now instanceof Date && Number.isFinite(now.getTime()) && iso(now.toISOString()), 'Clock must return a valid Date');
    return now.toISOString();
  }

  function prepare(profile, now) {
    let changed = false;
    if (!own(profile, 'casino')) {
      const root = random();
      require(Number.isFinite(root) && root >= 0 && root < 1, 'Random source must return a number in [0,1)');
      const key = dateKey(new Date(now), initialZone);
      profile.casino = { version: 1, rootSeed: Math.floor(root * 4294967296), dayZone: initialZone,
        latestDayKey: key, nextHandOrdinal: 0, activeSession: null,
        days: { [key]: newDay(profile, now) }, tickets: {}, blackjackHands: {} };
      changed = true;
    }
    const casino = profile.casino;
    let day = casino.days[casino.latestDayKey];
    if (day.cooldownUntil !== null && now >= day.cooldownUntil) {
      day.cooldownUntil = null;
      day.lossStreak = 0;
      changed = true;
    }
    const key = dateKey(new Date(now), casino.dayZone);
    if (key > casino.latestDayKey && casino.activeSession === null) {
      casino.days[key] = newDay(profile, now, day);
      casino.latestDayKey = key;
      day = casino.days[key];
      changed = true;
    }
    return { day, changed };
  }

  function view(profile, now) {
    const casino = profile.casino, day = casino.days[casino.latestDayKey];
    return { dayKey: casino.latestDayKey, dayZone: casino.dayZone, era: day.era, boardVersion: day.boardVersion,
      currency: profile.currency, openingCurrency: day.openingCurrency,
      stakeMax: stakeCeiling(profile.currency), reserve: C.reserve, budgets: allowance(day),
      lossStreak: day.lossStreak, cooldownUntil: day.cooldownUntil,
      cooldownRemainingMs: day.cooldownUntil === null ? 0 : Math.max(0, Date.parse(day.cooldownUntil) - Date.parse(now)),
      activeSession: casino.activeSession ? { kind: casino.activeSession.kind, id: casino.activeSession.id, dayKey: casino.activeSession.dayKey } : null,
      blackjackUnlocked: profile.selectedYear >= CONFIG.shoe.unlockYear };
  }

  function transact(profileId, { requestId, op, fields = {}, ruleVersion = CONFIG.ruleVersion, expectedRevision } = {}, operation) {
    require(safeId(requestId), 'A request ID of at most 96 safe characters is required');
    require(safeId(op) && record(fields) && text(ruleVersion), 'Invalid operation, fields or version');
    const signature = canonical({ op, fields, ruleVersion });
    const key = 'casino:' + requestId;
    const replay = profile => {
      const receipt = profile.receipts[key];
      require(receipt.signature === signature, 'Request ID belongs to a different transaction');
      return copy(receipt.response);
    };
    const current = profileFor(profileId);
    if (own(current.receipts, key)) return replay(current);
    require(typeof operation === 'function', 'A synchronous operation is required');
    let response;
    store.updateProfile(profileId, draft => {
      if (own(draft.receipts, key)) { response = replay(draft); return; }
      const now = clockValue();
      const { day } = prepare(draft, now);
      const casino = draft.casino;
      const dayKey = casino.latestDayKey;
      let currency = draft.currency;
      let live = true;
      const guard = () => require(live, 'Transaction context has expired');
      const seed = (label, ordinal = 0, version = CONFIG.ruleVersion) => {
        guard(); return namespace(casino.rootSeed, dayKey, label, ordinal, version);
      };
      const find = id => {
        guard();
        const active = casino.activeSession;
        require(active && active.id === id, 'Session is not active or already settled');
        return { kind: active.kind, session: (active.kind === 'bet' ? casino.tickets : casino.blackjackHands)[id] };
      };
      function reserve(stake, profit, debit, oldLoss = 0, oldProfit = 0) {
        require(integer(profit) && integer(debit), 'Invalid liability or debit');
        require(currency - debit >= C.reserve, 'Debit would leave less than the 100 G reserve');
        require(day.stakeDebited + debit <= C.dailyTurnover, 'Daily turnover exhausted');
        require(day.grossLoss + day.lossReserved - oldLoss + stake <= day.lossBudget, 'Daily loss liability exceeds allowance');
        require(day.positiveProfit + day.profitReserved - oldProfit + profit <= C.dailyProfit, 'Daily profit liability exceeds allowance');
        require(integer(currency - debit + stake + profit), 'Possible payout would overflow currency');
        day.lossReserved += stake - oldLoss;
        day.profitReserved += profit - oldProfit;
        day.stakeDebited += debit;
        currency -= debit;
        draft.currency = currency;
      }
      const ctx = Object.freeze({
        now, dayKey, subSeed: seed,
        allowance(value = day) { guard(); return allowance(value); },
        openPaid({ kind, id = `${kind}:${requestId}`, stake, maxProfit, details = {} }) {
          guard();
          require(['bet', 'blackjack'].includes(kind) && safeKey(id) && record(details), 'Invalid paid session');
          require(casino.activeSession === null, 'Another paid session is active');
          require(day.cooldownUntil === null, 'Paid play is on cool-down');
          require(stakeOK(stake) && stake <= stakeCeiling(currency), 'Stake must be 10-50 G in 10 G steps and at most 5% of purse');
          const sessions = kind === 'bet' ? casino.tickets : casino.blackjackHands;
          require(!own(casino.tickets, id) && !own(casino.blackjackHands, id), 'Session ID already used');
          const counter = kind === 'bet' ? 'betTicketsUsed' : 'blackjackHandsUsed';
          require(day[counter] < (kind === 'bet' ? C.betTickets : C.blackjackHands), 'Daily session count exhausted');
          if (kind === 'blackjack') {
            require(draft.selectedYear >= CONFIG.shoe.unlockYear, 'Blackjack unlocks in 2003');
            require(integer(maxProfit) && maxProfit >= stake * 3 / 2, 'Reserve the full natural profit');
            require(integer(casino.nextHandOrdinal + 1), 'Hand ordinal overflow');
          }
          const preRoundCurrency = currency;
          reserve(stake, maxProfit, stake);
          const session = { ...copy(details), id, dayKey, createdAt: now, settledAt: null,
            lossReserved: stake, profitReserved: maxProfit, grossReturn: 0 };
          if (kind === 'bet') Object.assign(session, { stake, status: 'pending', result: null, publicLog: [], replayDigest: null });
          else {
            const ordinal = casino.nextHandOrdinal++;
            Object.assign(session, { ordinal, ruleVersion: CONFIG.ruleVersion, seed: seed('blackjack', ordinal),
              initialStake: stake, totalStake: stake, preRoundCurrency, phase: 'player', status: 'active',
              dealerRevealed: false, actionIndex: 0, actions: [] });
          }
          sessions[id] = session;
          day[counter]++;
          casino.activeSession = { kind, id, dayKey };
          return session;
        },
        increasePaid(id, { additionalStake, maxProfit }) {
          const { kind, session } = find(id);
          require(kind === 'blackjack' && session.totalStake === session.initialStake
            && additionalStake === session.initialStake, 'Only one matching blackjack Double is allowed');
          const total = session.totalStake + additionalStake;
          require(stakeOK(additionalStake) && total <= C.roundExposure && total <= stakeCeiling(session.preRoundCurrency), 'Double exceeds round exposure or 5% pre-round purse');
          require(integer(maxProfit) && maxProfit >= total, 'Reserve the full Double profit');
          reserve(total, maxProfit, additionalStake, session.lossReserved, session.profitReserved);
          session.totalStake = total;
          session.lossReserved = total;
          session.profitReserved = maxProfit;
          return session;
        },
        settlePaid(id, grossReturn, { status } = {}) {
          const { kind, session } = find(id);
          const stake = kind === 'bet' ? session.stake : session.totalStake;
          require(integer(grossReturn) && integer(currency + grossReturn), 'Invalid or overflowing gross return');
          const loss = Math.max(0, stake - grossReturn), profit = Math.max(0, grossReturn - stake);
          require(loss <= session.lossReserved && profit <= session.profitReserved, 'Return exceeds reserved liability');
          const terminal = status ?? (kind === 'bet' ? 'settled' : loss ? 'loss' : profit ? 'win' : 'push');
          require(kind === 'bet' ? ['settled', 'void'].includes(terminal) && (terminal !== 'void' || grossReturn === stake)
            : ['win', 'loss', 'push', 'natural'].includes(terminal), 'Invalid terminal status');
          day.lossReserved -= session.lossReserved;
          day.profitReserved -= session.profitReserved;
          day.grossLoss += loss;
          day.positiveProfit += profit;
          session.lossReserved = 0;
          session.profitReserved = 0;
          session.grossReturn = grossReturn;
          session.status = terminal;
          session.settledAt = [now, session.createdAt, day.createdAt,
            ...Object.values(casino.tickets).map(s => s.settledAt || s.createdAt),
            ...Object.values(casino.blackjackHands).map(s => s.settledAt || s.createdAt)].sort().at(-1);
          if (kind === 'blackjack') session.phase = 'settled';
          currency += grossReturn;
          draft.currency = currency;
          casino.activeSession = null;
          if (profit > 0) day.lossStreak = 0;
          if (loss > 0 && ++day.lossStreak === C.consecutiveLosses) {
            day.cooldownUntil = new Date(Date.parse(session.settledAt) + C.cooldownMs).toISOString();
          }
          return { id, kind, dayKey: session.dayKey, stake, grossReturn, profit: grossReturn - stake, status: terminal, currency };
        },
        recordTrade({ givenCopies, takenCopies = 1, takenSingleValue }) {
          guard();
          require(integer(givenCopies) && givenCopies > 0 && takenCopies === 1
            && integer(takenSingleValue) && takenSingleValue > 0, 'Invalid trade quantities');
          require(day.tradesUsed + 1 <= C.trades && day.givenCopies + givenCopies <= C.givenCopies
            && day.takenCopies + takenCopies <= C.takenCopies && day.takenSingleValue + takenSingleValue <= C.takenSingleValue, 'Daily trade allowance exhausted');
          day.tradesUsed++;
          day.givenCopies += givenCopies;
          day.takenCopies += takenCopies;
          day.takenSingleValue += takenSingleValue;
          return allowance(day);
        }
      });
      try {
        response = operation(draft, day, ctx);
        canonical(response);
        require(draft.currency === currency, 'Currency may only change through paid hooks');
        const logs = Object.values(casino.tickets).filter(ticket => Array.isArray(ticket.publicLog) && ticket.publicLog.length)
          .sort((a, b) => (a.settledAt || a.createdAt).localeCompare(b.settledAt || b.createdAt) || a.id.localeCompare(b.id));
        for (const ticket of logs.slice(0, Math.max(0, logs.length - 30))) ticket.publicLog = [];
        validateCasino(draft.casino, registry, draft.receipts);
        response = copy(response);
        draft.receipts[key] = { signature, response: copy(response) };
      } finally { live = false; }
    }, { expectedRevision: expectedRevision ?? current.revision });
    return copy(response);
  }

  return Object.freeze({
    transact,
    openDay(profileId, { requestId } = {}) {
      return transact(profileId, { requestId, op: 'openDay' }, (draft, day, ctx) => view(draft, ctx.now));
    },
    status(profileId) {
      let profile = profileFor(profileId);
      const now = clockValue();
      // Inspect a copy first; entropy is used only inside the atomic update.
      const casino = profile.casino;
      const needsUpdate = !casino || !casino.activeSession && dateKey(new Date(now), casino.dayZone) > casino.latestDayKey
        || casino.days[casino.latestDayKey].cooldownUntil !== null && now >= casino.days[casino.latestDayKey].cooldownUntil;
      if (needsUpdate) profile = store.updateProfile(profileId, draft => { prepare(draft, now); }, { expectedRevision: profile.revision });
      return view(profile, now);
    }
  });
}
