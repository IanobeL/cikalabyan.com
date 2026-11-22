// Copied from the approved design draft (design/APPROVALS.md, 2026-10-21). Edit here for the game; the design/ copy is the review record.
// DM Classic walking avatars v1 + approved rank insignia A.
// Sixteen MBTI townsfolk (the same people as design/characters.html) plus four player heroes,
// drawn procedurally as top-down 3/4 RPG sprites: a 16 x 24 body inside a 20 x 28 cell (room for
// hats, brims and props), 4 directions x 3 walk frames (step, stand, step), auto-shaded from the
// top-left and outlined with a darkened neighbour colour. Plain ES module, no DOM until first draw.
//
//   drawAvatar(ctx, code, dir, frame, x, y, scale)   x, y = top-left of the cell at that scale
//   drawAvatarAt(ctx, code, dir, frame, footX, footY, scale)   anchored at the feet
//   WALK = [0, 1, 2, 1]   walk cycle; frame 1 is the standing pose

// ---------- palette: DESIGN-GUIDELINE.md §3 only; every other tone is a mix of two of these ----------
export const T = Object.freeze({ ink: '#2A2119', parch: '#E6D9BC', parch2: '#D8C7A2', ox: '#6B2B2B', ox2: '#4A1C1C', navy: '#24324A', forest: '#2F4A3A', cream: '#F3E9CF', gold: '#C9A45A', goldlo: '#8C6E35', steel: '#7F97A8', light: '#D6C68C', water: '#5D7E95', darkness: '#4B4050', fire: '#9C4C3A', nature: '#5E7A46' });
const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const hex = (c) => '#' + c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');
const MIXC = new Map();
export function mix(a, b, k) {
  const key = a + b + k;
  if (!MIXC.has(key)) { const x = rgb(a), y = rgb(b); MIXC.set(key, hex(x.map((v, i) => v + (y[i] - v) * k))); }
  return MIXC.get(key);
}
// Skin tones, identical to characters.html.
const SKIN = mix(T.parch, T.fire, 0.22), TAN = mix(T.parch2, T.fire, 0.38), PALE = mix(T.parch, T.steel, 0.28);
const INK = T.ink, EYE = T.ink;

export const CELL = Object.freeze({ w: 20, h: 28, footX: 10, footY: 25 });
export const DIRS = Object.freeze(['down', 'left', 'right', 'up']);
export const WALK = Object.freeze([0, 1, 2, 1]);
const W = CELL.w, H = CELL.h;

// ---------- who they are (ids and lines from data/personalities.json; ESTJ / ESFJ added 2026-10-21) ----------
export const AVATARS = Object.freeze([
  { code: 'INTJ', id: 'cool_strategist', jp: '冷静な策士', en: 'The Strategist', group: 'Analysts', lines: ['計算どおりだ。', '盤面は、整った。', '勝利への道筋は見えている。'] },
  { code: 'INTP', id: 'graveyard_mage', jp: '墓場の魔術師', en: 'The Grave Mage', group: 'Analysts', lines: ['墓地は終わりではない…始まりだ。', '倒れた者たちよ、再び立て。', 'ククク…まだ足りぬ。'] },
  { code: 'ENTJ', id: 'champion', jp: '王者', en: 'The Champion', group: 'Analysts', lines: ['挑戦者か。全力で来い。', '王者の名は伊達じゃない。', 'いいデュエルだった。'] },
  { code: 'ENTP', id: 'speed_kid', jp: 'スピード小僧', en: 'The Speed Kid', group: 'Analysts', lines: ['おそいおそい！', 'シールド、もらったぁ！', 'スピードこそ最強だね！'] },
  { code: 'INFJ', id: 'hand_hate_shadow', jp: '手札破壊の影', en: 'The Hand Thief', group: 'Diplomats', lines: ['その手札、いただこう。', '選択肢は奪わせてもらう。', '闇の中で静かに削るのさ。'] },
  { code: 'INFP', id: 'trigger_believer', jp: 'トリガー信者', en: 'The Believer', group: 'Diplomats', lines: ['シールドを割ってごらん…来るよ。', 'トリガーは裏切らない！', 'S・トリガー、発動！'] },
  { code: 'ENFJ', id: 'hot_blooded_hero', jp: '熱血ヒーロー', en: 'The Hero', group: 'Diplomats', lines: ['熱いデュエルにしようぜ！', 'オレの切り札、見せてやる！', 'まだまだ、ここからだ！'] },
  { code: 'ENFP', id: 'neighborhood_kid', jp: '近所の子', en: 'The Neighbor Kid', group: 'Diplomats', lines: ['見て見て！これ強いんだよ！', 'えいっ、こうげきー！', 'もう一回やろ！'] },
  { code: 'ISTJ', id: 'cautious_veteran', jp: '慎重な老将', en: 'The Veteran', group: 'Sentinels', lines: ['焦りは禁物じゃ。', '石橋は叩いて渡るものよ。', '若いの、勝負はまだ長いぞ。'] },
  { code: 'ISFJ', id: 'iron_guardian', jp: '鉄壁の守護者', en: 'The Guardian', group: 'Sentinels', lines: ['その攻撃は通さない。', '守りこそ最大の武器だ。', 'ここから先へは行かせん。'] },
  { code: 'ESTJ', id: 'strict_master', jp: '規律の師範', en: 'The Master', group: 'Sentinels', lines: ['ルールは守ってもらうぞ。', '手順どおりに、確実にな。', '礼に始まり、礼に終わる。'] },
  { code: 'ESFJ', id: 'shop_keeper', jp: '世話焼きの店主', en: 'The Shop Keeper', group: 'Sentinels', lines: ['いらっしゃい、一戦どうだい？', 'お茶でも飲みながら、ゆっくりね。', 'いい勝負には、いいパックをあげよう。'] },
  { code: 'ISTP', id: 'rush_artisan', jp: '速攻職人', en: 'The Artisan', group: 'Explorers', lines: ['無駄なく、速く、正確に。', '三ターンで仕上げる。', 'これが職人の速攻だ。'] },
  { code: 'ISFP', id: 'earth_grower', jp: '大地の育て屋', en: 'The Grower', group: 'Explorers', lines: ['じっくり育てるのが一番さ。', 'マナが実ったら、大物の出番だ。', '大地の恵みを見せてあげよう。'] },
  { code: 'ESTP', id: 'gambler', jp: '博打師', en: 'The Gambler', group: 'Explorers', lines: ['勝負は賭けてこそ面白い！', 'さあ、丁か半か！', '運も実力のうちってね。'] },
  { code: 'ESFP', id: 'show_off', jp: '見せたがり', en: 'The Showman', group: 'Explorers', lines: ['どう？このクリーチャー、かっこいいでしょ！', 'みんな、ちゃんと見ててよ！', '主役はこのボクさ！'] }
].map((a) => Object.freeze(a)));

// The four player heroes, picked when a profile is created (user decision 2026-10-20).
export const HEROES = Object.freeze([
  { code: 'HERO_OX', jp: '紅の決闘者', en: 'Oxblood duelist', look: 'Spiky dark hair, oxblood jacket with brass trim, deck case at the hip' },
  { code: 'HERO_NAVY', jp: '紺の決闘者', en: 'Navy duelist', look: 'Long tied-back hair, navy long coat, brass clasp and a satchel' },
  { code: 'HERO_FOREST', jp: '緑の決闘者', en: 'Forest duelist', look: 'Broad build, bandana, forest vest over parchment shirt, rolled sleeves' },
  { code: 'HERO_WALNUT', jp: '胡桃の決闘者', en: 'Walnut duelist', look: 'Slim, flat cap and round goggles, walnut coat with brass buttons and scarf' }
].map((a) => Object.freeze(a)));

// ---------- pixel painter ----------
function painter() {
  const px = new Array(W * H).fill(null);
  const p = {
    dy: 0,
    put(x, y, c, sh = true) { y += p.dy; if (x < 0 || y < 0 || x >= W || y >= H) return; px[y * W + x] = c == null ? null : { c, sh }; },
    rect(x, y, w, h, c, sh) { for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) p.put(x + i, y + j, c, sh); },
    rows(list, c, sh) { for (const [y, x0, x1] of list) p.rect(x0, y, x1 - x0 + 1, 1, c, sh); },
    pat(x, y, w, h, a, b, kind) {
      for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
        const X = x + i, Y = y + j + p.dy, alt = kind === 'mail' ? (X + Y) % 2 : ((X >> 1) + (Y >> 1)) % 2;
        p.put(X, y + j, alt ? b : a);
      }
    },
    px
  };
  return p;
}

