// test/ui/regulation-lobby.test.js — 规程's official lobby screens (§37.397–§37.399, the owner's recordings of
// 2026-11-30) and 设置「经典界面」: 请选择模拟难度 (screens/lobby.js RegulationProtocol: the rows 规程等级 20 → 1 / 终极 →
// 标准 with the chosen one's banner and 「当前选择」, the rows above it grey, a radio group; the bottom bar with this
// remake's facts; the start plate's labels; the room's read-only and 确认 uses), the bottom-right 个人模拟 | 联合模拟
// switch and its slabs (RegulationEntries; 联合模拟 shows 同盟模拟 alone since the owner dropped 搜寻队友, §37.402), the
// 物资调配处 plate and the room's top-bar button, the 规程
// banner of 成就统计 — each only in 规程 and outside 经典界面. Hook-free views drawn as vnode trees with 规程's config
// loaded (the browser side: test/ui/lobby-hub.e2e.test.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const readJson = (rel) => JSON.parse(readFileSync(path.join(ROOT, rel), 'utf8'));
const mem = new Map();
globalThis.localStorage = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) };
const config = readJson('data/versions/act3autochess-v3_1/config.json');
const { data } = await import('../../public/js/data.js');
data.setContent({ id: 'regulation-lobby-test', values: { config } });
const lobbyModule = await import('../../public/js/screens/lobby.js');
const { ProtocolSelect, RegulationProtocol, RegulationEntries, regRows, SIM_KIND_PREF } = lobbyModule;
const { RegSimSwitch, RegSlab, RegModeGlyph, HOLO_SET } = await import('../../public/js/ui/regulationLobby.js');
const { ladderModes, offeredDifficulties } = await import('../../public/js/versions.js');
const { Modal } = await import('../../public/js/ui/components.js');
const { DIFFICULTIES } = await import('../../shared/constants.js');

const EXPAND = new Set(['BackPlate', 'LadderList', 'RegSimSwitch', 'RegSlab', 'RegModeGlyph', 'RegCrosshair', 'ModeChoiceIcon']);
function* walk(v) {
  if (Array.isArray(v)) { for (const x of v) yield* walk(x); return; }
  if (!v || typeof v !== 'object') return;
  yield v;
  if (typeof v.type === 'function' && EXPAND.has(v.type.name)) { yield* walk(v.type(v.props)); return; }
  yield* walk(v.props?.children);
}
const hasClass = (v, c) => typeof v?.props?.class === 'string' && v.props.class.split(/\s+/).includes(c);
const find = (tree, pred) => [...walk(tree)].filter(pred);
const byClass = (tree, c) => find(tree, (v) => hasClass(v, c));
const byTestId = (tree, id) => find(tree, (v) => v.props?.['data-testid'] === id);
const textOf = (v) => (v == null || typeof v === 'boolean' ? '' : typeof v !== 'object' ? String(v) : Array.isArray(v) ? v.map(textOf).join('') : textOf(v.props?.children));
const LOBBY = readFileSync(path.join(ROOT, 'public/js/screens/lobby.js'), 'utf8');
const ROOM = readFileSync(path.join(ROOT, 'public/js/screens/room.js'), 'utf8');
const STATS = readFileSync(path.join(ROOT, 'public/js/ui/achievements.js'), 'utf8');
const SETTINGS = readFileSync(path.join(ROOT, 'public/js/ui/settings.js'), 'utf8');
const CSS = readFileSync(path.join(ROOT, 'public/css/screens/lobby.css'), 'utf8');

const ladder = ladderModes(config, 'solo');
const levels = ladder.filter((m) => DIFFICULTIES.includes(m.difficulty));
const quick = ladder.filter((m) => !DIFFICULTIES.includes(m.difficulty));
const picker = (props) => RegulationProtocol({
  roomMode: 'solo', difficulty: 'FUNNY', onDifficulty: () => {}, onClose: () => {}, onCreate: () => {}, busy: null, online: true,
  ladder: levels, modeId: 'mode_single_9', onMode: () => {}, season: 'act3autochess', ...props,
});

