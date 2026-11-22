// The town: the home page of DM Classic. Ported from the approved design/town.html; buildings are the menu.

import { AVATARS, HEROES, WALK, CELL, drawAvatarAt, drawAvatar, avatarInfo, T, mix } from '../art/avatars.js';
import { NEW, TS, BAYER, hash, renderGround, tree, bush, lampPost, bench, barrel, crate, flowerBed, signpost, fountain, building, cardSaloon, bollard, harbourHut, boat, binSprite, foldedMapIcon, townMapBoard } from '../art/town-art.js';
import { boot, go, PAGES, heroOf, mountStage, fatal, url } from '../core/boot.js';
import { hideLoader } from '../core/loader.js';
import { grantStarterDecks } from '../../services/starter-decks.js';
import { openPack } from '../core/pack-opening.js';
import { motion } from '../core/motion.js';
import { SFX as mapSfx } from '../core/sfx.js';
import { createTownFinds } from '../../services/town-finds.js';
import { makeCard, nameOf, art, card } from '../core/cards.js';
import { MATCH_REWARDS } from '../../services/match-session.js';
import { bindEscape } from '../core/esc-back.js';
import { waypointRoute, routeDots } from '../core/town-waypoint.js';
import { MAP_COLS as COLS, MAP_ROWS as ROWS, spotParam, parseSpot } from '../core/town-spot.js';
import { restoreFromFile } from '../core/save-recovery.js';

const $ = (s) => document.querySelector(s);
const stageEl = $('#stage');
mountStage(stageEl);
stageEl.classList.add('bk-1');
PAGES.casino = 'casino.html';
const FRAME = 83;
// Light follows the device clock by default: afternoon 06:00–16:59, evening (lamps lit) 17:00–05:59.
const clockLight = () => { const h = new Date().getHours(); return h >= 6 && h < 17 ? 'day' : 'eve'; };
const G = await boot().catch((err) => { fatal(stageEl, err); throw err; });
await import(url('design/shop-data.js'));
const prof0 = G.profile();
const VIEWER = (() => { try { return JSON.parse(localStorage.getItem('dm-classic.table-settings.v1') || '{}'); } catch { return {}; } })();
const S = { zoom: 3, lightMode: 'auto', light: clockLight(), reduce: VIEWER.reduce ?? matchMedia('(prefers-reduced-motion: reduce)').matches, hero: heroOf(prof0), name: prof0?.name || '', year: prof0?.selectedYear || 2009, tick: 0, mode: 'walk', moved: 0 };

// ---------- sound (pattern from motion-board.html: procedural, quiet, low-passed, stone-room air) ----------
const SFX = (() => {
  let ctx = null, lp = null, noise = null, on = true, armed = false;
  function impulse(sec, decay) {
    const n = Math.floor(ctx.sampleRate * sec), b = ctx.createBuffer(2, n, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) { const d = b.getChannelData(ch); let s = 11 + ch * 7; for (let i = 0; i < n; i++) { s = (s * 16807) % 2147483647; d[i] = ((s / 2147483647) * 2 - 1) * Math.pow(1 - i / n, decay) * 0.5; } }
    return b;
  }
  function init() {
    if (ctx) return true;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    ctx = new AC();
    const out = ctx.createGain(); out.gain.value = 0.45;
    const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -20; comp.ratio.value = 3;
    lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 3400; lp.Q.value = 0.5;
    const verb = ctx.createConvolver(); verb.buffer = impulse(1.4, 3.2);
    const room = ctx.createGain(); room.gain.value = 0.12;
    lp.connect(comp); lp.connect(room); room.connect(verb); verb.connect(comp); comp.connect(out); out.connect(ctx.destination);
    noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = noise.getChannelData(0); let s = 7;
    for (let i = 0; i < d.length; i++) { s = (s * 16807) % 2147483647; d[i] = (s / 2147483647) * 2 - 1; }
    return true;
  }
  function env(g, t, a, peak, dcy) { g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + a); g.gain.exponentialRampToValueAtTime(0.0001, t + a + dcy); }
  function tone(type, f0, f1, t, a, dcy, peak) {
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(f0, t); if (f1 && f1 !== f0) o.frequency.exponentialRampToValueAtTime(f1, t + a + dcy);
    env(g, t, a, peak, dcy); o.connect(g); g.connect(lp); o.start(t); o.stop(t + a + dcy + 0.05);
  }
  function nz(t, dcy, peak, type, f0, f1, q, a = 0.004) {
    const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    s.buffer = noise; s.loop = true; f.type = type; f.frequency.setValueAtTime(f0, t); if (f1) f.frequency.exponentialRampToValueAtTime(f1, t + a + dcy);
    f.Q.value = q || 0.8; env(g, t, a, peak, dcy); s.connect(f); f.connect(g); g.connect(lp); s.start(t, Math.random() * 0.6); s.stop(t + a + dcy + 0.05);
  }
  const rnd = (a, b) => a + Math.random() * (b - a);
  const C = {
    // A soft scuff of a boot on cobbles: low-passed noise and a dull body, a little different each time.
    step: (t, p) => { nz(t, 0.05, 0.05, 'bandpass', 620 * p, 340 * p, 1.1, 0.003); tone('triangle', 115 * p, 80 * p, t, 0.002, 0.045, 0.03); },
    // Door: an old hinge (dense filtered clicks rising in pitch) and two knuckles on wood.
    creak: (t) => { let x = t, gap = 0.028; while (x < t + 0.42) { nz(x, 0.012, 0.06, 'bandpass', 360 + (x - t) * 520 + rnd(-30, 30), null, 9); x += gap; gap = Math.min(0.05, Math.max(0.014, gap * rnd(0.85, 1.2))); } },
    knock: (t) => { [0, 0.15].forEach((d) => { tone('triangle', 210, 150, t + d, 0.002, 0.08, 0.12); nz(t + d, 0.03, 0.12, 'bandpass', 900, 500, 1.6); }); },
    swish: (t) => nz(t, 0.18, 0.14, 'bandpass', 800, 2300, 1.1),
    tick: (t) => { tone('triangle', 1250, 950, t, 0.002, 0.025, 0.025); },
    click: (t) => { tone('triangle', 560, 340, t, 0.002, 0.05, 0.1); nz(t, 0.022, 0.1, 'bandpass', 1500, 1000, 2.2); },
    tock: (t) => { tone('triangle', 760, 520, t, 0.002, 0.05, 0.08); nz(t, 0.02, 0.08, 'bandpass', 2000, 1400, 2.2); }
  };
  return {
    arm() { armed = true; if (on && init() && ctx.state === 'suspended') ctx.resume(); },
    play(name, p = 1, delay = 0) { if (!on || !armed || !C[name] || !init()) return; if (ctx.state === 'suspended') ctx.resume(); C[name](ctx.currentTime + 0.01 + delay / 1000, p); },
    set enabled(v) { on = v; if (v && armed) init(); }
  };
})();
const arm = () => SFX.arm();
window.addEventListener('pointerdown', arm, { once: true, capture: true });
window.addEventListener('keydown', arm, { once: true, capture: true });

// ---------- the map: 28 x 58 tiles (the first 44 rows are the original town) ----------
const TOWN_ROWS = 44;
const kind = Array.from({ length: ROWS }, () => Array(COLS).fill('grass'));
const fill = (x0, y0, x1, y1, k) => { for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) kind[y][x] = k; };
fill(12, 11, 15, 43, 'street');          // the avenue, from the Colosseum to the south gate
fill(2, 11, 25, 12, 'street');           // north row
fill(2, 21, 25, 22, 'street');           // middle row
fill(8, 23, 19, 29, 'plaza');            // the plaza
fill(2, 30, 25, 31, 'street');           // south row
fill(2, 40, 15, 41, 'street');           // inn lane
fill(18, 33, 24, 38, 'water');           // the pond
for (const [x, y] of [[18, 33], [24, 33], [18, 38], [24, 38]]) kind[y][x] = 'grass';
fill(17, 32, 18, 32, 'dirt'); fill(16, 33, 17, 35, 'dirt');

// New land begins below the original town; its first 44 rows are unchanged.
fill(0, 44, 27, 47, 'sand');
fill(9, 44, 21, 47, 'street');
fill(12, 44, 15, 47, 'street');
fill(0, 48, 27, 57, 'water');
fill(12, 48, 15, 54, 'dirt');
fill(10, 52, 20, 54, 'dirt');
const BINFO = {
  shop: { en: 'Card Shop', jp: 'ショップ', ds: 'Boosters on the shelf, decks behind the counter, singles in the binder.', opens: [['Enter the shop', 'ショップ', 'shop']] },
  workshop: { en: 'Workshop', jp: '工房', ds: 'Your decks on the bench. Build, tune and save.', opens: [['Deck builder', '構築', 'workshop']] },
  duel: { en: 'Duel Hall', jp: '決闘場', ds: 'Sit down across from someone and play.', opens: [['Casual match', 'フリー対戦', 'casual'], ['Custom match', 'カスタム', 'custom']] },
  colosseum: { en: 'Colosseum', jp: '闘技場', ds: 'Brackets, rounds and a trophy at the end.', opens: [['Tournament', '大会', 'tourney']] },
  hall: { en: 'Hall of Legends', jp: '殿堂', ds: 'Every duel you have played, kept in the stone.', opens: [['Records', '戦績', 'records']] },
  inn: { en: 'Inn', jp: '宿屋', ds: 'Rest, change who you are, keep your save safe. The Casino is upstairs.', opens: [['Profiles', 'プロフィール', 'profiles'], ['Casino · upstairs', 'カジノ', 'casino'], ['Save / export', 'セーブ', 'save'], ['Settings', '設定', 'settings']] }
};
await document.fonts.load('10px "Pixelify Sans"');
const BLD = [['colosseum', 8, 2], ['workshop', 2, 14], ['hall', 19, 14], ['shop', 1, 23], ['duel', 20, 23], ['inn', 2, 33]].map(([id, x, y]) => {
  const b = id === 'inn' ? cardSaloon() : building(id);
  return { id, x, y, ...b, info: BINFO[id] };
});
const solid = Array.from({ length: ROWS }, () => Array(COLS).fill(false));
const doorAt = new Map();
const key = (x, y) => x + ',' + y;
for (const b of BLD) {
  for (let y = b.y; y < b.y + b.h; y++) for (let x = b.x; x < b.x + b.w; x++) solid[y][x] = true;
  for (const d of b.doors) for (let i = 0; i < d.w; i++) doorAt.set(key(b.x + d.tx + i, b.y + b.h - 1), b);
  b.front = [b.x + b.doors[0].tx, b.y + b.h];
}
for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++) if (kind[y][x] === 'water') solid[y][x] = true;

