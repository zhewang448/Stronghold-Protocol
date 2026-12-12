import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeMatch, DATA } from '../match/harness.js';
import { rewindToPrep } from '../../server/match/rewind.js';
import { getReplayConfig, setReplayConfig, truncateReplay } from '../../server/match/replay.js';
import * as spec from '../../server/sim/spec.js';
import { DataSource } from '../../server/sim/simdata.js';
import { createReplayRecorder, serializeReplayFile, parseReplayInput, sanitizeReplayPackage } from '../../public/js/battle/replayStore.js';
import { createReplayPlayer } from '../../public/js/battle/replayPlayer.js';
import { InPageSimHost } from '../../public/js/battle/simHost.js';
import { sampleReplay } from '../helpers/replayFixture.js';

function capture(getPublic) {
  const events = {};
  const rec = createReplayRecorder({ on(name, fn) { events[name] = fn; } },
    { getState: () => ({ pub: getPublic(), myId: 'p_0', room: { code: 'TEST' } }) });
  return { rec, start: events['replay:start'], end: events['replay:end'], finish: events['replay:finish'] };
}

test('expanded room recordings survive settlement, export, import and playback with per-field limits intact', async () => {
  const ds = new DataSource(DATA, null);
  for (const humans of [16, 17, 20]) {
    const h = makeMatch({ humans, clientCombat: true, clients: false, seed: 77 }).start().toPrep();
    const { rec, start, finish } = capture(() => h.m.publicView());
    const player = createReplayPlayer({
      createHost: () => new InPageSimHost({ loadSim: async () => ({ spec, ds }) }),
      resolveContent: async () => ({ cs: 'vanilla', data: DATA }),
    });
    try {
      h.m.endPrep();
      const msg = h.lastTo('p_0', 'b.start');
      start(msg);
      const battle = spec.createBattleFromSpec(msg.spec, ds, { quiet: true });
      battle.start();
      while (!battle.finished && battle.tickCount < 9000) battle.step();
      assert.ok(battle.finished);
      finish({ battleId: msg.battleId, result: spec.compactResult(battle.result()) });
      h.m.finish({ victory: false, reason: 'probe' });
      const pkg = await parseReplayInput(serializeReplayFile(rec.finalize(h.ended)));
      assert.equal(pkg.players.length, humans);
      assert.equal(pkg.players.at(-1).name, 'P' + humans);
      await player.loadBattle(pkg.battles[0], { autoPlay: false });
      assert.ok((await player.runToEnd()).verification.ok);
      assert.throws(() => sanitizeReplayPackage({ ...pkg, players: Array(21).fill(pkg.players[0]) }), /too many players/);
      const b = pkg.battles[0];
      assert.throws(() => sanitizeReplayPackage({ ...pkg, battles: [{ ...b, players: Array(9).fill(b.players[0]) }] }),
        /too many battle players/);
    } finally { player.dispose(); rec.dispose(); h.m.dispose(); }
  }
});

test('same-round rewind drops own and watched recordings even without host recording or a PREP message', t => {
  const config = getReplayConfig();
  t.after(() => setReplayConfig(config));
  for (const enabled of [false, true]) {
    setReplayConfig({ enabled });
    const h = makeMatch({ humans: 2, seed: 77, clientCombat: true, clients: false }).start().toPrep();
    const { m } = h;
    const { rec, start, end } = capture(() => h.lastBc('m.public'));
    t.after(() => { rec.dispose(); m.dispose(); });
    assert.equal(m.publicView().replayCuts, undefined);
    m.endPrep();
    const old = h.lastTo('p_0', 'b.start');
    start(old);
    start(h.lastTo('p_1', 'b.start'));
    assert.equal(rec.battleCount, 2);
    assert.equal(rewindToPrep(m, 1).ok, true);
    assert.deepEqual(m.publicView().replayCuts, [[1, 2]]);
    m.endPrep();
    m.flush(true);
    assert.deepEqual(h.lastBc('m.public').replayCuts, [[1, 2]]);
    const fresh = h.lastTo('p_0', 'b.start');
    start(fresh);
    start(fresh);
    start(old);
    end({ battleId: old.battleId, tick: 3, reason: 'forced' });
    assert.equal(rec.battleCount, 1);
    if (enabled) assert.deepEqual(m.replay.rounds.flatMap(r => r.fields).filter(f => f.fieldId === fresh.fieldId)
      .map(f => f.battleId), [fresh.battleId]);
    m.finish({ victory: false, reason: 'probe' });
    const pkg = rec.finalize(h.ended);
    assert.deepEqual(pkg.battles.map(b => b.battleId), [fresh.battleId]);
    assert.deepEqual(pkg.battles[0].inputs, []);
  }
});

test('round 6 back to 3 and repeated rewinds preserve earlier rounds and distinct waves of the same field', () => {
  const m = { _battleSeq: 0 };
  const { rec, start } = capture(() => m);
  const base = sampleReplay().battles[0];
  const wave = (round, seq = ++m._battleSeq) => start({ ...base, battleId: 'room.' + round + '.' + seq + '.u',
    kind: 'unite', spec: { ...base.spec, round } });
  for (let r = 1; r <= 6; r++) wave(r);
  truncateReplay(m, 3);
  rec.applyRewind(m.replayCuts);
  assert.equal(rec.battleCount, 2);
  wave(3); wave(3); wave(4); wave(5);
  truncateReplay(m, 5);
  truncateReplay(m, 4);
  assert.deepEqual(m.replayCuts, [[3, 6], [4, 10]]);
  wave(3, 3);
  wave(4);
  truncateReplay(m, 4); // Disconnected through settlement, no further starts.
  assert.deepEqual(rec.finalize({}).battles.map(b => b.battleId),
    ['room.1.1.u', 'room.2.2.u', 'room.3.7.u', 'room.3.8.u']);
});