const HEAD = [[6, 7, 12], [7, 6, 13], [8, 5, 14], [9, 5, 14], [10, 5, 14], [11, 5, 14], [12, 5, 14], [13, 5, 14], [14, 5, 14], [15, 6, 13]];
const CROWN = [[6, 7, 12], [7, 6, 13], [8, 5, 14], [9, 5, 14]];

// ---------- the shared body ----------
function legs(p, d, f, leg, shoe) {
  p.dy = 0;
  if (d === 'left') {
    const far = mix(leg, INK, 0.25), farS = mix(shoe, INK, 0.25);
    if (f === 1) { p.rect(8, 22, 4, 2, leg); p.rect(10, 22, 1, 2, far); p.rect(7, 24, 5, 1, shoe); return; }
    const fc = f === 0 ? leg : far, bc = f === 0 ? far : leg, fs = f === 0 ? shoe : farS, bs = f === 0 ? farS : shoe;
    p.rows([[22, 10, 11], [23, 11, 12]], bc); p.rect(11, 24, 3, 1, bs);
    p.rows([[22, 8, 9], [23, 7, 8]], fc); p.rect(5, 24, 3, 1, fs);
    return;
  }
  const L = f === 0 ? 3 : f === 2 ? 1 : 2, R = f === 2 ? 3 : f === 0 ? 1 : 2;
  p.rect(7, 22, 2, L, leg); p.rect(7, 22 + L, 2, 1, shoe);
  p.rect(11, 22, 2, R, leg); p.rect(11, 22 + R, 2, 1, shoe);
}
function robeFeet(p, d, f, shoe) {
  p.dy = 0;
  if (d === 'left') { p.rect(f === 0 ? 5 : f === 2 ? 9 : 6, 24, 3, 1, shoe); return; }
  if (f !== 2) p.rect(7, 24, 2, 1, shoe);
  if (f !== 0) p.rect(11, 24, 2, 1, shoe);
}
function robe(p, d, f, c, top) {
  // A long robe from the shoulders to the ankles, flaring a little and swinging with the step.
  p.dy = 0;
  if (d === 'left') {
    p.rect(7, top, 6, 22 - top, c);
    const s = f === 0 ? -1 : f === 2 ? 1 : 0;
    p.rect(6 + s, 22, 7, 2, c); p.put(13, 22, c);
  } else {
    p.rect(6, top, 8, 22 - top, c);
    p.rows([[22, 5, 14], [23, 5, 14]], c);
    if (f === 0) p.put(5, 23, null); if (f === 2) p.put(14, 23, null);
  }
}
function torso(p, d, top, len, c, hip) {
  p.dy = 0;
  if (d === 'left') { p.rect(7, top, 6, len, c); p.rect(7, top + len, 6, 1, hip || c); }
  else { p.rect(6, top, 8, len, c); p.rect(6, top + len, 8, 1, hip || c); }
}
function handPos(d, f, top, len) {
  if (d === 'left') return f === 1 ? [9, top + len] : f === 0 ? [11, top + len - 1] : [7, top + len - 1];
  return [14, top + len + (f === 0 ? -1 : f === 2 ? 1 : 0)];
}
function arms(p, d, f, top, len, sleeve, hand, o = {}) {
  p.dy = 0;
  if (d === 'left') {
    const s = mix(sleeve, INK, 0.16);
    if (f === 1) { p.rect(9, top, 2, len, s); p.rect(9, top + len, 2, 1, hand); }
    else if (f === 0) { p.rect(10, top, 2, len - 1, s); p.rect(11, top + len - 1, 2, 1, hand); }
    else { p.rect(8, top, 2, len - 1, s); p.rect(7, top + len - 1, 2, 1, hand); }
    return;
  }
  const lL = len + (f === 0 ? 1 : f === 2 ? -1 : 0), lR = len + (f === 2 ? 1 : f === 0 ? -1 : 0);
  if (!o.noLeft) { p.rect(5, top, 1, lL, sleeve); p.put(5, top + lL, hand); }
  if (!o.noRight) { p.rect(14, top, 1, lR, sleeve); p.put(14, top + lR, hand); }
  if (o.wide) { p.rect(4, top, 1, 2, sleeve); p.rect(15, top, 1, 2, sleeve); }
}
function head(p, top, skin) { p.dy = top - 16; p.rows(HEAD, skin); }
function eyes(p, d, o = {}) {
  const c = o.c || EYE;
  if (d === 'down') {
    p.rect(8, 12, 1, o.h || 2, c, false); p.rect(11, 12, 1, o.h || 2, c, false);
    if (o.blush) { p.put(7, 14, o.blush, false); p.put(12, 14, o.blush, false); }
  } else if (d === 'left') {
    p.rect(6, 12, 1, o.h || 2, c, false);
    if (o.nose !== false) p.put(4, 12, o.skin);
    if (o.blush) p.put(7, 14, o.blush, false);
  }
}
// Generic hair: o.side = sideburn length, o.fringe = x list for row 10, o.long = falls past the shoulders.
function hair(p, d, c, o = {}) {
  const side = o.side ?? 2;
  if (d === 'down') {
    p.rows(CROWN, c); p.rect(5, 10, 1, side, c); p.rect(14, 10, 1, side, c);
    for (const x of o.fringe || []) p.put(x, 10, c);
    if (o.long) { p.rect(5, 10, 1, 6, c); p.rect(14, 10, 1, 6, c); p.rect(4, 12, 1, 5, c); p.rect(15, 12, 1, 5, c); }
  } else if (d === 'left') {
    p.rows(CROWN, c); p.rows([[10, 8, 14], [11, 11, 14], [12, 12, 14], [13, 12, 14], [14, 12, 13]], c);
    p.put(5, 10, c);
    for (const x of o.fringe || []) if (x < 9) p.put(x - 1, 10, c);
    if (o.long) p.rows([[14, 11, 14], [15, 12, 14], [16, 12, 14], [17, 13, 14]], c);
  } else {
    p.rows(HEAD.slice(0, 9), c); p.rows([[15, 6, 7], [15, 12, 13]], c);
    if (o.long) p.rows([[15, 6, 13], [16, 6, 13], [17, 7, 12]], c);
  }
}

// One sprite: s = type spec, d = 'down' | 'left' | 'up', f = 0 | 1 | 2.
function paint(s, d, f) {
  const p = painter(), top = s.top ?? 16, len = s.len ?? 5;
  const skin = s.skin, sleeve = s.sleeve || s.body, hand = s.hand || skin;
  if (s.behind) { p.dy = 0; s.behind(p, d, f, top, len); }
  if (s.robe) { robeFeet(p, d, f, s.shoe); robe(p, d, f, s.robe, top); }
  else { legs(p, d, f, s.leg, s.shoe); torso(p, d, top, len, s.body, s.hip); }
  p.dy = 0; if (s.deco) s.deco(p, d, f, top, len);
  p.dy = 0; arms(p, d, f, top, len, sleeve, hand, s.armOpts || {});
  head(p, top, skin);
  if (s.head) s.head(p, d, f, skin);
  p.dy = 0; if (s.front) s.front(p, d, f, top, len, handPos(d, f, top, len));
  return p.px;
}

