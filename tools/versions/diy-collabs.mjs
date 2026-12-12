// #31: these seven owned 6★ picks are available in every season. Keep other collabs out of the pool.
export const DIY_COLLAB_ALLOWED = Object.freeze([
  'char_456_ash', 'char_1029_yato2', 'char_1048_orchd2', 'char_4123_ela',
  'char_4141_marcil', 'char_4182_oblvns', 'char_4217_makoto',
]);

const teams = new Set(['rainbow', 'action4', 'mujica', 'sees', 'laios']);
// 焰狐龙梓兰 (MH05) belongs to reserve6. The series number can identify a collab without a team.
const series = /^(?:MH|RS|AM|PS|DD)\d/;

export function restrictedDiyCollab(id, ch) {
  if (DIY_COLLAB_ALLOWED.includes(id)) return false;
  return series.test(ch.displayNumber) || teams.has(ch.mainPower?.teamId ?? ch.teamId)
    || (ch.subPower || []).some(p => teams.has(p?.teamId));
}

/** Check the actual pool in both directions. A series with only allowed members needs no exclusion. */
export function validateDiyCollabs({ ownedPool, excluded }, charTable) {
  const errors = [];
  for (const id of DIY_COLLAB_ALLOWED) {
    if (!ownedPool.includes(id) || excluded.includes(id)) errors.push(`DIY collab ${id}: allowed pick missing or excluded`);
  }
  for (const id of ownedPool) {
    if (restrictedDiyCollab(id, charTable[id])) errors.push(`DIY collab ${id}: restricted pick in owned pool`);
  }
  return errors;
}
