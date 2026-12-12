// Round-trip the lobby's checkpoint, including selection, content ownership and asynchronous failures.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { deserialize, serialize } from 'node:v8';
import { createRecovery, recoveryIdentity } from '../server/recovery.js';
import { readReplay, replayIdentity, saveReplay } from '../server/replay-store.js';
import { getReplayConfig, replayRecord, setReplayConfig } from '../server/match/replay.js';
import { Lobby, Room } from '../server/lobby.js';
import { Match } from '../server/match/Match.js';
import { MatchProxy } from '../server/match/host/proxy.js';
import { VirtualScheduler } from '../server/match/scheduler.js';
import { SessionRegistry } from '../server/net.js';
import { createVersionSets } from '../server/versions.js';
import { createContentSets } from '../server/plugins/contentSets.js';
import { createRoomSets } from '../server/plugins/roomSets.js';
import { DEFAULT_VERSION } from '../shared/versions.js';
import { fixture } from './helpers/contentFixtures.js';
import { DATA, makeMatch } from './match/harness.js';

const regulation = ['act3autochess@V3_1', 'act3autochess@V3_1_1'];
const log = { info() {}, warn() {}, error() {} };
const vanilla = { cs: 'a'.repeat(64), app: 'test', sim: 'b'.repeat(64), simFiles: {} };
const versions = createVersionSets({ enabled: [DEFAULT_VERSION, ...regulation], vanilla, defaultData: DATA, log });
class LocalMatch extends Match {
  constructor(opts) { super({ ...opts, scheduler: new VirtualScheduler(), botRehearsal: 0 }); }
}

function checkpoint(t, version, modeId, content = versions.content(version), data = versions.data(version)) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'recovery-content-'));
  const file = path.join(dir, 'room-TEST.bin');
  const create = (extra = {}) => {
    const registry = new SessionRegistry();
    const lobby = new Lobby({ registry, versions, content: vanilla, MatchClass: LocalMatch, log, ...extra });
    const manager = createRecovery({ lobby, root: process.cwd(), dir, identity: 'fixture', log });
    const close = () => { manager.prepareShutdown(); lobby.shutdown(); };
    return { lobby, registry, manager, close };
  };
  const source = create();
  const host = source.registry.create('Host');
  const entry = data.config.modes[modeId];
  const mode = entry.type === 'SINGLE' ? 'solo' : 'coop';
  const difficulty = entry.difficulty === 'FAST' ? 'FUNNY' : entry.difficulty;
  const room = new Room('TEST', mode, difficulty, Date.now(), 4, version);
  room.content = content;
  room.matchCount = 1;
  room.modeId = versions.laddered(version, mode) ? modeId : null;
  room.hostId = host.playerId;
  room.seats[0] = { seat: 0, playerId: host.playerId, name: host.name, isBot: false, connected: true };
  const { m } = makeMatch({ mode, modeId, difficulty, seats: [room.seats[0]], seed: 29, data, cs: content.cs, fake: true }).start().toPrep();
  source.manager.save(room, m, m.prepSnapshots.get(1));
  source.close();
  const open = new Set();
  const cleanup = () => {
    for (const client of open) client.close();
    open.clear();
    m.dispose();
    fs.rmSync(dir, { recursive: true, force: true });
  };
  t.after(() => { if (open.size || fs.existsSync(dir)) cleanup(); });
  const read = () => deserialize(fs.readFileSync(file));
  const edit = change => {
    const record = read();
    change(record);
    fs.writeFileSync(file, serialize(record));
  };
  const restart = extra => {
    const client = create(extra);
    open.add(client);
    client.manager.restore();
    return { ...client, room: client.lobby.rooms.get(room.code) };
  };
  return { file, m, host, read, edit, restart, cleanup };
}

