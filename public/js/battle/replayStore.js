// Client-side battle replay capture, IndexedDB storage (with total quota pruning),
// untrusted import validation, privacy-safe export, and Safari 15+ compatible share codes.

import { APP_VERSION, MAX_SEATS } from '../../../shared/constants.js';
import { DEFAULT_VERSION } from '../../../shared/versions.js';
import { createStore } from '../store.js';
import { recordId, contentOf, versionOf } from '../ui/stats.js';

export const REPLAY_KIND = 'stronghold.replay';
export const REPLAY_VERSION = 1;
export const SHARE_PREFIX_GZIP = 'SPREP1:';
export const SHARE_PREFIX_RAW = 'SPREP0:';
export const MAX_REPLAY_BYTES = 16 * 1024 * 1024;
export const MAX_TOTAL_REPLAY_BYTES = 64 * 1024 * 1024;
export const MAX_SAVED_REPLAYS = 50;
export const MAX_BATTLES_PER_MATCH = 128;
export const MAX_INPUTS_PER_BATTLE = 20000;
export const MAX_UNITS_PER_PLAYER = 64;
export const MAX_SPAWNS_PER_BATTLE = 512;
export const MAX_ROUTES_PER_BATTLE = 256;

const DB_NAME = 'stronghold_replays_v1';
const STORE_NAME = 'replays';

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const str = (v, max = 96) => (typeof v === 'string' && v.length ? v.slice(0, max) : null);
const int = (v, d = 0) => (Number.isFinite(Number(v)) ? Math.trunc(Number(v)) : d);
const numOrNull = (v) => (Number.isFinite(Number(v)) ? Number(v) : null);

function deepClone(v) {
  if (v == null) return v;
  try {
    if (typeof globalThis.structuredClone === 'function') return globalThis.structuredClone(v);
  } catch { /* fall through */ }
  return JSON.parse(JSON.stringify(v));
}

function makeError(code, message) {
  const err = new Error(message || code);
  err.code = code;
  return err;
}

/** Extract deterministic battle outcome metrics (leaked, killed, bossDamage) for replay verification. */
export function extractBattleOutcome(compactRes, battle = null) {
  if (!isObj(compactRes) && !isObj(battle)) return null;
  let leaked = null;
  let killed = null;
  let bossDamage = null;
  let bossByPlayer = null;
  let duration = null;
  if (isObj(compactRes)) {
    if (Array.isArray(compactRes.leaked)) {
      leaked = compactRes.leaked.filter((x) => !x || x.counted !== false).length;
    } else if (Number.isFinite(Number(compactRes.leakedCount))) {
      leaked = int(compactRes.leakedCount, 0);
    }
    if (Number.isFinite(Number(compactRes.killed))) killed = int(compactRes.killed, 0);
    if (Number.isFinite(Number(compactRes.bossDamage))) bossDamage = Math.round(Number(compactRes.bossDamage));
    else if (isObj(compactRes.bossDamageByPlayer)) {
      let sum = 0;
      const byP = {};
      for (const [k, v] of Object.entries(compactRes.bossDamageByPlayer)) {
        const n = Math.round(Number(v) || 0);
        byP[k] = n;
        sum += n;
      }
      bossDamage = sum;
      bossByPlayer = byP;
    }
    if (!bossByPlayer && isObj(compactRes.bossDamageByPlayer)) {
      bossByPlayer = Object.fromEntries(
        Object.entries(compactRes.bossDamageByPlayer).map(([k, v]) => [k, Math.round(Number(v) || 0)]),
      );
    }
    if (Number.isFinite(Number(compactRes.duration))) duration = Math.round(Number(compactRes.duration) * 100) / 100;
  }
  if (isObj(battle)) {
    if (leaked == null && Number.isFinite(Number(battle.leakedCount))) leaked = int(battle.leakedCount, 0);
    if (killed == null && Number.isFinite(Number(battle.killed))) killed = int(battle.killed, 0);
    if (bossDamage == null && isObj(battle.sharedBoss) && Number.isFinite(Number(battle.sharedBoss.cum))) {
      bossDamage = Math.round(Number(battle.sharedBoss.cum));
    }
    if (duration == null && Number.isFinite(Number(battle.time))) {
      duration = Math.round(Number(battle.time) * 100) / 100;
    }
  }
  if (leaked == null && killed == null && bossDamage == null) return null;
  return { leaked, killed, bossDamage, ...(bossByPlayer ? { bossByPlayer } : {}), ...(duration != null ? { duration } : {}) };
}

