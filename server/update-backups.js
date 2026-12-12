// Update backups are reverse transactions, not arbitrary-version disk snapshots. Restore newest eligible first.
import fs from 'node:fs';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { Worker } from 'node:worker_threads';
import { digestFile, removalProblem } from './update.js';
import { releaseTarget } from './release-art.js';
import { validateLauncherBackup, restoreLaunchers, refreshLauncherLocation } from './release-launcher.js';

const ID = /^release-[A-Za-z0-9]+$/;
const base = (root) => path.join(root, 'logs', 'update-backups');
const configFile = (root) => path.join(root, 'logs', 'update-backup-settings.json');
export function assertUpdateSpace(root, required, { statfs = fs.statfsSync, reserve = 64 * 1024 * 1024 } = {}) {
  if (!Number.isSafeInteger(required) || required < 0) throw new Error('更新所需空间无效');
  const s = statfs(root), available = Number(s.bavail) * Number(s.bsize);
  if (!Number.isFinite(available) || available < required + reserve) throw new Error(`磁盘可用空间不足：本阶段至少需要 ${Math.ceil((required + reserve) / 1048576)} MB，请释放空间后重试。`);
  return available;
}

function backupPath(root, id) {
  if (!ID.test(id)) throw new Error('备份名称无效');
  const dir = path.join(base(root), id);
  for (const part of [path.join(root, 'logs'), base(root), dir]) if (fs.existsSync(part) && fs.lstatSync(part).isSymbolicLink()) throw new Error('备份路径包含符号链接');
  return dir;
}
export function readBackup(root, id) {
  const dir = backupPath(root, id), file = path.join(dir, 'restore.json');
  if (fs.lstatSync(file).isSymbolicLink() || fs.statSync(file).size > 32 * 1024 * 1024) throw new Error('备份清单无效');
  const record = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (record.format !== 2 || !Array.isArray(record.files) || !Array.isArray(record.existing)) throw new Error('旧备份仅支持人工检查与恢复');
  if (record.versionBefore != null && typeof record.versionBefore !== 'string') throw new Error('备份版本元数据无效');
  for (const rel of record.files) if (typeof rel !== 'string' || (rel !== 'MANIFEST.json' && rel !== 'UPDATE.json' && removalProblem(rel))) throw new Error('备份文件路径无效');
  const files = new Set(record.files);
  if (files.size !== record.files.length || record.existing.some((rel) => !files.has(rel))) throw new Error('备份清单无效');
  if (record.launchers !== undefined && !Array.isArray(record.launchers)) throw new Error('启动器备份清单无效');
  return { dir, record };
}
function atomicReplace(file, prepare) {
  const tmp = path.join(path.dirname(file), '.restore-' + randomUUID() + '.tmp');
  try { prepare(tmp); fs.renameSync(tmp, file); }
  finally { fs.rmSync(tmp, { force: true }); }
}
function saveJson(file, value) {
  atomicReplace(file, tmp => fs.writeFileSync(tmp, JSON.stringify(value), { flag: 'wx', flush: true }));
}
export function markBackup(root, id, patch) {
  const { dir, record } = readBackup(root, id);
  saveJson(path.join(dir, 'restore.json'), { ...record, ...patch });
}

const VERSION = 'logs/release-version.json';
// Keep the recovery entry and its helpers in place until after the ordinary files and version marker.
const RECOVERY_FILES = ['server/release-zip.js', 'shared/dynamicDownload.js', 'server/release-art.js',
  'server/release-launcher.js', 'server/update.js', 'scripts/host-runtime.mjs', 'scripts/recover-release.mjs',
  'server/host-lease.js', 'server/update-backups.js'];
function currentHash(file) {
  const stat = fs.lstatSync(file, { throwIfNoEntry: false });
  if (!stat) return null;
  const hash = stat.isFile() && digestFile(file);
  if (!hash) throw new Error(`恢复目标不是可读取的普通文件：${file}`);
  return hash;
}
const matches = (a, b) => a === null ? b === null : !!b && a.size === b.size && a.sha256 === b.sha256;

// A killed recovery process can leave either launcher lease behind. Never steal an ambiguous/live lease.
function takeRestoreLock(file) {
  try { return fs.openSync(file, 'wx'); }
  catch (err) { if (err.code !== 'EEXIST') throw err; }
  const stat = fs.lstatSync(file);
  const pid = stat.isFile() && stat.size < 20 && Number(fs.readFileSync(file, 'utf8'));
  if (Number.isSafeInteger(pid) && pid > 0) {
    try { process.kill(pid, 0); }
    catch (err) {
      const now = fs.lstatSync(file);
      if (err.code === 'ESRCH' && now.ino === stat.ino && now.mtimeMs === stat.mtimeMs) {
        fs.unlinkSync(file);
        return fs.openSync(file, 'wx');
      }
    }
  }
  throw new Error('启动器正在替换或锁状态不明，请稍后再恢复');
}

