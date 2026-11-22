// Keyword effect icons for the card foot (approved 2026-10-28, design/effect-icons-v2.html). Pure: no DOM, so tests can import it.
// Every icon is an 11 x 11 pixel grid drawn as crisp inline SVG; each letter is a palette token (PAL), '.' is transparent.
// 'more' is the only bare glyph: 5 x 11, three ink dots, shown after the icons when a card cannot hold them all.

export const PAL = {
  k: 'var(--g-ink)', c: 'var(--cream)', w: 'var(--c-water)', n: 'var(--navy)',
  g: 'var(--gold)', o: 'var(--gold-lo)', f: 'var(--c-fire)', r: 'var(--ox)'
};

export const GRIDS = {
  blocker: ['.kkkkkkkkk.', 'kkkkkkkkkkk', 'kkkkwwwkkkk', 'kkkwcwwwkkk', 'kkwcwwwwwkk', 'kkwwwwwwwkk', 'kkwwwwwwnkk', 'kkkwwwnnkkk', 'kkkknnnkkkk', 'kkkkkkkkkkk', '.kkkkkkkkk.'],
  trigger: ['.....k.....', '....kkk....', '...kkggk...', '..kkggkkk..', '.kkgggggkk.', 'kkkkkggkkkk', '.kkkggfkkk.', '..kkgfkkk..', '...kkkkk...', '....kkk....', '.....k.....'],
  survivor: ['...kkkkk...', '.kkkkkkkkk.', '.kkkccckkk.', 'kkkckkkckkk', 'kkckkckkckk', 'kkckkkkkckk', 'kkckckckckk', 'kkkckkkckkk', '.kkkccckkk.', '.kkkkkkkkk.', '...kkkkk...'],
  evolution: ['.kkkkkkkkk.', 'kkkkkkkkkkk', 'kkkkkckkkkk', 'kkkckckckkk', 'kkkkccckkkk', 'kkccckccckk', 'kkkkccckkkk', 'kkkckckckkk', 'kkkkkckkkkk', 'kkkkkkkkkkk', '.kkkkkkkkk.'],
  w: ['.kkkkkkkkk.', 'kkkkkkkkkkk', 'kkckkkkkckk', 'kkckkkkkckk', 'kkckkckkckk', 'kkckckckckk', 'kkkckkkckkk', 'kkkkkkkkkkk', 'kkkkgkgkkkk', 'kkkkkkkkkkk', '.kkkkkkkkk.'],
  t: ['.kkkkkkkkk.', 'kkkkkkkkkkk', 'kkccccccckk', 'kkkkkckkkkk', 'kkkkkckkkkk', 'kkkkkckkkkk', 'kkkkkckkkkk', 'kkkkkkkkkkk', 'kkkgkgkgkkk', 'kkkkkkkkkkk', '.kkkkkkkkk.'],
  speed: ['.kkkkkkkkk.', 'kkkkkkkkkkk', 'kookkggkkkk', 'kkookkggkkk', 'kkkookkggkk', 'kkkkookkggk', 'kkkookkggkk', 'kkookkggkkk', 'kookkggkkkk', 'kkkkkkkkkkk', '.kkkkkkkkk.'],
  slayer: ['.kkkkkkkkk.', 'kkkkkkkkkkk', 'kkkccccckkk', 'kkccccccckk', 'kkckkckkckk', 'kkccccccckk', 'kkkccccckkk', 'kkkckckckkk', 'kkkccccckkk', 'kkkkkkkkkkk', '.kkkkkkkkk.'],
  power: ['.kkkkkkkkk.', 'kkkkkkkkkkk', 'kkkkkgkkkkk', 'kkkkgggkkkk', 'kkkgggggkkk', 'kkgggggggkk', 'kkkkgggkkkk', 'kkkkgggkkkk', 'kkkkgggkkkk', 'kkkkkkkkkkk', '.kkkkkkkkk.'],
  unblock: ['.kkkkkkkkk.', 'kkkkkkkkkkk', 'kkkkkwkkkkk', 'kkkkkwkkkkk', 'kkkkkwkckkk', 'kkccccccckk', 'kkkkkwkckkk', 'kkkkkwkkkkk', 'kkkkkwkkkkk', 'kkkkkkkkkkk', '.kkkkkkkkk.'],
  noattack: ['.kkkkkkkkk.', 'kfkkkkkkkkk', 'kkfkkckkkkk', 'kkkfkckkkkk', 'kkkkfckkkkk', 'kkkkkfkkkkk', 'kkkkkcfkkkk', 'kkkccccfkkk', 'kkkkkckkfkk', 'kkkkkkkkkfk', '.kkkkkkkkk.'],
  mustattack: ['.kkkkkkkkk.', 'kkkgkkkkkkk', 'kkkgkkkkckk', 'kkkgkkkkckk', 'kkkgkkkkckk', 'kkkgkkkkckk', 'kkkgkkkkkkk', 'kgggggkkckk', 'kkkgkkkkkkk', 'kkkkkkkkkkk', '.kkkkkkkkk.'],
  saver: ['.kkkkkkkkk.', 'kkkkkkkkkkk', 'kkgggggggkk', 'kkgwwcwwgkk', 'kkgcccccgkk', 'kkgwwcwwgkk', 'kkkgwcwgkkk', 'kkkkgggkkkk', 'kkkkkgkkkkk', 'kkkkkkkkkkk', '.kkkkkkkkk.'],
  charger: ['.kkkkkkkkk.', 'kkkkkkkkkkk', 'kkkkkckkkkk', 'kkkkkckkkkk', 'kkkccccckkk', 'kkkkccckkkk', 'kkkkkckkkkk', 'kkgkkkkkgkk', 'kkgggggggkk', 'kkkkkkkkkkk', '.kkkkkkkkk.'],
  more: ['.....', '.....', '.....', '..k..', '.....', '..k..', '.....', '..k..', '.....', '.....', '.....']
};

