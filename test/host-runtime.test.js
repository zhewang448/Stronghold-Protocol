import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import http from 'node:http';
import { PassThrough } from 'node:stream';
import { WebSocketServer } from 'ws';
import { acquireLease, superviseServer, openTunnel, localGameUrl, probeGamePort } from '../scripts/host-runtime.mjs';
import { computeBuildTag } from '../server/http/buildTag.js';
import { waitReleaseHealth } from '../server/release-health.js';

const tick = () => new Promise((resolve) => setTimeout(resolve, 10));
function temp(t) { const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sp-host-runtime-')); t.after(() => fs.rmSync(dir, { recursive: true, force: true })); return dir; }
function child(pid) {
  const c = new EventEmitter(); Object.assign(c, { pid, exitCode: null, stdout: new PassThrough(), stderr: new PassThrough() });
  c.kill = () => { c.killed = true; c.exitCode = 0; c.emit('exit', 0); c.stdout.end(); c.stderr.end(); };
  return c;
}

test('leases prevent duplicate starts and reclaim only verifiably dead owners', (t) => {
  const root = temp(t), first = acquireLease(root, 'launch-3000');
  assert.equal(first.owned, true); assert.equal(acquireLease(root, 'launch-3000').owned, false);
  first.release(); assert.equal(acquireLease(root, 'launch-3000', { isAlive: () => false }).owned, true);
  fs.writeFileSync(path.join(root, 'logs/launch-3001.json'), JSON.stringify({ pid: 999999 }));
  const reclaimed = acquireLease(root, 'launch-3001', { isAlive: () => false }); assert.equal(reclaimed.owned, true); reclaimed.release();
});

test('a recycled PID releases a stale lease, while a live original or unknown owner keeps it', (t) => {
  const root = temp(t);
  const name = 'runtime-3000';
  const file = path.join(root, 'logs', `${name}.json`);
  const writtenAt = 1700000000000;
  fs.mkdirSync(path.dirname(file));
  fs.writeFileSync(file, JSON.stringify({ pid: process.pid + 1, owner: 'legacy' }));
  fs.utimesSync(file, writtenAt / 1000, writtenAt / 1000);
  const isAlive = () => true;
  for (const startedAt of [null, writtenAt - 10000, writtenAt + 1000]) {
    assert.equal(acquireLease(root, name, { isAlive, processStartedAt: () => startedAt }).owned, false);
  }
  const lease = acquireLease(root, name, { isAlive, processStartedAt: () => writtenAt + 10000 });
  assert.equal(lease.owned, true);
  assert.equal(acquireLease(root, name, { isAlive }).owned, false);
  lease.release();
  assert.equal(fs.existsSync(file), false);
});

test('browser and tunnel URLs follow explicit listeners and preserve the default localhost origin', t => {
  for (const host of ['::', '0.0.0.0']) assert.equal(localGameUrl(3000, host), 'http://localhost:3000');
  assert.equal(localGameUrl(3000, '127.0.0.2'), 'http://127.0.0.2:3000');
  const tunnel = openTunnel({ root: temp(t), port: 3000, host: '::1', spawnImpl(_cmd, args) {
    assert.equal(args.at(-1), 'http://[::1]:3000');
    return child(123);
  } });
  tunnel.stop();
});

for (const host of ['127.0.0.2', '::1']) test(`startup and post-update HTTP and WebSocket checks reach ${host}`, async t => {
  const root = temp(t), app = 'fixture', build = computeBuildTag(root);
  const server = http.createServer((req, res) => {
    if (req.url === '/healthz') res.end(JSON.stringify({ ok: true, uptimeSec: 1, app, build }));
    else res.end(req.url === '/' ? '<html></html>' : 'export {};');
  });
  try {
    await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, host, resolve); });
  } catch (error) {
    if (['EADDRNOTAVAIL', 'EAFNOSUPPORT'].includes(error.code)) return t.skip(`${host} unavailable`);
    throw error;
  }
  const wss = new WebSocketServer({ server });
  wss.on('connection', ws => ws.on('message', bytes => ws.send(JSON.stringify({ t: 'pong', c: JSON.parse(bytes).c }))));
  t.after(() => { wss.close(); server.close(); });
  const port = server.address().port;
  assert.equal((await probeGamePort(port, host)).state, 'ours');
  assert.deepEqual(await waitReleaseHealth(root, port, { app, host, timeout: 3000 }), { app, build });
  const runtime = superviseServer({ root, port, env: { HOST: host }, log() {}, maxRestarts: 0, healthTimeout: 3000,
    requestStop: async () => ({ ok: false }), spawnImpl() {
      const c = child(123);
      setImmediate(() => c.emit('message', { t: 'sp.lifecycle', action: 'ready', pid: c.pid }));
      return c;
    } });
  t.after(() => runtime.stop());
  await runtime.ready;
  runtime.stop();
  assert.equal(await runtime.done, 0);
});

