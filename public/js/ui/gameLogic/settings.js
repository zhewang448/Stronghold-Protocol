// ui/gameLogic/settings.js — settings defaults and sanitising. Re-exported from ../gameLogic.js.

import { VOICE_LANGS, sanitizeVoiceOverrides } from '../../voicePrefs.js';
export { VOICE_LANGS } from '../../voicePrefs.js';

import { migrateThemePreferences, normalizeUiTheme } from '../../../../shared/themePreferences.js';
import { DEFAULT_CURSOR_SIZE, normalizeCursorSize } from '../../../../shared/cursor.js';
import { clamp, isObj } from './shared.js';
import { normalizeFrameRate } from '../../frameRate.js';
import { normalizePreloadVoiceLang } from '../../resources/common.js';
import { DEFAULT_HOTKEYS, sanitizeHotkeys } from './shortcuts.js';


// ---- settings ------------------------------------------------------------------------------------------------------

/**
 * The operator voice dubs (settings 语音语言): 'cn' 中文 (`audio.voice`, the default), 'jp' 日本語 (`audio.voiceJp`),
 * 'en' English (`audio.voiceEn`) and 'kr' 한국어 (`audio.voiceKr`), each falling back to the Chinese line it lacks
 * (public/js/audio.js voiceLine). Not tied to the interface language. `voiceNative` is the 本土语言 switch: an
 * operator who has `audio.voiceNative` speaks that dub unless their own override says otherwise.
 */


/**
 * The steps of 设置 →「文字大小」 (textSize): the interface text root `--t` of css/theme.css — 'sm' is the design's own
 * sizes (`--t: 1rem`), the others lift the phone's 40 px root by a floor and grow the desktop gently. Text only: the
 * layout root `1rem` (and with it the field camera, the detail card's side and the DOM fallback board) never moves.
 */
export const TEXT_SIZES = Object.freeze(['sm', 'md', 'lg', 'xl']);

/** keys: the in-match shortcuts' key map (ui/gameLogic/shortcuts.js; settings → 快捷键). voiceLang: VOICE_LANGS.
 *  voiceNative: the 本土语言 switch (default off). textSize: TEXT_SIZES (css/theme.css `--t`, applied by ui/settings.js
 *  applyTextSize). ammoEnergyCount: 设置「显示弹药与能量数量」 — the rounds left / the magazine under an ammo skill's
 *  bar and a 秘术师's stored attack energies as stored/cap (render/units.js). One switch for the old 「弹药数量」
 *  (`ammoCount`, PR #552) and 「秘术师能量」 (`mysticEnergy`, PR #636); off by default: the official HUD has neither
 *  number. A profile that still has either old key `true` migrates to on; those keys are not written back.
 *  [ASSUMED] a stored boolean `ammoEnergyCount` wins over the old keys, so turning the merged switch off stays off.
 *  bondTimers: selected-unit timed bond readouts (#746), off by default. [ASSUMED] Convenience HUD absent from
 *  the official game; maintainer approved 2026-10-18. Stored with the other preferences in sp.pref.settings.
 *  combatMetrics: 设置「作战统计」 (PR #618), on by default in this extension; saved false is retained.
 *  watchDuringBattle: 设置「作战中查看队友」 (PR #971), on by default: while the own battle still runs, a teammate row
 *  may open that field (or the other boss group) — a second simulation in this page (battle/observe.js observeTarget).
 *  deploymentZoom: 设置「部署时镜头缩放」 — picking up a piece on the own prep board folds the shop and zooms
 *  (GitHub #602, PR #646). Default off in this extension. An explicit saved deploymentZoom boolean wins; otherwise
 *  prepDeployFold === true migrates to on. prepDeployFold stays a synchronized alias for old preferences.
 *  officialFx: 设置「官方特效」 (0.3.0, render/vfx): 'auto' (完整 on a desktop, 精简 on a touch device — render/vfx/tier.js),
 *  'off', 'lite' (精简), 'full' (完整); only shown when effects were extracted from the local client.
 *  upstreamReleaseNotes / extensionReleaseNotes: independent update dialogs, both on by default; stored false is retained.
 *  otherSkins: 设置「显示其他玩家的皮肤」 (docs/SKINS.md), ON by default — draw the appearance another player chose instead
 *  of the operator's own model. A pure client preference (never sent): off, only this player's own pieces wear a skin.
 *  deploySnap: 设置「部署时按格子吸附」, default on here (owner decision, 2026-11-06). Stardust 7f39464's toggle
 *  is default off; this port keeps the current snapped preview by default. Only the dragged model changes, never its drop tile.
 *  uiTheme: 设置「界面主题」 (docs/THEMES.md). Empty is the built-in 卫戍协议终端. A stored id is this browser's
 *  pack only — never sent, and it does not change a match.
 *  shopMarkSkill: 设置 → 外观「卡面技能图标展示」 — the 干员调配 skill badge on an operator card, in the DOM bar and the
 *  canvas shop's overlay alike. On unless the player or server switches it off.
 *  shopMarkStandIn / shopMarkProgress: 设置 → 外观「卡面标记」 (the canvas shop's DOM overlay): 替补 / 自选, and the
 *  可晋升 + owned-copy pips together. On by default; only an explicit false hides a group. The DOM shop bar keeps its
 *  own marks for these two (2026-11-22).
 *  shopFoldRewardHint: 设置 → 操作「折叠商店时保留奖励按钮」 — the canvas shop keeps its reward pill on the folded
 *  tab while an offer is pending (the DOM bar's reminder pill has no canvas counterpart). Off by default: folding
 *  means "show me the board", so refresh/freeze and the reward pill all fold away unless the player asks otherwise.
 *  classicUi: 设置 → 外观「经典界面」 (§37.398, the owner 2026-11-30): the remake's earlier screens the official-look
 *  restorations replaced — 规程's lobby keeps the 独立模拟 / 同盟模拟 cards at the bottom right, 选择模拟协议 with the
 *  numbered cells and the plate named 干员调配 (screens/lobby.js), and 干员调配 opens on its list by default. Off by
 *  default: the official look. Only an explicit true turns it on.
 */
