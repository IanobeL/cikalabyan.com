// Shared boot for every game page: card data, registries, the saved profile store, the shop, the stage scaler
// and page navigation. Each page (town, shop, hall, workshop, duel) is its own document; the save lives in
// this browser's localStorage, so moving between pages never loses state.
import * as E from '../../engine/index.js';
import { createProfileStore } from '../../services/profile-store.js';
import { topUpStartingGold } from '../../services/gold-topup.js';
import { createCardRegistry } from '../../services/card-codes.js';
import { createShop } from '../../services/shop.js';
import { setCardData, setPlayable } from './cards.js';
import { motion } from './motion.js';
import { SFX } from './sfx.js';
import { loadProfileState } from '../../services/save-recovery.js';
import { showLoader, setLoaderProgress, hideLoader, PAGE_LABELS } from './loader.js';

const ROOT = new URL('../../', import.meta.url);
export const url = (path) => new URL(path, ROOT).href;

/** Pages of the game. `go('shop')` or `go('duel', { match: id })`. */
export const PAGES = { town: 'index.html', shop: 'shop.html', hall: 'hall.html', workshop: 'workshop.html', duel: 'duel.html', casino: 'casino.html' };
export function go(page, params = {}) {
  const stage = typeof document !== 'undefined' ? document.getElementById('stage') : null;
  if (stage) showLoader(stage, PAGE_LABELS[page] || 'Loading…', 'Opening screen…');
  const u = new URL(PAGES[page] || page, ROOT);
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null) u.searchParams.set(k, v);
  location.href = u.href;
}

let cached = null;
/** Load everything once per page. Resolves to the shared game context. */
export async function boot({ onProgress } = {}) {
  if (cached) return cached;
  const stage = typeof document !== 'undefined' ? document.getElementById('stage') : null;
  const files = ['cards.json', 'i18n/ja.json', 'races.json', 'card-codes.json', 'shop-products.json'];
  let done = 0;
  const report = (detail) => {
    const ratio = (done + 0.4) / (files.length + 1);
    if (stage) setLoaderProgress(stage, ratio, detail);
    onProgress?.(done, files.length, detail);
  };
  report('Loading card data…');
  const read = async (file) => {
    const r = await fetch(url('data/' + file));
    if (!r.ok) throw new Error('Cannot load ' + file);
    const data = await r.json();
    done++;
    report(`Loaded data (${done}/${files.length})…`);
    return data;
  };
  const [cards, ja, races, codes, shopData] = await Promise.all(files.map(read));
  if (stage) setLoaderProgress(stage, 0.92, 'Preparing game…');
  setCardData({ cards, ja, races });
  const cardRegistry = createCardRegistry(cards, ja, codes);
  const engineRegistry = E.loadRegistry(cards, races);
  setPlayable((c) => { const d = engineRegistry.defs[c.id]; return !!(c.parse?.full && d && !d.unsupported.length && !d.evoError); });
  const store = createProfileStore(localStorage, { registry: cardRegistry });
  const saved = loadProfileState(store);
  if (!saved.ok) {
    const { showRecovery } = await import('./save-recovery.js');
    await showRecovery(store, saved.error);
    mountStage(document.getElementById('stage'));
    hideLoader(document.getElementById('stage'), { instant: true });
    // Recovery owns the stage until a validated restore or confirmed reset reloads it.
    return new Promise(() => {});
  }
  // Only a save that loaded cleanly gets the one-time starting-gold top-up.
  try { topUpStartingGold(store); } catch (err) { console.error('starting gold top-up', err); }
  const shop = createShop({ store, registry: cardRegistry, products: shopData });
  const ctx = {
    cards, ja, races, products: shopData.products, cardRegistry, engineRegistry, store, shop,
    profileId: saved.profile?.id || null,
    profile() { return this.profileId ? store.getProfile(this.profileId) : null; },
    /** The profile or a trip back to the town (which creates one). */
    requireProfile() { const p = this.profile(); if (!p) go('town'); return p; }
  };
  cached = ctx;
  return ctx;
}

/** Hero sprite code saved on the profile (settings.hero); the oxblood duelist by default. */
export const heroOf = (p) => p?.settings?.hero || 'HERO_OX';

/** Fit the fixed 540 × 960 stage into the window (DESIGN-GUIDELINE.md §2 ratio). */
export function mountStage(stage) {
  const box = stage.parentElement;
  const fit = () => {
    const vv = window.visualViewport;
    const vw = vv ? vv.width : innerWidth;
    const vh = vv ? vv.height : innerHeight;
    const K = Math.min(vw / 540, vh / 960);
    motion.K = K;
    box.style.width = 540 * K + 'px'; box.style.height = 960 * K + 'px';
    stage.style.transform = `scale(${K})`;
  };
  addEventListener('resize', fit);
  if (window.visualViewport) window.visualViewport.addEventListener('resize', fit);
  fit();
  motion.stage = stage;
  motion.fx = stage.querySelector('.fx');
  motion.ov = stage.querySelector('.ov');
  addEventListener('pointerdown', () => SFX.unlock(), { once: true, capture: true });
  addEventListener('keydown', () => SFX.unlock(), { once: true, capture: true });
  return fit;
}

/** Sound and motion preferences shared with the table menu (per viewer, this browser only). */
export function viewerSettings() {
  try { return JSON.parse(localStorage.getItem('dm-classic.table-settings.v1') || '{}'); } catch { return {}; }
}

/** A startup or save error shown on the stage without touching the save. */
export function fatal(stage, err) {
  console.error(err);
  hideLoader(stage, { instant: true });
  stage.innerHTML = `<div style="position:absolute;inset:40px;display:grid;align-content:center;gap:10px;color:var(--parch);font:14px var(--f-ui)"><b style="font:400 44px var(--f-display);color:var(--gold)">DM Classic</b><span>Something went wrong: ${String(err?.message || err).replace(/[<>&]/g, '')}</span><span>Your save has not been changed. Reload the page to try again.</span></div>`;
}
