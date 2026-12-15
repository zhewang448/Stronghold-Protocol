import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rewindToPrep } from '../../server/match/rewind.js';
import { makeMatch, checkInvariants } from './harness.js';
import { validateC2S } from '../../shared/protocol.js';
import { wireOptions } from '../../server/match/host/proxy.js';
import { startServer } from '../../server/index.js';
import { TestClient } from '../helpers/wsClient.js';
import { buildRecord, isModdedRecord } from '../../public/js/ui/stats.js';
import { poolGroupSections } from '../../public/js/ui/gameLogic/groups.js';
import { popupStock } from '../../public/js/ui/watchBonds.js';

const poolOrder = [0, 4, 2, 3, 1, 5, 6, 7];

test('manual pools change chess and item stock only, including after a setup reroll', t => {
  const h = makeMatch({ humans: 1, bots: 7, poolOrder, fake: true }).start();
  const { m } = h;
  t.after(() => m.dispose());
  const check = () => {
    assert.equal(m.poolFor('p_0'), m.poolFor('ai_3'));
    assert.notEqual(m.poolFor('p_0'), m.poolFor('ai_0'));
    assert.equal(m.itemPoolFor('p_0'), m.itemPoolFor('ai_3'));
    assert.notEqual(m.itemPoolFor('p_0'), m.itemPoolFor('ai_0'));
    const pub = m.publicView();
    assert.deepEqual(m.draftGroups, pub.poolGroups, 'draft groups only need seat metadata');
    assert.deepEqual(pub.poolGroups[0].playerIds, ['p_0', 'ai_0', 'ai_1', 'ai_2']);
    assert.deepEqual(pub.stockGroups[0].playerIds, ['p_0', 'ai_3', 'ai_1', 'ai_2']);
    assert.deepEqual(poolGroupSections(pub).map(g => g.players.length), [4, 4]);
    const props = { pub, myId: 'p_0', priv: { playerId: 'p_0', shop: { chessStock: { x: 5 } } } };
    assert.equal(popupStock({ ...props, ownerId: 'ai_0' }), null);
    assert.equal(popupStock({ ...props, ownerId: 'ai_3' }).counts.x, 5);
  };
  check();
  assert.ok(m.requestSetupReroll('p_0', 0).ok);
  check();
  assert.ok(m.handle('p_0', { t: 'g.infoReady', setupRevision: m.setupRevision }).ok);
  h.toPrep();
  checkInvariants(m);
  check();
  assert.equal(rewindToPrep(m, 1).ok, true);
  check();
  m.finish({ victory: false, reason: 'test' });
  assert.equal(h.ended.manualPools, true);
  assert.ok(isModdedRecord(buildRecord(h.ended, { myId: 'p_0' })));
});

for (const clientCombat of [false, true]) test('unanimous speed locks at combat start, clientCombat=' + clientCombat, t => {
  const h = makeMatch({ humans: 2, bots: 1, fake: true, clientCombat, speedVoteEnabled: true }).start().toPrep();
  const { m } = h;
  t.after(() => m.dispose());
  const { matchId } = m.publicView();
  const vote = (player, on) => m.handle(player, { t: 'g.speedVote', matchId, on });
  assert.ok(m.handle('p_0', { t: 'g.speedVote', matchId: 'old', on: true }).error);
  assert.ok(vote('p_0', true).ok);
  assert.ok(vote('p_0', true).ok);
  assert.equal(m.speedVoteView().passed, false);
  m.onDisconnect('p_1');
  assert.equal(m.speedVoteView().passed, true);
  m.onReconnect('p_1');
  assert.equal(m.speedVoteView().passed, false);
  assert.ok(vote('p_1', true).ok);
  assert.equal(m.speedVoteView().passed, true);
  assert.equal(m.gameSpeed, 2);
  m.endPrep();
  assert.equal(m.gameSpeed, 4);
  if (clientCombat) assert.equal(h.lastTo('p_0', 'b.start').speed, 4);
  assert.ok(vote('p_1', false).ok);
  assert.ok(m.speedVoteView().active);
  assert.equal(m.gameSpeed, 4);
  h.toPrep(2);
  assert.deepEqual(m.speedVoteView().voters, ['p_0']);
  m.endPrep();
  assert.equal(m.gameSpeed, 2);
  assert.ok(vote('p_1', true).ok);
  h.toPrep(3);
  m.endPrep();
  assert.equal(m.gameSpeed, 4);
});