// ---------- the sixteen (matching design/characters.html) and the four heroes ----------
const HAIR_N = mix(INK, T.navy, 0.4), COLLAR = mix(T.navy, T.steel, 0.25), BROWN = mix(INK, T.ox, 0.3);
const SPEC = {
  // INTJ: gaunt, slicked tall hair, high steel-navy collar, a monocle that catches the light; long navy coat.
  INTJ: { skin: PALE, body: T.navy, leg: mix(INK, T.navy, 0.5), shoe: INK,
    deco: (p, d, f, top, len) => {
      if (d === 'left') p.rect(7, top + len, 6, 2, T.navy); else { p.rect(6, top + len, 8, 2, T.navy); }
      if (d === 'down') { p.put(9, top + 1, T.gold, false); p.put(9, top + 3, T.gold, false); }
    },
    head: (p, d, f, skin) => {
      hair(p, d, HAIR_N, { side: 1 }); p.rows([[5, 8, 11]], HAIR_N); if (d === 'left') p.put(12, 5, HAIR_N);
      eyes(p, d, { skin });
      if (d === 'down') { p.put(11, 12, T.gold, false); p.put(11, 13, T.cream, false); p.put(12, 14, T.gold, false); p.rect(5, 13, 1, 3, COLLAR); p.rect(6, 14, 1, 2, COLLAR); p.rect(14, 13, 1, 3, COLLAR); p.rect(13, 14, 1, 2, COLLAR); }
      if (d === 'left') { p.put(6, 12, T.gold, false); p.put(6, 13, T.cream, false); p.rect(10, 13, 3, 3, COLLAR); }
      if (d === 'up') p.rect(5, 13, 10, 3, COLLAR);
    } },
  // INTP: a pointed hood with nothing inside but two pin lights and a row of teeth; carries a candle.
  INTP: { skin: T.darkness, robe: T.darkness, shoe: INK, hand: mix(PALE, T.darkness, 0.3), sleeve: T.darkness,
    head: (p, d) => {
      const hood = T.darkness;
      if (d === 'left') {
        p.rows([[4, 12, 13], [5, 11, 14], [16, 7, 13]], hood); p.rect(5, 10, 10, 6, hood); p.put(4, 12, null);
        p.rect(5, 10, 3, 5, INK, false); p.put(6, 12, T.gold, false); p.put(5, 14, T.parch2, false);
      } else if (d === 'down') {
        p.rows([[4, 9, 10], [5, 8, 11], [15, 5, 14], [16, 5, 14]], hood); p.rect(4, 10, 1, 6, hood); p.rect(15, 10, 1, 6, hood);
        p.rect(7, 10, 6, 5, INK, false); p.put(8, 12, T.gold, false); p.put(11, 12, T.gold, false);
        p.put(8, 14, T.parch2, false); p.put(10, 14, T.parch2, false);
      } else { p.rows([[4, 9, 10], [5, 8, 11], [15, 5, 14], [16, 5, 14], [17, 6, 13]], hood); p.rect(4, 10, 1, 6, hood); p.rect(15, 10, 1, 6, hood); }
    },
    front: (p, d, f, top, len, [hx, hy]) => {
      if (d === 'up') return;
      const x = d === 'left' ? hx - 1 : hx + 1;
      p.rect(x, hy - 3, 1, 3, T.parch); p.put(x, hy - 4, T.gold, false); p.put(x, hy - 5, T.cream, false);
    } },
  // ENTJ: a gold crown, fur collar, oxblood cape; broad and still.
  ENTJ: { skin: SKIN, body: T.ox, leg: mix(INK, T.ox, 0.4), shoe: BROWN, sleeve: T.ox,
    behind: (p, d, f, top) => {
      const cape = T.ox2;
      if (d === 'down') p.rect(4, top, 12, 23 - top, cape);
      else if (d === 'left') { p.rect(10, top, 4, 23 - top, cape); p.rect(14, top + 2, 1, 21 - top - (f === 1 ? 2 : 0), cape); }
    },
    deco: (p, d, f, top) => {
      if (d === 'up') { p.rect(5, top, 10, 23 - top, T.ox2); p.rect(4, top + 2, 12, 21 - top, T.ox2); p.put(4, 22, null); p.put(15, 22, null); }
      const fur = T.parch2;
      if (d === 'left') p.rect(7, top, 7, 1, fur); else p.rect(4, top, 12, 1, fur);
      if (d === 'down') p.rect(9, top + 1, 2, 4, T.gold, false);
    },
    head: (p, d, f, skin) => {
      hair(p, d, BROWN, { side: 3 });
      if (d !== 'up') eyes(p, d, { skin });
      if (d === 'down') { p.rect(7, 11, 2, 1, BROWN, false); p.rect(11, 11, 2, 1, BROWN, false); p.rows([[14, 7, 12], [15, 8, 11]], BROWN); }
      if (d === 'left') { p.rows([[14, 5, 9], [15, 6, 8]], BROWN); p.rect(5, 11, 2, 1, BROWN, false); }
      const g = T.gold;
      p.rows([[5, 6, 13], [4, 6, 13]], g); p.put(6, 3, g); p.put(9, 3, g); p.put(10, 3, g); p.put(13, 3, g); p.put(9, 2, g);
      if (d !== 'up') { p.put(8, 4, T.fire, false); p.put(11, 4, T.fire, false); }
    } },
  // ENTP: wild rust hair, goggles pushed up, fire scarf, too many teeth.
  ENTP: { skin: SKIN, body: mix(T.fire, INK, 0.4), leg: mix(INK, T.navy, 0.35), shoe: T.fire,
    deco: (p, d, f, top) => {
      if (d === 'left') { p.rect(7, top, 6, 1, T.fire); p.rows([[top + 1, 12, 14], [top + 2, 13, 15 - (f === 1 ? 1 : 0)]], T.fire); }
      else if (d === 'down') { p.rect(6, top, 8, 1, T.fire); p.rect(12, top + 1, 2, 3, T.fire); }
      else { p.rect(6, top, 8, 1, T.fire); p.rect(8, top + 1, 2, 3, T.fire); }
    },
    head: (p, d, f, skin) => {
      const h = mix(T.fire, T.ox, 0.5);
      hair(p, d, h, { side: 3 });
      p.rows([[5, 6, 7], [5, 10, 11], [5, 13, 13], [4, 7, 7], [4, 10, 10], [3, 10, 10]], h); p.put(4, 9, h); p.put(15, 9, h); p.put(4, 13, null);
      if (d === 'down') {
        p.rect(5, 8, 10, 1, INK, false); p.rect(7, 7, 2, 2, T.steel, false); p.rect(11, 7, 2, 2, T.steel, false); p.put(7, 7, T.cream, false);
        eyes(p, d, { skin }); p.rect(8, 14, 4, 1, T.parch, false); p.put(9, 14, mix(T.parch, INK, 0.4), false);
      } else if (d === 'left') {
        p.rect(5, 8, 9, 1, INK, false); p.rect(5, 7, 2, 2, T.steel, false); eyes(p, d, { skin }); p.rect(5, 14, 2, 1, T.parch, false);
      } else p.rect(5, 8, 10, 1, INK, false);
    } },
  // INFJ: a hood over a blank porcelain mask, one eye open and one painted tear; cards fanned in the hand.
  INFJ: { skin: T.parch, robe: mix(T.darkness, INK, 0.5), shoe: INK, hand: PALE, sleeve: mix(T.darkness, INK, 0.5),
    head: (p, d) => {
      const hood = mix(T.darkness, INK, 0.45), mask = T.parch;
      if (d === 'up') { p.rows(HEAD, hood); p.rows([[5, 7, 12], [15, 5, 14], [16, 5, 14]], hood); p.rect(4, 9, 1, 7, hood); p.rect(15, 9, 1, 7, hood); return; }
      p.rows([[5, 7, 12], [6, 6, 13], [7, 5, 14], [8, 4, 15], [9, 4, 15], [15, 4, 15], [16, 5, 14]], hood);
      p.rect(4, 10, 1, 5, hood); p.rect(15, 10, 1, 5, hood);
      if (d === 'down') {
        p.rect(6, 9, 8, 6, mask, false); p.rect(7, 15, 6, 1, mask, false); p.rect(5, 10, 1, 4, hood);
        p.rect(7, 12, 2, 1, mix(T.parch2, INK, 0.4), false); p.rect(11, 12, 1, 2, INK, false); p.rect(8, 13, 1, 2, T.ox, false); p.rect(9, 14, 2, 1, mix(T.parch2, INK, 0.35), false);
      } else {
        p.rect(10, 9, 5, 7, hood); p.rect(5, 9, 5, 7, mask, false); p.put(4, 12, mask, false); p.put(6, 12, INK, false); p.put(6, 13, INK, false); p.put(5, 14, mix(T.parch2, INK, 0.35), false);
      }
    },
    front: (p, d, f, top, len, [hx, hy]) => {
      if (d === 'up') return;
      const x = d === 'left' ? hx - 3 : hx;
      p.rect(x, hy - 3, 2, 3, T.gold); p.rect(x + 1, hy - 4, 2, 3, T.ox); p.put(x + 2, hy - 4, T.gold); p.put(x, hy - 3, T.ox);
    } },
  // INFP: veiled, eyes closed, a small light pendant at the chest.
  INFP: { skin: SKIN, robe: mix(T.parch2, INK, 0.35), shoe: mix(INK, T.ox, 0.3), sleeve: mix(T.parch2, INK, 0.35),
    deco: (p, d, f, top) => { if (d === 'down') { p.rect(9, top + 1, 2, 2, T.light, false); p.put(9, top + 1, T.cream, false); } },
    head: (p, d, f, skin) => {
      const veil = T.parch, h = mix(T.parch2, T.ox, 0.45);
      if (d === 'up') { p.rows(HEAD, veil); p.rows([[5, 7, 12], [15, 5, 14], [16, 5, 14], [17, 5, 14], [18, 6, 13]], veil); p.rect(4, 9, 1, 9, veil); p.rect(15, 9, 1, 9, veil); return; }
      p.rows([[5, 7, 12], [6, 6, 13], [7, 5, 14], [8, 5, 14]], veil);
      if (d === 'down') {
        p.rect(4, 8, 1, 10, veil); p.rect(15, 8, 1, 10, veil); p.rect(5, 9, 1, 8, veil); p.rect(14, 9, 1, 8, veil);
        p.rows([[9, 6, 13], [10, 6, 7], [10, 12, 13]], h);
        p.rect(7, 12, 2, 1, EYE, false); p.rect(11, 12, 2, 1, EYE, false); p.put(9, 14, mix(T.fire, INK, 0.3), false); p.put(10, 14, mix(T.fire, INK, 0.3), false);
      } else {
        p.rows([[9, 8, 15], [10, 9, 15], [11, 10, 15], [12, 10, 15], [13, 10, 15], [14, 10, 15], [15, 10, 15], [16, 11, 15], [17, 12, 15], [18, 13, 14]], veil);
        p.rows([[9, 5, 7], [10, 5, 6]], h); p.rect(5, 12, 2, 1, EYE, false); p.put(4, 12, skin);
      }
    } },
  // ENFJ: spiked red hair, a headband with trailing tails, oxblood jacket over a white-ish V.
  ENFJ: { skin: SKIN, body: T.ox, leg: mix(INK, T.navy, 0.4), shoe: mix(INK, T.ox, 0.25),
    deco: (p, d, f, top) => { if (d === 'down') { p.rect(8, top, 4, 1, T.parch); p.rect(9, top + 1, 2, 1, T.parch); } if (d === 'left') p.rect(7, top, 2, 2, T.parch); },
    head: (p, d, f, skin) => {
      const h = T.fire, band = T.ox2;
      hair(p, d, h, { side: 2, fringe: [7, 9, 12] });
      p.rows([[5, 5, 14], [4, 6, 7], [4, 9, 10], [4, 12, 13], [3, 7, 7], [3, 9, 9], [3, 12, 12], [2, 9, 9]], h); p.put(4, 6, h); p.put(15, 6, h);
      if (d === 'down') {
        p.rect(5, 9, 10, 1, band); p.rect(15, 10, 1, 3, band); p.put(16, 12, band);
        p.rect(7, 11, 2, 1, EYE, false); p.rect(11, 11, 2, 1, EYE, false); eyes(p, d, { skin });
      } else if (d === 'left') {
        p.rect(5, 9, 10, 1, band); const t = f === 1 ? 0 : 1; p.rows([[10, 14, 16], [11 - t, 16, 17]], band);
        eyes(p, d, { skin }); p.rect(5, 11, 2, 1, EYE, false);
      } else { p.rect(5, 9, 10, 1, band); p.rect(9, 10, 2, 1, band); p.rows([[11, 8, 8], [12, 7, 7], [11, 11, 11], [12, 12, 12]], band); }
    } },
  // ENFP: a small kid, cap on backwards, big round eyes, holding up their best card.
  ENFP: { top: 19, len: 2, skin: SKIN, body: mix(T.nature, T.parch2, 0.3), hip: T.navy, leg: SKIN, shoe: T.fire,
    head: (p, d, f, skin) => {
      const cap = T.navy, h = mix(T.goldlo, INK, 0.3);
      hair(p, d, h, { side: 1 });
      p.rows([[6, 7, 12], [7, 6, 13], [8, 5, 14], [9, 5, 14]], cap);
      if (d === 'down') { p.put(9, 9, h); p.put(10, 9, h); p.rect(7, 12, 2, 2, EYE, false); p.rect(11, 12, 2, 2, EYE, false); p.put(7, 12, T.cream, false); p.put(11, 12, T.cream, false); p.put(9, 14, mix(skin, T.fire, 0.4), false); }
      if (d === 'left') { p.rect(14, 8, 3, 2, mix(cap, INK, 0.2)); p.rect(5, 12, 2, 2, EYE, false); p.put(5, 12, T.cream, false); p.put(4, 12, skin); }
      if (d === 'up') p.rows([[9, 7, 12], [10, 8, 11]], mix(cap, INK, 0.25));
    },
    front: (p, d, f, top, len, [hx, hy]) => {
      if (d === 'up') return;
      const x = d === 'left' ? hx - 3 : hx;
      p.rect(x, hy - 5, 3, 4, T.fire); p.rect(x + 1, hy - 4, 1, 2, T.parch, false);
    } },
  // ISTJ: nose-guard helm, an eyepatch, a beard like a waterfall, mail and pauldrons, a sword at the hip.
  ISTJ: { skin: SKIN, body: mix(T.steel, INK, 0.45), leg: mix(INK, T.steel, 0.3), shoe: INK, sleeve: mix(T.steel, INK, 0.35),
    behind: (p, d, f, top) => { if (d === 'down') { p.rect(3, top + 3, 1, 6, mix(INK, T.ox, 0.3)); p.put(3, top + 2, T.gold); } if (d === 'left') { p.rows([[top + 4, 12, 13], [top + 5, 13, 14], [top + 6, 14, 15]], mix(INK, T.ox, 0.3)); } },
    deco: (p, d, f, top, len) => {
      if (d === 'left') p.pat(7, top, 6, len, mix(T.steel, INK, 0.45), mix(T.steel, INK, 0.6), 'mail');
      else p.pat(6, top, 8, len, mix(T.steel, INK, 0.45), mix(T.steel, INK, 0.6), 'mail');
      const pa = T.steel;
      if (d === 'left') p.rect(8, top - 1, 5, 2, pa); else { p.rect(4, top - 1, 3, 2, pa); p.rect(13, top - 1, 3, 2, pa); }
      if (d !== 'up') p.rect(d === 'left' ? 7 : 6, top + len, d === 'left' ? 6 : 8, 1, BROWN);
    },
    head: (p, d) => {
      const helm = T.steel, rim = mix(T.steel, INK, 0.3), beard = mix(T.parch2, T.steel, 0.45);
      p.rows([[5, 7, 12], [6, 6, 13], [7, 5, 14], [8, 5, 14], [9, 5, 14]], helm); p.rect(4, 9, 12, 1, rim);
      if (d === 'down') {
        p.rect(9, 10, 2, 3, helm);
        p.rect(7, 11, 2, 2, INK, false); p.put(6, 10, INK, false); p.rect(11, 12, 1, 1, EYE, false);
        p.rows([[13, 6, 13], [14, 6, 13], [15, 7, 12], [16, 7, 12], [17, 8, 11], [18, 9, 10]], beard); p.rect(8, 13, 4, 1, mix(INK, T.steel, 0.3), false);
      } else if (d === 'left') {
        p.rect(5, 10, 1, 3, helm); p.put(6, 12, EYE, false); p.put(4, 12, SKIN);
        p.rows([[13, 4, 10], [14, 4, 10], [15, 5, 9], [16, 6, 9], [17, 6, 8]], beard); p.rect(11, 10, 3, 4, rim);
      } else p.rows([[10, 5, 14], [11, 5, 14], [12, 6, 13]], rim);
    } },
  // ISFJ: a great helm with a glow in the visor slit, mail, a tall shield raised.
  ISFJ: { skin: T.steel, body: mix(T.steel, INK, 0.35), leg: mix(T.steel, INK, 0.5), shoe: INK, sleeve: mix(T.steel, INK, 0.25), hand: T.steel,
    behind: (p, d, f, top) => { if (d === 'up') shield(p, 6, top - 1); },
    deco: (p, d, f, top, len) => { if (d === 'left') p.pat(7, top, 6, len, mix(T.steel, INK, 0.35), mix(T.steel, INK, 0.5), 'mail'); else p.pat(6, top, 8, len, mix(T.steel, INK, 0.35), mix(T.steel, INK, 0.5), 'mail'); },
    head: (p, d) => {
      p.rows([[4, 7, 12], [5, 6, 13]], T.steel);
      if (d === 'down') { p.rect(6, 10, 8, 1, INK, false); p.put(8, 10, T.gold, false); p.put(11, 10, T.gold, false); p.put(8, 13, INK, false); p.put(11, 13, INK, false); p.rect(9, 11, 2, 4, mix(T.steel, INK, 0.2)); }
      if (d === 'left') { p.rect(5, 10, 5, 1, INK, false); p.put(6, 10, T.gold, false); p.put(6, 13, INK, false); }
      p.rect(5, 6, 10, 1, T.gold, false);
    },
    front: (p, d, f, top) => { if (d === 'down') shield(p, 1, top - 1); if (d === 'left') shield(p, 2, top - 1); } },
  // ESTJ (new): bald, heavy moustache, navy uniform with brass epaulettes and buttons, a gavel.
  ESTJ: { skin: TAN, body: T.navy, leg: mix(INK, T.navy, 0.5), shoe: INK, armOpts: { wide: true },
    deco: (p, d, f, top) => {
      if (d === 'down') { p.rect(4, top, 3, 1, T.gold); p.rect(13, top, 3, 1, T.gold); [1, 3].forEach((y) => { p.put(8, top + y, T.gold, false); p.put(11, top + y, T.gold, false); }); }
      if (d === 'left') p.rect(8, top, 4, 1, T.gold);
      if (d === 'up') { p.rect(4, top, 3, 1, T.gold); p.rect(13, top, 3, 1, T.gold); }
    },
    head: (p, d, f, skin) => {
      const side = mix(T.parch2, INK, 0.3), m = mix(INK, T.ox, 0.3);
      if (d === 'down') {
        p.rect(5, 10, 1, 3, side); p.rect(14, 10, 1, 3, side); p.rect(8, 7, 2, 1, mix(skin, T.cream, 0.5), false);
        p.rect(7, 11, 2, 1, INK, false); p.rect(11, 11, 2, 1, INK, false); p.put(8, 12, EYE, false); p.put(11, 12, EYE, false);
        p.rect(7, 13, 6, 1, m, false); p.put(6, 14, m, false); p.put(13, 14, m, false);
      } else if (d === 'left') {
        p.rect(10, 10, 4, 3, side); p.put(11, 11, skin); p.rect(8, 7, 2, 1, mix(skin, T.cream, 0.5), false);
        p.rect(5, 11, 2, 1, INK, false); p.put(6, 12, EYE, false); p.put(4, 12, skin); p.rect(4, 13, 4, 1, m, false); p.put(4, 14, m, false);
      } else p.rows([[11, 5, 14], [12, 5, 14]], side);
    },
    front: (p, d, f, top, len, [hx, hy]) => {
      if (d === 'up') return;
      const x = d === 'left' ? hx - 1 : hx + 1;
      p.rect(x, hy - 3, 1, 4, mix(T.ox2, T.goldlo, 0.35)); p.rect(x - 1, hy - 5, 3, 2, T.ox2);
    } },
  // ESFJ (new): the shop keeper. Hair in a bun, round brass glasses, oxblood dress, apron, a fresh pack.
  ESFJ: { skin: SKIN, robe: T.ox, shoe: BROWN, sleeve: T.ox,
    deco: (p, d, f, top) => { if (d === 'down') { p.rect(7, top + 2, 6, 22 - top, T.parch); p.put(7, top + 1, T.parch); p.put(12, top + 1, T.parch); } if (d === 'left') p.rect(7, top + 2, 2, 22 - top, T.parch); },
    head: (p, d, f, skin) => {
      const h = mix(INK, T.ox, 0.3);
      hair(p, d, h, { side: 5, long: false });
      if (d === 'left') { p.rows([[2, 12, 13], [3, 11, 14], [4, 11, 14], [5, 12, 13]], h); p.put(11, 5, T.ox); }
      else { p.rows([[2, 9, 10], [3, 8, 11], [4, 8, 11]], h); p.rect(8, 5, 4, 1, T.ox); }
      if (d === 'down') {
        p.rect(7, 11, 2, 1, T.gold, false); p.rect(11, 11, 2, 1, T.gold, false); p.rect(7, 12, 2, 1, mix(T.parch2, T.cream, 0.5), false); p.rect(11, 12, 2, 1, mix(T.parch2, T.cream, 0.5), false);
        p.rect(9, 12, 2, 1, T.gold, false); p.rect(7, 13, 2, 1, EYE, false); p.rect(11, 13, 2, 1, EYE, false);
        p.rect(9, 14, 2, 1, T.ox, false); p.put(7, 14, mix(skin, T.fire, 0.35), false); p.put(12, 14, mix(skin, T.fire, 0.35), false);
      } else if (d === 'left') {
        p.rect(5, 11, 3, 1, T.gold, false); p.rect(5, 12, 2, 1, mix(T.parch2, T.cream, 0.5), false); p.rect(5, 13, 2, 1, EYE, false); p.put(4, 12, skin); p.rect(7, 12, 4, 1, T.gold, false);
      }
    },
    front: (p, d, f, top, len, [hx, hy]) => {
      if (d === 'up') return;
      const x = d === 'left' ? hx - 2 : hx;
      p.rect(x, hy - 4, 3, 4, T.navy); p.rect(x, hy - 3, 3, 1, T.gold);
    } },
  // ISTP: leather hood, welding goggles glowing, a respirator, leather apron, a wrench.
  ISTP: { skin: TAN, body: mix(T.fire, INK, 0.5), leg: mix(INK, T.fire, 0.25), shoe: INK,
    deco: (p, d, f, top) => { const a = mix(T.ox2, T.goldlo, 0.25); if (d === 'down') { p.rect(7, top + 1, 6, 23 - top, a); p.rect(8, top + 3, 1, 3, T.steel, false); p.rect(11, top + 3, 1, 3, T.steel, false); } if (d === 'left') p.rect(7, top + 1, 2, 23 - top, a); },
    head: (p, d) => {
      const hood = mix(T.ox, INK, 0.35), resp = mix(T.steel, INK, 0.45);
      p.rows([[5, 7, 12], [6, 6, 13], [7, 5, 14], [8, 4, 15], [9, 4, 15], [15, 5, 14], [16, 5, 14]], hood); p.rect(4, 10, 1, 5, hood); p.rect(15, 10, 1, 5, hood);
      if (d === 'up') { p.rows(HEAD, hood); p.rect(5, 11, 10, 1, INK, false); return; }
      if (d === 'down') {
        p.rect(5, 11, 10, 1, INK, false); p.rect(7, 11, 2, 2, T.gold, false); p.rect(11, 11, 2, 2, T.gold, false); p.put(7, 11, T.cream, false);
        p.rows([[13, 7, 12], [14, 7, 12], [15, 8, 11]], resp); p.rect(6, 14, 1, 2, INK, false); p.rect(13, 14, 1, 2, INK, false);
      } else {
        p.rect(9, 9, 6, 7, hood); p.rect(4, 11, 6, 1, INK, false); p.rect(5, 11, 2, 2, T.gold, false);
        p.rows([[13, 3, 7], [14, 3, 7], [15, 4, 7]], resp); p.rect(3, 14, 1, 2, INK, false);
      }
    },
    front: (p, d, f, top, len, [hx, hy]) => {
      if (d === 'up') return;
      const x = d === 'left' ? hx - 1 : hx + 1;
      p.rect(x, hy - 4, 1, 5, T.steel); p.put(x - 1, hy - 5, T.steel); p.put(x + 1, hy - 5, T.steel);
    } },
  // ISFP: a wide straw hat, eyes closed in a smile, freckles, leaves at the shoulder, a seedling pot.
  ISFP: { skin: TAN, body: mix(T.nature, INK, 0.25), leg: mix(T.parch2, INK, 0.45), shoe: BROWN,
    deco: (p, d, f, top) => { const l = mix(T.nature, T.light, 0.25); if (d !== 'left') { p.rect(5, top, 2, 1, l); p.rect(13, top, 2, 1, l); p.put(4, top, l); } else p.rect(9, top, 3, 1, l); },
    head: (p, d, f, skin) => {
      const straw = mix(T.light, T.parch2, 0.4), band = T.nature;
      hair(p, d, mix(T.goldlo, INK, 0.35), { side: 2 });
      p.rows([[4, 7, 12], [5, 6, 13], [6, 6, 13], [7, 6, 13]], straw); p.rect(6, 7, 8, 1, band);
      if (d === 'up') p.rows([[8, 2, 17], [9, 2, 17], [10, 3, 16]], straw);
      else p.rows([[8, 2, 17], [9, 3, 16]], straw);
      if (d === 'down') {
        p.rect(7, 12, 2, 1, EYE, false); p.rect(11, 12, 2, 1, EYE, false);
        [[7, 13], [12, 13], [6, 14], [13, 14]].forEach(([x, y]) => p.put(x, y, mix(T.fire, skin, 0.4), false)); p.rect(9, 14, 2, 1, mix(T.fire, INK, 0.3), false);
      } else if (d === 'left') { p.rect(5, 12, 2, 1, EYE, false); p.put(4, 12, skin); p.put(7, 13, mix(T.fire, skin, 0.4), false); }
    },
    front: (p, d, f, top, len, [hx, hy]) => {
      if (d === 'up') return;
      const x = d === 'left' ? hx - 3 : hx;
      p.rect(x, hy - 1, 3, 2, mix(T.fire, T.parch, 0.3)); p.put(x + 1, hy - 2, T.nature); p.put(x, hy - 3, T.nature); p.put(x + 2, hy - 3, T.nature);
    } },
  // ESTP: the gambler. A wide dark brim hides the face but two pin-light eyes and a long grin. Dice in hand.
  ESTP: { skin: mix(TAN, INK, 0.45), body: T.ox2, leg: mix(INK, T.ox, 0.3), shoe: INK, sleeve: T.ox2, hand: TAN,
    deco: (p, d, f, top, len) => {
      if (d === 'down') { p.rect(8, top, 4, 1, T.ox); p.rect(9, top + 1, 2, 2, T.ox); p.rect(6, top + len, 8, 2, T.ox2); }
      if (d === 'left') p.rect(7, top + len, 6, 2, T.ox2);
    },
    head: (p, d) => {
      const hat = mix(INK, T.ox, 0.4);
      hair(p, d, mix(INK, T.ox, 0.2), { side: 3 });
      p.rows([[3, 8, 11], [4, 7, 12], [5, 7, 12], [6, 7, 12]], hat); p.rect(7, 6, 6, 1, T.goldlo);
      if (d === 'up') p.rows([[7, 2, 17], [8, 3, 16]], hat); else p.rows([[7, 2, 17], [8, 2, 17], [9, 4, 15]], hat);
      if (d === 'down') { p.put(8, 11, T.cream, false); p.put(11, 11, T.cream, false); p.rect(7, 13, 6, 1, T.parch, false); [8, 10, 12].forEach((x) => p.put(x, 13, mix(INK, T.ox, 0.4), false)); }
      if (d === 'left') { p.put(6, 11, T.cream, false); p.rect(4, 13, 4, 1, T.parch, false); p.put(5, 13, mix(INK, T.ox, 0.4), false); }
    },
    front: (p, d, f, top, len, [hx, hy]) => {
      if (d === 'up') return;
      const x = d === 'left' ? hx - 2 : hx + 1;
      p.rect(x, hy - 1, 2, 2, T.parch); p.put(x, hy - 1, INK, false);
    } },
  // ESFP: the showman. Tall top hat with a feather, painted star, checkered brass jacket, a card held high.
  ESFP: { skin: SKIN, body: T.gold, leg: T.ox2, shoe: INK, sleeve: T.gold,
    armOpts: { noRight: true },
    deco: (p, d, f, top, len) => {
      if (d === 'left') p.pat(7, top, 6, len, T.gold, mix(T.gold, INK, 0.3), 'check'); else p.pat(6, top, 8, len, T.gold, mix(T.gold, INK, 0.3), 'check');
      if (d === 'down') { p.rect(8, top, 4, 1, T.navy, false); p.rect(9, top + 1, 2, 1, T.navy, false); }
    },
    head: (p, d, f, skin) => {
      const hat = T.ox2;
      hair(p, d, mix(INK, T.goldlo, 0.3), { side: 2 });
      p.rect(7, 0, 6, 6, hat); p.rect(5, 6, 10, 2, hat); p.rect(7, 4, 6, 1, T.gold);
      const fx = d === 'left' ? 12 : 12; p.put(fx + 1, 3, T.fire); p.put(fx + 2, 2, T.fire); p.put(fx + 2, 1, T.fire); p.put(fx + 3, 0, T.fire);
      if (d === 'down') { eyes(p, d, { skin }); p.put(6, 13, T.gold, false); p.put(7, 14, T.gold, false); p.put(5, 14, T.gold, false); p.rect(8, 14, 4, 1, T.ox2, false); p.rect(8, 14, 4, 1, T.ox2, false); }
      if (d === 'left') { eyes(p, d, { skin }); p.put(5, 14, T.ox2, false); p.put(7, 13, T.gold, false); }
    },
    front: (p, d, f, top) => {
      // The right arm is up, holding a card above the head (left-facing: in front of the face).
      if (d === 'left') { p.rect(5, top - 2, 2, 3, T.gold); p.put(4, top - 3, SKIN); p.rect(2, top - 9, 4, 5, T.gold); p.rect(3, top - 8, 2, 3, T.parch, false); p.put(3, top - 7, T.fire, false); return; }
      p.rect(14, top - 3, 1, 4, T.gold); p.put(15, top - 3, T.gold); p.put(15, top - 4, SKIN);
      p.rect(14, top - 9, 4, 5, T.gold); p.rect(15, top - 8, 2, 3, d === 'up' ? T.ox2 : T.parch, false); if (d !== 'up') p.put(15, top - 7, T.fire, false);
    } },

  // ---------- player heroes ----------
  // Oxblood: spiky dark hair, oxblood jacket with brass trim, parchment shirt, navy trousers, a deck case.
  HERO_OX: { skin: SKIN, body: T.ox, leg: T.navy, shoe: mix(INK, T.ox, 0.3), sleeve: T.ox,
    deco: (p, d, f, top, len) => {
      if (d === 'down') { p.rect(8, top, 4, 2, T.parch); p.rect(7, top, 1, len, T.gold, false); p.rect(12, top, 1, len, T.gold, false); p.rect(6, top + len, 8, 1, mix(INK, T.ox, 0.3)); p.rect(12, top + len, 2, 2, T.goldlo); }
      if (d === 'left') { p.rect(7, top, 1, len, T.gold, false); p.rect(7, top + len, 6, 1, mix(INK, T.ox, 0.3)); p.rect(11, top + len, 2, 2, T.goldlo); }
      if (d === 'up') p.rect(6, top + len, 8, 1, mix(INK, T.ox, 0.3));
    },
    head: (p, d, f, skin) => {
      const h = mix(INK, T.goldlo, 0.25);
      hair(p, d, h, { side: 2, fringe: [6, 8, 9, 11, 13] });
      p.rows([[5, 7, 8], [5, 11, 12], [4, 8, 8], [4, 12, 12], [5, 9, 10]], h); p.put(4, 8, h); p.put(15, 8, h);
      if (d === 'left') { p.rows([[5, 12, 14], [6, 14, 15], [7, 15, 15]], h); p.put(4, 9, h); }
      eyes(p, d, { skin, blush: d === 'down' ? mix(skin, T.fire, 0.35) : null });
    } },
  // Navy: long hair tied back, navy long coat with a brass clasp, a satchel strap.
  HERO_NAVY: { skin: SKIN, body: T.navy, leg: mix(INK, T.navy, 0.3), shoe: BROWN, sleeve: T.navy,
    deco: (p, d, f, top, len) => {
      if (d === 'left') { p.rect(7, top + len, 6, 2, T.navy); p.rect(12, top + 2, 2, 3, mix(T.goldlo, T.ox2, 0.4)); }
      else { p.rect(6, top + len, 8, 2, T.navy); if (d === 'up') { p.rect(12, top + 3, 2, 3, mix(T.goldlo, T.ox2, 0.4)); } }
      if (d === 'down') { [[12, 0], [11, 1], [10, 2], [9, 3], [8, 4]].forEach(([x, y]) => p.put(x, top + y, mix(T.goldlo, T.ox2, 0.4), false)); p.rect(9, top, 2, 1, T.gold, false); p.rect(6, top + 4, 2, 2, mix(T.goldlo, T.ox2, 0.4)); }
    },
    head: (p, d, f, skin) => {
      const h = mix(INK, T.ox, 0.15);
      hair(p, d, h, { side: 4, fringe: [6, 7, 12, 13] });
      if (d === 'left') { p.rows([[11, 14, 15], [12, 15, 16], [13, 15, 16], [14, 16, 16]], h); p.put(14, 10, T.gold); }
      if (d === 'up') { p.rect(9, 15, 2, 4, h); p.rect(9, 10, 2, 1, T.gold); }
      if (d === 'down') { p.put(15, 12, h); p.put(15, 13, h); }
      eyes(p, d, { skin, blush: d === 'down' ? mix(skin, T.fire, 0.35) : null });
      if (d === 'down') { p.put(8, 11, INK, false); p.put(11, 11, INK, false); }
    } },
  // Forest: broad, a bandana, forest vest over a parchment shirt with rolled sleeves.
  HERO_FOREST: { skin: TAN, body: T.parch2, leg: mix(T.goldlo, INK, 0.45), shoe: INK, sleeve: T.parch2, armOpts: { wide: true },
    deco: (p, d, f, top, len) => {
      const v = T.forest;
      if (d === 'down') { p.rect(6, top, 2, len, v); p.rect(12, top, 2, len, v); p.rect(6, top + len, 8, 1, mix(INK, T.goldlo, 0.3)); p.put(9, top + len, T.gold, false); }
      if (d === 'left') { p.rect(9, top, 4, len, v); p.rect(7, top + len, 6, 1, mix(INK, T.goldlo, 0.3)); }
      if (d === 'up') { p.rect(6, top, 8, len, v); p.rect(6, top + len, 8, 1, mix(INK, T.goldlo, 0.3)); }
    },
    head: (p, d, f, skin) => {
      const h = mix(INK, T.goldlo, 0.4), band = T.nature;
      hair(p, d, h, { side: 3 });
      p.rows([[6, 7, 12], [7, 6, 13], [8, 5, 14]], band); p.put(9, 9, band, false);
      if (d === 'left') p.rows([[9, 14, 16], [10, 15, 16 + (f === 1 ? 0 : 1)]], band);
      if (d === 'up') p.rows([[9, 9, 10], [10, 8, 8], [10, 11, 11]], band);
      if (d === 'down') { p.rect(7, 11, 2, 1, h, false); p.rect(11, 11, 2, 1, h, false); }
      eyes(p, d, { skin });
      if (d === 'down') p.rect(9, 14, 2, 1, mix(skin, INK, 0.3), false);
    } },
  // Walnut: slim, a flat cap with round goggles on the brim, walnut coat with brass buttons, a scarf.
  HERO_WALNUT: { skin: PALE, body: mix(T.ox2, T.goldlo, 0.35), leg: mix(INK, T.forest, 0.35), shoe: BROWN, sleeve: mix(T.ox2, T.goldlo, 0.35),
    deco: (p, d, f, top, len) => {
      const sc = T.gold;
      if (d === 'down') { p.rect(6, top, 8, 1, sc); p.rect(7, top + 1, 2, 3, sc); [2, 4].forEach((y) => p.put(11, top + y, T.gold, false)); p.rect(6, top + len, 8, 1, mix(T.ox2, T.goldlo, 0.35)); }
      if (d === 'left') { p.rect(7, top, 6, 1, sc); p.rows([[top + 1, 13, 14], [top + 2, 14, 15 - (f === 1 ? 1 : 0)]], sc); }
      if (d === 'up') { p.rect(6, top, 8, 1, sc); p.rect(10, top + 1, 2, 3, sc); }
    },
    head: (p, d, f, skin) => {
      const h = mix(T.goldlo, T.parch2, 0.35), cap = mix(INK, T.goldlo, 0.35);
      hair(p, d, h, { side: 3, fringe: [6, 13] });
      p.rows([[6, 7, 12], [7, 6, 13], [8, 5, 14]], cap);
      if (d === 'down') { p.rect(5, 9, 10, 1, mix(cap, INK, 0.2)); p.rect(7, 7, 2, 2, T.steel, false); p.rect(11, 7, 2, 2, T.steel, false); p.put(7, 7, T.cream, false); }
      if (d === 'left') { p.rect(3, 9, 7, 1, mix(cap, INK, 0.2)); p.rect(6, 7, 2, 2, T.steel, false); }
      eyes(p, d, { skin });
    } }
};

