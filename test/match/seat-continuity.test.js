import { test } from 'node:test';
import assert from 'node:assert/strict';
import { capturePrep, rewindToPrep } from '../../server/match/rewind.js';
import { collectViolations } from '../../server/match/invariants.js';
import { validateC2S } from '../../shared/protocol.js';
import { give, makeMatch } from './harness.js';

test('disposing a match during grouped drafts clears its timers and leaves the injected clock usable', () => {
  const h = makeMatch({ humans: 8, fake: true }).start();
  h.runToPhase('BAND_DRAFT');
  const { m, sched } = h;
  assert.ok(m.draft.groups.every(g => g.timer));
  let fired = false;
  sched.setTimeout(() => { fired = true; }, 1);
  m.dispose();
  assert.equal(sched.pending(), 1);
  sched.advance(1);
  assert.ok(fired);
});

for (const humans of [6, 8, 20]) {
  for (const leaveLast of [true, false]) test(`${humans} seats: empty draft group ${leaveLast ? 'last' : 'first'} settles once`, t => {
    const h = makeMatch({ humans, seed: 77, fake: true }).start();
    const { m, sched } = h;
    t.after(() => m.dispose());
    for (const ps of m.order) m.handle(ps.playerId, { t: 'g.infoReady' });
    h.runToPhase('BAND_DRAFT');
    const [group, ...others] = m.draft.groups;
    const pick = () => {
      for (const g of others) {
        for (let i = 0; i < g.order.length; i++) {
          const id = m.draftTurn(g.playerIds[0]);
          assert.ok(m.handle(id, { t: 'g.band', bandId: m.defaultBand(id) }).ok);
        }
      }
    };
    const finish = t.mock.method(m, 'finishBandDraft');
    if (leaveLast) pick();
    const [current, ...rest] = group.order;
    for (const id of rest) m.onLeave(id);
    assert.equal(m.draftTurn(current), current);
    assert.equal(group.done, false);
    sched.advance(m.bandTurnMs() - 1);
    m.onLeave(current);
    if (!leaveLast) pick();
    sched.advance(2);
    assert.equal(m.phase, 'BATTLE_CHECK');
    assert.equal(finish.mock.callCount(), 1);
    assert.ok(m.draft.groups.every(g => g.done && !g.timer && !g.turnDeadline));
    h.runToPhase('PREP');
    assert.equal(m.errorCount, 0);
  });
}

for (const clientCombat of [false, true]) for (const independentPools of [false, true]) {
  test(`rewind preserves exits and resumable disconnects (client=${clientCombat}, independent=${independentPools})`, t => {
    const h = makeMatch({ humans: 3, fake: true, clients: false, clientCombat, independentPools, seed: 77 }).start().toPrep();
    const { m } = h;
    t.after(() => m.dispose());
    const gone = h.ps('p_1');
    const id = [...gone.pool.entries.keys()][0];
    const stock = gone.pool.left(id);
    give(m, gone, id);
    assert.equal(gone.pool.left(id), stock - 1);
    m.prepSnapshots.set(1, capturePrep(m));
    m.onLeave(gone.playerId);
    m.onDisconnect('p_2');
    for (let i = 0; i < 2; i++) {
      assert.deepEqual(rewindToPrep(m, 1), { ok: true, round: 1 });
      h.sched.advance(1000);
      assert.equal(gone.left, true);
      assert.equal(gone.alive, false);
      assert.equal(gone.lp, 0);
      assert.equal(gone.funds, 0);
      assert.equal(gone.pool.left(id), stock);
      assert.equal(h.ps('p_2').connected, false);
      assert.deepEqual(m.alivePlayers().map(p => p.playerId), ['p_0', 'p_2']);
      h.invariants();
    }
    gone.alive = true;
    assert.ok(collectViolations(m).some(s => s.includes('departed player')));
    gone.alive = false;
    m.onReconnect('p_2');
    assert.ok(h.ps('p_2').connected);
    m.endPrep();
    assert.deepEqual(m.fields.flatMap(f => f.players), ['p_0', 'p_2']);
    assert.equal(m.errorCount, 0);
  });
}

