// Seated cast v2 + Earned insignia A, approved 2026-10-27.
// Hand-cut clusters; one upper-left lamp; faces never use ordered dithering.
import { T, mix, RANK_INSIGNIA, rankIndex } from './avatars.js';
export { T, mix };
export const PW = 64, PH = 80;
const SKIN = mix(T.parch, T.fire, 0.22), TAN = mix(T.parch2, T.fire, 0.38), PALE = mix(T.parch, T.steel, 0.28);
const BROWN = mix(T.ink, T.ox, 0.3), HAIR = mix(T.ink, T.navy, 0.4);
const COLLAR = mix(T.navy, T.steel, 0.25), WOOD = mix(T.ox2, T.goldlo, 0.35);
const R = (x, y, w, h, m, o = {}) => ({ t: 'r', x, y, w, h, m, ...o });
const E = (cx, cy, rx, ry, m, o = {}) => ({ t: 'e', cx, cy, rx, ry, m, ...o });
const P = (pts, m, o = {}) => ({ t: 'p', pts, m, ...o });
const ink = (x, y, w = 1, h = 1, m = T.ink) => R(x, y, w, h, m, { flat: true });
const flesh = { skin: true }, scenery = { scenery: true };
const face = (x, y, w, h, skin = SKIN) => [
  P([[x + 2, y], [x + w - 3, y], [x + w, y + 4], [x + w - 1, y + h - 5], [x + w - 5, y + h], [x + 5, y + h], [x, y + h - 5], [x, y + 4]], skin, flesh),
  P([[x + w - 4, y + 5], [x + w - 1, y + 4], [x + w - 2, y + h - 5], [x + w - 5, y + h - 1]], mix(skin, T.fire, 0.2), flesh),
  ink(x + Math.floor(w / 2), y + 8, 1, 4, mix(skin, T.fire, 0.32)),
  ink(x + Math.floor(w / 2) - 1, y + 11, 3, 1, mix(skin, T.ink, 0.3))
];
const eyes = (x, y, look = 0) => [ink(x, y, 4, 1), ink(x + 8, y, 4, 1), ink(x + 1 + look, y, 1, 2), ink(x + 9 + look, y, 1, 2)];
const smile = (x, y, w = 7) => [ink(x, y, 1, 1, T.ox), ink(x + 1, y + 1, w - 2, 1, T.ox), ink(x + w - 1, y, 1, 1, T.ox)];
const hand = (x, y, skin = SKIN, w = 7) => [
  P([[x + 1, y], [x + w - 2, y], [x + w, y + 2], [x + w - 1, y + 4], [x, y + 4], [x - 1, y + 2]], skin, flesh),
  ink(x + 2, y + 3, w - 4, 1, mix(skin, T.ink, 0.3))
];
const card = (x, y, color = T.ox, upright = false) => upright ? [
  R(x, y, 8, 12, T.goldlo), R(x + 1, y + 1, 6, 10, T.parch2), R(x + 2, y + 2, 4, 5, color), ink(x + 2, y + 9, 4, 1, T.goldlo)
] : [R(x, y, 10, 6, T.goldlo), R(x + 1, y + 1, 8, 4, color), ink(x + 4, y + 2, 2, 2, T.goldlo)];
const table = () => [R(0, 66, PW, 14, T.forest, { ...scenery, table: true }), R(0, 65, PW, 2, WOOD, { ...scenery, table: true })];
const lamp = () => [R(25, 0, 1, 3, T.goldlo, scenery), P([[21, 2], [30, 2], [34, 6], [17, 6]], T.goldlo, scenery), R(20, 6, 11, 1, T.gold, { ...scenery, flat: true }), R(23, 7, 5, 1, T.cream, { ...scenery, flat: true })];
const scene = (code, ...parts) => Object.assign(parts.flat(Infinity).concat(lamp()), { code });

