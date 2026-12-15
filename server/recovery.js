// i18n-ignore-file: host persistence. Uses the same pre-effect PREP snapshot and replay truncation as rewind.
import fs from 'node:fs';
import path from 'node:path';
import { serialize, deserialize } from 'node:v8';
import { createHash } from 'node:crypto';
import { Room } from './lobby.js';
import { Session } from './net.js';
import { DATA_SHIM_JS } from './http/static.js';
import { officialCs } from './plugins/identity.js';
import { rewindToPrep } from './match/rewind.js';
import { restoreBondChoice } from './match/restoreBondChoice.js';
import { getRoomCreation } from './match/hostSettings.js';
import { RELEASE_TAG } from './release-version.js';
import { DIFFICULTIES, ROOM_CODE_LEN, modeIdFor } from '../shared/constants.js';
import { DEFAULT_VERSION, versionById, versionOfData } from '../shared/versions.js';

const FORMAT = 2;
const FIXED = ['stageId', 'factions', 'bossId', 'hiddenBossId', 'bondChoice', 'disabledBonds', 'staticInactiveBonds', 'bannedChess', 'setupRevision', 'uidSeq', '_battleSeq', 'timerScale', 'uniteLayerGainsEnabled'];
const CODE = new RegExp(`^[A-Z0-9]{${ROOM_CODE_LEN}}$`);
// New files avoid Windows device basenames such as COM1 / LPT9. Existing unprefixed snapshots remain readable.
const ID = new RegExp(`^(?:room-)?([A-Z0-9]{${ROOM_CODE_LEN}})\\.bin$`);

// Hash server rules once at startup. The sim, shared code and the exact gameplay tables belong to the room's cs.
function ruleHash(root) {
  const hash = createHash('sha256').update(`recovery/${FORMAT}\0`);
  const add = file => hash.update(file).update('\0').update(fs.readFileSync(path.join(root, file))).update('\0');
  const walk = (dir) => {
    for (const entry of fs.readdirSync(path.join(root, dir), { withFileTypes: true }).sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0)) {
      const file = `${dir}/${entry.name}`;
      if (entry.isDirectory()) walk(file);
      else if (entry.name.endsWith('.js')) add(file);
    }
  };
  walk('server/match');
  for (const file of ['server/recovery.js', 'server/lobby.js', 'server/net.js', 'server/data.js', 'server/versions.js']) add(file);
  return hash.digest('hex');
}

export function recoveryIdentity(root, version = DEFAULT_VERSION, cs = officialCs(root, version, DATA_SHIM_JS), rules = ruleHash(root)) {
  return RELEASE_TAG + ':' + createHash('sha256').update(rules).update('\0').update(version).update('\0').update(cs).digest('hex');
}

export function recoveryPayload(m, snap) {
  return {
    version: versionOfData(m.data), mode: m.mode, difficulty: m.difficulty, modeId: m.modeId, cs: m.cs,
    seed: m.seed, speedVoters: [...m.speedVoters],
    seats: m.order.map(p => ({ seat: p.seat, playerId: p.playerId, name: p.name, isBot: p.isBot, connected: p.isBot, botBand: p.botBand, loadout: p.loadout, ops: p.ops, skins: p.skins, card: p.card, cardSkin: p.cardSkin, notOwned: p.standIns, diy: p.diy, diyPreset: p.diyPreset, diyChoice: p.diyChoice, diyBring: p.diyBring })),
    flags: Object.fromEntries(m.order.map(p => [p.playerId, { autoplay: p.autoplay, left: p.left }])),
    fixed: Object.fromEntries(FIXED.map(k => [k, m[k]])), schedule: m.factions.schedule,
    elapsedMs: Math.max(0, snap.at - m.startedAt), snapshot: snap.data,
    replay: m.replay, replayDisabled: m.replayDisabled,
  };
}