function restorePlan(root, dir, record, requireTarget) {
  const existing = new Set(record.existing), files = new Set(record.files);
  const order = [...record.files].reverse().filter(rel => !RECOVERY_FILES.includes(rel));
  if (!record.assetsOnly) order.push(VERSION);
  order.push(...RECOVERY_FILES.filter(rel => files.has(rel)));
  // Only a transaction started after a complete preflight may accept already-restored bytes.
  // The small write-ahead cursor covers a crash on either side of the last atomic rename.
  const progress = path.join(dir, 'restore-progress.json');
  const rollback = record.rollback || { id: randomUUID(), versionTarget: record.assetsOnly ? null : currentHash(path.join(root, VERSION)) };
  let started = 0;
  if (record.rollback) {
    const info = fs.lstatSync(progress);
    if (!info.isFile() || info.size > 1024) throw new Error('恢复进度无效');
    const saved = JSON.parse(fs.readFileSync(progress, 'utf8'));
    if (!rollback.id || rollback.id !== saved.id || !Number.isSafeInteger(saved.started) || saved.started < 0 || saved.started > order.length) throw new Error('恢复进度无效');
    started = saved.started;
  }
  if (!requireTarget && !record.rollback) record.target = Object.fromEntries(record.files.map(rel => [rel, currentHash(releaseTarget(root, rel))]));
  if (!record.target || Object.keys(record.target).length !== files.size || record.files.some(rel => !Object.hasOwn(record.target, rel))) throw new Error('恢复清单缺少当前目标状态，请人工检查，未写入任何文件。');
  const conflicts = [], steps = [];
  for (const [index, rel] of order.entries()) {
    const version = rel === VERSION;
    const file = version ? path.join(root, rel) : releaseTarget(root, rel);
    const target = version ? rollback.versionTarget : record.target[rel];
    const source = existing.has(rel) ? releaseTarget(dir, rel) : null;
    let before = null;
    if (source) {
      before = record.hashes?.[rel];
      if (!before || !matches(digestFile(source), before)) throw new Error(`备份校验失败：${rel}`);
    } else if (version && record.versionBefore != null) {
      before = { size: Buffer.byteLength(record.versionBefore), sha256: createHash('sha256').update(record.versionBefore).digest('hex') };
    }
    const got = currentHash(file);
    if (!matches(got, target) && !(index < started && matches(got, before))) conflicts.push(rel);
    if (!matches(got, before)) steps.push({ index, rel, file, before, source, target });
  }
  if (conflicts.length) throw new Error(`当前程序已变化：${conflicts.join('、')}。请按备份顺序恢复或人工检查，未写入任何文件。`);
  const checkpoint = count => saveJson(progress, { id: rollback.id, started: count });
  if (!record.rollback) checkpoint(0);
  record.rollback = rollback;
  record.state = 'rolling-back';
  saveJson(path.join(dir, 'restore.json'), record);
  return () => {
    for (const { index, rel, file, before, source, target } of steps) {
      const checkTarget = () => {
        if (!matches(currentHash(file), target)) throw new Error(`当前程序已变化：${rel}，恢复已中止。`);
      };
      if (index >= started) checkpoint(index + 1);
      if (before) {
        fs.mkdirSync(path.dirname(file), { recursive: true });
        atomicReplace(file, tmp => {
          if (source) fs.copyFileSync(source, tmp, fs.constants.COPYFILE_EXCL);
          else fs.writeFileSync(tmp, record.versionBefore, { flag: 'wx', flush: true });
          if (!matches(currentHash(tmp), before)) throw new Error(`恢复文件校验失败：${rel}`);
          checkTarget();
        });
      } else {
        checkTarget();
        fs.unlinkSync(file);
      }
    }
  };
}
export function restoreReleaseBackup(root, id, { requireTarget = true } = {}) {
  const { dir, record } = readBackup(root, id);
  const launcherLock = path.join(dir, 'launcher-update.lock');
  let launcherFd;
  try {
    if (record.launchers?.length) {
      launcherFd = takeRestoreLock(launcherLock);
      fs.writeSync(launcherFd, String(process.pid));
      record.launchers = readBackup(root, id).record.launchers;
    }
    validateLauncherBackup(dir, record.launchers || [], { target: requireTarget });
    const restoreFiles = restorePlan(root, dir, record, requireTarget);
    if (record.launchers?.length) {
      restoreLaunchers(dir, record.launchers, { target: requireTarget, openLock: takeRestoreLock });
      refreshLauncherLocation(root, record.launchers, true);
    }
    restoreFiles();
    for (const launcher of record.launchers || []) if (launcher.state === 'pending') launcher.state = 'cancelled';
    record.state = 'restored';
    record.restoredAt = Date.now();
    delete record.rollback;
    saveJson(path.join(dir, 'restore.json'), record);
    try { fs.rmSync(path.join(dir, 'restore-progress.json'), { force: true }); } catch { /* The committed state is authoritative. */ }
    return record;
  } finally {
    if (launcherFd !== undefined) { fs.closeSync(launcherFd); fs.rmSync(launcherLock, { force: true }); }
  }
}
export function backupSettings(root) {
  try { const v = JSON.parse(fs.readFileSync(configFile(root), 'utf8')); if (Number.isInteger(v.keep) && v.keep >= 1 && v.keep <= 20) return { keep: v.keep }; } catch {}
  return { keep: 2 };
}
export function configureBackups(root, keep) {
  if (!Number.isInteger(keep) || keep < 1 || keep > 20) throw new Error('备份保留数量应为 1–20');
  fs.mkdirSync(path.dirname(configFile(root)), { recursive: true });
  const tmp = configFile(root) + '.tmp'; fs.writeFileSync(tmp, JSON.stringify({ keep })); fs.renameSync(tmp, configFile(root));
  return backupSettings(root);
}
function bytesIn(dir) {
  let bytes = 0;
  for (const item of fs.readdirSync(dir, { withFileTypes: true })) {
    if (item.isSymbolicLink()) throw new Error('备份包含符号链接');
    const file = path.join(dir, item.name);
    bytes += item.isDirectory() ? bytesIn(file) : fs.statSync(file).size;
  }
  return bytes;
}
const launcherPending = record => record.state !== 'restored' && !!record.launchers?.some(target => target.state === 'pending');
export function listBackups(root) {
  let ids = []; try { ids = fs.readdirSync(base(root)).filter((id) => ID.test(id)); } catch (e) { if (e.code !== 'ENOENT') throw e; }
  const backups = ids.map((id) => {
    try { const { dir, record } = readBackup(root, id); return { id, bytes: bytesIn(dir), at: record.at || 0, state: record.state || 'pending', from: record.from, to: record.to,
      launcherPending: launcherPending(record) }; }
    catch (e) { return { id, state: 'unrecognized', error: e.message, bytes: null, at: 0 }; }
  }).sort((a, b) => b.at - a.at || b.id.localeCompare(a.id));
  const latest = backups.find((r) => r.state === 'verified');
  return { ...backupSettings(root), bytes: backups.some((r) => r.bytes == null) ? null : backups.reduce((sum, r) => sum + r.bytes, 0), backups: backups.map((r) => ({ ...r, protected: r.id === latest?.id || r.launcherPending || ['pending', 'rolling-back', 'recovery-required'].includes(r.state) })) };
}