// Each outline has its own shoulder line, negative space, hand gesture and card prop.
export const FIG = {
  INTJ: () => scene('INTJ',
    P([[13, 66], [16, 49], [24, 43], [29, 41], [37, 42], [45, 49], [49, 66]], T.navy),
    R(29, 38, 7, 8, PALE, flesh), face(25, 21, 16, 21, PALE),
    P([[24, 29], [24, 20], [27, 16], [38, 14], [42, 19], [41, 28], [38, 22], [27, 23]], HAIR),
    ink(27, 27, 4), ink(36, 27, 3), eyes(27, 30, -1), ink(31, 38, 5),
    E(38, 31, 3, 3, T.goldlo), E(38, 31, 2, 2, PALE, flesh), ink(37, 30, 1, 2), ink(38, 29, 1, 1, T.parch),
    P([[20, 46], [23, 35], [29, 48], [32, 53]], COLLAR), P([[42, 35], [46, 47], [35, 53], [38, 44]], COLLAR),
    P([[16, 51], [23, 52], [29, 61], [26, 66], [13, 63]], T.navy), P([[45, 51], [50, 63], [38, 66], [34, 60]], T.navy),
    table(), card(44, 70, T.navy), card(44, 73, T.navy),
    P([[25, 65], [27, 59], [30, 54], [32, 54], [29, 63], [30, 66]], PALE, flesh),
    P([[38, 66], [36, 59], [32, 54], [31, 55], [34, 63], [33, 66]], PALE, flesh), hand(23, 65, PALE), hand(34, 65, PALE)),
  INTP: () => scene('INTP',
    P([[8, 66], [11, 48], [19, 43], [23, 30], [29, 18], [42, 11], [39, 24], [46, 42], [51, 49], [56, 66]], T.darkness),
    P([[22, 31], [28, 23], [37, 23], [42, 33], [40, 44], [29, 47], [22, 42]], T.ink, { flat: true }),
    ink(27, 33, 3, 1, T.gold), ink(35, 32, 3, 1, T.gold), ink(28, 39, 9, 1, T.parch2), ink(30, 39), ink(34, 39),
    P([[12, 49], [19, 50], [22, 59], [29, 64], [22, 68], [11, 62]], T.darkness),
    P([[45, 45], [51, 47], [50, 60], [45, 64], [42, 61]], T.darkness),
    table(), card(25, 69, T.darkness), card(36, 71, T.darkness),
    hand(19, 64, PALE), hand(44, 58, PALE), R(47, 49, 3, 10, T.parch2), R(45, 59, 7, 2, T.goldlo),
    // Candle wax and wick retain the prop without introducing a second light source.
    ink(48, 47, 1, 2), E(12, 65, 3, 3, T.parch2), ink(10, 64), ink(13, 64)),
  ENTJ: () => scene('ENTJ',
    P([[5, 66], [6, 48], [14, 42], [25, 40], [39, 40], [50, 44], [58, 50], [59, 66]], T.ox2),
    P([[12, 66], [13, 46], [24, 43], [41, 43], [51, 47], [53, 66]], T.ox),
    R(28, 37, 9, 8, SKIN, flesh), face(23, 21, 19, 22),
    P([[23, 25], [22, 18], [26, 16], [40, 17], [43, 23], [41, 35], [38, 31], [39, 23], [26, 23], [25, 33]], BROWN),
    P([[23, 21], [23, 12], [27, 16], [30, 10], [33, 15], [37, 10], [39, 16], [42, 13], [42, 21]], T.gold),
    ink(27, 18, 2, 2, T.fire), ink(36, 18, 2, 2, T.fire), ink(26, 26, 5, 2), ink(35, 26, 5, 2), eyes(26, 29),
    P([[25, 35], [30, 37], [35, 37], [40, 34], [39, 40], [33, 44], [27, 41]], BROWN), ink(30, 37, 6, 1, T.parch2),
    P([[8, 45], [14, 42], [22, 44], [29, 47], [32, 50], [36, 46], [43, 43], [50, 44], [56, 49], [50, 52], [41, 50], [33, 55], [25, 50], [15, 51]], T.parch2),
    R(31, 53, 3, 11, T.goldlo), table(), card(26, 71), card(37, 71), hand(9, 63), hand(47, 63)),
  ENTP: () => scene('ENTP',
    P([[7, 66], [10, 49], [20, 45], [29, 42], [40, 46], [46, 54], [48, 66]], mix(T.fire, T.ink, 0.4)),
    P([[28, 43], [43, 45], [56, 51], [59, 57], [48, 54], [41, 50]], T.fire),
    R(26, 37, 7, 9, SKIN, flesh), face(20, 25, 18, 19),
    P([[19, 31], [17, 22], [22, 25], [20, 16], [27, 20], [30, 13], [33, 20], [40, 16], [38, 24], [43, 22], [39, 32], [35, 27], [24, 28]], mix(T.fire, T.ox, 0.5)),
    R(20, 25, 19, 3, T.ink), E(25, 26, 3, 2, COLLAR), E(34, 26, 3, 2, COLLAR), ink(24, 25, 2, 1, T.parch2),
    ink(23, 30, 4), ink(32, 29, 4), ink(24, 32, 2, 2), ink(33, 31, 2, 2),
    P([[23, 37], [36, 35], [34, 40], [26, 41]], T.ox2, { flat: true }), ink(25, 37, 9, 1, T.parch),
    P([[11, 50], [18, 51], [23, 62], [20, 66], [9, 63]], T.fire), table(), card(17, 70, T.fire),
    card(44, 48, T.fire, true), hand(42, 58), hand(17, 64)),
  INFJ: () => scene('INFJ',
    P([[13, 66], [15, 49], [22, 41], [19, 26], [26, 15], [36, 16], [44, 27], [42, 41], [47, 47], [50, 66]], mix(T.darkness, T.ink, 0.35)),
    P([[25, 24], [35, 22], [39, 27], [38, 37], [32, 44], [26, 40], [23, 31]], T.parch, flesh),
    ink(26, 29, 4, 1, mix(T.parch2, T.ink, 0.45)), ink(34, 28, 3), ink(35, 28, 1, 2), ink(27, 31, 1, 5, T.ox), ink(30, 39, 4, 1, BROWN),
    P([[15, 49], [22, 48], [27, 61], [22, 66], [12, 62]], T.darkness),
    P([[43, 47], [49, 44], [54, 48], [49, 62], [42, 63], [38, 60]], T.darkness),
    table(), card(41, 45, T.ox, true), P([[47, 57], [52, 43], [58, 46], [53, 60]], T.goldlo),
    P([[48, 56], [53, 45], [57, 47], [52, 58]], T.ox), hand(43, 58, PALE), hand(18, 64, PALE), card(27, 71, T.darkness)),
  INFP: () => scene('INFP',
    P([[16, 66], [19, 49], [24, 43], [39, 43], [44, 50], [47, 66]], mix(T.parch2, T.ink, 0.35)),
    P([[17, 56], [20, 23], [29, 14], [35, 14], [44, 22], [47, 56], [38, 50], [25, 51]], mix(T.parch, T.ink, 0.18)),
    face(24, 23, 16, 20), P([[23, 28], [24, 21], [30, 18], [37, 20], [41, 27], [36, 24], [29, 23]], mix(T.parch2, T.ox, 0.45)),
    ink(26, 31, 4), ink(34, 31, 4), ink(27, 30), ink(36, 30), smile(29, 38, 5),
    P([[20, 26], [24, 22], [24, 44], [28, 53], [20, 50]], T.parch2), P([[40, 23], [44, 28], [45, 51], [38, 53], [40, 42]], T.parch2),
    E(32, 48, 2, 2, T.light), table(),
    P([[26, 64], [27, 55], [30, 50], [32, 51], [31, 64]], SKIN, flesh), P([[33, 51], [35, 54], [38, 64], [33, 65]], SKIN, flesh), ink(32, 53, 1, 10, mix(SKIN, T.ink, 0.3)),
    card(14, 70, T.navy), card(40, 70, T.navy), E(26, 72, 1, 1, T.goldlo), E(37, 72, 1, 1, T.goldlo)),
  ENFJ: () => scene('ENFJ',
    P([[7, 66], [11, 47], [23, 42], [39, 43], [51, 49], [56, 65]], T.ox),
    P([[23, 44], [31, 54], [39, 44], [35, 59], [28, 59]], T.parch2), R(27, 36, 9, 10, SKIN, flesh), face(22, 21, 19, 22),
    P([[21, 26], [18, 15], [25, 18], [25, 10], [31, 16], [34, 10], [37, 17], [44, 13], [42, 20], [47, 18], [42, 27]], T.fire),
    R(22, 23, 20, 2, T.ox2), P([[42, 23], [53, 28], [57, 27], [52, 32], [42, 26]], T.ox2),
    P([[25, 27], [30, 29], [30, 30], [25, 29]], T.ink, { flat: true }), P([[34, 29], [39, 27], [39, 29], [34, 30]], T.ink, { flat: true }),
    ink(27, 31, 2, 2), ink(36, 31, 2, 2), R(29, 37, 7, 4, T.ox2, { flat: true }), ink(30, 37, 5, 1, T.parch),
    P([[11, 49], [19, 52], [23, 62], [18, 67], [8, 61]], T.ox), P([[45, 51], [53, 52], [52, 63], [40, 65], [36, 60]], T.ox),
    table(), card(26, 71, T.fire), hand(15, 63), P([[39, 58], [46, 58], [49, 61], [48, 67], [39, 67], [37, 64]], SKIN, flesh), ink(40, 60, 6, 1, mix(SKIN, T.fire, 0.3))),
  ENFP: () => scene('ENFP',
    P([[17, 66], [19, 55], [26, 50], [37, 50], [43, 56], [45, 66]], mix(T.nature, T.parch2, 0.3)),
    R(28, 45, 6, 7, SKIN, flesh), face(23, 32, 17, 17),
    E(31, 31, 10, 6, T.navy), P([[21, 31], [15, 30], [16, 33], [25, 34]], T.navy), R(25, 34, 14, 2, T.navy),
    E(27, 39, 2, 2, T.ink, { flat: true }), E(35, 39, 2, 2, T.ink, { flat: true }), ink(26, 38, 1, 1, T.parch), ink(34, 38, 1, 1, T.parch), smile(28, 44, 7),
    P([[39, 55], [45, 51], [48, 54], [44, 63], [39, 61]], T.nature), table(), card(44, 40, T.fire, true), hand(43, 51), hand(18, 64), card(24, 73, T.nature)),
  ISTJ: () => scene('ISTJ',
    P([[7, 66], [9, 50], [17, 44], [44, 44], [54, 50], [57, 66]], mix(T.steel, T.ink, 0.45)),
    P([[6, 52], [11, 46], [21, 46], [23, 52], [17, 55]], COLLAR), P([[42, 47], [51, 47], [56, 53], [46, 55]], COLLAR),
    face(22, 22, 19, 22), E(32, 22, 11, 9, COLLAR), R(21, 22, 22, 3, COLLAR), R(31, 22, 3, 11, COLLAR),
    ink(24, 28, 5, 3), P([[23, 25], [28, 30], [29, 29], [25, 24]], T.ink, { flat: true }), ink(36, 29, 3),
    P([[23, 34], [28, 36], [34, 35], [40, 33], [39, 45], [34, 52], [28, 49], [25, 43]], mix(T.parch2, T.steel, 0.45)),
    ink(28, 36, 8), ink(28, 41, 1, 4, COLLAR), ink(34, 43, 1, 5, COLLAR),
    P([[10, 55], [18, 55], [22, 64], [17, 67], [8, 63]], COLLAR), table(),
    card(38, 69, T.navy), card(38, 73, T.navy), hand(13, 64), hand(34, 64), R(8, 71, 16, 5, WOOD), ink(10, 72, 12, 1, T.goldlo)),
  ISFJ: () => scene('ISFJ',
    P([[8, 66], [8, 49], [15, 43], [26, 41], [43, 43], [53, 51], [54, 66]], mix(T.steel, T.ink, 0.35)),
    P([[8, 49], [13, 43], [23, 44], [24, 51], [17, 54]], COLLAR), P([[42, 44], [50, 47], [54, 53], [46, 55]], COLLAR),
    P([[23, 17], [39, 17], [43, 21], [42, 40], [34, 44], [23, 39], [21, 22]], COLLAR),
    P([[24, 18], [30, 18], [30, 40], [24, 38]], mix(COLLAR, T.parch, 0.25)),
    ink(24, 28, 16, 2), ink(27, 28, 2, 1, T.gold), ink(35, 28, 2, 1, T.gold), ink(31, 33), ink(34, 33), ink(31, 36), ink(34, 36),
    table(), P([[9, 50], [30, 47], [35, 53], [33, 68], [24, 76], [12, 69]], T.goldlo),
    P([[11, 52], [29, 50], [32, 54], [30, 67], [24, 72], [15, 67]], mix(T.light, T.ink, 0.22)),
    P([[20, 52], [23, 51], [25, 69], [22, 69]], T.ox), P([[14, 57], [29, 56], [30, 59], [15, 60]], T.ox),
    card(44, 60, T.light, true), hand(43, 68, TAN)),
  ESTJ: () => scene('ESTJ',
    P([[8, 66], [9, 48], [17, 43], [45, 43], [54, 48], [56, 66]], T.navy),
    R(27, 38, 10, 8, TAN, flesh), face(21, 19, 22, 24, TAN),
    E(31, 20, 10, 6, TAN, flesh), ink(23, 27, 7, 2), ink(34, 27, 7, 2), eyes(25, 31),
    P([[23, 37], [28, 34], [32, 36], [36, 34], [42, 37], [39, 39], [32, 37], [26, 39]], BROWN, { flat: true }), ink(29, 41, 6),
    P([[24, 44], [29, 45], [32, 50], [27, 49]], COLLAR), P([[35, 45], [40, 44], [38, 49], [32, 50]], COLLAR),
    R(11, 47, 10, 2, T.goldlo), R(43, 47, 10, 2, T.goldlo), R(31, 52, 2, 2, T.goldlo), R(31, 58, 2, 2, T.goldlo),
    table(), hand(13, 63, TAN), hand(36, 63, TAN), card(23, 71, T.navy), R(44, 65, 11, 2, WOOD), R(51, 61, 5, 8, T.ox2)),
  ESFJ: () => scene('ESFJ',
    P([[9, 66], [11, 50], [20, 44], [27, 42], [36, 42], [45, 46], [53, 56], [54, 66]], T.ox),
    P([[23, 48], [39, 48], [44, 66], [20, 66]], mix(T.parch, T.ink, 0.23)), R(27, 38, 8, 9, SKIN, flesh),
    E(31, 23, 11, 9, BROWN), E(28, 14, 6, 5, BROWN), face(22, 25, 19, 19),
    P([[21, 30], [21, 23], [26, 19], [37, 21], [42, 27], [40, 34], [37, 27], [28, 25], [25, 30], [24, 34]], BROWN),
    E(27, 32, 4, 3, T.goldlo), E(36, 32, 4, 3, T.goldlo), E(27, 32, 3, 2, SKIN, flesh), E(36, 32, 3, 2, SKIN, flesh),
    ink(30, 31, 3, 1, T.goldlo), ink(26, 32, 2), ink(35, 32, 2), ink(25, 30, 1, 1, T.parch), smile(28, 39, 8),
    P([[12, 51], [19, 52], [23, 61], [32, 64], [29, 68], [17, 65], [10, 60]], T.ox),
    P([[43, 50], [51, 53], [54, 60], [45, 66], [38, 64], [43, 59]], T.ox),
    table(), R(33, 57, 9, 13, T.navy), R(33, 59, 9, 2, T.goldlo), ink(35, 62, 5, 1, T.parch2), hand(25, 64), hand(40, 64),
    R(9, 70, 6, 5, T.parch2), E(16, 72, 2, 2, T.goldlo), R(10, 70, 5, 1, WOOD)),
  ISTP: () => scene('ISTP',
    P([[10, 66], [14, 48], [23, 44], [40, 42], [49, 48], [54, 66]], mix(T.fire, T.ink, 0.5)),
    P([[24, 48], [40, 47], [44, 66], [22, 66]], mix(T.ox2, T.goldlo, 0.25)),
    E(34, 29, 12, 14, mix(T.ox, T.ink, 0.35)), face(26, 25, 17, 18, TAN),
    R(25, 29, 19, 2, T.ink), E(30, 30, 4, 3, COLLAR), E(39, 30, 4, 3, COLLAR), ink(28, 29, 3, 2, T.goldlo), ink(37, 29, 3, 2, T.goldlo),
    P([[29, 37], [39, 36], [42, 40], [38, 44], [30, 44], [27, 41]], COLLAR), R(31, 39, 6, 1, T.ink), R(31, 42, 6, 1, T.ink),
    P([[15, 50], [21, 53], [26, 63], [22, 66], [11, 61]], mix(T.fire, T.ink, 0.5)),
    P([[44, 49], [50, 52], [52, 61], [39, 66], [35, 62]], mix(T.fire, T.ink, 0.5)),
    R(26, 51, 2, 6, COLLAR), R(38, 51, 2, 6, COLLAR), table(), card(25, 70, T.fire), hand(19, 64, TAN), hand(36, 64, TAN),
    R(45, 70, 10, 2, COLLAR), P([[53, 68], [57, 68], [57, 69], [55, 70], [57, 72], [56, 74], [53, 73]], COLLAR)),
  ISFP: () => scene('ISFP',
    P([[8, 66], [12, 52], [21, 46], [34, 44], [43, 49], [49, 66]], mix(T.nature, T.ink, 0.25)),
    R(26, 39, 7, 9, TAN, flesh), face(21, 24, 18, 20, TAN),
    P([[12, 23], [20, 19], [24, 12], [34, 12], [39, 20], [48, 24], [45, 28], [16, 27]], mix(T.light, T.parch2, 0.4)),
    R(22, 19, 16, 3, T.nature), P([[12, 23], [23, 23], [41, 24], [47, 24], [44, 26], [17, 25]], mix(T.light, T.ink, 0.2)),
    ink(24, 31, 4), ink(32, 31, 4), ink(25, 30), ink(34, 30), smile(26, 38, 7),
    ink(23, 34, 1, 1, T.fire), ink(26, 35, 1, 1, T.fire), ink(34, 34, 1, 1, T.fire), ink(36, 35, 1, 1, T.fire),
    E(17, 48, 4, 2, T.nature), E(22, 46, 3, 2, T.nature), E(39, 47, 3, 2, T.nature),
    P([[12, 53], [19, 53], [22, 63], [34, 66], [31, 69], [17, 66], [9, 61]], T.forest),
    table(), card(12, 71, T.nature), hand(29, 65, TAN), hand(45, 62, TAN), R(39, 61, 8, 9, mix(T.fire, T.parch, 0.3)),
    R(42, 55, 1, 7, T.nature), E(40, 55, 3, 2, T.nature), E(45, 53, 3, 2, T.nature)),
  ESTP: () => scene('ESTP',
    P([[7, 66], [9, 50], [17, 44], [32, 42], [43, 47], [52, 59], [54, 66]], T.ox2),
    P([[23, 43], [31, 50], [38, 46], [35, 59], [28, 55]], T.ox), face(19, 23, 21, 21, TAN),
    P([[18, 26], [41, 25], [39, 35], [21, 35]], mix(TAN, T.ink, 0.58), { flat: true }),
    P([[14, 21], [21, 18], [21, 11], [36, 10], [40, 19], [49, 24], [42, 26], [20, 25], [13, 23]], mix(T.ink, T.ox, 0.4)),
    P([[21, 17], [38, 17], [39, 20], [21, 20]], T.goldlo), ink(24, 29, 2, 1, T.parch), ink(34, 28, 2, 1, T.parch),
    P([[23, 36], [38, 34], [35, 39], [27, 41]], T.parch2, { flat: true }), ink(27, 36), ink(31, 36), ink(35, 35),
    P([[10, 50], [18, 52], [22, 61], [16, 66], [8, 62]], T.ox2), P([[43, 50], [51, 54], [49, 61], [36, 62], [34, 57]], T.ox2),
    table(), card(42, 72, T.ox2), hand(14, 64, TAN), hand(33, 58, TAN), R(36, 55, 4, 4, T.parch2), ink(37, 56), ink(39, 58),
    R(28, 70, 4, 4, T.parch2), ink(29, 71), ink(31, 73), R(10, 72, 9, 3, T.goldlo), ink(10, 72, 9, 1, T.gold)),
  ESFP: () => scene('ESFP',
    P([[7, 66], [10, 47], [20, 43], [33, 44], [40, 49], [43, 66]], mix(T.gold, T.ink, 0.18)),
    P([[38, 51], [44, 47], [48, 36], [53, 38], [50, 56], [42, 60]], T.goldlo),
    R(23, 37, 8, 9, SKIN, flesh), face(18, 23, 20, 21),
    R(20, 10, 17, 13, T.ox2), E(29, 23, 15, 3, T.ox2), R(20, 19, 17, 2, T.goldlo),
    P([[36, 20], [39, 11], [46, 8], [44, 14], [40, 17], [38, 22]], T.fire),
    ink(21, 28, 4), ink(31, 27, 4), eyes(21, 31), ink(20, 35, 1, 3, T.gold), ink(19, 36, 3, 1, T.gold),
    P([[23, 37], [35, 36], [32, 42], [27, 42]], T.ox2, { flat: true }), ink(25, 37, 8, 1, T.parch),
    P([[20, 45], [26, 49], [32, 45], [32, 51], [26, 49], [21, 51]], T.navy),
    P([[15, 48], [21, 53], [26, 62], [22, 65], [17, 56]], T.goldlo), P([[35, 49], [31, 55], [30, 64], [35, 63], [38, 55]], T.goldlo),
    R(11, 56, 4, 4, T.goldlo), R(15, 60, 4, 4, T.goldlo), R(11, 64, 4, 2, T.goldlo),
    table(), card(49, 25, T.fire, true), hand(48, 37), hand(16, 64), card(35, 71, T.goldlo))
};