import { CORNER_TOOL_IDS } from '../../../../shared/clientPreferences.js';
export { CORNER_TOOL_IDS };

export const DEFAULT_SETTINGS = Object.freeze({ bgm: 0.6, sfx: 0.8, voice: 0.8, voiceLang: 'cn', voiceNative: false, voiceOverrides: Object.freeze({}), muted: false, officialBattleHud: true, shopPortraitFocus: false, damageNumbers: true, officialDamageNumbers: false, ammoEnergyCount: false, fullscreenWakeLock: false, bondTimers: false, combatMetrics: true, autoSaveReplay: true, coverageMap: false, shopWishlist: true, wishShopStars: true, wishSound: false, wishGuard: true, wishToast: true, watchDuringBattle: true, compactTeamAvatars: true, teamFlyoutHover: false, chatBubbles: true, showSignalTools: true, hiddenCornerTools: Object.freeze([]), deploymentZoom: false, prepDeployFold: false, fpsLimit: 0, showFps: true, preload: false, preloadOptional: false, preloadDynamic: false, preloadVoiceLang: Object.freeze(['cn', 'jp']), quality: 'high', officialFx: 'auto', otherSkins: true, deploySnap: true, dynamicIllustrations: 'auto', upstreamReleaseNotes: true, extensionReleaseNotes: true, textSize: 'sm', uiTheme: '', themeVoice: false, themeMotion: true, themeOwnUi: true, cursorTheme: 'system', cursorSize: DEFAULT_CURSOR_SIZE, keys: DEFAULT_HOTKEYS, shopMarkSkill: true, shopMarkStandIn: true, shopMarkProgress: true, shopStockAbove: true, shopFoldRewardHint: false, classicUi: false, homeAccent: 'version' });
const QUALITIES = ['high', 'medium', 'low'];
/** The values of 设置「官方特效」 (render/vfx/tier.js OFFICIAL_FX). Display order in the dialog is low / medium / high. */
export const OFFICIAL_FX_MODES = Object.freeze(['auto', 'off', 'lite', 'full']);

