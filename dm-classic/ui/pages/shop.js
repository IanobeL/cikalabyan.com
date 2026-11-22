// The card shop. Ported from the approved design/shop-town.html; buys and sells through services/shop.js.

import { makeCard, inspect, card, nameOf, KANJI } from '../core/cards.js';
import { motion, A, wait, put, div, esc, mulberry } from '../core/motion.js';
import { openPack, createPack } from '../core/pack-opening.js';
import { playBuyMotion } from '../core/buy-motions.js';
import { newFilter, filterCards, wireFilters, binderFilters, filterSummary } from '../core/card-filters.js';
import { SFX, sfx } from '../core/sfx.js';
import * as F from '../core/fx.js';
import { boot, go, heroOf, mountStage, fatal, url, viewerSettings } from '../core/boot.js';
import { hideLoader } from '../core/loader.js';
import { drawAvatarAt, T, mix } from '../art/avatars.js';
import { NEW, hash } from '../art/town-art.js';

const $ = (s) => document.querySelector(s);
const stage = $('#stage');
mountStage(stage);
const S = { tab: 'shelf', keeper: 'ESFJ', page: 0, open: null, binderFilter: newFilter('number'), dividerOpen: false };
const shelf = { page: 0, selected: null, keys: [], animations: [] };
function finishShelf() {
  for (const a of shelf.animations) { a.finish(); a.cancel(); }
  shelf.animations = [];
}
function shelfSettings() {
  const settings = viewerSettings();
  SFX.enabled = settings.sound !== false && settings.volume !== 0;
  SFX.volume = (settings.volume ?? 100) / 100;
  return { reduce: reducedDivider.matches || settings.reduce || motion.instant || motion.skipping || settings.speed === 'instant' || settings.speed === 0, speed: Number(settings.speed) || motion.speed };
}
const reducedDivider = matchMedia('(prefers-reduced-motion: reduce)');
let dividerAnimation;
const finishDivider = () => { dividerAnimation?.finish(); dividerAnimation = null; };
reducedDivider.addEventListener('change', finishDivider);
reducedDivider.addEventListener('change', finishShelf);

// ---------- data: real services on an in-memory sample profile ----------
await import(url('design/shop-data.js'));
const HIST = window.SHOP_DATA;
const G = await boot().catch((err) => { fatal(stage, err); throw err; });
const { cards, cardRegistry: registry, store, shop } = G;
if (!G.requireProfile()) throw new Error('No profile');
const P = { id: G.profileId };
const prof = () => G.profile();
const bySet = new Map();
for (const c of cards) for (const pr of c.printings || []) { if (!bySet.has(pr.set)) bySet.set(pr.set, []); bySet.get(pr.set).push({ id: c.id, no: pr.no, rarity: pr.rarity }); }
for (const list of bySet.values()) list.sort((a, b) => a.no.localeCompare(b.no, 'en', { numeric: true }));
const RORD = { SR: 0, VR: 1, R: 2, U: 3, C: 4 };

const purse = () => { $('#purse').textContent = prof().currency.toLocaleString() + ' G'; };

