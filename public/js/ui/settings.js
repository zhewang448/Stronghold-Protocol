import { SettingsBrowser } from './settingsBrowser.js';
// Player settings (BGM/SFX/voice volume, the voice dub 语音语言, mute, damage numbers, the optional 弹药数量 under an ammo
// skill's bar — not in the official HUD, off by default, PR #552 —, the 作战统计 panel — on by default in this extension,
// PR #618 —, render quality, 文字大小, the
// shortcut keys): a tiny observable store persisted in localStorage (`sp.pref.settings`), applied to the audio manager
// and to the document on every change, plus the settings modal — which also holds the language switch (ui/lang.js; kept
// apart in `sp.pref.lang`; under it a note while the current language's pack is a machine translation,
// `_meta.machineTranslated`) and the 快捷键 section that rebinds the in-match shortcuts (the key map:
// ui/gameLogic/shortcuts.js; the community request 「快捷键可不可以自己设置」, the owner's decision of 2026-10-07) and
// 问题反馈, which copies the diagnostics of this page for a bug report (diag.js: the error log, this browser, optionally
// the battle on screen; nothing is uploaded). 素材存储 asks the browser to keep this site's storage, where an imported asset
// pack lives (assetCache.js), and 清理旧版本素材 deletes the imported copies this server's version no longer uses
// (assetPack.js pruneImportedAssets; both the maintainer's requests of 2026-10-17). The lobby and the room open it from a 设置 button next to 玩法说明
// (SettingsButton, GitHub #238); the title screen and the match have their own gear.
// 外观插件 (DESIGN §32 P1a, the design study's §7.5): a switch for each cosmetic plugin of scope `personal` the server's
// catalogue lists (content.js) — kept in this browser (`sp.pref.cosmetics`), never sent, seen by this player alone and
// never part of a battle; the section is left out when the server has none. The switched-on ones form a set like a
// room's (content.js personalSet): one another needs is on as 「自动」 and cannot be switched off alone, a switch that
// would make a conflict is refused with the room's message, and a chosen one left out (it conflicts now) says so.
//
// 文字大小 (textSize, applied by applyTextSize): the interface text root `--t` of css/theme.css — a phone clamps the
// layout root `1rem` at 40 px (theme.css), which left the .18rem body text at 7.2 CSS px while the browser's own font
// settings only inflate the glyphs inside fixed boxes (and page zoom is off: index.html's viewport, ui/device.js).
// Only font-size declarations read `--t`, so the board, the HUD bands the prep camera keeps clear and the detail
// card's side do not move — the field is sized from the host element's clientWidth (render/app.js).
// 异形屏适配 (ui/screenFit.js): imported here, ahead of main.js's first render, so the stored offsets are on at boot.
// 界面主题 (docs/THEMES.md): a pack this browser imported. The choice is `uiTheme` (empty = 卫戍协议终端). Nothing is
// uploaded. uiTheme.js must not import this file; the store is handed over with bindThemeSettings.

import { useEffect, useLayoutEffect, useRef, useState } from '../../vendor/hooks.module.js';
import { html, Modal, Button, Icon, MicroLabel, Tooltip, confirmDialog } from './components.js';
import { GIcon } from './gameComponents.js';
import { useStore, store } from '../store.js';
import { settingsStore } from './settingsStore.js';
import { ClientPreference } from './clientPreference.js';
import { clientPreferencePolicy } from '../clientPreferences.js';
export { settingsStore } from './settingsStore.js';
import { sanitizeSettings, HOTKEY_ACTIONS, DEFAULT_HOTKEYS, hotkeyLabel, rebindHotkey, isDefaultHotkeys, captureHotkey, VOICE_LANGS, TEXT_SIZES } from './gameLogic.js';
import { audio } from '../audio.js';
import { openGuide } from './guide.js';
import { detectFeatures, isIOS } from './device.js';
import { LangToggle, machineTranslationNote, communityTranslationNote } from './lang.js';
import { t, tc, tParts, N_ } from '../../../shared/i18n.js';
import { errorCount, currentBattle, diagnosticsText } from '../diag.js';
import { copyText } from './clipboard.js';
import { catalog, loadCatalog, cosmeticPlugins, installedCount, isPersonalCosmetic, personal, personalApplied, personalSet, pluginName, setPersonalPlugin } from '../content.js';
import { resolveThemeVars, themeVarsOf } from '../../../shared/plugins/theme.js';
import { setUiPlugin, uiPluginEntries, uiPlugins } from './uiPlugins.js';
import { UI_LIMITS } from '../../../shared/plugins/ui.js';
import { toast, describeError } from './toasts.js';
import { pluginMicro } from './pluginTag.js';
// 皮肤 (docs/SKINS.md): the global display rule the 显示其他玩家的皮肤 switch follows. ui/skins.js costs nothing new here:
// it is already on the boot path (main.js → screens/loadout.js / ui/loadoutSync.js) and imports only store.js and
// data.js, both of which settings.js reaches through content.js — no cycle, no asset store (it must NOT load assets.js:
// test/ui/plugins.e2e.test.js pins that a server without plugins never fetches it).
import { hasAnySkinChoices } from './skins.js';
import { fxAvailable } from '../render/vfx/available.js';
import { resolveOfficialFx } from '../render/vfx/tier.js';
import { ScreenFitSection } from './screenFit.js';
import { ReleaseHistoryButton } from './releaseHistory.js';
import { ThemeSection } from './themeSettings.js';
import { openThemeScreen } from '../screens/themeScreen.js';
import {
  applyUiTheme, bindThemeSettings, bootUiThemes, composeLocalManifest, importedThemeGroups, onImportedThemeGroups, syncThemeVoiceVolume,
} from '../uiTheme.js';
import { data } from '../data.js';
import { shopCapability } from './shop/gate.js';
import { askPersistStorage, importSupport, storagePersisted } from '../assetCache.js';
import { assetImport, pruneImportedAssets } from '../assetPack.js';
import { cosmetics } from '../cosmetics.js';
import { FRAME_RATES } from '../frameRate.js';
import { PreloadSection } from './preloadSection.js';
import { ResourceRow } from './resourcePanel.js';
import { unsupportedReason } from '../resources/index.js';
import { applyCursor } from './cursor.js';
import { CURSOR_SIZES, DEFAULT_CURSOR_SIZE } from '../../../shared/cursor.js';

const cx = (...p) => p.flat().filter(Boolean).join(' ');

/**
 * 设置 →「文字大小」: put the step on <html data-text> — css/theme.css turns it into the text root `--t`
 * (`:root[data-text="md"] { --t: … }`), which every readable font-size reads; no layout value does. The attribute
 * (not an inline style) keeps the default in the stylesheet: without it — no JavaScript, an old saved profile, a
 * value a future version dropped — the page is the design's own sizes. Values outside TEXT_SIZES fall back to 小.
 * @param {'sm'|'md'|'lg'|'xl'} v
 */
export function applyTextSize(v) {
  const el = globalThis.document?.documentElement;
  if (el) el.dataset.text = TEXT_SIZES.includes(v) ? v : 'sm';
}

bindThemeSettings({
  get: () => settingsStore.get(),
  set: (patch) => settingsStore.set(patch),
  playVoice: (url, onDone, preview, blob) => { audio._unlock(); return audio.playThemeVoice(url, { onDone, preview, blob }); },
  stopVoice: () => audio.stopThemeVoice(),
  voiceBusy: () => !!audio.voiceGate.playing && audio.voiceGate.playing.slot !== 'theme',
});

const cursorContrast = globalThis.matchMedia?.('(forced-colors: active)');
function syncCursorPreference() {
  const { cursorTheme, cursorSize } = settingsStore.get();
  applyCursor(cursorTheme === 'arknights' && !cursorContrast?.matches, cursorSize);
}

settingsStore.subscribe((s) => {
  audio.setVolumes(s);
  audio.setVoiceLang(s.voiceLang, s.voiceOverrides);
  audio.setVoiceNative(s.voiceNative);
  applyTextSize(s.textSize);
  syncCursorPreference();
  applyUiTheme(s.uiTheme);
  syncThemeVoiceVolume();
});
audio.setVolumes(settingsStore.get());
audio.setVoiceLang(settingsStore.get().voiceLang, settingsStore.get().voiceOverrides);
audio.setVoiceNative(settingsStore.get().voiceNative);
// before the first render (main.js boot renders after its imports ran): the stored step is on screen without a flash
applyTextSize(settingsStore.get().textSize);
syncCursorPreference();
cursorContrast?.addEventListener?.('change', syncCursorPreference);