/** Compare an expected original outcome against the replayed outcome. */
export function compareReplayOutcome(expected, actual) {
  if (!isObj(expected)) return { ok: false, missingExpected: true, diffs: [] };
  if (!isObj(actual)) return { ok: false, missingActual: true, diffs: [] };
  const diffs = [];
  if (expected.leaked != null && actual.leaked != null && expected.leaked !== actual.leaked) {
    diffs.push({ field: 'leaked', expected: expected.leaked, actual: actual.leaked });
  }
  if (expected.killed != null && actual.killed != null && expected.killed !== actual.killed) {
    diffs.push({ field: 'killed', expected: expected.killed, actual: actual.killed });
  }
  if (expected.bossDamage != null && actual.bossDamage != null && Math.abs(expected.bossDamage - actual.bossDamage) > 1) {
    diffs.push({ field: 'bossDamage', expected: expected.bossDamage, actual: actual.bossDamage });
  }
  return { ok: diffs.length === 0, diffs };
}

function sanitizeInput(raw) {
  if (!isObj(raw)) return null;
  const tick = Math.max(0, int(raw.tick, 0));
  if (raw.t === 'pool') {
    const hp = numOrNull(raw.hp);
    if (hp == null) return null;
    const acked = numOrNull(raw.acked);
    return acked != null ? { tick, t: 'pool', hp, acked } : { tick, t: 'pool', hp };
  }
  if (raw.t === 'end') {
    const reason = raw.reason === 'timeout' ? 'timeout' : 'forced';
    return { tick, t: 'end', reason };
  }
  return null;
}

function sanitizeExpected(raw) {
  if (!isObj(raw)) return null;
  const leaked = raw.leaked != null ? int(raw.leaked, 0) : null;
  const killed = raw.killed != null ? int(raw.killed, 0) : null;
  const bossDamage = raw.bossDamage != null ? Math.round(Number(raw.bossDamage) || 0) : null;
  const duration = numOrNull(raw.duration);
  let bossByPlayer = null;
  if (isObj(raw.bossByPlayer)) {
    bossByPlayer = {};
    for (const [k, v] of Object.entries(raw.bossByPlayer)) {
      const pid = str(k, 48);
      if (pid) bossByPlayer[pid] = Math.round(Number(v) || 0);
    }
  }
  if (leaked == null && killed == null && bossDamage == null) return null;
  return { leaked, killed, bossDamage, ...(bossByPlayer ? { bossByPlayer } : {}), ...(duration != null ? { duration } : {}) };
}

/** Validate and sanitize an untrusted BattleSpec object before passing to createBattleFromSpec. */
export function sanitizeSpec(raw) {
  if (!isObj(raw)) return null;
  if (typeof raw.stageId !== 'string' || !raw.stageId) return null;
  if (raw.seed !== undefined && !(typeof raw.seed === 'number' && Number.isFinite(raw.seed)) && !(typeof raw.seed === 'string' && raw.seed.length)) return null;
  if (!Array.isArray(raw.players) || !raw.players.length || raw.players.length > 8) return null;
  for (const p of raw.players) {
    if (!isObj(p)) return null;
    if (typeof p.playerId !== 'string' || !p.playerId.trim()) return null;
    if (p.units !== undefined) {
      if (!Array.isArray(p.units) || p.units.length > MAX_UNITS_PER_PLAYER) return null;
      for (const u of p.units) {
        if (!isObj(u)) return null;
        const uidStr = u.chessId || u.tokenId || u.id;
        if (typeof uidStr !== 'string' || !uidStr.trim()) return null;
        if (u.row !== undefined && !Number.isFinite(Number(u.row))) return null;
        if (u.col !== undefined && !Number.isFinite(Number(u.col))) return null;
        if (u.items !== undefined && !Array.isArray(u.items)) return null;
      }
    }
    if (p.bonds !== undefined && !isObj(p.bonds)) return null;
  }
  if (raw.spawns !== undefined) {
    if (!Array.isArray(raw.spawns) || raw.spawns.length > MAX_SPAWNS_PER_BATTLE) return null;
    for (const sp of raw.spawns) {
      if (!isObj(sp)) return null;
      if (typeof sp.enemyKey !== 'string' || !sp.enemyKey.trim()) return null;
      if (sp.time !== undefined && !Number.isFinite(Number(sp.time))) return null;
    }
  }
  if (raw.routes !== undefined) {
    if (!Array.isArray(raw.routes) || raw.routes.length > MAX_ROUTES_PER_BATTLE) return null;
    for (const rt of raw.routes) {
      if (!isObj(rt)) return null;
    }
  }
  if (raw.boss !== undefined && raw.boss !== null) {
    if (!isObj(raw.boss)) return null;
    if (raw.boss.poolMax !== undefined && !(Number.isFinite(Number(raw.boss.poolMax)) && Number(raw.boss.poolMax) > 0)) return null;
  }
  const cloned = deepClone(raw);
  for (const p of cloned.players) {
    if (isObj(p.contentInfo)) delete p.contentInfo.funds;
  }
  return cloned;
}

