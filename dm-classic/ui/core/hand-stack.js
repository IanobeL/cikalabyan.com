export function handStackLayout(count, rival = false) {
  const height = rival ? 58 * 1.4 : 126;
  const start = rival ? 294 : 480;
  const end = rival ? 480 : 682;
  const step = count > 1 ? Math.min(rival ? 22 : 30, (end - start - height) / (count - 1)) : 0;
  const top = rival ? start : end - height - Math.max(0, count - 1) * step;
  return Array.from({ length: count }, (_, i) => ({
    top: top + i * step,
    hit: i === count - 1 ? height : step
  }));
}
