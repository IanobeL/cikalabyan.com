// Pure tempo: observed choices, public pressure and seeded human hesitation.
export function heatOf(view, aiPlayer = (view?.pending ? view.pending.player : view?.active) ?? 0) {
  const shields = (player) => view?.players?.[player]?.shields?.length ?? 0;
  const active = view?.active ?? aiPlayer ?? 0;
  const battle = view?.players?.[active]?.battle ?? [];
  const untapped = battle.filter((iid) => !view?.cards?.[iid]?.tapped).length;
  const a = Math.max(0, Math.min(1, (5 - Math.min(shields(aiPlayer), shields(1 - aiPlayer))) / 5));
  const b = Math.min(1, untapped / (shields(1 - active) + 1));
  return Math.min(1, Math.max(a, b) + ((view?.turn ?? 0) > 8 ? 0.2 : 0));
}

const RITUALS = new Set(['untap', 'untapAll', 'tapMana', 'untapMana']);
const PASSES = new Set(['endMain', 'endTurn']);
const HAND_ACTIONS = new Set(['charge', 'summon', 'cast', 'generate', 'fortify']);

function random(seed, step, salt) {
  let hash = (step | 0) ^ salt;
  for (const c of String(seed)) hash = Math.imul(hash ^ c.charCodeAt(0), 16777619);
  hash = Math.imul(hash ^ (hash >>> 16), 0x21f0aaad);
  hash = Math.imul(hash ^ (hash >>> 15), 0x735a2d97);
  hash = (hash ^ (hash >>> 15)) >>> 0;
  return (hash + 0.5) / 4294967296;
}

function choicesOf(view, actions, fallback) {
  const pd = view?.pending;
  if (pd) {
    const n = new Set(pd.options || []).size;
    const pass = pd.optional || pd.min === 0;
    // Count decisions, not the combinatorial list of possible pick sets.
    return { count: !pass && pd.min === n && pd.max === n ? 1 : Math.max(1, n + (pass ? 1 : 0)), plays: 0 };
  }
  if (!actions) return { count: Math.max(1, fallback), plays: Math.max(0, fallback - 1) };
  const choices = new Set(), plays = new Set(), charges = new Set();
  for (const a of actions) {
    if (a.type === 'tapMana' || a.type === 'untapMana') continue;
    // Copies in hand and payment permutations do not create new plans.
    const card = HAND_ACTIONS.has(a.type) ? view?.cards?.[a.card]?.def || a.card : a.card;
    const key = PASSES.has(a.type) ? 'pass' : RITUALS.has(a.type) ? 'untap'
      : JSON.stringify([a.type, card, a.attacker, a.target, a.gear, a.creature, a.shield, a.evo, a.free, a.ability]);
    choices.add(key);
    if (a.type === 'charge') charges.add(key);
    else if (!PASSES.has(a.type) && !RITUALS.has(a.type)) plays.add(key);
  }
  return { count: Math.max(1, choices.size), plays: plays.size, charges: charges.size };
}

/** planned/previousType/chainLength describe accepted actions in this turn only. */
export function thinkDelay({ view, action, legalActions, legalCount = 1, speed = '1', step = 0,
  seed = 0, phase = view?.phase, personality, rank = 'regular', planned = false,
  previousType = null, chainLength = 0, spellCost = action?.pay?.length ?? 0 }) {
  if (speed === 'instant') return 0;
  const type = action?.type, kind = view?.pending?.kind;
  const choices = choicesOf(view, legalActions, legalCount);
  const options = Math.log2(choices.count);
  const forced = choices.count <= 1 || legalActions?.length <= 1;
  const ritual = RITUALS.has(type) && !legalActions?.some((a) => a.type === 'silentSkill');
  const easyCharge = type === 'charge' && (choices.charges ?? choices.count) <= 1;
  const emptyEnd = PASSES.has(type) && choices.plays === 0 && !(choices.charges > 0);
  const easy = forced || ritual || easyCharge || emptyEnd;
  const risk = Math.max(-1, Math.min(1, Number(personality?.risk) || 0));
  const rankId = typeof rank === 'object' ? rank?.base || rank?.id : rank;
  const rookie = rankId === 'rookie', expert = rankId === 'legend' || rankId === 'shop_champion';
  // Box-Muller gives a modest log-normal spread; impulsive players vary less.
  const normal = Math.sqrt(-2 * Math.log(random(seed, step, 1))) * Math.cos(2 * Math.PI * random(seed, step, 2));
  const sigma = 0.16 - 0.07 * risk + (rookie && !easy ? 0.03 : 0);
  const jitter = Math.exp(sigma * Math.max(-2, Math.min(2, normal)));
  const person = (1 - 0.28 * risk) * (rookie ? (easy ? 1.05 : 1.22) : expert ? (easy ? 0.8 : 0.94) : 1);
  let base = 320;
  if (!easy) {
    base = 540 + 220 * options + 360 * heatOf(view);
    if (!planned && !view?.pending && ['charge', 'main'].includes(phase) && type !== 'charge') {
      base += 650 + 180 * Math.log2(1 + choices.plays);
    }
    if (previousType === type) base *= Math.max(0.58, 1 - 0.14 * Math.max(1, chainLength));
    if (type === 'attack' && action.target === 'player') base += 320;
    if (kind === 'block' || kind === 'breakShields') base += 320;
    if (kind === 'trigger') base += 650;
    if (type === 'cast' && spellCost >= 5) base += 450 + 40 * Math.min(5, spellCost - 5);
    const active = view?.active ?? 0;
    const shields = view?.players?.[1 - active]?.shields?.length ?? 5;
    const faces = new Set((legalActions || [action]).filter((a) => a?.type === 'attack' && a.target === 'player').map((a) => a.attacker));
    // A public threat estimate, not a claim that blockers or triggers cannot save the turn.
    const nearLethal = faces.size >= Math.max(1, shields)
      || (['block', 'breakShields', 'trigger'].includes(kind) && shields <= 1);
    if (nearLethal) base += 620;
    if (random(seed, step, 3) < 0.018) base += 850; // rare double take
  }
  const delay = Math.round(Math.max(250, Math.min(easy ? 550 : 6000, base * person * jitter)));
  return speed === '2' ? Math.round(delay / 2) : delay;
}