function sanitizePlayer(p, fallbackSeat = 0) {
  if (!isObj(p)) return null;
  const playerId = str(p.playerId, 48) || `p_${fallbackSeat}`;
  const seat = Math.max(0, int(p.seat, fallbackSeat));
  return {
    playerId,
    name: str(p.name, 48) || `P${seat + 1}`,
    seat,
    bandId: str(p.bandId, 48),
    isBot: !!p.isBot,
  };
}

/** Normalize and strictly validate an untrusted replay payload. Throws coded Error on invalid input. */
export function sanitizeReplayPackage(raw) {
  if (!isObj(raw)) throw makeError('replay-invalid', 'not an object');
  if (raw.kind !== REPLAY_KIND) throw makeError('replay-invalid', 'wrong replay kind');
  if (int(raw.v, 0) > REPLAY_VERSION) throw makeError('replay-unsupported-version', 'newer replay format');
  if (int(raw.v, 0) !== REPLAY_VERSION) throw makeError('replay-invalid', 'missing replay version');
  if (!Array.isArray(raw.battles) || !raw.battles.length) throw makeError('replay-invalid', 'no battles');
  if (raw.battles.length > MAX_BATTLES_PER_MATCH) throw makeError('replay-invalid', 'too many battles');

  if (raw.players !== undefined && (!Array.isArray(raw.players) || raw.players.length > MAX_SEATS)) {
    throw makeError('replay-invalid', 'too many players');
  }
  const players = Array.isArray(raw.players)
    ? raw.players.map((p, i) => sanitizePlayer(p, i)).filter(Boolean)
    : [];
  const battles = [];
  for (const b of raw.battles) {
    if (!isObj(b)) throw makeError('replay-invalid', 'invalid battle entry');
    const spec = sanitizeSpec(b.spec);
    if (!spec) throw makeError('replay-invalid', 'invalid battle spec');
    let inputs = [];
    if (b.inputs !== undefined) {
      if (!Array.isArray(b.inputs)) throw makeError('replay-invalid', 'invalid battle inputs');
      if (b.inputs.length > MAX_INPUTS_PER_BATTLE) throw makeError('replay-invalid', 'too many battle inputs');
      inputs = [];
      for (const rawInp of b.inputs) {
        const inp = sanitizeInput(rawInp);
        if (!inp) throw makeError('replay-invalid', 'invalid battle input entry');
        inputs.push(inp);
      }
      inputs.sort((a, x) => a.tick - x.tick);
    }
    if (b.players !== undefined && (!Array.isArray(b.players) || b.players.length > 8)) {
      throw makeError('replay-invalid', 'too many battle players');
    }
    const bPlayers = Array.isArray(b.players)
      ? b.players.map((p, i) => sanitizePlayer(p, i)).filter(Boolean)
      : (spec.players || []).map((p, i) => sanitizePlayer(p, i)).filter(Boolean);
    battles.push({
      battleId: str(b.battleId, 80) || `b_${battles.length + 1}`,
      fieldId: str(b.fieldId, 80) || str(spec.fieldId, 80) || `f_${battles.length + 1}`,
      round: Math.max(1, int(b.round ?? spec.round, 1)),
      kind: str(b.kind ?? spec.kind, 24) || 'normal',
      speed: Number.isFinite(Number(b.speed)) && Number(b.speed) > 0 ? Math.min(8, Number(b.speed)) : 2,
      players: bPlayers,
      spec,
      inputs,
      expected: sanitizeExpected(b.expected),
    });
  }
  if (!battles.length) throw makeError('replay-invalid', 'no valid battle specs');

  const cs = str(raw.cs, 96) || str(battles[0]?.spec?.cs, 96) || null;
  const recordedAt = Number.isFinite(Number(raw.recordedAt)) ? int(raw.recordedAt, Date.now()) : Date.now();
  return {
    kind: REPLAY_KIND,
    v: REPLAY_VERSION,
    id: str(raw.id, 96) || `imp_${recordedAt}_${battles.length}`,
    appVersion: str(raw.appVersion, 32) || null,
    version: str(battles[0]?.spec?.version, 48) || str(raw.version, 48) || DEFAULT_VERSION,
    cs,
    mode: str(raw.mode, 32) || 'solo',
    difficulty: str(raw.difficulty, 24) || 'NORMAL',
    stageId: str(raw.stageId, 64) || str(battles[0]?.spec?.stageId, 64) || null,
    roundsPassed: Math.max(0, int(raw.roundsPassed, battles[battles.length - 1]?.round || 1)),
    victory: !!raw.victory,
    recordedAt,
    selfId: str(raw.selfId, 48) || players[0]?.playerId || null,
    players,
    battles,
  };
}

