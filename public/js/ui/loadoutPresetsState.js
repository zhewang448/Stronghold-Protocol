// Browser adapter: strict persistence first, publish to existing sync stores only after success.
import { createStore, store } from '../store.js';
import { canChangeClientPreference } from '../clientPreferences.js';
import { data } from '../data.js';
import { pageVersion } from '../content.js';
import { PHASE } from '../../../shared/constants.js';
import { DEFAULT_VERSION, VERSIONS } from '../../../shared/versions.js';
import { ruleOption } from '../../../shared/plugins/rules.js';
import { effectiveRoomRules } from '../../../shared/roomConvenience.js';
import { loadoutStore, preparePresetLoadout, publishPresetLoadout, preparePresetOwnership, publishPresetOwnership } from './loadoutSync.js';
import { skinsStore, skinRandomStore, SKIN_RANDOM_PREF } from './skins.js';
import { cleanPicks, parseStoredDiy, diyPrefKey, sanitizeDiyPicks } from './diyModel.js';
import { PRESETS_KEY, readLibrary, atomicWrite, snapshotOf, snapshotEqual, mergeSnapshot, diyWrites, presetError, stable } from './loadoutPresetsModel.js';
import { rosterOf } from './loadoutModel.js';
import { checkLoadout, cultivationCharIds } from '../../../shared/protocol.js';
import { isDroppableChess } from '../../../shared/standIn.js';

