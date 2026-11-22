export const DEAL_FLIGHT = 320;
export const DEAL_STAGGER = 83;

export function openingDealPlan(next, previous = null) {
  const state = next.state;
  if (previous?.id === next.id || next.status !== 'active' || next.step !== 0
    || state.turn !== 1
    || state.players.some(player => player.shields.length !== 5 || player.hand.length !== 5)) return [];
  return ['shields', 'hand'].map(zone => Array.from({ length: 5 }, (_, i) =>
    state.players.map((player, side) => ({
      iid: player[zone][i], side, zone,
      width: zone === 'shields' ? 70 : side === next.playerIndex ? 90 : 58
    }))));
}