test('rewinding a boss prep replans the pairs without the departed seat', t => {
  const h = makeMatch({ humans: 4, fake: true, seed: 77 }).start().toPrep();
  const { m } = h;
  t.after(() => m.dispose());
  m.round = m.gd.bossRound;
  m._planBossWaves();
  m.enterPrep();
  m.onLeave('p_1');
  const expected = structuredClone(m.bossPairs);
  assert.ok(rewindToPrep(m, m.round).ok);
  assert.deepEqual(m.bossWaves.map(w => w.players), expected);
  assert.deepEqual(m.bossPairs.flat().sort(), ['p_0', 'p_2', 'p_3']);
  m.startFinalAssault(false);
  assert.deepEqual(m.fields.map(f => f.players), expected);
  assert.equal(m.errorCount, 0);
});

test('an inherited seat stays ineligible through same-round, earlier and repeated rewinds', t => {
  const h = makeMatch({ humans: 1, bots: 1, seed: 77, fake: true,
    script: b => b.kind === 'boss' || b.kind === 'hidden' ? { bossDps: 1e9 } : {} }).start().toPrep(2);
  const { m } = h;
  t.after(() => m.dispose());
  assert.ok(m.acceptAiHandover('ai_0', 'Guest').ok);
  for (const round of [2, 1, 1]) {
    assert.ok(rewindToPrep(m, round).ok);
    const row = m.publicView().players.find(p => p.playerId === 'ai_0');
    assert.equal(row.name, 'Guest');
    assert.equal(row.aiTakeoverRound, round);
    assert.equal(h.ps('ai_0').privateView().aiTakeoverRound, round);
    assert.equal(m.prepSnapshots.get(round).data.players.ai_0.aiTakeoverRound, round);
  }
  assert.ok(h.drive(() => !!h.ended));
  const guest = h.ended.players.find(p => p.playerId === 'ai_0');
  assert.deepEqual([guest.aiTakeoverRound, guest.trophies, guest.reward, guest.title], [1, 0, 0, null]);
  assert.ok(h.ended.players.find(p => p.playerId === 'p_0').reward > 0);
  assert.equal(m.errorCount, 0);
});

test('only the first takeover that turns solo prep into multiplayer starts a full timed prep', t => {
  const h = makeMatch({ humans: 1, bots: 2, seed: 77, fake: true }).start().toPrep();
  const { m, sched } = h;
  t.after(() => m.dispose());
  m.prepOverride = { mode: 'fixed', seconds: 35 };
  sched.advance(500);
  assert.ok(m.acceptAiHandover('p_0', 'Guest').error);
  assert.equal(m.deadline, 0);
  const end = sched.now() + 35000;
  assert.ok(m.acceptAiHandover('ai_0', 'Guest').ok);
  assert.equal(m.deadline, end);
  sched.advance(200);
  assert.equal(h.lastBc('m.public').deadline, end);
  assert.ok(m.acceptAiHandover('ai_1', 'Guest2').ok);
  assert.equal(m.deadline, end);
  assert.ok(m.handle('p_0', { t: 'g.ready', ready: true }).ok);
  sched.advance(end - sched.now() - 1);
  assert.equal(m.phase, 'PREP');
  sched.advance(1);
  assert.notEqual(m.phase, 'PREP');
  assert.equal(m.errorCount, 0);
});

for (const held of [false, true]) test(`AI takeover honors ${held ? 'disabled test timers' : 'untimed rooms'}`, t => {
  const h = makeMatch({ humans: 1, bots: 1, seed: 77, fake: true, test: held }).start().toPrep();
  const { m } = h;
  t.after(() => m.dispose());
  if (held) m.testTimers = false;
  else m.prepOverride = { mode: 'untimed' };
  assert.ok(m.acceptAiHandover('ai_0', 'Guest').ok);
  h.sched.advance(180000);
  assert.equal(m.phase, 'PREP');
  assert.equal(m.deadline, 0);
  assert.equal(!!m._testHeld, held);
  assert.equal(m.errorCount, 0);
});