/** Check appVersion and content set compatibility before playback. */
export function checkReplayCompatibility(replay, {
  currentAppVersion = APP_VERSION,
  availableCs = null,
  vanillaCs = null,
} = {}) {
  const recordedAppVersion = replay?.appVersion || null;
  const appVersionMismatch = !!recordedAppVersion && !!currentAppVersion && recordedAppVersion !== currentAppVersion;
  const cs = replay?.cs || null;
  let missingContentSet = null;
  if (cs && cs !== vanillaCs) {
    if (availableCs instanceof Set) {
      if (!availableCs.has(cs)) missingContentSet = cs;
    } else if (Array.isArray(availableCs)) {
      if (!availableCs.includes(cs)) missingContentSet = cs;
    } else if (typeof availableCs === 'string') {
      if (availableCs !== cs) missingContentSet = cs;
    }
  }
  return { appVersionMismatch, recordedAppVersion, missingContentSet };
}

/**
 * Prepare a replay package for external export:
 * - Strips any non-schema fields (no session token, room code, server URL, or scripts).
 * - By default (`keepPlayerNames: false`), replaces all player nicknames (self and teammates) with seat labels (P1, P2, ...).
 */
export function anonymizeReplay(replay, { keepPlayerNames = false, keepTeammateNames = false } = {}) {
  const clean = sanitizeReplayPackage(replay);
  if (keepPlayerNames || keepTeammateNames) return clean;
  const seatLabel = (p, idx) => `P${Math.max(0, int(p?.seat, idx)) + 1}`;
  const renameList = (list) => list.map((p, i) => ({ ...p, name: seatLabel(p, i) }));
  clean.players = renameList(clean.players);
  clean.battles = clean.battles.map((b) => {
    const players = renameList(b.players);
    const spec = b.spec;
    if (Array.isArray(spec.players)) {
      spec.players = spec.players.map((sp, i) => {
        if (!isObj(sp)) return sp;
        const match = players.find((x) => x.playerId === sp.playerId);
        return match ? { ...sp, name: match.name } : { ...sp, name: `P${i + 1}` };
      });
    }
    return { ...b, players, spec };
  });
  return clean;
}

// ---- Recorder (pure JS, works in both browser and Node tests) ---------------------------------

/**
 * Create a client-side replay recorder attached to a BattleRunner instance.
 * Captures `b.start` specs, exact-tick `b.pool` / `b.end` inputs, and battle outcomes.
 */
