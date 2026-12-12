import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildRecord, compactRecord } from '../../public/js/ui/stats.js';
import { normalizeResult } from '../../public/js/ui/gameLogic/result.js';
import { creditedResult } from '../../public/js/screens/result.js';
import { levelProgress, settlementCredit } from '../../public/js/screens/settle.js';

const { rewards } = JSON.parse(readFileSync(new URL('../../data/config.json', import.meta.url), 'utf8'));
const noon = new Date(2026, 11, 12, 12).getTime();

// The AI seat is second, so only the record's selfId (not the first human) determines its eligibility.
function settle(records, seed, { myId = 'original', rules = {}, content = null } = {}) {
  const res = {
    seed, modeId: 'mode_multi_normal', roundsPassed: 13, ...rules,
    players: [
      { playerId: 'original', seat: 0, roundsPassed: 13, reward: 320, trophies: 3 },
      { playerId: 'guest', seat: 1, roundsPassed: 13, aiTakeoverRound: 1, reward: 0, trophies: 0 },
    ],
  };
  const self = normalizeResult(res, {}).players.find(p => p.playerId === myId);
  const at = noon + seed;
  const record = buildRecord(res, { myId, now: at, content });
  records.push(record);
  const current = levelProgress(records, { id: record.id, at, rewards, gain: self.reward, rounds: self.roundsPassed,
    trophies: self.trophies, counted: settlementCredit(res, {}, self, content) });
  const next = levelProgress(records.map(compactRecord), { at: at + 1, counted: false, rewards });
  assert.deepEqual([next.before, next.trophies, next.daily.today], [current.after, current.trophies, current.daily.today]);
  return current;
}

test('inherited seats earn no daily progress, including on two same-day settlements and historical recalculation', () => {
  const records = [];
  for (const seed of [22, 77]) {
    const p = settle(records, seed, { myId: 'guest' });
    assert.deepEqual([p.counted, p.gain, p.before, p.after, p.bonus, p.trophies, p.daily.today], [false, 0, 0, 0, 0, 0, 0]);
  }
  assert.notEqual(records[0].id, records[1].id);
});

test('only the original player earns points and the daily bonus, even with an inherited match in between', () => {
  const records = [];
  const first = settle(records, 1);
  assert.deepEqual([first.after, first.daily.today, first.trophies], [320, 160, 3]);
  const guest = settle(records, 2, { myId: 'guest' });
  assert.deepEqual([guest.after, guest.daily.today, guest.trophies, guest.bonus], [320, 160, 3, 0]);
  const last = settle(records, 3);
  assert.deepEqual([last.before, last.bonus, last.after, last.trophies], [320, 300, 940, 6]);
});

test('current room rules and saved records agree on credit, including gameplay and cosmetic plugins', () => {
  const cs = 'a'.repeat(64);
  for (const options of [
    ...[{ allowDuplicateBands: true }, { enemyHpMultiplier: 0.5 }, { enemyHpMultiplier: 2 },
      { rescueEnabled: true }, { manualPools: true }, { independentPools: true }].map(rules => ({ rules })),
    { content: { vanilla: false, cs, plugins: ['demo@1'] } },
  ]) {
    const p = settle([], 1, options);
    assert.deepEqual([p.counted, p.after, p.trophies, p.daily.today], [false, 0, 0, 0], JSON.stringify(options));
  }
  const p = settle([], 1, { rules: { enemyHpMultiplier: 1 }, content: { vanilla: true, cs } });
  assert.deepEqual([p.counted, p.after, p.trophies, p.daily.today], [true, 320, 3, 160]);
});

test('explicit result rules win and only missing fields fall back to public state', () => {
  const self = { playerId: 'me' };
  const pub = { allowDuplicateBands: true, enemyHpMultiplier: 2 };
  assert.equal(settlementCredit({}, pub, self), false);
  assert.equal(settlementCredit({ allowDuplicateBands: false }, pub, self), false);
  assert.equal(settlementCredit({ allowDuplicateBands: false, enemyHpMultiplier: 1 }, pub, self), true);
  assert.equal(settlementCredit({ test: true }, {}, self), false);
  assert.equal(settlementCredit({}, {}, null), false);
});

test('detailed reports show only credited awards and leave the raw report intact', () => {
  const res = { players: [{ playerId: 'original', trophies: 3, reward: 320 },
    { playerId: 'guest', aiTakeoverRound: 2, trophies: 3, reward: 320 }] };
  const gains = content => creditedResult(res, {}, content).players.map(p => [p.trophies, p.reward]);
  assert.deepEqual(gains(null), [[3, 320], [0, 0]]);
  assert.deepEqual(gains({ cs: 'a'.repeat(64), plugins: ['demo@1'] }), [[0, 0], [0, 0]]);
  assert.deepEqual(res.players.map(p => [p.trophies, p.reward]), [[3, 320], [3, 320]]);
});