function initial() {
  try { return { library: readLibrary(), error: null }; } catch (e) { return { library: null, error: e.code }; }
}
export const presetsStore = createStore(initial());
export function reloadPresets() { presetsStore.set(initial()); }
globalThis.addEventListener?.('storage', e => { if (e.key === PRESETS_KEY || e.key === null) reloadPresets(); });
export function currentPresetState(storage = globalThis.localStorage, versions = VERSIONS.map(v => v.id)) {
  const s = loadoutStore.get();
  const diy = {};
  for (const v of VERSIONS) {
    if (!versions.includes(v.id)) continue;
    if (v.id === s.diyVersion) diy[v.id] = s.diy;
    else {
      const raw = storage?.getItem('sp.pref.' + diyPrefKey(v.id));
      try { diy[v.id] = raw === null ? {} : parseStoredDiy(JSON.parse(raw)); } catch { throw presetError('invalid'); }
    }
  }
  return { byChar: s.byChar || {}, ops: s.ops, skins: skinsStore.get().skins, random: skinRandomStore.saved(), notOwnedChars: s.notOwnedChars, diy };
}
export function saveLibrary(library, storage = globalThis.localStorage) {
  atomicWrite([[PRESETS_KEY, JSON.stringify(library)]], storage);
  presetsStore.set({ library, error: null });
}
export function capturePreset(parts, versions, scope = null) {
  if (!loadoutStore.get().byChar) throw presetError('loading');
  return snapshotOf(currentPresetState(globalThis.localStorage, versions), parts, versions, scope);
}
export function presetDirty(item) {
  try { return !snapshotEqual(capturePreset({ ...item.snapshot.loadout.extension.sections, ownership: item.snapshot.ownership !== undefined }, Object.keys(item.snapshot.diy), item.snapshot.scope || null), item.snapshot); } catch { return true; }
}
export function presetPermissions(app = store.get(), ls = loadoutStore.get()) {
  const phase = app.match?.public?.phase;
  const playing = !!app.room?.inMatch;
  const prep = phase === PHASE.PREP && ruleOption(effectiveRoomRules(app.room), 'prepLoadout') === 'prep' && !app.match?.private?.ready;
  return { loadout: !((playing && phase && phase !== PHASE.INFO_CHECK && phase !== PHASE.LOBBY && !prep) || ls.sync === 'locked'),
    skinRandom: canChangeClientPreference('skinRandom.scope') && canChangeClientPreference('skinRandom.auto'),
    skinLocks: canChangeClientPreference('skinRandom.locked'),
    diy: !playing && ls.diySync !== 'locked', ownership: !playing && ls.ownSync !== 'locked' && ls.notOwnedChars != null };
}
const gameplay = ['skills', 'modules', 'potential', 'cultivate'];
export function presetPartLocked(key, permissions) {
  return permissions[gameplay.includes(key) ? 'loadout' : key] === false;
}
export function presetPartsLocked(parts, permissions = presetPermissions()) {
  return Object.keys(parts).some(key => parts[key] && presetPartLocked(key, permissions));
}
function prepareSkinRandom(parts, random) {
  if (!parts.skinRandom && !parts.skinLocks) return;
  return skinRandomStore.prepare({
    ...(parts.skinRandom ? { scope: random.scope, auto: random.auto } : {}),
    ...(parts.skinLocks ? { locked: random.locked } : {}),
  });
}
/** A welcome without a version list offers only the root data (server/versions.js). */
export function presetVersions(list = store.get().versions) {
  return VERSIONS.filter(v => list?.length ? list.some(entry => entry.id === v.id) : v.id === DEFAULT_VERSION);
}
async function readTable(version, name) {
  try {
    const response = await fetch('/data/' + version.dir + name + '.json');
    if (!response.ok) throw presetError('data');
    const table = await response.json();
    if (!table || typeof table !== 'object' || Array.isArray(table)) throw presetError('data');
    return table;
  } catch { throw presetError('data'); }
}
let operatorRosters = null;
/** Official selectable chess rosters only. DIY-only operators remain covered by the all-settings option. */
export async function loadPresetRosters() {
  const list = store.get().versions;
  if (operatorRosters && operatorRosters.list === list) return operatorRosters.value;
  const rows = await Promise.all(presetVersions(list).map(async v => {
    const chess = await readTable(v, 'chess');
    const ids = [...new Set(rosterOf(Object.values(chess)).map(c => c.charId))];
    if (!ids.length) throw presetError('data');
    return [v.id, ids];
  }));
  if (list !== store.get().versions) throw presetError('stale');
  operatorRosters = { list, value: Object.fromEntries(rows) };
  return operatorRosters.value;
}
const versionData = new Map();
async function getVersionData(id, needBackups) {
  if (id === pageVersion()) {
    if (!data.get('chess') || (needBackups && !data.get('backups'))) throw presetError('loading');
    return { chess: data.get('chess'), backups: data.get('backups') };
  }
  const list = store.get().versions;
  const v = presetVersions(list).find(v => v.id === id);
  if (!v) throw presetError('unavailable');
  let tables = versionData.get(id);
  if (!tables || tables.list !== list) {
    tables = { list, chess: await readTable(v, 'chess') };
    if (store.get().versions !== list) throw presetError('stale');
    versionData.set(id, tables);
  }
  if (needBackups && !tables.backups) tables.backups = await readTable(v, 'backups');
  return tables;
}
/** Preview may load other versions, but never changes pageVersion, preferences, room or store. */
export async function inspectPreset(item, versions) {
  const diy = {}, dropped = [];
  for (const id of versions) {
    const raw = item.snapshot.diy[id];
    if (!raw) continue;
    if (!presetVersions().some(v => v.id === id)) throw presetError('unavailable');
    const tables = await getVersionData(id, true);
    const clean = sanitizeDiyPicks(raw, tables, loadoutStore.get().diyKitted);
    diy[id] = cleanPicks(raw);
    for (const [slot, pick] of Object.entries(raw)) {
      // Normalisation may add defaults; report loss of the pick, not harmless default fields.
      if (!clean[slot] || clean[slot].charId !== pick.charId
        || (pick.skillIndex !== undefined && clean[slot].skillIndex !== pick.skillIndex)
        || (pick.uniEquipId != null && clean[slot].uniEquipId !== pick.uniEquipId)) {
        dropped.push({ version: id, slot, name: tables.backups?.units?.[pick.charId]?.name || pick.charId });
        delete diy[id][slot];
      }
    }
  }
  return { diy, dropped };
}
/** Rechecks phases after asynchronous validation, before any persistent or observable mutation. */
export async function applyPreset(item, parts, versions, { skipInvalid = false, storage = globalThis.localStorage } = {}) {
  if (!loadoutStore.get().byChar) throw presetError('loading');
  if (parts.ownership && item.snapshot.ownership === undefined) throw presetError('invalid');
  const shownVersion = pageVersion(), contentId = data.contentId(), list = store.get().versions;
  const inspected = await inspectPreset(item, versions);
  if (parts.ownership && item.snapshot.ownership !== undefined) await validateOwnership(item.snapshot);
  if (shownVersion !== pageVersion() || contentId !== data.contentId() || list !== store.get().versions) throw presetError('stale');
  if (inspected.dropped.length && !skipInvalid) return { needsConfirmation: inspected.dropped };
  const allowed = presetPermissions();
  if (presetPartsLocked(parts, allowed) || (!allowed.diy && versions.length)) throw presetError('locked');
  if (!Object.values(parts).some(Boolean) && !versions.length) throw presetError('empty');
  const library = readLibrary(storage);
  if (!library.items.some(p => p.id === item.id && stable(p) === stable(item))) throw presetError('stale');
  const next = mergeSnapshot(currentPresetState(storage, []), item.snapshot, parts);
  const random = prepareSkinRandom(parts, next.random);
  const selected = { ...item.snapshot.loadout.extension.sections, ownership: item.snapshot.ownership !== undefined };
  const full = stable(selected) === stable(parts) && stable(Object.keys(item.snapshot.diy).sort()) === stable([...versions].sort()) && !inspected.dropped.length;
  const nextLibrary = { ...library, activeId: full ? item.id : null };
  const changesLoadout = gameplay.some(k => parts[k]);
  const writes = [...(changesLoadout ? [['sp.pref.loadout', JSON.stringify(preparePresetLoadout(next.byChar, next.ops))]] : []),
    ...(parts.skins ? [['sp.pref.skins', JSON.stringify(next.skins)]] : []),
    ...(random ? [['sp.pref.' + SKIN_RANDOM_PREF, JSON.stringify(random.value)]] : []),
    ...(parts.ownership && item.snapshot.ownership !== undefined ? [['sp.pref.ownership', JSON.stringify(preparePresetOwnership(next.notOwnedChars))]] : []),
    ...diyWrites(inspected.diy), [PRESETS_KEY, JSON.stringify(nextLibrary)]];
  atomicWrite(writes, storage);
  // All writes succeeded: publish complete snapshots. Existing sync debounces the resulting requests.
  const currentDiy = Object.hasOwn(inspected.diy, pageVersion()) ? cleanPicks(inspected.diy[pageVersion()]) : undefined;
  if (changesLoadout) publishPresetLoadout(next.byChar, next.ops, currentDiy);
  else if (currentDiy !== undefined) loadoutStore.set({ diy: currentDiy });
  if (parts.skins) skinsStore.set({ skins: next.skins });
  random?.commit();
  if (parts.ownership && item.snapshot.ownership !== undefined) publishPresetOwnership(next.notOwnedChars);
  presetsStore.set({ library: nextLibrary, error: null });
  return { applied: true, skipped: inspected.dropped };
}