test('speed survives a withdrawal through Unite but returns to normal for both bosses', t => {
  const h = makeMatch({ humans: 3, fake: true, speedVoteEnabled: true, script: b => b.kind === 'normal' ? { leaks: { p_0: 3 } } : {} }).start().toPrep();
  const { m } = h;
  t.after(() => m.dispose());
  const { matchId } = m.publicView();
  for (const ps of m.humans()) assert.ok(m.handle(ps.playerId, { t: 'g.speedVote', matchId, on: true }).ok);
  m.endPrep();
  assert.ok(m.handle('p_0', { t: 'g.speedVote', matchId, on: false }).ok);
  h.runToPhase('UNITE');
  assert.equal(m.gameSpeed, 4);
  assert.equal(m.speedVoteView().active, true);
  assert.equal(m.speedVoteView().passed, false);
  assert.ok(m.handle('p_0', { t: 'g.speedVote', matchId, on: true }).ok);
  h.toPrep(m.gd.bossRound);
  assert.equal(m.speedVoteView(), null);
  m.endPrep();
  assert.equal(m.gameSpeed, 2);
  assert.equal(m.phase, 'FINAL_ASSAULT');
  const hidden = makeMatch({ humans: 2, fake: true, speedVoteEnabled: true }).start().toPrep().m;
  t.after(() => hidden.dispose());
  hidden.round = hidden.gd.hiddenRound;
  hidden.gameSpeed = 4;
  hidden.startFinalAssault(true);
  assert.equal(hidden.phase, 'HIDDEN_CORE');
  assert.equal(hidden.gameSpeed, 2);
});

test('co-op settings and personal likes over WebSocket, including a fresh connection and a new match', async t => {
  const srv = await startServer({ port: 0, host: '127.0.0.1', quiet: true, recovery: false, assetIndex: false,
    studio: false, heavyBurst: 100, rateBurst: 200 });
  const clients = [];
  t.after(async () => {
    await Promise.all(clients.map(c => c.terminate().catch(() => {})));
    await srv.close();
  });
  const connect = async (name, token) => {
    const c = await TestClient.connect('ws://127.0.0.1:' + srv.port + '/ws');
    clients.push(c);
    const welcome = await c.hello(name, token);
    return Object.assign(c, { id: welcome.playerId, token: welcome.token });
  };
  const ok = async (c, msg) => {
    const reply = await c.request(msg);
    assert.equal(reply.t, 'ok', JSON.stringify([msg, reply]));
  };
  const host = await connect('Host');
  let guest = await connect('Guest');
  await ok(host, { t: 'room.create', mode: 'coop', difficulty: 'NORMAL', capacity: 8 });
  const { code } = await host.waitFor('room.state');
  const room = srv.lobby.getRoom(code);
  await ok(guest, { t: 'room.join', code });
  const plan = { t: 'room.setPoolOrder', order: poolOrder };
  assert.ok(validateC2S({ ...plan, order: [0, 0, 2, 3, 4, 5] }));
  assert.ok(validateC2S({ t: 'g.speedVote', matchId: code, on: 'yes' }));
  assert.equal((await host.request(plan)).code, 'BAD_TARGET');
  for (let i = 0; i < 6; i++) await ok(host, { t: 'room.addBot' });
  assert.equal((await guest.request(plan)).code, 'NOT_HOST');
  await ok(host, plan);
  await ok(host, { t: 'room.removeBot', seat: 6 });
  assert.equal(room.poolOrder, null);
  await ok(host, { t: 'room.addBot' });
  await ok(host, plan);
  await ok(host, { t: 'room.setIndependentPools', on: true });
  assert.equal(room.poolOrder, null);
  await ok(host, { t: 'room.setIndependentPools', on: false });
  await ok(host, plan);
  await ok(guest, { t: 'room.ready', ready: true });
  await ok(host, { t: 'room.setSpeedVote', on: true });
  assert.equal(room.seats[1].ready, false);
  const play = async () => {
    await ok(guest, { t: 'room.ready', ready: true });
    await ok(host, { t: 'room.start' });
    assert.equal(room.match.speedVoteEnabled, true);
    assert.deepEqual(room.match.poolOrder, poolOrder);
    assert.deepEqual(wireOptions(room.match).poolOrder, poolOrder);
    assert.equal((await host.request(plan)).code, 'ROOM_STARTED');
    room.match.finish({ victory: false, reason: 'test' });
    return host.waitFor('room.likes');
  };
  const { matchId } = await play();
  const observer = await connect('Observer');
  await ok(observer, { t: 'room.spectate', code });
  assert.equal((await observer.request({ t: 'room.like', matchId, playerId: guest.id })).code, 'WRONG_PHASE');
  const like = { t: 'room.like', playerId: guest.id, matchId };
  for (const playerId of [host.id, room.seats[2].playerId]) {
    assert.equal((await host.request({ ...like, playerId })).code, 'BAD_TARGET');
  }
  await ok(host, like);
  await ok(host, like);
  const received = await guest.waitFor('room.likes', m => m.from === 'Host');
  assert.deepEqual(received.mine, []);
  assert.equal(received.totals[guest.id], 1);
  assert.deepEqual((await host.waitFor('room.likes', m => m.mine.length)).mine, [guest.id]);
  await ok(guest, { ...like, playerId: host.id });
  await guest.terminate();
  guest = await connect('Guest', guest.token);
  const replay = await guest.waitFor('room.likes');
  assert.deepEqual(replay.mine, [host.id]);
  assert.deepEqual(replay.totals, { [guest.id]: 1, [host.id]: 1 });
  assert.equal(replay.from, undefined);
  host.clearInbox();
  const next = await play();
  assert.notEqual(matchId, next.matchId);
  assert.deepEqual(next.totals, {});
  assert.equal((await host.request(like)).code, 'WRONG_PHASE');
  await ok(guest, { t: 'room.leave' });
  await ok(guest, { t: 'room.join', code });
  assert.equal((await host.request({ ...like, matchId: next.matchId })).code, 'BAD_TARGET');
  assert.equal((await guest.request({ ...like, matchId: next.matchId, playerId: host.id })).code, 'WRONG_PHASE');
});

