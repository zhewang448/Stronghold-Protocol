import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { APP_VERSION } from '../shared/constants.js';
import { RELEASE_TAG } from '../server/release-version.js';
import { releaseArtifactNames } from '../server/release-artifacts.js';
import { downloadAndStage } from '../server/release-update.js';
import { signSums } from '../server/release-signing.js';
import { archive, files, manifest, put, read, sha, storedZip, tag as middle } from './helpers/release-fixture.js';
import { build } from '../tools/package.mjs';

const target = middle.replace(/\d+$/, n => String(Number(n) + 1));

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sp-migration-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  put(root, 'package.json', files['package.json']);
  const pair = crypto.generateKeyPairSync('ed25519');
  const keys = [pair.publicKey.export({ format: 'der', type: 'spki' }).toString('base64')];
  const responses = new Map(), calls = [];
  const release = (tag, { from, requiresStartup, requiredTag, split = true, indexed = true, manual = false } = {}) => {
    const names = releaseArtifactNames(tag);
    const meta = { format: 1, tag };
    const data = { [names.full]: archive([['Stronghold-Protocol/public/assets/pad.bin', Buffer.alloc(4096)]]) };
    if (split) {
      data[names.lite] = archive();
      data[names.artIndex] = JSON.stringify({ ...meta, app: APP_VERSION, groups: { common: names.groups.common },
        files: { 'data/assets.json': { size: 2, sha256: sha('{}'), group: 'common' } } });
    }
    if (from) {
      const art = { 'data/assets.json': '{}' };
      const shipped = { ...files, ...art };
      const update = { ...meta, app: APP_VERSION, from: [APP_VERSION], fromTags: [from], requiresStartup, removed: [],
        count: Object.keys(shipped).length, bytes: Object.values(shipped).reduce((n, value) => n + Buffer.byteLength(value), 0),
        files: JSON.parse(manifest(shipped)).files, art: JSON.parse(manifest(art)).files };
      if (manual) { delete update.tag; delete update.art; delete update.fromTags; }
      const delta = { ...shipped, 'UPDATE.json': JSON.stringify(update), 'MANIFEST.json': manifest(files) };
      const zip = storedZip(Object.entries(delta).map(([rel, body]) => ['Stronghold-Protocol/' + rel, body]));
      data[names.update] = zip;
      if (indexed) data[names.updateIndex] = JSON.stringify({ ...meta, fromTags: [from], requiresStartup,
        archive: names.update, size: zip.length, sha256: sha(zip) });
    }
    if (requiredTag) data[names.migration] = JSON.stringify({ ...meta, requiredTag, requiresStartup: false });
    const sums = Object.entries(data).map(([name, bytes]) => sha(bytes) + '  ' + name + '\n').join('');
    data['SHA256SUMS.txt'] = sums;
    data['SHA256SUMS.txt.sig'] = signSums(tag, sums, pair.privateKey);
    const assets = Object.entries(data).map(([name, bytes]) => {
      const url = 'https://github.com/zhewang448/Stronghold-Protocol/releases/download/' + tag + '/' + name;
      responses.set(url, bytes);
      return { name, size: Buffer.byteLength(bytes), browser_download_url: url };
    });
    return { tag_name: tag, assets };
  };
  const stage = (item, releases, includeDynamic) => downloadAndStage({
    root, release: item, releases, includeDynamic, keys, platform: 'linux', fetchImpl: async url => {
      calls.push(url);
      assert.ok(responses.has(url), url);
      return new Response(responses.get(url));
    },
  });
  return { root, release, calls, stage };
}

test('required intermediate migration applies before picking a delta, a split package or a full archive', async t => {
  const { release, stage, calls } = fixture(t);
  const required = release(middle, { from: RELEASE_TAG, requiresStartup: true });
  for (const options of [{ from: middle }, { split: false }]) {
    const final = release(target, options);
    for (const dynamic of [true, false]) {
      await assert.rejects(stage(final, [final, required], dynamic), { code: 'UPDATE_REQUIRES_STARTUP', requiredTag: middle });
    }
  }
  assert.ok(!calls.some(url => url.endsWith('.zip')));
  for (const dynamic of [true, false]) assert.equal((await stage(required, [required], dynamic)).tag, middle);
});

test('full-only targets still check a legacy signed intermediate archive before staging', async t => {
  const { release, stage, calls } = fixture(t);
  const required = release(middle, { from: RELEASE_TAG, requiresStartup: true, indexed: false });
  const final = release(target, { split: false });
  for (const dynamic of [true, false]) {
    calls.length = 0;
    await assert.rejects(stage(final, [required, final], dynamic), { code: 'UPDATE_REQUIRES_STARTUP', requiredTag: middle });
    assert.deepEqual(calls.filter(url => url.endsWith('.zip')).map(url => path.basename(url)), [releaseArtifactNames(middle).update]);
  }
});

test('old manual-only archives cannot become delta edges or prevent a valid full upgrade', async t => {
  const { release, stage, calls } = fixture(t);
  const prior = release(middle, { from: RELEASE_TAG, manual: true, indexed: false });
  const final = release(target, { from: middle, split: false });
  const staged = await stage(final, [prior, final], true);
  assert.equal(staged.asset, releaseArtifactNames(target).full);
  assert.deepEqual(calls.filter(url => url.endsWith('.zip')).map(url => path.basename(url)),
    [releaseArtifactNames(middle).update, releaseArtifactNames(target).full]);
});

test('signed prerequisite works without the intermediate listing and cannot be omitted from the assets list', async t => {
  const { release, stage, calls } = fixture(t);
  const final = release(target, { requiredTag: middle });
  for (const dynamic of [false, true]) {
    await assert.rejects(stage(final, [], dynamic), { code: 'UPDATE_REQUIRES_STARTUP', requiredTag: middle });
  }
  final.assets = final.assets.filter(a => !a.name.endsWith('-migration.json'));
  await assert.rejects(stage(final, [], true), /缺少签名清单/);
  assert.ok(!calls.some(url => url.endsWith('.zip')));
});

test('Lite and full builds share the signed prerequisite file', t => {
  const { root } = fixture(t);
  const src = path.join(root, 'src'), out = path.join(root, 'out');
  const program = { ...files, 'scripts/launch.mjs': '// launch', 'scripts/host-launcher.mjs': '// host' };
  for (const [name, content] of Object.entries(program)) put(src, name, content);
  const plan = { version: APP_VERSION, tracked: Object.keys(program), files: Object.keys(program), problems: [] };
  const env = { SP_UPDATE_REQUIRES_STARTUP: '1', SP_UPDATE_REQUIRED_TAG: 'v0.0.1' };
  for (const lite of [false, true]) {
    build(src, { ...plan, lite }, { out, install: false, log() {}, env });
    assert.deepEqual(JSON.parse(read(out, releaseArtifactNames(RELEASE_TAG).migration)),
      { format: 1, tag: RELEASE_TAG, requiresStartup: true, requiredTag: 'v0.0.1' });
  }
});