/** @param {Partial<ReturnType<typeof sanitizeSettings>>} patch */
export function updateSettings(patch) {
  settingsStore.set(patch);
}

/** Preact hook: current settings. */
export const useSettings = () => useStore((s) => s, Object.is, settingsStore);

/**
 * The label of the key a rebindable shortcut has right now ('R', 'Space' …) — the HUD's key hints (shop bar, ready /
 * pause, underframe). Read at render: the game screen re-renders when the settings dialog closes.
 * @param {'buy'|'refresh'|'freeze'|'levelUp'|'retreat'|'sell'|'ready'} action
 */
export const hotkeyLabelOf = (action) => hotkeyLabel(settingsStore.get().keys?.[action]);

function Slider({ label, micro, value, onInput, icon, setting }) {
  const pct = Math.round(value * 100);
  return html`<${ClientPreference} name=${setting}><label class="set-row">
    <span class="set-row__label"><${Icon} name=${icon} />${label}<${MicroLabel}>${micro}<//></span>
    <input class="set-range" type="range" min="0" max="100" step="5" value=${pct} style=${`--pct:${pct}%`}
      onInput=${(e) => onInput(Number(e.currentTarget.value) / 100)} />
    <span class="set-row__val num">${pct}</span>
  </label><//>`;
}

function Toggle({ label, micro, value, onChange, setting, testId }) {
  return html`<${ClientPreference} name=${setting}><div class="set-row">
    <span class="set-row__label">${label}<${MicroLabel}>${micro}<//></span>
    <button type="button" class=${`set-toggle${value ? ' is-on' : ''}`} role="switch" data-testid=${testId} aria-label=${label} aria-checked=${value ? 'true' : 'false'}
      onClick=${() => onChange(!value)}><i></i><span>${value ? tc('toggle', '开启') : tc('toggle', '关闭')}</span></button>
  </div><//>`;
}

/** Display order only: 低 / 中 / 高, the same direction as 官方特效 关 / 精简 / 完整. Stored values stay high | medium | low. */
const QUALITY = [['low', N_('低')], ['medium', N_('中')], ['high', N_('高')]];
/**
 * 官方特效 (0.3.0, render/vfx): the official battle effects the server's owner extracted from their own client (the
 * server serves them: every player of that server sees the owner's extraction) — normal attacks, projectiles, hits,
 * statuses, deaths, deploys, the operators' skills and a 秘术师's stored energies; 关 / 精简 / 完整. The stored default
 * 'auto' shows as the tier it resolves to (完整 on a desktop, 精简 on a touch device, render/vfx/tier.js); the row is
 * left out when no effects were extracted (data/local-fx.json lists none).
 */
const OFFICIAL_FX = [['off', N_('关')], ['lite', N_('精简')], ['full', N_('完整')]];
/**
 * 文字大小: one step of TEXT_SIZES (ui/gameLogic/settings.js) with its label — 小 is the design's own sizes, the others
 * raise the text root `--t` (css/theme.css) and with it every readable font-size; the board and the HUD's boxes stay.
 */
const TEXT_SCALES = [['sm', N_('小')], ['md', N_('中')], ['lg', N_('大')], ['xl', N_('特大')]];
/**
 * 语音语言: each dub named in its own language, like the interface language switch (ui/lang.js) — the owner's
 * 「中文 / 日本語 / English / 한국어」; VOICE_LANGS order. Each name is that language's own script.
 * The 本土语言 switch beside them is a separate boolean (voiceNative), not a fifth global dub.
 */
const VOICE_LANG_NAMES = { cn: '中文', jp: '日本語', en: 'English', kr: '한국어' }; // i18n-ignore
const VOICE_LANG_TAGS = { cn: 'zh', jp: 'ja', en: 'en', kr: 'ko' };
/** The rebindable shortcuts' names (msgids), by action. */
const HOTKEY_NAMES = { buy: N_('购买鼠标指向的商品'), refresh: N_('刷新商店'), freeze: N_('冻结 / 解冻商店'), levelUp: N_('升级调度中心'), retreat: N_('撤退干员（选中优先）'),
  sell: N_('出售干员（选中优先）'), ready: N_('准备就绪 / 暂停（独立模拟）') };

/**
 * 快捷键: each shortcut with its key. Click its key (or Enter / Space on it) and press the new one: Esc cancels (the
 * dialog stays open), Tab leaves, a key held with Ctrl / Alt / ⌘ or one the interface keeps is refused, a key another
 * shortcut has is swapped — the line under the list says what happened; 恢复默认 restores the keys of 0.1.4. Esc
 * (cancel / close) is fixed. On a touch-only device the section says the keys need a keyboard and folds the list (an
 * attached keyboard still uses it).
 * @param {{ keys: Record<string, string>, touchUi: boolean }} props
 */
function HotkeySection({ keys, touchUi, active = true }) {
  const editable = useStore(s => s.config.userControls['settings.keys'] !== false, Object.is, clientPreferencePolicy);
  const [waiting, setWaiting] = useState(null); // the action waiting for its new key
  useEffect(() => { if (!active) setWaiting(null); }, [active]);
  const [note, setNote] = useState(null);       // { text, warn }: the result line
  // a layout effect: the key listener is on as soon as the key shows that it waits (an Esc right after the click must
  // end the wait, never reach the dialog's own Esc)
  useLayoutEffect(() => {
    if (!waiting || !editable) return undefined;
    const name = t(HOTKEY_NAMES[waiting]);
    const onKey = (e) => {
      const r = captureHotkey(e);
      if (r.kind === 'leave') { setWaiting(null); return; } // Tab: the focus moves on
      // ahead of the dialog's own Esc (it stays open), a focused button's Enter / Space and every other key handler
      e.preventDefault();
      e.stopImmediatePropagation();
      if (r.kind === 'ignore') return;
      const cur = settingsStore.get().keys;
      if (r.kind === 'cancel') {
        setWaiting(null);
        setNote({ text: t('已取消，「{action}」仍是 {key}', { action: name, key: hotkeyLabel(cur[waiting]) }) });
        return;
      }
      if (r.kind === 'refuse') {
        setNote({ warn: true, text: r.reason === 'modifier' ? t('快捷键只能是单个按键，不能搭配 Ctrl、Alt 或 ⌘')
          : t('{key} 不能设为快捷键：Esc、Tab、Enter、方向键和功能键留给界面使用', { key: r.name }) });
        return;
      }
      const res = rebindHotkey(cur, waiting, r.code);
      updateSettings({ keys: res.keys });
      setWaiting(null);
      const key = hotkeyLabel(r.code);
      setNote({ text: res.swapped
        ? t('「{action}」已改为 {key}；「{other}」原来用 {key}，已换成 {old}', { action: name, key, other: t(HOTKEY_NAMES[res.swapped]), old: hotkeyLabel(res.keys[res.swapped]) })
        : t('「{action}」已改为 {key}', { action: name, key }) });
    };
    // a press anywhere but the waiting key ends the wait (another key starts its own)
    const onDown = (e) => { if (!(e.target instanceof Element) || !e.target.closest('.set-key.is-waiting')) setWaiting(null); };
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('pointerdown', onDown, true);
    return () => { window.removeEventListener('keydown', onKey, true); window.removeEventListener('pointerdown', onDown, true); };
  }, [waiting, editable]);

  const status = note ? note.text : waiting ? t('请按下「{action}」的新按键（Esc 取消）', { action: t(HOTKEY_NAMES[waiting]) }) : '';
  const list = html`<ul class="set-keys__list">
    ${HOTKEY_ACTIONS.map((a) => {
      const on = waiting === a;
      const label = hotkeyLabel(keys?.[a]);
      return html`<li key=${a} class="set-keys__row">
        <span class="set-keys__name">${t(HOTKEY_NAMES[a])}</span>
        <button type="button" class=${cx('set-key', on && 'is-waiting')} data-action=${a} aria-pressed=${on ? 'true' : 'false'}
          aria-label=${t('更改「{action}」的快捷键（当前：{key}）', { action: t(HOTKEY_NAMES[a]), key: label })}
          onClick=${() => { setNote(null); setWaiting((w) => (w === a ? null : a)); }}>
          ${on ? html`<span class="set-key__wait">${t('按下新按键…')}</span>` : html`<kbd>${label}</kbd>`}
        </button>
      </li>`;
    })}
    <li class="set-keys__row is-fixed">
      <span class="set-keys__name">${t('取消 / 关闭')}</span>
      <span class="set-key is-fixed"><kbd>Esc</kbd><small>${t('不可更改')}</small></span>
    </li>
  </ul>
  <p class=${cx('set-keys__note', note?.warn && 'is-warn')} role="status" aria-live="polite">${status}</p>`;
  return html`<section class="set-keys" aria-labelledby="set-keys-title">
    <${SetHead} id="set-keys-title" icon="key" title=${t('快捷键')} micro="HOTKEYS">
      <${Button} variant="ghost" size="sm" icon="refresh" class="set-keys__reset" disabled=${isDefaultHotkeys(keys)}
        onClick=${() => { setWaiting(null); updateSettings({ keys: DEFAULT_HOTKEYS }); setNote({ text: t('已恢复默认快捷键') }); }}>${t('恢复默认')}<//>
    <//>
    ${touchUi ? html`<p class="set-hint">${t('快捷键需要实体键盘；触屏设备连接键盘后可用')}</p>
      <details class="set-keys__more"><summary>${t('查看 / 更改快捷键')}</summary>${list}</details>` : list}
  </section>`;
}