test('Regulation version host receives 20-seat stock order and unanimous speed', { timeout: 90000 }, async t => {
  const version = 'act3autochess@V3_1_1';
  const srv = await startServer({ port: 0, host: '127.0.0.1', quiet: true, recovery: false, assetIndex: false, studio: false,
    versions: { enabled: ['act2autochess', version] }, matchHost: { transport: 'process',
      matchOptions: { botRehearsal: 0, botRehearsalDelegate: false } }, heavyBurst: 100, rateBurst: 200 });
  srv.lobby.testMode = 'local';
  srv.lobby.setTestHost('127.0.0.1');
  const connections = [];
  t.after(async () => {
    for (const c of connections) await c.terminate().catch(() => {});
    await srv.close();
  });
  const connect = async name => {
    const c = await TestClient.connect('ws://127.0.0.1:' + srv.port + '/ws');
    connections.push(c);
    c.id = (await c.hello(name)).playerId;
    return c;
  };
  const [host, guest] = await Promise.all([connect('Host'), connect('Guest')]);
  const ok = async (c, msg) => {
    const reply = await c.request(msg, 30000);
    assert.equal(reply.t, 'ok', JSON.stringify([msg, reply]));
  };
  await ok(host, { t: 'room.create', mode: 'coop', capacity: 20, version, difficulty: 'NORMAL', test: true });
  const { code, content } = await host.waitFor('room.state');
  await ok(guest, { t: 'room.join', code, testAck: true });
  for (const c of connections) await ok(c, { t: 'room.contentReady', cs: content.cs });
  for (let i = 0; i < 18; i++) await ok(host, { t: 'room.addBot' });
  const order = Array.from({ length: 20 }, (_, i) => i);
  [order[1], order[19]] = [19, 1];
  await ok(host, { t: 'room.setPoolOrder', order });
  await ok(host, { t: 'room.setSpeedVote', on: true });
  await ok(guest, { t: 'room.ready', ready: true });
  await ok(host, { t: 'room.start' });
  assert.ok(srv.lobby.getRoom(code).match.hosted);
  await ok(host, { t: 'g.test', cmd: 'timers', args: { on: false } });
  const info = await host.waitFor('m.public', m => m.phase === 'INFO_CHECK', 20000);
  assert.equal(info.stockGroups[4].playerIds[3], guest.id);
  assert.equal(info.poolGroups[0].playerIds[1], guest.id);
  for (const c of connections) await ok(c, { t: 'g.infoReady' });
  await host.waitFor('m.public', m => m.phase === 'BAND_DRAFT', 20000);
  const phase = name => ok(host, { t: 'g.test', cmd: 'phase', args: { name } });
  await phase('battleCheck');
  // Regulation has an additional custom squad confirmation before BATTLE_CHECK.
  await host.waitFor('m.public', m => m.phase === 'CUSTOM_CHECK', 10000);
  await phase('advance');
  await host.waitFor('m.public', m => m.phase === 'BATTLE_CHECK', 10000);
  await phase('advance');
  await host.waitFor('m.public', m => m.phase === 'ROUND_START', 10000);
  await phase('prep');
  const prep = await host.waitFor('m.public', m => m.phase === 'PREP', 20000);
  assert.equal(prep.speedVote.eligible.length, 2);
  for (const c of connections) await ok(c, { t: 'g.speedVote', matchId: info.matchId, on: true });
  await guest.waitFor('m.public', m => m.speedVote?.passed, 20000);
  await phase('combat');
  const battle = await host.waitFor('b.start', () => true, 20000);
  assert.equal(battle.speed, 4);
});
