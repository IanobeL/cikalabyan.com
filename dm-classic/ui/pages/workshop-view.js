// Deck builder layout B, ported from the approved design/deck-builder.html. Loaded by workshop.js after it
// fills window.DECK_DATA from the real collection; saving goes through window.WORKSHOP (services/deck-library.js).

(async () => {
  'use strict';
  const EASE = 'cubic-bezier(.2,.7,.2,1)', FRAME = 83;
  const GOLD = '#C9A45A', INK = '#2A2119', PARCH = '#D8C7A2';
  const CIV_ORDER = ['light', 'water', 'darkness', 'fire', 'nature'];
  const KANJI = { light: '光', water: '水', darkness: '闇', fire: '火', nature: '自' };
  const CIVN = { light: 'Light', water: 'Water', darkness: 'Darkness', fire: 'Fire', nature: 'Nature' };
  const TYPEN = { creature: 'Creature', evolution: 'Evolution', spell: 'Spell', gear: 'Cross gear', castle: 'Castle' };
  const DECK_MAX = 40, COPY_MAX = 4, PAGE = 15;

  // Effect icons (ui/core/effect-icons.js, an ES module): a classic script loads it with a dynamic import, resolved against this file.
  const { iconGroup } = await import('../core/effect-icons.js');
  const { bindEscape } = await import('../core/esc-back.js');

  const D = window.DECK_DATA;
  const byId = new Map(D.cards.map((c) => [c.id, c]));
  const OWNED = D.owned;
  const ownedCards = D.cards.filter((c) => OWNED[c.id]);

  const $ = (s) => document.querySelector(s);
  const stage = $('#stage'), fx = $('#fx'), ov = $('#ov');
  const W = window.WORKSHOP;
  const dismissals = new WeakMap();
  bindEscape({
    layers: () => {
      const top = [...ov.querySelectorAll('.inspect, .menu, .prompt-box')].at(-1);
      return [top && (() => { const close = dismissals.get(top); if (close) close(); else top.remove(); })];
    },
    back: () => () => stage.querySelector('[data-act="back"]').click()
  });
  const { boot, viewerSettings } = await import('../core/boot.js');
  const { hideLoader } = await import('../core/loader.js');
  const G = await boot();
  const { deckCover } = await import('../../services/deck-library.js');
  const { art: coverArt, scanOf } = await import('../core/cards.js');
  const { SFX: coinSound } = await import('../core/sfx.js');
  coinSound.enabled = W.sound;
  coinSound.volume = (viewerSettings().volume ?? 100) / 100;
  const S = { view: 'b', reduce: W.reduce };
  let K = 1;

  // ---------- sound: warm retro, procedural (DESIGN-GUIDELINE.md §8), the table subset of the motion board ----------
  const SFX = (() => {
    let ctx = null, lp = null, noise = null, on = true;
    function init() {
      if (ctx) return true;
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return false;
      ctx = new AC();
      const out = ctx.createGain(); out.gain.value = 0.5;
      lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 3400; lp.Q.value = 0.5;
      lp.connect(out); out.connect(ctx.destination);
      noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
      const d = noise.getChannelData(0);
      let s = 7;
      for (let i = 0; i < d.length; i++) { s = (s * 16807) % 2147483647; d[i] = (s / 2147483647) * 2 - 1; }
      return true;
    }
    function env(g, t, a, peak, dcy) { g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + a); g.gain.exponentialRampToValueAtTime(0.0001, t + a + dcy); }
    function tone(type, f0, f1, t, a, dcy, peak) {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = type; o.frequency.setValueAtTime(f0, t);
      if (f1 && f1 !== f0) o.frequency.exponentialRampToValueAtTime(f1, t + a + dcy);
      env(g, t, a, peak, dcy); o.connect(g); g.connect(lp); o.start(t); o.stop(t + a + dcy + 0.05);
    }
    function nz(t, dcy, peak, type, f0, f1, q, a = 0.004) {
      const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
      s.buffer = noise; s.loop = true; f.type = type; f.frequency.setValueAtTime(f0, t);
      if (f1) f.frequency.exponentialRampToValueAtTime(f1, t + a + dcy);
      f.Q.value = q || 0.8; env(g, t, a, peak, dcy);
      s.connect(f); f.connect(g); g.connect(lp); s.start(t, Math.random() * 0.6); s.stop(t + a + dcy + 0.05);
    }
    function sub(t, f0, f1, dcy, peak) { tone('sine', f0, f1, t, 0.006, dcy, peak); }
    const C = {
      click: (t) => { const p = 0.9 + Math.random() * 0.2; tone('triangle', 560 * p, 340 * p, t, 0.002, 0.05, 0.12); nz(t, 0.022, 0.13, 'bandpass', 1500 * p, 1000, 2.2); },
      tick: (t) => { tone('triangle', 1250, 900, t, 0.002, 0.03, 0.05); nz(t, 0.016, 0.05, 'highpass', 2600); },
      slide: (t) => { nz(t, 0.14, 0.07, 'bandpass', 420, 900, 1.2, 0.02); tone('triangle', 300, 260, t + 0.13, 0.002, 0.04, 0.05); },
      swish: (t) => nz(t, 0.16, 0.2, 'bandpass', 800, 2300, 1.1),
      // Page turns: the swish stretched to a one-second sweep (user choice 2026-10-27).
      page: (t) => nz(t, 1, 0.2, 'bandpass', 800, 2300, 1.1),
      thunk: (t) => { sub(t, 150, 62, 0.22, 0.42); nz(t, 0.06, 0.16, 'lowpass', 800); },
      wax: (t) => { sub(t, 112, 46, 0.34, 0.62); nz(t, 0.09, 0.2, 'lowpass', 460); }
    };
    return {
      play(name) {
        if (!on || !C[name] || !init()) return;
        if (ctx.state === 'suspended') ctx.resume();
        C[name](ctx.currentTime + 0.01);
      },
      set enabled(v) { on = v; }
    };
  })();
  const sfx = (n) => SFX.play(n);

  // ---------- timing ----------
  const dur = (ms) => Math.max(1, ms * (S.reduce ? 0.25 : 1));
  function A(el, kf, ms, o = {}) {
    const a = el.animate(kf, { duration: dur(ms), easing: o.easing || EASE, fill: o.fill || 'both', delay: o.delay ? dur(o.delay) : 0, iterations: o.iter || 1 });
    return a.finished.catch(() => {});
  }
  const wait = (ms) => new Promise((r) => setTimeout(r, dur(ms)));
  function div(cls, html = '') { const d = document.createElement('div'); d.className = cls; d.innerHTML = html; return d; }
  function put(el, x, y, layer = fx) { el.style.left = x + 'px'; el.style.top = y + 'px'; layer.appendChild(el); return el; }
  function rel(el) {
    const s = stage.getBoundingClientRect(), r = el.getBoundingClientRect();
    const x = (r.left - s.left) / K, y = (r.top - s.top) / K, w = r.width / K, h = r.height / K;
    return { x, y, w, h, cx: x + w / 2, cy: y + h / 2 };
  }
  const esc = (s) => String(s).replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));

  // ---------- art: crop the first-generation artwork, then pixelate warm (as in the motion board) ----------
  const { ART_W, ART_H, artCrop, warmPixels } = await import('../art/card-pixels.js');
  const artCache = {};
  function art(card) {
    if (artCache[card.img]) return artCache[card.img];
    artCache[card.img] = new Promise((res) => { const im = new Image(); im.onload = () => res(im); im.onerror = () => res(null); im.src = card.img; }).then((im) => {
      const c = document.createElement('canvas'); c.width = ART_W; c.height = ART_H;
      const x = c.getContext('2d');
      if (!im) { x.fillStyle = INK; x.fillRect(0, 0, ART_W, ART_H); return c; }
      const box = artCrop(card.type);
      x.drawImage(im, box[0] * im.naturalWidth, box[1] * im.naturalHeight, box[2] * im.naturalWidth, box[3] * im.naturalHeight, 0, 0, ART_W, ART_H);
      try {
        const d = x.getImageData(0, 0, ART_W, ART_H), a = d.data;
        warmPixels(a);
        x.putImageData(d, 0, 0);
      } catch (e) { c.dataset.fallback = '1'; }
      return c;
    });
    return artCache[card.img];
  }
  function paint(canvas, card) { art(card).then((src) => { canvas.getContext('2d').drawImage(src, 0, 0); if (src.dataset.fallback) canvas.dataset.fallback = '1'; }); }

  // ---------- cards ----------
  function foot(c, w) {
    if (c.type === 'gear') return '<span class="tag">クロスギア</span>';
    if (c.type === 'castle') return '<span class="tag">城</span>';
    const icons = iconGroup({ abilities: c.ab }, w);
    if (c.type === 'spell') return '<span class="tag">呪文</span>' + icons;
    return icons + `<span class="pow">${esc(c.power)}</span>`;
  }
  function cardEl(c, w, cls = '') {
    const el = document.createElement('div'), multi = c.civs.length > 1;
    el.className = 'card' + (w < 90 ? ' sm' : '') + (cls ? ' ' + cls : '');
    el.style.setProperty('--w', w + 'px');
    el.dataset.id = c.id;
    el.tabIndex = 0; el.setAttribute('role', 'button'); el.setAttribute('aria-label', c.name + ' · Card actions'); el.setAttribute('aria-haspopup', 'dialog');
    el.innerHTML = `<div class="face civ-${c.civs[0]}${multi ? ' multi' : ''}"${multi ? ` style="--civ2:var(--c-${c.civs[1]})"` : ''}>` +
      `<div class="panel ${c.type === 'evolution' ? 'creature' : c.type}"><div class="plate"><b class="gem">${c.cost}</b><span class="name">${esc(c.name)}</span>${c.type === 'evolution' ? '<em class="evo">進化</em>' : ''}</div>` +
      `<div class="art"><canvas width="${ART_W}" height="${ART_H}"></canvas></div><div class="foot">${foot(c, w)}</div></div></div>` +
      (c.full ? '' : '<span class="kari" title="Partial: collectible only, not playable yet">仮</span>');
    paint(el.querySelector('canvas'), c);
    return el;
  }


  // ---------- the deck model ----------
  let decks = [], cur = 0, counts = {}, deckName = '', cover = null, dirty = false;
  function loadSamples() { decks = D.decks.map((d) => ({ ...d, cover: G.profile().decks.find((x) => x.id === d.id)?.cover, cards: { ...d.cards } })); if (!decks.length) decks.push({ id: null, name: '新しいデッキ', cards: {} }); openDeck(Math.max(0, decks.findIndex((d) => d.id === W.open))); }
  function openDeck(i) { cur = i; counts = { ...decks[i].cards }; deckName = decks[i].name; const c = deckCover(counts, decks[i].cover, G.cardRegistry); cover = c?.manual ? c.id : null; dirty = false; }
  const sumOf = (o) => Object.values(o).reduce((a, b) => a + b, 0);
  const total = () => sumOf(counts);
  const inDeck = (id) => counts[id] || 0;
  const limit = (id) => Math.min(COPY_MAX, OWNED[id] || 0);
  // A deck may go over 40 while it is being built; it is only playable at exactly 40.
  function whyNot(id) {
    if (inDeck(id) >= COPY_MAX) return 'At most 4 copies of a card';
    if (inDeck(id) >= (OWNED[id] || 0)) return `You own ${OWNED[id] || 0} ${OWNED[id] === 1 ? 'copy' : 'copies'}`;
    return null;
  }
  function addCard(id) { const why = whyNot(id); if (why) return why; counts[id] = inDeck(id) + 1; changed(); return null; }
  function removeCard(id) {
    if (!inDeck(id)) return false;
    counts[id] -= 1;
    if (!counts[id]) {
      delete counts[id];
      if (cover === id) { cover = null; toast('Cover card removed; automatic cover selected.'); }
    }
    changed(); return true;
  }
  // Every edit is kept: a quiet save half a second after the last change, and on leaving the page.
  let saveT = 0;
  function changed() { dirty = true; clearTimeout(saveT); saveT = setTimeout(flush, 500); }
  function flush() {
    clearTimeout(saveT);
    if (!dirty || (!decks[cur].id && !total())) return;
    const name = (deckName || '').trim() || '無名のデッキ';
    try { const saved = W.save({ id: decks[cur].id, name, cards: { ...counts }, cover }, false); decks[cur] = saved; dirty = false; }
    catch (err) { toast(err.message, true); return; }
    document.querySelectorAll('[data-act="save"]').forEach((b) => b.classList.remove('due'));
  }
  addEventListener('pagehide', flush);
  function stats() {
    const st = { total: 0, types: {}, civs: {}, curve: Array(8).fill(0), trig: 0, full: 0 };
    for (const [id, n] of Object.entries(counts)) {
      const c = byId.get(id);
      st.total += n;
      st.types[c.type] = (st.types[c.type] || 0) + n;
      for (const v of c.civs) st.civs[v] = (st.civs[v] || 0) + n;
      st.curve[Math.min(8, Math.max(1, c.cost)) - 1] += n;
      if (c.kw.st) st.trig += n;
      if (c.full) st.full += n;
    }
    return st;
  }
  const deckCards = () => Object.keys(counts).map((id) => byId.get(id)).sort(byCost);
  function statusText(n) {
    if (n === DECK_MAX) return ['ok', '40 cards', 'ready to play'];
    if (n < DECK_MAX) return ['short', n + ' cards', (DECK_MAX - n) + ' short'];
    return ['short', n + ' cards', (n - DECK_MAX) + ' over'];
  }
  function typeLine(st) {
    const parts = [];
    if (st.types.creature) parts.push(st.types.creature + ' creature' + (st.types.creature > 1 ? 's' : ''));
    if (st.types.evolution) parts.push(st.types.evolution + ' evolution');
    if (st.types.spell) parts.push(st.types.spell + ' spell' + (st.types.spell > 1 ? 's' : ''));
    return parts.join(' · ') || 'No cards yet';
  }

  // ---------- shared feedback ----------
  function toast(text, bad) {
    const t = put(div('toast' + (bad ? ' bad' : ''), esc(text)), 0, 136, ov);
    t.style.left = '50%';
    A(t, [{ opacity: 0 }, { opacity: 1 }], FRAME * 2, { easing: 'steps(2)' });
    setTimeout(() => A(t, [{ opacity: 1 }, { opacity: 0 }], FRAME * 3, { easing: 'steps(3)' }).then(() => t.remove()), 1300);
  }
  function nudge(el, why) {
    sfx('thunk');
    A(el, [{ translate: '0 0' }, { translate: '-2px 0' }, { translate: '2px 0' }, { translate: '-2px 0' }, { translate: '0 0' }], 200, { easing: 'steps(4)', fill: 'none' });
    toast(why, true);
  }
  function dust(r) {
    const jobs = [];
    for (let i = 0; i < 8; i++) {
      const p = put(div('px'), r.cx - 2, r.cy - 2);
      p.style.background = [PARCH, '#B9AE97', GOLD][i % 3];
      const ang = (i / 8) * Math.PI * 2 + Math.random() * 0.5, d = 14 + Math.random() * 12;
      jobs.push(A(p, [{ translate: '0 0', opacity: 1 }, { translate: `${Math.cos(ang) * d}px ${Math.sin(ang) * d * 0.7 - 4}px`, opacity: 0 }], FRAME * 4, { easing: 'steps(4)' }).then(() => p.remove()));
    }
    return Promise.all(jobs);
  }
  async function fly(c, from, to, ms = 300) {
    const g = put(cardEl(c, 70, 'ghost'), from.x, from.y);
    g.style.transformOrigin = '0 0';
    const s0 = from.w / 70, s1 = Math.max(0.2, Math.min(to.w / 70, to.h / 98));
    await A(g, [{ translate: '0 0', scale: String(s0), opacity: 1 }, { translate: `${to.x - from.x}px ${to.y - from.y}px`, scale: String(s1), opacity: 0.9 }], ms);
    g.remove();
  }
  function wipe(el, dir = 1) {
    sfx('page');
    return A(el, [{ clipPath: dir > 0 ? 'inset(0 0 0 100%)' : 'inset(0 100% 0 0)' }, { clipPath: 'inset(0 0 0 0)' }], 400, { easing: 'steps(6)', fill: 'none' });
  }
  function seal() {
    // Ledger bookplate (design/saved-stamp.html B): 3f slide, 4f hold, 2f clear.
    sfx('slide');
    const s = put(div('bookplate', `Saved · ${esc(deckName)} · ${total()} cards`), 112, 344, ov);
    A(s, [{ translate: '24px 0', opacity: 0 }, { translate: '0 0', opacity: 1 }], FRAME * 3, { easing: 'steps(3)' });
    setTimeout(() => A(s, [{ opacity: 1 }, { opacity: 0 }], FRAME * 2, { easing: 'steps(2)' }).then(() => s.remove()), FRAME * 7);
  }
  function ask(text, buttons) {
    return new Promise((resolve) => {
      const scrim = put(div('scrim'), 0, 0, ov);
      const box = put(div('prompt-box', `<div>${text}</div><div class="acts"></div>`), 0, 0, ov);
      box.style.left = ''; box.style.top = '';
      const acts = box.querySelector('.acts');
      const done = (v) => { scrim.remove(); box.remove(); resolve(v); };
      dismissals.set(box, () => done(null));
      buttons.forEach(([label, value, cls]) => {
        const b = document.createElement('button'); b.type = 'button'; b.className = cls || 'ink-btn'; b.textContent = label;
        b.addEventListener('click', () => { sfx('tick'); done(value); });
        acts.appendChild(b);
      });
      scrim.addEventListener('click', () => done(null));
      A(box, [{ opacity: 0 }, { opacity: 1 }], FRAME * 2, { easing: 'steps(2)' });
      acts.querySelector('button').focus();
    });
  }
  function menu(anchor, items) {
    const r = rel(anchor);
    const scrim = put(div('scrim'), 0, 0, ov); scrim.style.background = 'transparent';
    const m = put(div('menu'), Math.min(r.x, 540 - 12 - Math.max(200, r.w)), r.y + r.h + 4, ov);
    m.style.minWidth = Math.max(200, r.w) + 'px';
    m.setAttribute('role', 'dialog'); m.setAttribute('aria-label', 'Deck actions');
    const close = () => { scrim.remove(); m.remove(); anchor.focus(); };
    dismissals.set(m, close);
    items.forEach((it) => {
      const b = document.createElement('button'); b.type = 'button'; b.className = it.cls || '';
      b.innerHTML = it.html;
      b.disabled = !!it.disabled;
      b.addEventListener('click', () => { close(); it.run(); });
      m.appendChild(b);
    });
    m.style.maxHeight = '800px';
    m.style.top = Math.max(12, Math.min(r.y + r.h + 4, 948 - m.offsetHeight)) + 'px';
    m.addEventListener('keydown', (e) => {
      const buttons = [...m.querySelectorAll('button:not(:disabled)')];
      if (['Tab', 'ArrowDown', 'ArrowUp'].includes(e.key)) {
        e.preventDefault();
        const step = e.key === 'ArrowUp' || (e.key === 'Tab' && e.shiftKey) ? -1 : 1;
        buttons[(buttons.indexOf(document.activeElement) + step + buttons.length) % buttons.length]?.focus();
      }
    });
    scrim.addEventListener('click', close);
    sfx('tick');
    A(m, [{ clipPath: 'inset(0 0 100% 0)' }, { clipPath: 'inset(0 0 0 0)' }], FRAME * 2, { easing: 'steps(3)', fill: 'none' });
    m.querySelector('button:not(:disabled)').focus();
    return m;
  }

  // Cover metadata never changes the card counts.
  const coverImages = new Map();
  function sleeve(d, width = 44) {
    const chosen = deckCover(d.cards, d.cover, G.cardRegistry), c = byId.get(chosen?.id);
    const civ = CIV_ORDER.find((v) => Object.keys(d.cards).some((id) => d.cards[id] > 0 && byId.get(id)?.civs.includes(v)));
    return `<span class="cover-token small-cover" style="--cover-w:${width}px;--sleeve:var(${civ ? '--c-' + civ : '--gold-lo'})" title="${esc(c?.name || 'No cover')}"><span class="deck-object"><canvas width="52" height="43" data-cover="${esc(chosen?.id || '')}" role="img" aria-label="${esc(c?.name || 'No cover')}" hidden></canvas><span class="cover-crest"><b>DM</b><span>${esc(c?.name || 'No cover')}</span></span></span></span>`;
  }
  function paintCovers(root) {
    for (const cv of root.querySelectorAll('canvas[data-cover]')) {
      const c = G.cardRegistry.resolve(cv.dataset.cover), src = scanOf(c);
      if (!src) { cv.dataset.loaded = 'fallback'; continue; }
      if (!coverImages.has(src)) coverImages.set(src, new Promise((resolve) => {
        const im = new Image(); im.onload = () => resolve(coverArt(c)); im.onerror = () => resolve(null); im.src = src;
      }));
      coverImages.get(src).then((image) => {
        cv.dataset.loaded = image ? 'true' : 'fallback';
        if (!image) return;
        cv.getContext('2d').drawImage(image, 0, 0); cv.hidden = false; cv.nextElementSibling.hidden = true;
      });
    }
  }
  function setCover(id) {
    const chosen = deckCover(counts, id, G.cardRegistry);
    cover = chosen?.manual ? chosen.id : null;
    changed(); render(); sfx('tick');
    toast(cover ? 'Deck cover selected.' : 'Automatic cover selected.');
  }
  function cardActions(anchor) {
    const id = anchor.dataset.id;
    menu(anchor, [
      { html: 'Set as deck cover', disabled: !inDeck(id), run: () => setCover(id) },
      { html: 'Use automatic cover', run: () => setCover(null) },
      { html: 'Inspect card', run: () => inspect(id) },
      { html: 'Add one copy', disabled: !!whyNot(id), run: () => { addCard(id); render(); } },
      { html: 'Remove one copy', disabled: !inDeck(id), run: () => { removeCard(id); render(); } },
      { html: 'Cancel', run: () => {} }
    ]);
  }

  // ---------- inspector: the full scan, labels and abilities written from the tags ----------
  const LABEL = { beater: 'Beater', finisher: 'Finisher', aggro: 'Aggro', draw: 'Draw', defense: 'Defense', blocker: 'Blocker', blocker_hate: 'Anti-blocker', mass_removal: 'Mass removal', removal: 'Removal', shield_trigger: 'Shield trigger', tempo: 'Tempo', trigger_denial: 'Trigger denial', evolution: 'Evolution', mana_hate: 'Mana attack', extra_turn: 'Extra turn', self_loss: 'Self-loss risk', gear: 'Cross gear', ninja: 'Ninja', protection: 'Protection', ramp: 'Ramp' };
  const KWT = {
    blocker: 'Blocker', speed_attacker: 'Speed attacker', shield_trigger: 'Shield trigger', slayer: 'Slayer', unblockable: "Can't be blocked",
    cannot_attack: "Can't attack", cannot_attack_player: "Can't attack players", must_attack: 'Attacks each turn if able', attack_untapped: 'Can attack untapped creatures',
    tapped_in_mana: 'Enters the mana zone tapped', cross_gear: 'Cross gear', charger: 'Charger'
  };
  const ON = { enter: 'When it enters', cast: 'When cast', attack: 'When it attacks', destroyed: 'When it is destroyed', turn_end: 'At the end of your turn', turn_start: 'At the start of your turn', block: 'When it blocks', battle_win: 'When it wins a battle', leave: 'When it leaves', break_shield: 'When it breaks a shield' };
  const TO = { grave: "into its owner's graveyard", mana: "into its owner's mana zone", hand: "into its owner's hand", shield: 'into the shields', deck_bottom: 'on the bottom of the deck', deck_top: 'on top of the deck' };
  function selEN(s = {}) {
    if (s.self) return 'this creature';
    const dyn = (v) => (typeof v === 'object' ? 'one per card' : v);
    const n = s.count === 'all' ? 'all' : s.upTo ? `up to ${dyn(s.upTo)}` : typeof s.count === 'object' ? dyn(s.count) : s.count > 1 ? String(s.count) : '1';
    const who = s.side === 'opp' ? "of your opponent's" : s.side === 'self' ? 'of your' : '';
    const zone = s.zone === 'mana' ? 'mana cards' : s.zone === 'hand' ? 'cards in hand' : s.zone === 'deck' ? 'cards from the deck' : s.zone === 'shield' ? 'shields' : s.zone === 'grave' ? 'cards in the graveyard' : (s.type === 'spell' ? 'spells' : 'creatures');
    const bits = [];
    if (s.civ) bits.push(CIVN[s.civ] || s.civ);
    if (s.has) bits.push(`with ${KWT[s.has] || s.has}`);
    if (Array.isArray(s.power)) bits.push(`with power ${s.power[0] || 0}–${s.power[1] || '∞'}`);
    else if (s.power) bits.push(`with power ${s.power}`);
    if (s.tapped === true) bits.push('tapped'); if (s.tapped === false) bits.push('untapped');
    return [n, who, zone, ...bits].filter(Boolean).join(' ');
  }
  function doEN(d) {
    if (!d) return '';
    if (d.seq) return d.seq.map(doEN).join(', then ');
    if (d.may) return 'you may ' + doEN(d.may);
    switch (d.op) {
      case 'draw': return d.upTo ? `draw up to ${typeof d.upTo === 'object' ? 'a counted number of' : d.upTo} cards` : `draw ${d.n} card${d.n > 1 ? 's' : ''}`;
      case 'destroy': return `destroy ${selEN(d.sel)}`;
      case 'move': return `put ${selEN(d.sel)} ${TO[d.to] || 'into ' + d.to}`;
      case 'tap': return `tap ${selEN(d.sel)}`;
      case 'untap': return `untap ${selEN(d.sel)}`;
      case 'power': return `${selEN(d.sel)} get${d.n > 0 ? 's +' : 's '}${d.n} power${d.until ? ' this turn' : ''}`;
      case 'discard_random': return 'your opponent discards a card at random';
      default: return (d.op || '?').replace(/_/g, ' ');
    }
  }
  function abEN(a) {
    if (a.kw === 'breaker') return a.n === 'all' ? 'Breaks all shields' : a.n === 3 ? 'Triple breaker' : 'Double breaker';
    if (a.kw === 'power_attacker') return `Power attacker +${a.n}`;
    if (a.kw === 'evolution') return 'Evolution';
    if (a.kw) return KWT[a.kw] || a.kw.replace(/_/g, ' ');
    if (a.on) return `${ON[a.on] || a.on}: ${a.may ? 'you may ' : ''}${doEN(a.do)}`;
    if (a.static) return `Always: ${a.static.replace(/_/g, ' ')}`;
    if (a.replace) return 'Replacement effect';
    return 'Special';
  }
  function inspect(id) {
    const c = byId.get(id);
    const meta = [c.civs.map((x) => KANJI[x]).join('/'), TYPEN[c.type] || c.type, 'Cost ' + c.cost, c.power ? 'Power ' + c.power : '', c.rarity].filter(Boolean).join(' · ');
    const box = div('inspect', `<div class="insp"><img src="${c.img}" alt="${esc(c.name)}"><div><h3>${esc(c.name)}</h3>` +
      `<div class="meta">${esc(meta)}${c.races.length ? ' · ' + esc(c.races.join(' / ')) : ''}</div>` +
      `<div class="state ${c.full ? 'full' : 'part'}">${c.full ? 'Fully playable' : 'Partial: only part of its text plays yet'}</div>` +
      (c.labels.length ? `<div class="lbls">${c.labels.map((l) => `<span>${LABEL[l] || l}</span>`).join('')}</div>` : '') +
      `<h4>Abilities · from tags</h4><ul>${c.ab.length ? c.ab.map((a) => `<li>${esc(abEN(a))}</li>`).join('') : '<li>No abilities</li>'}</ul>` +
      `<div class="own">In deck ${inDeck(id)} · owned ${OWNED[id] || 0}</div><button class="ink-btn" type="button" data-quick-buy></button><div class="meta" data-buy-reason aria-live="polite"></div></div></div>`);
    const buy = box.querySelector('[data-quick-buy]'), reason = box.querySelector('[data-buy-reason]');
    const refresh = () => {
      const single = G.shop.listProducts(G.profileId).find((p) => p.kind === 'single' && p.cards[id]);
      const price = single ? single.price * 2 : null;
      buy.textContent = price === null ? 'Buy 1' : `Buy 1 · ${price.toLocaleString()} G`;
      reason.textContent = !single ? 'Not in the binder case yet' : G.profile().currency < price ? 'Not enough gold' : '';
      buy.disabled = !!reason.textContent;
      buy.title = reason.textContent;
      box.querySelector('.own').textContent = `In deck ${inDeck(id)} · owned ${OWNED[id] || 0}`;
    };
    buy.addEventListener('click', (e) => {
      e.stopPropagation();
      if (buy.disabled) return;
      buy.disabled = true;
      try {
        G.shop.buySingle(G.profileId, { requestId: crypto.randomUUID(), code: id, premium: 2 });
        const inventory = G.profile().inventory;
        for (const key of Object.keys(OWNED)) delete OWNED[key];
        for (const [code, count] of Object.entries(inventory)) {
          const canonical = G.cardRegistry.canonicalize(code) || code;
          OWNED[canonical] = (OWNED[canonical] || 0) + count;
        }
        ownedCards.splice(0, ownedCards.length, ...D.cards.filter((c) => OWNED[c.id]));
        coinSound.unlock(); coinSound.play('coin');
        render(); refresh();
      } catch (err) { refresh(); reason.textContent = err.message; }
    });
    refresh();
    put(box, 0, 0, ov);
    sfx('swish');
    A(box, [{ opacity: 0 }, { opacity: 1 }], FRAME * 2, { easing: 'steps(2)' });
    box.addEventListener('click', (e) => { if (!e.target.closest('[data-quick-buy], [data-buy-reason]')) box.remove(); });
    // The scan is the printed text: a click zooms it to fill the screen, any click puts it back.
    box.querySelector('.insp img').addEventListener('click', (e) => {
      e.stopPropagation();
      const z = div('inspect scan-zoom', `<img src="${c.img}" alt="${esc(c.name)}">`);
      put(z, 0, 0, ov);
      sfx('swish');
      A(z.firstChild, [{ scale: 0.6, opacity: 0 }, { scale: 1, opacity: 1 }], FRAME * 2, { easing: 'steps(2)' });
      z.addEventListener('click', (ev) => { ev.stopPropagation(); z.remove(); });
    });
  }
  // Mouse keeps quick add/remove; right-click, touch and keyboard share the action menu.
  let swallow = false, pressT = 0, touchCard = null;
  stage.addEventListener('contextmenu', (e) => {
    const c = e.target.closest('[data-id]');
    if (c) { e.preventDefault(); cardActions(c); }
  });
  stage.addEventListener('pointerdown', (e) => {
    touchCard = null;
    if (e.pointerType === 'mouse') return;
    const c = e.target.closest('[data-id]');
    if (!c) return;
    touchCard = c;
    clearTimeout(pressT);
    pressT = setTimeout(() => { swallow = true; touchCard = null; cardActions(c); }, 450);
  });
  ['pointerup', 'pointercancel', 'pointermove'].forEach((t) => stage.addEventListener(t, (e) => { if (t !== 'pointermove' || Math.abs(e.movementX) + Math.abs(e.movementY) > 3) clearTimeout(pressT); }));
  stage.addEventListener('click', (e) => {
    if (swallow) { swallow = false; e.stopPropagation(); e.preventDefault(); return; }
    if (touchCard && e.target.closest('[data-id]') === touchCard) { const c = touchCard; touchCard = null; e.stopPropagation(); e.preventDefault(); cardActions(c); }
  }, true);
  stage.addEventListener('keydown', (e) => {
    const c = e.target.closest('[data-id]');
    if (c && ['Enter', ' ', 'ContextMenu'].includes(e.key)) { e.preventDefault(); cardActions(c); }
  });

  // ---------- deck actions shared by both layouts ----------
  async function leaveIfDirty() {
    flush();
    if (!dirty) return true;
    const v = await ask(`「${esc(deckName)}」 has unsaved changes.`, [['Save', 'save', 'brass-btn'], ['Discard', 'discard'], ['Cancel', null]]);
    if (v === 'save') { saveDeck(false); return true; }
    return v === 'discard';
  }
  function saveDeck(copy) {
    const name = (deckName || '').trim() || '無名のデッキ';
    let saved;
    try { saved = W.save({ id: decks[cur].id, name: copy ? name + ' (copy)' : name, cards: { ...counts }, cover }, copy); }
    catch (err) { toast(err.message, true); return; }
    if (copy) { decks.push(saved); cur = decks.length - 1; deckName = decks[cur].name; }
    else decks[cur] = saved;
    dirty = false;
    seal();
    render();
  }
  async function switchTo(i) {
    if (i === cur) return;
    if (!(await leaveIfDirty())) return;
    openDeck(i); sfx('swish'); render(true);
  }
  async function newDeck() {
    if (!(await leaveIfDirty())) return;
    decks.push({ id: null, name: '新しいデッキ', cards: {} });
    openDeck(decks.length - 1); sfx('swish'); render(true);
  }
  async function deleteDeck() {
    const v = await ask(`Delete 「${esc(deckName)}」?`, [['Delete', true, 'brass-btn'], ['Keep', false]]);
    if (!v) return;
    if (decks[cur].id) { try { W.remove(decks[cur].id); } catch (err) { toast(err.message, true); return; } }
    decks.splice(cur, 1);
    if (!decks.length) decks.push({ id: null, name: '新しいデッキ', cards: {} });
    openDeck(Math.min(cur, decks.length - 1)); sfx('thunk'); render(true);
  }
  function askName() {
    return new Promise((resolve) => {
      const scrim = put(div('scrim'), 0, 0, ov);
      const box = put(div('prompt-box', '<div>Deck name</div><input class="field jp" type="text" maxlength="24" style="width:100%;height:30px;font-size:14px"><div class="acts"><button class="brass-btn" type="button">Rename</button><button class="ink-btn" type="button">Cancel</button></div>'), 0, 0, ov);
      box.style.left = ''; box.style.top = '';
      const input = box.querySelector('input'), [okB, noB] = box.querySelectorAll('button');
      input.value = deckName;
      const done = (v) => { scrim.remove(); box.remove(); resolve(v); };
      dismissals.set(box, () => done(null));
      okB.addEventListener('click', () => done(input.value.trim()));
      noB.addEventListener('click', () => done(null));
      input.addEventListener('keydown', (e) => { if (e.key === 'Enter') done(input.value.trim()); });
      scrim.addEventListener('click', () => done(null));
      A(box, [{ opacity: 0 }, { opacity: 1 }], FRAME * 2, { easing: 'steps(2)' });
      input.focus(); input.select();
    });
  }
  function pickMenu(anchor, full) {
    const items = decks.map((d, i) => ({ html: `${sleeve(i === cur ? { cards: counts, cover } : d)}<span class="deck-label">${esc(i === cur ? deckName : d.name)}</span><small>${i === cur ? total() : sumOf(d.cards)}</small>`, cls: 'deck-choice' + (i === cur ? ' cur' : ''), run: () => switchTo(i) }));
    if (full) {
      items.push({ html: '<span>Use automatic cover</span>', cls: 'new', run: () => setCover(null) });
      items.push({ html: '<span>+ New deck</span>', cls: 'new', run: newDeck });
      items.push({ html: '<span>Rename this deck</span>', cls: 'new', run: async () => { const v = await askName(); if (v && v !== deckName) { deckName = v; changed(); flush(); sfx('tick'); render(); } } });
      items.push({ html: '<span>Save as copy</span>', cls: 'new', run: () => saveDeck(true) });
      items.push({ html: '<span>Delete this deck</span>', cls: 'new', run: deleteDeck });
    }
    paintCovers(menu(anchor, items));
  }
  stage.addEventListener('click', (e) => {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    const act = b.dataset.act;
    if (act === 'save') saveDeck(false);
    else if (act === 'copy') saveDeck(true);
    else if (act === 'delete') deleteDeck();
    else if (act === 'back') { sfx('tick'); leaveIfDirty().then((ok) => { if (ok) W.leave(); }); }
  });

  // ======================================================== A: dmdr layout
  // Filters shared by both layouts (the dmdr.net set): search, civilizations, type, race, cost range, in deck, playable, sort.
  const { newFilter, filterCards: sharedFilterCards, wireFilters: sharedWireFilters, byCost } = await import('../core/card-filters.js');
  const filterCards = (F) => sharedFilterCards(ownedCards, F, { inDeck });
  const wireFilters = (p, F, refilter, retype) => sharedWireFilters(p, F, ownedCards, refilter, retype, {
    animate: (b) => A(b, [{ filter: 'brightness(1.4)' }, { filter: 'none' }], FRAME * 2, { easing: 'steps(2)', fill: 'none' })
  });

  const FA = newFilter('name');
  const aFiltered = () => filterCards(FA);
  function aSetup() {
    wireFilters('a', FA, () => { FA.page = 0; sfx('tick'); aGrid(true); }, () => aGrid(false));
    $('#a-prev').addEventListener('click', () => { if (FA.page > 0) { FA.page--; aGrid(false); wipe($('#a-grid'), -1); } });
    $('#a-next').addEventListener('click', () => { const pages = Math.ceil(aFiltered().length / PAGE); if (FA.page < pages - 1) { FA.page++; aGrid(false); wipe($('#a-grid'), 1); } });
    $('#a-grid').addEventListener('click', (e) => {
      const minus = e.target.closest('.minus');
      const tile = e.target.closest('.tile'); if (!tile) return;
      const id = tile.dataset.tile;
      if (minus) { aRemove(id, null); return; }
      aAdd(id, tile);
    });
    $('#a-list').addEventListener('click', (e) => {
      const b = e.target.closest('button[data-d]'); if (!b) return;
      const id = b.closest('.lrow').dataset.row;
      if (b.dataset.d === '+') aAdd(id, null); else aRemove(id, b.closest('.lrow'));
    });
    $('#a-pick').addEventListener('click', (e) => pickMenu(e.currentTarget, false));
    $('#a-new').addEventListener('click', newDeck);
    $('#a-name').addEventListener('input', (e) => { deckName = e.target.value; changed(); aDeckHead(); });
  }
  function aGrid(fade) {
    const list = aFiltered(), pages = Math.max(1, Math.ceil(list.length / PAGE));
    FA.page = Math.min(FA.page, pages - 1);
    const grid = $('#a-grid');
    grid.replaceChildren(...list.slice(FA.page * PAGE, FA.page * PAGE + PAGE).map((c) => {
      const t = div('tile' + (inDeck(c.id) >= limit(c.id) ? ' spent' : ''));
      t.dataset.tile = c.id;
      t.appendChild(cardEl(c, 96));
      t.insertAdjacentHTML('beforeend', `<span class="have" title="In deck / owned">${inDeck(c.id)}/${OWNED[c.id]}</span>` + (inDeck(c.id) ? '<button class="minus" type="button" aria-label="Remove one">−</button>' : ''));
      return t;
    }));
    if (!list.length) grid.innerHTML = '<div class="a-empty" style="grid-column:1/-1">No owned card matches these filters.</div>';
    $('#a-count').textContent = list.length + ' card' + (list.length === 1 ? '' : 's');
    $('#a-page').textContent = (FA.page + 1) + ' / ' + pages;
    $('#a-prev').disabled = FA.page === 0; $('#a-next').disabled = FA.page >= pages - 1;
    if (fade) A(grid, [{ opacity: 0.4 }, { opacity: 1 }], 160, { easing: 'steps(2)', fill: 'none' });
  }
  function aTile(id) {
    const t = $(`#a-grid .tile[data-tile="${id}"]`); if (!t) return;
    const c = byId.get(id);
    t.classList.toggle('spent', inDeck(id) >= limit(id));
    t.querySelector('.have').textContent = inDeck(id) + '/' + OWNED[id];
    let m = t.querySelector('.minus');
    if (inDeck(id) && !m) t.insertAdjacentHTML('beforeend', '<button class="minus" type="button" aria-label="Remove one">−</button>');
    if (!inDeck(id) && m) m.remove();
    return c;
  }
  function aDeckHead() {
    $('#a-pick span').textContent = `${deckName || '—'} (${total()})`;
    document.querySelectorAll('[data-act="save"]').forEach((b) => b.classList.toggle('due', dirty));
  }
  function aDeck() {
    const st = stats(), [cls, big, small] = statusText(st.total);
    aDeckHead();
    if (document.activeElement !== $('#a-name')) $('#a-name').value = deckName;
    $('#a-status').innerHTML = `<b class="${cls}">${big}</b> — ${small}<small>${typeLine(st)}</small>` +
      `<small>${st.trig} S・トリガー · ${st.full} of ${st.total} playable</small>`;
    $('#a-civc').innerHTML = CIV_ORDER.filter((v) => st.civs[v]).map((v) => `<span class="c-${v}">${CIVN[v]} ${st.civs[v]}</span>`).join('');
    const maxN = Math.max(4, ...st.curve);
    const curve = $('#a-curve');
    if (!curve.children.length) curve.innerHTML = st.curve.map((_, i) => `<div class="bar"><b></b><i>${i === 7 ? '8+' : i + 1}</i></div>`).join('');
    [...curve.children].forEach((bar, i) => { bar.style.setProperty('--h', (st.curve[i] / maxN) * 100); bar.querySelector('b').textContent = st.curve[i] || ''; });
    const cards = deckCards();
    const list = $('#a-list');
    list.replaceChildren(...cards.map((c) => {
      const r = div('lrow'), multi = c.civs.length > 1;
      r.dataset.row = c.id; r.dataset.id = c.id;
      r.innerHTML = `<span class="c">${c.cost}</span><span class="cb${multi ? ' multi' : ''} civ-${c.civs[0]}"${multi ? ` style="--civ2:var(--c-${c.civs[1]})"` : ''}></span>` +
        `<span class="nm">${esc(c.name)}</span><span class="x">×${inDeck(c.id)}</span>` +
        `<button type="button" data-d="-" aria-label="Remove one">−</button><button type="button" data-d="+" aria-label="Add one"${whyNot(c.id) ? ' disabled' : ''}>+</button>`;
      return r;
    }));
    if (!cards.length) list.innerHTML = '<div class="a-empty">Click a card on the left to add it.</div>';
  }
  async function aAdd(id, tile) {
    const why = addCard(id);
    if (why) { nudge(tile ? tile.querySelector('.card') : $(`#a-list .lrow[data-row="${id}"]`) || $('#a-list'), why); return; }
    sfx('click');
    const from = tile ? rel(tile.querySelector('.card')) : null;
    aTile(id); aDeck();
    const row = $(`#a-list .lrow[data-row="${id}"]`);
    if (!row) return;
    const list = $('#a-list');
    if (row.offsetTop < list.scrollTop || row.offsetTop + row.offsetHeight > list.scrollTop + list.clientHeight) list.scrollTop = row.offsetTop - list.clientHeight / 2;
    if (from) { await fly(byId.get(id), from, rel(row), 300); dust(rel(row)); }
    row.classList.add('flash');
  }
  function aRemove(id) {
    if (!removeCard(id)) return;
    sfx('slide');
    const row = $(`#a-list .lrow[data-row="${id}"]`);
    const gone = !inDeck(id);
    aTile(id);
    if (row && gone) A(row, [{ opacity: 1, height: '26px' }, { opacity: 0, height: '0px' }], 250, { fill: 'forwards' }).then(aDeck);
    else aDeck();
    if (gone && FA.inDeck) aGrid(false);
  }

  // ======================================================== B: curve shelf and binder
  const FB = newFilter('cost');
  const strips = new Map();
  let colEls = [];
  const bFiltered = () => filterCards(FB);
  function bSetup() {
    $('#b-cols').innerHTML = Array.from({ length: 8 }, () => '<div class="colm"><span class="cn"></span></div>').join('');
    colEls = [...$('#b-cols').children];
    $('#b-gems').innerHTML = Array.from({ length: 8 }, (_, i) => `<i>${i === 7 ? '8+' : i + 1}</i>`).join('');
    $('#b-rings').innerHTML = '<i></i><i></i><i></i><i></i>';
    wireFilters('b', FB, () => { FB.page = 0; sfx('tick'); bPage(0); }, () => bPage(0));
    $('#b-prev').addEventListener('click', () => { if (FB.page > 0) { FB.page--; bPage(-1); } });
    $('#b-next').addEventListener('click', () => { const pages = Math.ceil(bFiltered().length / PAGE); if (FB.page < pages - 1) { FB.page++; bPage(1); } });
    $('#b-page').addEventListener('click', (e) => { const p = e.target.closest('.pocket'); if (p) bAdd(p.dataset.pocket, p); });
    $('#b-cols').addEventListener('click', (e) => { const s = e.target.closest('.strip'); if (s) bRemove(s.dataset.id); });
    $('#b-cols').addEventListener('pointerover', (e) => { const s = e.target.closest('.strip'); bHover(s ? s.dataset.id : null); });
    $('#b-cols').addEventListener('pointerleave', () => bHover(null));
    $('#b-pick').addEventListener('click', (e) => pickMenu(e.currentTarget, true));
  }
  function bHover(id) {
    const h = $('#b-hov');
    if (!id) { h.innerHTML = ''; return; }
    const c = byId.get(id);
    h.innerHTML = `${esc(c.name)}<small>×${inDeck(id)} · click to take one out</small>`;
  }
  function pips(id) {
    const own = Math.min(COPY_MAX, OWNED[id] || 0);
    return '<span class="pips" title="In deck / owned">' + Array.from({ length: own }, (_, i) => `<i${i < inDeck(id) ? ' class="in"' : ''}></i>`).join('') + '</span>';
  }
  function bPage(dir) {
    const list = bFiltered(), pages = Math.max(1, Math.ceil(list.length / PAGE));
    FB.page = Math.min(FB.page, pages - 1);
    const page = $('#b-page');
    page.replaceChildren(...list.slice(FB.page * PAGE, FB.page * PAGE + PAGE).map((c) => {
      const p = div('pocket' + (inDeck(c.id) >= limit(c.id) ? ' spent' : ''), '');
      p.dataset.pocket = c.id;
      p.appendChild(cardEl(c, 86));
      p.insertAdjacentHTML('beforeend', '<span class="sleeve"></span>' + pips(c.id));
      return p;
    }));
    if (!list.length) page.innerHTML = '<div class="a-empty" style="grid-column:1/-1;color:rgba(230,217,188,.6)">No owned card matches.</div>';
    $('#b-pageno').textContent = `${FB.page + 1} / ${pages} · ${list.length} kinds`;
    $('#b-prev').disabled = FB.page === 0; $('#b-next').disabled = FB.page >= pages - 1;
    if (dir) wipe(page, dir);
  }
  function bPocket(id) {
    const p = $(`#b-page .pocket[data-pocket="${id}"]`); if (!p) return;
    p.classList.toggle('spent', inDeck(id) >= limit(id));
    p.querySelector('.pips').outerHTML = pips(id);
  }
  function newStrip(c) {
    const s = div('strip' + (c.civs.length > 1 ? ' multi' : '') + ` civ-${c.civs[0]}`, `<canvas width="${ART_W}" height="${ART_H}"></canvas><b></b>`);
    if (c.civs.length > 1) s.style.setProperty('--civ2', `var(--c-${c.civs[1]})`);
    s.dataset.id = c.id;
    s.tabIndex = 0; s.setAttribute('role', 'button'); s.setAttribute('aria-label', c.name + ' · Card actions'); s.setAttribute('aria-haspopup', 'dialog');
    paint(s.querySelector('canvas'), c);
    return s;
  }
  function bShelf() {
    const buckets = Array.from({ length: 8 }, () => []);
    for (const c of deckCards()) buckets[Math.min(8, Math.max(1, c.cost)) - 1].push(c);
    buckets.forEach((cards, i) => {
      const col = colEls[i], cn = col.querySelector('.cn');
      const copies = cards.reduce((a, c) => a + inDeck(c.id), 0);
      const avail = col.clientHeight - 20;
      const u = copies ? Math.max(3, Math.min(16, (avail - cards.length * 9) / copies)) : 16;
      col.style.setProperty('--u', u + 'px');
      cards.forEach((c, k) => {
        let s = strips.get(c.id);
        if (!s) { s = newStrip(c); s.style.setProperty('--n', 0); strips.set(c.id, s); }
        const at = col.children[k];
        if (at !== s) col.insertBefore(s, at);
        s.querySelector('b').textContent = '×' + inDeck(c.id);
      });
      cn.textContent = copies || '';
    });
    requestAnimationFrame(() => { for (const [id, s] of strips) if (inDeck(id)) s.style.setProperty('--n', inDeck(id)); });
    for (const [id, s] of strips) if (!inDeck(id)) { strips.delete(id); s.remove(); }
    const st = stats(), short = st.total !== DECK_MAX;
    $('#b-big').className = 'big40' + (short ? ' short' : '');
    $('#b-big').innerHTML = `${st.total}<small>/40</small>`;
    $('#b-toks').innerHTML = CIV_ORDER.filter((v) => st.civs[v]).map((v) => `<span class="tok c-${v}"><i>${KANJI[v]}</i>${st.civs[v]}</span>`).join('') || '<span class="ftypes">No cards yet: click your binder</span>';
    $('#b-types').innerHTML = `${typeLine(st)} · <b>${st.trig}</b> S・トリガー · ` + `<b>${st.full}</b> playable` + (short ? ` · <span class="warn">${statusText(st.total)[2]}</span>` : '');
    $('#b-pick').innerHTML = `${sleeve({ cards: counts, cover })}<span class="deck-label">${esc(deckName || '—')}<small>${total()} cards · ${cover ? 'Chosen cover' : 'Automatic cover'}</small></span>`;
    paintCovers($('#b-pick'));
    document.querySelectorAll('[data-act="save"]').forEach((b) => b.classList.toggle('due', dirty));
  }
  async function bAdd(id, pocket) {
    const why = addCard(id);
    if (why) { nudge(pocket.querySelector('.card'), why); return; }
    sfx('click');
    const from = rel(pocket.querySelector('.card'));
    bPocket(id);
    bShelf();
    const s = strips.get(id);
    s.classList.add('hot'); setTimeout(() => s.classList.remove('hot'), 400);
    await fly(byId.get(id), from, rel(s), 300);
    dust(rel(s));
  }
  async function bRemove(id) {
    if (!removeCard(id)) return;
    sfx('slide');
    const s = strips.get(id);
    bPocket(id);
    if (!inDeck(id) && s) {
      strips.delete(id);
      await A(s, [{ height: s.offsetHeight + 'px', opacity: 1 }, { height: '0px', opacity: 0 }], 250);
      s.remove();
      bHover(null);
    } else bHover(id);
    bShelf();
  }

  // ---------- views ----------
  function render(fresh) {
    if (S.view === 'a') { aDeck(); aGrid(false); }
    else { if (fresh) { for (const s of strips.values()) s.remove(); strips.clear(); } bShelf(); bPage(0); }
  }
  function showView(v) {
    S.view = v;
    $('#va').hidden = v !== 'a'; $('#vb').hidden = v !== 'b';
    fx.replaceChildren(); ov.replaceChildren();
    render(true);
  }
  function seg(id, fn) {
    document.querySelectorAll(id + ' button').forEach((b) => b.addEventListener('click', () => {
      document.querySelectorAll(id + ' button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
      fn(b.dataset.v);
    }));
  }
  function fit() {
    K = Math.min(innerWidth / 540, innerHeight / 960);
    const box = $('#stage-box');
    box.style.width = 540 * K + 'px'; box.style.height = 960 * K + 'px';
    stage.style.transform = `scale(${K})`;
  }
  window.addEventListener('resize', fit);
  SFX.enabled = W.sound;
  window.addEventListener('beforeunload', (e) => { if (dirty) { e.preventDefault(); e.returnValue = ''; } });

  loadSamples();
  aSetup();
  bSetup();
  fit();
  showView('b');
  hideLoader(stage);
})();