test('regRows: 独立模拟 lists 规程等级 20 → 1 (极速模拟 after them in a room\'s full ladder), a co-op room 终极 → 标准 — no 入门协议', () => {
  const solo = regRows('solo', levels, DIFFICULTIES);
  assert.equal(solo.length, 20);
  assert.deepEqual([solo[0].id, solo[19].id], ['mode_single_20', 'mode_single_1']);
  assert.deepEqual([solo[0].name, solo[19].name, solo[0].code], ['规程等级20', '规程等级1', 'AC-SP-20']);
  assert.deepEqual(solo.map((r) => r.difficulty).filter((d, i, a) => a.indexOf(d) === i), ['ABYSS', 'HARD', 'NORMAL', 'FUNNY'], 'coloured by difficulty, top-down');
  assert.deepEqual([solo[0].color, solo[6].color, solo[12].color, solo[19].color], ['#ff0024', '#e73118', '#e85a1a', '#f6a329']);
  const full = regRows('solo', ladder, DIFFICULTIES);
  assert.equal(full.length, 21);
  assert.deepEqual([full[20].id, full[20].name, full[20].difficulty], ['mode_single_funny', '极速模拟', 'FAST'], '极速模拟 keeps its own glyph and battlefield');
  assert.deepEqual(regRows('solo', quick, DIFFICULTIES).map((r) => r.id), ['mode_single_funny'], 'the 极速模拟 entry: its row alone');
  const coop = regRows('coop', null, offeredDifficulties(config, 'coop'));
  assert.deepEqual(coop.map((r) => r.id), ['ABYSS', 'HARD', 'NORMAL', 'FUNNY']);
  assert.deepEqual(coop.map((r) => r.name), ['终极模拟', '绝境模拟', '险境模拟', '标准模拟']);
  assert.ok(config.modes.mode_training_2 && config.modes.mode_training_2.inScope === false, '入门协议 is in the data, a LOCAL mode out of scope');
  assert.ok(!coop.some((r) => r.id === 'TRAINING' || /入门/.test(r.name)), 'no 入门协议 row: no such room mode here');
});