/**
 * The merged 显示弹药与能量数量 switch. A stored boolean wins. Otherwise on when either retired key was the boolean
 * true (`ammoCount` PR #552, `mysticEnergy` PR #636). Junk and a missing key stay off.
 * [ASSUMED] the new boolean wins, so a leftover old key cannot turn the switch back on.
 * @param {Record<string, any>} r
 */
function ammoEnergyCountOf(r) {
  if (typeof r.ammoEnergyCount === 'boolean') return r.ammoEnergyCount;
  return r.ammoCount === true || r.mysticEnergy === true;
}

/**
 * Sanitize persisted settings. Retired keys `ammoCount` and `mysticEnergy` are read here and never returned.
 * @param {any} raw
 * @returns {{ bgm: number, sfx: number, voice: number, voiceLang: 'cn'|'jp'|'en'|'kr', voiceNative: boolean, voiceOverrides: Record<string, string>, muted: boolean, damageNumbers: boolean, officialDamageNumbers: boolean, ammoEnergyCount: boolean, fullscreenWakeLock: boolean, bondTimers: boolean, combatMetrics: boolean, autoSaveReplay: boolean, coverageMap: boolean, shopWishlist: boolean, wishShopStars: boolean, wishSound: boolean, wishGuard: boolean, wishToast: boolean, watchDuringBattle: boolean, compactTeamAvatars: boolean, teamFlyoutHover: boolean, prepDeployFold: boolean, quality: 'high'|'medium'|'low', officialFx: 'auto'|'off'|'lite'|'full', otherSkins: boolean, upstreamReleaseNotes: boolean, extensionReleaseNotes: boolean,
 *   textSize: 'sm'|'md'|'lg'|'xl', uiTheme: string, themeVoice: boolean, themeMotion: boolean, themeOwnUi: boolean,
 *   cursorTheme: 'system'|'arknights', cursorSize: number|'auto', classicUi: boolean, homeAccent: string, keys: Record<'buy'|'refresh'|'freeze'|'levelUp'|'retreat'|'sell'|'ready', string> }}
 */