export function createReplayRecorder(runner, {
  getState = () => null,
  appVersion = APP_VERSION,
  now = () => Date.now(),
} = {}) {
  let matchKey = null;
  let finalized = false;
  let lastFinalizedId = null;
  let lastFinalizedPkg = null;
  const battles = new Map();
  const offs = [];

  function reset(key = null) {
    matchKey = key;
    finalized = false;
    lastFinalizedId = null;
    lastFinalizedPkg = null;
    battles.clear();
  }

  function battlePrefixOf(battleId) {
    if (typeof battleId !== 'string' || !battleId) return null;
    const dot = battleId.indexOf('.');
    return dot > 0 ? battleId.slice(0, dot) : null;
  }

  function computeMatchKey(st, battleId = null) {
    if (st?.matchKey) return String(st.matchKey);
    const roomPart = st?.room?.code || null;
    const prefix = battlePrefixOf(battleId);
    const instancePart = prefix ?? st?.pub?.matchId ?? st?.pub?.seed ?? null;
    if (roomPart && instancePart != null) return `${roomPart}:${instancePart}`;
    if (instancePart != null) return `match:${instancePart}`;
    return roomPart;
  }

  function ensureMatchKey(battleId = null) {
    const st = getState();
    const key = computeMatchKey(st, battleId);
    if (finalized) {
      battles.clear();
      finalized = false;
      matchKey = key;
      return st;
    }
    if (key && matchKey && key !== matchKey) {
      battles.clear();
      lastFinalizedId = null;
      lastFinalizedPkg = null;
    }
    if (key) matchKey = key;
    return st;
  }

  // clientCombat._ccField assigns prefix.round.sequence[.fieldId]. Only the sequence
  // tells a replayed round apart from earlier waves or a different spectator view.
  function revoked(battleId, cuts) {
    if (!cuts?.length) return false;
    const [, round, seq] = battleId.split('.', 3);
    return cuts.some(([from, through]) => Number(round) >= from && Number(seq) <= through);
  }

  function applyRewind(cuts) {
    if (!cuts?.length) return;
    for (const id of battles.keys()) if (revoked(id, cuts)) battles.delete(id);
  }

  function onStart(ev) {
    if (!ev || !ev.battleId || !isObj(ev.spec)) return;
    const st = ensureMatchKey(ev.battleId);
    applyRewind(st?.pub?.replayCuts);
    if (revoked(ev.battleId, st?.pub?.replayCuts)) return;
    if (battles.has(ev.battleId)) return;
    if (battles.size >= MAX_BATTLES_PER_MATCH) return;
    const cleanSpec = sanitizeSpec(ev.spec);
    if (!cleanSpec) return;
    const pubPlayers = Array.isArray(st?.pub?.players) ? st.pub.players : [];
    const byId = new Map(pubPlayers.map((p) => [p.playerId, p]));
    const bPlayers = (Array.isArray(ev.spec.players) ? ev.spec.players : []).map((sp, i) => {
      const pp = byId.get(sp.playerId);
      return sanitizePlayer({
        playerId: sp.playerId,
        name: pp?.name || sp.name || `P${i + 1}`,
        seat: pp?.seat ?? sp.seat ?? i,
        bandId: pp?.bandId || sp.bandId || null,
        isBot: !!(pp?.isBot ?? sp.isBot),
      }, i);
    }).filter(Boolean);
    battles.set(ev.battleId, {
      battleId: ev.battleId,
      fieldId: ev.fieldId || ev.spec.fieldId || ev.battleId,
      round: Math.max(1, int(ev.spec.round ?? st?.pub?.round, 1)),
      kind: str(ev.kind ?? ev.spec.kind, 24) || 'normal',
      speed: Number.isFinite(Number(ev.speed)) && Number(ev.speed) > 0 ? Number(ev.speed) : 2,
      players: bPlayers,
      spec: cleanSpec,
      inputs: [],
      expected: null,
    });
  }

  function onPool(ev) {
    if (!ev || !ev.battleId) return;
    const entry = battles.get(ev.battleId);
    if (!entry || entry.inputs.length >= MAX_INPUTS_PER_BATTLE) return;
    const inp = sanitizeInput({ tick: ev.tick, t: 'pool', hp: ev.hp, acked: ev.acked });
    if (inp) entry.inputs.push(inp);
  }

  function onEnd(ev) {
    if (!ev || !ev.battleId) return;
    const entry = battles.get(ev.battleId);
    if (!entry || entry.inputs.length >= MAX_INPUTS_PER_BATTLE) return;
    const inp = sanitizeInput({ tick: ev.tick, t: 'end', reason: ev.reason });
    if (inp) entry.inputs.push(inp);
  }

  function onFinish(ev) {
    if (!ev || !ev.battleId) return;
    const entry = battles.get(ev.battleId);
    if (!entry) return;
    const outcome = extractBattleOutcome(ev.result, ev.battle);
    if (outcome) entry.expected = outcome;
  }

  if (runner && typeof runner.on === 'function') {
    offs.push(runner.on('replay:start', onStart));
    offs.push(runner.on('replay:pool', onPool));
    offs.push(runner.on('replay:end', onEnd));
    offs.push(runner.on('replay:finish', onFinish));
  }

  /** Freeze captured battles into a sanitized replay package (typically on `m.result`). */
  function finalize(res, ctx = {}) {
    const st = getState();
    const pub = ctx.pub || st?.pub || null;
    const selfId = ctx.selfId || st?.myId || res?.selfId || null;
    const id = res ? recordId(res, selfId) : `rep_${now()}_${battles.size}`;
    // Duplicate / re-sent m.result for the same finished match: return the frozen package idempotently.
    if (finalized && lastFinalizedId && id === lastFinalizedId) {
      return lastFinalizedPkg;
    }
    applyRewind(pub?.replayCuts);
    const list = [...battles.values()].filter((b) => !!b.spec);
    if (!list.length) return null;
    const content = contentOf(ctx.content || st?.content || res?.content || null);
    const version = versionOf(ctx.version || st?.version || res?.version || null) || DEFAULT_VERSION;
    const playersRaw = Array.isArray(res?.players) && res.players.length
      ? res.players
      : (Array.isArray(pub?.players) ? pub.players : list[0].players);
    const players = playersRaw.map((p, i) => sanitizePlayer(p, i)).filter(Boolean);
    const pkg = sanitizeReplayPackage({
      kind: REPLAY_KIND,
      v: REPLAY_VERSION,
      id,
      appVersion,
      version,
      cs: content?.cs || list[0]?.spec?.cs || null,
      mode: res?.mode || pub?.mode || (players.length > 1 ? 'coop' : 'solo'),
      difficulty: res?.difficulty || pub?.difficulty || 'NORMAL',
      stageId: res?.stageId || pub?.stageId || list[0]?.spec?.stageId || null,
      roundsPassed: res?.roundsPassed ?? pub?.round ?? list[list.length - 1]?.round ?? 1,
      victory: !!res?.victory,
      recordedAt: now(),
      selfId,
      players,
      battles: list,
    });
    finalized = true;
    lastFinalizedId = pkg.id;
    lastFinalizedPkg = pkg;
    battles.clear();
    return pkg;
  }

  function dispose() {
    for (const off of offs.splice(0)) {
      try { off?.(); } catch { /* ignore */ }
    }
    battles.clear();
  }

  return { reset, applyRewind, finalize, dispose, get battleCount() { return battles.size; } };
}

