import { test } from 'node:test';
import assert from 'node:assert/strict';
import { trialSeed, trialResult, summarizeTrials } from '../../public/js/training/batch.js';
import { fromRecording, canReplan, replayBuild, withinInventory } from '../../public/js/training/replan.js';
import { coverage } from '../../public/js/ui/coverage.js';
import { wishArrivals, wishMatches } from '../../public/js/ui/wishlist.js';

test('a normal single-field recording can be moved without changing the original spec or its effects', () => {
  const options = { version: 'act2autochess', cs: 'a'.repeat(64) };
  const spec = { kind: 'normal', modeId: 'mode_single_normal', stageId: 'act2autochess_m01',
    seed: 7, round: 3, timeLimit: 110, players: [{ playerId: 'p', units: [{ uid: 1, kind: 'chess',
      chessId: 'chess_char_3_01_a', items: [], row: 10, col: 5, dir: 'RIGHT' }], bonds: {} }], spawns: [] };
  const recording = fromRecording({ ...options, spec }, options);
  const doc = structuredClone(recording.doc);
  doc.plans.B[0].units[0].dir = 'LEFT';
  assert.ok(withinInventory(doc.plans.A[0].units, doc.plans.B[0].units));
  const built = { spec: { players: [{}] } };
  const a = replayBuild(built, recording, doc, 'A'), b = replayBuild(built, recording, doc, 'B');
  assert.deepEqual(a.spec, recording.spec);
  assert.equal(a.spec.players[0].units[0].dir, 'RIGHT');
  assert.equal(b.spec.players[0].units[0].dir, 'LEFT');
  assert.equal(b.spec.players[0].playerId, 'p');
  assert.equal(b.spec.seed, spec.seed);
  const changed = structuredClone(recording.doc);
  changed.plans.B[0].bonds = { example: { layers: 4 } };
  built.spec.players[0].bonds = changed.plans.B[0].bonds;
  assert.deepEqual(replayBuild(built, recording, changed, 'B').spec.players[0].bonds, changed.plans.B[0].bonds);
  assert.deepEqual(recording.spec.players[0].bonds, {});
  assert.equal(canReplan({ kind: 'normal', spec, inputs: [{ t: 'pool' }] }), false);
  assert.equal(canReplan({ kind: 'normal', spec: { ...spec, players: [...spec.players, ...spec.players] } }), false);
  assert.equal(canReplan({ kind: 'boss', spec }), false);
  assert.throws(() => fromRecording({ ...options, spec, cs: 'bad' }, options), /TRAINING_VERSION/);
});

test('locked inventory permits redistributing items but rejects duplicates, edits and extra units', () => {
  const source = [{ uid: 1, items: ['a', 'b'] }, { uid: 2, items: ['a'] }];
  const moved = [{ uid: 1, items: ['a'], row: 12 }, { uid: 2, items: ['b', 'a'], dir: 'UP' }];
  assert.ok(withinInventory(source, moved));
  assert.ok(!withinInventory(source, [...moved, { uid: 3 }]));
  assert.ok(!withinInventory(source, [{ ...moved[0], potential: 6 }, moved[1]]));
  moved[0].items.push('a');
  assert.ok(!withinInventory(source, moved));
});

test('paired trial summaries use repeatable distinct seeds, count unsuccessful timeouts, and retain example seeds', () => {
  const seeds = Array.from({ length: 100 }, (_, i) => trialSeed(0xffffffff, i));
  assert.equal(new Set(seeds).size, 100);
  assert.equal(seeds[0], 0xffffffff);
  assert.ok(seeds.every((s, i) => s === trialSeed(seeds[0], i) && s > 0 && s <= 0xffffffff));
  const run = opts => trialResult({ damage: 300, reason: 'cleared', leaks: 0, deaths: 0, seconds: 10, rows: [], ...opts });
  const rows = [
    { seed: seeds[0], A: run(), B: run({ reason: 'timeout' }) },
    { seed: seeds[1], A: run({ deaths: 1 }), B: run({ seconds: 5 }) },
    { seed: seeds[2], A: run({ leaks: 4, damage: 90 }), B: run({ targetHpLeft: 2 }) },
  ];
  const a = summarizeTrials(rows, 'A');
  assert.equal(a.passed, 2);
  assert.deepEqual(a.distribution, [2, 0, 0, 1]);
  assert.equal(a.damage, 230);
  assert.equal(a.best, a.edge);
  assert.equal(a.leak.seed, rows[2].seed);
  assert.equal(a.worst, rows[2]);
  assert.equal(summarizeTrials(rows, 'A', { noDeaths: true }).passed, 1);
  assert.equal(summarizeTrials(rows, 'A', { limit: 8 }).passed, 0);
  assert.equal(summarizeTrials(rows, 'B').passed, 1);
  assert.equal(summarizeTrials([], 'B'), null);
});

test('coverage rotates, de-duplicates a unit, and separates healing, block and skill ranges', () => {
  const rec = { name: 'A', dmgType: 'phys', canHitFly: true, rangeGrid: [[0, 0], [0, 1], [0, 1]],
    skill: { rangeGrid: [[0, 2]] }, stats: { blockCnt: 3 } };
  const units = [{ row: 9, col: 6, dir: 'LEFT', rec },
    { row: 9, col: 5, dir: 'RIGHT', rec: { name: 'B', dmgType: 'heal', rangeGrid: [[0, 1]] } }];
  const map = mode => coverage(units, mode, u => u.rec);
  assert.deepEqual(map('all').get('9,5'), { n: 1, names: ['A'] });
  assert.deepEqual(map('heal').get('9,6').names, ['B']);
  assert.equal(map('block').get('9,6').n, 3);
  assert.equal(map('skill').get('9,4').n, 1);
  assert.equal(map('air').size, 2);
  assert.equal(map('arts').size, 0);
});

test('wishlist distinguishes rerolls from toggling a star, buying a copy and changing unrelated slots', () => {
  const hit = { index: 0, kind: 'chess', id: 'a', left: 2 };
  const row = { key: 'match', seq: 1, ids: ['chess/a', 'item/b'] };
  assert.deepEqual(wishArrivals(row, row, [hit]), []);
  assert.deepEqual(wishArrivals(row, { ...row, ids: ['chess/a', null] }, [hit]), []);
  assert.deepEqual(wishArrivals(row, { ...row, seq: 2 }, [hit]), [hit]);
  assert.deepEqual(wishArrivals({ ...row, ids: ['chess/c'] }, row, [hit]), [hit]);
});

test('wishlist accounts for hand, field and temporary copies, and skips sold or already promoted operators', () => {
  const chess = { kind: 'chess', id: 'x' }, item = { kind: 'item', id: 'x' };
  const priv = { board: [chess], hand: [], temp: [chess], shop: { slots: [chess, null, { ...chess, sold: true }, item] } };
  const lookup = id => ({ baseId: 'x', isGolden: id === 'gold', upgradeNum: 3 });
  assert.deepEqual(wishMatches(priv, ['chess/x'], lookup), [{ index: 0, kind: 'chess', id: 'x', left: 1 }]);
  priv.hand.push({ ...chess, id: 'gold' });
  assert.deepEqual(wishMatches(priv, ['chess/x', 'item/x'], lookup), [{ index: 3, kind: 'item', id: 'x', left: null }]);
  assert.deepEqual(wishMatches(null, ['chess/x'], lookup), []);
});
