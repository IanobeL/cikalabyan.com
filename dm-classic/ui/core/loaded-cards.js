// Tracks cards whose scan images have actually finished loading in this browser.
// Used by the loading screen to display a random already-cached card with zero extra network load.

export const LOADED_CARDS_KEY = 'dm-classic.loaded-cards.v1';
export const MAX_LOADED_CARDS = 48;

const seenInMemory = new Set();

function defaultStorage() {
  try { return typeof localStorage !== 'undefined' ? localStorage : null; }
  catch { return null; }
}

export function readLoadedCards(storage = defaultStorage()) {
  if (!storage || typeof storage.getItem !== 'function') return [];
  try {
    const raw = storage.getItem(LOADED_CARDS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((x) => x && typeof x.id === 'string' && typeof x.src === 'string' && x.src);
  } catch {
    return [];
  }
}

export function rememberLoadedCard(entry, storage = defaultStorage()) {
  if (!entry || typeof entry.id !== 'string' || typeof entry.src !== 'string' || !entry.src) return false;
  if (!storage || typeof storage.setItem !== 'function') return false;
  const memKey = entry.id + '|' + entry.src;
  if (storage === defaultStorage() && seenInMemory.has(memKey)) return false;
  const list = readLoadedCards(storage).filter((x) => x.id !== entry.id);
  list.push({
    id: entry.id,
    name: typeof entry.name === 'string' ? entry.name.slice(0, 80) : '',
    src: entry.src
  });
  if (list.length > MAX_LOADED_CARDS) list.splice(0, list.length - MAX_LOADED_CARDS);
  try {
    storage.setItem(LOADED_CARDS_KEY, JSON.stringify(list));
    if (storage === defaultStorage()) seenInMemory.add(memKey);
    return true;
  } catch {
    return false;
  }
}

export function pickRandomLoadedCard({ storage = defaultStorage(), lastId = null, rand = Math.random } = {}) {
  const list = readLoadedCards(storage);
  if (!list.length) return null;
  const pool = list.length > 1 && lastId ? list.filter((x) => x.id !== lastId) : list;
  const chosen = pool[Math.floor(rand() * pool.length)] || list[0];
  return chosen || null;
}
