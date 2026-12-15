import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { zipFolder } from '../tools/package.mjs';
import { smokePackage } from '../tools/package-smoke.mjs';
import { manifestText, updateText } from '../tools/package-update.mjs';
import { digestFile } from '../server/update.js';

function fixture(t, { missing = '', healthVersion = '1.0.0', hang = false } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sp-smoke-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const root = path.join(dir, 'Stronghold-Protocol');
  fs.mkdirSync(path.join(root, 'server'), { recursive: true });
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ type: 'module', version: '1.0.0' }));
  const server = `import http from 'node:http';
import fs from 'node:fs';
if (process.env.SP_ADMIN !== '0' || process.env.SP_STUDIO !== 'off' || process.env.HOST !== '127.0.0.1' || process.env.PORT !== '0') throw Error('wrong smoke environment');
if (fs.existsSync('UPDATE.json')) (await import('./update.js')).applyPendingUpdate(process.cwd());
const tag = fs.existsSync('server/release-version.js') && (await import('./release-version.js')).RELEASE_TAG;
fs.writeFileSync('started.json', JSON.stringify({pid: process.pid, cwd: process.cwd()}));
${hang ? 'setInterval(() => {}, 1000);' : `const srv = http.createServer((req,res) => {
  if (req.url === ${JSON.stringify(missing)}) { res.writeHead(404); res.end(); return; }
  if (req.url === '/release-notes.json') { res.end(JSON.stringify({version:tag})); return; }
  res.end(req.url === '/healthz' ? JSON.stringify({ok:true,app:${JSON.stringify(healthVersion)}}) : req.url === '/' ? '<html><script src="/js/main.js"></script></html>' : '/* PIXI */');
});
srv.listen(Number(process.env.PORT), process.env.HOST, () => console.log('Local: http://127.0.0.1:' + srv.address().port));`}`;
  fs.writeFileSync(path.join(root, 'server/index.js'), server);
  const zip = path.join(dir, 'release.zip');
  zipFolder(dir, zip);
  return { dir, root, zip };
}

test('actual archive boots in isolation and an update overlays its base before boot', async (t) => {
  const f = fixture(t);
  await smokePackage(f.zip, { log: () => {} });
  assert.match(fs.readFileSync(`${f.zip}.smoke.log`, 'utf8'), /OK \/healthz\nOK \/\nOK \/vendor\/pixi.min.js\nPASS/);
  assert.equal(fs.existsSync(path.join(f.root, 'started.json')), false, 'never starts the staging copy');
  // The update intentionally lacks the unchanged entry point; it only works over the base zip.
  fs.rmSync(path.join(f.root, 'server'), { recursive: true });
  fs.writeFileSync(path.join(f.root, 'update-only.txt'), 'overlaid');
  const update = path.join(f.dir, 'update.zip');
  zipFolder(f.dir, update);
  await smokePackage(update, { base: f.zip, log: () => {} });
});

test('smoke rejects each failed stage and retains diagnostics', async (t) => {
  for (const [opts, expected] of [
    [{ missing: '/vendor/pixi.min.js' }, /request \/vendor\/pixi.min.js: HTTP 404/],
    [{ healthVersion: '0.0.0' }, /request \/healthz: health\/version mismatch/],
    [{ hang: true }, /boot: server did not become ready/],
  ]) {
    const f = fixture(t, opts);
    await assert.rejects(smokePackage(f.zip, { timeoutMs: opts.hang ? 250 : 3000, log: () => {} }), expected);
    const log = fs.readFileSync(`${f.zip}.smoke.log`, 'utf8');
    assert.match(log, /FAIL/);
    assert.match(log, /exit:/, 'the server has exited before the rejection returns');
  }
  const f = fixture(t);
  fs.writeFileSync(path.join(f.root, 'server/index.js'), "import 'missing-runtime-dependency';");
  zipFolder(f.dir, f.zip);
  await assert.rejects(smokePackage(f.zip, { log: () => {} }), /boot: server exited/);
  assert.match(fs.readFileSync(`${f.zip}.smoke.log`, 'utf8'), /ERR_MODULE_NOT_FOUND|ERR_ACCESS_DENIED/);
  fs.writeFileSync(f.zip, 'not a zip');
  await assert.rejects(smokePackage(f.zip, { log: () => {} }), /at extract:/);
});

test('the served extension tag must change after applying a same-app update over a zip or directory', async t => {
  const base = fixture(t), delta = fixture(t);
  const old = 'v1.0.0-extended.1', tag = 'v1.0.0-extended.2', app = '1.0.0';
  const version = 'server/release-version.js';
  const source = value => `export const RELEASE_TAG = '${value}';`;
  fs.copyFileSync(new URL('../server/update.js', import.meta.url), path.join(base.root, 'server/update.js'));
  fs.writeFileSync(path.join(base.root, version), source(old));
  zipFolder(base.dir, base.zip);
  await smokePackage(base.zip, { version: app, tag: old, log() {} });
  fs.unlinkSync(path.join(delta.root, 'server/index.js'));
  fs.unlinkSync(path.join(delta.root, 'package.json'));
  const update = path.join(delta.dir, `Stronghold-Protocol-${tag}-update.zip`);
  function overlay(value) {
    const file = path.join(delta.root, version);
    fs.writeFileSync(file, source(value));
    const files = new Map([[version, digestFile(file)]]);
    fs.writeFileSync(path.join(delta.root, 'MANIFEST.json'), manifestText({ app, files }));
    fs.writeFileSync(path.join(delta.root, 'UPDATE.json'), updateText({ app, tag, from: [app], fromTags: [old], files, removed: [] }));
    zipFolder(delta.dir, update);
  }
  overlay(tag);
  for (const from of [base.zip, base.root]) {
    await smokePackage(update, { base: from, log() {} });
    assert.match(fs.readFileSync(`${update}.smoke.log`, 'utf8'), /OK \/release-notes\.json\nPASS/);
  }
  assert.equal(fs.readFileSync(path.join(base.root, version), 'utf8'), source(old));
  await assert.rejects(smokePackage(update, { base: base.zip, tag: old, log() {} }), /update tag mismatch/);
  overlay(old);
  await assert.rejects(smokePackage(update, { base: base.zip, log() {} }), /extension tag mismatch/);
});

test('a project-local temp directory cannot supply missing ESM or CommonJS dependencies', async t => {
  const f = fixture(t);
  t.mock.method(os, 'tmpdir', () => f.dir);
  const pkg = 'node_modules/only-in-parent';
  fs.mkdirSync(path.join(f.dir, pkg), { recursive: true });
  fs.writeFileSync(path.join(f.dir, pkg, 'index.js'), 'module.exports = 1;');
  const entry = path.join(f.root, 'server/index.js');
  const server = fs.readFileSync(entry, 'utf8');
  for (const load of ["import 'only-in-parent';", "import { createRequire } from 'node:module'; createRequire(import.meta.url)('only-in-parent');"]) {
    fs.writeFileSync(entry, load + '\n' + server);
    zipFolder(f.dir, f.zip);
    await assert.rejects(smokePackage(f.zip, { log() {} }), /boot: server exited/);
    assert.match(fs.readFileSync(`${f.zip}.smoke.log`, 'utf8'), /ERR_ACCESS_DENIED|MODULE_NOT_FOUND/);
  }
  fs.cpSync(path.join(f.dir, pkg), path.join(f.root, pkg), { recursive: true });
  zipFolder(f.dir, f.zip);
  await smokePackage(f.zip, { log() {} });
});