// The shield used by ISFJ: brass rim, light field, oxblood cross.
function shield(p, x, y) {
  p.rows([[y, x, x + 5], [y + 1, x, x + 5], [y + 2, x, x + 5], [y + 3, x, x + 5], [y + 4, x, x + 5], [y + 5, x + 1, x + 4], [y + 6, x + 2, x + 3]], T.gold);
  p.rows([[y + 1, x + 1, x + 4], [y + 2, x + 1, x + 4], [y + 3, x + 1, x + 4], [y + 4, x + 1, x + 4], [y + 5, x + 2, x + 3]], T.light, false);
  p.rect(x + 2, y + 1, 2, 5, T.ox, false); p.rect(x + 1, y + 2, 4, 1, T.ox, false);
}

// ---------- finishing: auto shading, coloured outline, ground shadow ----------
function finish(px) {
  const out = new Array(W * H).fill(null), at = (x, y) => (x < 0 || y < 0 || x >= W || y >= H ? null : px[y * W + x]);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const c = at(x, y);
    if (c) {
      let col = c.c;
      if (c.sh) {
        if (!at(x + 1, y) || !at(x, y + 1)) col = mix(col, INK, 0.3);
        else if (!at(x, y - 1) || !at(x - 1, y)) col = mix(col, T.cream, 0.22);
      }
      out[y * W + x] = col;
    } else {
      const n = at(x, y - 1) || at(x, y + 1) || at(x - 1, y) || at(x + 1, y);
      if (n) out[y * W + x] = mix(n.c, INK, 0.78);
    }
  }
  return out;
}
const SHADOW = [[24, 6, 13], [25, 5, 14], [26, 7, 12]];

