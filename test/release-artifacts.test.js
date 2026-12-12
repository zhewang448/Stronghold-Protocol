import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { APP_VERSION } from '../shared/constants.js';
import { RELEASE_TAG } from '../server/release-version.js';
import { releaseArtifactNames } from '../server/release-artifacts.js';
import { pickReleaseAsset, pickReleaseUpdateAsset } from '../server/release-update.js';
import { SIGNATURE_ASSET, SUMS_ASSET, signSums } from '../server/release-signing.js';
import { assetPackName, build, buildUpdate, readBases } from '../tools/package.mjs';
import { splitRelease } from '../tools/split-release.mjs';
import { sign, verify } from '../tools/release-sign.mjs';
import { put, read, sha } from './helpers/release-fixture.js';

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sp-artifacts-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const out = path.join(root, 'out');
  fs.mkdirSync(out);
  const pair = crypto.generateKeyPairSync('ed25519');
  const keys = [pair.publicKey.export({ format: 'der', type: 'spki' }).toString('base64')];
  const seal = (tag, sums) => {
    put(out, SUMS_ASSET, sums);
    put(out, SIGNATURE_ASSET, signSums(tag, sums, pair.privateKey));
  };
  return { root, out, pair, keys, seal };
}

test('extension builds feed split, signature verification and installer selection without renaming', async t => {
  const { root, out, pair, keys } = fixture(t);
  const src = path.join(root, 'src');
  const version = APP_VERSION, tag = RELEASE_TAG;
  const code = {
    'package.json': JSON.stringify({ version }), 'server/index.js': '// server',
    'scripts/launch.mjs': '// launch', 'scripts/host-launcher.mjs': '// host',
  };
  const art = {
    'data/assets.json': '{"image":"/assets/common.png"}', 'public/assets/common.png': 'common',
    'data/local-assets.json': '{"scene":"/assets/local/scene.png"}', 'public/assets/local/scene.png': 'scene',
    'data/local-fx.json': '{"effect":"/assets/local/fx/example.png"}', 'public/assets/local/fx/example.png': 'effect',
  };
  for (const [name, value] of Object.entries({ ...code, ...art })) put(src, name, value);
  const plan = { version, tracked: Object.keys(code), files: [...Object.keys(code), ...Object.keys(art)], problems: [] };
  const opts = { out, install: false, log() {}, env: {} };
  const full = build(src, plan, opts);
  const lite = build(src, { ...plan, lite: true, files: plan.tracked }, opts);
  const split = splitRelease(full.zipPath, tag, out);
  const bases = readBases([full.zipPath], version, { tag });
  const update = buildUpdate(src, plan, bases, opts);
  const example = `${assetPackName(version)}.zip`;
  put(out, example, 'import only');
  const file = path.join(root, 'fixture.pem');
  fs.writeFileSync(file, pair.privateKey.export({ format: 'pem', type: 'pkcs8' }));
  const signed = await sign(tag, out, { file, keys });
  assert.deepEqual(await verify(tag, out, { keys }), signed);
  const release = { tag_name: tag, assets: fs.readdirSync(out).map(name => ({ name })) };
  assert.equal(pickReleaseAsset(release)?.name, path.basename(full.zipPath));
  assert.equal(pickReleaseUpdateAsset(release)?.name, path.basename(update.zipPath));
  assert.equal(pickReleaseAsset({ assets: [{ name: example }] }), undefined);
  assert.ok(!signed.includes(example));
  assert.equal(path.basename(lite.zipPath), `Stronghold-Protocol-${tag}-lite.zip`);
  assert.equal(path.basename(full.zipPath), `Stronghold-Protocol-${tag}-assets.zip`);
  assert.equal(split.index, `Stronghold-Protocol-${tag}-art-index.json`);
  const index = releaseArtifactNames(tag).updateIndex;
  assert.equal(JSON.parse(read(out, index)).archive, path.basename(update.zipPath));
  for (const name of [full.zipPath, lite.zipPath, update.zipPath, index, split.index, ...Object.values(split.groups)]) {
    assert.ok(signed.includes(path.basename(name)), name);
  }
});

test('verify checks both directions of the signed inventory, including metadata and optional groups', async t => {
  const { out, keys, seal } = fixture(t);
  const tag = 'v0.2.5-extended.9';
  const { lite, groups, artIndex, update, updateIndex, migration } = releaseArtifactNames(tag);
  const names = [lite, groups.common, artIndex, update, updateIndex, migration].sort();
  for (const name of names) put(out, name, name);
  put(out, releaseArtifactNames('v0.2.5-extended.8').lite, 'other tag');
  const sums = names.map(name => `${sha(name)} *${name}\r\n`).join('');
  seal(tag, sums);
  assert.deepEqual(await verify(tag, out, { keys }), names);
  for (const name of names) {
    fs.unlinkSync(path.join(out, name));
    await assert.rejects(verify(tag, out, { keys }), /missing/);
    put(out, name, name);
  }
  put(out, groups.dynamic, 'extra');
  await assert.rejects(verify(tag, out, { keys }), /unsigned/);
  fs.unlinkSync(path.join(out, groups.dynamic));
  seal(tag, sums + `${sha(lite)}  ${lite}\n`);
  await assert.rejects(verify(tag, out, { keys }), /duplicate/);
  seal(tag, sums + 'invalid line');
  await assert.rejects(verify(tag, out, { keys }), /invalid checksum/);
  seal(tag, '');
  await assert.rejects(verify(tag, out, { keys }), /empty/);
  seal(tag, sums);
  for (const name of names) fs.unlinkSync(path.join(out, name));
  await assert.rejects(verify(tag, out, { keys }), /missing/);
});

test('launcher-only signatures require the matching launcher and cannot stand in for a game', async t => {
  const { out, keys, seal } = fixture(t);
  const tag = 'launcher-v1.2.3', archive = 'StrongholdProtocolLauncher-v1.2.3-win-x64.zip';
  const sums = `${sha(archive)}  ${archive}\n`;
  put(out, archive, archive);
  put(out, 'StrongholdProtocolLauncher-v1.2.4-win-x64.zip', 'other launcher');
  seal(tag, sums);
  assert.deepEqual(await verify(tag, out, { keys }), [archive]);
  seal(RELEASE_TAG, sums);
  await assert.rejects(verify(RELEASE_TAG, out, { keys }), /missing game archive/);
  fs.unlinkSync(path.join(out, archive));
  seal(tag, sums);
  await assert.rejects(verify(tag, out, { keys }), /missing launcher archive/);
});
