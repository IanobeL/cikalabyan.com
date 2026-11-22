// Durable match orchestration. The engine remains pure; one profile transaction
// saves each accepted decision together with its result and any earned reward.
import * as E from '../engine/index.js';
import { think, PERSONALITIES } from '../ai/index.js';

export const MATCH_VERSION = 1;
export const MATCH_REWARDS = Object.freeze({ win: 600, loss: 0, surrender: 0 });
const copy = (value) => JSON.parse(JSON.stringify(value));
const now = () => new Date().toISOString();

function fail(message, code = 'INVALID_MATCH') {
  const error = new Error(message);
  error.code = code;
  throw error;
}

function profileOf(store, profileId) {
  const profile = store.getProfile(profileId);
  if (!profile) fail('Profile does not exist.', 'PROFILE_NOT_FOUND');
  return profile;
}

/** Full durable record, for storage/controllers only. Never pass this to AI. */
export function getMatch(store, profileId, matchId) {
  const match = profileOf(store, profileId).matches?.[matchId];
  if (!match) fail('Saved match does not exist.', 'MATCH_NOT_FOUND');
  return copy(match);
}

function usable(match) {
  if (match.version !== MATCH_VERSION || match.state?.v !== 2) {
    fail('This saved match uses a different engine version. Keep its save and start a new match.', 'MATCH_VERSION_MISMATCH');
  }
  try { E.getRegistry(match.state); }
  catch {
    fail('This match requires card data ' + match.state.dataVersion + '. Load that data before resuming; its save has not been changed.', 'CARD_DATA_MISMATCH');
  }
}

function expandDeck(deck, cardRegistry) {
  const source = deck?.counts || deck?.cards || deck;
  let list;
  if (Array.isArray(source)) list = source.slice();
  else if (source && typeof source === 'object') {
    list = [];
    for (const [code, n] of Object.entries(source)) {
      if (!Number.isSafeInteger(n) || n < 0 || n > 40) fail('Invalid card count for ' + code + '.');
      list.push(...Array(n).fill(code));
    }
  } else fail('A deck of card codes is required.');
  const codes = list.map((code) => {
    if (typeof code !== 'string' || !code) fail('Card codes must be nonempty strings.');
    const canonical = cardRegistry ? cardRegistry.canonicalize(code) : code;
    if (!canonical) fail('Unknown card code: ' + code, 'UNKNOWN_CARD_CODE');
    return canonical;
  });
  const counts = {};
  for (const code of codes) counts[code] = (counts[code] || 0) + 1;
  if (codes.length !== 40) fail('Ready to play requires exactly 40 cards.');
  if (Object.values(counts).some((n) => n > 4)) fail('Ready to play allows at most four copies of a card.');
  const ids = codes.map((code) => {
    const id = cardRegistry ? cardRegistry.resolve(code)?.id : code;
    if (!id) fail('Card code ' + code + ' is not available in the current catalog.', 'UNKNOWN_CARD_CODE');
    return id;
  });
  return { codes, ids };
}

function checkAvailability(profile, player, opponent, options, engineRegistry) {
  const cardRegistry = options.cardRegistry;
  const byId = new Map((options.definitions || []).map((card) => [card.id, card]));
  const inventory = {};
  for (const [code, count] of Object.entries(profile.inventory || {})) {
    const canonical = cardRegistry?.canonicalize(code) || code;
    inventory[canonical] = (inventory[canonical] || 0) + count;
  }
  for (const code of player.codes) {
    if (!(inventory[code] > 0)) fail('Your collection does not contain enough copies of ' + code + '.', 'CARD_NOT_OWNED');
    inventory[code]--;
  }
  const ids = [...player.ids, ...opponent.ids];
  for (const [i, code] of [...player.codes, ...opponent.codes].entries()) {
    const id = ids[i];
    const raw = cardRegistry?.resolve(code) || byId.get(id);
    const def = engineRegistry.defs[id];
    if (!raw || !def) fail('Card code ' + code + ' is not available in the current catalog.', 'UNKNOWN_CARD_CODE');
    const years = (raw.printings || []).map((p) => Number(String(p.date || '').slice(0, 4)))
      .filter((year) => Number.isInteger(year) && year >= 2002);
    if (!years.length || Math.min(...years) > profile.selectedYear) {
      fail('Card ' + code + ' has no verified printing by the selected year.', 'CARD_OUTSIDE_YEAR');
    }
    if (!raw.parse?.full || def.unsupported.length || def.evoError) {
      fail('Deck size is valid, but ' + code + ' has incomplete engine effects and cannot enter a match yet.', 'ENGINE_SUPPORT_INCOMPLETE');
    }
  }
}

