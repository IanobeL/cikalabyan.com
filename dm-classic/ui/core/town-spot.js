// A town tile and facing carried through hall -> duel -> town, so a street duel ends where it began.
/** The town map size in tiles (ui/pages/town.js). */
export const MAP_COLS = 28;
export const MAP_ROWS = 58;

export function spotParam(actor) {
  return `${actor.tx},${actor.ty},${actor.dir}`;
}

export function parseSpot(text, cols, rows) {
  if (typeof text !== 'string') return null;
  const match = /^(\d+),(\d+),(up|down|left|right)$/.exec(text);
  if (!match || match[0] !== text) return null;
  const tx = Number(match[1]), ty = Number(match[2]), dir = match[3];
  if (!Number.isSafeInteger(tx) || !Number.isSafeInteger(ty) || tx >= cols || ty >= rows) return null;
  return { tx, ty, dir };
}