// props: { cv, ax, ay, x, y (world foot px), tx, ty }
const props = [];
const PROTO = { oak: [0, 1, 2, 3].map((s) => tree(s + 1, 'oak')), pine: [0, 1].map((s) => tree(s + 5, 'pine')), bush: [bush(2), bush(3)], lamp: lampPost(), bench: bench(), barrel: barrel(), crate: crate(), bed: [flowerBed(3), flowerBed(4)], sign: signpost() };
function place(p, tx, ty, block = true, dx = 0, dy = 0) {
  props.push({ ...p, tx, ty, x: tx * TS + 8 + dx, y: ty * TS + 15 + dy });
  if (block && tx >= 0 && ty >= 0 && tx < COLS && ty < ROWS) solid[ty][tx] = true;
}
const free = (x, y) => x >= 0 && y >= 0 && x < COLS && y < ROWS && !solid[y][x] && kind[y][x] === 'grass';
const LAMPS = [[11, 13], [16, 13], [11, 19], [16, 19], [11, 33], [16, 33], [11, 38], [16, 38], [8, 23], [19, 23], [8, 29], [19, 29], [2, 22], [25, 22], [2, 31], [25, 31], [2, 12], [25, 12], [9, 41]];
for (const [x, y] of LAMPS) place(PROTO.lamp, x, y);
place(PROTO.bench, 9, 26, true, 0, 0); place(PROTO.bench, 18, 26, true, 0, 0);
place(PROTO.bed[0], 9, 15); solid[15][10] = true; place(PROTO.bed[1], 17, 15); solid[15][16] = true;
place(PROTO.bed[0], 9, 36); solid[36][10] = true;
place(PROTO.barrel, 9, 19); place(PROTO.crate, 10, 20); place(PROTO.barrel, 10, 19, true, 2, -2);
place(PROTO.barrel, 8, 28); place(PROTO.crate, 8, 27, true, 0, 0);
place(PROTO.sign, 11, 32);
for (const [x, y] of [[17, 34], [25, 35], [19, 39], [23, 39], [25, 13], [25, 19], [18, 13], [9, 13]]) if (free(x, y)) place(PROTO.bush[(x + y) % 2], x, y);
// gate pillars at the south edge
// trees: the border, then a scatter over open grass away from the paths
for (let y = 0; y < TOWN_ROWS; y++) for (let x = 0; x < COLS; x++) {
  const border = x === 0 || x === COLS - 1 || y <= 1 || (y >= TOWN_ROWS - 2 && (x < 11 || x > 16));
  const inner = (x === 1 || x === COLS - 2 || y === 2) && (x + y) % 2 === 0;
  const near = [[0, 1], [1, 0], [0, -1], [-1, 0], [1, 1], [-1, 1]].some(([dx, dy]) => { const k = kind[y + dy] && kind[y + dy][x + dx]; return k && k !== 'grass'; });
  const scatter = !near && hash(x, y, 404) < 0.2;
  if ((border || inner || scatter) && free(x, y)) place(hash(x, y, 9) < 0.28 ? PROTO.pine[(x + y) % 2] : PROTO.oak[(x * 3 + y) % 4], x, y, true, Math.round((hash(x, y, 2) - 0.5) * 6), 0);
}
const FOUNT = fountain();
for (let y = 25; y <= 27; y++) for (let x = 12; x <= 15; x++) solid[y][x] = true;
const fountainProp = { ...FOUNT, x: 14 * TS, y: 28 * TS - 1, tx: 13, ty: 27 };
props.push(fountainProp);
const mapFrames = [0, 1, 2, 3].map((f) => townMapBoard(f));
const mapBoard = { ...mapFrames[0], tx: 12, ty: 28, x: 12 * TS + 8, y: 28 * TS + 15 };
props.push(mapBoard);
solid[mapBoard.ty][mapBoard.tx] = true;

const MAPW = COLS * TS, MAPH = ROWS * TS;
const ground = renderGround(COLS, ROWS, (tx, ty) => kind[ty][tx]);

const groundCtx = ground.getContext('2d');
for (let y = 48 * TS; y < 55 * TS; y++) for (let x = 0; x < MAPW; x++) {
  if (kind[Math.floor(y / TS)][Math.floor(x / TS)] !== 'dirt') continue;
  // Same small plank joints and dithered wood ramp as the town's crates.
  const seam = y % 6 === 5 || (x + (Math.floor(y / 6) % 2) * 16) % 32 === 0;
  groundCtx.fillStyle = seam ? NEW['wood-lo'] : y % 6 === 0 ? mix(NEW.wood, T.parch2, 0.4) : hash(x, y, 75) < 0.12 ? NEW.bark : mix(NEW.wood, NEW.sand, 0.24);
  groundCtx.fillRect(x, y, 1, 1);
}
// A dark beam below the last plank makes the pier read as raised timber.
groundCtx.fillStyle = NEW['wood-lo']; groundCtx.fillRect(10 * TS, 55 * TS - 3, 11 * TS, 3);
for (const [x, y] of [[12, 49], [15, 49], [10, 54], [20, 54]]) place(bollard(), x, y);
place(PROTO.crate, 16, 46); place(PROTO.crate, 16, 45); place(PROTO.barrel, 20, 47);
place(PROTO.crate, 19, 53); place(PROTO.crate, 20, 53); place(PROTO.crate, 20, 52);
place(PROTO.lamp, 10, 45); place(PROTO.lamp, 21, 46);

const hut = harbourHut(); BLD.push(hut);
for (let y = 44; y < 47; y++) for (let x = 17; x < 21; x++) solid[y][x] = true;
doorAt.set(key(19, 46), hut);

place(boat(), 18, 50, false);
// Rope to the nearest bollard, in the same sand token as the boat's rigging.
groundCtx.fillStyle = NEW.sand; groundCtx.fillRect(15 * TS + 8, 49 * TS + 10, 24, 1); groundCtx.fillRect(17 * TS, 49 * TS + 10, 1, 8);

const binFrames = [binSprite(false), binSprite(true), binSprite(false, -1), binSprite(false, 1)];
const bins = [['north-row', 7, 12], ['plaza', 10, 24], ['south-row', 4, 31], ['inn-lane', 10, 40], ['pier', 14, 53]].map(([id, tx, ty]) => ({ id, tx, ty, x: tx * TS + 8, y: ty * TS + 15 }));
for (const b of bins) solid[b.ty][b.tx] = true;
const daily = { id: 'crate', tx: 13, ty: 51, x: 13 * TS + 8, y: 51 * TS + 15 };
solid[daily.ty][daily.tx] = true;
const places = ['shop', 'workshop', 'duel', 'colosseum', 'hall', 'inn', 'casino', 'harbour'].map((id) => id === 'casino'
  ? { ...BLD.find((b) => b.id === 'inn'), id, upstairs: true, info: { en: 'Casino', jp: 'カジノ · upstairs' } }
  : BLD.find((b) => b.id === id));
const finds = createTownFinds({ store: G.store, registry: G.cardRegistry, shop: G.shop });
let findStatus = { binsSearched: [], crateTaken: false, luck: null };
let statusError = null, operation = null, rattle = null;

