// Codes identify a card across printings. They are project IDs, not an official numbering standard.
const clone = value => JSON.parse(JSON.stringify(value));
const safeCode = value => typeof value === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9_.:+-]{0,127}$/.test(value)
  && !['__proto__', 'constructor', 'prototype'].includes(value);
export const normalizeCardName = name => String(name || '').normalize('NFKC').replace(/\s+/g, '').trim();

function hash(text) {
  let value = 14695981039346656037n;
  for (const char of text) value = BigInt.asUintN(64, (value ^ BigInt(char.codePointAt(0))) * 1099511628211n);
  return value.toString(16).padStart(16, '0');
}

function identity(card, ja) {
  return JSON.stringify([normalizeCardName(ja?.[card.id]?.name || card.name),
    card.type, card.cost, card.power, [...(card.civs || [])].sort(), [...(card.races || [])].sort()]);
}

export function createCardRegistry(cards, ja = {}, saved = null) {
  if (!Array.isArray(cards)) throw new TypeError('Cards must be an array.');
  const records = new Map();
  const aliases = new Map();
  const definitions = new Map();
  const identities = new Map();
  const bind = (alias, code) => {
    if (!safeCode(alias) || !safeCode(code)) throw new Error('Invalid card code.');
    if (aliases.has(alias) && aliases.get(alias) !== code) throw new Error(`Card code collision: ${alias}`);
    aliases.set(alias, code);
  };
  if (saved) {
    if (saved.version !== 1 || !Array.isArray(saved.cards)) throw new Error('Unsupported card registry.');
    for (const entry of saved.cards) {
      if (!safeCode(entry.code) || records.has(entry.code) || !Array.isArray(entry.ids)
        || !Array.isArray(entry.printings)) throw new Error('Invalid card registry entry.');
      records.set(entry.code, clone(entry));
      for (const alias of [entry.code, ...entry.ids, ...entry.printings]) bind(alias, entry.code);
      if (entry.identity) identities.set(entry.identity, entry.code);
    }
  }
  const seen = new Set();
  for (const card of cards) {
    const signature = identity(card, ja);
    const id = card.id || `classic_${hash(signature)}`;
    if (!safeCode(id) || seen.has(id)) throw new Error(`Duplicate or invalid card ID: ${id}`);
    seen.add(id);
    // Only merge matching names AND printed characteristics; no fuzzy matching.
    const named = Boolean(normalizeCardName(ja?.[card.id]?.name || card.name));
    const code = aliases.get(id) || (named && identities.get(signature)) || id;
    const record = records.get(code) || {
      code, ids: [], printings: [], name: ja?.[card.id]?.name || card.name || '', identity: signature
    };
    bind(code, code);
    bind(id, code);
    if (!record.ids.includes(id)) record.ids.push(id);
    for (const printing of card.printings || []) {
      if (!printing.no) continue;
      bind(printing.no, code);
      if (!record.printings.includes(printing.no)) record.printings.push(printing.no);
    }
    records.set(code, record);
    if (named) identities.set(signature, code);
    if (!definitions.has(code) || id === code) definitions.set(code, clone({ ...card, id }));
  }
  const canonicalize = code => aliases.get(code) || null;
  function counts(input) {
    const result = {};
    for (const [id, count] of Object.entries(input || {})) {
      const code = canonicalize(id);
      if (!code) throw new Error(`Unknown card code: ${id}`);
      if (!Number.isSafeInteger(count) || count < 0) throw new Error('Invalid card quantity.');
      const next = (result[code] || 0) + count;
      if (!Number.isSafeInteger(next)) throw new Error('Card quantity overflow.');
      if (next) result[code] = next;
    }
    return result;
  }
  return Object.freeze({
    canonicalize,
    resolve: code => definitions.has(canonicalize(code)) ? clone(definitions.get(canonicalize(code))) : null,
    counts,
    entries: () => clone([...records.values()]),
    snapshot: () => ({ version: 1, cards: clone([...records.values()]) })
  });
}

export function validateDeckCounts(input, canonicalize = value => value) {
  const counts = {};
  const errors = [];
  let total = 0;
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return { ready: false, valid: false, total, counts, errors: ['Deck quantities must be an object.'] };
  }
  for (const [id, count] of Object.entries(input)) {
    // Unknown saved codes remain countable; availability is a separate match check.
    const code = safeCode(id) ? canonicalize(id) || id : null;
    if (!safeCode(code) || !Number.isSafeInteger(count) || count < 0) {
      errors.push(`Invalid card quantity or code: ${id}`);
      continue;
    }
    total += count;
    counts[code] = (counts[code] || 0) + count;
  }
  if (!Number.isSafeInteger(total) || total !== 40) errors.push('A deck must contain exactly 40 cards.');
  for (const [code, count] of Object.entries(counts)) {
    if (count > 4) errors.push(`A deck may contain at most 4 copies of ${code}.`);
  }
  return { ready: errors.length === 0, valid: errors.length === 0, total, counts, errors };
}
