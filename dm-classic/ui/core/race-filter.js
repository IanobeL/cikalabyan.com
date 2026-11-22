/** Race ids carried by at least one creature in a player's battle zone (evolutions count with their own races). */
export function racesOnBattle(state, player, cardOf) {
  const out = new Set();
  for (const iid of state?.players?.[player]?.battle || []) {
    for (const r of cardOf(state.cards[iid]?.def)?.races || []) out.add(r);
  }
  return out;
}