/** Where a report goes: the upstream issue tracker (shown as text the player can select; a link may open nothing). */
export const ISSUES_URL = 'https://github.com/sganggs/Stronghold-Protocol/issues';

/**
 * 问题反馈: copy the diagnostics of this page (diag.js) for a GitHub issue — the errors recorded since the page opened,
 * this browser and device, where the player is, and, switched on by default while a battle is on screen, that battle's
 * spec (the dev tools replay it). Player names, the room code and the token are replaced; nothing is uploaded. Laid out
 * like 快捷键 above it (a head with its button, a hint, the result line); the battle switch is the settings' Toggle, and
 * when the clipboard refuses (some in-app browsers), the report is shown selected in a box styled like 干员调配's 导出.
 */
/** The result line of 复制诊断信息, by outcome (msgids: translated when shown, so a language switch reaches it). */
const DIAG_NOTES = { copied: N_('已复制诊断信息，可以粘贴到 GitHub issue 中'), refused: N_('无法写入剪贴板，请手动复制下面的内容') };

function DiagSection() {
  const [attach, setAttach] = useState(true);
  const [note, setNote] = useState(null);       // 'copied' | 'refused' | null: the result line
  const [manual, setManual] = useState(null);   // the report, when the clipboard refused it
  const boxRef = useRef(null);
  // the box opens selected for a manual copy, scrolled to its first line (select() leaves it at the end)
  useLayoutEffect(() => {
    const el = boxRef.current;
    if (manual && el) { el.focus(); el.select(); el.scrollTop = 0; }
  }, [manual]);
  const n = errorCount();
  const battle = currentBattle();
  const copy = async () => {
    const text = diagnosticsText({ state: store.get(), settings: settingsStore.get(), attachBattle: attach && !!battle, personal: personalApplied() });
    const ok = await copyText(text);
    setManual(ok ? null : text);
    setNote(ok ? 'copied' : 'refused');
  };
  return html`<section class="set-diag" aria-labelledby="set-diag-title">
    <${SetHead} id="set-diag-title" icon="warn" title=${t('问题反馈')} micro="DIAGNOSTICS">
      <${Button} variant="ghost" size="sm" icon="copy" class="set-diag__copy" data-testid="diag-copy" onClick=${copy}>${t('复制诊断信息')}<//>
    <//>
    <p class="set-hint">${t('遇到问题时，复制诊断信息并粘贴到 GitHub issue 中，开发者就能看到出错时的情况。诊断信息只在本机生成，不会自动上传；玩家名和房间号会被替换。')}</p>
    <div class="set-diag__meta">
      <span class="set-diag__stat">${t('已记录的错误')}<b class=${cx('set-diag__count num', n > 0 && 'is-warn')} data-testid="diag-count">${n}</b></span>
      <span class="set-diag__url">${ISSUES_URL.replace(/^https:\/\//, '')}</span>
    </div>
    ${battle ? html`<${Toggle} label=${t('附上本场战斗')} micro="BATTLE DATA" value=${attach} onChange=${setAttach} />
      <p class="set-hint set-diag__battle-hint">${t('开发者可以用附上的战斗数据重现这场战斗。')}</p>` : null}
    ${note ? html`<p class=${cx('set-keys__note', note === 'refused' && 'is-warn')} role="status" aria-live="polite">${t(DIAG_NOTES[note])}</p>` : null}
    ${manual ? html`<textarea ref=${boxRef} class="set-diag__text" data-testid="diag-text" spellcheck=${false} readOnly
      aria-label=${t('诊断信息')} value=${manual}></textarea>` : null}
  </section>`;
}

/**
 * 外观插件 (see the header): the server's cosmetic plugins of scope `personal`, each with its switch; nothing when there
 * is none. The catalogue is fetched again when the section opens (a plugin dropped in meanwhile shows) — on a server that
 * has plugins only (content.js installedCount: a server without any is never asked for it).
 */
function CosmeticSection() {
  const cat = useStore((s) => s, Object.is, catalog);
  const ids = useStore((s) => s.ids, Object.is, personal);
  const installed = useStore(installedCount);
  const s = useSettings();
  useEffect(() => { if (installed) loadCatalog({ force: true }); }, [installed]);
  const entries = installed ? cosmeticPlugins(cat.plugins, 'personal') : [];
  const list = entries.filter(isPersonalCosmetic);
  // The 显示其他玩家的皮肤 switch is on screen with or without a PERSONAL plugin — an appearance can also come from a
  // set the player is not in (a watched match's cosmetics are the watcher's own layers), and a switch that appears only
  // when the catalogue happens to have loaded would look like a bug. It follows the same GLOBAL rule the 皮肤 section
  // does (ui/skins.js hasAnySkinChoices: at least one operator of the composed manifest has a wear-able skin), so a
  // session with no such appearance draws nothing here — an installation without a cosmetic layer keeps exactly the
  // settings it had before this feature, the switch included (test/ui/plugins.e2e.test.js asserts the section is absent
  // on a server without plugins). The list below is NOT gated: it is where a switched-off plugin is switched back on.
  if (!list.length) {
    if (!hasAnySkinChoices()) return null;
    return html`<section class="set-plugins" aria-labelledby="set-skins-title" data-testid="personal-plugins">
      <${SetHead} id="set-skins-title" icon="image" title=${t('外观插件')} micro="COSMETIC PLUGINS" />
      <${OtherSkinsRow} value=${s.otherSkins !== false} onSet=${(v) => updateSettings({ otherSkins: v })} />
    </section>`;
  }
  const set = personalSet(ids, entries);
  const applied = new Set(set.order);
  const auto = new Set(set.auto);
  const winners = resolveThemeVars(set.order.map((id) => {
    const p = entries.find((x) => x.id === id);
    return { id, vars: themeVarsOf(p) };
  }));
  const flip = (id, on) => { const r = setPersonalPlugin(id, on); if ('error' in r) toast(describeError(r.error), 'warn'); };
  return html`<section class="set-plugins" aria-labelledby="set-plugins-title" data-testid="personal-plugins">
    <${SetHead} id="set-plugins-title" icon="image" title=${t('外观插件')} micro="COSMETIC PLUGINS" />
    <p class="set-hint">${t('只改变你自己看到的画面和声音，不影响其他博士，也不影响战斗；插件为非官方制作。')}</p>
    <${OtherSkinsRow} value=${s.otherSkins !== false} onSet=${(v) => updateSettings({ otherSkins: v })} />
    <${ClientPreference} name="cosmetics.ids">${winners.map((w) => html`<p key=${w.name} class="set-hint set-theme-win">${t('{token} 由「{name}」生效', { token: w.name, name: pluginName(list.find((p) => p.id === w.pluginId) || { id: w.pluginId }) })}</p>`)}
    ${list.map((p) => {
      // on: applied (chosen, or 「自动」: another one needs it) — or chosen but left out now (a conflict): switch it off
      const skipped = set.skipped.includes(p.id);
      const on = applied.has(p.id) || skipped;
      const isAuto = auto.has(p.id);
      return html`<div key=${p.id} class="set-row" data-plugin=${p.id}>
        <span class="set-row__label">${pluginName(p)}${isAuto ? html` <span class="plugrow__badge">${t('自动')}</span>` : null}<${MicroLabel}>${pluginMicro(p)}<//>
          ${skipped ? html`<span class="set-hint is-warn">${t('与其他已开启的插件冲突或缺少所需插件，没有生效')}</span>` : null}</span>
        <button type="button" class=${`set-toggle${on ? ' is-on' : ''}`} role="switch" aria-checked=${on ? 'true' : 'false'} aria-label=${pluginName(p)}
          disabled=${isAuto && !ids.includes(p.id)} onClick=${() => flip(p.id, !on)}><i></i><span>${on ? tc('toggle', '开启') : tc('toggle', '关闭')}</span></button>
      </div>`;
    })}<//>
  </section>`;
}