// ---------- the interior: one 180 × 113 canvas at 3× ----------
const sc = $('#scene'), g = sc.getContext('2d');
g.imageSmoothingEnabled = false;
const boxes = {};
let boxArtDirty = false;
for (const p of HIST.products.slice(0, 40)) {
  const im = new Image();
  im.onload = () => {
    boxes[p.id] = im;
    if (!boxArtDirty) {
      boxArtDirty = true;
      requestAnimationFrame(() => { boxArtDirty = false; drawScene(); });
    }
  };
  im.src = url('design/' + p.img);
}
function rect(x, y, w, h, c) { g.fillStyle = c; g.fillRect(x, y, w, h); }
function drawScene(frame = 1) {
  // back wall: vertical wainscot planks, a plaster band, beams
  rect(0, 0, 180, 113, NEW['wood-lo']);
  for (let x = 0; x < 180; x += 6) { rect(x, 18, 6, 60, hash(x, 3) < 0.5 ? NEW.wood : NEW.bark); rect(x, 18, 1, 60, NEW['wood-lo']); }
  rect(0, 0, 180, 18, mix(T.parch2, NEW['wood-lo'], 0.55));
  for (let x = 0; x < 180; x += 2) for (let y = 0; y < 18; y += 2) if (hash(x, y, 7) < 0.18) rect(x, y, 1, 1, mix(T.parch2, NEW['wood-lo'], 0.7));
  rect(0, 16, 180, 2, NEW['wood-lo']); rect(0, 0, 180, 2, NEW['wood-lo']);
  // shelves with real box art, three rows on the left
  const ids = HIST.products.filter((p) => boxes[p.id]).map((p) => p.id);
  for (let row = 0; row < 3; row++) {
    const y = 22 + row * 18;
    for (let i = 0; i < 9; i++) {
      const x = 6 + i * 12;
      if (ids.length) {
        const id = ids[(row * 9 + i) % ids.length];
        g.drawImage(boxes[id], x, y, 10, 14);
      } else {
        rect(x, y, 10, 14, [T.ox, T.navy, T.forest][(row + i) % 3]);
      }
      rect(x, y, 10, 1, 'rgba(243,233,207,.25)');
    }
    rect(4, y + 14, 110, 3, NEW.wood); rect(4, y + 14, 110, 1, mix(NEW.wood, T.gold, 0.3)); rect(4, y + 17, 110, 1, NEW['wood-lo']);
    // brass price talkers on the shelf lip
    for (let i = 0; i < 9; i += 2) rect(8 + i * 12, y + 15, 5, 2, T.gold);
  }
  // hanging lamp and its warm pool
  rect(140, 0, 1, 10, T.ink); rect(136, 10, 9, 4, T.gold); rect(137, 14, 7, 1, mix(T.gold, T.cream, 0.5));
  // floor: planks running across
  for (let y = 78; y < 113; y += 5) { rect(0, y, 180, 5, (y / 5) % 2 ? NEW.wood : mix(NEW.wood, NEW.bark, 0.5)); rect(0, y, 180, 1, NEW['wood-lo']); for (let x = (y * 7) % 37; x < 180; x += 37) rect(x, y, 1, 5, NEW['wood-lo']); }
  // shopkeeper behind the counter (counter drawn after so it hides the legs)
  drawAvatarAt(g, S.keeper, 'down', frame, 144, 70, 1);
  rect(118, 62, 62, 4, mix(NEW.wood, T.gold, 0.25)); rect(118, 66, 62, 24, NEW.wood);
  for (let x = 120; x < 178; x += 10) rect(x, 68, 8, 20, NEW.bark);
  rect(118, 90, 62, 2, NEW['wood-lo']);
  // cash box and the deck boxes on the counter
  rect(122, 57, 12, 5, T.ox2); rect(122, 57, 12, 1, T.gold); rect(127, 59, 2, 2, T.gold);
  [[154, T.c_fire || '#9C4C3A'], [161, '#5D7E95'], [168, '#4B4050']].forEach(([x, c]) => { rect(x, 54, 6, 8, c); rect(x, 54, 6, 1, T.gold); rect(x, 61, 6, 1, T.ink); });
  // binder case: a glass-topped cabinet, open binder inside
  rect(4, 76, 40, 26, NEW['wood-lo']); rect(5, 77, 38, 10, mix('#7F97A8', NEW['wood-lo'], 0.55)); rect(8, 79, 14, 7, T.ox); rect(24, 79, 14, 7, T.ox);
  for (let i = 0; i < 3; i++) { rect(9 + i * 4, 80, 3, 5, T.parch2); rect(25 + i * 4, 80, 3, 5, T.parch2); }
  rect(5, 77, 38, 1, 'rgba(243,233,207,.35)'); rect(4, 88, 40, 14, NEW.wood); rect(4, 88, 40, 1, mix(NEW.wood, T.gold, 0.3));
  // door mat and the player at the door, facing in
  rect(76, 104, 28, 9, T.ox2); rect(77, 105, 26, 7, T.ox);
  drawAvatarAt(g, heroOf(prof()), 'up', 1, 90, 110, 1);
  // lamp light falls off from the counter
  const grd = g.createRadialGradient(140, 30, 4, 140, 40, 110);
  grd.addColorStop(0, 'rgba(232,190,120,.22)'); grd.addColorStop(1, 'rgba(12,8,4,.38)');
  g.fillStyle = grd; g.fillRect(0, 0, 180, 113);
}
drawScene();
let idle = 0;
setInterval(() => { if (motion.reduce) return; idle = (idle + 1) % 2; drawScene(idle ? 0 : 1); }, 1330);