/** File imports share snapshot replacement, phase guards and transaction semantics without creating a preset. */
export function applyTransferredSnapshot(snapshot, parts, storage = globalThis.localStorage) {
  if (!loadoutStore.get().byChar) throw presetError('loading');
  if (parts.ownership && snapshot.ownership === undefined) throw presetError('invalid');
  const changesLoadout = gameplay.some(k => parts[k]);
  if (presetPartsLocked(parts)) throw presetError('locked');
  if (!Object.values(parts).some(Boolean)) throw presetError('empty');
  if (snapshot.scope && !snapshot.scope.charIds.length && Object.entries(parts).some(([key, on]) => on && key !== 'skinRandom')) throw presetError('scopeEmpty');
  const next = mergeSnapshot(currentPresetState(storage, []), snapshot, parts);
  const random = prepareSkinRandom(parts, next.random);
  const writes = [...(changesLoadout ? [['sp.pref.loadout', JSON.stringify(preparePresetLoadout(next.byChar, next.ops))]] : []),
    ...(parts.skins ? [['sp.pref.skins', JSON.stringify(next.skins)]] : []),
    ...(random ? [['sp.pref.' + SKIN_RANDOM_PREF, JSON.stringify(random.value)]] : []),
    ...(parts.ownership && snapshot.ownership !== undefined ? [['sp.pref.ownership', JSON.stringify(preparePresetOwnership(next.notOwnedChars))]] : [])];
  atomicWrite(writes, storage);
  if (changesLoadout) publishPresetLoadout(next.byChar, next.ops);
  if (parts.skins) skinsStore.set({ skins: next.skins });
  random?.commit();
  if (parts.ownership && snapshot.ownership !== undefined) publishPresetOwnership(next.notOwnedChars);
}