/**
 * 设置「显示其他玩家的皮肤」 (docs/SKINS.md): whether this browser draws the appearance another player chose
 * (`UnitInfo.skin`, published by the match — `Match.publicView().players[].skins`).
 *
 * Pure client preference, never sent: turning it off makes every OTHER seat's piece draw the operator's own model,
 * 干员调配 its own choice alone. The asymmetry is deliberate and documented — their screen keeps showing their skin, so
 * a co-op's players may see different models for the same piece. On by default: the appearance is what its owner chose
 * it for, and this is the switch for a player who prefers the official model of everyone else.
 * @param {{ value: boolean, onSet: (v: boolean) => void }} props
 */
function OtherSkinsRow({ value, onSet }) {
  return html`<${Toggle} setting="settings.otherSkins" label=${t('显示其他玩家的皮肤')} micro="OTHER SKINS"
    value=${value} onChange=${(v) => onSet(v)} />`;
}

/**
 * 界面插件 (DESIGN §32.8): each loaded ui plugin of scope `personal`, switched on in this browser only
 * (`sp.pref.ui-plugins`). It cannot play the match and it does not change what anyone else sees.
 */
function UiPluginSection() {
  const cat = useStore((s) => s, Object.is, catalog);
  const ids = useStore((s) => s.ids, Object.is, uiPlugins);
  const installed = useStore(installedCount);
  useEffect(() => { if (installed) loadCatalog({ force: true }); }, [installed]);
  const list = installed ? uiPluginEntries(cat.plugins) : [];
  if (!installed || (cat.status !== 'ready' && !list.length && !ids.length)) return null;
  if (!list.length && !ids.length) return null;
  const onIds = new Set(ids);
  const flip = (id, on) => {
    const r = setUiPlugin(id, on);
    if (!r.error) return;
    toast(r.error === 'PLUGIN_LIMIT' ? t('最多同时开启 {n} 个界面插件', { n: UI_LIMITS.maxPlugins }) : describeError(r.error), 'warn');
  };
  return html`<section class="set-plugins" aria-labelledby="set-ui-plugins-title" data-testid="ui-plugins">
    <${SetHead} id="set-ui-plugins-title" icon="dots" title=${t('界面插件')} micro="UI PLUGINS" />
    <p class="set-hint">${t('只改变这个浏览器里的界面，不能替你操作对局，也不影响其他博士；插件为非官方制作。')}</p>
    ${!list.length ? html`<p class="set-hint">${t('本服务器没有可开启的界面插件')}</p>` : list.map((p) => {
      const on = onIds.has(p.id);
      return html`<div key=${p.id} class="set-row" data-plugin=${p.id}>
        <span class="set-row__label">${pluginName(p)}<${MicroLabel}>${pluginMicro(p)}<//></span>
        <button type="button" class=${`set-toggle${on ? ' is-on' : ''}`} role="switch" aria-checked=${on ? 'true' : 'false'} aria-label=${pluginName(p)}
          onClick=${() => flip(p.id, !on)}><i></i><span>${on ? tc('toggle', '开启') : tc('toggle', '关闭')}</span></button>
      </div>`;
    })}
  </section>`;
}

/**
 * Settings modal.
 * @param {{ open: boolean, onClose: Function }} props
 */
/**
 * 素材存储: the 导入素材包 dialog asks for persistent storage once, as an import ends (ui/assetImport.js); this button asks
 * again whenever the player wants, and the line under it says what the browser answers now (navigator.storage.persisted).
 * Chrome and Edge decide silently from their own signals, Firefox asks the player; neither answer outlives a manual clear
 * of the site's data. StorageManager exists only in a secure context: on plain http to a LAN IP the line says so and
 * there is no button. Laid out like 问题反馈 below it.
 */
const PERSIST_NOTES = {
  on: N_('已持久保存：存储空间不足时，浏览器不会自动清掉导入的素材。'),
  off: N_('未持久保存：存储空间不足时，浏览器可能清掉导入的素材。'),
  refused: N_('浏览器没有同意。Chrome 和 Edge 会根据本站的使用情况自行决定，常用或安装为应用后更容易同意，可以之后再试。'),
  insecure: N_('需要通过 https 或 localhost 打开本站，才能申请持久保存。'),
  unsupported: N_('这个浏览器不支持持久保存。'),
};
/** The result line of 清理旧版本素材 (msgids: translated when shown). */
const PRUNE_NOTES = {
  done: N_('已清理 {n} 个旧版本文件。'),
  none: N_('没有需要清理的旧版本文件。'),
  failed: N_('读不到服务器的素材清单，没有删除任何文件。'),
};

