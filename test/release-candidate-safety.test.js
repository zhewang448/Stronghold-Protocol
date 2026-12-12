import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { probeRelease, waitReleaseHealth } from '../server/release-health.js';
import { createReleaseUpdater, downloadAndStage } from '../server/release-update.js';
import { applyReleaseStage } from '../server/release-install.js';
import { restoreReleaseBackup } from '../server/update-backups.js';
import { RELEASE_TAG } from '../server/release-version.js';
import { APP_VERSION } from '../shared/constants.js';
import { archive, files, healthServerSource, manifest, put, read, releaseFor, signRelease, tag } from './helpers/release-fixture.js';

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sp-release-candidate-'));
  t.after(() => fs.promises.rm(root, { recursive: true, force: true, maxRetries: 10 }));
  put(root, 'package.json', files['package.json']);
  return root;
}

test('the pre-swap installer uses the candidate season registry and fingerprint algorithm on disk', async t => {
  const root = fixture(t);
  put(root, 'shared/versions.js', 'export const VERSIONS = [{id:"old"}, {id:"new",dir:"versions/new"}];');
  put(root, 'server/http/buildTag.js', `import path from 'node:path';
    export function computeBuildTag(root, { servedVersionDirs }) {
      return servedVersionDirs.includes(path.join(root, 'data/versions/new')) ? 'next' : 'prior';
    }`);
  for (const [enabled, build] of [[['old', 'new'], 'next'], [['old'], 'prior']]) {
    const source = healthServerSource(0).replace('build:computeBuildTag(root)', JSON.stringify({ build, versions: { enabled } }).slice(1, -1));
    put(root, 'server/index.js', source);
    assert.deepEqual(await probeRelease(root, { app: APP_VERSION, timeout: 10000 }), { app: APP_VERSION, build });
  }
  for (const [enabled, error] of [[['unknown'], /未知玩法版本/], [['new'], /构建指纹/]]) {
    const mock = t.mock.method(globalThis, 'fetch', async () => Response.json({ ok: true, app: APP_VERSION, versions: { enabled }, build: 'prior' }));
    try { await assert.rejects(waitReleaseHealth(root, 1, { app: APP_VERSION, timeout: 1200 }), error); }
    finally { mock.mock.restore(); }
  }
});

test('same-tag repair schedules only art, leaves program and launcher intact, and backs up only changed art', async t => {
  const zip = archive([['Stronghold-Protocol/public/assets/fix.png', 'replacement']]);
  const release = releaseFor(zip, RELEASE_TAG);
  const { keys, sig, sums } = signRelease(release, zip);
  const launcher = 'StrongholdProtocolLauncher-v1.0.0-win-x64.zip';
  release.assets.push({ name: launcher, browser_download_url: release.assets[0].browser_download_url.replace(/[^/]+$/, launcher) });
  for (const kind of ['source', 'worktree', 'modified', 'stock']) {
    const root = fixture(t);
    const local = { ...files, 'public/js/custom.js': 'custom', 'logs/release-version.json': 'original', 'logs/admin-settings.json': 'settings' };
    if (kind !== 'stock') local['server/index.js'] = '// local override';
    if (kind === 'worktree') local['.git'] = 'gitdir: ../repo/.git/worktrees/example';
    if (kind === 'modified' || kind === 'stock') local['MANIFEST.json'] = manifest(files);
    for (const [rel, content] of Object.entries(local)) put(root, rel, content);
    put(root, 'public/assets/fix.png', 'old');
    const updater = createReleaseUpdater({ root, onReady() {}, log: { warn() {} },
      fetchImpl: async url => {
        assert.ok(!url.endsWith(launcher));
        if (url.includes('?per_page=')) return Response.json([release]);
        return new Response(url.endsWith('.sig') ? sig : url.endsWith('.txt') ? sums : zip);
      },
      stageRelease: opts => downloadAndStage({ ...opts, keys, platform: 'win32' }),
      schedule: async opts => { scheduled = opts; throw new Error('intercept'); },
    });
    let scheduled;
    await updater.check();
    assert.match(updater.install({ tag: RELEASE_TAG }).error, /当前版本/);
    updater.install({ tag: RELEASE_TAG, repairAssets: true, includeDynamic: true });
    for (let i = 0; i < 500 && updater.status().state !== 'error'; i++) await new Promise(resolve => setTimeout(resolve, 10));
    assert.equal(scheduled?.repairAssets, true, updater.status().error);
    const options = { from: RELEASE_TAG, to: scheduled.tag, assetsOnly: scheduled.repairAssets };
    assert.throws(() => applyReleaseStage(root, scheduled.stage, { ...options, to: tag }), /当前版本/);
    put(root, 'UPDATE.json', '{}');
    assert.throws(() => applyReleaseStage(root, scheduled.stage, options), /待处理/);
    fs.unlinkSync(path.join(root, 'UPDATE.json'));
    const result = applyReleaseStage(root, scheduled.stage, options);
    assert.equal(read(root, 'public/assets/fix.png'), 'replacement');
    const record = JSON.parse(read(result.backup, 'restore.json'));
    assert.deepEqual(record.files.sort(), ['data/assets.json', 'public/assets/fix.png']);
    assert.deepEqual(record.launchers, []);
    for (const [rel, content] of Object.entries(local)) assert.equal(read(root, rel), content, kind + ' ' + rel);
    assert.equal(fs.existsSync(path.join(root, 'MANIFEST.json')), 'MANIFEST.json' in local);
    put(root, 'logs/release-version.json', 'newer record');
    restoreReleaseBackup(root, path.basename(result.backup));
    assert.equal(read(root, 'public/assets/fix.png'), 'old');
    assert.equal(read(root, 'logs/release-version.json'), 'newer record');
  }
});