// Earned insignia A, approved 2026-10-27. Separate ink preserves every base pixel.
export const RANK_INSIGNIA = {
  INTJ: { motif: ['010', '111', '010'], color: T.navy, trim: 'collar', pin: [7, 18], seat: [20, 51], legend: 'chain', a: ['Compass pin', 'Collar piping', 'Monocle chain'] },
  INTP: { motif: ['101', '010', '111'], color: T.darkness, trim: 'hem', pin: [8, 18], seat: [22, 51], legend: 'hood', a: ['Candle seal', 'Robe hem stitch', 'Brass hood edging'] },
  ENTJ: { motif: ['101', '111', '111'], color: T.ox, trim: 'cape', pin: [11, 18], seat: [41, 52], legend: 'crown', a: ['Crown-order pin', 'Cape edge braid', 'Crown inlay & chain'] },
  ENTP: { motif: ['110', '011', '110'], color: T.fire, trim: 'scarf', pin: [7, 18], seat: [20, 51], legend: 'goggles', a: ['Bolt pin', 'Scarf end stripes', 'Goggle brass clasp'] },
  INFJ: { motif: ['110', '101', '110'], color: T.darkness, trim: 'hem', pin: [7, 18], seat: [20, 52], legend: 'tassel', a: ['Key pin', 'Cloak hem stitch', 'Key hood tassel'] },
  INFP: { motif: ['010', '101', '010'], color: T.light, trim: 'hem', pin: [11, 18], seat: [39, 52], legend: 'beads', a: ['Shield charm pin', 'Veil hem stitch', 'Veil beadwork'] },
  ENFJ: { motif: ['010', '110', '111'], color: T.ox, trim: 'sash', pin: [7, 18], seat: [20, 51], legend: 'knot', a: ['Flame pin', 'Oxblood sash edge', 'Headband brass knot'] },
  ENFP: { motif: ['101', '010', '101'], color: T.nature, trim: 'belt', pin: [7, 19], seat: [23, 55], legend: 'ribbon', a: ['Lucky cross pin', 'Belt ribbon', 'Backwards-cap rosette'] },
  ISTJ: { motif: ['111', '010', '010'], color: T.navy, trim: 'collar', pin: [11, 18], seat: [43, 53], legend: 'studs', a: ['Service cross pin', 'Gorget piping', 'Helm service studs'] },
  ISFJ: { motif: ['111', '101', '010'], color: T.light, trim: 'shield', pin: [3, 17], seat: [21, 55], legend: 'bosses', a: ['Shield-order pin', 'Shield edge braid', 'Shield corner bosses'] },
  ESTJ: { motif: ['111', '011', '010'], color: T.navy, trim: 'sash', pin: [11, 18], seat: [40, 53], legend: 'epaulette', a: ['Gavel-order pin', 'Uniform sash edge', 'Braided epaulettes'] },
  ESFJ: { motif: ['101', '111', '010'], color: T.ox, trim: 'apron', pin: [8, 18], seat: [25, 52], legend: 'bun', a: ['Tea-cup pin', 'Apron pocket braid', 'Bun brass comb'] },
  ISTP: { motif: ['110', '010', '011'], color: T.fire, trim: 'apron', pin: [8, 18], seat: [30, 52], legend: 'tool', a: ['Tool pin', 'Apron pocket braid', 'Tool-belt brass loop'] },
  ISFP: { motif: ['110', '111', '001'], color: T.nature, trim: 'collar', pin: [8, 18], seat: [22, 53], legend: 'leaf', a: ['Seed-leaf pin', 'Leaf collar piping', 'Hat leaf sprig'] },
  ESTP: { motif: ['101', '000', '101'], color: T.ox2, trim: 'sash', pin: [7, 18], seat: [21, 52], legend: 'coin', a: ['Four-pip pin', 'Waistcoat sash edge', 'Hat-band coin'] },
  ESFP: { motif: ['010', '111', '101'], color: T.goldlo, trim: 'collar', pin: [7, 18], seat: [20, 51], legend: 'feather', a: ['Stage-star pin', 'Showcoat lapel piping', 'Feather brass quill'] }
};