for (const version of regulation) test(`${version} preserves each numbered solo level and FAST independently of difficulty`, t => {
  const modes = versions.modesOf(version, 'solo');
  assert.equal(modes.length, 21);
  for (const { id } of modes) {
    const f = checkpoint(t, version, id);
    assert.equal(f.read().modeId, id);
    assert.equal(f.read().room.modeId, id);
    const { room, manager } = f.restart();
    assert.deepEqual(manager.status().issues, []);
    assert.equal(room.modeId, id);
    const restored = room.match;
    assert.equal(restored.modeId, id);
    assert.equal(restored.phase, 'PREP');
    assert.equal(restored.version, version);
    assert.deepEqual(restored.gd.mode, f.m.gd.mode);
    assert.deepEqual(restored.bondChoice, f.m.bondChoice);
    assert.deepEqual(restored.pool.banned, f.m.pool.banned);
    assert.equal(restored.stageId, f.m.stageId);
    assert.deepEqual(restored.factions.schedule, f.m.factions.schedule);
    assert.deepEqual(restored.rngWaves.state(), f.m.rngWaves.state());
    f.cleanup();
  }
});

function legacy(record) {
  record.format = 1;
  delete record.room.modeId;
  delete record.modeId;
  delete record.fixed.bondChoice;
  delete record.room.content;
  delete record.version;
  delete record.cs;
}

test('compatible legacy coop has one mode, ambiguous solo needs an original replay with matching content', t => {
  const coop = checkpoint(t, DEFAULT_VERSION, 'mode_multi_normal');
  coop.edit(legacy);
  assert.equal(coop.restart().room.match.modeId, 'mode_multi_normal');
  const solo = checkpoint(t, regulation[1], 'mode_single_12');
  solo.edit(record => {
    legacy(record);
    record.replay = { cs: solo.m.cs, version: regulation[1], seed: record.seed, difficulty: 'HARD', rounds: [] };
  });
  const before = fs.readFileSync(solo.file);
  const failed = solo.restart();
  assert.match(failed.manager.status().issues[0].error, /唯一/);
  assert.equal(failed.room, undefined);
  assert.deepEqual(fs.readFileSync(solo.file), before);
  solo.edit(record => { record.replay.mode = 'mode_single_12'; });
  const next = solo.restart();
  assert.deepEqual(next.manager.status().issues, []);
  assert.equal(next.room.modeId, 'mode_single_12');
  assert.deepEqual(next.room.match.bondChoice, solo.m.bondChoice);
});

test('a mismatched version, difficulty, room type, mode id or group never registers a session or rewrites the file', t => {
  const f = checkpoint(t, regulation[1], 'mode_single_1');
  const good = f.read();
  for (const mutate of [
    r => { r.room.version = regulation[0]; },
    r => { r.room.difficulty = 'HARD'; },
    r => { r.room.mode = 'coop'; },
    r => { r.room.modeId = 'mode_single_2'; },
    r => { r.modeId = 'mode_single_funny'; },
    r => { r.fixed.bondChoice.picked = null; },
    r => { delete r.fixed.bondChoice; },
    r => { r.sessions.push({ ...r.sessions[0] }); },
  ]) {
    const record = structuredClone(good);
    mutate(record);
    const original = serialize(record);
    fs.writeFileSync(f.file, original);
    const result = f.restart();
    assert.equal(result.room, undefined);
    assert.equal(result.registry.byToken(f.host.token), null);
    assert.equal(result.manager.status().issues.length, 1);
    assert.deepEqual(fs.readFileSync(f.file), original);
  }
});

function proxyHosts(kind = 'version') {
  return { create(cs, opts) {
    assert.equal(cs, opts.cs);
    return new MatchProxy({ host: { kind, post() {} }, matchId: 'fixture', opts, log });
  } };
}

