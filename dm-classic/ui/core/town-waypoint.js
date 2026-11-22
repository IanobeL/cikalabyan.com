const DIRECTIONS = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };

export function waypointRoute(player, path, tileSize = 16) {
  const points = [[player.x, player.y - 5]];
  let x = player.tx, y = player.ty;
  if (player.from) points.push([x * tileSize + tileSize / 2, y * tileSize + tileSize / 2]);
  for (const dir of path) {
    const step = DIRECTIONS[dir];
    if (!step) throw new Error('Unknown town direction: ' + dir);
    x += step[0]; y += step[1];
    points.push([x * tileSize + tileSize / 2, y * tileSize + tileSize / 2]);
  }
  return points;
}

export function routeDots(points, spacing = 6) {
  if (!(spacing > 0)) throw new Error('Route spacing must be positive');
  const dots = [];
  let remaining = spacing;
  for (let i = 1; i < points.length; i++) {
    const [x, y] = points[i - 1], dx = points[i][0] - x, dy = points[i][1] - y;
    const length = Math.hypot(dx, dy);
    if (!length) continue;
    for (; remaining < length; remaining += spacing) dots.push([Math.round(x + dx * remaining / length), Math.round(y + dy * remaining / length)]);
    remaining -= length;
  }
  return dots;
}