export function restoreMatch(m, record) {
  if (record.modeId && record.modeId !== m.modeId || record.version && record.version !== versionOfData(m.data)
    || record.cs && record.cs !== m.cs) throw new Error('存档的版本、模式或玩法内容与对局不符');
  if (record.format === FORMAT && !Object.hasOwn(record.fixed, 'bondChoice')) throw new Error('存档缺少盟约分组');
  const bondChoice = restoreBondChoice(m, record.fixed);
  Object.assign(m, record.fixed, { bondChoice });
  for (const { pool } of m.poolGroups) pool.banned = [...m.bannedChess].sort();
  m.speedVoters = new Set(record.speedVoters || []);
  if (typeof record.room?.uniteLayerGains === 'boolean') m.uniteLayerGains = record.room.uniteLayerGains;
  // setupMatchWaves hides this on the factions array; neither v8 nor structuredClone retains non-enumerable fields.
  Object.defineProperty(m.factions, 'schedule', { value: record.schedule, enumerable: false });
  // Count only the timeline through the saved PREP boundary, excluding downtime and the abandoned round.
  m.startedAt = m.sched.now() - record.elapsedMs;
  m.stage = m.gd.stage(m.stageId);
  const off = new Set([...m.disabledBonds, ...m.staticInactiveBonds]);
  for (const ps of m.order) {
    const seat = record.seats.find(s => s.playerId === ps.playerId);
    // A PREP checkpoint has a locked mapping. Restore it verbatim, including older two-pick records.
    if (seat) {
      ps.setDiy(seat.diyPreset ?? seat.diy ?? {}, { ...(m.diyKitted ? { kitted: m.diyKitted } : {}), allowBot: true });
      ps.setDiyChoiceState(seat.diyChoice);
      ps.applyDiySlots(seat.diy || {});
      ps.diyBring = Array.isArray(seat.diyBring) ? Object.freeze([...seat.diyBring]) : null;
    }
    ps.initDiyStock(off);
  }
  m.replay = record.replay;
  m.replayDisabled = record.replayDisabled;
  for (const ps of m.order) {
    const flags = record.flags[ps.playerId];
    ps.connected = ps.isBot; ps.autoplay = flags.autoplay; ps.left = flags.left;
  }
  const snap = { round: record.snapshot.match.round, data: record.snapshot, refs: { bossPool: null, uniteBounds: null } };
  m.prepSnapshots.set(snap.round, snap);
  const result = rewindToPrep(m, snap.round);
  if (result.error) throw new Error(result.error);
}

function contentSelection(content, cs) {
  const plugins = (content?.plugins || []).map(({ id, settings, auto }) => ({ id, settings, auto }));
  return { cs, vanilla: content?.vanilla !== false, plugins, modeId: content?.modeId ?? null };
}

function restoreContent(lobby, room, record, baseCs) {
  const saved = record.room.content;
  if (!saved) {
    // Format 1 had no content selection. Root plugin hosts did not capture snapshots. Other hosts also
    // captured modded rooms, so only a matching original replay can establish their official content.
    const mustVerify = room.version !== DEFAULT_VERSION || record.replay?.cs != null;
    if (record.format !== 1 || mustVerify && record.replay?.cs !== baseCs) throw new Error('存档缺少可核对的玩法内容，已保留原档');
  } else if (typeof saved.cs !== 'string' || typeof saved.vanilla !== 'boolean' || !Array.isArray(saved.plugins)) {
    throw new Error('存档的插件清单损坏');
  }
  const ids = (saved?.plugins || []).filter(p => !p.auto).map(p => p.id);
  const resolved = lobby.resolveContent(null, ids, lobby.pluginSettings(saved), room.version);
  if (resolved.error) throw new Error(`无法重新加载存档插件（${resolved.detail || resolved.error}）`);
  const content = resolved.content;
  if (content?.execution === 'sandbox') throw new Error('沙箱脚本插件暂不支持自动恢复，已保留原档');
  if (saved && (saved.cs !== (content?.cs ?? baseCs) || saved.vanilla !== (content?.vanilla !== false))
    || record.cs && record.cs !== content?.cs) throw new Error('存档的玩法版本、插件或设置已变化，已保留原档');
  if (!saved?.modeId) return content;
  const mode = content?.modes?.find(m => m.id === saved.modeId);
  if (!mode || mode.roomMode !== room.mode) throw new Error('存档的插件模式不可用');
  return Object.freeze({ ...content, modeId: mode.id });
}