// ---------- actors ----------
const DIR = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };
const HOMES = { INTJ: [22, 22], INTP: [5, 22], ENTJ: [13, 12], ENTP: [19, 11], INFJ: [9, 24], INFP: [17, 28], ENFJ: [15, 16], ENFP: [10, 30], ISTJ: [12, 21], ISFJ: [24, 30], ESTJ: [21, 31], ESFJ: [5, 30], ISTP: [3, 21], ISFP: [16, 36], ESTP: [11, 28], ESFP: [16, 24] };
function actor(code, tx, ty, dir, speed) { return { code, tx, ty, dir, speed, from: null, t: 0, x: tx * TS + 8, y: ty * TS + 13, walk: 0, path: [], idle: 0 }; }
const player = actor(S.hero, 14, 31, 'up', 220);
const npcs = AVATARS.map((a, i) => { const [x, y] = HOMES[a.code]; const n = actor(a.code, x, y, ['down', 'left', 'right', 'up'][i % 4], 380); n.home = [x, y]; n.idle = 600 + hash(i, 1, 3) * 2400; n.info = a; n.line = 0; return n; });
const master = actor('ISTJ', 17, 47, 'left', 380);
master.home = [17, 47]; master.idle = 2000; master.line = 0;
master.info = { jp: '港の番人', code: 'HARBOUR', isNew: true, lines: ['今日の荷物は桟橋の木箱にある。', '次の船は明日だ。'] };
npcs.push(master);
const actors = [player, ...npcs];
// Townsfolk keep a body gap, and reserve both endpoints of the player's step.
function occupied(x, y, except) { return except !== player && actors.some((a) => a !== except && [[a.tx, a.ty], a.from].some((t) => t && t[0] === x && Math.abs(t[1] - y) <= (a === player ? 0 : 1))); }
// Talking reach: one tile to the side, or across that body gap above and below.
function inReach(a, n) {
  const dx = n.tx - a.tx, dy = n.ty - a.ty;
  return (Math.abs(dx) === 1 && dy === 0) || (dx === 0 && Math.abs(dy) === 2 && !solid[a.ty + dy / 2][a.tx]);
}
function npcGoals(n) { return [[1, 0], [-1, 0], [0, 2], [0, -2]].map(([dx, dy]) => [n.tx + dx, n.ty + dy]); }
function facingNpc() {
  const [x, y] = facingTile();
  if (doorAt.has(key(x, y)) || [...bins, daily, mapBoard].some((b) => b.tx === x && b.ty === y)) return null;
  return npcs.find((m) => inReach(player, m) && dirTo(player, m) === player.dir);
}
function dirTo(a, b) { const dx = b.tx - a.tx, dy = b.ty - a.ty; return Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : (dy > 0 ? 'down' : 'up'); }
function walkable(x, y, who) { return x >= 0 && y >= 0 && x < COLS && y < ROWS && !solid[y][x] && !occupied(x, y, who); }
// Search the ground, including occupied tiles, so a crowded doorway cannot trap the search.
// The player ignores actors; townsfolk can only return an unreserved tile.
function nearestFree(x, y, who = player) {
  const queue = [[x, y]], seen = new Set([key(x, y)]);
  for (let i = 0; i < queue.length; i++) {
    const [tx, ty] = queue[i];
    if (walkable(tx, ty, who)) return [tx, ty];
    for (const [dx, dy] of Object.values(DIR)) {
      const nx = tx + dx, ny = ty + dy, k = key(nx, ny);
      if (nx < 0 || ny < 0 || nx >= COLS || ny >= ROWS || solid[ny][nx] || seen.has(k)) continue;
      seen.add(k); queue.push([nx, ny]);
    }
  }
  return null;
}
function placeActor(a, x, y) {
  const spot = nearestFree(x, y, a);
  if (!spot) return false;
  [a.tx, a.ty] = spot;
  a.from = null; a.t = 0; a.path = [];
  a.x = a.tx * TS + 8; a.y = a.ty * TS + 13;
  return true;
}
// Initial spawn uses the same reservation check as every later arrival.
for (const a of actors) {
  if (!placeActor(a, a.tx, a.ty)) throw new Error('No free town spawn');
}
function startMove(a, dir) {
  if (a.from) return false;
  const [dx, dy] = DIR[dir]; a.dir = dir;
  const nx = a.tx + dx, ny = a.ty + dy;
  if (!walkable(nx, ny, a)) return false;
  a.from = [a.tx, a.ty]; a.tx = nx; a.ty = ny; a.t = 0;
  return true;
}
function updateActor(a, dt) {
  if (!a.from) return;
  a.t += dt / a.speed;
  const k = Math.min(1, a.t);
  a.x = (a.from[0] + (a.tx - a.from[0]) * k) * TS + 8;
  a.y = (a.from[1] + (a.ty - a.from[1]) * k) * TS + 13;
  if (a.t >= 1) { a.from = null; a.x = a.tx * TS + 8; a.y = a.ty * TS + 13; if (a === player) arrived(); }
}

// ---------- player control ----------
const held = [];
const KEYS = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right', w: 'up', s: 'down', a: 'left', d: 'right', W: 'up', S: 'down', A: 'left', D: 'right' };
let pending = null; // { type: 'npc', npc } | { type: 'door', b } | { type: 'find', target } | { type: 'map' }
let routeGoals = null, routeRetry = 0, waypoint = null;
function facingTile() { const [dx, dy] = DIR[player.dir]; return [player.tx + dx, player.ty + dy]; }
function tryStep(dir) {
  const [dx, dy] = DIR[dir]; player.dir = dir;
  const nx = player.tx + dx, ny = player.ty + dy, b = doorAt.get(key(nx, ny));
  if (b && dir === 'up') { openBuilding(b); return false; }
  if (startMove(player, dir)) { S.moved++; SFX.play('step', 0.85 + (S.moved % 2) * 0.25); if (S.moved > 5) $('#helpbar').classList.add('off'); return true; }
  return false;
}
function arrived() {
  if (player.path.length) return;
  routeGoals = null; waypoint = null;
  if (pending) {
    const p = pending; pending = null;
    if (p.type === 'door') { player.dir = 'up'; openBuilding(p.b); }
    if (p.type === 'find') { faceTo(player, p.target); }
    if (p.type === 'map') { faceTo(player, mapBoard); openPlaces(); }
    if (p.type === 'npc') { const n = p.npc; if (inReach(player, n)) { faceTo(player, n); talk(n); } }
  }
}
function faceTo(a, b) { a.dir = dirTo(a, b); }
function interact() {
  if (player.from) return;
  const [fx, fy] = facingTile();
  if (fx === mapBoard.tx && fy === mapBoard.ty) { openPlaces(); return; }
  const target = [...bins, daily].find((b) => b.tx === fx && b.ty === fy);
  if (target) { inspectFind(target); return; }
  const b = doorAt.get(key(fx, fy));
  if (b) { openBuilding(b); return; }
  const n = facingNpc();
  if (n) { talk(n); return; }
}
function bfs(goals) {
  const G = new Set(goals.map(([x, y]) => key(x, y)));
  if (G.has(key(player.tx, player.ty))) return [];
  const prev = new Map([[key(player.tx, player.ty), null]]), q = [[player.tx, player.ty]];
  while (q.length) {
    const [x, y] = q.shift();
    for (const d of ['up', 'down', 'left', 'right']) {
      const nx = x + DIR[d][0], ny = y + DIR[d][1], k = key(nx, ny);
      if (prev.has(k) || !walkable(nx, ny, player)) continue;
      prev.set(k, [x, y, d]);
      if (G.has(k)) {
        const path = []; let c = k;
        while (prev.get(c)) { const [px, py, pd] = prev.get(c); path.unshift(pd); c = key(px, py); }
        return path;
      }
      q.push([nx, ny]);
    }
  }
  return null;
}
function walkTo(tx, ty) {
  if (tx < 0 || ty < 0 || tx >= COLS || ty >= ROWS) return;
  if (tx === mapBoard.tx && ty === mapBoard.ty) {
    routeTo(Object.values(DIR).map(([dx, dy]) => [tx + dx, ty + dy]), { type: 'map' });
    return;
  }
  const target = [...bins, daily].find((b) => b.tx === tx && b.ty === ty);
  if (target) {
    if (!player.from && Math.abs(tx - player.tx) + Math.abs(ty - player.ty) === 1) { faceTo(player, target); inspectFind(target); return; }
    routeTo(Object.values(DIR).map(([dx, dy]) => [tx + dx, ty + dy]), { type: 'find', target });
    return;
  }
  const b = BLD.find((bb) => tx >= bb.x && tx < bb.x + bb.w && ty >= bb.y - Math.ceil(bb.rise / TS) && ty < bb.y + bb.h);
  if (b) {
    routeTo([b.front], { type: 'door', b });
    return;
  }
  if (!solid[ty][tx]) routeTo([[tx, ty]]);
}
function routeTo(goals, interaction = null) {
  held.length = 0; routeGoals = goals; routeRetry = 0; pending = interaction;
  player.path = [];
  waypoint = interaction ? null : [...goals[0]];
  planRoute();
}
function planRoute() {
  if (pending?.type === 'npc') routeGoals = npcGoals(pending.npc);
  const path = bfs(routeGoals);
  routeRetry = performance.now() + 300;
  if (path) { player.path = path; if (!path.length && !player.from) arrived(); }
  else { waypoint = null; if (!pending) routeGoals = null; }
}
function controlPlayer() {
  if (S.mode !== 'walk' || player.from) return;
  if (held.length) { player.path = []; pending = null; routeGoals = null; waypoint = null; tryStep(held[held.length - 1]); return; }
  // Retry a tapped destination, following a townsperson if they move.
  if (routeGoals && !player.path.length && performance.now() >= routeRetry) planRoute();
  if (player.path.length) {
    const d = player.path.shift();
    if (!tryStep(d)) { player.path = []; waypoint = null; routeRetry = performance.now() + 300; }
    else if (!player.path.length && !pending) { /* arrived at a plain tile */ }
  }
}
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') return;
  if (trapModalTab(e)) return;
  if (e.target.closest && e.target.closest('input, .side')) return;
  if (operation && ['Enter', ' '].includes(e.key)) { e.preventDefault(); finishOperation(); return; }
  if (S.mode === 'travel') { if (e.key.toLowerCase() === 'm') { e.preventDefault(); closePlaces(); } return; }
  if (S.mode === 'dialog') { dialogKey(e); return; }
  if (S.mode === 'panel') return;
  if (S.mode !== 'walk') return;
  if (e.key.toLowerCase() === 'm') { e.preventDefault(); openPlaces(); return; }
  if (e.target.closest('button') && ['Enter', ' '].includes(e.key)) return;
  const d = KEYS[e.key];
  if (d) { e.preventDefault(); player.path = []; pending = null; routeGoals = null; waypoint = null; if (!held.includes(d)) held.push(d); }
  if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); interact(); }
});
bindEscape({
  layers: () => [
    S.mode === 'create' && G.profile() && (() => $('#create [data-a="cancel"]').click()),
    operation && finishOperation,
    S.mode === 'dialog' && dlg?.combine?.busy && skipCombine,
    S.mode === 'dialog' && closeDialog,
    S.mode === 'travel' && closePlaces,
    S.mode === 'panel' && (() => $('#panel [data-a="back"]') ? renderPanel() : closePanel())
  ]
});
document.addEventListener('keyup', (e) => { const d = KEYS[e.key]; if (d) { const i = held.indexOf(d); if (i >= 0) held.splice(i, 1); } });
window.addEventListener('blur', () => { held.length = 0; });
const world = $('#world');
world.addEventListener('pointerdown', (e) => {
  if (operation) { finishOperation(); return; }
  if (S.mode !== 'walk') return;
  if (e.pointerType !== 'touch') world.focus({ preventScroll: true });
  const r = world.getBoundingClientRect(), sx = (e.clientX - r.left) * 540 / r.width, sy = (e.clientY - r.top) * 960 / r.height;
  const wx = cam.x + sx / S.zoom, wy = cam.y + sy / S.zoom;
  const tx = Math.floor(wx / TS), ty = Math.floor(wy / TS);
  // The finds use their drawn body as well as their tile as a tap target.
  const findHit = [...bins, daily].find((b) => Math.abs(wx - b.x) < 8 && wy >= b.y - 21 && wy <= b.y);
  if (findHit) { walkTo(findHit.tx, findHit.ty); return; }
  // Only a direct sprite tap requests a conversation.
  const hit = npcs.find((n) => Math.abs(wx - n.x) < 8 && wy > n.y - 24 && wy < n.y + 3);
  const mapHit = wx >= mapBoard.x - 9 && wx < mapBoard.x + 10 && wy >= mapBoard.y - 28 && wy <= mapBoard.y + 1;
  if (mapHit && (!hit || hit.y + 0.5 < mapBoard.y)) { walkTo(mapBoard.tx, mapBoard.ty); return; }
  if (hit) {
    if (!player.from && inReach(player, hit)) { faceTo(player, hit); talk(hit); }
    else routeTo(npcGoals(hit), { type: 'npc', npc: hit });
    return;
  }
  walkTo(tx, ty);
});