function guidePersonality(context, guide) {
  const plan = guide?.ai;
  if (!plan) return context.personality || 'champion';
  const chosen = plan.personality || context.personality || 'champion';
  const base = typeof chosen === 'string'
    ? PERSONALITIES.find((p) => p.id === chosen) : chosen;
  if (!base) fail('Unknown guide AI personality: ' + chosen);
  const result = copy(base);
  result.id = result.id || 'deck-guide';
  if (plan.taste) {
    result.taste = {
      labels: [...new Set([...(base.taste?.labels || []), ...(plan.taste.labels || [])])],
      civs: [...new Set([...(base.taste?.civs || []), ...(plan.taste.civs || [])])]
    };
  }
  if (Number.isFinite(plan.risk)) result.risk = Math.max(-1, Math.min(1, plan.risk));
  if (plan.weights) {
    result.weights = { ...base.weights };
    for (const [key, n] of Object.entries(plan.weights)) if (Number.isFinite(n)) result.weights[key] = n;
  }
  return result;
}

function applyReward(profile, match) {
  if (match.summary || match.status === 'active' || match.reward.claimed) return;
  const amount = match.status === 'surrendered' ? MATCH_REWARDS.surrender
    : match.state.winner === match.playerIndex ? MATCH_REWARDS.win : MATCH_REWARDS.loss;
  if (!Number.isSafeInteger(profile.currency) || profile.currency < 0) fail('Profile currency is invalid.');
  if (!Number.isSafeInteger(profile.currency + amount)) fail('Profile currency is outside the supported range.');
  profile.currency += amount;
  match.reward = { amount, claimed: true, claimedAt: now() };
}

/**
 * playerDeck/opponentDeck: arrays of permanent codes, count maps, or {counts}.
 * Pass engineRegistry (loadRegistry result); cardRegistry resolves permanent
 * aliases to current engine definitions. A saved deck can instead use deckId.
 */
export function startMatch(store, profileId, options = {}) {
  const profile = profileOf(store, profileId);
  const engineRegistry = options.engineRegistry || options.registry;
  if (!engineRegistry?.defs) fail('Load the engine card registry before starting a match.');
  const deck = options.playerDeck || (Array.isArray(profile.decks)
    ? profile.decks.find((d) => d.id === options.deckId) : profile.decks?.[options.deckId]);
  const player = expandDeck(deck, options.cardRegistry);
  const opponent = expandDeck(options.opponentDeck, options.cardRegistry);
  checkAvailability(profile, player, opponent, options, engineRegistry);
  const playerIndex = options.playerIndex === 1 ? 1 : 0;
  const decks = playerIndex === 0 ? [player.ids, opponent.ids] : [opponent.ids, player.ids];
  const state = E.createGame({
    registry: engineRegistry, decks, seed: options.seed ?? 1,
    ...(options.firstPlayer === undefined ? {} : { firstPlayer: options.firstPlayer })
  });
  const warnings = [];
  for (const id of new Set(decks.flat())) {
    const def = engineRegistry.defs[id];
    if (def.unsupported.length || def.parse?.full === false) warnings.push(id);
  }
  const context = options.aiContext || {};
  const id = options.id || globalThis.crypto.randomUUID();
  if (typeof id !== 'string' || !id || ['__proto__', 'constructor', 'prototype'].includes(id)) fail('Invalid match ID.');
  const match = {
    id, version: MATCH_VERSION, state, playerIndex, status: 'active', step: 0,
    createdAt: now(), updatedAt: now(), deckId: options.deckId || null,
    deckNames: { player: deck?.name || profile.decks.find((d) => d.id === options.deckId)?.name || null, opponent: options.opponentDeckName || options.opponentDeck?.name || null },
    selectedYear: profile.selectedYear ?? profile.year ?? null,
    deckCodes: playerIndex === 0 ? [player.codes, opponent.codes] : [opponent.codes, player.codes],
    aiContext: {
      me: 1 - playerIndex, myDeckList: opponent.ids, oppDeckList: player.ids,
      rank: context.rank || 'regular', personality: guidePersonality(context, options.opponentGuide),
      // AI sampling must not receive the actual deck-shuffle seed.
      seed: context.seed ?? 'classic-ai'
    },
    guide: copy(options.playerGuide || deck?.guide || null),
    opponentGuide: copy(options.opponentGuide || null),
    coverageWarnings: warnings, events: [], reward: { amount: 0, claimed: false }
  };
  store.updateProfile(profileId, (draft) => {
    draft.matches ||= {};
    if (Object.hasOwn(draft.matches, id)) fail('That match ID is already saved.', 'MATCH_EXISTS');
    draft.matches[id] = match;
  }, { expectedRevision: profile.revision });
  return { ok: true, ...humanView(store, profileId, id) };
}