function StorageSection() {
  const [state, setState] = useState(null);  // a PERSIST_NOTES key, null while the browser is asked
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let live = true;
    const unknown = () => (globalThis.isSecureContext ? 'unsupported' : 'insecure');
    storagePersisted().then((kept) => { if (live) setState(kept === null ? unknown() : kept ? 'on' : 'off'); });
    return () => { live = false; };
  }, []);
  const ask = async () => {
    setBusy(true);
    const kept = await askPersistStorage();
    setBusy(false);
    setState(kept === null ? 'unsupported' : kept ? 'on' : 'refused');
  };
  const askable = state === 'on' || state === 'off' || state === 'refused';
  // 清理旧版本素材: only where an import can exist (a secure context with Cache Storage), never while one runs
  const [importing, setImporting] = useState(() => ['reading', 'importing'].includes(assetImport.get().phase));
  useEffect(() => assetImport.subscribe((s) => setImporting(['reading', 'importing'].includes(s.phase))), []);
  const [pruning, setPruning] = useState(false);
  const [pruned, setPruned] = useState(null); // { kind: 'done' | 'none' | 'failed', n }
  const prune = async () => {
    const ok = await confirmDialog({ title: t('清理旧版本素材'), text: t('删除这台浏览器里、当前服务器版本已经用不到的导入素材；仍在使用的会保留。'), okText: t('清理') });
    if (!ok) return;
    setPruning(true);
    try {
      const r = await pruneImportedAssets();
      setPruned(r.removedFiles > 0 ? { kind: 'done', n: r.removedFiles } : { kind: 'none' });
    } catch {
      setPruned({ kind: 'failed' });
    } finally { setPruning(false); }
  };
  return html`<section class="set-storage" aria-labelledby="set-storage-title" data-testid="storage-section">
    <${SetHead} id="set-storage-title" icon="copy" title=${t('素材存储')} micro="STORAGE">
      <span class="set-storage__actions">
        ${importSupport().ok ? html`<${Button} variant="ghost" size="sm" icon="refresh" data-testid="storage-prune" disabled=${pruning || importing}
          loading=${pruning} onClick=${prune}>${t('清理旧版本素材')}<//>` : null}
        ${askable ? html`<${Button} variant="ghost" size="sm" icon="shield" data-testid="storage-persist" disabled=${state === 'on' || busy}
          loading=${busy} onClick=${ask}>${state === 'on' ? t('已持久保存') : t('申请持久保存')}<//>` : null}
      </span>
    <//>
    <p class="set-hint">${t('导入的素材包保存在这个浏览器里。手动清除网站数据会删除它们；Safari 约 7 天没打开本站也可能清除。')}</p>
    ${state ? html`<p class=${cx('set-keys__note', state !== 'on' && state !== 'off' && 'is-warn')} role="status" aria-live="polite"
      data-testid="storage-note">${t(PERSIST_NOTES[state])}</p>` : null}
    ${pruned ? html`<p class=${cx('set-keys__note', pruned.kind === 'failed' && 'is-warn')} role="status" aria-live="polite"
      data-testid="storage-prune-note">${t(PRUNE_NOTES[pruned.kind], { n: pruned.n })}</p>` : null}
  </section>`;
}

/** The result screen's button plate. A missing sprite falls back to the same CSS wash. */
/** A settings block title in the S.W.E.E.P. section-caption shape. `children` are the row's actions. */
function SetHead({ id, title, micro, icon = null, children }) {
  return html`<div class="set-keys__head">
    ${icon ? html`<span class="settings-block-icon" aria-hidden="true"><${Icon} name=${icon} /></span>` : null}
    <span class="set-row__label" id=${id || undefined}>${title}${micro ? html`<${MicroLabel}>${micro}<//>` : null}</span>
    ${children || null}
  </div>`;
}

const SETTINGS_CATEGORIES = [
  { id: 'interface', label: N_('界面'), micro: 'INTERFACE' },
  { id: 'audio', label: N_('声音'), micro: 'AUDIO' },
  { id: 'battle', label: N_('战斗显示'), micro: 'BATTLE' },
  { id: 'controls', label: N_('操作'), micro: 'CONTROLS' },
  { id: 'appearance', label: N_('外观'), micro: 'APPEARANCE' },
  { id: 'resources', label: N_('资源与反馈'), micro: 'RESOURCES' },
];

export function SettingsModal({ open, onClose, inMatch = false }) {
  const s = useSettings();
  const [tested, setTested] = useState(false);
  const [touchUi] = useState(() => detectFeatures().coarse && !detectFeatures().fine);
  // The canvas shop's card-mark switches belong to a canvas theme: read the same local groups game.js hands to
  // shopCapability, and re-read them when the local manifest arrives (the settings dialog can open first).
  const [localGroups, setLocalGroups] = useState(() => data.get('local')?.groups || null);
  useEffect(() => {
    const read = () => setLocalGroups(data.get('local')?.groups || null);
    read();
    return data.subscribe((name) => { if (name === 'local') read(); });
  }, []);
  const mtNote = machineTranslationNote();
  const gameTextNote = communityTranslationNote(); // a pack marked as machine translation says so under the switch
  const [fxOk, setFxOk] = useState(false);  // effects extracted from the local client: the 官方特效 row shows
  // only while it is open (the title page keeps the modal mounted, closed), and from the effects' own file list: the
  // asset store (assets.js) is not loaded before a match (test/ui/plugins.e2e.test.js). A Phase 1a extraction (0.3.0
  // development builds only) listed its effects in data/local-assets.json instead and shows no row: re-extract.
  useEffect(() => {
    if (!open) return undefined;
    let live = true;
    const update = () => fxAvailable(null).then((ok) => { if (live) setFxOk(!!ok || Object.values(cosmetics.apply({}).fx || {}).some(e => Object.keys(e.config?.flipbooks || {}).length || e.index)); }, () => {});
    update();
    const off = cosmetics.subscribe(update);
    return () => { live = false; off(); };
  }, [open]);
  const fxTier = resolveOfficialFx(s.officialFx, true);
  // Filter before mounting: the search index includes hidden tabs, so tab visibility alone is insufficient.
  // The effective settings already include host overrides. Hiding a dependent control keeps its saved value.
  const entries = [
    { id: 'language', category: 'interface', render: () => html`<div class="set-row">
        <span class="set-row__label">${t('语言')}<${MicroLabel}>LANGUAGE<//></span>
        <${LangToggle} class="set-lang" />
      </div>
      ${mtNote ? html`<p class="set-hint set-lang-note" data-testid="lang-mt-note">${mtNote}</p>` : null}
      ${gameTextNote ? html`<p class="set-hint set-lang-note">${gameTextNote}</p>` : null}` },
    { id: 'bgm', category: 'audio', render: () => html`<${Slider} setting="settings.bgm" label=${t('背景音乐')} micro="BGM" icon="play" value=${s.bgm} onInput=${(v) => updateSettings({ bgm: v })} />` },
    { id: 'voice', category: 'audio', render: () => html`<${Slider} setting="settings.voice" label=${t('干员语音')} micro="VOICE" icon="mic" value=${s.voice} onInput=${(v) => updateSettings({ voice: v })} />` },
    { id: 'voiceLanguage', category: 'audio', render: () => html`<div class="set-row">
        <span class="set-row__label">${t('语音语言')}<${MicroLabel}>VOICE LANGUAGE<//></span>
        <div class="set-voice">
          <${ClientPreference} name="settings.voiceLang"><div class="set-seg" role="radiogroup" aria-label=${t('语音语言')} data-testid="voice-lang">
            ${VOICE_LANGS.map((id) => html`<button key=${id} type="button" role="radio" aria-checked=${s.voiceLang === id ? 'true' : 'false'}
              lang=${VOICE_LANG_TAGS[id]} class=${s.voiceLang === id ? 'is-on' : ''} onClick=${() => updateSettings({ voiceLang: id })}>${VOICE_LANG_NAMES[id]}</button>`)}
          </div><//>
          <${ClientPreference} name="settings.voiceNative"><button type="button" class=${s.voiceNative ? 'set-native is-on' : 'set-native'} data-testid="voice-native" aria-pressed=${s.voiceNative ? 'true' : 'false'}
            title=${t('有本土语言配音时使用')} onClick=${() => updateSettings({ voiceNative: !s.voiceNative })}>${tc('voice-lang', '本土语言')}</button><//>
        </div>
      </div>` },
    { id: 'sfx', category: 'audio', render: () => html`<${Slider} setting="settings.sfx" label=${t('音效')} micro="SFX" icon="signal" value=${s.sfx}
                 onInput=${(v) => { updateSettings({ sfx: v }); if (!tested) { setTested(true); setTimeout(() => setTested(false), 400); audio.sfx('click'); } }} />` },
    { id: 'muted', category: 'audio', render: () => html`<${Toggle} setting="settings.muted" label=${t('静音')} micro="MUTE" value=${s.muted} onChange=${(v) => updateSettings({ muted: v })} />` },
    { id: 'cornerTools', category: 'interface', visible: inMatch, render: () => html`
      <div role="group" aria-label=${t('左下角工具按钮')}>
        <h4 class="set-row__label">${t('左下角工具按钮')}</h4>
        ${[
          ['history', t('每回合统计')], ['metrics', t('作战统计')], ['announcement', t('公告')],
          ['guide', t('玩法说明')], ['fullscreen', t('全屏')],
        ].filter(([id]) => id !== 'metrics' || s.combatMetrics).map(([id, label]) => html`<${Toggle} key=${id} setting="settings.hiddenCornerTools" label=${label} value=${!s.hiddenCornerTools.includes(id)}
          onChange=${visible => updateSettings({ hiddenCornerTools: visible
            ? s.hiddenCornerTools.filter(tool => tool !== id) : [...s.hiddenCornerTools, id] })} />`)}
      </div>` },
    { id: 'showSignalTools', category: 'interface', visible: inMatch, render: () => html`<${Toggle} setting="settings.showSignalTools" label=${t('显示表情与标点栏')} value=${s.showSignalTools} onChange=${(v) => updateSettings({ showSignalTools: v })} />` },
    { id: 'chatBubbles', category: 'interface', render: () => html`<${Toggle} setting="settings.chatBubbles" label=${t('显示消息提示气泡')} micro="CHAT PREVIEWS" value=${s.chatBubbles} onChange=${(v) => updateSettings({ chatBubbles: v })} />` },
    { id: 'upstreamReleaseNotes', category: 'interface', visible: !inMatch, render: () => html`<div data-testid="release-notes-settings">
        <${ReleaseHistoryButton} variant="secondary" />
        <${Toggle} setting="settings.upstreamReleaseNotes" label=${t('显示上游更新内容')} micro="UPSTREAM UPDATES" value=${s.upstreamReleaseNotes} onChange=${(v) => updateSettings({ upstreamReleaseNotes: v })} />
        <${Toggle} setting="settings.extensionReleaseNotes" label=${t('显示扩展更新内容')} micro="EXTENSION UPDATES" value=${s.extensionReleaseNotes} onChange=${(v) => updateSettings({ extensionReleaseNotes: v })} />
        <p class="set-hint">${t('上游与扩展版本更新时分别提醒；同时更新时并排显示。关闭某一项不会影响另一项。')}</p>
      </div>` },
    { id: 'officialBattleHud', category: 'battle', render: () => html`<${Toggle} setting="settings.officialBattleHud" label=${t('还原战场状态条')} micro="BATTLE HUD" value=${s.officialBattleHud} onChange=${(v) => updateSettings({ officialBattleHud: v })} />
      <p class="set-hint">${t('使用脚下血条、圆形损伤环和过载分段条；关闭恢复原显示。')}</p>` },
    { id: 'shopPortraitFocus', category: 'battle', render: () => html`<${Toggle} setting="settings.shopPortraitFocus" label=${t('突出商店人像')} micro="SHOP PORTRAITS" value=${s.shopPortraitFocus} onChange=${(v) => updateSettings({ shopPortraitFocus: v })} />
      <p class="set-hint">${t('放大并提亮商店与晋升奖励的人像，保持卡片和文字尺寸。')}</p>` },
    { id: 'damageNumbers', category: 'battle', render: () => html`<${Toggle} setting="settings.damageNumbers" label=${t('显示伤害数字')} micro="DAMAGE NUMBERS" value=${s.damageNumbers} onChange=${(v) => updateSettings({ damageNumbers: v })} />` },
    { id: 'officialDamageNumbers', category: 'battle', visible: s.damageNumbers, render: () => html`<${Toggle} setting="settings.officialDamageNumbers" label=${t('官方伤害数字')} micro="OFFICIAL NUMBERS" value=${s.officialDamageNumbers} onChange=${(v) => updateSettings({ officialDamageNumbers: v })} />
      <p class="set-hint">${t('只显示达到官方暴击条件的红色数字。关闭时仍显示每一次命中。')}</p>` },
    { id: 'ammoEnergyCount', category: 'battle', render: () => html`<${Toggle} setting="settings.ammoEnergyCount" label=${t('显示弹药与能量数量')} micro="AMMO & ENERGY" value=${s.ammoEnergyCount} onChange=${(v) => updateSettings({ ammoEnergyCount: v })} />
      <p class="set-hint">${t('弹药类技能开启时，在弹药条下方显示剩余弹药 / 总弹药数（如 13/14）；秘术师的血条下方显示储存的攻击能量 / 上限（如 2/3）。官方界面没有这些数字。')}</p>` },
    { id: 'bondTimers', category: 'battle', render: () => html`<${Toggle} setting="settings.bondTimers" label=${t('盟约效果剩余时间')} micro="BOND TIMERS" value=${s.bondTimers} onChange=${(v) => updateSettings({ bondTimers: v })} />
      <p class="set-hint">${t('在选中单位的详情中显示叙拉古、萨尔贡效果的剩余时间；萨尔贡显示层数与下一层到期时间。官方界面没有这些数字。')}</p>` },
    { id: 'combatMetrics', category: 'battle', render: () => html`<${Toggle} setting="settings.combatMetrics" label=${t('作战统计')} micro="COMBAT STATS" value=${s.combatMetrics} onChange=${(v) => updateSettings({ combatMetrics: v })} />
      <p class="set-hint">${t('打开后，对局左下角可以查看自己干员的伤害、治疗和 DPS / HPS。官方界面没有这个窗口。改变玩法的插件对局在 Worker 里演算，统计不到，按钮不显示。')}</p>` },
    { id: 'watchDuringBattle', category: 'battle',
      aliases: [N_('作战时查看队友'), N_('战斗中看队友')].flatMap(alias => [alias, t(alias)]),
      render: () => html`<${Toggle} setting="settings.watchDuringBattle" label=${t('作战中查看队友')} micro="WATCH IN BATTLE" value=${s.watchDuringBattle}
        onChange=${v => updateSettings({ watchDuringBattle: v })} />
      <p class="set-hint">${t('打开后，自己的作战还没结束时也能点队友前往查看，最终攻势和隐秘核心里也能看另一组。查看时本机要多演算一场战斗，较慢的设备可能卡顿。')}</p>` },
    { id: 'compactTeamAvatars', category: 'battle', render: () => html`<${Toggle} setting="settings.compactTeamAvatars" label=${t('紧凑队友头像')} micro="COMPACT TEAM AVATARS"
        value=${s.compactTeamAvatars} onChange=${v => updateSettings({ compactTeamAvatars: v })} />
      <p class="set-hint">${t('生命值显示在头像下沿，仅展开队友速查时显示昵称。关闭后，昵称和生命值常驻头像右侧。')}</p>` },
    { id: 'teamFlyoutHover', category: 'battle', render: () => html`<${Toggle} setting="settings.teamFlyoutHover" label=${t('悬停展开队友速查')} micro="TEAM PREVIEW ON HOVER"
        value=${s.teamFlyoutHover} onChange=${v => updateSettings({ teamFlyoutHover: v })} />` },
    { id: 'deploymentZoom', category: 'battle', visible: inMatch, render: () => html`<${Toggle} setting="settings.deploymentZoom" label=${t('部署时镜头缩放')} micro="DEPLOYMENT ZOOM" value=${s.deploymentZoom} onChange=${(v) => updateSettings({ deploymentZoom: v })} />
      <p class="set-hint">${t('拖起干员、装备或召唤物，以及放下后选择朝向时，临时收起商店并放大棋盘。关闭后，拿起时既不改变商店的收起状态，也不缩放镜头。')}</p>` },
    { id: 'deploySnap', category: 'battle', visible: inMatch, render: () => html`<div data-testid="deploy-snap-setting"><${Toggle} setting="settings.deploySnap" label=${t('部署时按格子吸附')} micro="SNAP TO TILE" value=${s.deploySnap} onChange=${v => updateSettings({ deploySnap: v })} /></div>
      <p class="set-hint">${t('关闭后，拖动中的干员自由跟随指针；松开时仍放入指针下的合法格子。')}</p>` },
    { id: 'coverageMap', category: 'battle', visible: inMatch, render: () => html`
      <${Toggle} setting="settings.coverageMap" label=${t('休整期覆盖热力图')} value=${s.coverageMap} onChange=${v => updateSettings({ coverageMap: v })} />
      <p class="set-hint">${t('在休整期左下角选择覆盖类型。数字表示理论覆盖数量，不代表实际伤害。')}</p>` },
    { id: 'shopWishlist', category: 'battle', visible: inMatch, render: () => html`
      <${Toggle} setting="settings.shopWishlist" label=${t('商店心愿单')} value=${s.shopWishlist} onChange=${v => updateSettings({ shopWishlist: v })} />
      <p class="set-hint">${t('点击卡池、盟约或商店中的星标即可关注。刷出目标时高亮卡片，已有精锐时暂停提醒。')}</p>` },
    { id: 'wishShopStars', category: 'battle', visible: inMatch && s.shopWishlist, render: () => html`
      <${Toggle} setting="settings.wishShopStars" label=${t('在商店显示心愿单星标')} value=${s.wishShopStars} onChange=${v => updateSettings({ wishShopStars: v })} />
      <p class="set-hint">${t('关闭后仍会高亮目标，命中提示和刷新保护按原设置生效。')}</p>` },
    { id: 'wishGuard', category: 'battle', visible: inMatch && s.shopWishlist, render: () => html`<${Toggle} setting="settings.wishGuard" label=${t('心愿单刷新保护')} value=${s.wishGuard} onChange=${v => updateSettings({ wishGuard: v })} />` },
    { id: 'wishToast', category: 'battle', visible: inMatch && s.shopWishlist, render: () => html`<${Toggle} setting="settings.wishToast" label=${t('心愿单命中提示')} value=${s.wishToast} onChange=${v => updateSettings({ wishToast: v })} />` },
    { id: 'wishSound', category: 'battle', visible: inMatch && s.shopWishlist, render: () => html`<${Toggle} setting="settings.wishSound" label=${t('心愿单提示音')} value=${s.wishSound} onChange=${v => updateSettings({ wishSound: v })} />` },
    { id: 'autoSaveReplay', category: 'battle', render: () => html`
      <${Toggle} setting="settings.autoSaveReplay" label=${t('自动保存战斗回放')} micro="AUTO SAVE REPLAY" value=${s.autoSaveReplay} onChange=${(v) => updateSettings({ autoSaveReplay: v })} />
      <p class="set-hint">${t('对局结算时自动将各回合战斗回放保存到本机 IndexedDB（超出总量上限时自动清理最旧记录），可在「统计数据」的对局记录中重放或导出。')}</p>
    ` },
    { id: 'shopFoldRewardHint', category: 'controls', render: () => {
      // The canvas shop only (a DOM-bar player has the reminder pill already); offered while a canvas theme is
      // selected, like the card-mark switches.
      if (!shopCapability(localGroups, s.uiTheme).ok) return null;
      return html`
        <${Toggle} setting="settings.shopFoldRewardHint" label=${t('折叠商店时保留奖励按钮')} micro="FOLDED REWARD" value=${s.shopFoldRewardHint} onChange=${(v) => updateSettings({ shopFoldRewardHint: v })} />
        <p class="set-hint">${t('折叠商店后，如果还有待选奖励，在展开按钮旁保留奖励按钮（显示奖励名和数量）；默认关闭，折叠时和刷新/冻结一起收起。')}</p>
      `;
    } },
    { id: 'fullscreenWakeLock', category: 'controls', render: () => html`<${Toggle} setting="settings.fullscreenWakeLock" label=${t('全屏时保持屏幕常亮')} micro="SCREEN WAKE LOCK" value=${s.fullscreenWakeLock} onChange=${(v) => updateSettings({ fullscreenWakeLock: v })} />
      <p class="set-hint" data-testid="wake-lock-hint">${tParts(isIOS()
        ? N_('全屏期间始终保持屏幕常亮（{support}）；iOS低电量模式下可能不生效。')
        : N_('全屏期间始终保持屏幕常亮（{support}）。'), {
        support: html`<${Tooltip} tap=${true} id="wake-lock-requirements" placement="bottom"
          text=${t('需要 HTTPS 或可信的本地地址（如 localhost），浏览器支持 Screen Wake Lock API，且页面保持在前台。系统设置仍可能限制生效。')}>
          <button type="button" class="set-hint__help" aria-describedby="wake-lock-requirements">${t('需要环境支持')}<${Icon} name="info" /></button>
        <//>`,
      })}</p>` },
    { id: 'quality', category: 'interface', render: () => html`<${ClientPreference} name="settings.quality"><div class="set-row">
        <span class="set-row__label">${t('画面质量')}<${MicroLabel}>QUALITY<//></span>
        <div class="set-seg" role="radiogroup">
          ${QUALITY.map(([id, label]) => html`<button key=${id} type="button" role="radio" aria-checked=${s.quality === id ? 'true' : 'false'}
            class=${s.quality === id ? 'is-on' : ''} onClick=${() => updateSettings({ quality: id })}>${t(label)}</button>`)}
        </div>
      </div><//>` },
    { id: 'officialFx', category: 'interface', render: () => html`${fxOk ? html`<${ClientPreference} name="settings.officialFx"><div class="set-row" data-testid="official-fx">
        <span class="set-row__label">${t('官方特效')}<${MicroLabel}>OFFICIAL FX<//></span>
        <div class="set-seg" role="radiogroup" aria-label=${t('官方特效')}>
          ${OFFICIAL_FX.map(([id, label]) => html`<button key=${id} type="button" role="radio" aria-checked=${fxTier === id ? 'true' : 'false'}
            class=${fxTier === id ? 'is-on' : ''} onClick=${() => updateSettings({ officialFx: id })}>${t(label)}</button>`)}
        </div>
      </div><//>
      <p class="set-hint">${t('使用服主从自己的游戏客户端提取的官方战斗特效（普攻、弹道、命中、状态、阵亡、部署，干员、召唤物和敌人的技能与天赋，以及秘术师储存的能量），连到这台服务器的玩家看到的都是服主提取的这一份；提取里没有的或对战中没有时机的（如只在游戏内部条件下触发的天赋效果）仍为本作的特效。精简：半分辨率贴图、粒子减半，适合手机。只在 3D 棋盘上显示。')}</p>` : null}` },
    { id: 'textSize', category: 'interface', render: () => html`<${ClientPreference} name="settings.textSize"><div class="set-row">
        <span class="set-row__label">${t('文字大小')}<${MicroLabel}>TEXT SIZE<//></span>
        <div class="set-seg set-textsize" role="radiogroup" aria-label=${t('文字大小')} data-testid="text-size">
          ${TEXT_SCALES.map(([id, label]) => html`<button key=${id} type="button" role="radio" aria-checked=${s.textSize === id ? 'true' : 'false'}
            class=${s.textSize === id ? 'is-on' : ''} onClick=${() => updateSettings({ textSize: id })}>${t(label)}</button>`)}
        </div>
      </div><//>
      <p class="set-hint set-textsize-note">${t('调整界面文字大小，棋盘保持原比例。')}</p>` },
    { id: 'fpsLimit', category: 'interface', render: () => html`<${ClientPreference} name="settings.fpsLimit"><div class="set-row set-row--fps">
        <span class="set-row__label">${t('帧率上限')}<${MicroLabel}>FPS LIMIT<//></span>
        <div class="set-seg set-seg--fps" role="radiogroup" aria-label=${t('帧率上限')} data-testid="fps-limit">
          ${FRAME_RATES.map((fps) => html`<button key=${fps} type="button" role="radio" aria-checked=${s.fpsLimit === fps ? 'true' : 'false'}
            class=${s.fpsLimit === fps ? 'is-on' : ''} onClick=${() => updateSettings({ fpsLimit: fps })}>${fps || t('不限')}</button>`)}
        </div>
      </div><//>` },
    { id: 'dynamicIllustrations', category: 'interface', render: () => html`<${Toggle} setting="settings.dynamicIllustrations" label=${t('动态立绘')} micro="LIVE ILLUSTRATIONS" value=${s.dynamicIllustrations !== 'static'} onChange=${v => updateSettings({ dynamicIllustrations: v ? 'auto' : 'static' })} />
      <p class="set-hint">${t('有素材时自动播放，仅影响本机。减少动画、离屏或页面在后台时暂停；关闭后显示静态立绘。')}</p>` },
    { id: 'showFps', category: 'interface', render: () => html`<${Toggle} setting="settings.showFps" label=${t('显示帧率')} micro="SHOW FPS" value=${s.showFps} onChange=${(v) => updateSettings({ showFps: v })} />
      <p class="set-hint">${t('在对局延迟旁显示实际渲染帧率。')}</p>` },
    { id: 'cursorTheme', category: 'controls', render: () => html`<${Toggle} setting="settings.cursorTheme" label=${t('骷髅手指光标')} micro="PRTS CURSOR" value=${s.cursorTheme === 'arknights'} testId="arknights-cursor"
        onChange=${(v) => updateSettings({ cursorTheme: v ? 'arknights' : 'system' })} />
      <p class="set-hint">${t('使用明日方舟的骷髅手指光标；文字输入、拖动和缩放仍保留系统光标。')}</p>` },
    { id: 'cursorSize', category: 'controls', render: () => html`${s.cursorTheme === 'arknights' ? html`<${ClientPreference} name="settings.cursorSize"><label class="set-row">
        <span class="set-row__label">${t('鼠标大小')}</span>
        <select class="set-cursor-size" data-testid="cursor-size" value=${String(s.cursorSize)} onChange=${e => {
          const size = e.currentTarget.value;
          updateSettings({ cursorSize: size === DEFAULT_CURSOR_SIZE ? DEFAULT_CURSOR_SIZE : Number(size) });
        }}>
          <option value=${DEFAULT_CURSOR_SIZE}>${t('自动')}</option>
          ${CURSOR_SIZES.map(size => html`<option key=${size} value=${String(size)}>${size} px</option>`)}
        </select>
      </label><//>` : null}` },
    { id: 'controls2', category: 'controls', render: () => html`<${ScreenFitSection} />` },
    { id: 'theme', category: 'appearance', render: () => html`<${ClientPreference} name="settings.uiTheme"><${ThemeSection} activeId=${s.uiTheme || ''} onOpenScreen=${() => { onClose?.(); openThemeScreen(); }} /><//>` },
    { id: 'homeAccent', category: 'appearance', visible: !inMatch, render: () => html`<${ClientPreference} name="settings.homeAccent">
      <label class="set-row"><span class="set-row__label">${t('主页弹窗主题色')}</span>
        <select data-testid="home-accent" value=${s.homeAccent} onChange=${e => updateSettings({ homeAccent: e.currentTarget.value })}>
          <option value="version">${t('跟随版本')}</option>
          <option value="mint">${t('薄荷绿')}</option>
          <option value="red">${t('朱红')}</option>
          <option value="blue">${t('冰蓝')}</option>
          <option value="violet">${t('淡紫')}</option>
          <option value="gold">${t('暖金')}</option>
        </select>
      </label><//>` },
    { id: 'themeMotion', category: 'appearance', render: () => html`<${Toggle} setting="settings.themeMotion" label=${t('主题动画')} micro="THEME MOTION" value=${s.themeMotion} onChange=${(v) => updateSettings({ themeMotion: v })} />` },
    { id: 'themeVoice', category: 'appearance', render: () => html`<${Toggle} setting="settings.themeVoice" label=${t('对局主题语音')} micro="THEME VOICE" value=${s.themeVoice} onChange=${(v) => updateSettings({ themeVoice: v })} />
      <p class="set-hint" data-testid="theme-motion-hint">${t('规程里乌萨斯齐心团、可露希尔主题界面的循环动画（倒计时与按钮的闪光等）。关闭后只显示静态画面，适合配置较低的设备；系统开启“减少动态效果”时也不播放。')}</p>` },
    { id: 'themeOwnUi', category: 'appearance', render: () => html`
      <${Toggle} setting="settings.themeOwnUi" label=${t('自制界面跟随主题')} micro="THEME OWN UI" value=${s.themeOwnUi} onChange=${(v) => updateSettings({ themeOwnUi: v })} />
      <p class="set-hint" data-testid="theme-own-ui-hint">${t('对局里我们自己做的界面（设置等弹窗、左侧玩家列表、右侧效果栏、左下角按钮）使用主题的配色和边框')}</p>
    ` },
    { id: 'classicUi', category: 'appearance', visible: !inMatch, render: () => html`
      <${Toggle} setting="settings.classicUi" label=${t('经典界面')} micro="CLASSIC UI" value=${s.classicUi} testId="classic-ui"
        onChange=${(v) => updateSettings({ classicUi: v })} />
      <p class="set-hint">${t('使用经典的规程大厅与难度选择界面，干员调配默认显示为列表。')}</p>` },
    { id: 'shopMarkSkill', category: 'appearance', visible: inMatch, render: () => html`
      <${Toggle} setting="settings.shopMarkSkill" label=${t('卡面技能图标展示')} micro="SKILL ICON" value=${s.shopMarkSkill}
        onChange=${(v) => updateSettings({ shopMarkSkill: v })} />` },
    { id: 'shopStockAbove', category: 'appearance', visible: inMatch, render: () => html`<${Toggle} setting="settings.shopStockAbove" label=${t('规程商店余量显示在卡图上方')} value=${s.shopStockAbove} onChange=${v => updateSettings({ shopStockAbove: v })} />` },
    { id: 'shopMarks', category: 'appearance', visible: inMatch, render: () => {
      // Only while the selected theme can mount the canvas shop (the gate's own capability test): every other
      // theme keeps the DOM bar, where these switches would do nothing — so they are not offered there.
      if (!shopCapability(localGroups, s.uiTheme).ok) return null;
      return html`
        <${Toggle} setting="settings.shopMarkStandIn" label=${t('替补自选标记展示')} micro="STAND-IN / DIY" value=${s.shopMarkStandIn} onChange=${(v) => updateSettings({ shopMarkStandIn: v })} />
        <${Toggle} setting="settings.shopMarkProgress" label=${t('晋升和持有进度展示')} micro="PROMOTION & OWNED" value=${s.shopMarkProgress} onChange=${(v) => updateSettings({ shopMarkProgress: v })} />
      `;
    } },
    { id: 'hotkeys', category: 'controls', render: active => html`
      <${ClientPreference} name="settings.keys"><${HotkeySection} active=${active} keys=${s.keys} touchUi=${touchUi} /><//>
    ` },
    { id: 'appearance3', category: 'appearance', render: () => html`<${CosmeticSection} />` },
    { id: 'appearance4', category: 'appearance', render: () => html`<${ClientPreference} name="uiPlugins.ids"><${UiPluginSection} /><//>` },
    { id: 'data0', category: 'resources', visible: !inMatch, render: () => html`<${StorageSection} />` },
    { id: 'data1', category: 'resources', render: () => html`<${DiagSection} />` },
    { id: 'data2', category: 'resources', render: () => html`${unsupportedReason() ? html`<${PreloadSection} />` : html`<${ResourceRow} enabled=${s.preload} />`}
      <p class="set-hint">${touchUi ? t('触屏操作：点击单位选中（撤退 / 出售）· 长按单位或卡牌查看详情 · 拖动部署后滑动选择朝向') : t('右键查看详情')}</p>` },
  ].filter(entry => entry.visible !== false);
  return html`<${Modal} open=${open} onClose=${onClose} title=${t('设置')} micro="SETTINGS" width="10rem" class="settings-modal setdlg"
                        actions=${html`<${Button} variant="secondary" icon="book" class="set-guide" onClick=${() => openGuide(0)}>${t('玩法说明')}<//>
                        <${Button} variant="primary" icon="check" onClick=${onClose}>${t('完成')}<//>`}>
    <${SettingsBrowser} categories=${SETTINGS_CATEGORIES} entries=${entries} />
  <//>`;
}