// ---------- townsfolk wander ----------
function updateNpc(n, dt) {
  if (n.busy || n.from) return;
  n.idle -= dt;
  if (n.idle > 0) return;
  n.idle = 900 + Math.random() * 2600;
  if (Math.random() < 0.3) { n.dir = ['down', 'left', 'right', 'up'][Math.floor(Math.random() * 4)]; return; }
  const dirs = ['down', 'left', 'right', 'up'].filter((d) => { const nx = n.tx + DIR[d][0], ny = n.ty + DIR[d][1]; return Math.abs(nx - n.home[0]) <= 3 && Math.abs(ny - n.home[1]) <= 3 && walkable(nx, ny, n) && !doorAt.has(key(nx, ny)); });
  if (dirs.length) { startMove(n, dirs[Math.floor(Math.random() * dirs.length)]); n.idle = 200 + Math.random() * 900; }
}

// ---------- camera ----------
const cam = { x: 0, y: 0 };
function camTarget() {
  const VW = 540 / S.zoom, VH = 960 / S.zoom;
  return { x: Math.max(0, Math.min(MAPW - VW, player.x - VW / 2)), y: Math.max(0, Math.min(MAPH - VH, player.y - 12 - VH / 2)) };
}

// ---------- drawing ----------
const view = document.createElement('canvas'), vctx = view.getContext('2d');
const lightC = document.createElement('canvas'), lctx = lightC.getContext('2d');
const out = world.getContext('2d');
function sizeView() { view.width = 540 / S.zoom; view.height = 960 / S.zoom; lightC.width = Math.ceil(view.width / 2); lightC.height = Math.ceil(view.height / 2); }
sizeView();
const lights = [];
for (const [x, y] of [...LAMPS, [10, 45], [21, 46]]) lights.push({ x: x * TS + 8, y: y * TS - 10, r: 62, s: 1, lamp: true });
for (const b of BLD) for (const [wx, wy, ww, wh] of b.windows) lights.push({ x: b.x * TS + wx + ww / 2, y: b.y * TS - b.rise + wy + wh / 2 + 10, r: 30 + ww, s: 0.55 });
const RAMP = [mix(NEW.night, T.cream, 0.12), mix(NEW.night, T.cream, 0.32), mix(NEW.night, NEW.dusk, 0.62), mix(NEW.dusk, T.cream, 0.35), T.cream].map((h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)));
let flick = 1;
function lightMap(cx, cy) {
  const w = lightC.width, h = lightC.height, img = lctx.createImageData(w, h), a = img.data;
  const near = lights.filter((l) => l.x > cx - l.r && l.x < cx + w * 2 + l.r && l.y > cy - l.r && l.y < cy + h * 2 + l.r);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const wx = cx + x * 2 + 1, wy = cy + y * 2 + 1;
    let v = 0.3;
    for (const l of near) { const dx = wx - l.x, dy = (wy - l.y) * 1.25, d = Math.sqrt(dx * dx + dy * dy); if (d < l.r) { const f = 1 - d / l.r; v += l.s * f * f * (l.lamp ? flick : 1); } }
    const t = Math.min(1, v) * 4 + (BAYER[(y & 3) * 4 + (x & 3)] / 16 - 0.5) * 0.55;
    const c = RAMP[Math.max(0, Math.min(4, Math.round(t)))], o = (y * w + x) * 4;
    a[o] = c[0]; a[o + 1] = c[1]; a[o + 2] = c[2]; a[o + 3] = 255;
  }
  lctx.putImageData(img, 0, 0);
}
function frameOf(a) { return a.from && !S.reduce ? WALK[Math.floor(a.walk / 2) % 4] : (a.from ? WALK[Math.floor(a.walk / 2) % 4] : 1); }
const LIT_PANE = mix(T.light, T.gold, 0.35), LIT_HI = mix(T.cream, T.light, 0.3);

function draw() {
  const VW = view.width, VH = view.height, cx = Math.round(cam.x), cy = Math.round(cam.y);
  vctx.imageSmoothingEnabled = false;
  vctx.drawImage(ground, cx, cy, VW, VH, 0, 0, VW, VH);
  drawWaypoint(cx, cy);
  // pond and fountain glints (12 fps, stepped)
  const glint = S.reduce ? 0 : Math.floor(S.tick / 3);
  vctx.fillStyle = mix(T.water, T.cream, 0.55);
  for (const [x, y, w, h, count] of [[18, 33, 6, 5, 14], [0, 48, 28, 10, 48]]) {
    for (let i = 0; i < count; i++) {
      const gx = x * TS + 4 + Math.floor(hash(i, glint, 1) * (w * TS - 8)), gy = y * TS + 6 + Math.floor(hash(i, glint, 2) * (h * TS - 12));
      if (kind[Math.floor(gy / TS)]?.[Math.floor(gx / TS)] === 'water') vctx.fillRect(gx - cx, gy - cy, 2, 1);
    }
  }
  // sorted scene: props, buildings, actors
  const items = [];
  for (const b of bins) items.push({ y: b.y, draw: () => {
    const frame = rattle?.bin === b ? [0, 2, 3, 0][Math.min(3, Math.floor((performance.now() - rattle.start) * motionSpeed() / FRAME))] : findStatus.binsSearched.includes(b.id) ? 1 : 0;
    const p = binFrames[frame]; vctx.drawImage(p.cv, b.x - p.ax - cx, b.y - p.ay - cy);
  } });
  items.push({ y: daily.y, draw: () => drawCrate(vctx, daily.x - cx, daily.y - cy, findStatus.crateTaken) });
  for (const p of props) if (p.x + 40 > cx && p.x - 40 < cx + VW && p.y + 10 > cy && p.y - 70 < cy + VH) items.push({ y: p.y, draw: () => {
    // The pinned notice lifts once (4 frames) about every 4 s, like a breeze.
    const lift = instantMotion() ? 0 : Math.floor((S.tick + acc / FRAME) * motionSpeed()) % 48;
    // acc can be slightly negative on the first frame (rAF time < performance.now()).
    const cv = p === mapBoard ? mapFrames[lift > 0 && lift < 4 ? lift : 0].cv : p.cv;
    vctx.drawImage(cv, p.x - p.ax - cx, p.y - p.ay - cy);
  } });
  for (const b of BLD) items.push({ y: (b.y + b.h) * TS - 1, draw: () => vctx.drawImage(b.cv, b.x * TS - cx, b.y * TS - b.rise - cy) });
  for (const a of actors) items.push({ y: a.y + 0.5, draw: () => drawAvatarAt(vctx, a.code, a.dir, frameOf(a), a.x - cx, a.y - cy + 2, 1) });
  items.sort((p, q) => p.y - q.y).forEach((it) => it.draw());
  // fountain spray over the bowl
  const f = fountainProp, fx = f.x - f.ax - cx, fy = f.y - f.ay - cy;
  vctx.fillStyle = mix(T.water, T.cream, 0.6);
  for (let i = 0; i < 6; i++) { const ph = (glint + i * 2) % 6; vctx.fillRect(fx + 32 + [-6, 6, -9, 9, -3, 3][i], fy + 8 + ph, 1, 1); }
  vctx.fillRect(fx + 32, fy + 4 - (glint % 2), 1, 2);
  // chimney smoke: puffs rise in 12 fps steps
  for (const b of BLD) if (b.smoke) {
    for (let i = 0; i < 4; i++) {
      const life = (Math.floor(S.tick / 2) + i * 6) % 24, sx = b.x * TS + b.smoke[0] - cx + Math.round(Math.sin((life + i) * 0.5) * 2) + Math.floor(life / 6), sy = b.y * TS - b.rise + b.smoke[1] - cy - life;
      if (S.reduce && i) continue;
      vctx.fillStyle = S.light === 'eve' ? 'rgba(127,151,168,' + (0.32 - life / 90) + ')' : 'rgba(216,199,162,' + (0.5 - life / 55) + ')';
      const r = 2 + Math.floor(life / 8); vctx.fillRect(sx - r, sy - r, r * 2, r * 2 - 1); vctx.fillRect(sx - r + 1, sy - r - 1, r * 2 - 2, r * 2 + 1);
    }
  }
  // light: evening is a lamp-lit light map; afternoon is a warm wash
  if (S.light === 'eve') {
    lightMap(cx, cy);
    vctx.globalCompositeOperation = 'multiply'; vctx.drawImage(lightC, 0, 0, lightC.width * 2, lightC.height * 2); vctx.globalCompositeOperation = 'source-over';
    // emissive: window panes and lamp glass stay bright
    for (const b of BLD) for (const [wx, wy, ww, wh] of b.windows) {
      const x = b.x * TS + wx - cx, y = b.y * TS - b.rise + wy - cy;
      if (x + ww < 0 || x > VW || y + wh < 0 || y > VH) continue;
      vctx.fillStyle = LIT_PANE; vctx.fillRect(x, y, ww, wh);
      vctx.fillStyle = LIT_HI; vctx.fillRect(x, y, ww, 1);
      vctx.fillStyle = NEW['wood-lo']; if (ww >= 6 && wh >= 6) { vctx.fillRect(x + Math.floor(ww / 2), y, 1, wh); vctx.fillRect(x, y + Math.floor(wh / 2), ww, 1); }
    }
    for (const [lx, ly] of LAMPS) { const x = lx * TS + 8 - 5 - cx, y = ly * TS + 15 - 33 - cy; vctx.fillStyle = LIT_PANE; vctx.fillRect(x + 3, y + 5, 4, 4); vctx.fillStyle = T.cream; vctx.fillRect(x + 4, y + 5 + (flick < 0.9 ? 1 : 0), 2, 2); }
  } else {
    vctx.globalCompositeOperation = 'multiply'; vctx.fillStyle = mix(T.cream, NEW.dusk, 0.35); vctx.fillRect(0, 0, VW, VH); vctx.globalCompositeOperation = 'source-over';
  }
  // upscale with hard edges
  out.imageSmoothingEnabled = false;
  out.drawImage(view, 0, 0, VW * S.zoom, VH * S.zoom);
  drawSigns(cx, cy);
  drawTag(cx, cy);
}
function drawWaypoint(cx, cy) {
  if (!waypoint || S.mode !== 'walk') return;
  const x = waypoint[0] * TS + 8 - cx, y = waypoint[1] * TS + 8 - cy;
  vctx.globalAlpha = 0.65;
  vctx.fillStyle = T.parch;
  for (const [dx, dy] of routeDots(waypointRoute(player, player.path, TS))) vctx.fillRect(dx - cx, dy - cy, 1, 1);
  vctx.globalAlpha = 1;
  vctx.fillStyle = T.ink;
  vctx.fillRect(x - 7, y - 3, 14, 6); vctx.fillRect(x - 5, y - 5, 10, 10);
  vctx.fillStyle = T.gold;
  vctx.fillRect(x - 6, y - 2, 1, 4); vctx.fillRect(x + 5, y - 2, 1, 4);
  vctx.fillRect(x - 4, y - 4, 8, 1); vctx.fillRect(x - 4, y + 3, 8, 1);
  vctx.clearRect(x - 4, y - 2, 8, 4);
  vctx.drawImage(ground, waypoint[0] * TS + 4, waypoint[1] * TS + 6, 8, 4, x - 4, y - 2, 8, 4);
  vctx.fillStyle = T.cream;
  vctx.fillRect(x - 3, y - 10, 2, 2); vctx.fillRect(x + 1, y - 10, 2, 2); vctx.fillRect(x - 1, y - 8, 2, 2);
}
// Building signs in DotGothic16 at screen resolution.
function drawSigns(cx, cy) {
  const Z = S.zoom;
  for (const b of BLD) {
    const s = b.sign; if (!s) continue;
    const x = (b.x * TS + s.x - cx) * Z, y = (b.y * TS - b.rise + s.y - cy) * Z, w = s.w * Z, h = s.h * Z;
    if (x + w < 0 || x > 540 || y + h < 0 || y > 960) continue;
    let size = Math.floor(h * 0.74);
    out.font = `${size}px DotGothic16`;
    while (out.measureText(b.info.jp).width > w - 6 && size > 8) { size--; out.font = `${size}px DotGothic16`; }
    out.textAlign = 'center'; out.textBaseline = 'middle';
    out.fillStyle = s.plaque ? T.ink : (S.light === 'eve' ? mix(T.cream, T.light, 0.2) : T.cream);
    out.fillText(b.info.jp, x + w / 2, y + h / 2 + 1);
  }
}
// The name tag over a townsperson you are facing.
function drawTag(cx, cy) {
  if (S.mode !== 'walk' || player.from) return;
  const n = facingNpc();
  if (!n || n.from) return;
  const Z = S.zoom, x = (n.x - cx) * Z, y = (n.y - 30 - cy) * Z;
  out.font = '14px DotGothic16'; const w = out.measureText(n.info.jp).width + 54;
  out.fillStyle = 'rgba(22,16,11,.9)'; out.fillRect(Math.round(x - w / 2), Math.round(y - 22), Math.round(w), 22);
  out.fillStyle = T.goldlo; out.fillRect(Math.round(x - w / 2), Math.round(y), Math.round(w), 1);
  out.textAlign = 'left'; out.textBaseline = 'middle'; out.fillStyle = T.cream; out.fillText(n.info.jp, Math.round(x - w / 2 + 8), Math.round(y - 10));
  out.font = '600 10px "Pixelify Sans"'; out.fillStyle = T.gold; out.fillText('ENTER', Math.round(x + w / 2 - 40), Math.round(y - 10));
}