test('an unconfirmed host or a crashed recovery releases its room and tokens, retaining the last complete checkpoint', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const f = checkpoint(t, regulation[1], 'mode_single_12');
  const original = fs.readFileSync(f.file);
  for (const fail of [
    proxy => proxy.deliver({ type: 'failed', matchId: 'fixture', error: 'invalid snapshot' }),
    proxy => t.mock.timers.tick(proxy.requestTimeoutMs + 1),
    proxy => proxy.crash('version-hang'),
    proxy => proxy.halt(),
    proxy => { proxy.deliver({ type: 'restored', matchId: 'fixture' }); proxy.crash('version-crash'); },
  ]) {
    const { lobby, registry, manager, room } = f.restart({ versionHosts: proxyHosts() });
    const proxy = room.match;
    assert.equal(registry.byToken(f.host.token).roomCode, 'TEST');
    proxy.opts.onRecoveryPayload({ ...f.read(), seed: 9 });
    fail(proxy);
    assert.equal(proxy.disposed, true);
    assert.equal(lobby.rooms.size, 0);
    assert.equal(registry.byToken(f.host.token), null);
    assert.equal(registry.byId(f.host.playerId), null);
    assert.equal(manager.status().issues.length, 1);
    assert.ok(manager.reserved('TEST'));
    assert.equal(lobby.create(registry.create('Next'), { mode: 'coop', code: 'TEST' }).error, 'ROOM_CODE_TAKEN');
    assert.deepEqual(fs.readFileSync(f.file), original);
  }
  const { manager, room } = f.restart({ versionHosts: proxyHosts() });
  room.match.deliver({ type: 'restored', matchId: 'fixture' });
  assert.ok(fs.existsSync(f.file));
  room.match.deliver({ type: 'end', matchId: 'fixture', summary: { reason: 'abandoned' } });
  assert.deepEqual(manager.status().issues, []);
  assert.equal(fs.existsSync(f.file), false);
});

test('normal results and an explicit host termination remove the restored file', t => {
  for (const reason of ['victory', 'defeat', 'eliminated', 'admin']) {
    const f = checkpoint(t, DEFAULT_VERSION, 'mode_multi_normal');
    const { manager, room } = f.restart();
    room.match.finish({ victory: reason === 'victory', reason });
    assert.equal(fs.existsSync(f.file), false);
    assert.deepEqual(manager.status().issues, []);
  }
});

for (const version of [DEFAULT_VERSION, regulation[1]]) test(`${version} re-resolves the selected plugins, mode and settings before dispatch`, t => {
  const { registry, put } = fixture(t);
  const modeId = 'mode_x_custom_resumable';
  put('custom', { app: '*', versions: [version], modes: ['mode.json'], data: ['income.json'],
    settings: { income: { type: 'integer', min: 1, max: 30, default: 10 } } }, {
    'mode.json': { id: modeId, base: 'mode_multi_normal', set: { name: 'Resumable' } },
    'income.json': { patch: 1, ops: [{ op: 'set', file: 'config', path: ['economy', 'income', 1], value: { $setting: 'income' } }] },
  });
  const contents = createContentSets({ registry, vanillaData: DATA, versions, log });
  t.after(() => contents.close());
  const plugins = createRoomSets({ registry, visual: null, contents, policy: null });
  const result = plugins.resolve(['custom'], { version, settings: { custom: { income: 27 } } });
  assert.ok(result.ok, result.detail);
  const { cs } = result.set;
  const f = checkpoint(t, version, modeId, { ...result.set, modeId, vanilla: false }, contents.dataOf(cs));
  const good = f.read();
  assert.equal(good.room.content.plugins[0].settings.income, 27);
  assert.equal(good.room.content.modeId, modeId);
  const extra = { plugins, hosts: proxyHosts('plugin'), versionHosts: { create() { throw new Error('wrong host'); } } };
  const resumed = f.restart(extra);
  assert.deepEqual(resumed.manager.status().issues, []);
  const proxy = resumed.room.match;
  assert.equal(proxy.opts.modeId, modeId);
  assert.equal(proxy.opts.cs, cs);
  assert.equal(proxy.opts.data.config.economy.income[1], 27);
  assert.equal(proxy.opts.captureRecovery, true);
  assert.equal(contents.inUse(), 1);
  proxy.crash('plugin-start');
  assert.equal(contents.inUse(), 0);
  for (const change of [
    selection => { selection.plugins[0].settings.income = 10; },
    selection => { selection.plugins[0].id = 'missing'; },
    selection => { selection.modeId = 'removed'; },
  ]) {
    const r = structuredClone(good);
    change(r.room.content);
    const before = serialize(r);
    fs.writeFileSync(f.file, before);
    const failed = f.restart(extra);
    assert.equal(failed.room, undefined);
    assert.match(failed.manager.status().issues[0].error, /插件/);
    assert.equal(contents.inUse(), 0);
    assert.deepEqual(fs.readFileSync(f.file), before);
  }
});