/**
 * The 设置 button of the lobby and the room (GitHub #238 — before it the settings were reachable only from the title
 * screen and a running match): the twin of the 玩法说明 button (ui/guide.js GuideButton), with the settings modal behind it
 * (mounted only while open). These entry points use the title screen's out-of-match settings.
 * `square`: the gear alone (the lobby's top bar), the name stays title / aria-label — like GuideButton's.
 * @param {{ class?: string, size?: 'sm'|'md'|'lg'|'xl', variant?: string, label?: string, square?: boolean, onOpen?: () => void }} props
 */
export function SettingsButton({ class: cls, size = 'sm', variant = 'ghost', label = t('设置'), square = false, onOpen }) {
  const [open, setOpen] = useState(false);
  return html`<${Button} variant=${variant} size=${size} square=${square} class=${cx('settings-btn', cls)} onClick=${onOpen || (() => setOpen(true))}
      title=${t('设置')} aria-label=${t('设置')} data-testid="settings-btn"><${GIcon} name="gear" class="btn__icon" />${square ? null : label}<//>
    ${open ? html`<${SettingsModal} open=${true} onClose=${() => setOpen(false)} />` : null}`;
}

// The official themes this browser imported (§37.232) join the local art manifest every screen reads
// (data.get('local').groups): the prefab HUD, the 规程 card faces and the banners find their sprites there. A group the
// server serves wins; with nothing imported the manifest is the server's own.
let localIn = null;
let groupsIn = null;
let localOut = null;
function localWithImportedThemes(local) {
  const groups = importedThemeGroups();
  if (local !== localIn || groups !== groupsIn) {
    localIn = local;
    groupsIn = groups;
    localOut = composeLocalManifest(local, groups);
  }
  return localOut;
}
localWithImportedThemes.withMissing = true;
data.setView('local', localWithImportedThemes);
onImportedThemeGroups(() => data.setView('local', localWithImportedThemes));

bootUiThemes();