// Insignia sit on the new costume seams, below hands and props where they overlap.
const PINS = { INTJ: [20, 50], INTP: [18, 49], ENTJ: [43, 54], ENTP: [17, 49], INFJ: [22, 49], INFP: [38, 55], ENFJ: [20, 50], ENFP: [26, 54], ISTJ: [45, 56], ISFJ: [15, 54], ESTJ: [42, 52], ESFJ: [25, 52], ISTP: [28, 53], ISFP: [22, 51], ESTP: [18, 50], ESFP: [15, 51] };
function insignia(code, level) {
  const who = RANK_INSIGNIA[code], out = [];
  if (!who || !level) return out;
  const r = (x, y, w = 1, h = 1, m = T.goldlo) => out.push(R(x, y, w, h, m, { flat: true }));
  const line = (x, y, dx, dy, n, m = T.goldlo) => { for (let i = 0; i < n; i++) r(x + dx * i, y + dy * i, 1, 1, m); };
  const glyph = (x, y, rows, m = T.gold) => rows.forEach((row, j) => [...row].forEach((v, i) => { if (v === '1') r(x + i, y + j, 1, 1, m); }));
  if (level >= 2) {
    switch (who.trim) {
      case 'shield': line(11, 53, 0, 1, 12); line(31, 54, 0, 1, 12); line(15, 68, 1, 1, 6); break;
      case 'cape': line(10, 52, 0, 1, 12); line(53, 53, 0, 1, 11); break;
      case 'hem': r(code === 'INFP' ? 20 : 17, 62, code === 'INFP' ? 24 : 28); break;
      case 'belt': r(22, 62, 18); r(38, 61, 2, 3, T.ox); break;
      case 'scarf': r(48, 49, 2, 4); r(53, 51, 2, 4); break;
      case 'apron': r(26, 60, 13); r(26, 57, 1, 3); r(38, 57, 1, 3); break;
      case 'sash': line(22, 48, 1, 1, 15); line(23, 48, 1, 1, 15, mix(T.goldlo, T.ox, 0.35)); break;
      default:
        if (code === 'ISTJ') { line(23, 51, 1, 1, 6); line(40, 51, -1, 1, 6); }
        else if (code === 'ISFP') { line(19, 48, 1, 1, 6); line(40, 48, -1, 1, 6); }
        else if (code === 'ESFP') { line(17, 48, 1, 1, 9); line(36, 49, -1, 1, 7); }
        else { line(22, 40, 1, 1, 10); line(43, 40, -1, 1, 10); }
    }
  }
  const [x, y] = PINS[code];
  r(x - 1, y - 1, 5, 5, mix(who.color, T.ink, 0.5)); glyph(x, y, who.motif);
  if (level < 3) return out;
  switch (who.legend) {
    case 'chain': line(41, 33, 0, 2, 7, T.gold); r(39, 47, 3, 1, T.gold); break;
    case 'hood': line(22, 31, 0, 1, 10, T.gold); line(41, 31, 0, 1, 10, T.gold); line(25, 27, 1, -1, 4, T.gold); break;
    case 'crown': r(25, 18, 1, 1, T.parch); r(39, 18, 1, 1, T.parch); r(22, 52, 6, 1, T.gold); r(37, 52, 7, 1, T.gold); r(28, 53, 9, 1, T.gold); break;
    case 'goggles': glyph(37, 25, ['111', '101', '111']); break;
    case 'tassel': r(44, 31, 1, 11, T.gold); glyph(43, 42, ['110', '010', '011', '010']); break;
    case 'beads': [26, 31, 36, 41].forEach(y => { r(21, y, 1, 1, T.gold); r(43, y, 1, 1, T.gold); }); break;
    case 'knot': glyph(43, 24, ['110', '110', '011']); break;
    case 'ribbon': glyph(19, 32, ['010', '111', '010', '101', '101']); break;
    case 'studs': [23, 27, 36, 40].forEach(x => r(x, 23, 1, 1, T.gold)); break;
    case 'bosses': [[12, 53], [29, 53], [22, 70], [26, 70]].forEach(([x, y]) => r(x, y, 2, 2, T.gold)); break;
    case 'epaulette': r(11, 49, 9, 2, T.gold); r(44, 49, 9, 2, T.gold); [12, 15, 18, 45, 48, 51].forEach(x => r(x, 51, 1, 3)); break;
    case 'bun': glyph(25, 12, ['11111', '10101']); break;
    case 'tool': glyph(41, 58, ['111', '101', '101', '111']); break;
    case 'leaf': glyph(18, 16, ['010', '110', '011', '001'], T.nature); r(20, 20, 1, 1, T.gold); break;
    case 'coin': glyph(23, 17, ['010', '111', '010']); break;
    case 'feather': r(38, 17, 1, 5, T.gold); r(39, 16, 1, 1, T.parch); break;
  }
  return out;
}

