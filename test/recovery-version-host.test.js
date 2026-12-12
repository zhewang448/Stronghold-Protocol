// A version match writes PREP through IPC. Restart both the lobby and its child processes so a
// successful restore cannot depend on the old Match, the in-memory shop or a test-mode command.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { startServer } from '../server/index.js';
import { TestClient } from './helpers/wsClient.js';

const WAIT = 30_000;

async function withServer(dir, version, run) {
  const server = await startServer({
    host: '127.0.0.1', port: 0, quiet: true, seedFn: () => 29, assetIndex: false, studio: false,
    packsDir: path.join(dir, 'packs'), illustDir: path.join(dir, 'illusts'),
    recovery: { dir: path.join(dir, 'recovery'), identity: 'version-host-test' },
    versions: { enabled: ['act2autochess', version] },
    matchHost: { transport: 'process', matchOptions: { timerScale: 0.01, botRehearsal: 0 } },
  });
  const clients = [];
  const connect = async () => {
    const client = await TestClient.connect(`ws://127.0.0.1:${server.port}/ws`, { timeout: WAIT });
    clients.push(client);
    return client;
  };
  try {
    return await run(server, connect);
  } finally {
    await Promise.allSettled(clients.map(client => client.terminate()));
    await server.close();
  }
}

async function ok(client, msg) {
  const reply = await client.request(msg, WAIT);
  assert.equal(reply.t, 'ok', JSON.stringify([msg, reply]));
}

const phase = (client, name) => client.waitFor('m.public', p => p.phase === name, WAIT);
const shop = client => client.waitFor('m.private', p => p.shop?.slots.some(s => s?.kind === 'chess'), WAIT);

async function savePrep(server, client, version, modeId, picked) {
  const { token, playerId } = await client.hello('Host');
  const regulation = version !== 'act1autochess';
  const mode = regulation ? { modeId } : { difficulty: 'NORMAL' };
  await ok(client, { t: 'room.create', mode: 'solo', version, ...mode, soloUnlimited: true });
  const room = await client.waitFor('room.state');
  if (regulation) assert.equal(room.modeId, modeId);
  await ok(client, { t: 'room.contentReady', cs: room.content.cs });
  await ok(client, { t: 'room.start' });
  const live = server.lobby.getRoom(room.code);
  const diag = await live.match?.diag();
  assert.equal(diag?.phase, 'INFO_CHECK', JSON.stringify(live.lastSummary ?? diag));
  assert.equal(live.match.hosted, true);
  const { setupRevision } = await phase(client, 'INFO_CHECK');
  if (regulation) await ok(client, { t: 'g.bondGroup', setupRevision, idx: picked });
  await ok(client, { t: 'g.infoReady', setupRevision });
  await phase(client, 'BAND_DRAFT');
  await ok(client, { t: 'g.band', bandId: regulation ? 'band_fund' : 'band_bldsk' });
  if (regulation) {
    await phase(client, 'CUSTOM_CHECK');
    await ok(client, { t: 'g.diyBring', slots: [] });
  }
  const prep = await phase(client, 'PREP');
  if (regulation) assert.equal(prep.bondChoice.picked, picked);
  assert.equal(prep.modeId, modeId);
  return { token, playerId, code: room.code, version, modeId, prep, before: await shop(client) };
}

async function checkRestored(server, connect, saved) {
  const { code, version, modeId, before } = saved;
  const room = server.lobby.getRoom(code);
  // Startup enqueues the restore. An ordered IPC reply distinguishes a live Match from a proxy
  // whose child failed to construct the requested ladder level.
  const diag = await room?.match?.diag();
  assert.equal(diag?.phase, 'PREP', JSON.stringify(room?.lastSummary ?? diag ?? server.lobby.recovery.status()));
  assert.equal(room.version, version);
  assert.equal(diag.version, version);
  assert.equal(diag.modeId, modeId);
  assert.equal(diag.round, 1);
  assert.equal(diag.errorCount, 0);
  const client = await connect();
  const welcome = await client.hello('Host', saved.token);
  assert.equal(welcome.playerId, saved.playerId);
  assert.equal(welcome.token, saved.token);
  const state = await client.waitFor('room.state');
  assert.equal(state.code, code);
  const prep = await phase(client, 'PREP');
  assert.equal(prep.version, version);
  const restored = await shop(client);
  assert.deepEqual(restored.shop.slots, before.shop.slots);
  assert.equal(restored.funds, before.funds);
  assert.deepEqual(restored.hand, before.hand);

  const slot = before.shop.slots.findIndex(s => s?.kind === 'chess' && !s.sold && s.price > 0 && s.price <= before.funds);
  assert.ok(slot >= 0, 'the opening shop has an affordable operator');
  const { id, price, remaining } = before.shop.slots[slot];
  assert.ok(remaining > 0);
  await ok(client, { t: 'g.buy', slot });
  const after = await client.waitFor('m.private', p => p.shop.slots[slot]?.sold, WAIT);
  assert.equal(after.funds, before.funds - price);
  assert.deepEqual(after.hand.filter(Boolean).map(p => p.id), [...before.hand.filter(Boolean).map(p => p.id), id]);
  assert.equal(after.shop.chessStock[id], remaining - 1);
  assert.deepEqual(prep.bondChoice, saved.prep.bondChoice);
  assert.deepEqual(prep.disabledBonds, saved.prep.disabledBonds);
  if (saved.prep.bondChoice) assert.equal(state.modeId, modeId);
  assert.equal(prep.modeId, modeId);
  assert.equal((await room.match.diag()).errorCount, 0);
}

// Level 1 and 极速模拟 share FUNNY. A higher ladder level cannot be inferred from difficulty either.
// Keep 极速模拟 as an independent purchase check even when restoring numbered modes fails.
for (const [version, cases] of [
  ['act1autochess', [['mode_single_normal']]],
  ['act3autochess@V3_1', [['mode_single_funny', 0]]],
  ['act3autochess@V3_1_1', [['mode_single_funny', 1], ['mode_single_1', 0], ['mode_single_12', 1], ['mode_single_20', 1]]],
]) test(`${version} PREP survives a version host restart and the first purchase delivers its operator`, { timeout: 120_000 }, async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sp-recovery-version-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const saves = [];
  await withServer(dir, version, async (server, connect) => {
    for (const [modeId, picked] of cases) {
      const saved = await savePrep(server, await connect(), version, modeId, picked);
      assert.ok(fs.existsSync(path.join(dir, 'recovery', `room-${saved.code}.bin`)), 'host wrote its PREP snapshot');
      saves.push(saved);
    }
  });
  await withServer(dir, version, async (server, connect) => {
    assert.deepEqual(server.lobby.recovery.status().issues, []);
    for (const saved of saves) {
      await t.test(`${saved.version} ${saved.modeId}`, () => checkRestored(server, connect, saved));
    }
  });
});