// ---- Share code & JSON serialization (Safari 15+ safe) ----------------------------------------

function bytesToBase64(bytes) {
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  }
  return globalThis.btoa(bin);
}

function base64ToBytes(b64) {
  const bin = globalThis.atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function gzipBytes(bytes) {
  if (typeof globalThis.CompressionStream !== 'function') return null;
  const cs = new globalThis.CompressionStream('gzip');
  const writer = cs.writable.getWriter();
  writer.write(bytes);
  writer.close();
  const reader = cs.readable.getReader();
  const chunks = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    total += value.byteLength;
    if (total > MAX_REPLAY_BYTES) throw makeError('replay-too-large', 'compressed replay too large');
  }
  const out = new Uint8Array(total);
  let off = 0;
  for (const c of chunks) { out.set(c, off); off += c.byteLength; }
  return out;
}

async function gunzipBytes(bytes) {
  if (typeof globalThis.DecompressionStream !== 'function') {
    throw makeError('replay-decompress-unsupported', 'DecompressionStream unavailable');
  }
  const ds = new globalThis.DecompressionStream('gzip');
  const writer = ds.writable.getWriter();
  writer.write(bytes);
  writer.close();
  const reader = ds.readable.getReader();
  const chunks = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    total += value.byteLength;
    if (total > MAX_REPLAY_BYTES) throw makeError('replay-too-large', 'decompressed replay too large');
  }
  const out = new Uint8Array(total);
  let off = 0;
  for (const c of chunks) { out.set(c, off); off += c.byteLength; }
  return out;
}

/** Serialize a replay to a privacy-sanitized JSON string. */
export function serializeReplayFile(replay, { keepTeammateNames = false } = {}) {
  const clean = anonymizeReplay(replay, { keepTeammateNames });
  const text = JSON.stringify(clean);
  if (text.length > MAX_REPLAY_BYTES) throw makeError('replay-too-large', 'replay exceeds size limit');
  return text;
}

/** Encode a replay as a compact share code (`SPREP1:` gzip or `SPREP0:` raw fallback on Safari < 16.4). */
export async function encodeReplayShareCode(replay, { keepTeammateNames = false, compress = true } = {}) {
  const text = serializeReplayFile(replay, { keepTeammateNames });
  const rawBytes = new TextEncoder().encode(text);
  if (rawBytes.byteLength > MAX_REPLAY_BYTES) throw makeError('replay-too-large', 'replay exceeds size limit');
  if (compress) {
    try {
      const gz = await gzipBytes(rawBytes);
      if (gz && gz.byteLength < rawBytes.byteLength) {
        return SHARE_PREFIX_GZIP + bytesToBase64(gz);
      }
    } catch (err) {
      if (err?.code === 'replay-too-large') throw err;
    }
  }
  return SHARE_PREFIX_RAW + bytesToBase64(rawBytes);
}

