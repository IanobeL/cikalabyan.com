// Transport-agnostic match controller boundary.
// Local AI matches use createLocalTransport(); Phase 2 Global Lobby PvP plugs in createRemoteTransport()
// with the exact same start / dispatch / surrender / destroy contract.

import * as Match from './match-session.js';
import { PRESENCE } from './mp-protocol.js';

export function createLocalTransport({
  store,
  profileId,
  matchId,
  think,
  pacingDelay,
  rememberTempo,
  onView,
  onPresence = () => {},
  onLog = () => {}
}) {
  let aiToken = 0;
  let destroyed = false;

  const step = () => Match.getMatch(store, profileId, matchId).step;

  async function runAI() {
    const token = ++aiToken;
    while (token === aiToken && !destroyed) {
      const request = Match.getAIRequest(store, profileId, matchId);
      if (!request) {
        onPresence(PRESENCE.ONLINE, null);
        return;
      }
      onPresence(PRESENCE.THINKING, 'Thinking…');
      let action;
      const t0 = performance.now();
      try { action = await think(request); }
      catch (err) { onLog({ actor: 'ai', action, error: err }); console.error(err); onPresence(PRESENCE.ONLINE, null); return; }
      if (token !== aiToken || destroyed) return;
      if (pacingDelay) {
        await pacingDelay(request, action, performance.now() - t0);
      }
      if (token !== aiToken || destroyed) return;
      let res;
      try { res = Match.applyAIAction(store, profileId, matchId, action, { expectedStep: request.step }); }
      catch (err) { onLog({ actor: 'ai', action, error: err }); console.error(err); onPresence(PRESENCE.ONLINE, null); return; }
      onLog({ actor: 'ai', action, res });
      onPresence(PRESENCE.ONLINE, null);
      await onView(res, res.ok ? res.events : []);
      if (!res.ok) { console.warn('AI action rejected', res.reason); return; }
      if (rememberTempo) rememberTempo(request, action);
      if (pacingDelay) await pacingDelay(null, null, 0, 140);
    }
  }

  return {
    isRemote: false,
    async start() {
      const initial = Match.resumeMatch(store, profileId, matchId);
      await onView(initial, []);
      runAI();
      return initial;
    },
    async dispatch(action) {
      let res;
      try { res = Match.dispatchMatch(store, profileId, matchId, action, { expectedStep: step() }); }
      catch (err) { console.error(err); return { ok: false, reason: err.message }; }
      if (!res.ok) return res;
      await onView(res, res.events);
      runAI();
      return res;
    },
    async surrender() {
      aiToken++;
      const res = Match.surrenderMatch(store, profileId, matchId, { expectedStep: step() });
      await onView(res, []);
      return res;
    },
    destroy() {
      destroyed = true;
      aiToken++;
    }
  };
}
