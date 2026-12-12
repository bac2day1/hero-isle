export const CHEST_REACH = 2.8;

export function rollSupplyChest(postTier, gadgetIds = [], rng = Math.random) {
  const pick = (xs) => xs[Math.floor(rng() * xs.length)];
  const spec = { res: {}, xp: 0 }, keep = postTier >= 2, r = rng();
  const basic = ['wood', 'stone'];
  if (r < 0.60) {
    const metal = keep && rng() < 0.2 ? pick(['silver', 'gold']) : pick(['copper', 'iron']);
    spec.res[metal] = 4 + Math.floor(rng() * 3);
    spec.res[pick(basic)] = 4;
  } else if (r < 0.80) {
    if (gadgetIds.length) spec.item = pick(gadgetIds);
    spec.res[pick(basic)] = 3;
  } else if (r < 0.92) spec.xp = 20;
  else {
    spec.res = keep ? { gold: 2, silver: 3 } : { copper: 3, iron: 2 };
    spec.xp = 12;
  }
  return spec;
}