export function rankIndex(rank) {
  if (Number.isInteger(rank)) return Math.max(0, Math.min(3, rank));
  const id = typeof rank === 'object' ? rank?.base || rank?.id : rank;
  return Math.max(0, ['rookie', 'regular', 'shop_champion', 'legend'].indexOf(String(id || '').trim().toLowerCase().replace(/\s+/g, '_')));
}

function insigniaPainter(w, h) {
  const data = new Map();
  const p = {
    put(x, y, c = T.gold) { if (x >= 0 && x < w && y >= 0 && y < h) data.set(y * w + x, c); },
    rect(x, y, rw, rh, c = T.gold) { for (let j = 0; j < rh; j++) for (let i = 0; i < rw; i++) p.put(x + i, y + j, c); },
    glyph(x, y, rows, c = T.gold, scale = 1) { rows.forEach((row, j) => [...row].forEach((v, i) => { if (v === '1') p.rect(x + i * scale, y + j * scale, scale, scale, c); })); },
    data, w, h
  };
  return p;
}

function finishInsignia(p, outline = true) {
  const out = new Map();
  const has = (x, y) => x >= 0 && x < p.w && y >= 0 && y < p.h && p.data.has(y * p.w + x);
  if (outline) for (const [key, color] of p.data) {
    const x = key % p.w, y = Math.floor(key / p.w);
    for (const [dx, dy] of [[0, -1], [0, 1], [-1, 0], [1, 0]]) {
      const nx = x + dx, ny = y + dy;
      if (nx >= 0 && nx < p.w && ny >= 0 && ny < p.h && !has(nx, ny)) out.set(ny * p.w + nx, mix(color, T.ink, 0.78));
    }
  }
  for (const [key, color] of p.data) {
    const x = key % p.w, y = Math.floor(key / p.w);
    out.set(key, !has(x + 1, y) || !has(x, y + 1) ? mix(color, T.ink, 0.3) : !has(x - 1, y) || !has(x, y - 1) ? mix(color, T.cream, 0.22) : color);
  }
  return out;
}