/** Parse and validate untrusted JSON text or a share code (`SPREP1:` / `SPREP0:`). */
export async function parseReplayInput(text) {
  if (typeof text !== 'string') throw makeError('replay-invalid', 'expected string');
  const trimmed = text.trim();
  if (!trimmed) throw makeError('replay-invalid', 'empty input');
  if (trimmed.length > MAX_REPLAY_BYTES * 2) throw makeError('replay-too-large', 'input too large');

  let jsonText = trimmed;
  if (trimmed.startsWith(SHARE_PREFIX_GZIP)) {
    const b64 = trimmed.slice(SHARE_PREFIX_GZIP.length).replace(/\s+/g, '');
    if (b64.length > Math.ceil((MAX_REPLAY_BYTES * 4) / 3) + 8) throw makeError('replay-too-large', 'share code too large');
    let bytes;
    try { bytes = base64ToBytes(b64); } catch { throw makeError('replay-invalid', 'bad base64'); }
    if (bytes.byteLength > MAX_REPLAY_BYTES) throw makeError('replay-too-large', 'compressed data too large');
    const plain = await gunzipBytes(bytes);
    jsonText = new TextDecoder().decode(plain);
  } else if (trimmed.startsWith(SHARE_PREFIX_RAW)) {
    const b64 = trimmed.slice(SHARE_PREFIX_RAW.length).replace(/\s+/g, '');
    if (b64.length > Math.ceil((MAX_REPLAY_BYTES * 4) / 3) + 8) throw makeError('replay-too-large', 'share code too large');
    let bytes;
    try { bytes = base64ToBytes(b64); } catch { throw makeError('replay-invalid', 'bad base64'); }
    if (bytes.byteLength > MAX_REPLAY_BYTES) throw makeError('replay-too-large', 'raw data too large');
    jsonText = new TextDecoder().decode(bytes);
  } else if (trimmed.length > MAX_REPLAY_BYTES) {
    throw makeError('replay-too-large', 'json too large');
  }

  let parsed;
  try { parsed = JSON.parse(jsonText); } catch { throw makeError('replay-invalid', 'bad json'); }
  return sanitizeReplayPackage(parsed);
}

// ---- IndexedDB persistence with total quota pruning -------------------------------------------

/** Reactive index of saved replays in IndexedDB: `{ ready, ids: string[], metas: object[] }`. */
export const replayIndexStore = createStore({ ready: false, ids: [], metas: [] });

function metaOf(pkg, byteSize = 0) {
  return {
    id: pkg.id,
    appVersion: pkg.appVersion || null,
    version: pkg.version || DEFAULT_VERSION,
    cs: pkg.cs || null,
    mode: pkg.mode,
    difficulty: pkg.difficulty,
    roundsPassed: pkg.roundsPassed,
    victory: !!pkg.victory,
    recordedAt: pkg.recordedAt || 0,
    battleCount: Array.isArray(pkg.battles) ? pkg.battles.length : 0,
    byteSize: Math.max(0, int(byteSize, 0)),
  };
}

function estimateBytes(pkg) {
  try { return JSON.stringify(pkg).length * 2; } catch { return 0; }
}

const META_STORE = 'metas';
const NOTE_PREFIX = 'sp.notes.v1.';
let updates = null;
try {
  if (typeof window !== 'undefined' && window === globalThis && typeof BroadcastChannel === 'function') {
    updates = new BroadcastChannel('sp-replay-index');
  }
} catch { /* cross-tab notifications unavailable */ }

export function replayNoteKey(replay, battleIdx) {
  return NOTE_PREFIX + JSON.stringify([replay.id, replay.recordedAt, replay.battles[battleIdx].battleId, battleIdx]);
}

// localStorage is outside the IndexedDB transaction. Only touch matching keys after commit.
// A full clear also removes orphaned markers left by older clients.
function removeNotes(removed, clear) {
  if (!clear && !removed.length) return;
  const times = new Map(removed.map(m => [m.id, m.recordedAt]));
  try {
    const keys = [];
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key?.startsWith(NOTE_PREFIX)) continue;
      let parts;
      try { parts = JSON.parse(key.slice(NOTE_PREFIX.length)); } catch { continue; }
      if (!Array.isArray(parts) || parts.length !== 4) continue;
      const [id, time, battleId, index] = parts;
      if (typeof id !== 'string' || !Number.isFinite(time) || typeof battleId !== 'string' || !Number.isInteger(index)) continue;
      if (clear || times.get(id) === time) keys.push(key);
    }
    for (const key of keys) localStorage.removeItem(key);
  } catch { /* storage disabled */ }
}

function upgradeReplayDb(req) {
  const db = req.result;
  const metas = db.createObjectStore(META_STORE, { keyPath: 'id' });
  metas.createIndex('recordedAt', 'recordedAt');
  if (!db.objectStoreNames.contains(STORE_NAME)) {
    db.createObjectStore(STORE_NAME, { keyPath: 'id' });
    return;
  }
  // v1 kept only bodies. Backfill once in the versionchange transaction, one replay at a time.
  const scan = req.transaction.objectStore(STORE_NAME).openCursor();
  scan.onsuccess = () => {
    const cursor = scan.result;
    if (!cursor) return;
    const raw = cursor.value;
    metas.put(metaOf(raw, raw._byteSize || estimateBytes(raw)));
    cursor.continue();
  };
}

