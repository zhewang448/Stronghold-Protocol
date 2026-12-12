import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createAssets, isLowMemDevice } from '../../public/js/assets.js';
import { AudioManager } from '../../public/js/audio.js';
import {
  holdSceneStage, loadScenePack, releaseSceneStage, resetBoardPack, sceneCacheLimit,
  SCENE_VERSION, SCENE_VERTEX_BYTES,
} from '../../public/js/render/board3d/load.js';

const MiB = 1024 * 1024;
const phone = { navigator: { maxTouchPoints: 5 }, screen: { width: 844, height: 390 } };
const tablet = { ...phone, screen: { width: 1024, height: 768 } };

test('scene, image, Spine and PCM budgets follow reported RAM first, then coarse pointer and short side', async () => {
  for (const [win, low] of [
    [{ navigator: { deviceMemory: 4 } }, true],
    [{ navigator: { deviceMemory: 16 } }, false],
    [{ ...phone, navigator: { deviceMemory: 8, maxTouchPoints: 5 } }, false],
    [phone, true], [tablet, false], [{ navigator: {} }, false],
    [{ ...phone, matchMedia: () => ({ matches: false }) }, false],
  ]) {
    assert.equal(isLowMemDevice(win), low);
    assert.equal(sceneCacheLimit(win), low ? 1 : 3);
    const assets = createAssets({ win, manifest: {}, loadImage: async (src) => ({ src }) });
    assert.equal(assets.spine.cache.max, low ? 22 : 48);
    assert.equal(assets.spine.cache.maxIdleWeight, (low ? 16 : 48) * MiB);
    const urls = Array.from({ length: 181 }, (_, i) => '/i' + i);
    for (const url of urls) await assets.image(url);
    assert.deepEqual(urls.filter((u) => assets.imageNow(u)), urls.slice(low ? -96 : -180));
    const audio = new AudioManager({ win });
    assert.equal(audio.maxBuffers, low ? 72 : 180);
    assert.equal(audio.maxBufferBytes, (low ? 20 : 64) * MiB);
  }
});

test('low-memory PCM trimming preserves active music and evicts oversized idle tracks before older cues', () => {
  const audio = new AudioManager({ win: phone });
  audio.bgm = { loopUrl: 'playing' };
  for (const [url, size] of [['playing', 32], ['cue', 4], ['idle', 7]]) {
    audio.buffers.set(url, Promise.resolve({}));
    audio.bufBytes.set(url, size * MiB);
  }
  audio._trimBuffers();
  assert.deepEqual([...audio.buffers.keys()], ['playing', 'cue']);
  assert.deepEqual([...audio.bufBytes.keys()], ['playing', 'cue']);
});

test('image LRU prefers settled heavy images, keeps live references and coalesces even explicit retries', async () => {
  const pending = Promise.withResolvers();
  const failures = [];
  let attempts = 0;
  const assets = createAssets({
    imageMax: 3,
    cosmetics: { apply: (m) => m, subscribe() {}, fail: (url) => failures.push(url) },
    loadImage: async (src) => {
      if (src === '/pending') return pending.promise;
      if (src === '/retry' && ++attempts === 1) throw new Error('transient');
      return { src };
    },
  });
  await assets.image('/a');
  const lightmap = await assets.image('/scene/stage/lm0.png');
  await assets.image('/b');
  assert.ok(assets.imageNow('/a'));
  const first = assets.image('/pending');
  assert.equal(assets.imageNow(lightmap.src), null);
  assert.equal(lightmap.src, '/scene/stage/lm0.png');
  await assets.image('/c');
  assert.ok(assets.imageNow('/a'));
  assert.equal(assets.imageNow('/b'), null);
  assert.equal(assets.image('/pending', { retry: true }), first);
  pending.resolve({ src: '/pending' });
  assert.equal(await first, assets.imageNow('/pending'));
  assert.equal(await assets.image('/retry'), null);
  assert.equal(await assets.image('/retry'), null);
  assert.deepEqual(failures, ['/retry']);
  const retry = assets.image('/retry', { retry: true });
  assert.equal(retry, assets.image('/retry', { retry: true }));
  assert.equal((await retry).src, '/retry');
  assert.equal(attempts, 2);
});

// A single triangle in the extracted scene.bin format, with no optional textures.
function scenes(t) {
  resetBoardPack();
  t.after(resetBoardPack);
  const bin = new ArrayBuffer(3 * SCENE_VERTEX_BYTES + 6);
  new Uint16Array(bin, 3 * SCENE_VERTEX_BYTES).set([0, 1, 2]);
  const doc = { version: SCENE_VERSION, chunks: [{ verts: 3, tris: 1, material: 'm' }], binBytes: bin.byteLength };
  t.mock.method(globalThis, 'fetch', async () => ({ ok: true, json: async () => doc, arrayBuffer: async () => bin }));
  return { local: async () => ({}), localUrl: (group, name) => '/' + group + '/' + name, image: async () => null };
}

test('a failed scene retries, a cache hit refreshes recency and a slow older request cannot evict newer stages', async (t) => {
  const assets = scenes(t);
  const opts = { max: 2 };
  assert.equal(await loadScenePack(null, 'a', opts), null);
  const a = await loadScenePack(assets, 'a', opts);
  assert.ok(a);
  const wait = Promise.withResolvers();
  const slow = loadScenePack({ ...assets, local: () => wait.promise }, 'slow', opts);
  assert.equal(loadScenePack(assets, 'slow', opts), slow);
  assert.equal(await loadScenePack(null, 'a', opts), a);
  const b = await loadScenePack(assets, 'b', opts);
  wait.resolve({});
  assert.ok(await slow);
  assert.equal(await loadScenePack(null, 'slow', opts), null);
  assert.equal(await loadScenePack(null, 'a', opts), a);
  assert.equal(await loadScenePack(null, 'b', opts), b);
});

test('shared live views pin their own stages and the last release also discards late completions', async (t) => {
  const assets = scenes(t);
  const opts = { win: phone };
  const left = {}, right = {};
  holdSceneStage(left, 'a');
  holdSceneStage(right, 'a');
  const a = await loadScenePack(assets, 'a', opts);
  holdSceneStage(left, 'b');
  const b = await loadScenePack(assets, 'b', opts);
  assert.ok(a && b);
  assert.equal(await loadScenePack(null, 'a', opts), a);
  releaseSceneStage(right, 1);
  assert.equal(await loadScenePack(null, 'a', opts), null);
  assert.equal(await loadScenePack(null, 'b', opts), b);
  const late = loadScenePack(assets, 'c', opts);
  releaseSceneStage(left, 1);
  assert.ok(await late);
  assert.equal(await loadScenePack(null, 'b', opts), null);
  assert.equal(await loadScenePack(null, 'c', opts), null);
});
