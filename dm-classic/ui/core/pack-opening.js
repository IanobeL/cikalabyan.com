// Approved motion 18, shared by shop purchases, previews and town finds.
import { makeCard, inspect } from './cards.js';
import { motion, A, wait, put, div, esc, FRAME, skip } from './motion.js';
import { sfx } from './sfx.js';
import * as F from './fx.js';
import { loadPackArt, loadPackLogo } from '../art/pack-art.js';

// Shared full-size wrapper; small unopened packs scale this same element.
export async function createPack({ code, name, count, price }) {
  const label = code.startsWith('year-pack-') ? code.slice(-4) : code.replace('PRACTICE', 'DM');
  const pk = div('pack', `<div class="p-top"></div><i class="wax"></i><div class="p-body"><b class="p-set">${esc(label)}</b><span class="p-name">${esc(name.slice(0, 18))}</span><span class="p-meta">${count} cards · ${esc(price)}</span></div>`);
  pk.setAttribute('role', 'img');
  pk.setAttribute('aria-label', `${name} · ${code} · ${count} cards · ${price}`);
  const art = await loadPackArt(code);
  if (art) {
    pk.classList.add('real-pack');
    for (const [host, cls] of [[pk, 'p-print'], [pk.querySelector('.p-top'), 'p-print-top']]) {
      const crop = document.createElement('div'); crop.className = cls;
      const canvas = document.createElement('canvas'); canvas.width = art.width; canvas.height = art.height;
      canvas.getContext('2d').drawImage(art, 0, 0);
      crop.appendChild(canvas); host.prepend(crop);
    }
  } else {
    // No real wrapper: the real logo replaces the "DM" text; a failed load keeps the text.
    const logo = await loadPackLogo();
    if (logo) {
      const canvas = document.createElement('canvas'); canvas.width = logo.width; canvas.height = logo.height;
      canvas.getContext('2d').drawImage(logo, 0, 0);
      canvas.className = 'p-logo';
      pk.classList.add('logo-pack');
      pk.querySelector('.p-set').before(canvas);
    }
  }
  return pk;
}

// again is { label, disabled, reason, run }, or a factory refreshed before buying again.
export async function openPack(ov, options) {
  if (ov.dataset.opening) return;
  ov.dataset.opening = 'true';
  ov.classList.add('pack-surface');
  const tap = (e) => { if (!e.target.closest('.card, .prompt-box, .inspect')) skip(); };
  ov.addEventListener('click', tap);
  let action;
  try { action = await presentPack(ov, options); }
  finally {
    ov.removeEventListener('click', tap);
    ov.replaceChildren();
    delete ov.dataset.opening;
    motion.skipping = false;
  }
  if (action) await action.run();
}

function wireButton(button, run) {
  button.addEventListener('click', (e) => { e.stopPropagation(); run(); });
  button.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); button.click(); } };
}
function addAgain(host, action, choose) {
  const button = document.createElement('span');
  button.textContent = action.label;
  button.dataset.again = '';
  button.setAttribute('role', 'button');
  button.setAttribute('aria-disabled', String(!!action.disabled));
  button.tabIndex = action.disabled ? -1 : 0;
  button.classList.toggle('off', !!action.disabled);
  wireButton(button, () => { if (!action.disabled) choose(); });
  host.querySelector('.acts').appendChild(button);
  if (action.reason) {
    const reason = div('pb-t', esc(action.reason));
    reason.id = 'pack-again-reason';
    button.setAttribute('aria-describedby', reason.id);
    host.appendChild(reason);
  }
  return button;
}