function spriteTrim(p, who, dir) {
  const side = dir === 'left', back = dir === 'up', top = who === RANK_INSIGNIA.ENFP ? 19 : 16;
  const c = T.goldlo;
  if (who.trim === 'shield') {
    const x = side ? 3 : back ? 7 : 2;
    p.rect(x, 16, 1, 5, c); p.rect(x + 4, 16, 1, 5, c); p.rect(x + 1, 22, 3, 1, c);
  } else if (who.trim === 'cape') {
    p.rect(side ? 13 : 5, top + 1, 1, 6, c); if (!side) p.rect(14, top + 1, 1, 6, c);
  } else if (who.trim === 'hem' || who.trim === 'belt') {
    p.rect(side ? 7 : 6, 22, side ? 6 : 8, 1, c);
  } else if (who.trim === 'apron') {
    p.rect(side ? 7 : 8, 22, side ? 3 : 5, 1, c); p.put(side ? 7 : 8, 21, c);
  } else if (who.trim === 'scarf') {
    p.rect(back ? 8 : side ? 13 : 12, top + 3, 2, 1, c); p.rect(back ? 8 : side ? 12 : 12, top + 1, 2, 1, c);
  } else if (who.trim === 'sash') {
    for (let i = 0; i < 5; i++) p.put((side ? 8 : 6) + (back ? 4 - i : i), top + i, c);
  } else {
    p.rect(side ? 8 : 6, top, side ? 4 : 8, 1, c);
    p.put(side ? 8 : 6, top + 1, c); if (!side) p.put(13, top + 1, c);
  }
}

