import { validateCasino } from './casino.js';
import { compactProfileMatches } from './match-summary.js';
import { validatePacks, validateMatches } from './save-validation.js';

export const PROFILE_STORAGE_KEY = 'dm-classic.profiles.v1';
export const PROFILE_VERSION = 2;
const copy = value => JSON.parse(JSON.stringify(value));
const own = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key);
const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const safeKey = value => typeof value === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9_.:+-]{0,127}$/.test(value)
  && !['__proto__', 'constructor', 'prototype'].includes(value);
const integer = value => Number.isSafeInteger(value) && value >= 0;
function fail(message) { throw new Error(message); }

// Reject lossy JSON coercions, accessors and prototype keys rather than silently discarding them.
function assertJSON(value, seen = new Set(), depth = 0) {
  if (depth > 100) fail('Save data is too deeply nested.');
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return;
  if (typeof value === 'number' && Number.isFinite(value)) return;
  if (typeof value !== 'object' || seen.has(value)) fail('Save data must be finite, acyclic JSON.');
  const proto = Object.getPrototypeOf(value);
  if (!Array.isArray(value) && proto !== Object.prototype && proto !== null) fail('Save data must use plain objects.');
  if (Object.getOwnPropertySymbols(value).length) fail('Save data cannot contain symbol keys.');
  seen.add(value);
  for (const [key, descriptor] of Object.entries(Object.getOwnPropertyDescriptors(value))) {
    if (['__proto__', 'prototype', 'constructor'].includes(key)) fail('Unsafe save data key.');
    if (descriptor.get || descriptor.set || !descriptor.enumerable && key !== 'length') fail('Invalid save data property.');
    assertJSON(descriptor.value, seen, depth + 1);
  }
  seen.delete(value);
}

function countMap(value, registry) {
  if (!record(value)) fail('Card quantities must be an object.');
  const normalized = {};
  for (const [key, count] of Object.entries(value)) {
    if (!safeKey(key) || !integer(count)) fail('Invalid card code or quantity.');
    const code = registry?.canonicalize(key) || key;
    const sum = (normalized[code] || 0) + count;
    if (!integer(sum)) fail('Card quantity overflow.');
    if (sum) normalized[code] = sum;
  }
  return normalized;
}

function validateProfile(profile, registry) {
  if (!record(profile) || !safeKey(profile.id) || typeof profile.name !== 'string'
    || !profile.name.trim() || profile.name.length > 80) fail('Invalid profile identity.');
  if (!integer(profile.currency) || !integer(profile.revision)) fail('Invalid profile currency or revision.');
  if (!Number.isInteger(profile.selectedYear) || profile.selectedYear < 2002 || profile.selectedYear > 2009) fail('Invalid selected year.');
  profile.inventory = countMap(profile.inventory, registry);
  if (!Array.isArray(profile.decks) || !Array.isArray(profile.unopened)) fail('Invalid profile decks or unopened purchases.');
  const ids = new Set();
  for (const deck of profile.decks) {
    if (!record(deck) || !safeKey(deck.id) || ids.has(deck.id) || typeof deck.name !== 'string'
      || !deck.name.trim() || deck.name.length > 120) fail('Invalid or duplicate deck identity.');
    ids.add(deck.id);
    if (!own(deck, 'cards') && !own(deck, 'counts')) fail('Deck must store card codes and quantities.');
    if (own(deck, 'cards')) deck.cards = countMap(deck.cards, registry);
    if (own(deck, 'counts')) deck.counts = countMap(deck.counts, registry);
  }
  for (const key of ['receipts', 'matches', 'settings']) {
    if (!record(profile[key])) fail(`Invalid profile ${key}.`);
  }
  const path = 'profiles.' + profile.id;
  validatePacks(profile, registry, path);
  validateMatches(profile, path);
  if (own(profile, 'casino')) validateCasino(profile.casino, registry, profile.receipts);
  compactProfileMatches(profile);
  validateMatches(profile, path);
  return profile;
}

function validateEnvelope(value, registry) {
  assertJSON(value);
  if (!record(value) || ![1, PROFILE_VERSION].includes(value.version) || !integer(value.revision)
    || !record(value.profiles) || value.selectedProfileId !== null && !safeKey(value.selectedProfileId)) fail('Invalid profile save envelope.');
  for (const [id, profile] of Object.entries(value.profiles)) {
    if (!safeKey(id) || profile.id !== id) fail('Profile key does not match its ID.');
    validateProfile(profile, registry);
  }
  if (value.selectedProfileId !== null && !own(value.profiles, value.selectedProfileId)) fail('Selected profile does not exist.');
  value.version = PROFILE_VERSION;
  return value;
}