async function presentPack(ov, { name, code, drawn, price, onReveal = () => {}, returnLabel = 'Back to the shop', again = null }) {
  const cx = 270;
  const nextAction = () => typeof again === 'function' ? again() : again;
  let queued = false, plate = null;
  const wrapper = await createPack({ code, name, count: drawn.length, price });
  const dim = put(div('dim'), 0, 0, ov);
  await A(dim, [{ opacity: 0 }, { opacity: 0.88 }], 140, { easing: 'steps(3)' });
  const pk = put(wrapper, cx - 90, 330, ov);
  if (nextAction()) {
    plate = put(div('prompt-box pack-again'), 60, 640, ov);
    const refresh = () => {
      const action = nextAction();
      plate.innerHTML = '<div class="acts"></div>';
      if (action) addAgain(plate, { ...action, disabled: action.disabled || queued }, () => {
        if (queued) return;
        const current = nextAction();
        if (!current || current.disabled) { refresh(); return; }
        queued = true;
        refresh();
        skip();
      });
    };
    refresh();
  }
  sfx('whoosh');
  await A(pk, [{ translate: '0 -60px', opacity: 0 }, { translate: '0 0', opacity: 1 }], 180);
  await wait(90);
  sfx('tear');
  F.particles({ x: cx, y: 376, n: 12, colors: [F.PARCH, '#6B2B2B', F.CREAM], size: 4, spread: 70, dy: -10, ms: FRAME * 4, steps: 4, layer: ov });
  await Promise.all([
    A(pk.querySelector('.p-top'), [{ translate: '0 0', rotate: '0deg', opacity: 1 }, { translate: '30px -40px', rotate: '-14deg', opacity: 0 }], FRAME * 4, { easing: 'steps(4)' }),
    A(pk.querySelector('.wax'), [{ translate: '-50% 0', opacity: 1 }, { translate: '-20% -50px', opacity: 0 }], FRAME * 4, { easing: 'steps(4)' })
  ]);
  sfx('swish');
  const els = drawn.map((_, i) => { const c = put(makeCard(null, { w: 84, back: true }), cx - 42, 380, ov); A(c, [{ translate: '0 0', rotate: '0deg', opacity: 0 }, { translate: `${(i - 2) * 94}px ${40 + Math.abs(i - 2) * 16}px`, rotate: (i - 2) * 5 + 'deg', opacity: 1 }], 190, { delay: i * 40 }); return c; });
  await A(pk, [{ translate: '0 0', opacity: 1 }, { translate: '0 70px', opacity: 0 }], 180);
  // The faded wrapper sits above the fan (z-index 2) and would swallow clicks on the middle card.
  pk.remove();
  await wait(140);
  for (let i = 0; i < els.length; i++) {
    const c = els[i], { id, rarity } = drawn[i];
    await F.flipTo(c, id, 55);
    onReveal();
    c.style.pointerEvents = 'auto'; c.onclick = (e) => { e.stopPropagation(); inspect(id, ov); };
    const r = { x: parseFloat(c.style.left), y: parseFloat(c.style.top) };
    const lab = put(div('rar', rarity), r.x + 42 + (i - 2) * 94, r.y + 118 + 40 + Math.abs(i - 2) * 16 + 8, ov);
    A(lab, [{ opacity: 0 }, { opacity: 1 }], FRAME * 2, { easing: 'steps(2)' });
    if (rarity === 'U') { const sh = div('sheen'); c.firstChild.appendChild(sh); sfx('glint'); A(sh, [{ translate: '-120% 0' }, { translate: '420% 0' }], FRAME * 5, { easing: 'steps(5)' }); }
    else if (rarity === 'R') { F.pulse(c, 3); sfx('hichime'); }
    else if (rarity === 'VR') { sfx('chime'); A(c, [{ filter: `drop-shadow(0 0 0 ${F.STEEL})` }, { filter: `drop-shadow(0 0 9px ${F.STEEL})` }], FRAME * 3, { easing: 'steps(3)', iter: 2 }); }
    else if (rarity === 'SR') { sfx('victory'); A(c, [{ filter: `drop-shadow(0 0 2px ${F.GOLD})` }, { filter: `drop-shadow(0 0 10px ${F.GOLD})` }], FRAME * 6, { easing: 'steps(6)', iter: 3 }); }
    await wait(120);
  }
  // Keep the completed fan visible even though skip() has finished all motion waits.
  if (queued) await new Promise((resolve) => setTimeout(resolve, 260));
  const action = nextAction();
  plate?.remove();
  if (queued && action && !action.disabled) return action;
  const done = put(div('prompt-box', `Cards added to your collection<div class="acts"><span role="button" tabindex="0">${esc(returnLabel)}</span></div>`), action ? 60 : cx - 130, 640, ov);
  done.style.width = action ? '420px' : '260px';
  return new Promise((res) => {
    let settled = false;
    const finish = (value) => { if (!settled) { settled = true; res(value); } };
    wireButton(done.querySelector('span'), () => finish(null));
    if (action) addAgain(done, action, () => finish(action));
  });
}
