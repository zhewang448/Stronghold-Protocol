import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getVersionData } from '../../server/data.js';
import { DataSource } from '../../server/sim/simdata.js';
import { setGameData } from '../../server/sim/content/support/index.js';
import { BOND } from '../../server/sim/content/kits/ops/op-demetr.js';
import { enemyRec, makeBattle } from '../helpers/battleHarness.js';

// Use only this season's records. The default season's DIY token would mask a missing fixed-roster variant.
for (const version of ['act3autochess@V3_1', 'act3autochess@V3_1_1']) {
  test(`${version} 贝洛内 keeps his home tile only during 清算 and returns if 牵绊 survives`, t => {
    const raw = getVersionData(version);
    setGameData(raw);
    t.after(() => setGameData(null));
    const dummy = enemyRec({ key: 'enemy_dummy', hp: 1e9, speed: 0, mass: 0 });
    const data = new DataSource({ ...raw, enemies: { ...raw.enemies, enemy_dummy: dummy } }, null);
    assert.equal(raw.tokens[BOND].placeable, false);
    for (const chessId of ['chess_char_5_13_a', 'chess_char_5_13_b']) {
      assert.ok(raw.chess[chessId].tokens.includes(BOND));
      const variant = raw.tokens[BOND].variants[chessId];
      assert.deepEqual(variant.sources, []); // default S2
      assert.deepEqual(variant.bySkill[0].sources, []);
      assert.deepEqual(variant.bySkill[2].sources, ['skill']);
      for (const [skillIndex, destroy] of [[0, false], [1, false], [2, false], [2, true]]) {
        const h = makeBattle({
          data, seed: 13, autoFinish: false, flags: { dpPerSec: 0, dpMax: 999 },
          units: [{ chessId, skillIndex, uid: 1, row: 10, col: 5, potential: destroy ? 1 : 6 }],
        });
        h.step();
        const u = h.unit(1);
        assert.equal(u.skill.id, `skchr_demetr_${skillIndex + 1}`);
        assert.equal(h.b.producesToken(u, BOND), skillIndex === 2);
        u.skill.gainSp(999);
        h.spawn('enemy_dummy', { pos: skillIndex === 2 ? [11, 7] : [10, 6] });
        assert.ok(h.runUntil(() => u.skill.activations > 0, 5));
        const bond = h.unit(BOND);
        if (skillIndex !== 2) {
          assert.equal(bond, null);
          continue;
        }
        assert.deepEqual([u.tileR, u.tileC], [11, 7]);
        assert.equal(bond?.ownerUnit, u);
        assert.equal(h.b.unitAt(10, 5), bond);
        assert.ok(h.b.isReservedTile(10, 5));
        if (destroy) h.b.retreat(bond, { reason: 'expired', permanent: true });
        assert.ok(h.runUntil(() => !u.skill.active, 31));
        assert.equal(bond.alive, false);
        if (destroy) {
          assert.equal(u.removeReason, 'retreat');
          assert.ok(h.b.isDown(u));
        } else {
          assert.ok(u.alive && u.deployed);
          assert.deepEqual([u.tileR, u.tileC], [10, 5]);
        }
        h.invariants();
      }
    }
  });
}