/** Public human view. Pending choices use engine enumeration, not a UI whitelist. */
export function humanView(store, profileId, matchId, { nameOf } = {}) {
  const match = getMatch(store, profileId, matchId);
  return viewOf(match, nameOf);
}

function viewOf(match, nameOf) {
  if (match.summary) return {
    id: match.id, summary: true, state: copy(match.state), playerIndex: match.playerIndex, status: match.status,
    step: match.step, isHumanTurn: false, legalActions: [], events: [],
    reward: copy(match.reward), guide: copy(match.guide), coverageWarnings: match.coverageWarnings.slice()
  };
  usable(match);
  const state = E.observe(match.state, match.playerIndex);
  const actions = match.status === 'active' && E.actor(state) === match.playerIndex
    ? E.legalActions(state) : [];
  if (state.looking?.p !== match.playerIndex) state.looking = null;
  if (state.pending && state.pending.player !== match.playerIndex) {
    // A private search's filtered option slots/counts are information too.
    // The display needs the chooser and prompt, never the opponent's resolver
    // internals. Keep the full observed actor state only in getAIRequest.
    state.pending = {
      kind: state.pending.kind, player: state.pending.player,
      prompt: { key: state.pending.prompt.key, params: {} },
      options: [], min: 0, max: 0, optional: false, task: { t: 'hidden' }
    };
    state.queue = [];
    state.scratch = null;
  }
  return {
    id: match.id, state, playerIndex: match.playerIndex, status: match.status,
    step: match.step, isHumanTurn: match.status === 'active' && E.actor(state) === match.playerIndex,
    legalActions: actions.map((action) => ({ action, label: E.describeAction(state, action, nameOf) })),
    events: E.redactEvents(match.events || [], match.playerIndex, match.state),
    reward: copy(match.reward), guide: copy(match.guide),
    coverageWarnings: match.coverageWarnings.slice()
  };
}

export function resumeMatch(store, profileId, matchId, options) {
  return humanView(store, profileId, matchId, options);
}

function rejected(store, profileId, matchId, reason) {
  return { ok: false, reason, ...humanView(store, profileId, matchId) };
}