function inside(p, x, y) {
  if (p.t === 'r') return x >= p.x && x < p.x + p.w && y >= p.y && y < p.y + p.h;
  if (p.t === 'e') return ((x - p.cx) / p.rx) ** 2 + ((y - p.cy) / p.ry) ** 2 <= 1;
  let c = false;
  for (let i = 0, j = p.pts.length - 1; i < p.pts.length; j = i++) {
    const [xi, yi] = p.pts[i], [xj, yj] = p.pts[j];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c;
  }
  return c;
}
const rgbCache = new Map(), rampCache = new Map();
function rgb(c) {
  if (!rgbCache.has(c)) rgbCache.set(c, [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16)));
  return rgbCache.get(c);
}
function ramp(p) {
  const key = p.m + ':' + !!p.skin;
  const [r, g, b] = rgb(p.m), value = r * 0.2126 + g * 0.7152 + b * 0.0722;
  const cloth = value > 175 ? mix(p.m, T.ink, 0.24) : p.m;
  if (!rampCache.has(key)) rampCache.set(key, (p.skin
    ? [mix(p.m, T.ink, 0.25), mix(p.m, T.ink, 0.1), p.m, mix(p.m, T.cream, 0.2)]
    : [mix(cloth, T.ink, 0.48), mix(cloth, T.ink, 0.28), mix(cloth, T.ink, 0.1), mix(cloth, T.cream, 0.12)]).map(rgb));
  return rampCache.get(key);
}