// Legend names (title / aria label). The order is also the priority when a card has more icons than the foot can show.
export const NAMES = {
  w: 'Double breaker', t: 'Triple breaker', blocker: 'Blocker', trigger: 'Shield trigger', speed: 'Speed attacker', slayer: 'Slayer',
  power: 'Power attacker', unblock: 'Cannot be blocked', noattack: 'Cannot attack', mustattack: 'Must attack', evolution: 'Evolution',
  saver: 'Saver', charger: 'Charger', survivor: 'Survivor'
};
export const ORDER = Object.keys(NAMES);

/** Keywords of a card record as icon ids, in priority order (breaker, blocker, shield trigger, speed attacker, ...). */
export function iconKeys(card) {
  const ab = card?.abilities || [], has = (...kws) => ab.some((a) => kws.includes(a.kw));
  const br = ab.find((a) => a.kw === 'breaker');
  const on = {
    w: !!br && !(br.n >= 3), t: !!br && br.n >= 3, blocker: has('blocker'), trigger: has('shield_trigger'), speed: has('speed_attacker'),
    slayer: has('slayer'), power: has('power_attacker'), unblock: has('unblockable'), noattack: has('cannot_attack', 'cannot_attack_player'),
    mustattack: has('must_attack'), evolution: has('evolution'), saver: has('saver'), charger: has('charger'), survivor: has('survivor')
  };
  return ORDER.filter((id) => on[id]);
}

/** Crisp SVG for one grid at 1 px per cell; the CSS decides the drawn size. */
export function svg(id) {
  const g = GRIDS[id], by = {};
  g.forEach((row, y) => {
    for (let x = 0; x < row.length;) {
      const ch = row[x];
      let e = x;
      while (e < row.length && row[e] === ch) e++;
      if (ch !== '.') (by[ch] = by[ch] || []).push('M' + x + ' ' + y + 'h' + (e - x) + 'v1h-' + (e - x) + 'z');
      x = e;
    }
  });
  const paths = Object.entries(by).map(([c, d]) => '<path style="fill:' + PAL[c] + '" d="' + d.join('') + '"/>').join('');
  return '<svg viewBox="0 0 ' + g[0].length + ' ' + g.length + '" width="' + g[0].length + '" height="' + g.length + '" shape-rendering="crispEdges" aria-hidden="true">' + paths + '</svg>';
}

/** How many icons a card of width `w` shows: all at 90 px and up, two below that, one under 70 px, none under 54 px. */
export const iconCap = (w) => (w >= 90 ? Infinity : w >= 70 ? 2 : w >= 54 ? 1 : 0);

/** The icon group for a card foot: '' when the card has none, else <span class="ibs"> with the icons and, when some do not fit, the "more" mark. */
export function iconGroup(card, w = 70) {
  const keys = iconKeys(card), cap = iconCap(w);
  if (!keys.length || !cap) return '';
  const shown = keys.slice(0, cap), extra = keys.length - shown.length;
  const badge = (id) => '<i class="ic2" role="img" title="' + NAMES[id] + '" aria-label="' + NAMES[id] + '">' + svg(id) + '</i>';
  // under 70 px only the first icon is shown, with no "more" mark (the draft's 54 px card)
  const more = extra > 0 && w >= 70 ? '<i class="mo2" role="img" title="+' + extra + ' more" aria-label="+' + extra + ' more">' + svg('more') + '</i>' : '';
  return '<span class="ibs">' + shown.map(badge).join('') + more + '</span>';
}
