import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { serialize, deserialize } from 'node:v8';
import { ROOT, DATA_DIR } from '../../server/data.js';
import { createMatchHosts } from '../../server/match/host/index.js';
import { MatchProxy } from '../../server/match/host/proxy.js';
import { createPluginRegistry } from '../../server/plugins/registry.js';
import { createContentSets } from '../../server/plugins/contentSets.js';
import { recoveryPayload } from '../../server/recovery.js';
import { writePlugin } from '../helpers/pluginFixtures.js';
import { scriptSet, WORKER_LOAD_MS } from '../helpers/simHostFixture.js';
import { DATA, makeMatch } from './harness.js';

function probe() {
  const sent = [], forgotten = [], events = [];
  const host = { kind: 'version', post: m => sent.push(m), forget: id => forgotten.push(id) };
  const opts = {
    captureRecovery: true,
    restoreRecord: { sessions: [{ token: 'private' }], room: { uniteLayerGains: false, seats: [] } },
    broadcast() {}, onRestored: () => events.push('restored'), onEnd: s => events.push(s.reason),
    onRecoveryPayload: r => events.push(r),
  };
  const match = new MatchProxy({ host, matchId: 'a', opts, requestTimeoutMs: 100 });
  const deliver = (type, extra) => match.deliver({ type, matchId: 'a', ...extra });
  const snapshot = () => deliver('recovery', { bytes: serialize({ seed: 12 }).toString('base64') });
  return { match, sent, events, deliver, snapshot, forgotten };
}

test('restore acknowledgement is per match, accepted once and required before taking another snapshot', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const p = probe();
  p.match.start();
  const record = deserialize(Buffer.from(p.sent[0].opts.restoreBytes, 'base64'));
  assert.deepEqual(record, { room: { uniteLayerGains: false } });
  p.deliver('restored', { matchId: 'b' });
  p.deliver('restored', { extra: true });
  p.snapshot();
  assert.deepEqual(p.events, []);
  p.deliver('restored');
  p.deliver('restored');
  t.mock.timers.tick(200);
  p.snapshot();
  p.deliver('end', { summary: { reason: 'admin' } });
  p.snapshot();
  assert.deepEqual(p.events, ['restored', { seed: 12 }, 'admin']);
  p.match.dispose();
});

test('a silent restore times out, settles queued requests, releases its host slot and ignores late replies', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const p = probe();
  p.match.start();
  const reply = p.match.diag();
  t.mock.timers.tick(101);
  assert.equal((await reply).error, 'INTERNAL');
  p.deliver('restored');
  p.snapshot();
  p.match.dispose();
  assert.deepEqual(p.events, ['version-start']);
  assert.deepEqual(p.forgotten, ['a']);
  assert.deepEqual(p.sent.map(m => m.type), ['create', 'call', 'dispose']);
});

test('a JSON sandbox never sends or receives V8 recovery records', { timeout: WORKER_LOAD_MS + 10_000 }, async t => {
  const old = process.env.SP_PLUGIN_SCRIPTS;
  process.env.SP_PLUGIN_SCRIPTS = 'sandbox';
  t.after(() => { if (old === undefined) delete process.env.SP_PLUGIN_SCRIPTS; else process.env.SP_PLUGIN_SCRIPTS = old; });
  const set = scriptSet('export default function setup() {}', 'sandbox', { bonds: {} });
  const contents = { get: () => set, dataBytes: () => ({ bonds: Buffer.from('{}') }) };
  const hosts = createMatchHosts({ contents, options: { watchdogMs: WORKER_LOAD_MS, matchModule: path.join(ROOT, 'server/match/StubMatch.js') } });
  t.after(() => hosts.close());
  const snapshots = [];
  const opts = { captureRecovery: true, onRecoveryPayload: r => snapshots.push(r), send() {}, broadcast() {}, onEnd() {},
    roomCode: 'TEST', mode: 'solo', difficulty: 'NORMAL', seats: [{ seat: 0, playerId: 'p', name: 'P', connected: true }] };
  const match = hosts.create(set.cs, opts);
  match.requestTimeoutMs = WORKER_LOAD_MS;
  match.start();
  assert.equal((await match.diag()).phase, 'INFO_CHECK');
  hosts._host(set.cs).onMessage({ type: 'recovery', matchId: match.matchId, bytes: serialize({ seed: 12 }).toString('base64') });
  assert.deepEqual(snapshots, []);
  match.dispose();
  const other = hosts.create(set.cs, { ...opts, restoreRecord: { seed: 12 } });
  assert.throws(() => other.start(), /sandbox/);
  other.dispose();
});