/** Resolve as much as possible on the page. A failed history request matters only
 * if the remaining offered versions cannot establish every requested choice. */
async function checkVersions(accept, needBackups) {
  const current = pageVersion(), list = store.get().versions;
  if (accept(await getVersionData(current, needBackups))) return;
  let failed = false;
  for (const v of presetVersions(list)) {
    if (v.id === current) continue;
    if (list !== store.get().versions || current !== pageVersion()) throw presetError('stale');
    let table;
    try { table = await getVersionData(v.id, needBackups); } catch (e) {
      if (e.code !== 'data') throw e;
      failed = true;
      continue;
    }
    if (accept(table)) return;
  }
  throw presetError(failed ? 'data' : 'choice');
}

/** Keep valid explicit defaults, but never turn rejected choices into an empty replacement.
 * Historical-only choices may be valid in another official version and must remain stored. */
export async function validateTransferChoices(snapshot, parts, sourceOps = []) {
  const initialVersion = pageVersion(), initialContent = data.contentId(), list = store.get().versions;
  if (!data.get('chess') || ((parts.potential || parts.cultivate) && !data.get('backups'))) throw presetError('loading');
  if (parts.ownership && snapshot.ownership !== undefined) await validateOwnership(snapshot);
  const allowed = snapshot.scope ? new Set(snapshot.scope.charIds) : null;
  let entries = parts.skills || parts.modules ? Object.entries(snapshot.loadout.byChar || {}).filter(([id]) => !allowed || allowed.has(id)) : [];
  let ops = parts.potential || parts.cultivate ? [...new Set([...Object.keys(snapshot.loadout.ops || {}), ...sourceOps])].filter(id => !allowed || allowed.has(id)) : [];
  const validChoice = (base, entry, table) => {
    if (!base) return false;
    const fields = {};
    if (parts.skills && entry.skill !== undefined) fields.skill = entry.skill;
    if (parts.modules && entry.module !== undefined) fields.module = entry.module;
    if (!Object.keys(fields).length) return true;
    return !!checkLoadout({ [base.chessId]: fields }, key => table.chess[key] || null).ok;
  };
  if (entries.length) await checkVersions(table => {
    const roster = rosterOf(Object.values(table.chess));
    entries = entries.filter(([id, entry]) => !validChoice(roster.find(c => c.charId === id), entry, table));
    return !entries.length;
  }, false);
  if (ops.length) await checkVersions(table => {
    const known = cultivationCharIds(table.chess, table.backups);
    ops = ops.filter(id => !known.has(id));
    return !ops.length;
  }, true);
  if (pageVersion() !== initialVersion || data.contentId() !== initialContent || list !== store.get().versions) throw presetError('stale');
}

async function validateOwnership(snapshot) {
  const scope = snapshot.scope ? new Set(snapshot.scope.charIds) : null;
  const missing = new Set(snapshot.ownership.filter(id => !scope || scope.has(id)));
  if (!missing.size) return;
  await checkVersions(({ chess }) => {
    for (const char of Object.values(chess)) if (isDroppableChess(char)) missing.delete(char.charId);
    return !missing.size;
  }, false);
}
