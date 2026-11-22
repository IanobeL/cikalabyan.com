// Table atmosphere layers (approved 2026-10-23). createTable mounts it; Menu controls dressing and tilt separately.
import { FRAME, motion, mulberry } from './motion.js';

const LAYERS = ['light', 'tilt', 'props', 'frames'];
const CARDS = ':scope > .zone :is(#my-battle, #opp-battle, #my-shields, #opp-shields, #my-mana, #opp-mana) .card[data-iid], :scope > .col > .pile > .card';
const mounts = new WeakMap();

function hash(value) {
  let n = 2166136261;
  for (const c of value) n = Math.imul(n ^ c.charCodeAt(0), 16777619);
  return n >>> 0;
}

// Every sprite coordinate is on a two-pixel grid; fills inherit the palette from CSS.
const PROPS = `
  <svg class="atm-dressing" viewBox="0 0 540 960" shape-rendering="crispEdges" aria-hidden="true">
    <g class="atm-tea" fill="var(--bark)">
      <path d="M34 422h24v2H34z M26 426h8v2h-8z M22 430h4v12h-4z M26 444h8v2h-8z M34 448h24v2H34z M58 444h8v2h-8z M66 430h4v12h-4z M58 426h8v2h-8z"/>
      <path d="M30 430h4v10h-2v-8h-2z M38 446h14v2H38z"/>
    </g>
    <g class="atm-coins">
      <path fill="var(--g-ink)" d="M366 422h28v6h-28z M370 418h22v6h-22z M374 414h18v6h-18z"/>
      <path fill="var(--gold-lo)" d="M366 422h26v4h-26z M370 418h20v4h-20z M374 414h16v4h-16z"/>
      <path fill="var(--gold)" d="M368 422h22v2h-22z M372 418h16v2h-16z M376 414h12v2h-12z"/>
      <path fill="var(--bark)" d="M380 414h4v2h-4z M372 424h2v2h-2z M386 424h2v2h-2z"/>
    </g>
    <g class="atm-inkwell">
      <path fill="var(--g-ink)" d="M406 14h14v4h-14z M408 10h10v4h-10z"/>
      <path fill="var(--navy)" d="M408 14h10v2h-10z"/>
      <path fill="var(--gold-lo)" d="M410 10h6v2h-6z"/>
      <path fill="var(--parch-2)" d="M414 10V6h2V4h2V2h10v2h-2v2h-4v2h-4v2z"/>
      <path fill="var(--gold-lo)" d="M414 10h2V8h4V6h4V4h2V2h2v4h-2v2h-4v2h-4v2h-4z"/>
    </g>
    <g class="atm-wax" fill="var(--parch-2)">
      <path d="M14 680h8v4h6v2H18v2h-4z M30 684h4v2h-4z"/>
    </g>
  </svg>`;

/** Mount after createTable; call destroy before replacing or discarding the table. */
export function mountAtmosphere(stage, { layers = { light: true, tilt: true, props: true, frames: true } } = {}) {
  mounts.get(stage)?.destroy();
  let destroyed = false;
  const stamped = new Set();
  const root = document.createElement('div');
  root.className = 'atm-scene';
  root.setAttribute('aria-hidden', 'true');
  root.innerHTML = '<div class="atm-lamp"></div><div class="atm-dust"></div>' + PROPS;
  // Prepending at z=0 keeps the entire scene behind the existing zones, cards and controls.
  stage.prepend(root);
  const rand = mulberry(7);
  const dust = [];
  for (let i = 0; i < 8; i++) {
    const mote = document.createElement('i');
    mote.style.left = 24 + 2 * Math.floor(rand() * 142) + 'px';
    mote.style.top = 422 + 2 * Math.floor(rand() * 10) + 'px';
    const drift = (rand() < .5 ? -1 : 1) * 24;
    const delay = Math.floor(rand() * 240) * FRAME;
    // Repeated frames hold the same two-pixel position: slow travel without subpixel smearing.
    const frames = Array.from({ length: 241 }, (_, frame) => {
      const t = frame / 240;
      return { translate: `${Math.round(t * drift / 2) * 2}px ${-Math.round(t * 4) * 2}px`, opacity: Math.min(t * 2, (1 - t) * 2, .2), easing: 'steps(1, end)' };
    });
    dust.push({ mote, frames, delay, animation: null });
    root.querySelector('.atm-dust').append(mote);
  }

  function stampCards() {
    if (destroyed) return;
    const cards = new Set(stage.querySelectorAll(CARDS));
    // Release references to replaced cards; a long duel must not retain old canvases.
    for (const el of stamped) {
      if (!cards.has(el)) {
        clearPlacement(el);
        stamped.delete(el);
      }
    }
    for (const el of cards) {
      stamped.add(el);
      const key = el.dataset.iid || `${el.parentElement.id}:${[...el.parentElement.children].indexOf(el)}`;
      const n = hash(key);
      el.style.setProperty('--tilt', (n % 401 / 100 - 2).toFixed(2) + 'deg');
      el.style.setProperty('--dx', ((n >>> 10) % 3 - 1) * 2 + 'px');
      el.style.setProperty('--dy', ((n >>> 14) % 3 - 1) * 2 + 'px');
    }
  }
  function clearPlacement(el) {
    // These three properties belong to this mount, including copies inherited by cloned cards.
    for (const key of ['--tilt', '--dx', '--dy']) el.style.removeProperty(key);
  }
  const observer = new MutationObserver(stampCards);
  observer.observe(stage, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-iid'] });
  stampCards();

  const media = matchMedia('(prefers-reduced-motion: reduce)');
  function syncMotion() {
    const reduced = media.matches || motion.reduce || motion.instant;
    stage.classList.toggle('atm-reduce', reduced);
    const animate = !reduced && stage.classList.contains('atm-light');
    for (const particle of dust) {
      if (animate && !particle.animation) {
        particle.animation = particle.mote.animate(particle.frames, { duration: FRAME * 240, iterations: Infinity });
        particle.animation.currentTime = particle.delay;
      } else if (!animate && particle.animation) {
        particle.animation.cancel();
        particle.animation = null;
      }
    }
  }
  media.addEventListener('change', syncMotion);
  // motion.reduce is a shared plain object, not an event source. Poll only its flag, not layout.
  const timer = setInterval(syncMotion, FRAME * 6);
  syncMotion();

  const api = {
    set(layer, on) {
      if (destroyed || !LAYERS.includes(layer)) return;
      stage.classList.toggle('atm-' + layer, !!on);
      syncMotion();
    },
    turn(isMine) {
      if (!destroyed) stage.classList.toggle('atm-my-turn', !!isMine);
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      observer.disconnect();
      clearInterval(timer);
      for (const particle of dust) particle.animation?.cancel();
      media.removeEventListener('change', syncMotion);
      for (const el of stamped) clearPlacement(el);
      stamped.clear();
      root.remove();
      stage.classList.remove(...LAYERS.map((x) => 'atm-' + x), 'atm-reduce', 'atm-my-turn');
      mounts.delete(stage);
    }
  };
  for (const layer of LAYERS) api.set(layer, layers[layer]);
  api.turn(true);
  mounts.set(stage, api);
  return api;
}