// ---------- the place plate ----------
let curPlace = null;
function updatePlace() {
  let best = player.ty >= 44 ? hut : null, bd = 4.5;
  for (const b of BLD) { const d = Math.hypot(player.tx - b.front[0], player.ty - b.front[1]); if (d < bd) { bd = d; best = b; } }
  if (best === curPlace) return;
  curPlace = best;
  const el = $('#place');
  el.classList.remove('on');
  if (best) { $('#place-en').textContent = best.info.en; $('#place-jp').textContent = best.info.jp; void el.offsetWidth; el.classList.add('on'); }
}

// ---------- quick travel and daily finds ----------
const mapToggle = $('#travel-toggle');
mapToggle.classList.add('map-toggle');
mapToggle.type = 'button';
mapToggle.setAttribute('aria-label', 'Map · quick travel');
mapToggle.setAttribute('aria-haspopup', 'dialog');
mapToggle.innerHTML = '<span class="plate map-icon" aria-hidden="true"><canvas width="18" height="18"></canvas><small>M</small></span>';
mapToggle.querySelector('canvas').getContext('2d').drawImage(foldedMapIcon(), 0, 0);
let travelOpener = world;
function mapSound(voice) {
  mapSfx.enabled = VIEWER.sound !== false && VIEWER.volume !== 0;
  mapSfx.volume = (VIEWER.volume ?? 100) / 100;
  if (mapSfx.enabled) { mapSfx.unlock(); mapSfx.play(voice); }
}
function motionSpeed() { return VIEWER.speed === '2' ? 2 : 1; }
function instantMotion() { return S.reduce || VIEWER.speed === 'instant'; }
function stopWalking() {
  held.length = 0; player.path = []; pending = null; routeGoals = null; waypoint = null;
  if (player.from) { player.from = null; player.x = player.tx * TS + 8; player.y = player.ty * TS + 13; }
}
function trapModalTab(e) {
  if (e.key !== 'Tab') return false;
  const modal = !$('#create').hidden ? $('#create') : !$('#panel').hidden ? $('#panel') : !$('#dlg').hidden ? $('#dlg') : null;
  if (!modal) return false;
  const controls = [...modal.querySelectorAll('button:not(:disabled), input')];
  const first = controls[0], last = controls.at(-1);
  if (!first) { e.preventDefault(); return true; }
  if (e.shiftKey && (document.activeElement === first || !modal.contains(document.activeElement))) { e.preventDefault(); last.focus(); }
  else if (!e.shiftKey && (document.activeElement === last || !modal.contains(document.activeElement))) { e.preventDefault(); first.focus(); }
  return true;
}
function openPlaces() {
  if (S.mode !== 'walk' || !G.profile()) return;
  travelOpener = document.activeElement === mapToggle ? mapToggle : world;
  stopWalking(); S.mode = 'travel';
  const p = $('#panel'); p.classList.add('travel-panel');
  p.innerHTML = `<div class="rodbar"></div><div class="sheet"><div class="panel-body"><div class="panel-heading"><div class="label">Quick travel · arrive outside</div><h2 id="travel-title">Go to…</h2><p>Choose a place. No walking required.</p></div><nav class="destinations" aria-label="Places">${places.map((b) => `<button type="button" data-go="${b.id}"><span>${b.info.en}</span><small lang="ja">${b.info.jp}</small></button>`).join('')}</nav></div><div class="acts"><button class="plate" data-close-places>Back to town</button></div></div><div class="rodbar"></div>`;
  p.setAttribute('role', 'dialog'); p.setAttribute('aria-modal', 'true'); p.setAttribute('aria-labelledby', 'travel-title');
  p.hidden = false; $('#veil').classList.add('on'); $('#helpbar').hidden = true;
  $('#travel-toggle').setAttribute('aria-expanded', 'true'); p.querySelector('button').focus({ preventScroll: true });
  mapSound('swish');
}
function closePlaces() {
  $('#panel').hidden = true; $('#panel').innerHTML = ''; $('#panel').classList.remove('travel-panel');
  for (const attr of ['role', 'aria-modal', 'aria-labelledby']) $('#panel').removeAttribute(attr);
  $('#veil').classList.remove('on'); $('#helpbar').hidden = false;
  $('#travel-toggle').setAttribute('aria-expanded', 'false'); S.mode = 'walk';
  travelOpener.focus({ preventScroll: true });
  mapSound('tock');
}
function finishOperation() {
  if (!operation) return;
  const op = operation; operation = null;
  clearTimeout(op.midTimer); clearTimeout(op.endTimer);
  if (!op.midDone) op.mid?.();
  $('#veil').classList.remove('travel'); $('#veil').style.removeProperty('animation-duration'); rattle = null; S.mode = 'walk';
  op.finish?.();
}
function travel(id) {
  if (S.mode !== 'travel') return;
  const b = places.find((p) => p.id === id); if (!b) return;
  closePlaces(); stopWalking();
  const [x, y] = b.front;
  S.mode = 'busy';
  const mid = () => {
    // NPCs already in motion may finish during the fade. Choose at arrival, not departure.
    const arrival = b.upstairs ? nearestFree(x, y, null) : [x, y];
    if (!arrival || !placeActor(player, ...arrival)) return;
    player.dir = 'up';
    const target = camTarget(); cam.x = target.x; cam.y = target.y; updatePlace();
  };
  operation = { mid, midDone: false, finish: b.upstairs ? () => go('casino', { from: 'inn' }) : null };
  if (instantMotion()) { finishOperation(); return; }
  $('#veil').style.animationDuration = `${664 / motionSpeed()}ms`;
  $('#veil').classList.add('travel');
  operation.midTimer = setTimeout(() => { if (operation) { operation.midDone = true; mid(); } }, 332 / motionSpeed());
  operation.endTimer = setTimeout(finishOperation, 664 / motionSpeed());
}
$('#travel-toggle').addEventListener('click', () => { if (S.mode === 'travel') closePlaces(); else openPlaces(); });
$('#veil').addEventListener('pointerdown', () => { if (operation) finishOperation(); });

