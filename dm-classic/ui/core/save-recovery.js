// O9 owner-review draft: reuse the Inn/profile creation classes, with no new motion or styles.
import { prepareRestore, startFresh, FRESH_CONFIRMATION } from '../../services/save-recovery.js';

const esc = (value) => String(value).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export function downloadRaw(raw) {
  const date = new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date()).replaceAll('-', '.');
  const href = URL.createObjectURL(new Blob([raw ?? ''], { type: 'application/json' }));
  const a = Object.assign(document.createElement('a'), { href, download: `1001_DM Classic raw save_${date}_ver1.json` });
  a.click();
  setTimeout(() => URL.revokeObjectURL(href), 1000);
}

export function restoreFromFile(store, host) {
  const input = Object.assign(document.createElement('input'), { type: 'file', accept: '.json,application/json' });
  input.onchange = async () => {
    if (!input.files?.[0]) return;
    try {
      const restore = prepareRestore(store, await input.files[0].text(), downloadRaw);
      host.innerHTML = `<p class="rp">The raw backup download has started. Keep that file before continuing.</p>
        <p class="rp">Replace <strong>all profiles, gold, cards, unopened packs, decks, match history, tournaments and casino progress</strong> in this browser with <strong>${esc(input.files[0].name)}</strong>?</p>
        <p class="rp">Current profiles: ${esc(restore.currentProfiles?.join(', ') || '(unreadable or empty save)')}.</p>
        <p class="rp">Backup profiles: ${esc(restore.profiles.join(', ') || '(none)')}.</p>
        <div class="acts"><button class="brass ghost" type="button" data-restore-cancel>Cancel</button><button class="brass" type="button" data-restore-confirm>Replace all profiles</button></div><p class="rp" role="status"></p>`;
      host.querySelector('[data-restore-cancel]').onclick = () => location.reload();
      host.querySelector('[data-restore-confirm]').onclick = () => {
        try { restore.replace(true); location.href = new URL('../../index.html', import.meta.url).href; }
        catch (error) { host.querySelector('[role="status"]').textContent = error.message; }
      };
      host.querySelector('[data-restore-cancel]').focus();
    } catch (error) {
      const message = document.createElement('p'); message.className = 'rp'; message.setAttribute('role', 'alert');
      message.textContent = 'Restore failed: ' + error.message + '. Nothing was changed.'; host.appendChild(message);
    }
  };
  input.click();
}

export async function showRecovery(store, error) {
  // Other pages do not load the town's Inn classes; load that existing stylesheet.
  const href = new URL('../../styles/town.css', import.meta.url).href;
  if (![...document.styleSheets].some((sheet) => sheet.href === href)) {
    const link = Object.assign(document.createElement('link'), { rel: 'stylesheet', href });
    document.head.appendChild(link);
  }
  const stage = document.getElementById('stage');
  const raw = store.exportRaw();
  stage.innerHTML = `<div class="create" role="dialog" aria-modal="true" aria-labelledby="recovery-title"><div class="card"><div class="rodbar"></div><div class="sheet">
    <h2 id="recovery-title">Recover your save</h2><p class="lead">Your save could not be loaded. It has not been changed.</p>
    <p class="rp" role="alert">${esc(error.message)}</p><div data-recovery-actions>
    <p class="rp"><button class="brass" type="button" data-download-raw>Download raw save</button></p>
    <p class="rp"><button class="brass" type="button" data-restore-file>Restore from backup (replace)</button></p>
    <p class="rp">Start fresh erases all profiles and progress in this browser. Download the raw save first if you want to keep it.</p>
    <div class="field"><label for="fresh-confirm">Type ${FRESH_CONFIRMATION}</label><input id="fresh-confirm" autocomplete="off" spellcheck="false"></div>
    <button class="brass ghost" type="button" data-start-fresh disabled>Start fresh</button><p class="rp" data-recovery-status role="status"></p>
    </div></div><div class="rodbar"></div></div></div>`;
  const host = stage.querySelector('[data-recovery-actions]');
  stage.querySelector('[data-download-raw]').onclick = () => downloadRaw(store.exportRaw());
  stage.querySelector('[data-restore-file]').onclick = () => restoreFromFile(store, host);
  const input = stage.querySelector('#fresh-confirm'), button = stage.querySelector('[data-start-fresh]');
  input.oninput = () => { button.disabled = input.value !== FRESH_CONFIRMATION; };
  button.onclick = () => {
    try { startFresh(store, input.value, raw); location.href = new URL('../../index.html', import.meta.url).href; }
    catch (error) { stage.querySelector('[data-recovery-status]').textContent = error.message; }
  };
  stage.querySelector('[data-download-raw]').focus();
}
