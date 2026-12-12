import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeMatch } from './harness.js';
import { getReplayConfig, setReplayConfig, replayRecord } from '../../server/match/replay.js';
import { resultDigest } from '../../server/sim/spec.js';

function prep(t, options) {
  const h = makeMatch({ humans: 4, seed: 77, fake: true, ...options }).start().toPrep();
  t.after(() => h.m.dispose());
  h.m.setDeadline(0);
  h.m.round = h.m.gd.bossRound;
  return h;
}

for (const clientCombat of [false, true]) {
  for (const [first, sameStep] of [['lp', true], ['hp', true], ['lp', false], ['hp', false]]) {
    test(`boss: ${clientCombat ? 'unattended' : 'legacy'} runner, ${first} first, ${sameStep ? 'same' : 'adjacent'} step`, t => {
      const win = first === 'hp';
      const h = prep(t, {
        clientCombat, clients: false,
        script: b => {
          if (b.fieldId === (win ? 'b1' : 'b2')) {
            // Either a lethal hit on step 1, or 2/3 of the pool per step.
            return { bossDps: win || sameStep ? 1e9 : b.sharedBoss.maxHp * 20 };
          }
          return { lpLossEvents: [{ at: !win || sameStep ? 0.01 : 0.05, amount: 1000 }] };
        },
      });
      const m = h.m;
      m._planBossWaves();
      if (clientCombat) for (const p of m.order) m.onDisconnect(p.playerId);
      m.startFinalAssault(false);
      const end = h.runToEnd();
      assert.equal(end.victory, win);
      assert.equal(m._finalEnding, win ? 'cleared' : 'forced');
      assert.equal(m.teamLp, win ? m.bossRoundOpeningLp : 0);
      assert.equal(m.bossPool.hp, win ? 0 : m.bossPool.maxHp);
      assert.equal(m.fields.length, 2);
      assert.ok(m.fields.every(f => f.battle.tickCount === 1));
      assert.equal(h.endedCount, 1);
      assert.equal(m.errorCount, 0);
    });
  }
}

for (const scenario of ['disconnected', 'mixed', 'AI only', 'reconnect', 'hidden', 'disabled']) {
  test(`boss replay: ${scenario} keeps one record per field only when enabled`, t => {
    const config = getReplayConfig();
    t.after(() => setReplayConfig(config));
    setReplayConfig({ enabled: scenario !== 'disabled' });
    const h = prep(t, {
      clientCombat: true, instant: false,
      ...(scenario === 'AI only' ? { humans: 1, bots: 2 } : {}),
      script: () => ({ bossDps: 1e9 }),
    });
    const m = h.m;
    const hidden = scenario === 'hidden';
    if (hidden) {
      m._openTeamLp();
      m.round = m.gd.hiddenRound;
      m.hiddenReached = true;
    }
    if (scenario === 'AI only') h.ps('p_0').eliminate(m.round);
    m._planBossWaves();
    if (scenario !== 'AI only') {
      const absent = scenario === 'mixed' ? m.bossPairs[0] : m.order.map(p => p.playerId);
      for (const id of absent) m.onDisconnect(id);
    }
    m.startFinalAssault(hidden);
    if (scenario === 'reconnect') {
      m.onReconnect('p_0');
      assert.equal(h.lastTo('p_0', 'b.start').authoritative, false);
    }
    const fields = m.fields;
    assert.equal(fields.length, scenario === 'AI only' ? 1 : 2);
    assert.equal(fields.filter(f => f.mode === 'client').length, scenario === 'mixed' ? 1 : 0);
    const end = h.runToEnd();
    assert.equal(hidden ? end.hiddenCleared : end.victory, true);
    assert.equal(m.errorCount, 0);
    const record = replayRecord(m, {});
    if (scenario === 'disabled') {
      assert.equal(record, null);
      return;
    }
    const entries = record.rounds.flatMap(r => r.fields);
    assert.equal(entries.length, fields.length);
    assert.equal(new Set(entries.map(e => e.battleId)).size, fields.length);
    for (const f of fields) {
      const e = entries.find(row => row.battleId === f.battleId);
      assert.equal(e.spec.battleId, f.battleId);
      assert.equal(e.kind, hidden ? 'hidden' : 'boss');
      assert.deepEqual(e.lineup.map(p => p.playerId), f.players);
      assert.equal(e.source, 'boss-credited');
      assert.equal(e.reason, 'shared-boss');
      assert.equal(e.playable, false);
      assert.ok(f.done && f.result);
      assert.deepEqual(e.result, JSON.parse(JSON.stringify(f.result)));
      assert.deepEqual(e.digest, resultDigest(e.result));
    }
  });
}
