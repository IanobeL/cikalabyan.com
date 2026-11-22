// Event constructors and per-viewer redaction. Events are small plain objects
// `{ t, ...fields }` that drive animations and the log; card fields are
// instance ids.

/** Append an event to the action's event list. */
export function emit(g, t, fields) {
  g.ev.push(Object.assign({ t }, fields));
}

// Zones whose cards are face up for everybody. Evolution sources ('under')
// sit in the battle zone, so they are public too.
const PUBLIC = new Set(['battle', 'mana', 'grave', 'under', 'gear', 'castle', 'linked']);

function zoneVisible(zone, owner, viewer) {
  if (PUBLIC.has(zone)) return true;
  return zone === 'hand' && owner === viewer;
}

/**
 * Copy of `events` as `viewer` may see them. Hidden cards become null:
 * the opponent's draws, and moves between zones the viewer cannot see
 * (for example the opponent's broken shields going to hand without a trigger).
 * `state` is any state of the same game (used for card owners).
 */
export function redactEvents(events, viewer, state) {
  return events.map((e) => {
    if (e.t === 'reveal') {
      const visible = e.to === 'all' || e.to === viewer;
      return Object.assign({}, e, {
        cards: (e.cards || []).map((id) => visible ? id : null),
        defs: (e.defs || []).map((id) => visible ? id : null)
      });
    }
    if (e.t === 'draw' && e.p !== viewer) return Object.assign({}, e, { card: null });
    if (e.t === 'move' && e.card) {
      const c = state.cards[e.card];
      const owner = c ? c.owner : null;
      if (!zoneVisible(e.from, owner, viewer) && !zoneVisible(e.to, owner, viewer)) return Object.assign({}, e, { card: null });
    }
    return Object.assign({}, e);
  });
}
