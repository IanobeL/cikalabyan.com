import { T, mix } from './avatars.js';

// The source sheets show the wrapper in the left quarter, followed by sample cards.
export function packArt(code) {
  return typeof code === 'string' && /^DM-(0[1-9]|1[0-2])$/.test(code)
    ? { src: `design/assets/packages/${code.toLowerCase()}.png`, crop: [0, 0, 0.25, 1] }
    : null;
}

export const PACK_PALETTE = Object.freeze(Object.values(T).flatMap(color => [color, mix(color, T.cream, 0.3), mix(color, T.ink, 0.25)])
  .map(hex => Object.freeze([1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16)))));
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

export function clampPackPixels(data, width) {
  for (let i = 0; i < data.length; i += 4) {
    const pixel = i / 4, x = pixel % width, y = Math.floor(pixel / width);
    const dither = (BAYER[(y % 4) * 4 + x % 4] / 16 - 0.5) * 12;
    let nearest = PACK_PALETTE[0], distance = Infinity;
    for (const color of PACK_PALETTE) {
      const d = color.reduce((sum, channel, c) => sum + (channel - data[i + c] - dither) ** 2, 0);
      if (d < distance) { nearest = color; distance = d; }
    }
    data.set(nearest, i);
  }
  return data;
}

// The real "DUEL MASTERS" logo band from the DM-01 wrapper, 118 x 28 source pixels.
// Packs without their own real wrapper (Practice, Year Packs) carry it instead of the "DM" text.
export const PACK_LOGO = Object.freeze({ src: 'design/assets/packages/dm-01.png', crop: Object.freeze([8 / 534, 220 / 274, 118 / 534, 28 / 274]), size: Object.freeze([118, 28]) });

const cache = new Map();
function renderPixels({ src, crop }, width, height) {
  const key = `${src}|${crop.join(',')}|${width}x${height}`;
  if (!cache.has(key)) cache.set(key, (async () => {
    let image;
    try {
      const response = await fetch(new URL('../../' + src, import.meta.url));
      if (!response.ok) return null;
      image = await createImageBitmap(await response.blob());
      const canvas = document.createElement('canvas');
      canvas.width = width; canvas.height = height;
      const ctx = canvas.getContext('2d');
      const [x, y, w, h] = crop;
      ctx.drawImage(image, x * image.width, y * image.height, w * image.width, h * image.height, 0, 0, canvas.width, canvas.height);
      const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
      clampPackPixels(pixels.data, canvas.width);
      ctx.putImageData(pixels, 0, 0);
      return canvas;
    } catch { return null; }
    finally { image?.close(); }
  })());
  return cache.get(key);
}

export function loadPackArt(code) {
  const art = packArt(code);
  return art ? renderPixels(art, 84, 120) : Promise.resolve(null);
}

export function loadPackLogo() {
  return renderPixels(PACK_LOGO, ...PACK_LOGO.size);
}