function refreshFinds() {
  try {
    findStatus = G.profileId ? finds.status(G.profileId) : { binsSearched: [], crateTaken: false, luck: null };
    statusError = null;
  } catch (err) { statusError = err; }
  const luck = $('#luck-status'); luck.hidden = !findStatus.luck;
  luck.textContent = findStatus.luck ? `Luck +${findStatus.luck.pct}% · next pack` : '';
  return !statusError;
}
function findError(err) { showFind('Town', `Could not check the town finds: ${err.message || err}`); }
function refreshDay() {
  if (!refreshFinds() && S.mode === 'walk') findError(statusError);
}
setInterval(refreshDay, 60000);
window.addEventListener('focus', refreshDay);
window.addEventListener('storage', () => {
  try { G.profileId = G.store.getSelectedProfile()?.id || null; }
  catch (err) { findError(err); return; }
  refreshDay();
});
document.addEventListener('visibilitychange', () => { held.length = 0; if (!document.hidden) refreshDay(); });

function showFind(who, text, choices = [{ label: 'Continue' }], note = '') {
  stopWalking();
  if (dlg) closeDialog();
  S.mode = 'dialog'; dlg = { sel: 0, done: true, choices };
  const d = $('#dlg'); d.classList.add('find-dialog'); d.hidden = false;
  d.setAttribute('role', 'dialog'); d.setAttribute('aria-modal', 'true'); d.setAttribute('aria-label', who);
  d.innerHTML = `<div class="box rise"><div class="who"><b>${escH(who)}</b></div><div class="dialog-content"><div class="txt" id="dtxt"></div><p class="find-note"></p></div><div class="ch" id="dch">${choices.map((c, i) => `<button type="button" data-c="${i}" aria-selected="${i === 0}">${escH(c.label)}</button>`).join('')}</div></div>`;
  $('#dtxt').textContent = text; d.querySelector('.find-note').textContent = note;
  d.querySelector('button').focus({ preventScroll: true }); SFX.play('swish');
}
function cardName(code) { const c = G.cardRegistry.resolve(code); return c ? nameOf(c.id) : code; }
function cratePreview(productId) {
  const product = G.shop.listProducts(G.profileId).find((p) => p.id === productId);
  const hist = product?.set && window.SHOP_DATA.products.find((p) => p.id === product.set);
  const preview = document.createElement('div'); preview.className = 'find-pack pack-surface';
  if (hist?.img) {
    const img = new Image(); img.src = url('design/' + hist.img); img.alt = product.name;
    preview.appendChild(img);
  } else {
    // The same card and size as the shop's game-product list thumbnail.
    const id = Object.values(product?.pool || {}).flat().slice(-1)[0];
    if (id) preview.appendChild(makeCard(id, { w: 40 }));
  }
  $('#dtxt').before(preview);
}
async function openCratePack(result) {
  stopWalking(); S.mode = 'pack';
  $('#stage').classList.add('opening-pack');
  try {
    const pack = G.profile().unopened.find((p) => p.id === result.packId);
    if (!pack) throw new Error('Pack is no longer available');
    const product = G.shop.listProducts(G.profileId).find((p) => p.id === pack.productId);
    await openPack(motion.ov, {
      name: result.name, code: product?.set || (pack.productId?.startsWith('year-pack-') ? pack.productId : 'PRACTICE'), price: 'found', returnLabel: 'Back to town',
      drawn: pack.codes.slice(pack.revealed).map((id) => ({ id, rarity: card(id)?.printings?.[0]?.rarity || 'C' })),
      onReveal: () => G.shop.reveal(G.profileId, { requestId: crypto.randomUUID(), packId: pack.id })
    });
  } catch (err) { findError(err); }
  finally {
    $('#stage').classList.remove('opening-pack');
    if (S.mode === 'pack') S.mode = 'walk';
    held.length = 0; world.focus({ preventScroll: true });
  }
}
function inspectFind(target) {
  if (S.mode !== 'walk' || player.from || !G.profileId) return;
  if (!refreshFinds()) { findError(statusError); return; }
  if (target === daily) {
    if (findStatus.crateTaken) { showFind('港 · Harbour', 'The next shipment arrives tomorrow.'); return; }
    try {
      const result = finds.openCrate(G.profileId, { requestId: crypto.randomUUID() });
      refreshFinds();
      showFind('港 · Harbour', `You pried open the crate… a ${result.name} was inside!`, [
        { label: 'Open it now', run: () => openCratePack(result) },
        { label: 'Later' }
      ], 'It waits in the shop’s “Your unopened packs”.');
      cratePreview(result.productId);
    } catch (err) { refreshFinds(); findError(err); }
    return;
  }
  if (findStatus.binsSearched.includes(target.id)) { showFind('路地裏 · Town bin', 'Already searched today.'); return; }
  stopWalking(); S.mode = 'busy';
  const profileId = G.profileId, requestId = crypto.randomUUID();
  rattle = { bin: target, start: performance.now() };
  operation = { midDone: true, finish: () => {
    try {
      const result = finds.searchBin(profileId, { requestId, binId: target.id });
      refreshFinds(); showBinResult(result);
    } catch (err) { refreshFinds(); findError(err); }
  } };
  if (instantMotion()) finishOperation(); else operation.endTimer = setTimeout(finishOperation, 332 / motionSpeed());
}
function showBinResult(r) {
  let text;
  if (r.kind === 'junk') text = `ゴミ箱を探した… ${r.item.jp} ${r.item.en}. Nothing worth keeping.`;
  if (r.kind === 'commons') text = `Found 2 common cards: ${r.cards.map(cardName).join(', ')}. Added to your collection.`;
  if (r.kind === 'food') text = `Found ${r.item.jp} ${r.item.en} and ate it. Luck +${r.luck.pct}% · next pack.`;
  if (r.kind === 'fragment') text = `Found カードの欠片 · ${r.rarity} (${r.combined ? 6 : r.count} / 6).`;
  showFind('路地裏 · Town bin', text || 'Nothing worth keeping.');
  if (r.combined) combineFragments(r).catch((err) => { if (dlg?.combine) showFind('Town', `The card was added to your collection. Could not show the reveal: ${err.message}`); });
}
function skipCombine() {
  if (!dlg?.combine) return;
  dlg.combine.skip = true; dlg.combine.animations.forEach((a) => a.finish());
}
async function combineFragments(result) {
  const current = dlg, card = G.cardRegistry.resolve(result.combined);
  const run = { skip: false, busy: true, animations: new Set() }; current.combine = run;
  const board = document.createElement('div'); board.className = 'find-combine';
  board.innerHTML = `<div class="six">${Array.from({ length: 6 }, (_, i) => `<div class="piece"><span lang="ja">欠片</span>${escH(result.rarity)} · ${i + 1} / 6</div>`).join('')}</div><div class="reveal"></div>`;
  $('#dlg .dialog-content').append(board);
  const animate = async (el, frames, duration, steps) => {
    if (run.skip || instantMotion() || dlg !== current) return;
    const animation = el.animate(frames, { duration: duration / motionSpeed(), easing: `steps(${steps})`, fill: 'forwards' });
    run.animations.add(animation); await animation.finished.catch(() => {}); run.animations.delete(animation); animation.cancel();
  };
  // Load the real art before the brief, skippable combine sequence.
  await art(card);
  if (dlg !== current) return;
  const six = board.querySelector('.six'), frame = six.getBoundingClientRect();
  const scale = $('#stage').getBoundingClientRect().width / 540;
  await Promise.all([...six.children].map((piece) => {
    const rect = piece.getBoundingClientRect();
    return animate(piece, [{ transform: 'translate(0, 0)', opacity: 1 }, { transform: `translate(${(frame.left + frame.width / 2 - rect.left - rect.width / 2) / scale}px, ${(frame.top + frame.height / 2 - rect.top - rect.height / 2) / scale}px)`, opacity: 0 }], 498, 6);
  }));
  if (dlg !== current) return;
  six.style.visibility = 'hidden';
  const node = makeCard(null, { w: 112 }); board.querySelector('.reveal').append(node);
  await animate(node, [{ transform: 'scaleX(1)' }, { transform: 'scaleX(0)' }], 166, 2);
  if (dlg !== current) return;
  node.replaceChildren(...makeCard(card.id, { w: 112 }).childNodes); node.dataset.key = card.id;
  await animate(node, [{ transform: 'scaleX(0)' }, { transform: 'scaleX(1)' }], 166, 2);
  if (dlg !== current) return;
  $('#dtxt').textContent = `The fragments became ${cardName(result.combined)}!`;
  $('#dlg .find-note').textContent = `Added to your collection. カードの欠片 · ${result.rarity} (${result.count} / 6).`;
  run.busy = false;
}
function drawCrate(ctx, x, y, taken) {
  ctx.drawImage(PROTO.crate.cv, x - PROTO.crate.ax, y - PROTO.crate.ay);
  if (!taken) {
    ctx.fillStyle = T.goldlo; ctx.fillRect(x - 1, y - 17, 3, 14);
    ctx.fillStyle = T.gold; ctx.fillRect(x - 3, y - 12, 6, 5);
    ctx.fillStyle = T.cream; ctx.fillRect(x - 2, y - 12, 2, 1);
  }
}