test('planned server restart retains one tunnel and explicit shutdown ends the supervisor', async (t) => {
  const root = temp(t), children = []; let tunnelChild, tunnelStarts = 0;
  const tunnel = openTunnel({ root, port: 3000, log() {}, spawnImpl() { tunnelStarts++; return tunnelChild = child(999); } });
  t.after(() => tunnel.stop());
  const runtime = superviseServer({ root, port: 3000, env: {}, log() {}, restartDelay: 1,
    probe: async () => ({ state: 'ours' }), requestStop: async () => ({ ok: false }),
    spawnImpl(_cmd, _args, options) {
      assert.equal(options.env.SP_UPDATE_RESTART, 'supervisor');
      const c = child(100 + children.length); children.push(c);
      setImmediate(() => c.emit('message', { t: 'sp.lifecycle', action: 'ready', pid: c.pid })); return c;
    } });
  t.after(() => runtime.stop());
  await runtime.ready;
  children[0].emit('message', { t: 'sp.lifecycle', action: 'restart' }); children[0].exitCode = 1; children[0].emit('exit', 1);
  for (let i = 0; i < 100 && children.length < 2; i++) await tick();
  assert.equal(children.length, 2); assert.equal(tunnelStarts, 1); assert.equal(tunnelChild.killed, undefined);
  assert.equal(openTunnel({ root, port: 3000, log() {}, spawnImpl: () => assert.fail('duplicate tunnel') }).existing, true);
  children[1].emit('message', { t: 'sp.lifecycle', action: 'shutdown' }); children[1].exitCode = 75; children[1].emit('exit', 75);
  assert.equal(await runtime.done, 0); tunnel.stop(); assert.equal(tunnelChild.killed, true);
});

test('crash retries are bounded and launch failure never pretends readiness', async (t) => {
  let starts = 0;
  const runtime = superviseServer({ root: temp(t), port: 3000, env: {}, log() {}, restartDelay: 1, maxRestarts: 1,
    probe: async () => ({ state: 'busy' }), spawnImpl() { const c = child(++starts); setImmediate(() => { c.exitCode = 1; c.emit('exit', 1); }); return c; } });
  await assert.rejects(runtime.ready, /连续启动失败/); assert.equal(await runtime.done, 1); assert.equal(starts, 2);
});

test('ready IPC with a failed health probe never reports a successful start', async (t) => {
  let reports = 0;
  const runtime = superviseServer({ root: temp(t), port: 3000, env: {}, log() {}, maxRestarts: 0, healthTimeout: 40,
    probe: async () => ({ state: 'busy' }), onHealthy: () => reports++, spawnImpl() {
      const c = child(123); setImmediate(() => c.emit('message', { t: 'sp.lifecycle', action: 'ready', pid: c.pid })); return c;
    } });
  await assert.rejects(runtime.ready); assert.equal(await runtime.done, 1); assert.equal(reports, 0);
});

test('legacy release without lifecycle IPC is accepted only with its build on a previously vacant port', async (t) => {
  const root = temp(t); let started = false;
  const runtime = superviseServer({ root, port: 3000, env: {}, log() {}, requestStop: async () => ({ ok: false }),
    probe: async () => started ? { state: 'ours', health: { build: computeBuildTag(root) } } : { state: 'free' },
    spawnImpl() { started = true; return child(456); } });
  await runtime.ready; runtime.stop(); assert.equal(await runtime.done, 0);
});

test('recovery-required status blocks automatic respawn and releases the runtime lease', async (t) => {
  const root = temp(t); fs.mkdirSync(path.join(root, 'logs'));
  fs.writeFileSync(path.join(root, 'logs/release-update-status.json'), '{"state":"recovery-required"}');
  const runtime = superviseServer({ root, port: 3000, env: {}, log() {}, spawnImpl: () => assert.fail('must not respawn') });
  await assert.rejects(runtime.ready, /离线恢复/); assert.equal(await runtime.done, 1);
  const lease = acquireLease(root, 'runtime-3000'); assert.equal(lease.owned, true); lease.release();
});
