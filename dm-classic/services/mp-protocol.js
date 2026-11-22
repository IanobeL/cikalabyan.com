// Shared multiplayer protocol contract for Phase 2 Global Lobby + authoritative PvP rooms.
// Pure ES module (no DOM) so browser clients and a future Cloudflare Worker / Node server share it.

export const MP_PROTOCOL_VERSION = 1;

export const LOBBY_MSG = Object.freeze({
  JOIN: 'lobby.join',
  LIST: 'lobby.list',
  STATUS: 'lobby.status',
  CHALLENGE: 'lobby.challenge',
  ACCEPT: 'lobby.accept',
  DECLINE: 'lobby.decline',
  START: 'lobby.start',
  ERROR: 'lobby.error'
});

export const MATCH_MSG = Object.freeze({
  STATE: 'match.state',
  ACTION: 'match.action',
  SURRENDER: 'match.surrender',
  PRESENCE: 'match.presence',
  CLOCK: 'match.clock',
  RECONNECT: 'match.reconnect',
  ERROR: 'match.error'
});

export const PRESENCE = Object.freeze({
  ONLINE: 'online',
  THINKING: 'thinking',
  RECONNECTING: 'reconnecting',
  DISCONNECTED: 'disconnected'
});

/**
 * Package a saved local deck into a 40-card canonical payload ready for Global Lobby challenges.
 */
export function serializeDeckForLobby(deck, cardRegistry = null) {
  if (!deck || typeof deck !== 'object') throw new Error('A deck object is required.');
  const counts = deck.cards || deck.counts;
  if (!counts || typeof counts !== 'object') throw new Error('Deck must contain a card count map.');
  const cards = [];
  for (const [rawCode, qty] of Object.entries(counts)) {
    if (!Number.isSafeInteger(qty) || qty < 0 || qty > 4) throw new Error('Invalid card copy count for ' + rawCode);
    const code = cardRegistry?.canonicalize(rawCode) || rawCode;
    const id = cardRegistry ? cardRegistry.resolve(code)?.id : code;
    if (!id) throw new Error('Unknown card code: ' + rawCode);
    for (let i = 0; i < qty; i++) cards.push(id);
  }
  if (cards.length !== 40) throw new Error('Multiplayer deck must contain exactly 40 cards.');
  return {
    name: String(deck.name || 'Deck').slice(0, 80),
    year: Number.isInteger(deck.year) ? deck.year : 2009,
    cards
  };
}

/** Validate an incoming or outgoing protocol message envelope. */
export function validateProtocolMessage(msg) {
  if (!msg || typeof msg !== 'object' || Array.isArray(msg)) {
    return { ok: false, reason: 'Message must be a plain object.' };
  }
  if (typeof msg.type !== 'string' || !msg.type) {
    return { ok: false, reason: 'Message requires a string type.' };
  }
  if (msg.v !== undefined && msg.v !== MP_PROTOCOL_VERSION) {
    return { ok: false, reason: `Unsupported protocol version ${msg.v}.` };
  }
  if (msg.type === MATCH_MSG.ACTION) {
    if (typeof msg.matchId !== 'string' || !msg.matchId) return { ok: false, reason: 'match.action requires matchId.' };
    if (!Number.isSafeInteger(msg.expectedStep) || msg.expectedStep < 0) return { ok: false, reason: 'match.action requires expectedStep.' };
    if (!msg.action || typeof msg.action !== 'object' || typeof msg.action.type !== 'string') {
      return { ok: false, reason: 'match.action requires an action object.' };
    }
  }
  if (msg.type === LOBBY_MSG.JOIN) {
    if (typeof msg.playerId !== 'string' || !msg.playerId) return { ok: false, reason: 'lobby.join requires playerId.' };
    if (typeof msg.name !== 'string' || !msg.name.trim()) return { ok: false, reason: 'lobby.join requires name.' };
    if (typeof msg.dataVersion !== 'string' || !msg.dataVersion) return { ok: false, reason: 'lobby.join requires dataVersion.' };
  }
  return { ok: true };
}
