import FINDS from '../data/town-finds.json' with { type: 'json' };

const copy = (value) => structuredClone(value);
const safeId = (value) => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,95}$/.test(value);
const fail = (message) => { throw new Error(message); };

function localDateString() {
  const date = new Date();
  return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-');
}

export function createTownFinds({ store, registry, shop, random = Math.random, today = () => localDateString() }) {
  if (!store?.getProfile || !store?.updateProfile || !registry?.entries || !registry?.resolve
    || !shop?.listProducts || !shop?.gift) fail('Town finds requires a profile store, card registry and shop');
  const cards = registry.entries().map(({ code }) => {
    const card = registry.resolve(code);
    const years = (card?.printings || []).map((p) => Number(String(p.date).slice(0, 4))).filter((year) => year >= 2002 && year <= 2009);
    return { code, rarity: card?.printings?.[0]?.rarity, year: years.length ? Math.min(...years) : Infinity };
  });

  function profileFor(id) {
    const profile = store.getProfile(id);
    if (!profile) fail('Profile not found');
    return profile;
  }

  function day(profile, date) {
    if (profile.town?.date !== date) profile.town = { date, bins: [], crate: false };
    return profile.town;
  }

  function unit() {
    const n = random();
    if (!Number.isFinite(n) || n < 0 || n >= 1) fail('Random source must return a number in [0,1)');
    return n;
  }

  function choose(pool) {
    if (!pool.length) fail('No eligible cards or items available');
    return pool[Math.floor(unit() * pool.length)];
  }

  function weighted(weights) {
    const entries = Object.entries(weights);
    if (!entries.length) fail('No eligible fragment rarity available');
    let value = unit() * entries.reduce((sum, [, weight]) => sum + weight, 0);
    return entries.find(([, weight]) => { value -= weight; return value < 0; })[0];
  }

  function poolFor(profile, rarity) {
    return cards.filter((card) => card.rarity === rarity && card.year <= profile.selectedYear).map((card) => card.code);
  }

  function grant(profile, codes) {
    profile.inventory ||= {};
    profile.discovered ||= {};
    for (const code of codes) {
      const count = (profile.inventory[code] || 0) + 1;
      if (!Number.isSafeInteger(count)) fail('Inventory count overflow');
      profile.inventory[code] = count;
      profile.discovered[code] = 1;
    }
  }

  function previous(profile, requestId, signature) {
    if (!safeId(requestId)) fail('A request ID of at most 96 safe characters is required');
    const receipt = profile.receipts?.['town:' + requestId];
    if (!receipt) return null;
    if (receipt.signature !== signature) fail('Request ID was already used for a different transaction');
    return copy(receipt.response);
  }

  function remember(profile, requestId, signature, response) {
    profile.receipts ||= {};
    profile.receipts['town:' + requestId] = { signature, response: copy(response) };
  }

  return {
    status(profileId) {
      const date = today();
      let profile = profileFor(profileId);
      if (profile.town?.date !== date) profile = store.updateProfile(profileId, (draft) => { day(draft, date); });
      return copy({ date, binsSearched: profile.town.bins, crateTaken: profile.town.crate, luck: profile.luck ?? null, fragments: profile.fragments || {} });
    },

    searchBin(profileId, { requestId, binId }) {
      const signature = JSON.stringify(['searchBin', binId]);
      const saved = previous(profileFor(profileId), requestId, signature);
      if (saved) return saved;
      if (!FINDS.binIds.includes(binId)) fail('Unknown bin: ' + binId);
      const date = today();
      let response;
      store.updateProfile(profileId, (profile) => {
        response = previous(profile, requestId, signature);
        if (response) return;
        const town = day(profile, date);
        if (town.bins.includes(binId)) fail('Bin already searched today');
        const kind = weighted(FINDS.dropWeights);
        response = { id: requestId, date, binId, kind };
        if (kind === 'junk') response.item = copy(choose(FINDS.junk));
        if (kind === 'commons') {
          const pool = poolFor(profile, 'C');
          response.cards = [choose(pool), choose(pool)];
          grant(profile, response.cards);
        }
        if (kind === 'food') {
          response.item = copy(choose(FINDS.foods));
          profile.luck = { pct: response.item.pct, food: response.item.id };
          response.luck = copy(profile.luck);
        }
        if (kind === 'fragment') {
          const weights = Object.fromEntries(Object.entries(FINDS.fragmentWeights).filter(([r]) => poolFor(profile, r).length));
          const rarity = weighted(weights);
          profile.fragments ||= {};
          let count = (profile.fragments[rarity] || 0) + 1;
          if (!Number.isSafeInteger(count) || count < 1) fail('Invalid fragment count');
          let combined = null;
          if (count >= FINDS.perPack) {
            count -= FINDS.perPack;
            combined = choose(poolFor(profile, rarity));
            grant(profile, [combined]);
          }
          profile.fragments[rarity] = count;
          Object.assign(response, { rarity, count, combined });
        }
        town.bins.push(binId);
        remember(profile, requestId, signature, response);
      });
      return copy(response);
    },

    openCrate(profileId, { requestId }) {
      const signature = JSON.stringify(['openCrate']);
      const profile = profileFor(profileId);
      const saved = previous(profile, requestId, signature);
      if (saved) return saved;
      const date = today();
      if (day(profile, date).crate) fail('Crate already taken today');
      const products = shop.listProducts(profileId).filter((product) => product.kind === 'booster');
      if (!products.length) fail('No pack available');
      const product = choose(products);
      let response;
      shop.gift(profileId, { requestId, productId: product.id }, (draft, gift) => {
        if (previous(draft, requestId, signature)) fail('Town request was already committed');
        const town = day(draft, date);
        if (town.crate) fail('Crate already taken today');
        town.crate = true;
        response = { id: requestId, date, kind: 'crate', productId: product.id, name: product.name, packId: gift.packIds[0], ...(gift.luck ? { luck: gift.luck } : {}) };
        remember(draft, requestId, signature, response);
      });
      // A concurrent retry can hit the shop's receipt before invoking its hook.
      return copy(response || previous(profileFor(profileId), requestId, signature) || fail('Crate receipt not found'));
    }
  };
}