export function createProfileStore(storage, { key = PROFILE_STORAGE_KEY, registry = null } = {}) {
  if (!storage || typeof storage.getItem !== 'function' || typeof storage.setItem !== 'function') {
    throw new TypeError('A synchronous storage adapter is required.');
  }
  function read() {
    const raw = storage.getItem(key);
    if (raw === null) return { raw, data: { version: PROFILE_VERSION, revision: 0, selectedProfileId: null, profiles: {} } };
    let data;
    try { data = JSON.parse(raw); } catch { fail('Profile save is corrupt. Export or restore it; it was not reset.'); }
    return { raw, data: validateEnvelope(data, registry) };
  }
  function write(base, data) {
    data.revision = base.data.revision + 1;
    validateEnvelope(data, registry);
    if (storage.getItem(key) !== base.raw) fail('Profile save changed in another window. Reload and retry.');
    // One atomic setItem contains debit, inventory, receipts and match rewards together.
    storage.setItem(key, JSON.stringify(data));
  }
  const api = {
    listProfiles() { return copy(Object.values(read().data.profiles)); },
    getProfile(id) {
      const { data } = read();
      return own(data.profiles, id) ? copy(data.profiles[id]) : null;
    },
    createProfile(name, options = {}) {
      const base = read();
      const data = copy(base.data);
      const id = options.id || `profile_${globalThis.crypto.randomUUID()}`;
      if (!safeKey(id) || own(data.profiles, id)) fail('Profile ID already exists or is invalid.');
      const profile = {
        id, name: String(name ?? '').trim(), currency: options.startingCurrency ?? 15000,
        inventory: {}, decks: [], selectedYear: options.selectedYear ?? 2009, receipts: {},
        unopened: [], matches: {}, settings: {}, revision: 0
      };
      data.profiles[id] = profile;
      data.selectedProfileId = id;
      write(base, data);
      return copy(profile);
    },
    updateProfile(id, mutator, { expectedRevision } = {}) {
      const base = read();
      if (!own(base.data.profiles, id)) fail('Profile does not exist.');
      const data = copy(base.data);
      const profile = data.profiles[id];
      if (expectedRevision !== undefined && expectedRevision !== profile.revision) fail('Profile revision conflict. Reload and retry.');
      if (typeof mutator !== 'function') fail('Profile update requires a synchronous mutator.');
      const result = mutator(profile);
      if (result?.then) fail('Profile updates must be synchronous.');
      if (profile.id !== id) fail('Profile ID cannot change.');
      profile.revision = base.data.profiles[id].revision + 1;
      write(base, data);
      return copy(profile);
    },
    selectProfile(id) {
      const base = read();
      if (id !== null && !own(base.data.profiles, id)) fail('Profile does not exist.');
      const data = copy(base.data);
      data.selectedProfileId = id;
      write(base, data);
      return id === null ? null : copy(data.profiles[id]);
    },
    getSelectedProfile() {
      const { data } = read();
      return data.selectedProfileId === null ? null : copy(data.profiles[data.selectedProfileId]);
    },
    exportData() { return JSON.stringify(read().data, null, 2); },
    exportRaw() { return storage.getItem(key); },
    validateImport(input) {
      if (typeof input !== 'string') assertJSON(input);
      return copy(validateEnvelope(typeof input === 'string' ? JSON.parse(input) : copy(input), registry));
    },
    importData(input, { mode = 'merge' } = {}) {
      const incoming = api.validateImport(input);
      if (!['merge', 'replace'].includes(mode)) fail('Invalid import mode.');
      // Explicit replace is also the recovery route for a corrupt existing save.
      const raw = storage.getItem(key);
      const base = mode === 'replace'
        ? { raw, data: { revision: 0 } }
        : read();
      const data = mode === 'replace' ? copy(incoming) : copy(base.data);
      if (mode === 'merge') {
        for (const [id, profile] of Object.entries(incoming.profiles)) {
          if (own(data.profiles, id)) fail(`Import profile collision: ${id}`);
          data.profiles[id] = copy(profile);
        }
        if (!data.selectedProfileId) data.selectedProfileId = incoming.selectedProfileId;
      }
      write(base, data);
      return copy(Object.values(data.profiles));
    }
  };
  // Reads fail visibly on corruption; construction stays available for explicit recovery imports.
  return Object.freeze(api);
}
