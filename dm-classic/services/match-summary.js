// Storage-only migration: never infer or award a reward while archiving history.
export function compactMatch(match, profile) {
  if (match.summary || !['finished', 'surrendered'].includes(match.status) || match.reward?.claimed !== true) return match;
  const personality = match.aiContext?.personality;
  const opponent = typeof personality === 'object' && personality
    ? { ...(personality.id ? { id: personality.id } : {}), ...(personality.name ? { name: personality.name } : {}) } : personality || 'champion';
  return {
    id: match.id, version: match.version, summary: true, status: match.status,
    result: match.status === 'surrendered' ? 'surrender' : match.state.winner === 'draw' ? 'draw' : match.state.winner === match.playerIndex ? 'win' : 'loss',
    playerIndex: match.playerIndex,
    state: { winner: match.state.winner, turn: match.state.turn, reason: match.state.reason || match.status },
    step: match.step, deckId: match.deckId, selectedYear: match.selectedYear,
    deckNames: match.deckNames || { player: profile.decks.find((d) => d.id === match.deckId)?.name || null, opponent: null },
    aiContext: { personality: opponent, rank: match.aiContext?.rank || 'regular' },
    guide: match.guide || null, coverageWarnings: match.coverageWarnings || [],
    reward: { ...match.reward }, createdAt: match.createdAt, updatedAt: match.updatedAt,
    tournament: match.tournament || Object.values(profile.tournaments || {}).flatMap((t) =>
      t.rounds.flat().filter((m) => m.matchId === match.id).map((m) => ({ id: t.id, matchKey: m.key })))[0] || null
  };
}

export function compactProfileMatches(profile) {
  for (const [id, match] of Object.entries(profile.matches)) profile.matches[id] = compactMatch(match, profile);
}
