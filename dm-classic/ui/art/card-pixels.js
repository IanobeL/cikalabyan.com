// Shared, deterministic pixel conversion. Alpha is preserved; no DOM or image loading.
export const ART_W = 52, ART_H = 43;
const CROP = { creature: [0.16, 0.155, 0.76, 0.45], spell: [0.11, 0.155, 0.79, 0.45] };
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
export function artCrop(type) {
  return CROP[['spell', 'gear', 'castle'].includes(type) ? 'spell' : 'creature'].slice();
}
export function warmPixels(a) {
  for (let i = 0; i < a.length; i += 4) {
    const p = i / 4, px = p % ART_W, py = (p / ART_W) | 0;
    const t = (BAYER[(py % 4) * 4 + (px % 4)] / 16 - 0.5) * 14;
    let r = a[i], g = a[i + 1], b = a[i + 2];
    const l = 0.3 * r + 0.59 * g + 0.11 * b;
    r = l + (r - l) * 0.6; g = l + (g - l) * 0.6; b = l + (b - l) * 0.6;
    r = r * 0.92 + 20; g = g * 0.87 + 15; b = b * 0.74 + 10;
    const q = (v) => Math.max(0, Math.min(255, Math.round((v + t) / 16) * 16));
    a[i] = q(r); a[i + 1] = q(g); a[i + 2] = q(b);
  }
  return a;
}
