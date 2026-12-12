import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chessRec, makeBattle } from './helpers/battleHarness.js';
import { traceBattle } from '../public/js/training/timeline.js';

function trace(h) {
  const result = traceBattle({ spec: {}, cap: 1 }, { spec: { createBattleFromSpec: () => h.b } });
  const { id } = h.unit(1);
  const events = result.events.filter(e => e.id === id);
  return { events, kinds: events.map(e => e.kind), active: result.tracks.find(r => r.id === id).active };
}

function onDeploy(kind, duration = 0) {
  const skill = { kind, duration, activateOnDeploy: true, spCost: 0, trigger: 'NEVER' };
  return makeBattle({
    defs: { chess: { demo: chessRec({ id: 'demo' }) } },
    kits: { demo: () => ({ skill }) },
    units: [{ uid: 1, chessId: 'demo', row: 10, col: 5 }],
  });
}

test('timeline: Swire the Elegant Wit S2 stays active after its deployment animation', () => {
  const h = makeBattle({
    units: [{ uid: 1, chessId: 'chess_char_3_04_a', skillIndex: 1, potential: 1, row: 10, col: 5 }],
  });
  const { events, kinds, active } = trace(h);
  assert.deepEqual(kinds, ['start', 'clipEnd']);
  assert.equal(events[0].at, 0);
  assert.equal(Math.round(events[1].at * 30), 16);
  assert.equal(h.unit(1).skill.active, true);
  assert.equal(active, 31);
});

test('timeline: a timed skill expires on the same frame as its last active interval', () => {
  const { events, kinds, active } = trace(onDeploy('duration', 0.5));
  assert.deepEqual(kinds, ['start', 'end']);
  assert.equal(events[1].at, 0.5);
  assert.equal(active, 15);
});

test('timeline: retreat interrupts a sustained skill once, including passives without a clip', () => {
  for (const kind of ['duration', 'passive']) {
    const h = onDeploy(kind, 2);
    h.b.after(0.3, () => h.b.retreat(h.unit(1)));
    const { events, kinds } = trace(h);
    assert.deepEqual(kinds, ['start', 'interrupt', 'down']);
    assert.equal(events[1].at, events[2].at);
  }
});

test('timeline: instant and charge casts produce one event even within a single frame', () => {
  for (const kind of ['instant', 'charges']) {
    const { events, kinds, active } = trace(onDeploy(kind));
    assert.deepEqual(kinds, ['cast']);
    assert.equal(events[0].at, 0);
    assert.equal(active, 0);
  }
});
