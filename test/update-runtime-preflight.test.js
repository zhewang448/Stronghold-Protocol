import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { applyPendingUpdate, checkInstall, parseManifest } from '../server/update.js';
import { build, runtimeToolFiles } from '../tools/package.mjs';
import { updateText } from '../tools/package-update.mjs';
import { manifest, put, read } from './helpers/release-fixture.js';

const app = '9.9.9';
const pending = updateText({ app, from: ['9.9.8'], files: new Map(), removed: [] });
const log = { log() {}, warn() {}, error() {} };
const source = rel => fs.readFileSync(new URL('../' + rel, import.meta.url), 'utf8');
const run = (cwd, entry = 'server/index.js', probe = '') => spawnSync(process.execPath, [entry], {
  cwd, encoding: 'utf8', timeout: 10000, windowsHide: true, env: { ...process.env, SP_UPDATE_PROBE: probe },
});

function temp(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sp-runtime-check-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return root;
}

test('package records transitive runtime tools and update helpers, and checks them before renaming UPDATE.json', t => {
  const root = temp(t), src = path.join(root, 'src');
  const files = {
    'package.json': JSON.stringify({ version: app, type: 'module' }),
    'server/index.js': source('server/index.js'),
    'server/update.js': source('server/update.js'),
    'server/start-server.js': "import '../tools/assets/sources.mjs';",
    'server/http/boot.js': 'export function runMain() {}',
    'scripts/apply-release-update.mjs': "import '../tools/extra.mjs';",
    'scripts/recover-release.mjs': '// recovery',
    'tools/assets/sources.mjs': "export * from './support.mjs';",
    'tools/assets/support.mjs': "import './sources.mjs';",
    'tools/extra.mjs': '// installer dependency',
    'tools/setup.mjs': '// optional setup', 'docs/DEPLOY.md': 'guide',
  };
  for (const [rel, value] of Object.entries(files)) put(src, rel, value);
  const all = Object.keys(files);
  const { stage } = build(src, { version: app, tracked: all, files: all, problems: [] },
    { out: path.join(root, 'out'), keepStage: true, install: false, env: {}, log() {} });
  const required = ['scripts/apply-release-update.mjs', 'scripts/recover-release.mjs', 'tools/assets/sources.mjs',
    'tools/assets/support.mjs', 'tools/extra.mjs'];
  const current = JSON.parse(read(stage, 'MANIFEST.json'));
  assert.deepEqual(current.runtimeTools, required);
  for (const bad of [false, ['../bad'], ['tools/absent.mjs'], [required[0], required[0]]]) {
    assert.throws(() => parseManifest(JSON.stringify({ ...current, runtimeTools: bad })), /runtimeTools/);
  }
  put(stage, 'UPDATE.json', pending);
  for (const rel of required) {
    fs.unlinkSync(path.join(stage, rel));
    const result = applyPendingUpdate(stage, { log });
    assert.equal(result.state, 'failed');
    assert.deepEqual(result.fatal, [rel]);
    assert.equal(result.passed, result.checked - 1);
    assert.deepEqual(checkInstall(stage).runtime, [rel]);
    assert.equal(read(stage, 'UPDATE.json'), pending);
    put(stage, rel, files[rel]);
  }
  put(stage, 'tools/extra.mjs', '// changed');
  assert.deepEqual(applyPendingUpdate(stage, { log }).fatal, ['tools/extra.mjs']);
  put(stage, 'tools/extra.mjs', files['tools/extra.mjs']);
  for (const rel of ['docs/DEPLOY.md', 'tools/setup.mjs']) fs.unlinkSync(path.join(stage, rel));
  const lines = [];
  const applied = applyPendingUpdate(stage, { log: { ...log, log: line => lines.push(line) } });
  assert.equal(applied.state, 'applied');
  assert.deepEqual(applied.notes, ['docs/DEPLOY.md', 'tools/setup.mjs']);
  assert.equal(applied.passed, applied.checked - 2);
  assert.ok(lines.some(line => line.includes(`${applied.passed}/${applied.checked} files verified`)));
  assert.equal(read(stage, '.update-applied.json'), pending);
  assert.throws(() => runtimeToolFiles(src, new Set(all.filter(rel => rel !== 'tools/extra.mjs'))), /missing runtime dependency/);
});

test('the server API and admin can load together in a fresh ESM process without starting a listener', () => {
  // A warm module cache masks the unsettled top-level await on Node 22.23.5.
  const child = spawnSync(process.execPath, ['--input-type=module', '--eval', `
    import assert from 'node:assert/strict';
    import { startServer } from './server/index.js';
    import { startAdmin } from './server/admin.js';
    assert.equal(typeof startServer, 'function');
    assert.equal(typeof startAdmin, 'function');
  `], { cwd: new URL('../', import.meta.url), encoding: 'utf8', timeout: 30000, windowsHide: true });
  assert.ifError(child.error);
  assert.equal(child.status, 0, child.stderr);
});

test('legacy startup rejects a missing static import before loading the app and respects recovery and probe modes', t => {
  const root = temp(t);
  const files = {
    'package.json': JSON.stringify({ version: app, type: 'module' }),
    'server/index.js': source('server/index.js'), 'server/update.js': source('server/update.js'),
    'server/start-server.js': "import '../tools/assets/sources.mjs'; console.log('application loaded');",
    'server/http/boot.js': 'export function runMain() {}',
    'tools/assets/sources.mjs': '// sources',
    'scripts/apply-release-update.mjs': '// installer', 'scripts/recover-release.mjs': '// recovery',
  };
  for (const [rel, body] of Object.entries(files)) if (!rel.startsWith('tools/') && !rel.startsWith('scripts/')) put(root, rel, body);
  put(root, 'MANIFEST.json', manifest(files, app));
  put(root, 'UPDATE.json', pending);
  const rejected = run(root);
  assert.equal(rejected.status, 1);
  assert.match(rejected.stderr, /tools\/assets\/sources.mjs/);
  assert.match(rejected.stderr, /scripts\/apply-release-update.mjs/);
  assert.doesNotMatch(rejected.stderr, /ERR_MODULE_NOT_FOUND/);
  assert.equal(read(root, 'UPDATE.json'), pending);
  put(root, 'tools/assets/sources.mjs', files['tools/assets/sources.mjs']);
  put(root, 'logs/release-update-status.json', '{"state":"recovery-required"}');
  put(root, 'logs/release-update.lock', '{}');
  const blocked = run(root);
  assert.equal(blocked.status, 1);
  assert.match(blocked.stderr, /离线恢复/);
  assert.doesNotMatch(blocked.stdout, /application loaded/);
  const probe = run(root, 'server/index.js', 'probe');
  assert.equal(probe.status, 0, probe.stderr);
  assert.match(probe.stdout, /application loaded/);
  assert.equal(read(root, 'UPDATE.json'), pending);
});

test('launcher wrappers preserve the pending update and explain missing startup tools', t => {
  const root = temp(t);
  put(root, 'package.json', '{"type":"module"}');
  put(root, 'server/update.js', source('server/update.js'));
  put(root, 'server/instance.js', 'export function runningInstance() {}');
  put(root, 'scripts/open-browser.mjs', 'export function openBrowser() {}');
  put(root, 'UPDATE.json', pending);
  for (const entry of ['scripts/launch.mjs', 'scripts/host-launcher.mjs']) {
    put(root, entry, source(entry));
    const rejected = run(root, entry);
    assert.equal(rejected.status, 1);
    assert.match(rejected.stderr, /启动依赖缺失，已保留 UPDATE\.json/);
    assert.equal(read(root, 'UPDATE.json'), pending);
  }
});