test('a data plugin host acknowledges PREP, captures later snapshots and releases only failed restores', { timeout: WORKER_LOAD_MS + 20_000 }, async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sp-recovery-host-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const modeId = 'mode_x_restore_steady', pluginsDir = path.join(dir, 'plugins');
  writePlugin(path.join(pluginsDir, 'restore'), {
    manifest: 2, version: '1.0.0', app: '*', api: 1, class: 'content', scope: ['room'],
    permissions: ['data.add'], modes: ['steady.json'],
  }, { 'steady.json': { id: modeId, base: 'mode_single_normal', set: { name: 'Steady' } } });
  const log = { info() {}, warn() {}, error() {}, debug() {} };
  const registry = createPluginRegistry({ pluginsDir, publicDir: path.join(ROOT, 'public'),
    dataDir: DATA_DIR, packsDir: path.join(dir, 'packs') }, { log });
  registry.refresh(true);
  const contents = createContentSets({ registry, vanillaData: DATA, log });
  const result = contents.resolve(['restore']);
  assert.ok(result.ok, result.detail);
  const { cs, data } = result.set;
  const hosts = createMatchHosts({ contents, options: { transport: 'process', watchdogMs: WORKER_LOAD_MS } });
  t.after(() => hosts.close());
  const h = makeMatch({ data, mode: 'solo', modeId, cs, requireCs: true, seed: 29 }).start().toPrep();
  t.after(() => h.m.dispose());
  const record = recoveryPayload(h.m, h.m.prepSnapshots.get(1));
  const events = [], errors = [];
  const opts = {
    roomCode: 'TEST', mode: 'solo', difficulty: 'NORMAL', soloUnlimited: true, modeId,
    cs, requireCs: true, seed: record.seed, seats: record.seats, restoreRecord: record, captureRecovery: true,
    send() {}, broadcast() {}, onRestored: () => events.push('restored'), onEnd: s => { events.push(s.reason); errors.push(s.detail); },
    onRecoveryPayload: r => events.push(r.snapshot.match.round),
  };
  const match = hosts.create(cs, opts);
  match.requestTimeoutMs = WORKER_LOAD_MS;
  match.start();
  const diag = await match.diag();
  assert.deepEqual([diag.phase, diag.cs, diag.modeId, diag.errorCount], ['PREP', cs, modeId, 0]);
  assert.deepEqual(events, ['restored']);
  assert.equal((await match.admin('action', { room: 'TEST', action: 'rewind', value: 1 })).ok, true);
  assert.deepEqual(events, ['restored', 1]);
  for (const change of [{ seats: [] }, { version: '界'.repeat(150) }, { restoreRecord: { ...record, snapshot: null } }]) {
    const broken = hosts.create(cs, { ...opts, ...change });
    broken.start();
    assert.equal((await broken.diag()).error, 'INTERNAL');
    assert.equal(hosts.stats().matches, 1);
  }
  assert.deepEqual(events, ['restored', 1, 'plugin-start', 'plugin-start', 'plugin-start']);
  assert.match(errors[1], /界/);
  assert.equal((await match.diag()).phase, 'PREP');
  match.dispose();
  assert.equal(hosts.stats().matches, 0);
});