/** Both stores share one write transaction so concurrent tabs enforce the same quotas. */
export function createReplayStorage({
  idb = () => globalThis.indexedDB || null,
  maxTotalBytes = MAX_TOTAL_REPLAY_BYTES,
  maxCount = MAX_SAVED_REPLAYS,
  store = replayIndexStore,
} = {}) {
  let dbPromise = null;

  function openDb() {
    if (dbPromise) return dbPromise;
    const factory = typeof idb === 'function' ? idb() : idb;
    if (!factory || typeof factory.open !== 'function') return Promise.resolve(null);
    const req = factory.open(DB_NAME, 2);
    dbPromise = new Promise((resolve) => {
      let blocked = false;
      req.onupgradeneeded = () => upgradeReplayDb(req);
      req.onblocked = () => { blocked = true; dbPromise = null; resolve(null); };
      req.onerror = () => { if (!blocked) dbPromise = null; resolve(null); };
      req.onsuccess = () => {
        const db = req.result;
        if (blocked) { db.close(); return; }
        db.onversionchange = db.onclose = () => { db.close(); dbPromise = null; };
        resolve(db);
      };
    });
    return dbPromise;
  }

  function publish(metas) {
    // Match the index's primary-key order on ties, including newly appended imports.
    metas.sort((a, b) => b.recordedAt - a.recordedAt || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    store.set({ ready: true, ids: metas.map(m => m.id), metas });
    return metas;
  }

  async function refreshIndex() {
    try {
      const db = await openDb();
      if (!db) return publish([]);
      const tx = db.transaction(META_STORE, 'readonly');
      const req = tx.objectStore(META_STORE).index('recordedAt').getAll();
      return await new Promise(resolve => {
        tx.oncomplete = () => resolve(publish(req.result));
        tx.onabort = () => resolve([]);
      });
    } catch { return publish([]); }
  }

  // Read the small summaries in eviction order. Queue deletes and puts inside onsuccess
  // (no async gap) and publish the resulting index only when both stores have committed.
  async function change({ put = null, removeId = null, clear = false }) {
    try {
      const db = await openDb();
      if (!db) return false;
      const tx = db.transaction([STORE_NAME, META_STORE], 'readwrite');
      const bodies = tx.objectStore(STORE_NAME);
      const metas = tx.objectStore(META_STORE);
      const req = metas.index('recordedAt').getAll();
      return await new Promise(resolve => {
        const removed = [];
        const next = [];
        tx.onabort = () => resolve(false);
        tx.oncomplete = () => {
          removeNotes(removed, clear);
          publish(next);
          try { updates?.postMessage('changed'); } catch { /* the tab may already be closing */ }
          resolve(true);
        };
        req.onsuccess = () => {
          try {
            if (clear) {
              bodies.clear();
              metas.clear();
              return;
            }
            const id = put?.id ?? removeId;
            let bytes = put?._byteSize ?? 0;
            for (const meta of req.result) {
              if (meta.id === id) {
                if (!put || meta.recordedAt !== put.recordedAt) removed.push(meta);
              } else {
                next.push(meta);
                bytes += meta.byteSize;
              }
            }
            while (put && next.length && (bytes > maxTotalBytes || next.length + 1 > maxCount)) {
              const oldest = next.shift();
              removed.push(oldest);
              bytes -= oldest.byteSize;
            }
            for (const old of removed) {
              bodies.delete(old.id);
              metas.delete(old.id);
            }
            if (put) {
              const meta = metaOf(put, put._byteSize);
              bodies.put(put);
              metas.put(meta);
              next.push(meta);
            }
          } catch { tx.abort(); }
        };
      });
    } catch { return false; }
  }

  async function save(pkg) {
    try {
      const clean = sanitizeReplayPackage(pkg);
      const byteSize = estimateBytes(clean);
      if (!byteSize || byteSize > MAX_REPLAY_BYTES * 2 || byteSize > maxTotalBytes || maxCount < 1) return false;
      return change({ put: { ...clean, _byteSize: byteSize } });
    } catch { return false; }
  }

  async function load(id) {
    if (typeof id !== 'string' || !id) return null;
    try {
      const db = await openDb();
      if (!db) return null;
      const raw = await new Promise((resolve) => {
        try {
          const tx = db.transaction(STORE_NAME, 'readonly');
          const req = tx.objectStore(STORE_NAME).get(id);
          req.onsuccess = () => resolve(req.result || null);
          req.onerror = () => resolve(null);
        } catch { resolve(null); }
      });
      if (!raw) return null;
      return sanitizeReplayPackage(raw);
    } catch {
      return null;
    }
  }

  async function remove(id) {
    if (typeof id !== 'string' || !id) return false;
    return change({ removeId: id });
  }

  function clearAll() {
    return change({ clear: true });
  }

  return { refreshIndex, save, load, remove, clearAll };
}

export const replayStorage = createReplayStorage();
if (updates) updates.onmessage = () => {
  if (replayIndexStore.get().ready) replayStorage.refreshIndex();
};
