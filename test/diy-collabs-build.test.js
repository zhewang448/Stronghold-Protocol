import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DIY_COLLAB_ALLOWED, restrictedDiyCollab, validateDiyCollabs } from '../tools/versions/diy-collabs.mjs';

test('DIY collab checks allow historical picks and reject unlisted team or series members', () => {
  // The historical table may omit allowed operators supplied by the pinned fallback.
  const table = {
    char_regular: { displayNumber: 'LM01' },
    char_new_team: { mainPower: { teamId: 'rainbow' } },
    char_new_sub: { subPower: [{ teamId: 'mujica' }] },
    char_new_number: { teamId: 'reserve6', displayNumber: 'MH99' },
  };
  const pool = { ownedPool: [...DIY_COLLAB_ALLOWED, 'char_regular'], excluded: [] };
  assert.deepEqual(validateDiyCollabs(pool, table), []);
  assert.equal(restrictedDiyCollab('char_1048_orchd2', { teamId: 'reserve6', displayNumber: 'MH05' }), false);
  for (const id of ['char_new_team', 'char_new_sub', 'char_new_number']) {
    assert.equal(restrictedDiyCollab(id, table[id]), true);
    const invalid = { ...pool, ownedPool: [...pool.ownedPool, id] };
    assert.deepEqual(validateDiyCollabs(invalid, table), [`DIY collab ${id}: restricted pick in owned pool`]);
  }
  const missing = { ...pool, ownedPool: pool.ownedPool.slice(1) };
  assert.match(validateDiyCollabs(missing, table)[0], /allowed pick missing/);
  assert.match(validateDiyCollabs({ ...pool, excluded: [pool.ownedPool[0]] }, table)[0], /excluded/);
});
