import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { readStudioData } from '../../server/studio/gameData.js';
import { buildTraining } from '../../server/training.js';
import { buildDeployMap } from '../../server/match/board.js';
import { DataSource } from '../../server/sim/simdata.js';
import { versionById } from '../../shared/versions.js';
import { attackRangeGrid } from '../../shared/loadoutRecord.js';
import { canReplan, fromRecording, replayBuild } from '../../public/js/training/replan.js';
import { trainingCapacity, equipTrainingItem } from '../../public/js/training/model.js';
import { rangeAt, trainingRecord, trainingRange } from '../../public/js/training/placement.js';
import { coverage } from '../../public/js/ui/coverage.js';

const cs = 'a'.repeat(64);
const modeId = 'mode_multi_normal';
const dataFor = version => readStudioData(path.resolve(import.meta.dirname, '../../data', versionById(version).dir));
const items = Array.from({ length: 7 }, (_, i) => `chess_item_1_0${i + 1}_e_a`);

function recording(version, unit) {
  const spec = { kind: 'normal', modeId, stageId: version.split('@')[0] + '_m01', seed: 7, round: 3, timeLimit: 110,
    players: [{ playerId: 'p', units: [{ uid: 1, kind: 'chess', items: [], row: 10, col: 5, dir: 'RIGHT', ...unit }], bonds: {} }],
    spawns: [] };
  assert.ok(canReplan({ kind: 'normal', spec }));
  return fromRecording({ version, cs, spec }, { version, cs });
}

test('Ironhide replays preserve 2, 3 and all 4/6 items on both plans, rejecting excess equipment per form', () => {
  const version = 'act3autochess@V3_1_1', raw = dataFor(version);
  const versions = { data: () => raw, available: () => true, isEnabled: () => true, csOf: () => cs };
  const stage = raw.stages.act3autochess_m01;
  const [row, col] = [...buildDeployMap(stage)].find(([, type]) => type === 'melee')[0].split(',').map(Number);
  for (const [chessId, capacity] of [['chess_char_5_22_a', 4], ['chess_char_5_22_b', 6], ['chess_char_1_01_a', 2]]) {
    assert.equal(trainingCapacity(raw, modeId, chessId), capacity);
    const load = n => recording(version, { chessId, row, col, items: items.slice(0, n) });
    for (const n of capacity === 2 ? [2] : [2, 3, capacity]) {
      const original = load(n), doc = structuredClone(original.doc);
      doc.plans.B[0].units[0].dir = 'LEFT';
      for (const side of ['A', 'B']) {
        assert.deepEqual(doc.plans[side][0].units[0].items, items.slice(0, n));
        const compiled = buildTraining(doc, side, versions);
        assert.deepEqual(compiled.spec.players[0].units[0].items, items.slice(0, n));
        const result = replayBuild(compiled, original, doc, side).spec.players[0].units[0];
        assert.deepEqual(result.items, items.slice(0, n));
        assert.equal(result.dir, side === 'A' ? 'RIGHT' : 'LEFT');
      }
    }
    if (capacity === 6) assert.throws(() => load(7), { path: 'unit.items', reason: 'array' });
    else assert.throws(() => buildTraining(load(capacity + 1).doc, 'B', versions),
      { params: { path: 'unit.items', reason: 'limit' } });
  }
});

test('automatic assignment fills free slots and requires a specific replacement at capacity', () => {
  const raw = { config: { economy: { equipPerChess: 2 }, modes: { custom: { economy: { equipPerChess: 3 } } } }, chess: { c: {} } };
  assert.equal(trainingCapacity(raw, modeId, 'c'), 2);
  assert.equal(trainingCapacity(raw, 'custom', 'c'), 3);
  for (const slots of [2, 4, 6]) {
    const unit = { items: [] };
    for (let i = 0; i < slots; i++) unit.items = equipTrainingItem(unit, items[i], slots);
    assert.deepEqual(unit.items, items.slice(0, slots));
    assert.equal(equipTrainingItem(unit, 'new', slots), null);
    assert.equal(equipTrainingItem(unit, 'new', slots, slots), null);
    assert.deepEqual(equipTrainingItem(unit, 'new', slots, 0), ['new', ...items.slice(1, slots)]);
    assert.deepEqual(unit.items, items.slice(0, slots));
  }
});

test('replanned stand-ins use the deployed body for names, facing and visible coverage on A and B', () => {
  const version = 'act2autochess', raw = dataFor(version), sim = new DataSource(raw, null);
  const lookup = u => trainingRecord(raw, u);
  const visible = (u, mode) => [...coverage([u], mode, lookup).keys()].filter(key => {
    const [r, c] = key.split(',').map(Number);
    return r >= 9 && r <= 12 && c >= 2 && c <= 10;
  }).length;
  for (const [chessId, names, counts] of [
    ['chess_char_3_04_a', ['琳琅诗怀雅', '预备干员-医疗'], [[2, 0, 0], [0, 0, 12]]],
    ['chess_char_4_02_a', ['莫斯提马', 'Stormeye'], [[0, 9, 0], [12, 0, 0]]],
  ]) {
    for (const standIn of [false, true]) {
      const { doc } = recording(version, { chessId, standIn });
      for (const side of ['A', 'B']) {
        const u = doc.plans[side][0].units[0];
        const expected = sim.getChess(chessId, u).raw;
        assert.equal(lookup(u).charId, expected.charId);
        assert.equal(lookup(u).name, names[Number(standIn)]);
        assert.deepEqual(['phys', 'arts', 'heal'].map(mode => visible(u, mode)), counts[Number(standIn)]);
        assert.deepEqual(trainingRange(raw.chess[chessId], u, raw.backups), attackRangeGrid(expected));
        for (const dir of ['RIGHT', 'LEFT']) {
          const turned = { ...u, dir };
          const keys = rangeAt(raw.chess[chessId], turned, raw.backups).map(tile => tile.join(','));
          const mode = names[Number(standIn)] === '预备干员-医疗' ? 'heal' : 'all';
          assert.deepEqual(new Set(keys), new Set(coverage([turned], mode, lookup).keys()));
        }
      }
    }
  }
});