// ---------- the building scroll ----------
let panelSel = 0, panelB = null;
function openBuilding(b) {
  if (S.mode !== 'walk') return;
  stopWalking();
  S.mode = 'panel'; panelB = b; panelSel = 0; held.length = 0; player.path = []; pending = null;
  SFX.play('creak'); SFX.play('knock', 1, 380);
  $('#veil').classList.add('on');
  setTimeout(() => { if (S.mode !== 'panel' || panelB !== b) return; renderPanel(); SFX.play('swish'); }, S.reduce ? 0 : 332);
}
function renderPanel(would) {
  const b = panelB, P = $('#panel');
  P.hidden = false;
  const rows = b.info.opens.map(([en, jp], i) => `<button type="button" data-i="${i}" aria-pressed="${i === panelSel}">${en}<small>${jp}</small></button>`).join('');
  P.innerHTML = `<div class="rodbar"></div><div class="sheet ${would ? '' : 'unroll'}">
    <div class="panel-body"><div class="panel-heading"><div class="ok">${b.info.opens.length > 1 ? 'Choose and enter' : 'Building'}</div>
    <div class="jp">${b.info.jp}</div><div class="en">${b.info.en}</div>
    <p class="ds">${b.info.ds}</p></div>
    ${would ? `<div class="would">${would}</div>` : `<div class="opens" role="group" aria-label="Opens">${rows}</div>`}</div>
    <div class="acts">${would ? '<button class="brass" type="button" data-a="back">Back</button><button class="brass ghost" type="button" data-a="leave">Leave</button>' : '<button class="brass" type="button" data-a="enter">Enter</button><button class="brass ghost" type="button" data-a="leave">Leave</button>'}</div>
  </div><div class="rodbar"></div>`;
  const first = P.querySelector('[data-a]'); if (first) first.focus({ preventScroll: true });
}
$('#panel').addEventListener('click', (e) => {
  const dest = e.target.closest('[data-go]');
  if (dest) { travel(dest.dataset.go); return; }
  if (e.target.closest('[data-close-places]')) { closePlaces(); return; }
  const r = e.target.closest('[data-i]');
  if (r) { panelSel = +r.dataset.i; SFX.play('click'); $('#panel').querySelectorAll('[data-i]').forEach((x) => x.setAttribute('aria-pressed', String(+x.dataset.i === panelSel))); return; }
  const a = e.target.closest('[data-a]'); if (!a) return;
  SFX.play('click');
  if (a.dataset.a === 'leave') closePanel();
  if (a.dataset.a === 'back') renderPanel();
  if (a.dataset.a in ROOM_ACTS) { ROOM_ACTS[a.dataset.a](a); return; }
  if (a.dataset.a === 'enter') {
    enterRoom(panelB.info.opens[panelSel][2]);
  }
});
function closePanel(keepVeil) {
  $('#panel').hidden = true; $('#panel').innerHTML = '';
  if (!keepVeil) $('#veil').classList.remove('on');
  S.mode = 'walk'; player.dir = 'down';
  world.focus({ preventScroll: true });
}

// ---------- dialogue ----------
let dlg = null;
function talk(n) {
  if (S.mode !== 'walk') return;
  if (n === master) { faceTo(n, player); showFind('港の番人 · Harbour master', 'One shipment each day. Find the sealed crate on the pier.'); return; }
  stopWalking();
  S.mode = 'dialog'; held.length = 0; player.path = []; pending = null;
  n.busy = true; faceTo(n, player); faceTo(player, n);
  dlg = { n, sel: 0, text: n.info.lines[n.line % n.info.lines.length], shown: 0, done: false };
  SFX.play('swish');
  const D = $('#dlg'); D.hidden = false;
  D.innerHTML = `<div class="box rise"><div class="who"><b>${n.info.jp}</b><i>${n.info.code}</i></div><div class="dialog-content"><div class="txt" id="dtxt"></div></div><div class="ch" id="dch" role="listbox" aria-label="Choices"></div><span class="more" id="dmore" hidden></span></div>`;
  reveal();
}
function reveal() {
  const tx = $('#dtxt');
  const full = '「' + dlg.text + '」';
  dlg.full = full;
  if (S.reduce) { tx.textContent = full; dlg.shown = full.length; finishReveal(); return; }
  dlg.shown = 1; tx.textContent = full.slice(0, 1);
  clearInterval(dlg.timer);
  dlg.timer = setInterval(() => {
    dlg.shown++; tx.textContent = full.slice(0, dlg.shown);
    if (dlg.shown % 1 === 0 && full[dlg.shown - 1] !== '」') SFX.play('tick', 1);
    if (dlg.shown >= full.length) { clearInterval(dlg.timer); finishReveal(); }
  }, FRAME);
}
function finishReveal() {
  dlg.done = true;
  $('#dtxt').textContent = dlg.full;
  const ch = $('#dch');
  ch.innerHTML = ['Duel', 'Talk', 'Leave'].map((t, i) => `<button type="button" role="option" data-c="${i}" aria-selected="${i === dlg.sel}">${t}</button>`).join('');
}
function choose(i) {
  SFX.play('click');
  if (dlg.choices) { const action = dlg.choices[i]; closeDialog(); action?.run?.(); return; }
  const n = dlg.n;
  if (i === 0) {
    if (!n.info.isNew) { closeDialog(); go('hall', { screen: 'custom', who: n.info.id, spot: spotParam(player) }); return; }
    dlg.sel = 0; dlg.done = false; $('#dch').innerHTML = '';
    dlg.text = 'まだ対戦の準備ができていないんだ。';
    reveal();
    setTimeout(() => { if (dlg) $('#dtxt').insertAdjacentHTML('beforeend', `<div style="font:13px/1.45 var(--f-ui);margin-top:4px;color:#5A4C3A">${n.info.jp} has no duel style yet. Find another opponent in town.</div>`); }, S.reduce ? 0 : (dlg.text.length + 3) * FRAME);
    return;
  }
  if (i === 1) { n.line++; dlg.text = n.info.lines[n.line % n.info.lines.length]; dlg.done = false; $('#dch').innerHTML = ''; reveal(); return; }
  closeDialog();
}
function closeDialog() {
  clearInterval(dlg && dlg.timer);
  if (dlg?.n) dlg.n.busy = false;
  if (dlg?.combine) { dlg.combine.skip = true; dlg.combine.animations.forEach((a) => a.cancel()); }
  $('#dlg').classList.remove('find-dialog');
  for (const attr of ['role', 'aria-modal', 'aria-label']) $('#dlg').removeAttribute(attr);
  dlg = null; $('#dlg').hidden = true; $('#dlg').innerHTML = ''; S.mode = 'walk';
  world.focus({ preventScroll: true });
}
$('#dlg').addEventListener('click', (e) => {
  if (dlg?.combine?.busy) { skipCombine(); return; }
  const c = e.target.closest('[data-c]');
  if (c) { choose(+c.dataset.c); return; }
  if (dlg && !dlg.done) { clearInterval(dlg.timer); finishReveal(); }
});
function dialogKey(e) {
  if (!dlg) return;
  if (dlg.combine?.busy && ['Enter', ' '].includes(e.key)) { e.preventDefault(); skipCombine(); return; }
  if (e.key === 'Tab') return;
  if (!dlg.done) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); clearInterval(dlg.timer); finishReveal(); } return; }
  if (['ArrowLeft', 'ArrowRight', 'a', 'd', 'A', 'D'].includes(e.key)) {
    e.preventDefault(); const count = dlg.choices?.length || 3; dlg.sel = (dlg.sel + (/Right|d|D/.test(e.key) ? 1 : count - 1)) % count; SFX.play('tock');
    $('#dch').querySelectorAll('button').forEach((b, i) => b.setAttribute('aria-selected', String(i === dlg.sel)));
    $('#dch').querySelector(`[data-c="${dlg.sel}"]`)?.focus({ preventScroll: true });
  }
  if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault();
    const selected = e.target.closest('[data-c]');
    choose(selected ? Number(selected.dataset.c) : dlg.sel);
  }
}

// ---------- profile creation ----------
let createSel = 'HERO_OX';
function openCreate() {
  stopWalking();
  S.mode = 'create'; held.length = 0;
  $('#veil').classList.add('on');
  const C = $('#create'); C.hidden = false;
  C.innerHTML = `<div class="card"><div class="rodbar"></div><div class="sheet unroll">
    <div class="panel-body"><h2>New Duelist</h2><p class="lead">Your name and how you walk through town. You can make more profiles at the Inn.</p>
    <div class="field"><label for="cname">Name</label><input id="cname" maxlength="12" value="${G.profile() ? '' : ''}" placeholder="Your name" autocomplete="off" spellcheck="false"></div>
    <div class="field"><label>Choose your duelist</label></div>
    <div class="heroes" role="radiogroup" aria-label="Hero">${HEROES.map((h) => `<button class="hero" type="button" role="radio" data-h="${h.code}" aria-checked="${h.code === createSel}"><canvas width="80" height="112"></canvas><div><b>${h.jp}</b><span>${h.en}</span></div></button>`).join('')}</div></div>
    <div class="acts"><button class="brass" type="button" data-a="begin">Begin</button>${G.profile() ? '<button class="brass ghost" type="button" data-a="cancel">Cancel</button>' : ''}</div>
  </div><div class="rodbar"></div></div>`;
  SFX.play('swish');
}
$('#create').addEventListener('click', (e) => {
  const h = e.target.closest('[data-h]');
  if (h) { createSel = h.dataset.h; SFX.play('click'); $('#create').querySelectorAll('.hero').forEach((x) => x.setAttribute('aria-checked', String(x.dataset.h === createSel))); return; }
  const a = e.target.closest('[data-a]'); if (!a) return;
  SFX.play('click');
  if (a.dataset.a === 'begin') {
    const v = $('#cname').value.trim();
    if (!v) { $('#cname').focus(); SFX.play('tock'); return; }
    const p = G.store.createProfile(v);
    G.store.updateProfile(p.id, (x) => { x.settings.hero = createSel; });
    grantStarterDecks(G.store, p.id, G.products, G.cardRegistry);
    G.store.selectProfile(p.id); G.profileId = p.id;
    S.name = v; setHero(createSel); placeActor(player, player.tx, player.ty); hud();
  }
  $('#create').hidden = true; $('#create').innerHTML = ''; $('#veil').classList.remove('on'); S.mode = 'walk';
  world.focus({ preventScroll: true });
});
function drawCreate() {
  const C = $('#create'); if (C.hidden) return;
  const DIRS = ['down', 'left', 'up', 'right'];
  C.querySelectorAll('.hero').forEach((b) => {
    const ctx = b.querySelector('canvas').getContext('2d'), chosen = b.dataset.h === createSel;
    ctx.imageSmoothingEnabled = false; ctx.fillStyle = '#4F483E'; ctx.fillRect(0, 0, 80, 112);
    ctx.drawImage(ground, 12 * TS, 34 * TS, 20, 28, 0, 0, 80, 112);
    const d = chosen && !S.reduce ? DIRS[Math.floor(S.tick / 8) % 4] : 'down';
    drawAvatar(ctx, b.dataset.h, d, S.reduce ? 1 : WALK[Math.floor(S.tick / 2) % 4], 0, 0, 4);
  });
}

