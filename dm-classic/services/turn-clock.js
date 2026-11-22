// Pure turn / decision countdown clock and safe timeout fallback action.
// DOM-free so both browser tables and a future multiplayer server can share it.

export const TURN_TIMER_DEFAULT = 60;
export const TURN_TIMER_OPTIONS = Object.freeze([0, 60, 90, 120]);
export const WARNING_SEC = 15;
export const CRITICAL_SEC = 5;

export function formatClock(seconds) {
  const s = Math.max(0, Math.ceil(Number(seconds) || 0));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

/**
 * Choose a deterministic, guaranteed legal action when a player's clock reaches 0.
 * Never crashes or deadlocks: ends turn in free phase, skips optional pending choices,
 * or takes the first legal pick on mandatory choices.
 */
export function safeTimeoutAction(view) {
  if (!view || view.status !== 'active') return null;
  const legal = (view.legalActions || []).map((entry) => entry?.action || entry).filter(Boolean);
  if (!legal.length) return null;

  const pd = view.state?.pending;
  if (pd) {
    // Prefer an empty skip/pass when legal (optional trigger, optional block, min === 0).
    const empty = legal.find((a) => a.type === 'choose' && Array.isArray(a.picks) && a.picks.length === 0);
    if (empty) return empty;
    // Prefer explicit "no" choice when available.
    const noChoice = legal.find((a) => a.type === 'choose' && Array.isArray(a.picks) && a.picks.length === 1 && a.picks[0] === 'no');
    if (noChoice) return noChoice;
    // Mandatory choice: build a valid minimal pick list or fall back to first legal action.
    const choose = legal.find((a) => a.type === 'choose');
    if (choose) return choose;
    return legal[0];
  }

  const endTurn = legal.find((a) => a.type === 'endTurn');
  if (endTurn) return endTurn;
  const endMain = legal.find((a) => a.type === 'endMain');
  if (endMain) return endMain;
  const untapAll = legal.find((a) => a.type === 'untapAll');
  if (untapAll) return untapAll;
  return legal[0];
}

/**
 * Create a pauseable countdown clock. Supports both local timers and remote server sync().
 */
export function createTurnClock({
  limitSec = TURN_TIMER_DEFAULT,
  now = () => Date.now(),
  setIntervalFn = (fn, ms) => setInterval(fn, ms),
  clearIntervalFn = (id) => clearInterval(id),
  onTick = () => {},
  onTimeout = () => {}
} = {}) {
  let totalSec = Math.max(0, Number(limitSec) || 0);
  let remainingMs = totalSec * 1000;
  let running = false;
  let paused = false;
  let lastTickAt = 0;
  let actor = null;
  let lastEmittedSec = null;
  let firedTimeout = false;
  let handle = null;

  function snapshot() {
    const sec = totalSec > 0 ? Math.max(0, Math.ceil(remainingMs / 1000)) : 0;
    return {
      enabled: totalSec > 0,
      running: running && !paused && totalSec > 0,
      paused,
      actor,
      totalSec,
      remainingMs: Math.max(0, remainingMs),
      remainingSec: sec,
      text: formatClock(sec),
      warning: totalSec > 0 && sec > 0 && sec <= WARNING_SEC,
      critical: totalSec > 0 && sec > 0 && sec <= CRITICAL_SEC
    };
  }

  function clearHandle() {
    if (handle !== null) {
      clearIntervalFn(handle);
      handle = null;
    }
  }

  function emit(force = false) {
    const snap = snapshot();
    if (force || snap.remainingSec !== lastEmittedSec) {
      lastEmittedSec = snap.remainingSec;
      onTick(snap);
    }
    return snap;
  }

  function step() {
    if (!running || paused || totalSec <= 0) return;
    const t = now();
    const dt = Math.max(0, t - lastTickAt);
    lastTickAt = t;
    remainingMs = Math.max(0, remainingMs - dt);
    const snap = emit(false);
    if (remainingMs <= 0 && !firedTimeout) {
      firedTimeout = true;
      running = false;
      clearHandle();
      onTimeout(snap);
    }
  }

  function ensureInterval() {
    if (handle === null && running && !paused && totalSec > 0) {
      lastTickAt = now();
      handle = setIntervalFn(step, 200);
    }
  }

  return {
    start(nextActor = actor, overrideLimitSec = undefined) {
      if (overrideLimitSec !== undefined) totalSec = Math.max(0, Number(overrideLimitSec) || 0);
      actor = nextActor;
      remainingMs = totalSec * 1000;
      firedTimeout = false;
      lastEmittedSec = null;
      running = totalSec > 0;
      clearHandle();
      if (running && !paused) ensureInterval();
      return emit(true);
    },
    pause() {
      if (paused) return snapshot();
      if (running && totalSec > 0) {
        const dt = Math.max(0, now() - lastTickAt);
        remainingMs = Math.max(0, remainingMs - dt);
      }
      paused = true;
      clearHandle();
      return emit(true);
    },
    resume() {
      if (!paused) return snapshot();
      paused = false;
      if (running && totalSec > 0 && !firedTimeout) ensureInterval();
      return emit(true);
    },
    /** Sync from an authoritative remote multiplayer server clock packet. */
    sync({ remainingMs: remoteMs, totalSec: remoteTotal, actor: remoteActor, paused: remotePaused = false } = {}) {
      if (remoteTotal !== undefined) totalSec = Math.max(0, Number(remoteTotal) || 0);
      if (remoteActor !== undefined) actor = remoteActor;
      if (remoteMs !== undefined) remainingMs = Math.max(0, Number(remoteMs) || 0);
      paused = !!remotePaused;
      firedTimeout = remainingMs <= 0 && totalSec > 0;
      running = totalSec > 0 && !firedTimeout;
      lastEmittedSec = null;
      clearHandle();
      if (running && !paused) ensureInterval();
      return emit(true);
    },
    setLimit(nextLimitSec) {
      totalSec = Math.max(0, Number(nextLimitSec) || 0);
      remainingMs = Math.min(remainingMs, totalSec * 1000);
      if (totalSec === 0) {
        running = false;
        clearHandle();
      } else if (actor !== null && !firedTimeout) {
        remainingMs = totalSec * 1000;
        running = true;
        if (!paused) ensureInterval();
      }
      lastEmittedSec = null;
      return emit(true);
    },
    stop() {
      running = false;
      paused = false;
      firedTimeout = false;
      actor = null;
      clearHandle();
      return emit(true);
    },
    /** Advance manually in deterministic unit tests. */
    tick() { step(); return snapshot(); },
    snapshot
  };
}