// Only the console caches the view. Writes to the inventory or a manifest invalidate it immediately.
async function backupStamp(root) {
  let ids;
  try { ids = (await fs.promises.readdir(base(root))).filter(id => ID.test(id)).sort(); }
  catch (e) { if (e.code === 'ENOENT') return ''; throw e; }
  const parts = [];
  for (const id of ids) {
    const dir = path.join(base(root), id);
    parts.push(id);
    for (const file of [dir, path.join(dir, 'restore.json')]) {
      let info;
      try { info = await fs.promises.lstat(file, { bigint: true }); } catch { return null; }
      if (info.isSymbolicLink()) return null;
      parts.push(info.ino, info.mtimeNs, info.size);
    }
  }
  return parts.join('/');
}

// Parse the manifests and walk the trees outside the server's event loop. Coalesce simultaneous reads.
export function createBackupReader(root) {
  let cache, pending;
  async function scan(refresh) {
    const stamp = await backupStamp(root);
    if (stamp === '') return { ...backupSettings(root), bytes: 0, backups: [] };
    if (!refresh && stamp && cache?.stamp === stamp && Date.now() - cache.measuredAt < 30000) {
      return { ...cache.view, ...backupSettings(root) };
    }
    const view = await new Promise((resolve, reject) => {
      const worker = new Worker(new URL('./update-backups-worker.js', import.meta.url), { workerData: root, execArgv: [] });
      worker.once('message', resolve);
      worker.once('error', reject);
      worker.once('exit', () => reject(new Error('备份统计线程提前退出')));
    });
    cache = { stamp, measuredAt: Date.now(), view };
    return view;
  }
  return function read({ refresh = false } = {}) {
    if (pending && !refresh) return pending;
    const next = Promise.resolve(pending).catch(() => {}).then(() => scan(refresh))
      .finally(() => { if (pending === next) pending = null; });
    pending = next;
    return pending;
  };
}

function removeBackup(root, entry) {
  if (fs.existsSync(path.join(root, 'logs', 'release-update.lock'))) throw new Error('更新进行中，不能清理备份');
  if (!entry || entry.protected || !['verified', 'restored'].includes(entry.state)) throw new Error('该备份受保护或需要人工检查，不能删除');
  const { dir, record } = readBackup(root, entry.id);
  if (record.state !== entry.state || (record.at || 0) !== entry.at || launcherPending(record)) throw new Error('备份状态已变化，请刷新后重试');
  fs.rmSync(dir, { recursive: true });
}
export function deleteBackup(root, id) {
  if (fs.existsSync(path.join(root, 'logs', 'release-update.lock'))) throw new Error('更新进行中，不能清理备份');
  removeBackup(root, listBackups(root).backups.find(r => r.id === id));
}
export function pruneBackups(root) {
  if (fs.existsSync(path.join(root, 'logs', 'release-update.lock'))) return;
  const view = listBackups(root);
  for (const entry of view.backups.filter(r => r.state === 'verified').slice(view.keep)) {
    if (!entry.protected) removeBackup(root, entry);
  }
}