test('cosmetic-only selections restore their visual set while keeping the official host', t => {
  const version = regulation[0], vs = 'c'.repeat(64);
  const plugins = [{ id: 'palette', class: 'cosmetic' }];
  const f = checkpoint(t, version, 'mode_single_1', { ...versions.content(version), vs, plugins });
  let held = 0;
  const next = f.restart({
    plugins: {
      resolve(ids, opts) {
        assert.deepEqual(ids, ['palette']);
        assert.equal(opts.version, version);
        return { ok: true, set: { vs, plugins } };
      },
      hold(hash) { assert.equal(hash, vs); held++; },
      release(hash) { assert.equal(hash, vs); held--; },
    },
    versionHosts: proxyHosts(),
  });
  assert.deepEqual(next.manager.status().issues, []);
  assert.equal(next.room.match.opts.vs, vs);
  assert.equal(next.room.match.opts.cs, versions.csOf(version));
  assert.equal(next.room.modded, false);
  assert.equal(held, 1);
  next.room.match.crash('version-start');
  assert.equal(held, 0);
});

test('recovery and replay depend on their own code and gameplay tables, independently of unrelated seasons and art', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'recovery-hash-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const other = 'data/versions/act1autochess/config.json';
  const tables = ['config', 'choices', 'bosses', 'factions', 'tuning', 'enemies'].map(key => `data/${key}.json`);
  const runner = 'public/js/battle/runner.js', rules = 'server/match/Match.js', sim = 'server/sim/rng.js';
  for (const file of [...tables, 'data/seat-art.json', other, rules, runner, 'server/lobby.js',
    'server/recovery.js', 'server/net.js', 'server/data.js', 'server/versions.js', 'server/sim/rng.js', 'shared/constants.js']) {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), '{}');
  }
  const current = () => recoveryIdentity(root);
  const previous = () => recoveryIdentity(root, 'act1autochess');
  const a = current(), b = previous();
  const c = replayIdentity(root), d = replayIdentity(root, 'act1autochess');
  assert.notEqual(a, b);
  assert.notEqual(c, d);
  let changed;
  const read = fs.readFileSync;
  t.mock.method(fs, 'readFileSync', (file, ...args) => file === changed ? Buffer.from('{"changed":1}') : read(file, ...args));
  for (const file of [...tables, other, 'data/seat-art.json', rules, runner, sim]) {
    changed = path.join(root, file);
    assert.equal(current() !== a, tables.includes(file) || file === sim || file === rules, file);
    assert.equal(previous() !== b, file === other || file === sim || file === rules, file);
    assert.equal(replayIdentity(root) !== c, tables.includes(file) || file === sim || file === runner, file);
    assert.equal(replayIdentity(root, 'act1autochess') !== d, file === other || file === sim || file === runner, file);
  }
});

test('console recording and reading bind the same runner to the actual version and its current cs', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'replay-content-'));
  const old = getReplayConfig();
  t.after(() => { setReplayConfig(old); fs.rmSync(dir, { recursive: true, force: true }); });
  const identity = replayIdentity(process.cwd(), DEFAULT_VERSION, vanilla.cs);
  setReplayConfig({ enabled: true, identity });
  for (const version of [DEFAULT_VERSION, ...regulation]) {
    const cs = versions.csOf(version);
    const replay = replayRecord({ version: version === DEFAULT_VERSION ? null : version, cs, order: [] });
    assert.equal(replay.made.identity, replayIdentity(process.cwd(), version, cs));
    saveReplay(dir, 'record.json', replay);
    assert.equal(readReplay(dir, 'record.json', identity, versions.csOf).compatible, true);
    for (const current of [null, 'f'.repeat(64)]) {
      assert.equal(readReplay(dir, 'record.json', identity, () => current).compatible, false);
    }
  }
});