/** Deterministic RGBA plan at the native 64 x 80 resolution. */
export function figurePixels(fig, power = 1, opts = {}) {
  const prims = typeof fig === 'string' ? FIG[fig]?.() : fig;
  if (!prims) throw new Error('unknown figure: ' + fig);
  const parts = prims.concat(insignia(prims.code, rankIndex(opts.rank))).filter(p => !opts.silhouette || !p.scenery);
  const ids = new Int16Array(PW * PH).fill(-1), data = new Uint8ClampedArray(PW * PH * 4);
  for (let y = 0; y < PH; y++) for (let x = 0; x < PW; x++) {
    for (let i = parts.length - 1; i >= 0; i--) if (inside(parts[i], x + 0.5, y + 0.5)) { ids[y * PW + x] = i; break; }
    if (!opts.silhouette && ids[y * PW + x] >= prims.length && y > 48) {
      for (let i = prims.length - 1; i >= 0; i--) if (inside(prims[i], x + 0.5, y + 0.5)) {
        if (prims[i].skin) ids[y * PW + x] = i;
        break;
      }
    }
  }
  const at = (x, y) => x < 0 || y < 0 || x >= PW || y >= PH ? -1 : ids[y * PW + x];
  const wall = [0.88, 0.8, 0.7].map(k => rgb(mix(T.forest, T.ink, k)));
  for (let y = 0; y < PH; y++) for (let x = 0; x < PW; x++) {
    const id = ids[y * PW + x], p = parts[id], i = (y * PW + x) * 4;
    let color;
    if (!p) {
      if (opts.clear || opts.silhouette) continue;
      const cone = Math.abs(x - 25) < 8 + y * 0.42;
      color = wall[y % 12 === 0 || (x + (Math.floor(y / 12) % 2) * 8) % 16 === 0 ? 0 : cone ? 2 : 1];
    } else if (opts.silhouette) color = rgb(T.cream);
    else if (p.flat) color = rgb(p.m);
    else {
      // Quantised planes and a single lamp-facing rim. No dither on skin or costume.
      const left = !inside(p, x - 0.5, y + 0.5), top = !inside(p, x + 0.5, y - 0.5);
      let light = 2 - (x > 38 ? 1 : 0) - (y > 57 && !p.skin ? 1 : 0);
      if (p.skin) light = x < 37 ? 2 : 1;
      if ((top || left) && x < 39 && !p.scenery) light = 3;
      if (!p.skin && !p.scenery && (at(x + 1, y) === -1 || at(x, y + 1) === -1)) light = 0;
      if (p.table) light = y < 69 ? 2 : 1;
      color = ramp(p)[Math.max(0, Math.min(3, Math.round(light * power)))];
    }
    data.set(color, i); data[i + 3] = 255;
  }
  return data;
}