test('请选择模拟难度: the project Modal, the title, one radio per mode, the chosen banner with 「当前选择」, the rows above it grey', () => {
  const picked = [];
  const v = picker({ onMode: (id) => picked.push(id) });
  assert.equal(v.type, Modal, 'a Modal (focus trap, Esc, focus restored)');
  assert.ok(hasClass(v, 'proto') && hasClass(v, 'proto--reg'), 'the full-screen dialog\'s class (and .modal__box.proto for the older hooks)');
  assert.equal(textOf(byClass(v, 'modal__title')[0]), '请选择模拟难度');
  assert.equal(byClass(v, 'proto-back').length, 1, 'the back plate');
  const body = byTestId(v, 'reg-picker')[0];
  assert.deepEqual([body.props['data-difficulty'], body.props['data-season'], body.props['data-look']], ['HARD', 'act3autochess', 'official']);
  assert.match(body.props.style, /--d-color:#e73118/);
  const list = byTestId(v, 'proto-list')[0];
  assert.equal(list.props.role, 'radiogroup');
  const rows = byClass(v, 'rp-row');
  assert.equal(rows.length, 20);
  const at = rows.findIndex((r) => r.props['data-mode'] === 'mode_single_9');
  assert.equal(at, 11);
  assert.deepEqual(rows.map((r) => r.props['aria-checked']), rows.map((_, i) => (i === at ? 'true' : 'false')));
  assert.deepEqual(rows.map((r) => r.props.tabIndex), rows.map((_, i) => (i === at ? 0 : -1)), 'one tab stop: the chosen row');
  assert.equal(rows[at].props['data-autofocus'], '', 'the chosen row has the focus when the dialog opens');
  assert.deepEqual(rows.map((r) => hasClass(r, 'is-above')), rows.map((_, i) => i < at), 'the harder rows above the chosen one are grey');
  assert.deepEqual(rows.map((r) => byClass(r, 'rp-row__tag').length), rows.map((_, i) => (i === at ? 1 : 0)));
  assert.equal(textOf(byClass(rows[at], 'rp-row__tag')[0]), '当前选择');
  assert.ok(rows.every((r) => find(r, (x) => x.type === RegModeGlyph).length === 1), 'each row its difficulty glyph');
  rows[0].props.onClick();
  assert.deepEqual(picked, ['mode_single_20']);
  // ↑ / ↓ / Home / End choose (a radio group); keys elsewhere do nothing
  const focus = [];
  const key = (i, k) => {
    const e = { key: k, preventDefault: () => {}, currentTarget: { parentElement: { querySelector: (q) => ({ focus: () => focus.push(q) }) } } };
    rows[i].props.onKeyDown(e);
  };
  key(at, 'ArrowUp'); key(at, 'ArrowDown'); key(at, 'Home'); key(at, 'End'); key(at, 'a'); key(0, 'ArrowUp');
  assert.deepEqual(picked, ['mode_single_20', 'mode_single_10', 'mode_single_8', 'mode_single_20', 'mode_single_1']);
  assert.equal(focus.length, 4, 'the new row takes the focus');
});

test('请选择模拟难度\'s bottom bar: the chosen mode\'s glyph and name, its rounds / 隐秘核心 / battlefields / text, never the official 认证获取效率 / 模拟强度', () => {
  const v = picker({ modeId: 'mode_single_9' });
  const bar = byClass(v, 'rp-bar')[0];
  assert.equal(textOf(byClass(bar, 'rp-bar__name')[0]), '规程等级9');
  const info = textOf(byTestId(bar, 'proto-brief-more')[0]);
  assert.match(info, /14/);
  assert.match(info, /\+ 隐秘核心/);
  assert.match(info, /战场随机（共9张）/);
  assert.match(info, /追加更多敌人，解锁时可开放至【险境模拟】/, 'the mode\'s own text');
  assert.doesNotMatch(textOf(v), /认证获取效率|模拟强度|奖杯获取效率/, 'no numbers this remake does not have');
  // 规程等级1 leaves out 8 bonds: the bar names them
  const one = picker({ modeId: 'mode_single_1' });
  assert.match(textOf(byTestId(one, 'proto-off-bonds')[0]), /本模式未载入的盟约：/);
  const off = picker({ modeId: 'mode_single_20' });
  assert.equal(byTestId(off, 'proto-off-bonds').length, 0);
});

test('请选择模拟难度\'s start plate: 开始模拟 (solo), the room\'s 确认 with its hint; offline, busy, loading, read-only', () => {
  const made = [];
  const solo = picker({ onCreate: () => made.push('solo') });
  const start = byClass(solo, 'rp-start')[0];
  assert.ok(hasClass(start, 'proto-start'), 'the .proto-start hook of the older tests');
  assert.equal(textOf(byClass(start, 'rp-start__label')[0]), '开始模拟');
  start.props.onClick();
  assert.deepEqual(made, ['solo']);
  // a co-op list (the room's pill): its difficulty chosen, no note above the plate without the room's hint
  const coop = picker({ roomMode: 'coop', ladder: null, modeId: null, difficulty: 'NORMAL', difficulties: DIFFICULTIES });
  assert.equal(byClass(coop, 'rp-row').find((r) => r.props['aria-checked'] === 'true').props['data-mode'], 'NORMAL');
  assert.equal(textOf(byClass(coop, 'rp-bar__note')[0]), '');
  const room = picker({ roomMode: 'coop', ladder: null, modeId: null, difficulty: 'HARD', difficulties: DIFFICULTIES, action: '确认', hint: '更改难度后，其他博士需要重新准备就绪', busy: 'create' });
  const go = byClass(room, 'rp-start')[0];
  assert.equal(textOf(byClass(go, 'rp-start__label')[0]), '确认');
  assert.ok(go.props.disabled && go.props['aria-busy'] === 'true', 'no second click while it is sent');
  assert.equal(textOf(byClass(room, 'rp-bar__note')[0]), '更改难度后，其他博士需要重新准备就绪', 'the room\'s hint comes first');
  assert.ok(byClass(picker({ online: false }), 'rp-start')[0].props.disabled, 'offline: no start');
  const loading = picker({ loading: true, ladder: null, modeId: null, difficulties: DIFFICULTIES });
  assert.equal(byTestId(loading, 'proto-loading').length, 1);
  assert.ok(byClass(loading, 'rp-row').every((r) => r.props.disabled), 'the rows wait');
  assert.ok(byClass(loading, 'rp-start')[0].props.disabled);
  const failed = picker({ loading: true, failed: true });
  assert.equal(byTestId(failed, 'proto-retry').length, 1, '重试');
  const ro = picker({ roomMode: 'coop', ladder: null, modeId: null, difficulty: 'ABYSS', difficulties: DIFFICULTIES, readOnly: true, onCreate: () => assert.fail('sent') });
  assert.ok(byClass(ro, 'rp-row').every((r) => r.props.disabled), 'the other doctors: shown, not chosen');
  assert.equal(byClass(ro, 'rp-start').length, 0, 'no button');
  assert.match(textOf(byClass(ro, 'rp-bar__ro')[0]), /由创建者选择/);
  const test = picker({ testMode: true, asTest: true });
  assert.equal(byTestId(test, 'create-test').length, 1, 'the test-room box in test mode');
});

test('ProtocolSelect: `official` hands the same props to 请选择模拟难度; without it the classic 选择模拟协议 (经典界面, 盟约)', () => {
  const props = { roomMode: 'solo', difficulty: 'FUNNY', onDifficulty: () => {}, onClose: () => {}, onCreate: () => {}, online: true, ladder: levels, modeId: 'mode_single_3', onMode: () => {} };
  const off = ProtocolSelect({ ...props, official: true });
  assert.equal(off.type, RegulationProtocol);
  assert.equal(off.props.modeId, 'mode_single_3');
  const classic = ProtocolSelect(props);
  assert.equal(classic.type.name, 'ClassicProtocol');
  assert.equal(classic.props.modeId, 'mode_single_3');
  assert.match(LOBBY, /const official = season === REGULATION && !classicUi;/);
  assert.match(ROOM, /if \(official && !room\.random\) return html`<\$\{RegulationProtocol\}/);
  assert.match(ROOM, /readOnly=\$\{room\.hostControls\?\.difficulty === false\}/);
});

test('the 个人模拟 | 联合模拟 switch groups the room directory beside 同盟模拟', () => {
  const opened = [];
  const sims = [];
  const coop = RegulationEntries({ sim: 'coop', onSim: (v) => sims.push(v), onOpen: (k) => opened.push(k), onDirectory: () => opened.push('directory') });
  const radios = find(coop, (v) => v.props?.role === 'radio');
  assert.deepEqual(radios.map((r) => [r.props['data-sim'], r.props['aria-checked'], textOf(r)]), [['solo', 'false', '个人模拟'], ['coop', 'true', '联合模拟']]);
  assert.equal(find(coop, (v) => v.props?.role === 'radiogroup').length, 1);
  radios[0].props.onClick();
  assert.deepEqual(sims, ['solo']);
  const slabs = find(coop, (v) => v.type === 'button' && hasClass(v, 'reg-slab'));
  assert.deepEqual(slabs.map((b) => [b.props['data-slab'], textOf(byClass(b, 'reg-slab__name')[0]), hasClass(b, 'is-primary')]), [['directory', '联机大厅', false], ['ally', '同盟模拟', true]]);
  assert.ok(hasClass(slabs[1], 'mode-card') && slabs[1].props['data-mode'] === 'coop', '同盟模拟 keeps the coop .mode-card hook');
  for (const b of slabs) b.props.onClick();
  const solo = RegulationEntries({ sim: 'solo', onSim: () => {}, onOpen: (k) => opened.push(k), onDirectory: () => opened.push('directory') });
  const soloSlabs = find(solo, (v) => v.type === 'button' && hasClass(v, 'reg-slab'));
  assert.deepEqual(soloSlabs.map((b) => [b.props['data-slab'], textOf(byClass(b, 'reg-slab__name')[0]), hasClass(b, 'is-primary')]), [['fast', '极速模拟', false], ['solo', '独立模拟', true]]);
  assert.ok(hasClass(soloSlabs[1], 'mode-card') && soloSlabs[1].props['data-mode'] === 'solo', '独立模拟 keeps the solo .mode-card hook');
  for (const b of soloSlabs) b.props.onClick();
  assert.deepEqual(opened, ['directory', 'ally', 'fast', 'solo']);
  // ←/→ move the choice
  const changed = [];
  const sw = RegSimSwitch({ value: 'solo', onChange: (v) => changed.push(v), labels: { solo: 'S', coop: 'C', group: 'G' } });
  const opt = find(sw, (v) => v.props?.role === 'radio')[0];
  opt.props.onKeyDown({ key: 'ArrowRight', preventDefault: () => {}, currentTarget: { parentElement: { querySelector: () => ({ focus: () => {} }) } } });
  assert.deepEqual(changed, ['coop']);
  assert.equal(SIM_KIND_PREF, 'lobby.simKind');
  assert.match(LOBBY, /loadPref\(SIM_KIND_PREF, 'coop'\) === 'solo' \? 'solo' : 'coop'/, '联合模拟 at first, as the recording opens');
  assert.match(LOBBY, /setSimKind\(v\); savePref\(SIM_KIND_PREF, v\);/);
  assert.ok(RegSlab({ kind: 'fast', name: 'x', onClick: () => {} }).props.class.includes('reg-slab--fast'));
});

test('the new 规程 controls use the existing fork creation and room preferences', () => {
  assert.match(LOBBY, /official && regIntent && soloLadder/);
  assert.match(LOBBY, /DIFFICULTIES\.includes\(mode\.difficulty\) === \(regIntent === 'solo'\)/);
  assert.match(LOBBY, /regIntent === 'fast'\) return; setLadderMode/, '极速模拟 does not overwrite the remembered level');
  assert.match(LOBBY, /onCreate=\$\{sheetChained && roomMode === 'coop' \? createCoop : create\}/);
  assert.match(LOBBY, /onCreate=\$\{openCoopCreate\} onJoin=.*onSpectate=/);
  assert.match(LOBBY, /onDirectory=\$\{CAN_LIST \|\| CAN_QUEUE \? openSearch : undefined\}/);
  assert.doesNotMatch(LOBBY, /fillAiSeats|room\.addBot|AI 队友补满空位/);
  for (const screen of [LOBBY, ROOM]) assert.match(screen, /label=\$\{official \? t\('物资调配处'\) : t\('干员调配'\)\}/);
});

test('the hologram\'s sprite sets: the official per-difficulty pieces, 极速模拟 in 标准\'s', () => {
  assert.deepEqual({ ...HOLO_SET }, { FUNNY: 'funny', FAST: 'funny', NORMAL: 'normal', HARD: 'hard', ABYSS: 'abyss', TRAINING: 'training' });
  const scene = readFileSync(path.join(ROOT, 'public/js/ui/regulationLobby.js'), 'utf8');
  for (const piece of ['_rhodes_island', '_chess_bottom', '_chess_bottom_left', '_chess_bottom_right', '_id_card', '_desc_text', '_cross']) assert.ok(scene.includes(piece), piece);
  assert.match(scene, /<\$\{ProtocolScene\} difficulty=\$\{d\} art=\$\{fallbackArt\} \/>/, 'without the local client: the drawn scene');
});

test('设置「经典界面」 uses a separate preference and keeps a saved loadout view', () => {
  assert.match(SETTINGS, /id: 'classicUi', category: 'appearance'/);
  assert.match(SETTINGS, /updateSettings\(\{ classicUi: v \}\)/);
  assert.doesNotMatch(SETTINGS, /savePref\('loadout\.view', null\)/);
  assert.match(SETTINGS, /t\('使用经典的规程大厅与难度选择界面，干员调配默认显示为列表。'\)/);
});

test('成就统计 in 规程: the official banner (key art, the 【规程】 lockup or its name); 盟约 keeps ALLIANCE 卫戍协议：盟约', () => {
  const dlg = STATS.slice(STATS.indexOf('function PanelFrame'));
  assert.match(dlg, /const reg = season === REGULATION_SEASON;/);
  assert.match(dlg, /const regArt = reg \? localAsset\(REGULATION_ART, 'bg_season_on'\) : null;/);
  assert.match(dlg, /const regTitle = reg \? localAsset\(REGULATION_ART, 'common_title'\) : null;/);
  assert.match(dlg, /\$\{regTitle \? html`<img src=\$\{regTitle\} alt=\$\{t\('卫戍协议·规程'\)\} \/>` : html`<b>\$\{t\('卫戍协议·规程'\)\}<\/b>`\}/);
  assert.match(dlg, /<span class="ach__titles"><i aria-hidden="true">ALLIANCE<\/i>/, 'the 盟约 banner stays');
  assert.doesNotMatch(dlg, /classicUi/, 'in both looks');
});

test('lobby.css: the official screens\' text follows 文字大小 (var(--t)) or a px cap that grows a step; no !important', () => {
  const block = CSS.slice(CSS.indexOf('规程\'s official screens (§37.397–§37.399'));
  const sizes = [...block.matchAll(/font(?:-size)?:\s*([^;}]+)/g)].map((m) => m[1].trim()).filter((s) => !/^inherit$/.test(s));
  assert.ok(sizes.length >= 20, `${sizes.length} font sizes`);
  for (const s of sizes) assert.ok(/var\(--t\)/.test(s), s);
  assert.doesNotMatch(block, /!important/);
});