function restoreMode(lobby, room, record) {
  // Do not fall through to official data when a previously composed plugin set is unavailable.
  const data = room.modded ? lobby.plugins?.dataOf?.(room.content.cs) : lobby.dataFor(room);
  if (!data || versionOfData(data) !== room.version || !versionById(room.version)?.roomModes.includes(room.mode)
    || !DIFFICULTIES.includes(room.difficulty)) throw new Error('存档的对局版本、类型或难度不可用');
  const modes = data.config?.modes || {};
  const type = room.mode === 'solo' ? 'SINGLE' : 'MULTI';
  const matches = mode => mode?.type === type && (mode.difficulty === 'FAST' ? 'FUNNY' : mode.difficulty) === room.difficulty;
  const pluginId = room.content?.modeId;
  const ladder = lobby.laddered(room.version, room.mode);
  let id = record.modeId;
  if (record.format === FORMAT && (record.mode !== room.mode || record.difficulty !== room.difficulty)) {
    throw new Error('存档的模式或难度与原局不符');
  }
  if (record.format === 1 && !id) {
    const replay = record.replay;
    if (replay?.mode && replay.seed === record.seed && replay.difficulty === room.difficulty
      && (replay.version ?? DEFAULT_VERSION) === room.version) id = replay.mode;
    else {
      const candidates = Object.keys(modes).filter(key => matches(modes[key]));
      if (candidates.length !== 1) throw new Error('旧存档无法唯一确定原模式，请核对原局的规程等级，已保留原档');
      id = candidates[0];
    }
  }
  if (!pluginId && !room.modeId && record.format === 1 && ladder) room.modeId = id;
  const expected = pluginId || room.modeId || (!ladder && modeIdFor(room.mode, room.difficulty));
  // Plugin modes without an official difficulty leave the room's previous difficulty unchanged (Lobby.setMode).
  const mode = modes[id];
  const valid = pluginId && !DIFFICULTIES.includes(mode?.difficulty) ? mode?.type === type : matches(mode);
  if (typeof id !== 'string' || id !== expected || !valid
    || room.modeId && (modes[room.modeId]?.type !== type || !pluginId && room.modeId !== id)) {
    throw new Error('存档的模式与对局类型、难度或等级不符');
  }
  // The verified id must also reach Match when a legacy record had only a difficulty.
  record.modeId = id;
}

