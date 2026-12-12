import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { VERSIONS, DEFAULT_VERSION, versionById } from '../../shared/versions.js';
import { isDroppableChess } from '../../shared/standIn.js';
import { data } from '../../public/js/data.js';
import { store } from '../../public/js/store.js';
import { loadoutStore } from '../../public/js/ui/loadoutSync.js';
import { readyOperatorScope } from '../../public/js/ui/loadoutPresets.js';
import { snapshotOf, putPreset, PRESETS_KEY } from '../../public/js/ui/loadoutPresetsModel.js';
import { loadPresetRosters, validateTransferChoices, applyPreset, inspectPreset, saveLibrary } from '../../public/js/ui/loadoutPresetsState.js';

const root = versionById(DEFAULT_VERSION), first = versionById('act1autochess'), third = versionById('act3autochess@V3_1_1');
const chessUrl = v => '/data/' + v.dir + 'chess.json';
const read = url => JSON.parse(readFileSync(new URL('../..' + url, import.meta.url), 'utf8'));
const parts = { ownership: true };
function fixture(t, versions, current = root) {
  const urls = [], unavailable = new Set();
  t.mock.method(globalThis, 'fetch', async url => {
    urls.push(url);
    return unavailable.has(url) ? { ok: false, status: 404 } : { ok: true, json: () => read(url) };
  });
  const chess = read(chessUrl(current));
  data.setContent({ id: current.id, values: new Map([['chess', chess]]) });
  store.set({ versions });
  loadoutStore.set({ byChar: {}, notOwnedChars: [], ownSync: 'idle' });
  return { urls, unavailable, currentId: Object.values(chess).find(isDroppableChess).charId };
}
const choices = ownership => ({ ownership, loadout: {} });

test('roster filters use exactly the welcome list, with a root-only fallback and no partial exclusivity', async t => {
  const { urls } = fixture(t, null);
  for (const list of [null, [third], [first, third], VERSIONS, [root]]) {
    store.set({ versions: list });
    const enabled = list || [root];
    const rosters = await loadPresetRosters();
    assert.deepEqual(urls.splice(0), enabled.map(chessUrl));
    assert.deepEqual(Object.keys(rosters), enabled.map(v => v.id));
    const selected = [enabled[0].id];
    assert.ok(readyOperatorScope('roster', selected, rosters).charIds.length);
    assert.equal(!!readyOperatorScope('exclusive', selected, rosters), enabled.length === VERSIONS.length);
    assert.equal(readyOperatorScope('roster', ['unknown'], rosters), null);
  }
});

test('known ownership on a single root or regulation build needs no other tables', async t => {
  for (const current of [root, third]) {
    const { currentId, urls } = fixture(t, current === root ? null : [third], current);
    await validateTransferChoices(choices([currentId]), parts);
    assert.deepEqual(urls, []);
  }
});

test('enabled history is checked on demand, and temporary failures retry without changing preferences', async t => {
  const { urls, unavailable, currentId } = fixture(t, [root, first]);
  unavailable.add(chessUrl(first));
  await validateTransferChoices(choices([currentId]), parts);
  assert.deepEqual(urls, []);
  const historical = 'char_306_leizi';
  const snapshot = snapshotOf({ notOwnedChars: [historical] }, parts);
  const lib = putPreset({ v: 1, items: [], activeId: null }, { name: '一期', snapshot });
  const bytes = new Map([['sp.pref.ownership', 'original']]);
  const storage = { getItem: k => bytes.get(k) ?? null, setItem: (k, v) => bytes.set(k, v), removeItem: k => bytes.delete(k) };
  saveLibrary(lib, storage);
  const before = bytes.get(PRESETS_KEY);
  const apply = () => applyPreset(lib.items[0], parts, [], { storage });
  await assert.rejects(apply(), { code: 'data' });
  assert.deepEqual(urls.splice(0), [chessUrl(first)]);
  await assert.rejects(loadPresetRosters(), { code: 'data' });
  unavailable.clear();
  assert.ok((await loadPresetRosters())[first.id].length);
  store.set({ versions: null });
  urls.length = 0;
  await assert.rejects(apply(), { code: 'choice' });
  assert.deepEqual(urls, []);
  assert.equal(bytes.get(PRESETS_KEY), before);
  assert.equal(bytes.get('sp.pref.ownership'), 'original');
  assert.deepEqual(loadoutStore.get().notOwnedChars, []);
  store.set({ versions: [root, first] });
  assert.ok((await apply()).applied);
  assert.deepEqual(urls, [chessUrl(first)]);
  assert.deepEqual(loadoutStore.get().notOwnedChars, [historical]);
});

test('an unrelated 404 does not invalidate a choice confirmed by another enabled build', async t => {
  const { urls, unavailable } = fixture(t, [root, first, third]);
  unavailable.add(chessUrl(first));
  await validateTransferChoices(choices(['char_400_weedy']), parts);
  assert.deepEqual(urls, [chessUrl(first), chessUrl(third)]);
  store.set({ versions: null });
  urls.length = 0;
  await assert.rejects(validateTransferChoices({ loadout: { byChar: { char_999999_missing: { skill: 1 } } } }, { skills: true }), { code: 'choice' });
  await assert.rejects(inspectPreset({ snapshot: { diy: { [first.id]: {} } } }, [first.id]), { code: 'unavailable' });
  assert.deepEqual(urls, []);
});

test('a new welcome invalidates in-flight roster and ownership checks', async t => {
  fixture(t, [root, first]);
  const rosters = loadPresetRosters();
  const validation = validateTransferChoices(choices(['char_306_leizi']), parts);
  store.set({ versions: null });
  await Promise.all([assert.rejects(rosters, { code: 'stale' }), assert.rejects(validation, { code: 'stale' })]);
  assert.deepEqual(Object.keys(await loadPresetRosters()), [root.id]);
});