for (const clientCombat of [false, true]) test(`reopened votes and rescues reject stale requests (client=${clientCombat})`, t => {
  const h = makeMatch({ humans: 6, seed: 77, fake: true, clientCombat, speedVoteEnabled: true, rescueEnabled: true,
    script: b => b.kind === 'normal' ? { leaks: { p_0: 1 } } : { survivors: { p_0: 1 } } });
  const { m } = h;
  t.after(() => m.dispose());
  for (const p of m.order) p.lp = 20;
  h.ps('p_0').lp = 1;
  m.startRound(1);
  h.runToPhase('PREP');
  const { matchId } = m.publicView();
  assert.ok(m.handle('p_2', { t: 'g.speedVote', matchId, on: true }).ok);
  let oldVote, oldRescue;
  for (let i = 0; i < 2; i++) {
    if (i) {
      assert.ok(rewindToPrep(m, 1).ok);
      assert.equal(m.publicView().matchId, matchId);
      assert.deepEqual(m.speedVoteView().voters, ['p_2']);
      assert.equal(m.handle('p_4', oldVote).error, 'WRONG_PHASE');
      assert.equal(m.handle('p_1', oldRescue).error, 'WRONG_PHASE');
    }
    m.endPrep();
    h.runToPhase('UNITE');
    const vote = { t: 'g.uniteSkipVote', voteId: m.publicView().unite.skipVote.id };
    assert.equal(validateC2S(vote), null);
    assert.ok(validateC2S({ t: vote.t }));
    for (const id of ['p_1', 'p_2', 'p_3']) assert.ok(m.handle(id, vote).ok);
    if (i) assert.equal(m.handle('p_4', oldVote).error, 'WRONG_PHASE');
    assert.equal(m.handle('p_4', { t: vote.t }).error, 'WRONG_PHASE');
    assert.equal(m.uniteSkipVoteView().passed, false);
    assert.ok(m.handle('p_4', vote).ok);
    assert.equal(m.uniteSkipVoteView().passed, true);
    h.runToPhase('SETTLE');
    const rescue = { t: 'g.rescue', matchId, playerId: 'p_0', round: 1, windowId: m.publicView().rescue.id };
    assert.equal(validateC2S(rescue), null);
    const missing = { ...rescue, windowId: undefined };
    assert.ok(validateC2S(missing));
    assert.equal(m.handle('p_1', missing).error, 'WRONG_PHASE');
    if (i) assert.equal(m.handle('p_1', oldRescue).error, 'WRONG_PHASE');
    assert.equal(h.ps('p_1').lp, 20);
    assert.ok(m.handle('p_1', rescue).ok);
    assert.equal(m.handle('p_1', rescue).error, 'BAD_TARGET');
    assert.equal(h.ps('p_1').lp, 10);
    oldVote = vote;
    oldRescue = rescue;
  }
  h.runToPhase('PREP', 2);
  assert.equal(m.handle('p_1', oldRescue).error, 'WRONG_PHASE');
  assert.equal(m.errorCount, 0);
});

for (const clientCombat of [false, true]) test(`a ballot never carries into the next wave or round (client=${clientCombat})`, t => {
  const h = makeMatch({ humans: 10, seed: 77, fake: true, clientCombat,
    script: b => b.kind === 'normal' ? { leaks: { p_0: 1 } } : { survivors: { p_0: 1 } } }).start().toPrep();
  const { m } = h;
  t.after(() => m.dispose());
  m.endPrep();
  h.runToPhase('UNITE');
  const first = { t: 'g.uniteSkipVote', voteId: m.uniteSkipVoteView().id };
  assert.ok(m.handle('p_1', first).ok);
  assert.ok(h.run(() => m.unitePlan?.round === 2));
  assert.equal(m.handle('p_1', first).error, 'WRONG_PHASE');
  assert.deepEqual(m.uniteSkipVoteView().voters, []);
  assert.ok(m.handle('p_1', { ...first, voteId: m.uniteSkipVoteView().id }).ok);
  h.toPrep(2);
  m.endPrep();
  h.runToPhase('UNITE');
  assert.equal(m.handle('p_1', first).error, 'WRONG_PHASE');
  assert.deepEqual(m.uniteSkipVoteView().voters, []);
  assert.equal(m.errorCount, 0);
});
