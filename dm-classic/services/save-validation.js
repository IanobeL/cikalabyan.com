import SNAPSHOT from '../data/card-codes.json' with { type: 'json' };

const knownCodes = new Set(SNAPSHOT.cards.flatMap((c) => [c.code, ...c.ids, ...c.printings]));
const record = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const integer = (value) => Number.isSafeInteger(value) && value >= 0;
function requireField(ok, path, expected) {
  if (!ok) throw new Error(path + ': ' + expected);
}

export function validatePacks(profile, registry, path) {
  profile.unopened.forEach((pack, index) => {
    const at = `${path}.unopened[${index}]`;
    requireField(record(pack), at, 'expected a pack object');
    requireField(typeof pack.productId === 'string', at + '.productId', 'expected a product ID string');
    requireField(Array.isArray(pack.codes), at + '.codes', 'expected card codes');
    pack.codes.forEach((code, i) => requireField(typeof code === 'string'
      && (registry ? registry.canonicalize(code) : knownCodes.has(code)), `${at}.codes[${i}]`, 'unknown card code'));
    requireField(integer(pack.revealed) && pack.revealed <= pack.codes.length, at + '.revealed', 'expected 0 through codes.length');
  });
}

export function validateMatches(profile, path) {
  for (const [id, match] of Object.entries(profile.matches)) {
    const at = `${path}.matches.${id}`;
    requireField(record(match), at, 'expected a match object');
    requireField(['active', 'finished', 'surrendered'].includes(match.status), at + '.status', 'unknown match status');
    requireField(record(match.state), at + '.state', 'expected a state object');
    if (match.status === 'active') {
      requireField(!match.summary, at + '.summary', 'an active match cannot be a summary');
      continue;
    }
    requireField(match.playerIndex === 0 || match.playerIndex === 1, at + '.playerIndex', 'expected player 0 or 1');
    requireField([0, 1, 'draw'].includes(match.state.winner), at + '.state.winner', 'expected winner 0, 1 or draw');
    requireField(integer(match.state.turn), at + '.state.turn', 'expected the final turn');
    requireField(record(match.reward), at + '.reward', 'expected a reward record');
    requireField(integer(match.reward.amount), at + '.reward.amount', 'expected a nonnegative amount');
    requireField(typeof match.reward.claimed === 'boolean', at + '.reward.claimed', 'expected a claimed flag');
    if (match.reward.claimed) requireField(typeof match.reward.claimedAt === 'string', at + '.reward.claimedAt', 'expected a claim timestamp');
    if (!match.summary) {
      // Legacy full terminal states may still be awaiting an explicit reward claim.
      requireField(record(match.state.cards) && Array.isArray(match.state.players), at + '.state', 'expected a full terminal state');
      continue;
    }
    requireField(match.reward.claimed === true, at + '.reward.claimed', 'a summary must already be paid');
    requireField(match.summary === true, at + '.summary', 'expected a summary flag');
    const result = match.status === 'surrendered' ? 'surrender' : match.state.winner === 'draw' ? 'draw' : match.state.winner === match.playerIndex ? 'win' : 'loss';
    requireField(match.result === result, at + '.result', 'result does not match the winner');
    requireField(match.id === id, at + '.id', 'match key does not match its ID');
    requireField(integer(match.version), at + '.version', 'expected a match version');
    requireField(integer(match.step), at + '.step', 'expected an action count');
    requireField(typeof match.state.reason === 'string', at + '.state.reason', 'expected a finish reason');
    requireField(record(match.aiContext) && (typeof match.aiContext.personality === 'string' || record(match.aiContext.personality)), at + '.aiContext.personality', 'expected opponent identity');
    requireField(record(match.deckNames), at + '.deckNames', 'expected deck names');
    requireField(match.deckId === null || typeof match.deckId === 'string', at + '.deckId', 'expected a deck ID or null');
    requireField(match.guide === null || record(match.guide), at + '.guide', 'expected a deck guide or null');
    requireField(Array.isArray(match.coverageWarnings), at + '.coverageWarnings', 'expected coverage warnings');
    for (const side of ['player', 'opponent']) requireField(match.deckNames[side] === null || typeof match.deckNames[side] === 'string', at + '.deckNames.' + side, 'expected a name or null for an unknown legacy name');
    for (const key of ['createdAt', 'updatedAt']) requireField(typeof match[key] === 'string', at + '.' + key, 'expected a timestamp');
    requireField(match.tournament === null || record(match.tournament), at + '.tournament', 'expected a tournament link or null');
  }
}