function spriteSignature(p, who, dir, frame) {
  const side = dir === 'left', back = dir === 'up';
  const c = T.gold;
  switch (who.legend) {
    case 'chain':
      if (!back) { p.put(side ? 7 : 12, 14, c); p.rect(side ? 8 : 13, 15, 1, 4, c); p.put(side ? 9 : 14, 19, c); }
      else { p.rect(7, 15, 6, 1, c); p.put(10, 16, c); }
      break;
    case 'hood':
      p.rect(side ? 11 : 5, 7, 1, 3, c); p.rect(side ? 13 : 4, 10, 1, 5, c);
      if (!side) { p.rect(14, 7, 1, 3, c); p.rect(15, 10, 1, 5, c); }
      break;
    case 'crown':
      p.put(7, 4, T.cream); p.put(12, 4, T.cream); p.rect(side ? 9 : 7, 17, side ? 4 : 6, 1, c); p.put(10, 18, c);
      break;
    case 'goggles': p.glyph(side ? 11 : 13, 8, ['11', '01', '11'], c); break;
    case 'tassel': p.rect(side ? 13 : 16, 15, 1, 5, c); p.glyph(side ? 12 : 15, 20, ['110', '010', '011'], c); break;
    case 'beads':
      [9, 12, 15].forEach((y) => { p.put(side ? 13 : 4, y, c); if (!side) p.put(15, y, c); });
      break;
    case 'knot': p.glyph(side ? 12 : 14, 9, ['110', '110', '011'], c); break;
    case 'ribbon': p.glyph(side ? 12 : 3, 11, ['010', '111', '010', '101', '101'], c); break;
    case 'studs': [6, 9, 12].forEach((x) => p.put(side ? x + 1 : x, 7, c)); break;
    case 'bosses': {
      const x = side ? 3 : back ? 7 : 2;
      p.put(x, 16, T.cream); p.put(x + 4, 16, T.cream); p.glyph(x + 1, 20, ['101', '010'], c); break;
    }
    case 'epaulette': p.rect(side ? 10 : 4, 16, 2, 3, c); if (!side) p.rect(14, 16, 2, 3, c); break;
    case 'bun': p.glyph(side ? 12 : 9, 3, ['111', '101'], c); break;
    case 'tool': p.glyph(side ? 11 : 13, 20, ['11', '10', '11'], c); break;
    case 'leaf': p.glyph(side ? 12 : 5, 6, ['010', '110', '011', '001'], T.nature); p.put(side ? 13 : 6, 9, c); break;
    case 'coin': p.glyph(side ? 11 : 6, 5, ['010', '111', '010'], c); break;
    case 'feather': p.rect(side ? 12 : 13, 3, 1, 3, c); p.put(side ? 13 : 14, 2, T.cream); break;
  }
}


/** Final cell colours, without its ground shadow. No DOM or canvas required. */
export function avatarPixels(code, dir = 'down', frame = 1, rank = 'rookie') {
  const spec = SPEC[code];
  if (!spec) throw new Error('unknown avatar: ' + code);
  const sourceDir = dir === 'right' ? 'left' : DIRS.includes(dir) ? dir : 'down';
  const px = finish(paint(spec, sourceDir, frame));
  const level = rankIndex(rank), who = RANK_INSIGNIA[code];
  if (level && who) {
    const p = insigniaPainter(W, H);
    if (level >= 2) spriteTrim(p, who, sourceDir);
    const [x, y] = sourceDir === 'left' ? [11, 18] : sourceDir === 'up' ? [9, code === 'ENFP' ? 19 : 18] : who.pin;
    p.glyph(x, y, who.motif);
    if (level === 3) spriteSignature(p, who, sourceDir, frame);
    for (const [key, color] of finishInsignia(p)) px[key] = color;
  }
  if (dir !== 'right') return px;
  return px.map((_, i) => px[Math.floor(i / W) * W + W - 1 - i % W]);
}

const SHEETS = new Map();
function makeCanvas(w, h) {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h);
  const c = document.createElement('canvas'); c.width = w; c.height = h; return c;
}
/** A sprite sheet per code: 3 frames across, 4 directions down (down, left, right, up). */
export function sheet(code, rank = 'rookie') {
  const key = code + ':' + (RANK_INSIGNIA[code] ? rankIndex(rank) : 0);
  if (SHEETS.has(key)) return SHEETS.get(key);
  const s = SPEC[code];
  if (!s) throw new Error('unknown avatar: ' + code);
  const cv = makeCanvas(W * 3, H * 4), ctx = cv.getContext('2d');
  DIRS.forEach((dir, row) => {
    for (let f = 0; f < 3; f++) {
      const px = avatarPixels(code, dir, f, rank);
      const ox = f * W, oy = row * H;
      ctx.fillStyle = 'rgba(42,33,25,.32)';
      for (const [y, x0, x1] of SHADOW) ctx.fillRect(ox + x0, oy + y, x1 - x0 + 1, 1);
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        const c = px[y * W + x];
        if (!c) continue;
        ctx.fillStyle = c;
        ctx.fillRect(ox + x, oy + y, 1, 1);
      }
    }
  });
  SHEETS.set(key, cv);
  return cv;
}

export const CODES = Object.freeze([...AVATARS.map((a) => a.code), ...HEROES.map((h) => h.code)]);

export function drawAvatar(ctx, code, dir, frame, x, y, scale = 1, rank = 'rookie') {
  const row = Math.max(0, DIRS.indexOf(dir));
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(sheet(code, rank), (frame % 3) * W, row * H, W, H, Math.round(x), Math.round(y), W * scale, H * scale);
}
export function drawAvatarAt(ctx, code, dir, frame, footX, footY, scale = 1, rank = 'rookie') {
  drawAvatar(ctx, code, dir, frame, footX - CELL.footX * scale, footY - CELL.footY * scale, scale, rank);
}
export function avatarInfo(code) { return AVATARS.find((a) => a.code === code) || HEROES.find((h) => h.code === code) || null; }
