// SP_E2E=1 node --test --test-concurrency=1 test/ui/replay-storage.e2e.test.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import path from 'node:path';
import { createStaticHandler } from '../../server/http/static.js';
import { CHROME, hasChrome } from '../e2e/client.mjs';
import { sampleReplay } from '../helpers/replayFixture.js';

test('replay IndexedDB migration, concurrent tabs, quotas, rollback and private notes', {
  skip: process.env.SP_E2E !== '1' || !hasChrome(), timeout: 90000,
}, async () => {
  const serve = createStaticHandler({ publicDir: path.resolve('public'), sharedDir: path.resolve('shared'), dataDir: path.resolve('data') });
  const server = createServer((req, res) => {
    if (req.url === '/') return res.end('<!doctype html><title>Replay storage</title>');
    return serve(req, res, req.url, '');
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  let browser;
  const errors = [];
  try {
    const puppeteer = (await import('puppeteer-core')).default;
    browser = await puppeteer.launch({ executablePath: CHROME, headless: true,
      args: ['--no-first-run', '--disable-background-networking', '--mute-audio', '--edge-skip-compat-layer-relaunch'] });
    const tab = async () => {
      const page = await browser.newPage();
      page.on('pageerror', err => errors.push(err.message));
      await page.goto('http://127.0.0.1:' + server.address().port);
      await page.evaluate(async pkg => {
        const api = await import('/js/battle/replayStore.js');
        window.api = api;
        window.storage = api.createReplayStorage({ maxCount: 1 });
        window.sample = (id, at = 1) => ({ ...pkg, id, recordedAt: at });
        window.note = replay => api.replayNoteKey(replay, 0);
        window.bodyReads = [];
        for (const method of ['getAll', 'get', 'openCursor']) {
          const original = IDBObjectStore.prototype[method];
          IDBObjectStore.prototype[method] = function (...args) {
            if (this.name === 'replays') window.bodyReads.push(method);
            return original.apply(this, args);
          };
        }
      }, sampleReplay());
      return page;
    };
    const a = await tab();
    // Simulate a v1 installation. The single migration cursor must be the only eager body read.
    await a.evaluate(() => new Promise((resolve, reject) => {
      const req = indexedDB.open('stronghold_replays_v1', 1);
      req.onupgradeneeded = () => req.result.createObjectStore('replays', { keyPath: 'id' }).put(window.sample('old'));
      req.onerror = () => reject(req.error);
      req.onsuccess = () => { req.result.close(); resolve(); };
    }));
    assert.deepEqual(await a.evaluate(async () => {
      const { storage, note, bodyReads } = window;
      const [meta] = await storage.refreshIndex();
      const old = await storage.load('old');
      localStorage.setItem(note(old), 'old');
      return [meta.id, meta.battleCount, meta.byteSize > 0, old.battles.length, bodyReads.splice(0)];
    }), ['old', 1, true, 1, ['openCursor', 'get']]);
    const b = await tab();
    await b.evaluate(() => window.storage.refreshIndex());
    const save = (p, id) => p.evaluate(id => window.storage.save(window.sample(id)), id);
    assert.deepEqual(await Promise.all([save(a, 'a'), save(b, 'b')]), [true, true]);
    const ids = await a.evaluate(async () => (await window.storage.refreshIndex()).map(m => m.id));
    assert.equal(ids.length, 1);
    assert.equal(await a.evaluate(() => localStorage.getItem(window.note(window.sample('old')))), null);
    await b.waitForFunction(id => window.api.replayIndexStore.get().ids.join() === id, {}, ids[0]);
    assert.deepEqual(await a.evaluate(async () => {
      const { api, storage, sample, note } = window;
      await Promise.all([storage.save(sample('x')), storage.save(sample('y'))]);
      const old = note(sample('y')), replacement = note(sample('y', 2));
      localStorage.setItem(old, 'before');
      localStorage.setItem(replacement, 'after');
      await storage.save(sample('y', 2));
      await storage.save(sample('y', 2));
      // Fail after both deletes and the body put, before the summary put.
      const put = IDBObjectStore.prototype.put;
      IDBObjectStore.prototype.put = function (...args) {
        if (this.name === 'metas') throw new Error('injected failure');
        return put.apply(this, args);
      };
      let ok;
      try { ok = await storage.save(sample('z')); } finally { IDBObjectStore.prototype.put = put; }
      const before = [ok, api.replayIndexStore.get().ids, localStorage.getItem(old), localStorage.getItem(replacement)];
      const del = IDBObjectStore.prototype.delete;
      IDBObjectStore.prototype.delete = function (...args) {
        if (this.name === 'metas') throw new Error('injected delete failure');
        return del.apply(this, args);
      };
      try { before.push(await storage.remove('y')); } finally { IDBObjectStore.prototype.delete = del; }
      before.push(localStorage.getItem(replacement));
      before.push((await storage.load('y')).recordedAt, await storage.load('z'), window.bodyReads.splice(0));
      const [meta] = await storage.refreshIndex();
      const byBytes = api.createReplayStorage({ maxTotalBytes: meta.byteSize });
      before.push(await byBytes.save(sample('too-large')), await byBytes.save(sample('z', 3)));
      before.push(localStorage.getItem(replacement), api.replayIndexStore.get().ids);
      return before;
    }), [false, ['y'], null, 'after', false, 'after', 2, null, ['get', 'get'], false, true, null, ['z']]);
    assert.deepEqual(await a.evaluate(async () => {
      const { api, sample, note, bodyReads } = window;
      const db = api.replayStorage;
      const key = note(sample('z', 3));
      localStorage.setItem(key, 'mark');
      await Promise.all([db.remove('z'), db.save(sample('other'))]);
      await db.save(sample('z', 3));
      const out = [localStorage.getItem(key), (await db.refreshIndex()).map(m => m.id)];
      localStorage.setItem(key, 'another mark');
      localStorage.setItem('unrelated', 'safe');
      await db.clearAll();
      out.push(localStorage.getItem(key), localStorage.getItem('unrelated'));
      for (let i = 0; i < 50; i++) {
        const n = [16, 17, 20][i % 3], pkg = sample(String(i), i);
        pkg.players = Array.from({ length: n }, (_, seat) => ({ seat, playerId: 'p_' + seat }));
        if (!await db.save(pkg)) throw new Error('failed at ' + i);
        if (i === 11 || i === 49) out.push((await db.refreshIndex()).length);
      }
      out.push(bodyReads.splice(0));
      for (const id of ['0', '1', '2']) {
        const pkg = await db.load(id);
        out.push((await api.parseReplayInput(api.serializeReplayFile(pkg))).players.length);
      }
      return out;
    }), [null, ['z', 'other'], null, 'safe', 12, 50, [], 16, 17, 20]);
    assert.deepEqual(await b.evaluate(() => window.bodyReads), []);
    assert.deepEqual(errors, []);
  } finally {
    await browser?.close();
    server.close();
  }
});