export function sanitizeSettings(raw) {
  const r = migrateThemePreferences(isObj(raw) ? raw : {});
  const vol = (v, d) => (Number.isFinite(v) ? clamp(Math.round(v * 100) / 100, 0, 1) : d);
  return {
    bgm: vol(r.bgm, DEFAULT_SETTINGS.bgm),
    sfx: vol(r.sfx, DEFAULT_SETTINGS.sfx),
    voice: vol(r.voice, DEFAULT_SETTINGS.voice),
    voiceLang: VOICE_LANGS.includes(r.voiceLang) ? r.voiceLang : DEFAULT_SETTINGS.voiceLang,
    voiceNative: r.voiceNative === true,
    voiceOverrides: sanitizeVoiceOverrides(r.voiceOverrides),
    muted: typeof r.muted === 'boolean' ? r.muted : DEFAULT_SETTINGS.muted,
    officialBattleHud: typeof r.officialBattleHud === 'boolean' ? r.officialBattleHud : true,
    shopPortraitFocus: r.shopPortraitFocus === true,
    damageNumbers: typeof r.damageNumbers === 'boolean' ? r.damageNumbers : DEFAULT_SETTINGS.damageNumbers,
    officialDamageNumbers: typeof r.officialDamageNumbers === 'boolean' ? r.officialDamageNumbers : false,
    ammoEnergyCount: ammoEnergyCountOf(r),
    bondTimers: r.bondTimers === true,
    combatMetrics: typeof r.combatMetrics === 'boolean' ? r.combatMetrics : DEFAULT_SETTINGS.combatMetrics,
    autoSaveReplay: r.autoSaveReplay !== false,
    coverageMap: r.coverageMap === true, shopWishlist: r.shopWishlist !== false, wishShopStars: r.wishShopStars !== false,
    wishSound: r.wishSound === true, wishGuard: r.wishGuard !== false, wishToast: r.wishToast !== false,
    watchDuringBattle: typeof r.watchDuringBattle === 'boolean' ? r.watchDuringBattle : DEFAULT_SETTINGS.watchDuringBattle,
    compactTeamAvatars: r.compactTeamAvatars !== false,
    teamFlyoutHover: r.teamFlyoutHover === true,
    chatBubbles: typeof r.chatBubbles === 'boolean' ? r.chatBubbles : true,
    showSignalTools: r.showSignalTools !== false,
    hiddenCornerTools: Array.isArray(r.hiddenCornerTools)
      ? CORNER_TOOL_IDS.filter(id => r.hiddenCornerTools.includes(id))
      : r.showCornerTools === false ? [...CORNER_TOOL_IDS] : [],
    deploySnap: typeof r.deploySnap === 'boolean' ? r.deploySnap : true,
    deploymentZoom: typeof r.deploymentZoom === 'boolean' ? r.deploymentZoom : r.prepDeployFold === true,
    prepDeployFold: typeof r.deploymentZoom === 'boolean' ? r.deploymentZoom : r.prepDeployFold === true,
    fpsLimit: normalizeFrameRate(r.fpsLimit),
    showFps: typeof r.showFps === 'boolean' ? r.showFps : true,
    preload: r.preload === true,
    preloadOptional: r.preloadOptional === true,
    preloadDynamic: r.preloadDynamic === true,
    preloadVoiceLang: normalizePreloadVoiceLang(r.preloadVoiceLang ?? 'all'),
    fullscreenWakeLock: typeof r.fullscreenWakeLock === 'boolean' ? r.fullscreenWakeLock : DEFAULT_SETTINGS.fullscreenWakeLock,
    quality: QUALITIES.includes(r.quality) ? r.quality : DEFAULT_SETTINGS.quality,
    officialFx: OFFICIAL_FX_MODES.includes(r.officialFx) ? r.officialFx : DEFAULT_SETTINGS.officialFx,
    otherSkins: r.otherSkins !== false,
    dynamicIllustrations: r.dynamicIllustrations === 'auto' || r.dynamicIllustrations === true ? 'auto'
      : r.dynamicIllustrations === 'static' || r.dynamicIllustrations === false || r.dynamicIllustration === false || r.dynamicIllust === false ? 'static' : 'auto',
    upstreamReleaseNotes: r.upstreamReleaseNotes !== false,
    extensionReleaseNotes: r.extensionReleaseNotes !== false,
    textSize: TEXT_SIZES.includes(r.textSize) ? r.textSize : DEFAULT_SETTINGS.textSize,
    uiTheme: normalizeUiTheme(r.uiTheme),
    themeVoice: r.themeVoice === true,
    themeMotion: r.themeMotion !== false,
    // 自制界面跟随主题 (§37.455): derived colours and own_* pictures inside a match. Off keeps explicit tokens only.
    themeOwnUi: r.themeOwnUi !== false,
    cursorTheme: r.cursorTheme === 'system' || r.cursorTheme === 'arknights' ? r.cursorTheme
      : r.arknightsCursor === true ? 'arknights' : DEFAULT_SETTINGS.cursorTheme,
    cursorSize: normalizeCursorSize(r.cursorSize),
    // 卡面标记 (the canvas shop's DOM overlay): on unless the player switches a group off
    shopMarkSkill: r.shopMarkSkill !== false,
    shopMarkStandIn: r.shopMarkStandIn !== false,
    shopMarkProgress: r.shopMarkProgress !== false,
    shopStockAbove: r.shopStockAbove !== false,
    // 折叠商店时保留奖励按钮: off unless explicitly asked for (folding hides the whole shop by default)
    shopFoldRewardHint: r.shopFoldRewardHint === true,
    // 经典界面: the earlier remake screens only when the player asks for them (the official look is the default)
    classicUi: r.classicUi === true,
    homeAccent: ['mint', 'red', 'blue', 'violet', 'gold'].includes(r.homeAccent) ? r.homeAccent : 'version',
    keys: sanitizeHotkeys(r.keys),
  };
}
