import { PROFILE_VERSION } from './profile-store.js';

/** Pure boot decision; corrupt data stays available through the same store. */
export function loadProfileState(store) {
  try { return { ok: true, profile: store.getSelectedProfile() }; }
  catch (error) { return { ok: false, error, raw: store.exportRaw() }; }
}

export function prepareRestore(store, input, download) {
  const incoming = store.validateImport(input);
  const raw = store.exportRaw();
  let currentProfiles = null;
  try { currentProfiles = store.listProfiles().map((p) => p.name); } catch { /* recovery of a corrupt save */ }
  // The backup is initiated before the caller can present a confirmation button.
  download(raw ?? '');
  return {
    profiles: Object.values(incoming.profiles).map((p) => p.name),
    currentProfiles,
    replace(confirmed) {
      if (confirmed !== true) throw new Error('Explicit replacement confirmation is required.');
      if (store.exportRaw() !== raw) throw new Error('The save changed after the backup. Choose the file again.');
      return store.importData(incoming, { mode: 'replace' });
    }
  };
}

export const FRESH_CONFIRMATION = 'START FRESH';
export function startFresh(store, confirmation, expectedRaw) {
  if (confirmation !== FRESH_CONFIRMATION) throw new Error('Type START FRESH exactly to erase this save.');
  if (store.exportRaw() !== expectedRaw) throw new Error('The save changed. Reload before starting fresh.');
  return store.importData({ version: PROFILE_VERSION, revision: 0, selectedProfileId: null, profiles: {} }, { mode: 'replace' });
}