export function createRecovery({ lobby, root, dir = path.join(root, 'logs', 'recovery'), identity, log = console }) {
  const settings = path.join(path.dirname(dir), 'recovery-settings.json');
  const rules = identity == null ? ruleHash(root) : null;
  const fingerprint = (version, cs) => identity ?? recoveryIdentity(root, version, cs, rules);
  const fallback = new Map();
  const baseCs = version => {
    const cs = lobby.baseContent(version)?.cs;
    if (cs) return cs;
    if (!fallback.has(version)) fallback.set(version, officialCs(root, version, DATA_SHIM_JS));
    return fallback.get(version);
  };
  let enabled = true, stopping = false;
  const issues = new Map();
  const attempts = new WeakMap();
  try { enabled = JSON.parse(fs.readFileSync(settings, 'utf8')).enabled !== false; } catch { /* default on */ }
  const files = () => {
    try {
      const names = fs.readdirSync(dir).filter((f) => ID.test(f));
      const present = new Set(names);
      return names.filter((f) => f.startsWith('room-') || !present.has('room-' + f));
    } catch { return []; }
  };
  const remove = (code) => {
    if (!CODE.test(code)) return;
    for (const name of [`room-${code}.bin`, code + '.bin']) {
      fs.rmSync(path.join(dir, name), { force: true }); issues.delete(name);
    }
  };
  const report = (file, message) => {
    issues.set(file, message);
    log.error?.(`[recovery] ${file}: ${message}`);
  };
  const rollback = (room, file, added, message) => {
    report(file, message);
    if (room && lobby.rooms.get(room.code) === room) {
      attempts.delete(room);
      lobby.disposeRoom(room, 'empty');
    }
    for (const s of added) {
      if (s.connected || s.roomCode && s.roomCode !== room?.code) continue;
      lobby.clearResync(s.playerId);
      lobby.registry.remove(s);
    }
  };
  const manager = {
    restoreMatch, remove,
    // A rejected file still owns its basename until a successful retry or explicit deletion.
    reserved: code => issues.has(`room-${code}.bin`) || issues.has(code + '.bin'),
    confirmed(room) {
      const attempt = attempts.get(room);
      if (!attempt || attempt.confirmed || stopping || room.disposed) return;
      attempt.confirmed = true;
      issues.delete(attempt.file);
      for (const s of room.spectators) if (!s.connected) lobby.startGrace(room, s);
      log.info?.(`[recovery] ${room.code} PREP R${attempt.round}`);
    },
    interrupted(room, summary) {
      const attempt = attempts.get(room);
      const reason = summary?.reason;
      if (!attempt) return false;
      if ((attempt.confirmed && ['victory', 'defeat', 'eliminated', 'abandoned', 'admin'].includes(reason))
        || !enabled || !fs.existsSync(path.join(dir, attempt.file))) {
        attempts.delete(room);
        return false;
      }
      rollback(room, attempt.file, attempt.added, `恢复对局中断，原档已保留，可重启重试（${reason || '未确认'}${summary?.detail ? ' ' + summary.detail : ''}）`);
      return true;
    },
    status: () => ({ enabled, issues: [...issues].map(([id, error]) => ({ id, error })) }),
    configure(value) {
      if (typeof value !== 'boolean') return { error: '恢复设置必须为开或关' };
      fs.mkdirSync(path.dirname(settings), { recursive: true });
      fs.writeFileSync(settings + '.tmp', JSON.stringify({ enabled: value })); fs.renameSync(settings + '.tmp', settings);
      enabled = value;
      // Disabling removes stale snapshots so a later opt-in cannot revive an abandoned match.
      if (!enabled) for (const f of files()) remove(ID.exec(f)[1]);
      else for (const r of lobby.rooms.values()) if (r.match?.prepSnapshots?.size) manager.save(r, r.match, [...r.match.prepSnapshots.values()].at(-1));
      return { ok: true, ...manager.status() };
    },
    delete(id) { const code = typeof id === 'string' && ID.exec(id)?.[1]; if (!code) return { error: '恢复文件名无效' }; remove(code); return { ok: true, ...manager.status() }; },
    roomClosed(code) { if (!stopping && !manager.reserved(code)) remove(code); },
    prepareShutdown() { stopping = true; },
    save(room, m, snap) {
      if (m.test) return;
      return manager.savePayload(room, recoveryPayload(m, snap));
    },
    savePayload(room, payload) {
      if (!enabled || stopping || attempts.get(room)?.confirmed === false || room.test) return;
      if (!CODE.test(room.code)) throw new Error('恢复房间号无效');
      const content = contentSelection(room.content, room.content?.cs ?? baseCs(room.version));
      if (payload.version !== room.version || payload.cs && payload.cs !== content.cs) throw new Error('对局与房间的玩法版本不符');
      const sessions = [...room.seats, ...room.spectators].filter(s => s && !s.isBot)
        .map(s => lobby.registry.byId(s.playerId)).filter(Boolean)
        .map(s => Object.fromEntries(['playerId', 'token', 'name', 'loadout', 'ops', 'skins', 'card', 'cardSkin', 'namecard', 'bondPlan', 'notOwned', 'diy', 'resumeWindowMs', 'presenceStatus'].map(k => [k, s[k]])));
      const record = { ...payload, format: FORMAT, identity: fingerprint(room.version, content.cs), matchNo: room.matchCount, sessions,
        room: { code: room.code, mode: room.mode, modeId: room.modeId, content, version: room.version,
          difficulty: room.difficulty, capacity: room.capacity, private: room.private, spectatorLimit: room.spectatorLimit,
          hostId: room.hostId, seats: room.seats, spectators: room.spectators, createdAt: room.createdAt,
          seatAvatars: room.seatAvatars, customIllust: room.customIllust, aiTakeoverEnabled: room.aiTakeoverEnabled,
          aiPicksLast: room.aiPicksLast, uniteLayerGains: room.uniteLayerGains, soloUnlimited: room.soloUnlimited,
          convenience: room.convenience, enemyHpMultiplier: room.enemyHpMultiplier, independentPools: room.independentPools,
          poolOrder: room.poolOrder, speedVoteEnabled: room.speedVoteEnabled, allowDuplicateBands: room.allowDuplicateBands,
          rescueEnabled: room.rescueEnabled } };
      fs.mkdirSync(dir, { recursive: true });
      const file = path.join(dir, `room-${room.code}.bin`);
      fs.writeFileSync(file + '.tmp', serialize(record), { mode: 0o600 }); fs.renameSync(file + '.tmp', file);
      const attempt = attempts.get(room);
      if (attempt) attempt.file = path.basename(file);
      else attempts.set(room, { file: path.basename(file), added: [], confirmed: true });
      issues.delete(path.basename(file));
      fs.rmSync(path.join(dir, room.code + '.bin'), { force: true }); issues.delete(room.code + '.bin');
    },
    restore() {
      if (!enabled) { for (const f of files()) remove(ID.exec(f)[1]); return; }
      for (const file of files()) {
        let room = null; const added = [];
        try {
          const full = path.join(dir, file);
          if (fs.statSync(full).size > 128 * 1024 * 1024) throw new Error('恢复文件过大');
          const r = deserialize(fs.readFileSync(full));
          if (![1, FORMAT].includes(r.format) || r.room?.code !== ID.exec(file)[1] || !Array.isArray(r.seats) || !r.seats.length || !r.snapshot?.players || !Array.isArray(r.sessions)) throw new Error('恢复文件格式损坏');
          if (lobby.rooms.has(r.room.code)) throw new Error('房间号已占用');
          room = Object.assign(new Room(r.room.code, r.room.mode, r.room.difficulty, lobby.now()), r.room, { content: null });
          if (!lobby.versionEnabled(room.version) || !lobby.versionAvailable(room.version)) throw new Error('该历史版本未启用或不可用');
          const base = baseCs(room.version);
          if (r.identity !== fingerprint(room.version, r.room.content?.cs ?? base) || r.format === FORMAT && r.version !== room.version) throw new Error('因版本变化无法恢复的对局');
          room.content = restoreContent(lobby, room, r, base);
          restoreMode(lobby, room, r);
          lobby.checkSeatCards(room);
          for (const saved of r.sessions) {
            if (typeof saved.token !== 'string' || typeof saved.playerId !== 'string' || lobby.registry.byId(saved.playerId) || lobby.registry.byToken(saved.token)) throw new Error('重连身份冲突或损坏');
            const s = Object.assign(new Session({ ...saved, now: lobby.now() }), saved, { connected: false, disconnectedAt: lobby.now(), roomCode: r.room.code });
            if (r.room.mode === 'solo') s.resumeWindowMs = lobby.soloResumeWindowMs();
            lobby.registry.byPlayerId.set(s.playerId, s); lobby.registry.byTokenMap.set(s.token, s); added.push(s);
          }
          room.spectatorLimit = r.room.spectatorLimit ?? getRoomCreation().defaults.spectatorLimit ?? lobby.opts.maxSpectators;
          // Old recovery records predate the new-room on-by-default setting; preserve their historical off default.
          if (!Object.hasOwn(r.room, 'aiPicksLast')) room.aiPicksLast = false;
          room.allowDuplicateBands = room.mode !== 'solo' && r.room.allowDuplicateBands === true;
          room.matchCount = r.matchNo - 1;
          for (const s of [...room.seats, ...room.spectators]) if (s) s.connected = !!s.isBot;
          const attempt = { file, added, round: r.snapshot.match.round, confirmed: false };
          lobby.holdContent(room.content);
          attempts.set(room, attempt);
          lobby.rooms.set(room.code, room);
          const result = lobby.startMatch(room, null, r);
          if (result.error) throw new Error(result.detail || result.error);
        } catch (e) {
          rollback(room, file, added, e.message);
        }
      }
    },
  };
  lobby.recovery = manager;
  return manager;
}