// ---------- products ----------
function service() { return shop.listProducts(P.id); }
function ownedCount(ids) { const inv = prof().inventory; return ids.filter((id) => inv[id] > 0).length; }
function ownedMeta(ids) { return ` · owned ${ownedCount(ids)}/${ids.length}`; }
function linkedProduct(h, products = service()) { return h ? products.find((p) => p.set === h.id) || null : null; }
function histStatus(p, svc = linkedProduct(p)) {
  if (svc) return { kind: 'game', text: 'On sale' };
  const list = bySet.get(p.id);
  if (p.lock) return { kind: 'lock', text: p.lock };
  if (!list) return { kind: 'lock', text: 'Card list not indexed' };
  if (p.openable) return { kind: 'sale', text: 'Sample opening' };
  return { kind: 'lock', text: 'Collation not sourced' };
}
function itemHtml({ key, img, name, meta, price, sub, st, locked, cardId }) {
  const thumb = img ? `<img src="${img}" alt="">` : `<span class="thumb" data-card="${cardId}"></span>`;
  return `<button class="item${locked ? ' locked' : ''}" data-key="${esc(key)}">${thumb}<div><div class="nm">${esc(name)}</div><div class="mt">${esc(meta)}</div></div><div class="pr">${esc(price)}<small class="st-${st.kind}">${esc(st.text)}</small></div></button>`;
}
function fanArt(ids, host) {
  const top = ids.slice().sort((a, b) => (RORD[a.rarity] ?? 9) - (RORD[b.rarity] ?? 9)).slice(0, 3);
  top.forEach((c, i) => { const e = makeCard(c.id, { w: 78 }); e.style.left = 6 + i * 16 + 'px'; e.style.top = 4 + i * 12 + 'px'; e.style.rotate = (i - 1) * 6 + 'deg'; host.appendChild(e); });
}
function thumbnails(host, seal = false) {
  host.querySelectorAll('.thumb[data-card]').forEach((t) => { const e = makeCard(t.dataset.card, { w: 40, seal }); e.style.setProperty('--w', '40px'); t.replaceWith(e); });
}
function renderShelf(host) {
  host.className = 'store-shelf';
  const products = service();
  const game = products.filter((p) => p.kind === 'booster' && !p.set);
  const waiting = (prof().unopened || []).filter((u) => u.revealed < u.codes.length);
  const stock = [
    ...game.map((p) => ({ key: 'svc:' + p.id, code: 'Game product', cardId: Object.values(p.pool || {}).flat().slice(-1)[0], name: p.name,
      meta: p.year + ownedMeta(Object.values(p.pool || {}).flat()), price: p.price.toLocaleString() + ' G', st: { kind: 'game', text: 'On sale' } })),
    ...HIST.products.filter((p) => p.kind === 'booster').map((p) => {
      const svc = linkedProduct(p, products);
      return { key: 'hist:' + p.id, code: p.id, img: url('design/' + p.img), name: p.name,
        meta: p.date.slice(0, 4) + ownedMeta((bySet.get(p.id) || []).map((c) => c.id)),
        price: svc ? svc.price.toLocaleString() + ' G' : p.price?.yen ? p.price.yen + ' 円' : '—', st: histStatus(p, svc) };
    })
  ];
  shelf.keys = stock.map((p) => p.key);
  shelf.selected ||= stock[1]?.key || stock[0]?.key;
  const pages = Math.max(1, Math.ceil(stock.length / 4));
  shelf.page = Math.max(0, Math.min(shelf.page, pages - 1));
  const claim = (u, first = false) => {
    const product = products.find((p) => p.id === u.productId), name = product?.name || 'Pack';
    const meta = `${u.revealed} / ${u.codes.length} revealed · already in your collection · Bought`;
    return `<div class="shelf-claim-row"><span class="pack-thumb pack-surface" data-pack-thumb="${esc(u.id)}" aria-hidden="true"></span><span>${first ? '<strong>Your unopened packs</strong>' : ''}<small title="${esc(name + ' · ' + meta)}">${first ? waiting.length + ' waiting · ' : ''}${esc(product?.set || name)} · ${u.revealed} / ${u.codes.length} revealed · Bought</small></span><button data-claim-key data-key="${esc('pack:' + u.id)}" aria-label="${esc('Open ' + name + ' · ' + meta)}">Open</button></div>`;
  };
  host.innerHTML = `<div class="shelf-claim">${waiting.length ? claim(waiting[0], true) : '<div><strong>Your unopened packs</strong><small>0 waiting</small></div>'}${waiting.length > 1 ? `<div class="shelf-claims">${waiting.slice(1).map((u) => claim(u)).join('')}</div>` : ''}</div>
    <div class="shelf-sign"><strong>NEW ARRIVALS</strong><span>Historical packs · 2002–2009</span></div><div class="shelf-stock">${stock.slice(shelf.page * 4, shelf.page * 4 + 4).map((p) => `<button class="shelf-product${p.st.kind === 'lock' ? ' locked' : ''}" data-key="${esc(p.key)}" aria-pressed="${p.key === shelf.selected}"><span class="display-art"><span class="box">${p.img ? `<img src="${esc(p.img)}" alt="${esc(p.code)} packaging">` : `<span data-shelf-card="${esc(p.cardId)}"></span>`}</span><i class="rope"></i></span><span class="price-tag"><span class="tag-head"><b>${esc(p.code)}</b><b>${esc(p.price)}</b></span><span class="tag-title" title="${esc(p.name)}">${esc(p.name)}</span><span class="tag-meta">${esc(p.meta)}</span><span class="tag-state">${esc(p.st.text)}</span></span></button>`).join('')}</div>
    <div class="pager"><button data-shelf-prev ${shelf.page ? '' : 'disabled'}>Previous</button><span aria-live="polite">Shelf ${shelf.page + 1} / ${pages} · ${stock.length} products</span><button data-shelf-next ${shelf.page < pages - 1 ? '' : 'disabled'}>Next</button></div>`;
  for (const thumb of host.querySelectorAll('[data-pack-thumb]')) {
    const pack = waiting.find(p => p.id === thumb.dataset.packThumb);
    const product = products.find(p => p.id === pack.productId);
    createPack({ code: product?.set || (pack.productId.startsWith('year-pack-') ? pack.productId : 'PRACTICE'),
      name: product?.name || 'Pack', count: pack.codes.length - pack.revealed, price: 'bought'
    }).then(wrapper => { if (thumb.isConnected) thumb.replaceChildren(wrapper); });
  }
  host.querySelectorAll('[data-shelf-card]').forEach((t) => t.replaceWith(makeCard(t.dataset.shelfCard, { w: 70, seal: true })));
  for (const [selector, delta] of [['[data-shelf-prev]', -1], ['[data-shelf-next]', 1]]) host.querySelector(selector).onclick = () => {
    finishShelf(); shelf.page += delta; shelfSettings(); sfx('page'); renderShelf(host);
    host.querySelector(selector).focus({ preventScroll: true });
  };
}
function renderBinder(host) {
  const singles = service().filter((p) => p.kind === 'single').map((p) => {
    const id = Object.keys(p.cards)[0], c = card(id), no = c?.printings?.[0]?.no || id;
    return { p, id, c, no, name: nameOf(id), type: c.type === 'evolution_gear' ? 'gear' : c.type,
      races: (c.races || []).map((r) => G.races[r]?.ja || r), civs: c.civs, cost: c.cost,
      rarity: c.printings?.[0]?.rarity || '', price: p.price,
      search: [nameOf(id), id, ...(c.printings || []).map((pr) => pr.no)].join(' ').normalize('NFKC').toLowerCase() };
  }).sort((a, b) => a.no.localeCompare(b.no, 'en', { numeric: true }));
  host.classList.add('binder-singles');
  host.innerHTML = `${binderFilters('single', { divider: true })}
    <div class="binder-results"><div class="result-count" aria-live="polite"></div><div class="pager"><button data-binder-prev>Previous</button><span data-binder-page aria-live="polite"></span><button data-binder-next>Next</button></div><div class="single-items"></div></div>`;
  const rows = host.querySelector('.single-items'), filter = S.binderFilter;
  const previous = host.querySelector('[data-binder-prev]'), next = host.querySelector('[data-binder-next]');
  const divider = host.querySelector('.divider'), paper = host.querySelector('.divider-paper');
  const toggle = host.querySelector('[data-divider-toggle]');
  const openDivider = (open, animate = false) => {
    finishDivider();
    S.dividerOpen = open; divider.hidden = !open;
    toggle.setAttribute('aria-expanded', String(open));
    toggle.textContent = open ? 'Close' : 'Open divider';
    host.querySelector('[data-divider-title]').textContent = open ? 'The singles binder' : 'Singles / index closed';
    const settings = viewerSettings();
    SFX.enabled = settings.sound !== false && settings.volume !== 0;
    SFX.volume = (settings.volume ?? 100) / 100;
    if (open && animate && !reducedDivider.matches && !settings.reduce && !motion.instant && !motion.skipping && settings.speed !== 'instant' && settings.speed !== 0) {
      SFX.unlock(); sfx('page');
      dividerAnimation = paper.animate([{ opacity: .5, transform: 'translateX(-8px)' }, { opacity: 1, transform: 'translateX(0)' }], {
        duration: 249 / (settings.speed || motion.speed), easing: 'steps(3)'
      });
    }
  };
  toggle.onclick = () => openDivider(!S.dividerOpen, true);
  paper.addEventListener('click', finishDivider);
  openDivider(S.dividerOpen);
  function draw() {
    const filtered = filterCards(singles, { ...filter, q: filter.q.normalize('NFKC') }, { owned: (id) => prof().inventory[id] || 0, search: (s) => s.search });
    const pages = Math.max(1, Math.ceil(filtered.length / 30));
    filter.page = Math.max(0, Math.min(filter.page, pages - 1));
    rows.innerHTML = filtered.slice(filter.page * 30, (filter.page + 1) * 30).map(({ p, id, c, no }) => itemHtml({
      key: 'svc:' + p.id, img: '', cardId: id, name: nameOf(id),
      meta: `${no} · ${(c?.civs || []).map((x) => KANJI[x]).join('')} · cost ${c?.cost} · ${c?.printings?.[0]?.rarity || ''}`,
      price: p.price.toLocaleString() + ' G', st: { kind: 'game', text: 'Single' }
    })).join('') || '<p class="status">No matching singles.</p>';
    host.querySelector('[data-binder-page]').textContent = `${filter.page + 1} / ${pages}`;
    host.querySelector('.result-count').textContent = `${filtered.length} matching singles · ${singles.length} in binder`;
    host.querySelectorAll('[data-filter-summary]').forEach((e) => { e.textContent = filterSummary(filter); });
    previous.disabled = filter.page === 0; next.disabled = filter.page === pages - 1;
    rows.scrollTop = 0;
    thumbnails(rows, true);
  }
  wireFilters('single', filter, singles, draw, draw, { root: host });
  previous.onclick = () => { filter.page--; sfx('page'); draw(); };
  next.onclick = () => { filter.page++; sfx('page'); draw(); };
  draw();
}
function renderList() {
  finishDivider();
  finishShelf();
  S.open = null;
  const body = $('#body');
  const l = div('list');
  if (S.tab === 'shelf') {
    renderShelf(l);
  } else if (S.tab === 'counter') {
    const products = service();
    const decks = products.filter((p) => p.kind === 'deck' && p.origin === 'game-designed');
    l.innerHTML = `<div class="lhead"><span>Prepared decks · with play guide</span><span>${decks.length}</span></div>` +
      decks.map((p) => itemHtml({ key: 'svc:' + p.id, img: '', cardId: Object.keys(p.cards)[0], name: p.name, meta: `Game-designed · 40 cards · ${p.year}`, price: p.price.toLocaleString() + ' G', st: { kind: 'game', text: 'On sale' } })).join('') +
      `<div class="lhead"><span>Historical decks</span><span>${HIST.products.filter((p) => p.kind === 'deck').length}</span></div>` +
      HIST.products.filter((p) => p.kind === 'deck').map((p) => { const svc = linkedProduct(p, products), st = histStatus(p, svc); return itemHtml({ key: 'hist:' + p.id, img: url('design/' + p.img), name: p.name, meta: `${p.id} · ${p.date}`, price: svc ? svc.price.toLocaleString() + ' G' : p.price?.yen ? p.price.yen + ' 円' : '—', st, locked: st.kind === 'lock' }); }).join('');
  } else if (S.tab === 'binder') {
    renderBinder(l);
  } else {
    const inv = Object.entries(prof().inventory).filter(([, n]) => n > 0).sort(([a, an], [b, bn]) => bn - an
      || (card(a)?.printings?.[0]?.no || a).localeCompare(card(b)?.printings?.[0]?.no || b, 'en', { numeric: true })
      || nameOf(a).localeCompare(nameOf(b), 'ja'));
    l.innerHTML = `<div class="lhead"><span>The shopkeeper buys back · sample collection</span><span>${inv.length}</span></div>` +
      (inv.length ? inv.map(([id, n]) => { const price = shop.sellPrice(id); return itemHtml({ key: 'sell:' + id, img: '', cardId: id, name: nameOf(id), meta: `Owned ×${n}`, price: price !== null ? price + ' G' : '—', st: { kind: 'sale', text: 'Sell one' } }); }).join('') : '<p class="status">Nothing to sell.</p>');
  }
  body.replaceChildren(l);
  thumbnails(l);
}
function setTab(tab) {
  S.tab = tab; S.open = null;
  document.querySelectorAll('#tabs button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.tab === tab)));
  document.querySelectorAll('.hot').forEach((h) => h.classList.toggle('on', h.dataset.tab === tab));
  sfx('tock'); renderList();
}

// ---------- product sheet ----------
function openSheet(key) {
  finishDivider();
  finishShelf();
  const [src, id] = [key.slice(0, key.indexOf(':')), key.slice(key.indexOf(':') + 1)];
  if (src === 'sell') return sellOne(id);
  if (src === 'pack') return resumePack(id);
  const hist = src === 'hist' ? HIST.products.find((p) => p.id === id) : null;
  const svc = hist ? linkedProduct(hist) : src === 'svc' ? service().find((p) => p.id === id) : null;
  let list;
  if (svc?.kind === 'deck') list = Object.entries(svc.cards).map(([cid, n]) => ({ id: cid, n, no: card(cid)?.printings?.[0]?.no || cid, rarity: card(cid)?.printings?.[0]?.rarity }));
  else if (hist) list = bySet.get(id) || [];
  else if (svc?.kind === 'booster') list = Object.entries(svc.pool).flatMap(([r, ids]) => ids.map((cid) => ({ id: cid, no: card(cid)?.printings?.[0]?.no || cid, rarity: r })));
  else if (svc?.kind === 'single') list = Object.keys(svc.cards).map((cid) => ({ id: cid, no: card(cid)?.printings?.[0]?.no || cid, rarity: card(cid)?.printings?.[0]?.rarity }));
  else list = bySet.get(id) || [];
  const isPack = (svc?.kind || hist?.kind) === 'booster';
  S.open = { key, svc, hist, list, isPack }; S.page = 0;
  const rar = {}; for (const c of list) rar[c.rarity || '?'] = (rar[c.rarity || '?'] || 0) + (c.n || 1);
  const name = hist ? hist.name : svc.kind === 'single' ? nameOf(Object.keys(svc.cards)[0]) : svc.name;
  const st = hist ? histStatus(hist, svc) : { kind: 'game', text: svc.origin === 'game-designed' ? 'Game-designed product. Contents are fixed by this game, not a historical collation.' : 'On sale' };
  const meta = !hist
    ? [['Type', svc.kind === 'deck' ? 'Prepared deck' : svc.kind === 'booster' ? 'Booster · 5 cards' : 'Single card'], ['Year', svc.year], ['Price', svc.price.toLocaleString() + ' G'], ['Cards', svc.kind === 'deck' ? '40' : list.length + ' kinds']]
    : [['Code', hist.id], ['Release', hist.date], ['Type', svc?.kind === 'deck' ? 'Starter / deck · 40 cards' : svc ? 'Booster · 5 cards (game layout: 3 C · 1 U · 1 R/VR/SR)' : hist.kind === 'deck' ? 'Starter / deck' : 'Booster' + (hist.price?.perPack ? ` · ${hist.price.perPack} cards` : '')], ['Price', hist.price?.yen ? `${hist.price.yen} 円 ${hist.price.tax || ''}` : 'Not sourced'], ['Cards', svc?.kind === 'deck' ? `40 cards · ${list.length} kinds` : list.length ? `${list.length} indexed printings` : 'Not indexed']];
  const canBuy = svc && prof().currency >= svc.price;
  const sh = div('sheet');
  sh.innerHTML = `<div class="sh-top"><div class="sh-art">${hist?.img ? `<img src="${url('design/' + hist.img)}" alt="">` : '<div class="fan"></div>'}<i class="wax"></i></div><div>
      <h3 class="sh-name">${esc(name)}</h3><dl>${meta.map(([k, v]) => `<dt>${k}</dt><dd>${esc(v)}</dd>`).join('')}<dt>Rarity</dt><dd class="rarb">${Object.entries(rar).sort((a, b) => (RORD[a[0]] ?? 9) - (RORD[b[0]] ?? 9)).map(([r, n]) => `<span class="${r}">${r} ${n}</span>`).join('') || '—'}</dd></dl>
      <div class="acts2">${svc ? `<button class="bbtn" data-buy ${canBuy ? '' : 'disabled'}>Buy · ${svc.price.toLocaleString()} G</button>` : hist?.openable ? '<button class="bbtn" data-sample>Preview a pack (not saved)</button>' : ''}<button class="bbtn ghost" data-back>Back</button></div></div></div>
    <div class="status${st.kind === 'lock' ? ' lock' : ''}">${esc(st.text)}${hist?.price?.src ? ` · Source: <a href="${hist.price.src}" target="_blank" rel="noopener">dmwiki</a> “${esc(hist.price.quote || '')}”` : ''}${hist ? '<br>' + (svc?.kind === 'deck' ? `Real contents · sources: ${svc.sources.map((s) => `<a href="${esc(s.url)}" target="_blank" rel="noopener" title="${esc(s.quote)}">${esc(new URL(s.url).hostname)}</a>`).join(', ')}<br>${esc(svc.description)}${svc.hasPartial ? `<br>${svc.partialCount} cards are not playable yet (仮)` : ''}${svc.bonus?.length ? '<br>+1 random promo card' : ''}` : svc ? 'Real card list. Pack layout is this game\'s rule; real sealed ratios are not sourced.' : 'Printing checklist only. Sealed contents and quantities are not assumed.') : ''}</div>
    ${svc?.guide ? `<div class="guide"><h4>How to play this deck</h4><p style="margin:0">${esc(svc.guide.summary || '')}</p>${['early', 'middle', 'finish'].map((k) => svc.guide[k]?.length ? `<h4>${k}</h4><ul>${svc.guide[k].map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : '').join('')}</div>` : ''}
    <div class="binder"><h4><span>Every card · ${list.length}${isPack ? ' · owned ' + ownedCount(list.map((c) => c.id)) : ''}</span><span id="pg"></span></h4><div class="pockets" id="pockets"></div><div class="pager"><button data-prev>Previous</button><span id="pgn"></span><button data-next>Next</button></div></div>`;
  if (!hist?.img) fanArt(list, sh.querySelector('.fan'));
  const floor = S.tab === 'shelf' && $('#body .store-shelf');
  if (floor) {
    shelf.selected = key;
    const index = shelf.keys.indexOf(key);
    if (index >= 0) shelf.page = Math.floor(index / 4);
    renderShelf(floor);
    floor.inert = true;
    $('#body .sheet')?.remove();
    sh.classList.add('shelf-sheet');
    $('#body').append(sh);
    const settings = shelfSettings();
    if (!settings.reduce) {
      sfx('swish');
      const box = floor.querySelector('.shelf-product[aria-pressed="true"] .box');
      if (box) shelf.animations.push(box.animate([{ translate: '0 0' }, { translate: '0 -6px' }], { duration: 83 / settings.speed, easing: 'steps(1)' }));
      shelf.animations.push(sh.animate([{ opacity: 0, translate: '0 20px' }, { opacity: 1, translate: '0 0' }], { duration: 166 / settings.speed, delay: 83 / settings.speed, fill: 'both', easing: 'cubic-bezier(.2,.7,.2,1)' }));
    }
    sh.addEventListener('click', finishShelf);
    sh.querySelector('[data-back]').focus({ preventScroll: true });
  } else {
    $('#body').replaceChildren(sh);
    sfx('swish');
    A(sh, [{ translate: '0 24px', opacity: 0 }, { translate: '0 0', opacity: 1 }], 220);
  }
  sh.querySelector('[data-back]').onclick = () => {
    sfx('tock'); renderList();
    if (S.tab === 'shelf') $('#body .shelf-product[aria-pressed="true"]')?.focus({ preventScroll: true });
  };
  sh.querySelector('[data-buy]')?.addEventListener('click', () => buy(svc));
  sh.querySelector('[data-sample]')?.addEventListener('click', () => samplePack(hist));
  sh.querySelector('[data-prev]').onclick = () => turn(-1);
  sh.querySelector('[data-next]').onclick = () => turn(1);
  pockets(false);
}
const PER = 10;
function pockets(animate) {
  const { list, isPack } = S.open, host = $('#pockets');
  if (!host) return;
  const pages = Math.max(1, Math.ceil(list.length / PER));
  S.page = Math.max(0, Math.min(S.page, pages - 1));
  const inv = prof().inventory;
  host.replaceChildren(...list.slice(S.page * PER, S.page * PER + PER).map((c) => {
    const p = div('pocket');
    const e = makeCard(c.id, { w: 70, seal: true });
    if (isPack && !(inv[c.id] > 0)) p.classList.add('unowned');
    p.appendChild(e);
    if (isPack && !(inv[c.id] > 0)) p.appendChild(div('own', 'Not owned'));
    if (inv[c.id] && !c.n) p.appendChild(div('own', '×' + inv[c.id]));
    if (c.n) p.appendChild(div('own', '×' + c.n));
    p.appendChild(div('no', esc(c.no) + (c.rarity ? ' · ' + c.rarity : '')));
    p.onclick = () => inspect(c.id, motion.ov);
    p.oncontextmenu = (ev) => { ev.preventDefault(); inspect(c.id, motion.ov); };
    return p;
  }));
  $('#pgn').textContent = `${S.page + 1} / ${pages}`;
  $('[data-prev]').disabled = S.page === 0; $('[data-next]').disabled = S.page >= pages - 1;
  if (animate) A(host, [{ clipPath: 'inset(0 100% 0 0)' }, { clipPath: 'inset(0 0 0 0)' }], 400, { easing: 'steps(6)' });
}
function turn(d) { S.page += d; sfx('page'); pockets(true); }

// ---------- buying: approved kind-specific delivery, then unchanged motion 18 ----------
async function coins(from, to, n = 10) {
  for (let i = 0; i < n; i++) {
    const c = put(div('coin'), from.x, from.y, motion.ov);
    A(c, [{ translate: '0 0' }, { translate: `${to.x - from.x + (i % 3) * 4}px ${to.y - from.y - Math.floor(i / 3) * 3}px` }], 600, { easing: 'steps(8)', delay: i * 50 }).then(() => c.remove());
    if (i % 2 === 0) sfx('coin', i * 50);
  }
  await wait(600 + n * 50);
}
let buying = false;
let cashierPlayed = false;
function buyAgain(p) {
  return () => {
    const current = service().find((item) => item.id === p.id);
    const reason = !current ? 'No longer on sale' : prof().currency < current.price ? 'Not enough gold' : '';
    return { label: `Buy again · ${(current?.price ?? p.price).toLocaleString()} G`, disabled: !!reason, reason, run: () => buy(current, { skipBuyMotion: true }) };
  };
}
async function buy(p, { skipBuyMotion = false } = {}) {
  if (buying || motion.ov.dataset.opening) return;
  buying = true;
  try {
    const r = shop.purchase(P.id, { requestId: crypto.randomUUID(), productId: p.id, quantity: 1 });
    purse();
    finishShelf();
    const historical = HIST.products.find((h) => h.id === p.set);
    const runCashier = !skipBuyMotion && !cashierPlayed;
    cashierPlayed = true;
    if (runCashier) {
      await playBuyMotion(motion.ov, { kind: p.kind, name: p.kind === 'single' ? nameOf(Object.keys(p.cards)[0]) : p.name,
        code: p.set || 'PRACTICE', paid: r.paid, img: historical?.img ? url('design/' + historical.img) : null,
        cardId: p.kind === 'booster' ? Object.values(p.pool || {}).flat().slice(-1)[0] : Object.keys(p.cards)[0] });
    } else if (!r.packIds?.length) {
      sfx('coin');
      F.stamp(`-${r.paid.toLocaleString()} G`, 270, 300, '', motion.ov);
      setTimeout(() => motion.ov.querySelectorAll('.stamp').forEach((s) => s.remove()), 700);
    }
    buying = false;
    if (r.packIds?.length) { const pack = prof().unopened.find((x) => x.id === r.packIds[0]); await openPack(motion.ov, { name: p.name, again: buyAgain(p), code: p.set || (p.id.startsWith('year-pack-') ? p.id : 'PRACTICE'), drawn: pack.codes.map((id) => ({ id, rarity: card(id)?.printings?.[0]?.rarity || 'C' })), price: p.price + ' G', onReveal: () => shop.reveal(P.id, { requestId: crypto.randomUUID(), packId: pack.id }) }); }
    openSheet(p.set ? 'hist:' + p.set : 'svc:' + p.id);
  } catch (err) {
    motion.ov.replaceChildren();
    const status = $('#body .status');
    if (status) status.textContent = err.message;
  } finally { buying = false; purse(); }
}
async function samplePack(h) {
  // Sample only: the draft's preview pools, seeded; the real shop would sell this after a collation rule is approved.
  const pool = HIST.pools[h.id], R = mulberry(Date.now() & 0xffff);
  const byR = (r) => pool.filter((c) => c.rarity === r);
  const pick = (r) => { const a = byR(r); return a[Math.floor(R() * a.length)]; };
  const slot = R(); const top = slot < 0.1 ? 'SR' : slot < 0.3 ? 'VR' : 'R';
  const draw = [pick('C'), pick('C'), pick('C'), pick('U'), pick(top)].filter(Boolean);
  const toId = (c) => cards.find((x) => x.printings?.some((p) => 'JP-' + p.no === c.no || p.no === c.no))?.id;
  await openPack(motion.ov, { name: h.name, code: h.id, drawn: draw.map((c) => ({ id: toId(c), rarity: c.rarity })).filter((c) => c.id), price: (h.price?.yen || '?') + ' 円' });
}
async function resumePack(id) {
  const pack = prof().unopened.find((x) => x.id === id);
  if (!pack) return renderList();
  const product = service().find((p) => p.id === pack.productId);
  const name = product?.name || 'Pack';
  await openPack(motion.ov, { name, again: product ? buyAgain(product) : null, code: product?.set || (pack.productId.startsWith('year-pack-') ? pack.productId : 'PRACTICE'), drawn: pack.codes.slice(pack.revealed).map((cid) => ({ id: cid, rarity: card(cid)?.printings?.[0]?.rarity || 'C' })), price: 'bought', onReveal: () => shop.reveal(P.id, { requestId: crypto.randomUUID(), packId: pack.id }) });
  renderList();
}
async function sellOne(id) {
  const r = shop.sell(P.id, { requestId: crypto.randomUUID(), code: id, count: 1 });
  await coins({ x: 400, y: 120 }, { x: 490, y: 22 }, 6);
  purse(); F.stamp(`+${r.earned} G`, 270, 300, '', motion.ov); sfx('chime');
  setTimeout(() => motion.ov.querySelectorAll('.stamp').forEach((s) => s.remove()), 900);
  renderList();
}

// ---------- wiring ----------
document.querySelectorAll('[data-tab]').forEach((b) => b.addEventListener('click', (e) => { e.stopPropagation(); SFX.unlock(); setTab(b.dataset.tab); }));
$('#body').addEventListener('click', (e) => { const it = e.target.closest('.item, .shelf-product, [data-claim-key]'); if (it) { SFX.unlock(); openSheet(it.dataset.key); } });
let leaving = false;
$('#h-door').addEventListener('click', async () => {
  if (leaving) return;
  leaving = true;
  sfx('thunk');
  const f = put(div('fade'), 0, 0, motion.ov);
  await A(f, [{ opacity: 0 }, { opacity: 1 }], 332, { easing: 'steps(4)' });
  go('town', { at: 'shop' });
});
// Escape: close the topmost scan or product sheet before returning to town.
const { bindEscape } = await import('../core/esc-back.js');
bindEscape({
  blocked: () => leaving,
  layers: () => {
    const inspect = [...motion.ov.querySelectorAll('.inspect')].at(-1);
    const back = $('#body [data-back]');
    return [inspect && (() => inspect.click()), motion.ov.children.length && (() => {}), back && (() => back.click())];
  },
  back: () => () => $('#h-door').click()
});
purse();
// review deep links: ?tab=counter&open=svc:classic-fire-nature
const Q = new URLSearchParams(location.search);
setTab(Q.get('tab') || 'shelf');
if (Q.get('open')) openSheet(Q.get('open'));
hideLoader(stage);
