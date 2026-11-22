// One-time raise of existing saves to the 15,000 G start (owner decision 2026-10-29).
// The settings flag makes it run once per profile, so later spending below 15,000 stays spent.
export const STARTING_GOLD = 15000;
export const TOP_UP_FLAG = 'startingGoldTopUp';

export function topUpStartingGold(store) {
  const raised = [];
  for (const { id, settings } of store.listProfiles()) {
    if (settings?.[TOP_UP_FLAG]) continue;
    store.updateProfile(id, (draft) => {
      if (draft.currency < STARTING_GOLD) { raised.push({ id, from: draft.currency }); draft.currency = STARTING_GOLD; }
      draft.settings[TOP_UP_FLAG] = true;
    });
  }
  return raised;
}