function saveAction(store, profileId, matchId, action, who, expectedStep) {
  const match = getMatch(store, profileId, matchId);
  if (match.status !== 'active') return rejected(store, profileId, matchId, 'The match is over.');
  usable(match);
  if (expectedStep !== undefined && expectedStep !== match.step) return rejected(store, profileId, matchId, 'This decision is stale; reload the match.');
  if (E.actor(match.state) !== who) return rejected(store, profileId, matchId, 'It is not that player’s decision.');
  if (action?.player !== undefined && action.player !== who) return rejected(store, profileId, matchId, 'The action names the wrong player.');
  const result = E.act(match.state, { ...action, player: who });
  if (!result.ok) return rejected(store, profileId, matchId, result.reason);
  const problems = E.checkInvariants(result.state);
  if (problems.length) fail('The engine produced an invalid state: ' + problems.join('; '), 'ENGINE_INVARIANT');
  let finalView;
  store.updateProfile(profileId, (draft) => {
    const current = draft.matches?.[matchId];
    if (!current || current.step !== match.step || current.status !== 'active') fail('The match changed before this decision could be saved.', 'STALE_MATCH');
    current.state = result.state;
    current.events = result.events;
    current.step++;
    current.updatedAt = now();
    if (result.state.winner !== null) current.status = 'finished';
    applyReward(draft, current);
    if (current.status !== 'active') finalView = viewOf(current);
  });
  // Keep the last board/events only in the response for the existing final animation.
  return { ok: true, ...(finalView || humanView(store, profileId, matchId)) };
}

export function dispatchMatch(store, profileId, matchId, action, { expectedStep } = {}) {
  const match = getMatch(store, profileId, matchId);
  return saveAction(store, profileId, matchId, action, match.playerIndex, expectedStep);
}

/** Safe worker input: observed information only; never the saved true state. */
export function getAIRequest(store, profileId, matchId) {
  const match = getMatch(store, profileId, matchId);
  if (match.status !== 'active') return null;
  usable(match);
  if (match.status !== 'active' || E.actor(match.state) === match.playerIndex) return null;
  return {
    view: E.observe(match.state, 1 - match.playerIndex),
    ctx: { ...copy(match.aiContext), seed: String(match.aiContext.seed) + ':' + match.step },
    step: match.step, matchId
  };
}

export function applyAIAction(store, profileId, matchId, action, { expectedStep } = {}) {
  if (!Number.isSafeInteger(expectedStep)) return rejected(store, profileId, matchId, 'AI decisions require their original step number.');
  const match = getMatch(store, profileId, matchId);
  return saveAction(store, profileId, matchId, action, 1 - match.playerIndex, expectedStep);
}

/** Node/small-game convenience. Browsers should use getAIRequest + a Worker. */
export function stepAI(store, profileId, matchId, { thinkFn = think } = {}) {
  const request = getAIRequest(store, profileId, matchId);
  if (!request) return rejected(store, profileId, matchId, 'The AI has no decision to make.');
  const action = thinkFn(request.view, request.ctx);
  return applyAIAction(store, profileId, matchId, action, { expectedStep: request.step });
}

export function surrenderMatch(store, profileId, matchId, { expectedStep } = {}) {
  const match = getMatch(store, profileId, matchId);
  if (match.status !== 'active') return rejected(store, profileId, matchId, 'The match is over.');
  usable(match);
  if (expectedStep !== undefined && expectedStep !== match.step) return rejected(store, profileId, matchId, 'This decision is stale; reload the match.');
  let finalView;
  store.updateProfile(profileId, (draft) => {
    const current = draft.matches?.[matchId];
    if (!current || current.step !== match.step || current.status !== 'active') fail('The match changed before surrender.', 'STALE_MATCH');
    current.status = 'surrendered';
    current.state.winner = 1 - current.playerIndex;
    current.state.reason = 'surrender';
    current.state.phase = 'over';
    current.state.pending = null;
    current.state.queue = [];
    current.state.attack = null;
    current.step++;
    current.updatedAt = now();
    current.events = [{ t: 'surrender', p: current.playerIndex }];
    applyReward(draft, current);
    finalView = viewOf(current);
  });
  return { ok: true, ...finalView };
}

/** Recovery/idempotent acknowledgement; normal winning actions already pay. */
export function claimMatchReward(store, profileId, matchId) {
  const match = getMatch(store, profileId, matchId);
  if (match.summary) return humanView(store, profileId, matchId);
  usable(match);
  if (match.status !== 'active' && !match.reward.claimed) {
    store.updateProfile(profileId, (draft) => applyReward(draft, draft.matches[matchId]));
  }
  return humanView(store, profileId, matchId);
}