// The third argument remains v1's lamp power; consumers scale the native canvas.
export function render(canvas, fig, power = 1, opts = {}) {
  const ctx = canvas.getContext('2d'), img = ctx.createImageData(PW, PH);
  img.data.set(figurePixels(fig, power, opts));
  ctx.imageSmoothingEnabled = false;
  ctx.putImageData(img, 0, 0);
}
export const noTable = prims => Object.assign(prims.filter(p => !p.table), { code: prims.code });

// ---------- who they are ----------
export const GROUPS = [['Analysts', 'NT · the table as a puzzle', ['INTJ', 'INTP', 'ENTJ', 'ENTP']], ['Diplomats', 'NF · the duel as a story', ['INFJ', 'INFP', 'ENFJ', 'ENFP']], ['Sentinels', 'SJ · the rules as a promise', ['ISTJ', 'ISFJ', 'ESTJ', 'ESFJ']], ['Explorers', 'SP · the moment as everything', ['ISTP', 'ISFP', 'ESTP', 'ESFP']]];
const KANJI = { light: '光', water: '水', darkness: '闇', fire: '火', nature: '自' };
// id is the AI personality in data/personalities.json; agg / def / risk come from its weights (0 to 1).
export const WHO = {
  INTJ: { id: 'cool_strategist', jp: '冷静な策士', en: 'The Strategist', civs: ['water', 'light', 'darkness'], agg: 0.45, def: 0.75, risk: 0.42, desc: 'Plays ten turns ahead. Removal, draw and blockers until the board is solved, then one clean finish.', lines: ['計算どおりだ。', '盤面は、整った。', '勝利への道筋は見えている。'] },
  INTP: { id: 'graveyard_mage', jp: '墓場の魔術師', en: 'The Grave Mage', civs: ['darkness'], agg: 0.35, def: 0.5, risk: 0.5, desc: 'Treats the graveyard as a laboratory. Every fallen creature is an experiment waiting to stand again.', lines: ['墓地は終わりではない…始まりだ。', '倒れた者たちよ、再び立て。', 'ククク…まだ足りぬ。'] },
  ENTJ: { id: 'champion', jp: '王者', en: 'The Champion', civs: [], agg: 0.65, def: 0.6, risk: 0.5, desc: 'No fixed style, only the strongest line. Counts lethal before you do and never wastes a turn.', lines: ['挑戦者か。全力で来い。', '王者の名は伊達じゃない。', 'いいデュエルだった。'] },
  ENTP: { id: 'speed_kid', jp: 'スピード小僧', en: 'The Speed Kid', civs: ['fire', 'nature'], agg: 0.95, def: 0.2, risk: 0.68, desc: 'Talks while attacking and attacks while talking. Never blocks, never waits, laughs at slow decks.', lines: ['おそいおそい！', 'シールド、もらったぁ！', 'スピードこそ最強だね！'] },
  INFJ: { id: 'hand_hate_shadow', jp: '手札破壊の影', en: 'The Hand Thief', civs: ['darkness'], agg: 0.4, def: 0.55, risk: 0.45, desc: 'Reads you before you read your own hand, then takes away the card you were saving.', lines: ['その手札、いただこう。', '選択肢は奪わせてもらう。', '闇の中で静かに削るのさ。'] },
  INFP: { id: 'trigger_believer', jp: 'トリガー信者', en: 'The Believer', civs: [], agg: 0.35, def: 0.6, risk: 0.6, desc: 'Lets you break the shields on purpose. Has faith that the next one is an S・トリガー.', lines: ['シールドを割ってごらん…来るよ。', 'トリガーは裏切らない！', 'S・トリガー、発動！'] },
  ENFJ: { id: 'hot_blooded_hero', jp: '熱血ヒーロー', en: 'The Hero', civs: ['fire'], agg: 0.8, def: 0.4, risk: 0.55, desc: 'Plays to the crowd and to you. Big breakers, a loud ace and a speech when it lands.', lines: ['熱いデュエルにしようぜ！', 'オレの切り札、見せてやる！', 'まだまだ、ここからだ！'] },
  ENFP: { id: 'neighborhood_kid', jp: '近所の子', en: 'The Neighbor Kid', civs: [], agg: 0.5, def: 0.3, risk: 0.5, desc: 'Plays whatever looks coolest and sometimes forgets a blocker. Always wants one more game.', lines: ['見て見て！これ強いんだよ！', 'えいっ、こうげきー！', 'もう一回やろ！'] },
  ISTJ: { id: 'cautious_veteran', jp: '慎重な老将', en: 'The Veteran', civs: [], agg: 0.3, def: 0.85, risk: 0.2, desc: 'Has seen every trick since DM-01. Never overextends, trades only when it is certain.', lines: ['焦りは禁物じゃ。', '石橋は叩いて渡るものよ。', '若いの、勝負はまだ長いぞ。'] },
  ISFJ: { id: 'iron_guardian', jp: '鉄壁の守護者', en: 'The Guardian', civs: ['light'], agg: 0.25, def: 1, risk: 0.35, desc: 'A wall of blockers and shield triggers. Wins by outlasting you, never by racing.', lines: ['その攻撃は通さない。', '守りこそ最大の武器だ。', 'ここから先へは行かせん。'] },
  ESTJ: { id: 'strict_master', isNew: true, jp: '規律の師範', en: 'The Master', civs: ['light', 'water'], agg: 0.5, def: 0.7, risk: 0.3, desc: 'Runs the local tournament and plays by the book: curve, charge, attack in order, every turn the same.', lines: ['ルールは守ってもらうぞ。', '手順どおりに、確実にな。', '礼に始まり、礼に終わる。'] },
  ESFJ: { id: 'shop_keeper', isNew: true, jp: '世話焼きの店主', en: 'The Shop Keeper', civs: ['nature', 'light'], agg: 0.4, def: 0.6, risk: 0.4, desc: 'Owns the card shop on the corner. Plays a friendly midrange deck and hands the winner a pack.', lines: ['いらっしゃい、一戦どうだい？', 'お茶でも飲みながら、ゆっくりね。', 'いい勝負には、いいパックをあげよう。'] },
  ISTP: { id: 'rush_artisan', jp: '速攻職人', en: 'The Artisan', civs: ['fire', 'light'], agg: 0.9, def: 0.3, risk: 0.55, desc: 'A quiet craftsman of the three-turn kill. No wasted mana, no wasted words.', lines: ['無駄なく、速く、正確に。', '三ターンで仕上げる。', 'これが職人の速攻だ。'] },
  ISFP: { id: 'earth_grower', jp: '大地の育て屋', en: 'The Grower', civs: ['nature'], agg: 0.4, def: 0.55, risk: 0.5, desc: 'Grows mana like a garden, slowly and with care, until something enormous is ready to bloom.', lines: ['じっくり育てるのが一番さ。', 'マナが実ったら、大物の出番だ。', '大地の恵みを見せてあげよう。'] },
  ESTP: { id: 'gambler', jp: '博打師', en: 'The Gambler', civs: [], agg: 0.75, def: 0.35, risk: 0.9, desc: 'Lives for the coin flip. Attacks into open shields daring a trigger, and grins either way.', lines: ['勝負は賭けてこそ面白い！', 'さあ、丁か半か！', '運も実力のうちってね。'] },
  ESFP: { id: 'show_off', jp: '見せたがり', en: 'The Showman', civs: [], agg: 0.7, def: 0.45, risk: 0.65, desc: 'Evolutions and huge breakers, played slowly so everyone at the shop can watch.', lines: ['どう？このクリーチャー、かっこいいでしょ！', 'みんな、ちゃんと見ててよ！', '主役はこのボクさ！'] }
};
export const ORDER = GROUPS.flatMap((g) => g[2]);
