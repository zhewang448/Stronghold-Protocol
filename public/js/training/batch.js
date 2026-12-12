// Paired trials use distinct, deterministic uint32 seeds. Never consume the match RNG.
export function trialSeed(seed, index) {
  return 1 + ((seed - 1 + index * 2654435761) % 0xffffffff);
}

export function trialResult(result) {
  return { leaks: result.leaks, damage: result.damage, seconds: result.seconds,
    deaths: result.deaths, cleared: result.reason === 'cleared' && result.leaks === 0 &&
      (result.bossHpLeft == null || result.bossHpLeft <= 0) && (result.targetHpLeft == null || result.targetHpLeft <= 0),
    units: result.rows.map(r => ({ uid: r.uid, name: r.name, ownerId: r.ownerId, damage: r.damage })) };
}

export function summarizeTrials(rows, side, { noDeaths = false, limit = 0 } = {}) {
  if (!rows.length) return null;
  const items = rows.map(row => row[side]);
  const pass = r => r.cleared && (!noDeaths || !r.deaths) && (!limit || r.seconds <= limit);
  const average = key => items.reduce((n, r) => n + r[key], 0) / items.length;
  const values = items.map(r => r.damage);
  const units = new Map();
  for (const [i, r] of items.entries()) for (const unit of r.units) {
    const key = unit.ownerId + '/' + unit.uid;
    if (!units.has(key)) units.set(key, { uid: unit.uid, name: unit.name, ownerId: unit.ownerId, damage: Array(rows.length).fill(0) });
    units.get(key).damage[i] += unit.damage;
  }
  const sorted = rows.slice().sort((a, b) => {
    const x = a[side], y = b[side];
    return Number(pass(y)) - Number(pass(x)) || x.leaks - y.leaks || x.deaths - y.deaths ||
      (x.cleared && y.cleared ? x.seconds - y.seconds : 0) || y.damage - x.damage;
  });
  return { passed: items.filter(pass).length, clean: items.filter(r => r.leaks === 0).length,
    damage: average('damage'), low: Math.min(...values), high: Math.max(...values), leaks: average('leaks'),
    distribution: [0, 1, 2, 3].map(n => items.filter(r => Math.min(3, r.leaks) === n).length),
    deaths: average('deaths'), seconds: average('seconds'), worst: sorted.at(-1), best: sorted[0],
    leak: rows.find(row => row[side].leaks > 0),
    edge: rows.find(row => pass(row[side]) && row.A && row.B && !pass(row[side === 'A' ? 'B' : 'A'])),
    units: [...units.values()].map(u => ({ ...u, low: Math.min(...u.damage), high: Math.max(...u.damage),
      average: u.damage.reduce((a, b) => a + b, 0) / items.length })) };
}