// ---------- the real profile: HUD, rooms behind the doors ----------
function setHero(code) { S.hero = code; player.code = code; createSel = code; }
function hud() {
  const p = G.profile();
  $('#pname').textContent = p ? p.name : '—';
  $('#year').textContent = p ? p.selectedYear : '—';
  $('#gold').textContent = p ? p.currency.toLocaleString() : '0';
  refreshFinds();
}
function year(d) {
  const p = G.profile(); if (!p || S.mode !== 'walk' || operation) return;
  const y = Math.max(2002, Math.min(2009, p.selectedYear + d));
  if (y === p.selectedYear) return;
  G.store.updateProfile(p.id, (x) => { x.selectedYear = y; });
  SFX.play('tock'); hud();
}
$('#yl').addEventListener('click', () => year(-1)); $('#yr').addEventListener('click', () => year(1));
setInterval(() => { if (S.lightMode === 'auto') S.light = clockLight(); }, 60000);
document.body.classList.toggle('rm', S.reduce);
SFX.enabled = VIEWER.sound !== false;

const escH = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const PNAME = Object.fromEntries(AVATARS.map((a) => [a.id, a.jp]));
function oppOf(m) { const p = m.aiContext?.personality; return (typeof p === 'object' ? p.name || PNAME[p.id] : PNAME[p]) || '対戦相手'; }
function records() {
  const p = G.profile();
  const done = Object.values(p.matches || {}).filter((m) => m.status !== 'active').sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
  const won = done.filter((m) => m.status !== 'surrendered' && m.state.winner === m.playerIndex).length;
  const cups = Object.values(p.tournaments || {});
  const champ = cups.filter((t) => t.player?.place === 'champion').length;
  const rows = done.slice(0, 8).map((m) => {
    const w = m.status !== 'surrendered' && m.state.winner === m.playerIndex;
    return `<li><b class="${w ? 'w' : 'l'}">${w ? '勝' : '負'}</b> ${escH(oppOf(m))} · turn ${m.state.turn} · +${m.reward?.amount || 0} G</li>`;
  }).join('');
  return `<p class="rp"><strong>${won}–${done.length - won}</strong> in ${done.length} duels · ${cups.length} cups · ${champ} won</p>` +
    (rows ? `<ul class="recs">${rows}</ul>` : '<p class="rp">No duels yet. The Duel Hall is across the square.</p>');
}
function profiles() {
  const cur = G.profileId;
  return `<div class="opens">${G.store.listProfiles().map((x) => `<button type="button" data-a="use" data-id="${x.id}" aria-pressed="${x.id === cur}">${escH(x.name)}<small>${x.currency.toLocaleString()} G</small></button>`).join('')}</div>` +
    `<p class="rp"><button class="brass" type="button" data-a="new">New duelist</button></p>`;
}
function saving() {
  return `<p class="rp">Your save lives in this browser. Export it to keep a copy, or import a copy back (profiles are added, never overwritten).</p>
    <p class="rp"><button class="brass" type="button" data-a="export">Export save</button> <button class="brass ghost" type="button" data-a="import">Import save</button></p>
    <p class="rp"><button class="brass ghost" type="button" data-a="restore">Restore from backup (replace)</button></p>`;
}
const SET_KEY = 'dm-classic.table-settings.v1';
function settingsHtml() {
  const v = { back: 1, arena: 1, speed: '1', sound: true, tapToCharge: true, turnTimer: 60, ...VIEWER };
  const seg = (k, opts) => `<div class="opens setrow">${opts.map(([val, t]) => `<button type="button" data-a="set" data-k="${k}" data-v="${val}" aria-pressed="${String(v[k]) === String(val)}">${t}</button>`).join('')}</div>`;
  return `<p class="rp">Card back</p>${seg('back', [[1, 'Oxblood crest'], [2, 'Navy heraldry'], [3, 'Forest ledger'], [4, 'Walnut inlay']])}
    <p class="rp">Table surface</p>${seg('arena', [[1, 'Baize study'], [2, 'Library walnut'], [3, 'Oxblood leather'], [4, 'Castle flagstone']])}
    <p class="rp">Speed · sound</p>${seg('speed', [['1', '1×'], ['2', '2×'], ['instant', 'Instant']])}${seg('sound', [[true, 'Sound on'], [false, 'Off']])}
    <p class="rp">Tap mana to charge · turn timer</p>${seg('tapToCharge', [[true, 'Tap mana: On'], [false, 'Off']])}${seg('turnTimer', [[0, 'Off'], [60, '60s'], [90, '90s'], [120, '120s']])}`;
}
let room = null;
function enterRoom(kind) {
  if (kind === 'casino') { go('casino', { from: 'inn' }); return; }
  if (kind === 'shipment') { renderPanel('<p class="rp">One shipment each day. Find the sealed crate on the pier.</p>'); return; }
  if (['shop', 'workshop'].includes(kind)) { go(kind); return; }
  if (['casual', 'custom', 'tourney'].includes(kind)) { go('hall', { screen: kind }); return; }
  room = kind;
  renderPanel(kind === 'records' ? records() : kind === 'profiles' ? profiles() : kind === 'save' ? saving() : settingsHtml());
}
const ROOM_ACTS = {
  restore() { restoreFromFile(G.store, $('#panel .sheet')); },
  use(b) { G.store.selectProfile(b.dataset.id); G.profileId = b.dataset.id; const p = G.profile(); S.name = p.name; setHero(heroOf(p)); hud(); renderPanel(profiles()); },
  new() { closePanel(true); openCreate(); },
  export() {
    const u = URL.createObjectURL(new Blob([G.store.exportData()], { type: 'application/json' }));
    const l = Object.assign(document.createElement('a'), { href: u, download: `DM Classic save ${new Date().toISOString().slice(0, 10)}.json` });
    l.click(); setTimeout(() => URL.revokeObjectURL(u), 1000);
  },
  import() {
    const f = Object.assign(document.createElement('input'), { type: 'file', accept: '.json,application/json' });
    f.onchange = async () => {
      try { G.store.importData(await f.files[0].text(), { mode: 'merge' }); renderPanel('<p class="rp">Imported. Existing profiles were kept.</p>'); }
      catch (err) { renderPanel(`<p class="rp">Import failed: ${escH(err.message)}. Nothing was changed.</p>`); }
    };
    f.click();
  },
  set(b) {
    const k = b.dataset.k, raw = b.dataset.v;
    VIEWER[k] = raw === 'true' ? true : raw === 'false' ? false : (k === 'back' || k === 'arena' || k === 'turnTimer') ? Number(raw) : raw;
    try { localStorage.setItem(SET_KEY, JSON.stringify(VIEWER)); } catch { /* private window */ }
    if (k === 'sound') SFX.enabled = VIEWER.sound;
    renderPanel(settingsHtml());
  }
};
hud();
if (statusError && G.profile()) findError(statusError);
if (!G.profile()) setTimeout(() => openCreate(), 300);
// Coming back from a page: restore the duel spot or stand outside the door.
{
  const q = new URLSearchParams(location.search);
  const spot = parseSpot(q.get('spot'), COLS, ROWS);
  const from = q.get('at');
  const b = from && BLD.find((x) => x.id === from);
  if (spot) {
    placeActor(player, spot.tx, spot.ty);
    player.dir = spot.dir;
  } else if (b) {
    const [fx, fy] = b.front;
    const arrival = from === 'inn' ? nearestFree(fx, fy, null) : [fx, fy];
    if (arrival) placeActor(player, ...arrival);
    player.dir = 'down';
  }
}

// ---------- loop ----------
// Opt-in headless diagnostics. Check every reserved endpoint, not just actor destinations.
const debugTown = new URLSearchParams(location.search).has('debugTown');
function assertActorTiles() {
  const reserved = new Map();
  for (const a of actors) for (const [x, y] of [[a.tx, a.ty], ...(a.from ? [a.from] : [])]) {
    const k = key(x, y);
    if (solid[y]?.[x] !== false) throw new Error('Town actor on solid tile: ' + k);
    if (a === player) continue;
    const near = [k, key(x, y - 1), key(x, y + 1)].some((t) => reserved.has(t) && reserved.get(t) !== a);
    if (near) throw new Error('Town actor overlap: ' + k);
    reserved.set(k, a);
  }
  return true;
}
if (debugTown) window.__townDebug = {
  actors, player, npcs, places, bins, daily, mapBoard, solid, S, cam, nearestFree, placeActor, startMove,
  updateActor, updateNpc, travel, openPlaces, finishOperation, inspectFind, assertActorTiles,
  stopWalking, walkTo, controlPlayer, bfs, get waypoint() { return waypoint; }
};
{ const t = camTarget(); cam.x = t.x; cam.y = t.y; }
let last = performance.now(), acc = 0;
function loop(now) {
  let dt = Math.min(100, now - last); last = now;
  acc += dt;
  while (acc >= FRAME) {
    acc -= FRAME; S.tick++;
    for (const a of actors) if (a.from) a.walk++;
    flick = S.reduce ? 1 : (hash(S.tick, 3, 5) < 0.06 ? 0.82 : 1);
  }
  controlPlayer();
  for (const a of actors) updateActor(a, dt);
  if (S.mode === 'walk' || S.mode === 'dialog') for (const n of npcs) updateNpc(n, dt);
  if (debugTown) assertActorTiles();
  const t = camTarget();
  if (S.reduce) { cam.x = t.x; cam.y = t.y; } else { const k = 1 - Math.pow(0.82, dt / 16.7); cam.x += (t.x - cam.x) * k; cam.y += (t.y - cam.y) * k; }
  updatePlace();
  mapToggle.disabled = !G.profileId || !['walk', 'travel'].includes(S.mode);
  draw();
  drawCreate();
  requestAnimationFrame(loop);
}
document.fonts.ready.then(() => {
  draw();
  hideLoader(stageEl);
  requestAnimationFrame(loop);
});
