import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { applyReleaseStage } from '../server/release-install.js';
import { LAUNCHER_EXE } from '../server/release-launcher.js';
import { configureBackups, createBackupReader, deleteBackup, listBackups, markBackup, pruneBackups,
  readBackup, restoreReleaseBackup } from '../server/update-backups.js';
import { manifest, put, read, sha, tag } from './helpers/release-fixture.js';

const version = 'logs/release-version.json';
const base = 'logs/update-backups';
function temporary(t) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'sp-restore-')));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return root;
}
function install(t, launcher = false) {
  const root = temporary(t), stage = path.join(root, 'stage/game');
  const program = label => ({ 'server/index.js': 'server-' + label, 'public/js/main.js': 'client-' + label });
  const before = { ...program('before'), 'server/obsolete.js': 'old' };
  const after = { ...program('after'), 'server/added.js': 'new' };
  for (const [dir, files] of [[root, before], [stage, after]]) {
    for (const [name, data] of Object.entries(files)) put(dir, name, data);
    put(dir, 'MANIFEST.json', manifest(files));
  }
  put(root, version, '{"tag":"before"}');
  if (launcher) {
    const bytes = Buffer.alloc(128, 1);
    put(root, LAUNCHER_EXE, 'previous');
    put(root, 'stage/launcher/' + LAUNCHER_EXE, bytes);
    put(root, 'stage/launcher/manifest.json', JSON.stringify({ format: 1, tag, size: bytes.length, sha256: sha(bytes) }));
  }
  const result = applyReleaseStage(root, stage, { to: tag, launcherReplace() { throw busy(); } });
  const id = path.basename(result.backup);
  markBackup(root, id, { state: 'verified' });
  put(root, version, '{"tag":"after"}');
  return { root, id, before, after };
}
function busy() { return Object.assign(new Error('busy fixture'), { code: 'EBUSY' }); }
function failRename(t, root, id, rel, afterRename = false) {
  const target = path.join(root, rel), rename = fs.renameSync;
  const mock = t.mock.method(fs, 'renameSync', (src, dst) => {
    if (target !== dst) return rename(src, dst);
    assert.equal(path.dirname(src), path.dirname(dst));
    if (afterRename) rename(src, dst);
    throw busy();
  });
  try { assert.throws(() => restoreReleaseBackup(root, id), { code: 'EBUSY' }); }
  finally { mock.mock.restore(); }
}
for (const rel of ['server/obsolete.js', 'MANIFEST.json', 'public/js/main.js', 'server/index.js', version]) {
  test('offline recovery resumes after a blocked atomic replacement of ' + rel, t => {
    const { root, id, before } = install(t);
    const file = path.join(root, rel);
    const initial = fs.existsSync(file) ? read(root, rel) : null;
    failRename(t, root, id, rel);
    assert.equal(fs.existsSync(file) ? read(root, rel) : null, initial);
    assert.equal(readBackup(root, id).record.state, 'rolling-back');
    assert.equal(listBackups(root).backups[0].protected, true);
    assert.throws(() => deleteBackup(root, id), /受保护/);
    restoreReleaseBackup(root, id);
    for (const [name, data] of Object.entries(before)) assert.equal(read(root, name), data);
    assert.equal(read(root, 'MANIFEST.json'), manifest(before));
    assert.equal(read(root, version), '{"tag":"before"}');
    assert.equal(fs.existsSync(path.join(root, 'server/added.js')), false);
    assert.equal(readBackup(root, id).record.state, 'restored');
  });
}
test('a partially copied temporary file never replaces the destination', t => {
  const { root, id } = install(t);
  const original = fs.copyFileSync;
  let count = 0;
  const mock = t.mock.method(fs, 'copyFileSync', (src, dst, flags) => {
    if (++count !== 3) return original(src, dst, flags);
    fs.writeFileSync(dst, 'truncated');
    throw busy();
  });
  try { assert.throws(() => restoreReleaseBackup(root, id), { code: 'EBUSY' }); }
  finally { mock.mock.restore(); }
  assert.equal(read(root, 'public/js/main.js'), 'client-after');
  assert.deepEqual(fs.readdirSync(path.join(root, 'public/js')), ['main.js']);
  markBackup(root, id, { state: 'recovery-required' });
  restoreReleaseBackup(root, id);
  assert.equal(read(root, 'public/js/main.js'), 'client-before');
});
test('a crash after rename accepts only the recorded prefix, rejects changed content and untouched old bytes', t => {
  const { root, id, before, after } = install(t);
  failRename(t, root, id, 'public/js/main.js', true);
  put(root, 'public/js/main.js', 'custom');
  put(root, 'server/index.js', before['server/index.js']);
  put(root, version, 'edited metadata');
  assert.throws(() => restoreReleaseBackup(root, id), /当前程序已变化.*public\/js\/main\.js.*server\/index\.js.*release-version\.json/);
  assert.equal(read(root, 'public/js/main.js'), 'custom');
  put(root, 'public/js/main.js', before['public/js/main.js']);
  put(root, 'server/index.js', after['server/index.js']);
  put(root, version, '{"tag":"after"}');
  restoreReleaseBackup(root, id);
  assert.equal(read(root, 'server/index.js'), 'server-before');
});
test('launcher cancellation is committed with successful rollback, never on an interrupted attempt', t => {
  const { root, id } = install(t, true);
  failRename(t, root, id, version, true);
  assert.equal(listBackups(root).backups[0].launcherPending, true);
  assert.equal(listBackups(root).backups[0].protected, true);
  restoreReleaseBackup(root, id);
  const { record } = readBackup(root, id);
  assert.equal(record.state, 'restored');
  assert.equal(record.launchers[0].state, 'cancelled');
  assert.equal(read(root, LAUNCHER_EXE), 'previous');
  assert.equal(listBackups(root).backups[0].launcherPending, false);
  assert.equal(listBackups(root).backups[0].protected, false);
  // Old releases left a stale child state on an already restored record.
  markBackup(root, id, { launchers: [{ ...record.launchers[0], state: 'pending' }] });
  deleteBackup(root, id);
  assert.deepEqual(listBackups(root).backups, []);
});
test('console scans off-thread, refresh bypasses cached sizes, pruning reads the list once and skips pending work', async t => {
  const root = temporary(t);
  const ids = ['release-A', 'release-B', 'release-C', 'release-D', 'release-E'];
  for (const [at, id] of ids.entries()) {
    put(root, base + '/' + id + '/restore.json', JSON.stringify({ format: 2, files: [], existing: [], at,
      state: at === 2 ? 'rolling-back' : 'verified', launchers: at === 1 ? [{ state: 'pending' }] : [] }));
  }
  const payload = base + '/release-A/server/index.js';
  put(root, payload, 'stub');
  const reader = createBackupReader(root), original = fs.readdirSync;
  let scans = 0;
  const mock = t.mock.method(fs, 'readdirSync', (dir, ...args) => {
    if (dir === path.join(root, base)) scans++;
    return original(dir, ...args);
  });
  const first = await reader();
  put(root, payload, 'stub+more');
  const second = await reader();
  assert.equal(second.bytes, first.bytes);
  assert.equal((await reader({ refresh: true })).bytes, first.bytes + 5);
  assert.equal(scans, 0);
  configureBackups(root, 1);
  pruneBackups(root);
  assert.equal(scans, 1);
  mock.mock.restore();
  const view = await reader();
  assert.deepEqual(view.backups.map(item => item.id), ['release-E', 'release-C', 'release-B']);
  assert.equal(view.backups.every(item => item.protected), true);
});
