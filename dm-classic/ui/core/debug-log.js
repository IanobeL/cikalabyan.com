import { resolveRank } from '../../ai/ranks.js';

export const LOG_MAX = 300;

const copy = value => JSON.parse(JSON.stringify(value));

export function logError(error, context = '') {
  return {
    context, name: String(error?.name || 'Error'), message: String(error?.message ?? error),
    ...(error?.code !== undefined ? { code: String(error.code) } : {}),
    ...(error?.stack ? { stack: String(error.stack) } : {})
  };
}

export function logEntry({ actor, action = null, res, error, step = 0 }, saved) {
  const raw = res?.ok === true && !!saved && saved.id === res.id && saved.step === res.step;
  return {
    step: res?.step ?? step, actor: actor === 'ai' ? 'ai' : 'you', action: copy(action),
    ok: res?.ok ?? null, reason: res?.reason ?? null,
    events: copy(res?.ok === true ? (raw ? saved.events || [] : res.events || []) : []),
    eventSource: res?.ok === true ? (raw ? 'raw' : 'view') : null,
    errors: error ? [logError(error)] : []
  };
}

export function pushLog(rows, entry) {
  rows.push(entry);
  if (rows.length > LOG_MAX) rows.splice(0, rows.length - LOG_MAX);
  return entry;
}

export const logJsonLines = rows => rows.map(row => JSON.stringify(row)).join('\n');

/** Header text for the AI rank's mistake rate (ai/ranks.js epsilon), or null for an unknown rank. */
export function mistakeRateText(rank) {
  if (rank === undefined || rank === null) return null;
  let epsilon;
  try { epsilon = resolveRank(rank).epsilon; } catch { return null; }
  return Math.round(epsilon * 1000) / 10 + '% of decisions (runner-up play or target/evolve/mode/value choice; never attacks, blocks, S・トリガー or a sure win)';
}

/** The downloaded .txt: a short header, then the same JSON lines as Copy, oldest first. */
export function logText(rows, meta = {}) {
  const head = Object.entries(meta).filter(([, v]) => v !== undefined && v !== null && v !== '').map(([k, v]) => k + ': ' + v);
  return ['DM Classic developer log', ...head, 'steps: ' + rows.length + ' (oldest first, one JSON line each)', '', logJsonLines(rows), ''].join('\n');
}

export function logFileName(matchId, date = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  const stamp = date.getFullYear() + p(date.getMonth() + 1) + p(date.getDate()) + '-' + p(date.getHours()) + p(date.getMinutes()) + p(date.getSeconds());
  const id = String(matchId || 'match').replace(/[^A-Za-z0-9-]/g, '').slice(0, 8) || 'match';
  return `dm-classic-log_${id}_${stamp}.txt`;
}
