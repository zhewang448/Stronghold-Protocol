import { VersionSwitch } from '../ui/versionPicker.js';
import { EntryFilmButton } from '../ui/entryFilmButton.js';
import { lobbyVersion, versionLabel, shownVersion, offeredDifficulties, soloTimedOf, setLobbyVersion, fallbackDifficulty, serverDefaultVersion, ladderModes, ladderPick, seasonOf, DEFAULT_VERSION, versionContentStatus } from '../versions.js';
import { LobbyMusicButton } from '../ui/lobbyMusic.js';
import { AccountMeChip } from '../ui/accounts.js';
import { OnlinePlayersButton, PresenceSelector } from '../ui/social.js';
import { MatchmakingCount } from '../ui/matchmaking.js';
import { Emblem } from './title.js';
import { ThemeCompanion } from '../ui/themeCompanion.js';
import { useHubBackdrop, HubBackdrop, HubRadar, BackdropSettings, BackdropGlyph, backdropTheme } from '../ui/hubBackdrop.js';
// The lobby draws the season's backdrop or the player's selection. Announcements and release history
// sit with achievements; S.W.E.E.P.报告, 调配 and local data tools remain on the right.
// 独立模拟 / 无限火力 open their difficulty picker; 同盟模拟 goes through 选择同盟方式 → difficulty picker → room.
// The existing start sheet also holds the mode settings (无限火力's variant, private room,
// create). The shared directory and queue sit under 同盟模拟. The 密钥加入 dialog joins with a 同盟密钥 (recent codes remembered) —
// as a player (加入同盟) or in one of its MAX_SPECTATORS spectator seats (观战: room.spectate, also while its match
// runs; community report #26). The server is picked on the title screen.

//
// Difficulty descriptions come from data/config.json `modes[modeId]` when present, else from the
// official act2autochess `modeDataDict` texts embedded below (desc + effectDescList), so the
// screen is complete before data is generated. Rounds: solo 标准 = 9, everything else 14 (+R15
// hidden core on 险境+), per research 00-INDEX §2. Battlefield pool (`modes[].stages`): 标准 always
// plays 战场#01, 险境 draws one of 8, 绝境 / 终极 one of 7 (m01 excluded).
// Texts go through t() (docs/I18N.md); the module-level tables hold msgids (N_) translated where they are shown, the
// config.json mode texts come localized from data.js.

import { TestMark } from '../ui/testConsole.js';
import { ResumeMatchButton } from '../ui/resumeMatch.js';
import { useEffect, useLayoutEffect, useRef, useState } from '../../vendor/hooks.module.js';
import { DIFFICULTIES, DIFFICULTY_NAMES, DIFFICULTY_COLORS, ROOM_CODE_LEN, MAX_SEATS, MAX_SPECTATORS, modeIdFor, ERR, ERR_TEXT } from '../../../shared/constants.js';
import { RANDOM_MODE } from '../../../shared/randomMode.js';
import { useCover } from '../ui/cover.js';
import { html, confirmDialog, useDialogFocus, Button, Icon, MicroLabel, Modal, Panel, TextField, PingPill, AvatarFrame, Spinner, DifficultyIcon, doctorNo } from '../ui/components.js';

import { toast, toastError } from '../ui/toasts.js';
import { GuideButton, openGuide } from '../ui/guide.js';
import { openStats } from './stats.js';
import { openPersonalData, PersonalDataReminder } from '../ui/personalDataPanel.js';
import { openRecovery } from '../ui/domainRecovery.js';
import { AchievementEntry, AchievementPanel } from '../ui/achievements.js';
import { FriendsTile } from '../ui/friends.js';

import { SettingsButton, SettingsModal, useSettings } from '../ui/settings.js';
import { AnnouncementButton } from '../ui/announcement.js';
import { ReleaseHistoryButton } from '../ui/releaseHistory.js';
import { PwaInstallButton, fullscreen, useMediaQuery, SHORT_SCREEN_QUERY } from '../ui/device.js';
import { LoadoutButton } from './loadout.js';
import { SweepReport } from './sweep.js';
import { ProtocolDbPlate, ProtocolDatabase } from './protocolDb.js';
import { ThemeEntry } from './themeScreen.js';
import { RegModeGlyph, RegCrosshair, ModeChoiceIcon, RegHolo, RegSimSwitch, RegSlab, OUTER } from '../ui/regulationLobby.js';
import { scriptOf } from '../../../shared/i18nPacks.js';
import { ProtocolScene } from '../ui/protocolScene.js';
import { uiUrl } from '../ui/assetUrls.js';
import { Img, Sprite } from '../ui/gameComponents.js';
import { REGULATION, REGULATION_ART } from '../ui/regulationBackdrop.js';
import { RadarScene, CreateArt, JoinArt } from '../ui/matchFlow.js';
import { useLeave } from '../ui/transitions.js';
import { net, identity } from '../net.js';
import { store, useStore, shallowEqual, loadPref, savePref } from '../store.js';
import { data, getConfig, getMode, getStage, localAsset, useData } from '../data.js';
import { t, tc, N_ } from '../../../shared/i18n.js';
import { C2S as SERVER_C2S } from '../../../shared/protocol.js';
import { NoticesButton } from '../ui/notices.js';
import { LobbyPluginTag } from '../ui/pluginTag.js';
import { activeLobbyPlugins, contentSet, lobbyPreview, retryContentSet } from '../content.js';

/** Official mode texts (activity_table act2autochess.modeDataDict), fallback when config.json is absent. */
export const MODE_TEXT = {
  single: {
    FUNNY: { code: 'AC-1', desc: N_('时长较短的模拟训练'), effects: [N_('可以快速完成作战'), N_('常规奖励')] },
    NORMAL: { code: 'AC-2', desc: N_('敌方攻击强度较高的模拟训练'), effects: [N_('可使用盟约数增加'), N_('大幅增加奖励')] },
    HARD: { code: 'AC-3', desc: N_('敌方攻击强度极高的模拟训练'), effects: [N_('作战环境困难'), N_('出现更加危险的敌人')] },
    ABYSS: { code: 'AC-4', desc: N_('敌方攻击强度到达极限的模拟训练'), effects: [N_('作战环境无比困难'), N_('出现极度危险的敌人')] },
  },
  multi: {
    FUNNY: { code: 'AC-1', desc: N_('敌方攻击强度较低的模拟训练'), effects: [N_('作战环境较为温和'), N_('常规奖励')] },
    NORMAL: { code: 'AC-2', desc: N_('敌方攻击强度较高的模拟训练'), effects: [N_('可使用盟约数增加'), N_('大幅增加奖励')] },
    HARD: { code: 'AC-3', desc: N_('敌方攻击强度极高的模拟训练'), effects: [N_('作战环境困难'), N_('出现更加危险的敌人')] },
    ABYSS: { code: 'AC-4', desc: N_('敌方攻击强度到达极限的模拟训练'), effects: [N_('作战环境无比困难'), N_('出现极度危险的敌人')] },
  },
};

/** Battlefield pool per difficulty when config.json is absent (the modes' `stages` lists; same for solo and co-op). */
export const STAGE_POOL = { FUNNY: ['act1autochess_m01'], NORMAL: 8, HARD: 7, ABYSS: 7 };

/**
 * Display name of a stage: stages.json when it is loaded, else derived from the id (act1 m0N → 战场#0N, act2 m0N → 战场#0(N+4)).
 * From the data name only its 战场#NN part (with a (上半) / (下半) mark) — 'Battlefield #NN (First Half)' in English.
 * @param {string} id e.g. 'act1autochess_m01'
 */
export function stageLabel(id) {
  const rec = getStage(id);
  if (rec && typeof rec.name === 'string' && rec.name) {
    const m = rec.name.match(/^(.*?#\d+(?:\s*[(（][^)）]*[)）])?)/);
    return m ? m[1] : rec.name.split(/\s+/)[0];
  }
  const m = String(id || '').match(/^act(\d)autochess_m(\d+)$/);
  return m ? t('战场#{no}', { no: String(Number(m[2]) + (m[1] === '2' ? 4 : 0)).padStart(2, '0') }) : '';
}

/**
 * The battlefield note of a difficulty (official wording): a single-stage pool is fixed ("战场固定为 战场#01"), a larger
 * one is drawn at random ("战场随机（共8张）").
 * @param {string[] | number | null | undefined} stages the mode's `stages` list (or a count)
 * @returns {string} '' when unknown
 */
export function stageNote(stages) {
  if (Array.isArray(stages)) {
    const ids = stages.filter((s) => typeof s === 'string' && s);
    if (ids.length === 1) { const name = stageLabel(ids[0]); return name ? t('战场固定为 {name}', { name }) : t('战场固定'); }
    return ids.length > 1 ? t('战场随机（共{n}张）', { n: ids.length }) : '';
  }
  return Number.isInteger(stages) && stages > 1 ? t('战场随机（共{stages}张）', { stages }) : '';
}

const MODE_CARDS = [
  {
    id: 'solo', name: N_('独立模拟'), en: 'SOLO SIMULATION', icon: 'user',
    desc: N_('独自调配资金与干员，以自己的节奏完成整场模拟。'),
    points: [N_('1 名博士'), N_('休整期与机变阶段不限时')],
  },
  {
    id: 'coop', name: N_('同盟模拟'), en: 'ALLIANCE SIMULATION', icon: 'users',
    desc: N_('与至多 {n} 名博士组成同盟，共享干员池，联防协作抵御敌潮。'), params: { n: MAX_SEATS - 1 },
    points: [N_('1–{n} 名博士 · 邀请真人队友'), N_('联防阶段 · 最终攻势合并生命值')], pointParams: { n: MAX_SEATS },
  },
  {
    id: 'firepower', name: N_('无限火力'), badge: '1.1', en: 'UNLIMITED FIREPOWER', icon: 'dice',
    desc: N_('强势干员、技能连发，迎战怪潮与悬赏首领，轻松体验阵营成型的快感。'),
    points: [N_('1–{n} 名博士 · 邀请真人队友'), N_('{totalRounds} 回合娱乐乱斗 · 推荐标准难度')], pointParams: { n: MAX_SEATS, totalRounds: RANDOM_MODE.totalRounds },
  },
];

/** 无限火力分支（随机模式 variant）：快速突袭 9 回合 / 持久鏖战 13 回合。 */
const VARIANT_CARDS = [
  {
    id: 'blitz', name: N_('快速突袭'), en: 'BLITZ', desc: N_('固定 {totalRounds} 回合短局，紧凑刺激的数值节奏。'), totalRounds: RANDOM_MODE.totalRounds,
  },
  {
    id: 'endurance', name: N_('持久鏖战'), en: 'ENDURANCE', desc: N_('固定 {totalRounds} 回合长局，曲线平滑拉长，供深度养成构筑。'), totalRounds: RANDOM_MODE.endurance.totalRounds,
  },
  { id: 'marathon', name: N_('最长时赛'), en: 'MARATHON', desc: N_('固定 {totalRounds} 回合超长局，逐回合悬赏，极限养成拉锯。'), totalRounds: RANDOM_MODE.marathon.totalRounds },
];

/** 随机模式分支偏好（localStorage）。 */
export function firepowerVariantPreference() {
  const v = loadPref('lobby.firepowerVariant', 'blitz');
  return v === 'endurance' || v === 'marathon' ? v : 'blitz';
}

/** A presentation choice; the protocol still uses solo/coop plus Room.random. */
export function lobbySimulationPreference() {
  const selected = loadPref('lobby.simulation', null);
  if (MODE_CARDS.some((c) => c.id === selected)) return selected;
  // Preserve the old random toggle, including random solo preferences, as the new dedicated mode.
  if (loadPref('lobby.random', false) === true) return 'firepower';
  return loadPref('lobby.mode', 'coop') === 'solo' ? 'solo' : 'coop';
}

function preferredDifficulty(simulation) {
  const key = simulation === 'firepower' ? 'lobby.firepowerDifficulty' : 'lobby.difficulty';
  const d = loadPref(key, 'FUNNY');
  return DIFFICULTIES.includes(d) ? d : 'FUNNY';
}

/** Keep the explanation tied to the shared balance configuration. */
export function firepowerFeatures(variant = 'blitz') {
  const { multipliers, firepower, shop, lowTier, band, rounds, endurance, marathon, evolution, opening } = RANDOM_MODE;
  const v = variant === 'endurance' ? endurance : variant === 'marathon' ? marathon : { totalRounds: RANDOM_MODE.totalRounds, leaders: rounds.leaders };
  const leaderRounds = Object.keys(v.leaders).map(Number).filter(Number.isFinite).sort((a, b) => a - b);
  const bossSpan = leaderRounds.length ? t('第 {0}–{1} 回合', { 0: leaderRounds[0], 1: leaderRounds.at(-1) }) : t('中后段回合');
  return [
    { title: t('强势阵营'), text: t('开局逐轮发放无限火力模组：装备后生命与攻击 ×{hpMul}，防御提升 {1}%，每场可复活一次；盟约层数无上限成长。', { hpMul: opening.modBuff.hpMul, 1: Math.round((opening.modBuff.defMul - 1) * 100) }) },
    { title: t('技能回转'), text: t('全员技力恢复加速 {0}%，保留原生技能轴；再部署缩短 {1}%。', { 0: Math.round((firepower.spRecoveryMul - 1) * 100), 1: Math.round((1 - firepower.redeployMul) * 100) }) },
    { title: t('开局成型'), text: t('{startLevel} 级商店、{startFunds} 资金开局；干员盲盒 {revealChoices} 选 1，部署上限 9 人，每人 {picksPerPlayer} 个策略。', { startLevel: shop.startLevel, startFunds: shop.startFunds, revealChoices: shop.revealChoices, picksPerPlayer: band.picksPerPlayer }) },
    { title: t('阶段质变'), text: t('第 {0} 回合休整期三选一：层数共鸣 / 生机坚壁 / 军备充盈。', { 0: evolution.rounds.join('/') }) },
    { title: t('轻松也有挑战'), text: t('{totalRounds} 回合密集怪潮，{bossSpan}悬赏首领轮换；每回合随机效果，{lowTierMax} 阶及以下干员也有额外强化。', { totalRounds: v.totalRounds, bossSpan, lowTierMax: lowTier.lowTierMax }) },
  ];
}

function FirepowerBrief({ variant, onVariant }) {
  const rounds = variant === 'endurance' ? RANDOM_MODE.endurance.totalRounds : variant === 'marathon' ? RANDOM_MODE.marathon.totalRounds : RANDOM_MODE.totalRounds;
  return html`<aside class="firepower-brief brackets" aria-label=${t('无限火力模式特点')}>
    <div class="firepower-brief__head">
      <span class="firepower-brief__title">${t('无限火力')}</span><span class="mode-beta">1.1</span>
      <span class="firepower-brief__hint">${t('从标准难度开始，享受阵营成型与技能清场')}</span>
    </div>
    <div class="firepower-variants" role="radiogroup" aria-label=${t('模式分支')}>
      ${VARIANT_CARDS.map((c) => html`<button key=${c.id} type="button" role="radio" aria-checked=${variant === c.id ? 'true' : 'false'}
          class=${`firepower-variant${variant === c.id ? ' is-selected' : ''}`} onClick=${() => onVariant(c.id)}>
        <span class="firepower-variant__name">${c.name}<span class="firepower-variant__en">${c.en}</span></span>
        <span class="firepower-variant__desc">${c.desc}</span>
      </button>`)}
    </div>
    <div class="firepower-features">${firepowerFeatures(variant).map((f) => html`<div key=${f.title} class="firepower-feature">
      <strong>${f.title}</strong><p>${f.text}</p>
    </div>`)}</div>
  </aside>`;
}

/**
 * Text for a difficulty card, preferring data/config.json.
 * @param {'solo'|'coop'} roomMode
 * @param {string} difficulty
 * @param {{ random?: boolean, variant?: string }} [opts] 随机模式: the room's random flag + variant — the variant's
 *   round count (RANDOM_MODE / variantRounds: blitz 9 / endurance 13) replaces the config's lastRound everywhere
 *   the count is shown.
 * @returns {{ code: string, desc: string, effects: string[], rounds: number, hidden: boolean, stageNote: string }}
 */
export function difficultyInfo(roomMode, difficulty, { random = false, variant = 'blitz' } = {}) {
  const fallback = MODE_TEXT[roomMode === 'single' || roomMode === 'solo' ? 'single' : 'multi'][difficulty] || { code: '', desc: '', effects: [] };
  // modeIdFor() lower-cases the difficulty: never call it with a value the server did not validate.
  const m = DIFFICULTIES.includes(difficulty) ? getMode(modeIdFor(roomMode, difficulty)) : null;
  const effects = Array.isArray(m?.effectDescList)
    ? m.effectDescList.map((e) => String(e).replace(/^[·•\s]+/, '')).filter(Boolean)
    : fallback.effects;
  // 随机模式: the whole run is the variant's rounds (server GameData.applyRandomRounds; variantRounds)
  const rounds = random
    ? (variant === 'endurance' ? RANDOM_MODE.endurance.totalRounds : variant === 'marathon' ? RANDOM_MODE.marathon.totalRounds : RANDOM_MODE.totalRounds)
    : Number.isFinite(m?.lastRound) ? m.lastRound : roomMode === 'solo' && difficulty === 'FUNNY' ? 9 : 14;
  return {
    code: typeof m?.code === 'string' ? m.code : fallback.code,
    desc: typeof m?.desc === 'string' ? m.desc : t(fallback.desc),
    effects,
    rounds,
    hidden: !random && difficulty !== 'FUNNY',
    stageNote: stageNote(Array.isArray(m?.stages) && m.stages.length ? m.stages : STAGE_POOL[difficulty]),
  };
}

/**
 * Text for one official mode of a laddered room mode (规程's 极速模拟 / 规程等级 n: data/config.json `modes[modeId]`), in
 * difficultyInfo's shape plus its own name, colour and difficulty (FAST, 极速模拟's, shows as 标准 where a difficulty is needed).
 * @param {string} modeId
 * @returns {{ name: string, color: string, difficulty: string, code: string, desc: string, effects: string[], rounds: number, hidden: boolean, stageNote: string, offBonds: string[] }}
 */
export function modeInfo(modeId) {
  const m = getMode(modeId) || {};
  const difficulty = DIFFICULTIES.includes(m.difficulty) ? m.difficulty : 'FUNNY';
  // the rounds / battlefield fallbacks of the difficulty (its desc and effects are the mode's own below: a laddered solo's
  // mode_single_funny is 极速模拟, whose 「时长较短的模拟训练」 is no 规程等级's)
  const base = difficultyInfo('coop', difficulty);
  const off = Array.isArray(m.inactiveBondIds) ? m.inactiveBondIds : [];
  return {
    ...base,
    name: typeof m.name === 'string' ? m.name : modeId,
    color: typeof m.color === 'string' && /^#?[0-9a-f]{6}$/i.test(m.color) ? (m.color.startsWith('#') ? m.color : `#${m.color}`) : DIFFICULTY_COLORS[difficulty],
    difficulty,
    code: typeof m.code === 'string' ? m.code : '',
    // its own text (规程等级5 追加更多盟约, 9 追加更多敌人 …), else the difficulty's general one — never another mode's own,
    // which names that mode's unlocks (险境模拟: 「解锁时可开放至【规程等级3】」)
    desc: typeof m.desc === 'string' && m.desc ? m.desc : t(MODE_TEXT.multi[difficulty]?.desc || ''),
    effects: Array.isArray(m.effectDescList) ? m.effectDescList.map((e) => String(e).replace(/^[·•・･\s]+/, '')).filter(Boolean) : [],
    rounds: Number.isFinite(m.lastRound) ? m.lastRound : base.rounds,
    hidden: Number.isFinite(m.hiddenRound),
    stageNote: stageNote(Array.isArray(m.stages) ? m.stages : []),
    offBonds: off.map((id) => data.lookup('bonds', id)?.name || id),
  };
}

/** The season's official solo modes: full upstream speed-mode card, followed by its numbered ladder. */
export function LadderList({ ladder, modeId, onMode, disabled = false }) {
  const side = ladder.filter((mode) => !DIFFICULTIES.includes(mode.difficulty));
  return html`<div class="ladder" data-testid="proto-ladder">
    ${side.map((mode) => {
      const info = modeInfo(mode.id);
      return html`<button type="button" key=${mode.id} class=${`pcard diff-card ladder__side${modeId === mode.id ? ' is-on is-selected' : ''}`}
          style=${`--d-color:${info.color}`} data-mode=${mode.id} aria-pressed=${String(modeId === mode.id)} disabled=${disabled} onClick=${() => onMode?.(mode.id)}>
        <span class="pcard__glow" aria-hidden="true"></span>
        <span class="pcard__head"><span class="pcard__name">${info.name}</span></span>
        <span class="pcard__desc">${info.desc}</span>
        <span class="pcard__meta">${info.code ? html`<span class="num">${info.code}</span>` : null}<${DifficultyRounds} info=${info} /></span>
        <span class="pcard__stamp" aria-hidden="true"><${StampRing} /><span class="pcard__tick"><${Icon} name="check" /></span><span class="pcard__ok">${t('已选定')}</span></span>
      </button>`;
    })}
    <div class="ladder__grid" role="group" aria-label=${t('规程等级')}>
      ${DIFFICULTIES.map((difficulty) => {
        const modes = ladder.filter((mode) => mode.difficulty === difficulty);
        return modes.length ? html`<div key=${difficulty} class="ladder__row" style=${`--d-color:${DIFFICULTY_COLORS[difficulty]};--ladder-ink:${difficulty === 'ABYSS' ? '#fff7ed' : '#111'}`}>
          <span class="ladder__tier"><${DifficultyIcon} difficulty=${difficulty} />${t(DIFFICULTY_NAMES[difficulty])}</span>
          <span class="ladder__cells">${modes.map((mode) => html`<button type="button" key=${mode.id} class=${`ladder__cell num${modeId === mode.id ? ' is-on' : ''}`}
            title=${`${mode.name} · ${mode.code}`} data-mode=${mode.id} aria-pressed=${String(modeId === mode.id)} disabled=${disabled}
            onClick=${() => onMode?.(mode.id)}>${/(\d+)$/.exec(mode.name)?.[1] || mode.code}</button>`)}</span>
        </div>` : null;
      })}
    </div>
  </div>`;
}


const CODE_RE = new RegExp(`^[A-Z0-9]{${ROOM_CODE_LEN}}$`);
/**
 * Normalise user input into a room code: accepts a pasted invite link (`…?room=ABCD`), keeps
 * upper-cased alphanumerics and clamps to the code length.
 * @param {string} v
 * @returns {string}
 */
export function normalizeCode(v) {
  let s = String(v ?? '');
  const m = s.match(/[?&]room=([A-Za-z0-9]+)/);
  if (m) s = m[1];
  return s.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, ROOM_CODE_LEN);
}

/**
 * A handler that Preact binds as `onClick=${fn}` receives the click EVENT as its first argument, and a default
 * parameter only applies to `undefined` — so `fn(c = code)` would normalise the event target into a nonsense code
 * (`String(el)` → `"[object HTMLElement]"` → "OBJE"). Only a string is ever a code; anything else falls back to the
 * input field. Returns null when neither yields a well-formed code.
 * @param {unknown} arg the argument a handler was called with
 * @param {string} field the current input-field value
 * @returns {string|null}
 */
export function codeArg(arg, field) {
  const k = normalizeCode(typeof arg === 'string' ? arg : field);
  return CODE_RE.test(k) ? k : null;
}

/**
 * Room code from a deep link query string (`?room=CODE`), or null when absent/malformed.
 * Accepts ROOM_CODE_LEN..ROOM_CODE_LEN+2 alphanumerics (the protocol's join limit).
 * @param {string} search e.g. location.search
 * @returns {string|null}
 */
export function parseRoomParam(search) {
  try {
    const raw = new URLSearchParams(search || '').get('room');
    if (!raw) return null;
    const code = raw.trim().toUpperCase();
    if (!/^[A-Z0-9]+$/.test(code)) return null;
    return code.length >= ROOM_CODE_LEN && code.length <= ROOM_CODE_LEN + 2 ? code : null;
  } catch {
    return null;
  }
}

/** Recently joined/created co-op room codes (most recent first). */
export function recentRooms() {
  const list = loadPref('recentRooms', []);
  return Array.isArray(list) ? list.filter((c) => typeof c === 'string' && CODE_RE.test(c)).slice(0, 4) : [];
}

/** @param {string} code */
export function rememberRoom(code, test = false) {
  if (!CODE_RE.test(code)) return;
  const recent = [code, ...recentRooms().filter((c) => c !== code)].slice(0, 4);
  const marks = loadPref('recentTestRooms', []);
  savePref('recentTestRooms', recent.filter(c => c === code ? test : Array.isArray(marks) && marks.includes(c)));
  savePref('recentRooms', recent);
}

export async function joinKnown(type, key) {
  try { return await net.request(type, { code: key }); } catch (err) {
    if (err?.code !== ERR.TEST_CONFIRM) throw err;
    const text = type === 'room.spectate'
      ? t('这是测试房间，不计入任何记录。确认观战？')
      : t('这是测试房间，不计入任何记录。确认加入？');
    if (await confirmDialog({ title: t('测试'), text })) {
      return net.request(type, { code: key, testAck: true });
    }
  }
}

// Welcome sync and the room directory can consume the first heavy requests.
// Retry only an explicitly rejected spectator request, never an ambiguous timeout.
export async function requestSpectatorSeat(key, stillInLobby, join = joinKnown) {
  try { return await join('room.spectate', key); }
  catch (err) {
    if (err?.code !== ERR.RATE) throw err;
    await new Promise(resolve => setTimeout(resolve, 1000));
    if (stillInLobby()) return join('room.spectate', key);
  }
}

const FALLBACK_TIPS = [
  N_('联合模拟在选择策略时可以进行一次跳过'),
  N_('调度中心即使冻结，依然可以主动刷新'),
  N_('两件同名装备可以合成一件更强力的装备'),
  N_('只有达成完美作战的队友可以进行联防'),
];
const TIP_ROTATE_MS = 5000; // matchingTipRotateInterval

/** Rotating tactical tips (config.json `tips`, weighted list of { tip, weight }). */
function TipsPanel() {
  const cfg = getConfig();
  const fallback = FALLBACK_TIPS.map((x) => t(x));
  const tips = Array.isArray(cfg?.tips)
    ? cfg.tips.map((x) => (typeof x === 'string' ? x : x?.tip)).filter((x) => typeof x === 'string' && x)
    : fallback;
  const list = tips.length ? tips : fallback;
  const [idx, setIdx] = useState(() => Math.floor(Math.random() * list.length));
  useEffect(() => {
    const id = setInterval(() => setIdx((i) => i + 1), TIP_ROTATE_MS);
    return () => clearInterval(id);
  }, []);
  const i = ((idx % list.length) + list.length) % list.length;
  return html`<div class="tips brackets">
    <div class="tips__head">
      <${Icon} name="info" />
      <span>${t('作战提示')}</span>
      <${MicroLabel}>TACTICAL TIPS<//>
      <span class="tips__idx num">${String(i + 1).padStart(2, '0')}<span class="t-dim">/${String(list.length).padStart(2, '0')}</span></span>
      <button type="button" class="tips__nav" onClick=${() => setIdx(i - 1 + list.length)} aria-label=${t('上一条')}><${Icon} name="chevronLeft" /></button>
      <button type="button" class="tips__nav" onClick=${() => setIdx(i + 1)} aria-label=${t('下一条')}><${Icon} name="chevronRight" /></button>
    </div>
    <p key=${i} class="tips__text">${list[i]}</p>
  </div>`;
}

/**
 * 缺人同盟: public alliance rooms still waiting for doctors, fewest empty seats first (closest to starting), joinable in
 * one click. A fixed-height card — three rows, or an empty note with a shortcut to create one.
 */
export function recruitingRooms(rooms) {
  return (Array.isArray(rooms) ? rooms : [])
    .filter((r) => r && typeof r.code === 'string' && r.humans > 0 && directoryRoomFacts(r).joinable)
    .sort((a, b) => directoryRoomFacts(a).free - directoryRoomFacts(b).free || b.humans - a.humans);
}

/** Reuse the server's actual seat availability; fallback only for older directory summaries. */
export function directoryRoomFacts(room) {
  const capacity = room.maxSeats || MAX_SEATS;
  const occupied = room.occupied ?? ((room.humans || 0) + (room.bots || 0));
  return { capacity, occupied, free: capacity - occupied,
    joinable: !room.inMatch && (room.joinable ?? occupied < capacity),
    watchable: room.watchable ?? (room.spectators || 0) < (room.spectatorLimit ?? MAX_SPECTATORS) };
}

/** One directory poll shared by the hub card and dialog; hidden/offline pages do not poll. */
function useRoomDirectory(online, interval) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  const refresh = useRef(null);
  useEffect(() => {
    if (!online || !CAN_LIST) { setData(null); setError(false); setLoading(false); refresh.current = null; return undefined; }
    let cancelled = false, pending = false;
    const fetchRooms = async () => {
      if (pending || document.hidden) return;
      pending = true; setLoading(true);
      try {
        const res = await net.request('room.list');
        if (!Array.isArray(res?.rooms)) throw new Error('Invalid room directory');
        if (!cancelled) { setData(res); setError(false); }
      } catch {
        if (!cancelled) setError(true);
      } finally {
        pending = false;
        if (!cancelled) setLoading(false);
      }
    };
    refresh.current = fetchRooms;
    fetchRooms();
    const timer = setInterval(fetchRooms, interval);
    document.addEventListener('visibilitychange', fetchRooms);
    return () => { cancelled = true; clearInterval(timer); document.removeEventListener('visibilitychange', fetchRooms); refresh.current = null; };
  }, [online, interval]);
  return { data, loading, error, refresh: () => refresh.current?.() };
}

/** 全屏 / 退出全屏 in the top bar, styled like its neighbours (hidden where the browser has no element fullscreen). */
function HubFullscreenButton() {
  const [on, setOn] = useState(() => fullscreen.active());
  const [ok] = useState(() => fullscreen.supported());
  useEffect(() => {
    const upd = () => setOn(fullscreen.active());
    document.addEventListener('fullscreenchange', upd);
    document.addEventListener('webkitfullscreenchange', upd);
    return () => { document.removeEventListener('fullscreenchange', upd); document.removeEventListener('webkitfullscreenchange', upd); };
  }, []);
  if (!ok) return null;
  const label = on ? t('退出全屏') : t('全屏');
  return html`<${Button} variant="secondary" size="sm" square=${true} icon=${on ? 'collapse' : 'expand'} class="hub-fs-btn"
    title=${label} aria-label=${label} aria-pressed=${on ? 'true' : 'false'} onClick=${() => fullscreen.toggle()} />`;
}

/** Crossed blades in a hexagon: the S.W.E.E.P. plate's glyph (original drawing). */
function SweepGlyph() {
  return html`<svg viewBox="0 0 32 32" aria-hidden="true" focusable="false">
    <path d="M16 2.5 27.7 9.2v13.6L16 29.5 4.3 22.8V9.2z" fill="none" stroke="currentColor" stroke-width="1.5" />
    <path d="M9 9l12.5 12.5M23 9 10.5 21.5" stroke="currentColor" stroke-width="2.2" />
    <path d="M19.2 23.8l4.6-4.6M8.2 19.2l4.6 4.6M21.6 21.6l2.2 2.2M10.4 21.6l-2.2 2.2" stroke="currentColor" stroke-width="1.8" />
  </svg>`;
}

/** S.W.E.E.P.报告: opens the report (screens/sweep.js — 盟约报告 / 策略报告 / 敌方资料). */
function SweepPlate({ onClick }) {
  return html`<button type="button" class="hub-plate hub-plate--sweep lobby-sweep" onClick=${onClick} title=${t('S.W.E.E.P.报告：盟约、策略与敌方资料')}>
    <span class="hub-plate__glyph"><${SweepGlyph} /></span>
    <span class="hub-plate__label">S.W.E.E.P.${t('报告')}</span>
    <span class="hub-plate__tag">REPORT</span>
  </button>`;
}

/** Main action at the bottom right; optional capability entries reuse the same component. */
export function HubEntry({ group, name, en, icon, badge, tone = 'mint', count = null, onClick, disabled = false, testId, title }) {
  return html`<div class="hub-entry-wrap">
    ${group ? html`<span class="hub-entry__group"><${Icon} name=${group.icon} />${group.label}</span>` : html`<span class="hub-entry__group hub-entry__group--blank"></span>`}
    <button type="button" aria-label=${name} data-testid=${testId} title=${title} class=${`hub-entry hub-entry--${tone}`} onClick=${onClick} disabled=${disabled}>
      <span class="hub-entry__icon"><${Icon} name=${icon} /></span>
      <span class="hub-entry__en">${en}</span>
      <span class="hub-entry__name">${name}${badge ? html`<span class="mode-beta">${badge}</span>` : null}</span>
      ${count != null ? html`<span class="hub-entry__count"><${MatchmakingCount} count=${count} /></span>` : null}
      <span class="hub-entry__corner" aria-hidden="true"></span>
    </button>
  </div>`;
}

/** A small tile of the side column. */
/** The official bottom-right switch's remembered half (`sp.pref.lobby.simKind`): 联合模拟 at first, as the recording opens. */
export const SIM_KIND_PREF = 'lobby.simKind';

/**
 * 规程's entries at the bottom right after the official lobby (owner recording 2026-11-30, video 1 0:00 and 2:58–3:00),
 * outside 设置「经典界面」: the 个人模拟 | 联合模拟 switch (remembered in this browser, SIM_KIND_PREF) above the slabs —
 * 个人模拟: 极速模拟 (the picker with its one row) and 独立模拟 (the picker at the remembered 规程等级); 联合模拟: 同盟模拟
 * (选择同盟方式), the bright slab on the right, and the fork's public directory in the darker slot beside it.
 * ui/regulationLobby.js draws the switch and the slabs.
 * @param {{ sim: 'solo' | 'coop', onSim: (v: 'solo' | 'coop') => void, onOpen: (k: string) => void, onDirectory?: () => void }} props
 */
export function RegulationEntries({ sim, onSim, onOpen, onDirectory }) {
  const solo = sim === 'solo';
  // (an alphabetic script sets the slabs' names smaller: 「Simulation」 is ~5.5em, the slab's name keeps ~4.3em)
  return html`<section class="hub-entries--reg" aria-label=${t('模拟方式')} data-sim=${sim} data-script=${scriptOf(t('卫戍协议'))}>
    <${RegSimSwitch} value=${sim} onChange=${onSim} labels=${{ solo: tc('simKind', '个人模拟'), coop: tc('simKind', '联合模拟'), group: t('模拟方式') }} />
    <div class="reg-slabs" key=${sim}>
      ${solo ? [
        html`<${RegSlab} key="fast" kind="fast" name=${t('极速模拟')} onClick=${() => onOpen('fast')} />`,
        html`<${RegSlab} key="solo" kind="solo" name=${t('独立模拟')} primary=${true} mode="solo" onClick=${() => onOpen('solo')} />`,
      ] : [
        onDirectory ? html`<${RegSlab} key="directory" kind="directory" name=${t('联机大厅')} testId="public-room-lobby"
          title=${t('浏览公开房间，加入或观战')} onClick=${onDirectory} />` : null,
        html`<${RegSlab} key="ally" kind="ally" name=${t('同盟模拟')} primary=${true} mode="coop" onClick=${() => onOpen('ally')} />`,
      ]}
    </div>
  </section>`;
}

function HubTile({ icon, label, en, onClick, children, class: cls = '', testId }) {
  return html`<button type="button" class=${`hub-tile ${cls}`} data-testid=${testId} onClick=${onClick}>
    <span class="hub-tile__icon" aria-hidden="true"><${Icon} name=${icon} /></span>
    <span class="hub-tile__text"><span class="hub-tile__label">${label}</span><span class="hub-tile__en">${en}</span></span>
    ${children}
  </button>`;
}

function LobbyTitle({ bg, season, version }) {
  useData('local', 'assets');
  const regulation = season === REGULATION;
  const alphabetic = scriptOf(t('卫戍协议')) === 'alphabetic';
  const chinese = /^zh/i.test(document.documentElement.lang || 'zh');
  const logo = regulation ? localAsset(REGULATION_ART, 'entry_anim_season_logo') || localAsset(REGULATION_ART, 'entry_anim_season_logo_2') : null;
  const word = regulation ? localAsset(REGULATION_ART, 'entry_anim_season_logo_text_2') : null;
  const lockup = regulation && chinese ? localAsset(REGULATION_ART, 'common_title') : null;
  const emblem = regulation
    ? html`<${Img} src=${logo} class="hub-center__logo hub-center__fist" fallback=${html`<${Emblem} />`} />`
    : html`<${Sprite} k="entry/season_logo" class="hub-center__logo" fallback=${html`<${Emblem} />`} />`;
  const wordmark = regulation
    ? html`<${Img} src=${word} class="hub-reg__word" fallback=${html`<div class="hub-reg__wordtext" lang="ru" aria-hidden="true">РЕГЛАМЕНТ</div>`} />`
    : alphabetic ? null : html`<div class="hub-center__en">STRONGHOLD PROTOCOL <b>ALLIANCE</b></div>`;
  const regTitle = html`<span class="hub-reg__brk">[</span>${t('卫戍协议·规程')}<span class="hub-reg__brk">]</span>`;
  const title = regulation
    ? html`<h1 class=${lockup ? 'hub-reg__lockup' : 'hub-center__title hub-reg__title'}>
        <${Img} src=${lockup} alt=${t('卫戍协议·规程')} fallback=${html`<span class="hub-reg__title">${regTitle}</span>`} />
      </h1>`
    : html`<h1 class=${'hub-center__title' + (alphabetic ? ' hub-center__title--latin' : '')}>${t('卫戍协议')}<span>${alphabetic ? ': ' : '：'}</span><em>${t('盟约')}</em></h1>`;
  return html`<div class=${'hub-center' + (regulation ? ' hub-center--reg' : '')}>
    <div class="hub-center__mark"><${ThemeCompanion} fallback=${[html`<${HubRadar} bg=${bg} />`, emblem]} /></div>
    ${wordmark}
    ${title}
    <div class="hub-center__version" data-testid="hub-version">${versionLabel(version)}</div>
    <${EntryFilmButton} version=${version} class="hub-entry-film" />
  </div>`;
}

/** Shared frame of the hub's two dialogs (the start sheet, 密钥加入). */
function HubDialog({ open, micro, title, onClose, wide = false, children }) {
  const boxRef = useRef(null);
  useDialogFocus(open, boxRef, onClose);
  useEffect(() => {
    if (!open) return undefined;
    // the lobby chat (z 180, ui/communityChat.js) sits above modals: it steps aside while a hub dialog is open
    document.body.classList.add('hub-dialog-open');
    return () => { document.body.classList.remove('hub-dialog-open'); };
  }, [open]);
  if (!open) return null;
  return html`<div class="modal hub-dialog" role="presentation" onMouseDown=${(e) => { if (e.target === e.currentTarget) onClose?.(); }}>
    <div ref=${boxRef} class=${`modal__box hub-dialog__box brackets${wide ? ' hub-dialog__box--wide' : ''}`} role="dialog" aria-modal="true" aria-label=${title} tabindex="-1">
      <div class="modal__stripe" aria-hidden="true"></div>
      <header class="hub-dialog__head">
        <${MicroLabel} tone="mint">${micro}<//>
        <div class="hub-dialog__title-row">
          <h2 class="modal__title">${title}</h2>
          <button type="button" class="mm-modal__close" onClick=${onClose} aria-label=${t('关闭')}><${Icon} name="close" /></button>
        </div>
      </header>
      <div class="hub-dialog__body">${children}</div>
    </div>
  </div>`;
}

/** The hand-drawn ring of the 已选定 stamp (two loose strokes). */
function StampRing() {
  return html`<svg class="pcard__ring" viewBox="0 0 120 100" aria-hidden="true" focusable="false">
    <path pathLength="1" d="M18 62C6 34 34 8 70 10c34 2 48 30 38 54-10 24-46 32-72 22C20 80 10 66 16 50" />
    <path pathLength="1" d="M30 20c22-14 62-12 78 10 12 18 4 44-16 54" />
  </svg>`;
}

/** 正在加入同盟…: bottom left while the room is being opened, a light running along the bottom edge (css tr-join). */
function JoinLine({ text }) {
  return html`<div class="tr-join" role="status"><span class="tr-join__mark" aria-hidden="true"></span>${text}<span class="tr-join__dots" aria-hidden="true"></span></div>`;
}

/** One difficulty of 选择模拟协议: name, text, effects; the extras (code, rounds, 隐秘核心, battlefields, queue) below. */
export function ProtoCard({ roomMode, difficulty, selected, onSelect, matchmaking, random, variant, disabled = false }) {
  const info = difficultyInfo(roomMode, difficulty, { random, variant });
  return html`<button type="button" class=${`pcard${selected ? ' is-on' : ''}`} style=${`--d-color:${DIFFICULTY_COLORS[difficulty]}`}
      onClick=${() => onSelect(difficulty)} disabled=${disabled} aria-pressed=${selected ? 'true' : 'false'}>
    <span class="pcard__glow" aria-hidden="true"></span>
    <span class="pcard__head">
      <${DifficultyIcon} difficulty=${difficulty} class="pcard__glyph" />
      <span class="pcard__name">${t(DIFFICULTY_NAMES[difficulty])}</span>
      ${roomMode === 'coop' && !random ? html`<${MatchmakingCount} count=${matchmaking?.byDifficulty?.[difficulty]} />` : null}
    </span>
    <span class="pcard__desc">${info.desc}</span>
    <span class="pcard__effects">${info.effects.map((e) => html`<span key=${e}>${e}</span>`)}</span>
    <span class="pcard__meta">
      ${info.code ? html`<span class="num">${info.code}</span>` : null}
      <span><b class="num">${info.rounds}</b> ${tc('rounds', '回合')}${info.hidden ? t(' + 隐秘核心') : ''}</span>
      ${info.stageNote ? html`<span>${info.stageNote}</span>` : null}
    </span>
    <span class="pcard__stamp" aria-hidden="true"><${StampRing} /><span class="pcard__tick"><${Icon} name="check" /></span><span class="pcard__ok">${t('已选定')}</span></span>
  </button>`;
}

/**
 * 选择模拟协议 (2026-10-13, the owner's request: the event's second screen after 独立模拟): full screen, the picture of
 * the selected difficulty at the left (ui/protocolScene.js, original), the difficulties down the right with the
 * 已选定 stamp, 开始模拟 at the bottom right. Kept from the old start sheet: 无限火力's variants and notes, the private
 * room, the directory, the queue counts, rounds / 隐秘核心 / battlefields and the hints. Esc or ‹ returns to the hub.
 * Comes up from black over the hub (`chained`: straight after 选择同盟方式, already black) and fades back out
 * (ui/transitions.js); the picture is redrawn for each difficulty.
 */
export const CARD_FIT_LEVELS = ['full', 'brief', 'names'];
export function pickCardFit(overflows) {
  return CARD_FIT_LEVELS.find((level) => !overflows(level)) || CARD_FIT_LEVELS[CARD_FIT_LEVELS.length - 1];
}

/**
 * Sets 选择模拟协议's `data-fit` (pickCardFit; css/screens/lobby.css) before the screen paints: at every render (a new
 * difficulty, language or label), when the list's box changes (the window, 文字大小 through the header and the button) and
 * whenever a font finishes loading (a web font that arrives late — after a resize, say — makes the lines taller). A level
 * only changes what the cards show, never the list's box, so measuring cannot loop.
 */
function ProtoFit() {
  const ref = useRef(null);
  const fit = () => {
    const body = ref.current?.closest('.proto__body');
    const list = body?.querySelector('.proto-list');
    if (!list) return;
    body.dataset.fit = pickCardFit((level) => { body.dataset.fit = level; return list.scrollHeight > list.clientHeight + 1; });
  };
  useLayoutEffect(fit);
  useLayoutEffect(() => {
    const list = ref.current?.closest('.proto__body')?.querySelector('.proto-list');
    if (!list) return undefined;
    let live = true;
    const refit = () => { if (live) fit(); };
    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(refit) : null;
    ro?.observe(list);
    const fonts = document.fonts;
    fonts?.ready?.then(refit);
    fonts?.addEventListener?.('loadingdone', refit);
    return () => { live = false; ro?.disconnect(); fonts?.removeEventListener?.('loadingdone', refit); };
  }, []);
  return html`<i ref=${ref} class="proto__fit" hidden></i>`;
}


/** File names of the official 选择模拟协议 pictures (assets `modeChoice/<name>_rhodes_island`). */
const PROTOCOL_ART = { FUNNY: 'funny', NORMAL: 'normal', HARD: 'hard', ABYSS: 'abyss' };

/** The selected difficulty's scene (ui/protocolScene.js): the official picture on the drawn grid, squares and cable. */
function ProtocolArt({ difficulty, season = null }) {
  useData('assets', 'local');
  // 规程: its season key art (the 乌萨斯 monument) where 盟约 shows Rhodes Island's 选择模拟协议 picture, when extracted
  const reg = season === REGULATION ? localAsset(REGULATION_ART, 'bg_season_on') : null;
  if (reg) return html`<div class="proto-reg-art" data-difficulty=${difficulty}><img src=${reg} alt="" /></div>`;
  return html`<${ProtocolScene} difficulty=${difficulty} art=${uiUrl(data.get('assets'), `modeChoice/${PROTOCOL_ART[difficulty]}_rhodes_island`)} />`;
}


/** A difficulty's rounds (+ 隐秘核心) and battlefields: on its card's meta line, and in the brief when the cards show only their names. */
function DifficultyRounds({ info }) {
  return [
    html`<span key="r"><b class="num">${info.rounds}</b> ${tc('rounds', '回合')}${info.hidden ? html` ${t('+ 隐秘核心')}` : null}</span>`,
    info.stageNote ? html`<span key="s" class="pcard__stage"><${Icon} name="rook" />${info.stageNote}</span>` : null,
  ];
}


function BackPlate({ onClick, class: cls = '' }) {
  return html`<button type="button" class=${`proto-back ${cls}`} onClick=${onClick} title=${t('返回')} aria-label=${t('返回')}>
    <${Icon} name="chevronLeft" /><span class="proto-back__home"><${Icon} name="rook" /></span>
  </button>`;
}

export function ProtocolSelect({ official = false, ...props }) {
  return official ? html`<${RegulationProtocol} ...${props} />` : html`<${ClassicProtocol} ...${props} />`;
}

function ClassicProtocol({ card, roomMode, random, variant, difficulty, onDifficulty, onClose, matchmaking, brief, privateRoom, onPrivate,
  online, maint, busy, isSearching, onCreate, onBrowse, chained = false, onUnlimited = null, soloUnlimited = true, hostControls = {}, ladder = null, modeId = null, onMode = null, season = null }) {
  const currentVersion = useStore(shownVersion);
  const allowedDifficulties = offeredDifficulties(getConfig(), roomMode);
  const [unlimited, setUnlimited] = useState(soloUnlimited);
  useEffect(() => setUnlimited(soloUnlimited), [soloUnlimited]);
  const timedSolo = roomMode === 'solo' && soloTimedOf(getConfig(), currentVersion) === true;
  const [leaving, leave] = useLeave(onClose);
  const pageRef = useRef(null);
  useCover(true, 'full', pageRef);
  useLayoutEffect(() => { pageRef.current?.querySelector('.proto-back')?.focus(); }, []);
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape' && !e.defaultPrevented && !e.isComposing && !document.querySelector('.modal, .guide, .lo, .st, [aria-modal="true"]')) { e.preventDefault(); e.stopPropagation(); leave(); } };
    addEventListener('keydown', onKey);
    document.body.classList.add('hub-dialog-open');
    return () => { removeEventListener('keydown', onKey); document.body.classList.remove('hub-dialog-open'); };
  }, []);
  const fx = `${leaving ? ' is-leaving' : ''}${chained ? ' is-chained' : ''}`;
  const selectedMode = ladder && modeId ? modeInfo(modeId) : null;
  const info = selectedMode || difficultyInfo(roomMode, difficulty, { random, variant });
  const label = maint?.active ? t('维护中 · 暂停开局') : random ? t('创建无限火力') : roomMode === 'solo' ? t('开始模拟') : t('创建同盟');
  const hint = !online ? t('正在连接服务器…') : maint?.active ? t('服务器即将停机维护，暂时停止开启新的同盟')
    : isSearching ? t('正在匹配真人队友，AI 补位已暂停') : roomMode === 'solo' ? t('独自调配阵容，按自己的节奏开始模拟') : t('创建后可邀请好友，AI 队友已暂停');
  return html`<div class=${`proto${fx}`} style=${`--d-color:${selectedMode?.color || DIFFICULTY_COLORS[difficulty]}`} data-difficulty=${difficulty} data-season=${season} ref=${pageRef} role="main" aria-label=${t('选择模拟协议')}>
    <div class="proto__body" data-mode=${roomMode} data-season=${season || seasonOf(currentVersion)} data-difficulty=${difficulty}>
    <div class="proto__bg" aria-hidden="true"></div>
    <${ProtoFit} />
    <header class="proto-top">
      <button type="button" class="proto-back" onClick=${leave} title=${t('返回大厅 (Esc)')} aria-label=${t('返回大厅')}>
        <${Icon} name="chevronLeft" /><span class="proto-back__home"><${Icon} name="rook" /></span>
      </button>
      <div class="proto-title">
        <h2 class="modal__title">${t('选择模拟协议')}</h2>
        <span class="proto-title__mode"><${Icon} name=${card.icon} />${t(card.name)}<i>${card.en}</i></span>
      </div>
    </header>
    <div class="proto-body">
      <section class="proto-stage">
        <div key=${selectedMode?.difficulty || difficulty} class="proto__pic"><${ProtocolArt} difficulty=${selectedMode?.difficulty || difficulty} season=${season || seasonOf(currentVersion)} /></div>
        <div class="proto-brief">
          <span class="proto-brief__code num">${info.code}</span>
          <b class="proto-brief__name">${selectedMode?.name || t(DIFFICULTY_NAMES[difficulty])}</b>
          <p>${info.desc}</p>
          ${selectedMode?.offBonds.length ? html`<p class="proto-brief__off" data-testid="proto-off-bonds">${t('本模式未载入的盟约：{names}', { names: selectedMode.offBonds.join('、') })}</p>` : null}
          <div class="proto-brief__more" data-testid="proto-brief-more"><span class="proto-brief__effects">${info.effects.map((effect) => html`<span key=${effect}>${effect}</span>`)}</span><span class="proto-brief__meta"><${DifficultyRounds} info=${info} /></span></div>
        </div>
        ${brief ? html`<div class="proto-fp">${brief}</div>` : null}
      </section>
      <section class="proto-side">
${timedSolo ? html`<label class="proto-unlimited" data-testid="solo-unlimited"><input type="checkbox" checked=${unlimited} disabled=${hostControls['convenience.soloUnlimited'] === false} onChange=${e => { setUnlimited(e.currentTarget.checked); onUnlimited?.(e.currentTarget.checked); }} />${t('不限时')}</label>` : null}
                <div class="proto-list" role="radiogroup" aria-label=${t('模拟难度')}>
          ${ladder ? html`<${LadderList} ladder=${ladder} modeId=${modeId} onMode=${onMode} disabled=${hostControls.difficulty === false} />`
            : allowedDifficulties.map((d) => html`<${ProtoCard} key=${d} roomMode=${roomMode} difficulty=${d} selected=${difficulty === d} onSelect=${onDifficulty}
            matchmaking=${matchmaking} random=${random} variant=${variant} disabled=${hostControls.difficulty === false} />`)}
        </div>
        <div class="proto-foot create-box">
          ${roomMode !== 'solo' ? html`<div class="proto-opts">
            ${roomMode !== 'solo' && CAN_PRIVATE ? html`<label class="proto-private" title=${t('不在公开大厅显示，仅通过房间码或邀请加入')}>
              <input type="checkbox" checked=${privateRoom} disabled=${hostControls.private === false} onChange=${(e) => onPrivate(e.currentTarget.checked)} /><span>${t('私密房间')}</span></label>` : null}
            ${roomMode === 'coop' && CAN_LIST ? html`<${Button} variant="secondary" size="md" icon="search" onClick=${onBrowse}>${t('联机大厅')}<//>` : null}
          </div>` : null}
          <p class="proto-hint">${hint}${Object.values(hostControls).some(allowed => allowed === false) ? html`<br />${t('主机未允许房主修改此项房间配置')}` : null}</p>
          <button type="button" class="proto-start" disabled=${!online || maint?.active || !!busy} onClick=${onCreate}>
            <span class="proto-start__mark" aria-hidden="true"><span class="proto-start__rook"><i>[</i><${Icon} name="rook" /><i>]</i></span><small>STRONGHOLD<br />PROTOCOL</small></span>
            <span class="proto-start__label">${busy === 'create' || busy === 'queue' ? html`<${Spinner} size="sm" />` : null}${label}</span>
            <span class="proto-start__deco" aria-hidden="true"></span>
          </button>
        </div>
      </section>
    </div>
    </div>
    ${busy === 'create' ? html`<${JoinLine} text=${roomMode === 'solo' ? t('正在进入模拟') : t('正在建立同盟')} />` : null}
  </div>`;
}

/**
 * The rows of 请选择模拟难度, top-down as the official list runs them: a laddered solo's 规程等级 n from the highest down
 * to 1, then its modes outside the ladder (极速模拟; the lobby's own 极速模拟 entry passes that row alone); a room mode
 * with one mode per difficulty (规程's co-op) its offered difficulties 终极 → 标准 — 入门协议 (`mode_training_2`, type
 * LOCAL, `inScope` false) is no room mode of this remake and has no row. Each row: `id` (the mode id, or the difficulty),
 * `name`, `color`, `difficulty` (its glyph and battlefield: 极速模拟 keeps its FAST), `code` and `info` (difficultyInfo's
 * shape, modeInfo's for a laddered mode).
 * @param {'solo' | 'coop'} roomMode @param {any[] | null} ladder @param {string[]} difficulties
 */
export function regRows(roomMode, ladder, difficulties) {
  if (ladder) {
    const levels = ladder.filter((m) => DIFFICULTIES.includes(m.difficulty)).sort((a, b) => (b.sortId ?? 0) - (a.sortId ?? 0));
    const side = ladder.filter((m) => !DIFFICULTIES.includes(m.difficulty));
    return [...levels, ...side].map((m) => {
      const info = modeInfo(m.id);
      return { id: m.id, name: info.name, color: info.color, difficulty: typeof m.difficulty === 'string' ? m.difficulty : info.difficulty, code: info.code, info };
    });
  }
  return DIFFICULTIES.filter((d) => difficulties.includes(d)).reverse().map((d) => {
    const info = difficultyInfo(roomMode, d);
    return { id: d, name: t(DIFFICULTY_NAMES[d]), color: DIFFICULTY_COLORS[d], difficulty: d, code: info.code, info };
  });
}

/**
 * Keeps 请选择模拟难度's chosen row in the middle of its list: at once when the dialog opens, smoothly after each choice
 * (at once under 减少动态效果). The list's spacers (css .rp-list::before / ::after) let the first and last rows reach the
 * middle, where the official list holds its 「当前选择」.
 */
function RegListFocus({ at }) {
  const ref = useRef(null);
  const first = useRef(true);
  useLayoutEffect(() => {
    const list = ref.current?.parentElement?.querySelector('.rp-list');
    const row = list?.querySelectorAll('.rp-row')[at];
    if (!list || !row) return;
    const top = row.offsetTop - (list.clientHeight - row.offsetHeight) / 2;
    const still = first.current || !!globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    first.current = false;
    if (typeof list.scrollTo === 'function') list.scrollTo({ top, behavior: still ? 'auto' : 'smooth' });
    else list.scrollTop = top;
  }, [at]);
  return html`<i ref=${ref} class="rp-focus" hidden></i>`;
}

/** The official start plate's check box (drawn after the recording). */
const START_CHECK = html`<svg viewBox="0 0 40 44" aria-hidden="true" focusable="false"><rect x="3" y="3" width="34" height="32" rx="5" fill="none" stroke="currentColor" stroke-width="3.6" />
  <path d="M11 18l7 7 12-13" fill="none" stroke="currentColor" stroke-width="4.2" /><path d="M6 41h28" stroke="currentColor" stroke-width="3" /></svg>`;

/**
 * 请选择模拟难度 — 规程's difficulty picker after the official screen (owner recording 2026-11-30, video 1: 3:01–3:16 solo,
 * 4:44–4:57 co-op), for ProtocolSelect's `official`: the title and its mark at the top right; the battlefield hologram in
 * the selected row's colour at the left (ui/regulationLobby.js RegHolo); a free-scrolling list at the right, one row per
 * mode (its glyph, the crosshair pair and its name in its colour, its code under the name), the selected row a wide
 * banner in its colour with 「当前选择」 beside it and the rows above it — the harder ones — grey, as the recording draws
 * them; the bottom bar: the selected mode's glyph and name, this remake's facts of it (rounds and 隐秘核心, the
 * battlefields, its description and the bonds it leaves out; the official 认证获取效率 / 模拟强度 / 奖杯获取效率 are not
 * numbers of this remake and are left out) and the teal start plate (`confirm_btn_bg` when the local client has it). The
 * project's Modal (focus trap, Esc, focus restored); the rows are a radio group (↑ / ↓ / Home / End choose — the chosen
 * row has the focus when the dialog opens —, Tab reaches the plate). ProtocolSelect's props: `ladder` / `modeId` /
 * `onMode` for a laddered solo, else `difficulties` / `difficulty` / `onDifficulty`; the room's `action` / `hint` /
 * `readOnly`. [ASSUMED: every size and colour, eyeballed from the recording]
 */
export function RegulationProtocol({ roomMode, difficulty, onDifficulty, onClose, onCreate, busy, online, testMode = false, asTest = false, onTest = () => {},
  action = null, hint = null, readOnly = false, difficulties = DIFFICULTIES, loading = false, failed = false, soloTime = null, ladder = null, modeId = null,
  onMode = null, season = null, pickLocked = false, disabled = false, privateRoom = false, onPrivate = null, onBrowse = null }) {
  const rows = regRows(roomMode, ladder, difficulties);
  const selId = ladder ? (rows.some((r) => r.id === modeId) ? modeId : rows[0]?.id ?? null) : difficulty;
  const at = Math.max(0, rows.findIndex((r) => r.id === selId));
  const sel = rows[at] || null;
  const info = sel?.info || difficultyInfo(roomMode, difficulty);
  const glyph = sel?.difficulty || difficulty;
  const color = sel?.color || DIFFICULTY_COLORS[difficulty] || DIFFICULTY_COLORS.FUNNY;
  const pick = (id) => { if (ladder) onMode?.(id); else onDifficulty?.(id); };
  const step = (e, i) => {
    const to = e.key === 'ArrowUp' ? i - 1 : e.key === 'ArrowDown' ? i + 1 : e.key === 'Home' ? 0 : e.key === 'End' ? rows.length - 1 : null;
    if (to == null) return;
    e.preventDefault();
    const next = rows[Math.min(rows.length - 1, Math.max(0, to))];
    if (!next || next.id === rows[i]?.id) return;
    pick(next.id);
    e.currentTarget.parentElement?.querySelector(`.rp-row[data-mode="${next.id}"]`)?.focus();
  };
  const label = action || t('开始模拟');
  const sceneD = DIFFICULTIES.includes(glyph) ? glyph : 'FUNNY';
  const goArt = localAsset(OUTER, 'confirm_btn_bg');
  const off = sel?.info?.offBonds || [];
  return html`<${Modal} open=${true} onClose=${onClose} class="proto proto--reg" veilClass="proto-veil" cover="full">
    <div class="proto__body rp" style=${`--d-color:${color}`} data-difficulty=${glyph} data-mode=${roomMode} data-season=${season} data-look="official"
      data-script=${scriptOf(t('卫戍协议'))} data-testid="reg-picker">
      <div class="rp-bg" aria-hidden="true"><span class="rp-bg__mark">RHODES<br />ISLAND</span></div>
      <header class="proto-top rp-top">
        <${BackPlate} onClick=${onClose} class="proto__back" />
        <div class="rp-title"><h2 class="modal__title">${t('请选择模拟难度')}</h2><${ModeChoiceIcon} /></div>
      </header>
      <div class="rp-main">
        <section class="rp-stage" aria-hidden="true">
          <div key=${`${glyph}:${color}`} class="rp-stage__pic"><${RegHolo} difficulty=${glyph}
            fallbackArt=${uiUrl(data.get('assets'), `modeChoice/${PROTOCOL_ART[sceneD]}_rhodes_island`)} /></div>
        </section>
        <section class="rp-side">
          ${failed ? html`<p class="proto-list__wait rp-wait is-failed" data-testid="proto-failed"><${Icon} name="warn" />${t('版本数据校验失败')}
              <${Button} size="sm" variant="secondary" data-testid="proto-retry" onClick=${retryContentSet}>${t('重试')}<//></p>`
            : loading ? html`<p class="proto-list__wait rp-wait" data-testid="proto-loading"><${Spinner} size="sm" />${t('正在载入版本数据…')}</p>` : null}
          <div class="rp-list" role="radiogroup" aria-label=${t('模拟难度')} aria-busy=${loading ? 'true' : 'false'} data-testid="proto-list">
            ${rows.map((r, i) => html`<button key=${r.id} type="button" role="radio" class=${`rp-row${i === at ? ' is-on' : ''}${i < at ? ' is-above' : ''}`}
                style=${`--d-color:${r.color}`} data-mode=${r.id} data-difficulty=${r.difficulty} aria-checked=${i === at ? 'true' : 'false'}
                tabIndex=${i === at ? 0 : -1} disabled=${readOnly || pickLocked || loading} data-autofocus=${i === at ? '' : undefined}
                title=${r.code ? `${r.name} · ${r.code}` : r.name} onClick=${() => pick(r.id)} onKeyDown=${(e) => step(e, i)}>
              ${i === at ? html`<span class="rp-row__tag" aria-hidden="true">${t('当前选择')}</span>` : null}
              <span class="rp-row__icon"><${RegModeGlyph} kind=${r.difficulty} /></span>
              <${RegCrosshair} />
              <span class="rp-row__text"><span class="rp-row__name">${r.name}</span>${r.code ? html`<span class="rp-row__code num">${r.code}</span>` : null}</span>
            </button>`)}
          </div>
          <${RegListFocus} at=${at} />
        </section>
      </div>
      <footer class="rp-bar">
        <div class="rp-bar__mode">
          <span class="rp-bar__icon"><${RegModeGlyph} kind=${glyph} /></span>
          <b class="rp-bar__name">${sel ? sel.name : t(DIFFICULTY_NAMES[difficulty] || DIFFICULTY_NAMES.FUNNY)}</b>
        </div>
        <div class="rp-bar__info" data-testid="proto-brief-more">
          <div class="rp-bar__facts">
            <span class="rp-fact"><b class="rp-fact__num num">${info.rounds}</b><span class="rp-fact__k">${tc('rounds', '回合')}${info.hidden ? html`<em>${t('+ 隐秘核心')}</em>` : null}</span></span>
            ${info.stageNote ? html`<span class="rp-fact rp-fact--stage"><${Icon} name="rook" /><span class="rp-fact__k">${info.stageNote}</span></span>` : null}
          </div>
          ${info.desc ? html`<p class="rp-bar__desc">${info.desc}</p>` : null}
          ${off.length ? html`<p class="rp-bar__off" data-testid="proto-off-bonds" title=${t('本模式未载入的盟约：{names}', { names: off.join('、') })}>${t('本模式未载入的盟约：{names}', { names: off.join('、') })}</p>` : null}
        </div>
        ${readOnly ? html`<p class="proto-hint proto-hint--ro rp-bar__ro"><${Icon} name="info" />${hint || t('由创建者选择')}</p>` : html`<div class="rp-bar__go">
          ${soloTime ? html`<label class="create-box__test rp-bar__opt" data-testid="solo-unlimited">
            <input type="checkbox" role="switch" checked=${soloTime.on} disabled=${soloTime.locked} onChange=${(e) => soloTime.onToggle(e.target.checked)} />
            <span>${t('不限时')}</span>
          </label>` : null}
          ${testMode ? html`<label class="create-box__test rp-bar__opt" data-testid="create-test" title=${t('不计入战绩。房间会标明「测试」，只有房主能使用测试指令。')}>
            <input type="checkbox" checked=${asTest} onChange=${(e) => onTest(e.target.checked)} />
            <span>${t('测试房间')}</span>
          </label>` : null}
          ${onPrivate ? html`<label class="proto-private"><input type="checkbox" checked=${privateRoom} onChange=${e => onPrivate(e.currentTarget.checked)} />${t('私密房间')}</label>` : null}
          ${onBrowse ? html`<${Button} variant="secondary" size="sm" onClick=${onBrowse}>${t('联机大厅')}<//>` : null}
          <p class="proto-hint rp-bar__note">${online ? (hint ?? '') : html`<${Spinner} size="sm" label="CONNECTING" /> ${t('正在连接服务器…')}`}</p>
          <button type="button" class="proto-start rp-start" disabled=${!online || !!busy || loading || failed || disabled || !sel} aria-busy=${busy === 'create' ? 'true' : 'false'}
              onClick=${onCreate} style=${goArt ? `--rp-go-art:url("${goArt}")` : undefined}>
            <span class="rp-start__check">${busy === 'create' ? html`<${Spinner} size="sm" />` : START_CHECK}</span>
            <span class="rp-start__label">${label}</span>
          </button>
        </div>`}
      </footer>
    </div>
  <//>`;
}

/**
 * 选择同盟方式: the radar at the left (ui/matchFlow.js), 创建同盟 (choose a difficulty before a room is created) and 加入同盟 (the
 * key field, 观战, recent keys) at the right, 搜寻队友 (the shared alliance directory) between them, 入门协议 (玩法说明)
 * at the bottom left. Esc or ‹ returns to the hub.
 */
export function AllianceSelect({ customCode, onCustomCode, customCodeOk, onClose, code, onCode, codeOk, recent, online, maint, busy, onCreate, onJoin, onSpectate, onSearch, focusDirectory, difficulty, lanNote }) {
  const [leaving, leave] = useLeave(onClose);
  const pageRef = useRef(null);
  const directoryButton = useRef(null);
  useDialogFocus(true, pageRef, leave, { cover: 'full' });
  useLayoutEffect(() => {
    if (!focusDirectory) return undefined;
    // Wait for the directory's focus trap to finish restoring its now-unmounted trigger.
    const frame = requestAnimationFrame(() => directoryButton.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, [focusDirectory]);
  useEffect(() => {
    document.body.classList.add('hub-dialog-open');
    return () => { document.body.classList.remove('hub-dialog-open'); };
  }, []);
  const joining = busy === 'create' ? t('正在建立同盟') : busy === 'join' ? t('正在加入同盟') : busy === 'spectate' ? t('正在进入观战') : null;
  return html`<div ref=${pageRef} class=${`proto ally${leaving ? ' is-leaving' : ''}`} role="dialog" aria-modal="true" aria-label=${t('选择同盟方式')} tabindex="-1">
    <div class="proto__bg ally__bg" aria-hidden="true"></div>
    <header class="proto-top">
      <button type="button" class="proto-back" onClick=${leave} title=${t('返回大厅 (Esc)')} aria-label=${t('返回大厅')}>
        <${Icon} name="chevronLeft" /><span class="proto-back__home"><${Icon} name="rook" /></span>
      </button>
      <div class="proto-title"><h2>${t('选择同盟方式')}</h2><span class="proto-title__mode ally__mode">${t('同盟模拟')}<i>ALLIANCE SIMULATION</i></span></div>
    </header>
    <div class="proto-body ally-body">
      <section class="ally-stage"><${RadarScene} />
        <button type="button" class="ally-guide" onClick=${() => openGuide(0)}><span class="ally-guide__icon"><${Icon} name="book" /></span>${t('入门协议')}</button>
      </section>
      <section class="ally-side">
        <div class="ally-create">
          <${TextField} label=${t('自定义同盟密钥（可选）')} icon="key" name="custom-room-code"
            value=${customCode} placeholder=${t('留空自动生成')}
            hint=${t('同盟密钥为 {ROOM_CODE_LEN} 位字母或数字', { ROOM_CODE_LEN })}
            invalid=${!!customCode && !customCodeOk} disabled=${!!busy}
            transform=${(v) => v.trim().toUpperCase()} onInput=${onCustomCode} onEnter=${onCreate} />
        <button type="button" class="ally-card ally-card--create" data-testid="create-alliance" disabled=${!customCodeOk || !online || maint?.active || busy === 'create'} onClick=${onCreate}>
          <span class="ally-card__art"><${CreateArt} /></span>
          <span class="ally-card__bar"><span class="ally-card__icon"><${Icon} name="plus" /></span>${maint?.active ? t('维护中 · 暂停开局') : t('创建同盟')}
            ${busy === 'create' ? html`<${Spinner} size="sm" />` : html`<small>${t('难度：{name}（可在同盟内更改）', { name: t(DIFFICULTY_NAMES[difficulty]) })}</small>`}</span>
        </button>
        </div>
        ${onSearch ? html`<div class="ally-links">
          <button ref=${directoryButton} type="button" class="ally-pill" data-testid="public-room-lobby"
            title=${CAN_LIST ? t('浏览公开房间，加入或观战') : undefined} onClick=${onSearch}>
            <${Icon} name="search" />${CAN_LIST ? t('联机大厅') : t('搜寻队友')}
          </button>
        </div>` : null}
        ${lanNote ? html`<p class="t-dim" role="status">${lanNote}</p>` : null}
        <div class="ally-card ally-card--join">
          <span class="ally-card__art"><${JoinArt} /></span>
          <label class="ally-key"><${Icon} name="search" />
            <input type="text" value=${code} placeholder=${t('输入同盟密钥')} maxlength="64" autocomplete="off" spellcheck="false"
              onInput=${(e) => onCode(e.currentTarget.value)} onKeyDown=${(e) => { if (e.key === 'Enter' && !e.isComposing) onJoin(); }} />
            ${codeOk ? html`<button type="button" class="ally-key__spec" disabled=${!online || busy === 'spectate'} onClick=${onSpectate}
              title=${t('以观战者身份进入：不占博士席位，只能观看，模拟进行中也可进入')}><${Icon} name="eye" />${t('观战')}</button>` : null}
          </label>
          ${recent.length ? html`<span class="ally-recent">${recent.map((c) => html`<button key=${c} type="button" class="code-chip num" title=${t('填入密钥（不会直接加入）')} onClick=${() => onCode(c)}>${c}</button>`)}</span>` : null}
          <button type="button" class="ally-card__bar ally-card__bar--join" disabled=${!codeOk || !online || busy === 'join'} onClick=${() => onJoin()}>
            <span class="ally-card__icon"><${Icon} name="users" /></span>${t('加入同盟')}${busy === 'join' ? html`<${Spinner} size="sm" />` : null}
          </button>
        </div>
      </section>
    </div>
    ${joining ? html`<${JoinLine} text=${joining} />` : null}
  </div>`;
}

export function MatchmakingModal({ open, onClose, onJoin, onSpectate, directory, online, busy, maint, mm, onQueue, onCancel }) {
  const { data: result, loading, error, refresh: fetchRooms } = directory;
  const data = result || {};
  const selectedVersion = useStore(lobbyVersion);
  const versions = useStore(s => s.versions);
  const queueVersions = useStore(s => s.matchmakingVersions);
  const features = useStore(s => s.matchmakingFeatures);
  const [version, setVersion] = useState('any');
  const savedDifficulty = () => loadPref('lobby.matchDifficulty', null) === 'any' ? 'any' : preferredDifficulty('coop');
  const [difficulty, setDifficulty] = useState(savedDifficulty);
  const searching = mm?.status === 'searching';
  useEffect(() => { if (open && !searching) setDifficulty(savedDifficulty()); }, [open, searching]);
  const [, tick] = useState(0);
  useEffect(() => { if (!open || !searching) return undefined; const id = setInterval(() => tick(n => n + 1), 1000); return () => clearInterval(id); }, [open, searching]);
  const elapsed = Math.max(0, Math.floor((net.serverNow() - (mm?.startedAt ?? net.serverNow())) / 1000));
  const time = String(Math.floor(elapsed / 60)).padStart(2, '0') + ':' + String(elapsed % 60).padStart(2, '0');
  const shownVersion = searching ? (mm.anyVersion ? 'any' : mm.version) : version;
  const shownDifficulty = searching ? (mm.anyDifficulty ? 'any' : mm.difficulty) : difficulty;
  const allowed = queueVersions ? version === 'any' ? DIFFICULTIES.filter(d => Object.values(queueVersions).some(list => list.includes(d))) : queueVersions[version] || []
    : version === 'any' ? DIFFICULTIES : offeredDifficulties(getConfig(), 'coop');
  const compatible = (version !== 'any' || features?.anyVersion === true) && (difficulty !== 'any' || features?.anyDifficulty === true);
  const supported = compatible && (difficulty === 'any' ? allowed.length > 0 : allowed.includes(difficulty));
  const rooms = (data.rooms || []).filter(room => (shownVersion === 'any' || room.version === shownVersion) && (shownDifficulty === 'any' || room.difficulty === shownDifficulty));
  const boxRef = useRef(null);
  useDialogFocus(open, boxRef, onClose);
  useEffect(() => {
    if (!open) return undefined;
    document.body.classList.add('hub-dialog-open');
    return () => document.body.classList.remove('hub-dialog-open');
  }, [open]);

  if (!open) return null;

  return html`<div class="modal mm-modal" role="presentation"
      onMouseDown=${(e) => { if (e.target === e.currentTarget && onClose) onClose(); }}>
    <div ref=${boxRef} class="modal__box mm-modal__box brackets" role="dialog" aria-modal="true" aria-label=${t('联机大厅')} tabindex="-1">
      <div class="modal__stripe" aria-hidden="true"></div>
      <header class="modal__head mm-modal__head">
        <div class="mm-modal__title-row">
          <h2 class="modal__title mm-modal__title">${t('联机大厅')}</h2>
          <button type="button" class="mm-modal__close" onClick=${onClose} aria-label=${t('关闭')}>
            <${Icon} name="close" />
          </button>
        </div>
      </header>

      <div class="mm-modal__body">
        <div class="mm-search-bar">
          <label class="mm-filter"><span>${t('版本')}</span><select data-testid="match-version" value=${shownVersion} disabled=${searching || !!busy} onChange=${e => { const id = e.currentTarget.value; setVersion(id); if (id !== 'any') setLobbyVersion(id); }}>
            <option value="any">${t('不限版本')}</option>
            ${(versions || [{ id: selectedVersion }]).filter(v => !v.roomModes || v.roomModes.includes('coop')).map(v => html`<option key=${v.id} value=${v.id}>${versionLabel(v.id)}</option>`)}
          </select></label>
          <label class="mm-filter"><span>${t('难度')}</span><select data-testid="match-difficulty" value=${shownDifficulty} disabled=${searching || !!busy} onChange=${e => { const d = e.currentTarget.value; setDifficulty(d); savePref('lobby.matchDifficulty', d); if (d !== 'any') savePref('lobby.difficulty', d); }}>
            <option value="any">${t('不限难度')}</option>
            ${DIFFICULTIES.map(d => html`<option key=${d} value=${d} disabled=${!allowed.includes(d)}>${t(DIFFICULTY_NAMES[d])}</option>`)}
          </select></label>
          ${CAN_QUEUE ? searching ? html`<div class="mm-search-state"><span role="status">${t('搜寻中')} · <span class="num">${time}</span></span>
            <${Button} variant="secondary" class="mm-cancel" size="md" disabled=${!online || !!busy} loading=${busy === 'cancel'} onClick=${onCancel}>${t('取消')}<//></div>`
            : html`<${Button} variant="primary" class="mm-search" size="md" icon="search" loading=${busy === 'queue'} disabled=${!online || !!busy || maint?.active || !supported}
              onClick=${() => onQueue({ version: version === 'any' ? selectedVersion : version, anyVersion: version === 'any', difficulty: difficulty === 'any' ? preferredDifficulty('coop') : difficulty, anyDifficulty: difficulty === 'any' })}>${t('搜寻队友')}<//>` : null}
        </div>
        <p class="mm-search-note">${features && !compatible ? t('服务器匹配功能尚未更新，请重启测试服务并刷新页面') : t('版本与难度可分别不限；指定条件始终保留，入房后采用房间设置。')}</p>

        ${!online ? html`<p role="status">${t('连接中断，请稍候重试')}</p>` : error ? html`<p role="status">${t('房间列表加载失败，请刷新重试；已有列表保留。')}</p>` : null}
        <div class="mm-room-list" aria-busy=${loading}>
          ${rooms.length > 0
            ? rooms.map((r) => html`<div key=${r.code} class="mm-room-card" data-room-code=${r.code}>
                <div class="mm-room-code num">${r.code}${r.nodeName ? html`<small style="display:block;font-size:11px">${r.nodeName}</small>` : null}</div>
                <div class="mm-room-info">
                  <div class="mm-room-name">${r.hostName || t('同盟 #{code}', { code: r.code })}</div>
                  <div class="mm-room-meta">
                    <span class="mm-room-diff" style=${`--d-color:${DIFFICULTY_COLORS[r.difficulty] || 'var(--mint)'}`}>
                      <${DifficultyIcon} difficulty=${r.difficulty} class="diff-glyph" />
                      <span>${DIFFICULTY_NAMES[r.difficulty] ? t(DIFFICULTY_NAMES[r.difficulty]) : r.difficulty}</span>
                    </span>
                    ${r.random ? html`<span class="mm-room-rm">${t('无限火力 · 1.1 ·')} ${r.variant === 'endurance' ? t('持久鏖战') : r.variant === 'marathon' ? t('最长时赛') : t('快速突袭')}</span>` : null}
                    <span class="mm-room-players">
                      <${Icon} name="users" />
                      <span class="num">${directoryRoomFacts(r).occupied} / ${directoryRoomFacts(r).capacity}</span>
                    </span>
                    <span class=${`mm-room-status ${r.inMatch ? 'is-in-match' : 'is-waiting'}`}>
                      ${r.inMatch ? t('进行中') : directoryRoomFacts(r).joinable ? t('等待中') : t('已满员')}
                    </span>
                    <span>${versionLabel(r.version)}</span>
                    ${r.modded ? html`<span>${t('玩法插件')}</span>` : null}
                    <span>${t('观战 {n}/{max}', { n: r.spectators || 0, max: r.spectatorLimit ?? MAX_SPECTATORS })}</span>
                  </div>
                </div>
                <div class="mm-room-actions">
                  <${Button}
                    variant="primary"
                    size="md"
                    icon="users"
                    class=${`mm-btn-join ${r.inMatch ? 'is-disabled-match' : ''}`}
                    disabled=${!online || !!busy || !directoryRoomFacts(r).joinable}
                    onClick=${() => { onClose(); onJoin(r.code,r.node); }}>
                    ${t('加入')}
                  <//>
                  <${Button}
                    variant="secondary"
                    size="md"
                    icon="eye"
                    class="mm-btn-spectate"
                    disabled=${!online || !!busy || !directoryRoomFacts(r).watchable}
                    onClick=${() => { onClose(); onSpectate(r.code,r.node); }}>
                    ${t('观战')}
                  <//>
                </div>
              </div>`)
            : html`<div class="mm-room-empty">
                <${Icon} name="search" />
                <span>${loading && !result ? t('正在加载公开房间…') : !error && online ? t('暂无符合条件的公开同盟，可搜寻队友或调整筛选') : t('请连接服务器后刷新房间列表')}</span>
              </div>`
          }
        </div>

        <footer class="mm-modal__foot">
          <div class="mm-foot-text">${t('在线博士')} <span class="num">${data.online ?? '—'}</span> · ${t('同盟房间')} <span class="num">${data.roomsCount ?? 0}</span> · ${t('进行中对局')} <span class="num">${data.matchesCount ?? 0}</span> · ${t('每 4 秒自动刷新')}</div>
          <button type="button" class="mm-refresh-btn" onClick=${fetchRooms} disabled=${loading || !online}><${Icon} name="refresh" class=${loading ? 'is-spinning' : ''} /><span>${t('刷新')}</span></button>
        </footer>
      </div>
    </div>
  </div>`;
}

// package: features follow the target server's message list (shared/protocol.js C2S)
const HAS = (type) => !!SERVER_C2S && Object.hasOwn(SERVER_C2S, type);
const CAN_QUEUE = HAS('match.queue'), CAN_FIREPOWER = HAS('room.setRandom'), CAN_PRIVATE = HAS('room.setPrivate'), CAN_LIST = HAS('room.list');

/** Lobby screen component. */
export function LobbyScreen() {
  const selectedVersion = useStore(lobbyVersion);
  const matchmakingCounts = useStore(s => s.matchmakingCounts?.[selectedVersion]);
  const me = useStore((s) => s.me, shallowEqual);
  const conn = useStore((s) => s.connection, shallowEqual);
  useData('config', 'assets', 'local');
  const [ladderMode, setLadderMode] = useState(() => loadPref('lobby.ladderMode', null));
  const season = seasonOf(selectedVersion);
  const [soloUnlimited, setSoloUnlimited] = useState(true);
  const [simulation, setSimulation] = useState(lobbySimulationPreference);
  const [difficulty, setDifficulty] = useState(() => preferredDifficulty(lobbySimulationPreference()));
  const [fpVariant, setFpVariant] = useState(firepowerVariantPreference);
  const roomMode = simulation === 'solo' ? 'solo' : 'coop';
  const randomMode = simulation === 'firepower';
  useEffect(() => { const allowed = offeredDifficulties(getConfig(), roomMode); if (allowed.length && !allowed.includes(difficulty)) setDifficulty(fallbackDifficulty(allowed, difficulty)); }, [selectedVersion, data.get('config'), roomMode, difficulty]);
  const variant = randomMode ? fpVariant : 'blitz';
  const [code, setCode] = useState('');
  const [customCode, setCustomCode] = useState('');
  const customCodeOk = !customCode || CODE_RE.test(customCode);
  const [privateRoom, setPrivateRoom] = useState(false);
  const roomCreation = useStore(state => state.roomCreation);
  useEffect(() => {
    if (!roomCreation?.defaults) return;
    const defaults = roomCreation.defaults;
    setDifficulty(defaults.difficulty);
    setPrivateRoom(defaults.private === true);
    setSoloUnlimited(defaults['convenience.soloUnlimited'] !== false);
    const state = store.get();
    store.set({ lobbyVersion: state.versions?.some(version => version.id === defaults.version) ? defaults.version : serverDefaultVersion(state) });
  }, [roomCreation]);
  const [asTest, setAsTest] = useState(false);
  const testMode = useStore((s) => s.testMode === true);

  const [busy, setBusy] = useState(null);
  const [recent] = useState(recentRooms);
  const marks = loadPref('recentTestRooms', []);
  const [sweepOpen, setSweepOpen] = useState(false);
  const [dbOpen, setDbOpen] = useState(false);
  const [simKind, setSimKind] = useState(() => loadPref(SIM_KIND_PREF, 'coop') === 'solo' ? 'solo' : 'coop');
  const [regIntent, setRegIntent] = useState(null);
  const classicUi = useSettings().classicUi === true;
  const official = season === REGULATION && !classicUi;
  const extras = !classicUi;
  const shortScreen = useMediaQuery(SHORT_SCREEN_QUERY);
  useEffect(() => { if (!extras) setDbOpen(false); }, [extras]);
  const alive = useRef(true);
  const inFlight = useRef(false); // synchronous guard against double clicks (state updates are async)
  useEffect(() => () => { alive.current = false; }, []);

  const resourcesReady = useStore((s) => !s.session.preloadRequired || s.session.preloadReady);
  const online = conn.status === 'online' && resourcesReady;
  const codeOk = CODE_RE.test(code);
  const mm = useStore((s) => s.matchmaking, shallowEqual);
  const maint = useStore((s) => s.maintenance, shallowEqual);
  const [modalOpen, setModalOpen] = useState(() => new URLSearchParams(location.search).has('modal'));
  const directoryReturn = useRef(false);
  const focusDirectory = useRef(false);
  const directory = useRoomDirectory(online, modalOpen ? 4000 : 10000);
  const bg = useHubBackdrop();
  const [bgOpen, setBgOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [personalToolsOpen, setPersonalToolsOpen] = useState(false);
  // The Android shell can ask the local network who hosts a key, so a guest never types an address: the code is enough.
  const nativeShell = globalThis.AndroidNative?.isNativeApp?.() ? globalThis.AndroidNative : null;
  const [lanRoom, setLanRoom] = useState(null);
  const [lanNote, setLanNote] = useState('');
  useEffect(() => {
    if (!nativeShell || roomMode !== 'coop' || !codeOk) { setLanRoom(null); return undefined; }
    let cancelled = false;
    setLanRoom(null);
    setLanNote(t('正在局域网中查找该房间…'));
    globalThis.__onRoomFound = (list) => {
      if (cancelled) return;
      const host = (list || []).find((h) => !h.self);
      if (host) { setLanRoom(host); setLanNote(t('已找到房主 {ip}（{1} 人在房）· 点「加入同盟」进入', { ip: host.ip, 1: host.humans || 0 })); }
      else setLanNote(t('局域网里没有这个房间：确认房主已创建同盟模拟房间，且两台设备在同一网络'));
    };
    nativeShell.findRoom(code);
    return () => { cancelled = true; delete globalThis.__onRoomFound; };
  }, [code, roomMode]);
  const isSearching = mm?.status === 'searching';
  const [, queueTick] = useState(0);
  useEffect(() => { if (!isSearching) return undefined; const id = setInterval(() => queueTick(n => n + 1), 1000); return () => clearInterval(id); }, [isSearching]);
  const queueElapsed = Math.max(0, Math.floor((net.serverNow() - (mm?.startedAt || net.serverNow())) / 1000));
  const preview = useStore((s) => s, Object.is, lobbyPreview);
  const previewCs = (!preview.version || preview.version === selectedVersion) && preview.content?.vanilla === false ? preview.content.cs : null;
  const previewFailed = preview.status === 'failed' && (!preview.version || preview.version === selectedVersion);
  const activeState = useStore((c) => (selectedVersion !== DEFAULT_VERSION
    ? versionContentStatus(c, selectedVersion, previewCs)
    : (previewCs ? (c.kind === 'plugins' && c.cs === previewCs ? c.status : 'loading') : 'ready')), Object.is, contentSet);
  const versionFailed = activeState === 'failed' || (previewFailed && !previewCs);
  const versionLoading = !versionFailed && activeState !== 'ready';
  const soloLadder = roomMode === 'solo' && !randomMode && !versionLoading && !versionFailed ? ladderModes(getConfig(), 'solo') : null;
  const ladder = official && regIntent && soloLadder
    ? soloLadder.filter(mode => DIFFICULTIES.includes(mode.difficulty) === (regIntent === 'solo')) : soloLadder;
  const shownMode = ladder ? ladderPick(ladder, ladderMode, difficulty) : null;

  const pickLadderMode = (id) => { if (roomCreation?.hostControls?.difficulty === false || regIntent === 'fast') return; setLadderMode(id); savePref('lobby.ladderMode', id); };
  const pickMode = (m) => {
    if (!MODE_CARDS.some((c) => c.id === m)) return;
    // Normal modes share their difficulty; firepower remembers its own explicitly chosen difficulty.
    if ((m === 'firepower') !== randomMode) setDifficulty(preferredDifficulty(m));
    setSimulation(m);
    savePref('lobby.simulation', m);
    savePref('lobby.mode', m === 'solo' ? 'solo' : 'coop');
    savePref('lobby.random', m === 'firepower');
  };
  const pickDifficulty = (d) => {
    if (roomCreation?.hostControls?.difficulty === false) return;
    setDifficulty(d);
    savePref(randomMode ? 'lobby.firepowerDifficulty' : 'lobby.difficulty', d);
  };

  const run = async (kind, fn) => {
    if (inFlight.current) return;
    if (!online) { toast(t('尚未连接到服务器，请稍候'), 'warn'); return; }
    inFlight.current = true;
    setBusy(kind);
    try { return await fn(); } catch (err) { toastError(err); return false; } finally {
      inFlight.current = false;
      if (alive.current) setBusy(null);
    }
  };
  const pickVariant = (v) => {
    setFpVariant(v);
    savePref('lobby.firepowerVariant', v);
  };

  const create = () => {
    if (roomMode === 'coop' && !customCodeOk) {
      toast(t('同盟密钥为 {ROOM_CODE_LEN} 位字母或数字', { ROOM_CODE_LEN }), 'warn');
      return;
    }
    if (previewCs && versionFailed) { retryContentSet(); return false; }
    if (previewCs && versionLoading) return false;
    const lobbyRoomPlugins = activeLobbyPlugins(selectedVersion);
    const aiPicksLast = loadPref('lobby.aiPicksLast', null);
    return run('create', () => net.request('room.create', {
      ...(lobbyRoomPlugins !== undefined ? { plugins: lobbyRoomPlugins } : {}),
      mode: roomMode, difficulty, ...(roomMode === 'solo' && shownMode ? { modeId: shownMode } : {}), ...(Array.isArray(store.get().versions) ? { version: selectedVersion } : {}), ...(roomMode === 'solo' ? { soloUnlimited } : {}), ...(testMode && asTest ? { test: true } : {}),
      ...(roomMode === 'coop' && customCode ? { code: customCode } : {}),
      ...(roomMode === 'coop' && typeof aiPicksLast === 'boolean' ? { aiPicksLast } : {}),
      ...(CAN_FIREPOWER ? { random: randomMode, ...(randomMode ? { variant } : {}) } : {}),
      ...(CAN_PRIVATE ? { private: roomMode !== 'solo' && privateRoom } : {}),
    }));
  };
  const createCoop = async () => {
    const result = await create();
    // A key collision or connection error must return to key setup, not strand the host on the difficulty scene.
    if (result === false) closeProtocol();
  };
  const openCoopCreate = () => {
    if (!customCodeOk) {
      toast(t('同盟密钥为 {ROOM_CODE_LEN} 位字母或数字', { ROOM_CODE_LEN }), 'warn');
      return;
    }
    prepareCreation();
    focusDirectory.current = false;
    setSheetChained(true); setAllyOpen(false); setSheetOpen(true);
  };
  const closeProtocol = () => {
    const returnToAlliance = sheetChained && roomMode === 'coop';
    setSheetOpen(false); setSheetChained(false);
    if (returnToAlliance) setAllyOpen(true);
  };
  const queueMatch = criteria => run('queue', async () => {
    try { return await net.request('match.queue', { mode: 'coop', ...criteria, fillBots: false }); } catch (err) {
      if (err?.code === ERR.VERSION_UNSUPPORTED || err?.code === ERR.MATCH_UNSUPPORTED) {
        toast(t('服务器没有可用的版本与难度组合，请调整筛选后重试'), 'warn');
        return false;
      }
      throw err;
    }
  });
  const cancelMatch = () => run('cancel', () => net.request('match.cancel'));
  const join = (c = code, federationNode) => {
    // `onClick=${join}` hands the click EVENT as the first argument, and a default parameter only applies to
    // `undefined` — codeArg keeps an event target out of the key and falls back to the input field
    const k = codeArg(c, code);
    if (!CODE_RE.test(k)) { toast(t('同盟密钥为 {ROOM_CODE_LEN} 位字母或数字', { ROOM_CODE_LEN }), 'warn'); return; }
    // A room found on another phone is a different origin: hand the WebView over to it instead of asking the
    // server we are on, which by definition does not have that room.
    if (nativeShell && lanRoom && k === code) {
      nativeShell.connectToHost(lanRoom.ip, k);
      setLanNote(t('正在进入 {ip} 的房间…', { ip: lanRoom.ip }));
      return;
    }
    run('join', () => joinKnown('room.join', k));

  };
  // a spectator seat: no player seat taken, nothing to do but watch (also a match already running)
  const spectate = (c = code, federationNode) => {
    // same guard as join: `onClick=${spectate}` passes the click event, not a code
    const k = codeArg(c, code);
    if (!k) { toast(t('同盟密钥为 {ROOM_CODE_LEN} 位字母或数字', { ROOM_CODE_LEN }), 'warn'); return; }
    const playerId = store.get().me?.playerId;
    const stillInLobby = () => {
      const state = store.get();
      return alive.current && !state.room && state.session.entered && state.connection.status === 'online' &&
        state.me?.playerId === playerId;
    };
    run('spectate', () => requestSpectatorSeat(k, stillInLobby).catch((err) => {
      // Clearer than the bare ERR_TEXT: the usual cause is a code that is not the host's (a remembered one from an
      // earlier room, or another machine's) — the server can only answer "no such room".
      if (err?.code === ERR.ROOM_NOT_FOUND) {
        toast(t('没有找到密钥 {k} 对应的同盟：请和房主核对密钥（同盟结束后密钥即失效）', { k }), 'warn');
        return;
      }
      if (err?.code === ERR.ALREADY) {
        toast(t('你已经是该同盟的博士：先离开同盟，才能以观战身份进入'), 'warn');
        return;
      }
      throw err;
    }));
  };
  const backToTitle = () => {
    identity.setEntered(false);
    store.set((s) => ({ session: { ...s.session, entered: false } }));
  };
  // hub dialogs: the start sheet of a picked mode, 密钥加入 (opened by an invite code in the URL too)
  const [sheetOpen, setSheetOpen] = useState(false);
  const modeTrigger = useRef(null);
  const previousSheet = useRef(false);
  useLayoutEffect(() => {
    if (previousSheet.current && !sheetOpen) document.querySelector(modeTrigger.current || '.hub-entry')?.focus();
    previousSheet.current = sheetOpen;
  }, [sheetOpen]);
  const [allyOpen, setAllyOpen] = useState(false);            // 选择同盟方式
  const [sheetChained, setSheetChained] = useState(false);    // opened from 选择同盟方式: no darkening of the hub between
  const [achOpen, setAchOpen] = useState(false);              // 成就统计 (ui/achievements.js)
  // 同盟模拟 → 选择同盟方式; 独立模拟 / 无限火力 → 选择模拟协议
  const prepareCreation = () => {
    if (roomCreation?.hostControls?.version === false) {
      const state = store.get(), preferred = roomCreation.defaults.version;
      store.set({ lobbyVersion: state.versions?.some(version => version.id === preferred) ? preferred : serverDefaultVersion(state) });
    }
    if (roomCreation?.hostControls?.difficulty === false) setDifficulty(roomCreation.defaults.difficulty);
  };
  const openMode = (mode, intent = null) => {
    setRegIntent(intent);
    modeTrigger.current = official && mode !== 'firepower'
      ? `.reg-slabs [data-slab="${intent || 'ally'}"]`
      : mode === 'solo' ? '.hub-entries__row .hub-entry-wrap:first-child .hub-entry' : '.hub-entries__row .hub-entry-wrap:nth-child(2) .hub-entry';
    pickMode(mode);
    prepareCreation();
    focusDirectory.current = false;
    setSheetChained(false);
    if (mode === 'coop') setAllyOpen(true);
    else setSheetOpen(true);
  };
  const openSearch = () => {
    directoryReturn.current = allyOpen;
    setSheetOpen(false);
    setSheetChained(false);
    setAllyOpen(false);
    setModalOpen(true);
  };
  const closeSearch = () => {
    if (directoryReturn.current && !isSearching) {
      focusDirectory.current = true;
      setAllyOpen(true);
    }
    directoryReturn.current = false;
    setModalOpen(false);
  };
  const modeCard = MODE_CARDS.find((c) => c.id === simulation) || MODE_CARDS[0];

  if (sheetOpen && official && !randomMode) return html`<${ProtocolSelect} official=${true} roomMode=${roomMode} difficulty=${difficulty} ladder=${ladder} modeId=${shownMode}
    onMode=${pickLadderMode} onDifficulty=${pickDifficulty} onClose=${closeProtocol} online=${online} busy=${busy} loading=${versionLoading} failed=${versionFailed}
    difficulties=${offeredDifficulties(getConfig(), roomMode)} season=${season} testMode=${testMode} asTest=${asTest} onTest=${setAsTest}
    pickLocked=${roomCreation?.hostControls?.difficulty === false} disabled=${!!maint?.active}
    onCreate=${sheetChained && roomMode === 'coop' ? createCoop : create}
    soloTime=${roomMode === 'solo' && soloTimedOf(getConfig(), selectedVersion) === true ? { on: soloUnlimited, locked: roomCreation?.hostControls?.['convenience.soloUnlimited'] === false, onToggle: setSoloUnlimited } : null}
    privateRoom=${privateRoom} onPrivate=${roomMode === 'coop' && CAN_PRIVATE ? setPrivateRoom : null} onBrowse=${roomMode === 'coop' && CAN_LIST ? openSearch : null}
    action=${roomMode === 'coop' ? t('创建同盟') : null} />`;
  if (sheetOpen) return html`<${ProtocolSelect} card=${modeCard} roomMode=${roomMode} random=${randomMode} variant=${variant} difficulty=${difficulty}
      onUnlimited=${setSoloUnlimited} soloUnlimited=${soloUnlimited} hostControls=${roomCreation?.hostControls} onDifficulty=${pickDifficulty} onClose=${closeProtocol} matchmaking=${matchmakingCounts}
      brief=${randomMode ? html`<${FirepowerBrief} variant=${fpVariant} onVariant=${pickVariant} />` : null}
      privateRoom=${privateRoom} onPrivate=${setPrivateRoom} online=${online} maint=${maint} busy=${busy} isSearching=${isSearching}
      onCreate=${sheetChained && roomMode === 'coop' ? createCoop : create} onBrowse=${openSearch} chained=${sheetChained} ladder=${ladder} modeId=${shownMode} onMode=${pickLadderMode} season=${season} />`;
  return html`<div class="screen lobby-screen lobby-hub" data-hub-theme=${backdropTheme(bg)} data-season=${season} data-extras=${extras ? '1' : undefined}>
    <${HubBackdrop} bg=${bg} season=${season} />
    <header class="topbar hub-topbar">
      <div class="topbar__left">
        <${Button} variant="ghost" size="sm" icon="chevronLeft" onClick=${backToTitle} title=${t('返回标题')}>${t('返回')}<//>
        <${PingPill} ms=${conn.ping} online=${online} />
        <span class="topbar__sep" aria-hidden="true"></span>
        <div class="topbar__tools">
          <${VersionSwitch} />
          <${NoticesButton} />
          <${SettingsButton} class="lobby-settings" variant="secondary" square=${true} onOpen=${() => setSettingsOpen(true)} />
          <${GuideButton} class="lobby-guide" variant="secondary" square=${true} />
          <${Button} variant="secondary" size="sm" square=${true} class="hub-bg-btn" onClick=${() => setBgOpen(true)}
            title=${t('背景与音乐')} aria-label=${t('背景与音乐')}><${BackdropGlyph} /><//>
          <${HubFullscreenButton} />
          <${PwaInstallButton} class="lobby-pwa" square=${true} />
        </div>
      </div>
      <div class="topbar__right">
        <${OnlinePlayersButton} /><${PresenceSelector} />
        <${LobbyPluginTag} />
        <${ResumeMatchButton} />
        <${AccountMeChip} player=${me} onStats=${openStats} />

      </div>
    </header>

    <main class="hub-stage">
      <${LobbyTitle} bg=${bg} season=${season} version=${selectedVersion} />

      <aside class="hub-side">
        <${AchievementEntry} key=${achOpen ? 'open' : 'shut'} onOpen=${() => setAchOpen(true)} />
        ${extras ? shortScreen ? html`<${ProtocolDbPlate} compact=${true} look=${official ? 'regulation' : 'covenant'} onOpen=${() => setDbOpen(true)} />` : official ? html`<${ProtocolDbPlate} onOpen=${() => setDbOpen(true)} />`
          : html`<${HubTile} class="hub-tile--db" testId="db-tile" icon="book" label=${t('协议数据库')} en="PROTOCOL DATABASE" onClick=${() => setDbOpen(true)} />` : null}
        <div class="hub-ach-news">
          <${AnnouncementButton} class="hub-news-btn lobby-notice" />
          <${ReleaseHistoryButton} class="hub-news-btn lobby-updates" variant="secondary" />
        </div>
        <${FriendsTile} />

        <${TipsPanel} />
      </aside>

      <aside class="hub-right">
        <div class="hub-right__plates">
          <${SweepPlate} onClick=${() => setSweepOpen(true)} />
          <${LoadoutButton} from="lobby" size="lg" class="hub-plate hub-plate--loadout lobby-loadout" label=${official ? t('物资调配处') : t('干员调配')} />
          <div class="hub-right__actions">
            <${HubTile} icon="chart" label=${t('作战试算')} en="BATTLE TRAINING" testId="hub-training" onClick=${() => { location.href = `/training/?version=${encodeURIComponent(lobbyVersion(store.get()))}`; }} />
            <${HubTile} icon="user" label=${t('个人数据')} en="PERSONAL DATA" testId="hub-personal-data" onClick=${() => setPersonalToolsOpen(true)} />
          </div>
        </div>
        <${PersonalDataReminder} />
      </aside>

      <section class="hub-entries" aria-label=${t('模拟方式')}>
        ${isSearching ? html`<button type="button" class="hub-search-status" onClick=${openSearch}>${t('搜寻中')} · <span class="num">${String(Math.floor(queueElapsed / 60)).padStart(2, '0')}:${String(queueElapsed % 60).padStart(2, '0')}</span><${Icon} name="chevronRight" /></button>` : null}
        ${maint?.active ? html`<div class="hub-maint">${t('服务器即将维护，暂停开启新的模拟')}</div>` : null}
        ${testMode ? html`<label class="create-box__test" data-testid="create-test">
          <input type="checkbox" checked=${asTest} onChange=${e => setAsTest(e.target.checked)} />
          <span>${t('测试房间')}</span><em>${t('不计入战绩。房间会标明「测试」，只有房主能使用测试指令。')}</em>
        </label>` : null}
        ${official ? html`<${RegulationEntries} sim=${simKind}
          onSim=${v => { setSimKind(v); savePref(SIM_KIND_PREF, v); }}
          onOpen=${kind => kind === 'ally' ? openMode('coop') : openMode('solo', kind)}
          onDirectory=${CAN_LIST || CAN_QUEUE ? openSearch : undefined} />` : null}
        <div class="hub-entries__row">
          ${!official ? html`<${HubEntry} group=${{ icon: 'user', label: t('独立模拟') }} name=${t('独立模拟')} en="SOLO" icon="user" onClick=${() => openMode('solo')} />
          <${HubEntry} group=${{ icon: 'users', label: t('同盟模拟') }} name=${t('同盟模拟')} en="ALLIANCE" icon="users" count=${matchmakingCounts?.total} onClick=${() => openMode('coop')} />` : null}
          ${CAN_FIREPOWER ? html`<${HubEntry} name=${t('无限火力')} en="FIREPOWER" icon="dice" badge="1.1" tone="gold" onClick=${() => openMode('firepower')} />` : null}
        </div>
      </section>
    </main>



    ${allyOpen ? html`<${AllianceSelect} customCode=${customCode} onCustomCode=${setCustomCode} customCodeOk=${customCodeOk} onClose=${() => setAllyOpen(false)} code=${code} onCode=${(v) => setCode(normalizeCode(v))} codeOk=${codeOk}
      recent=${recent} online=${online} maint=${maint} busy=${busy} difficulty=${difficulty}
      onCreate=${openCoopCreate} onJoin=${() => join()} onSpectate=${() => spectate()}
      onSearch=${!official && (CAN_LIST || CAN_QUEUE) ? openSearch : undefined} focusDirectory=${focusDirectory.current} lanNote=${lanNote} />` : null}

    <${HubDialog} open=${bgOpen} micro="LOBBY MEDIA" title=${t('背景与音乐')} onClose=${() => setBgOpen(false)}>
      <${BackdropSettings} bg=${bg} season=${season} />
      <${LobbyMusicButton} embedded=${true} />
    <//>

    <${SettingsModal} open=${settingsOpen} onClose=${() => setSettingsOpen(false)} />
    <${HubDialog} open=${personalToolsOpen} micro="PERSONAL DATA" title=${t('个人数据')} onClose=${() => setPersonalToolsOpen(false)}>
      <div class="hub-personal-tools">
        <${HubTile} icon="chart" label=${t('统计数据')} en="LOCAL RECORDS" onClick=${() => { setPersonalToolsOpen(false); openStats(); }} />
        <${HubTile} icon="download" label=${t('导出 / 导入个人数据')} en="PERSONAL DATA" onClick=${() => { setPersonalToolsOpen(false); openPersonalData(); }} />
        <${HubTile} icon="refresh" label=${t('找回数据')} en="RECOVER DATA" onClick=${() => { setPersonalToolsOpen(false); openRecovery(); }} />
      </div>
    <//>

    <${MatchmakingModal} open=${modalOpen} onClose=${closeSearch} onJoin=${join} onSpectate=${spectate} directory=${directory} online=${online} busy=${busy} maint=${maint} mm=${mm} onQueue=${queueMatch} onCancel=${cancelMatch} />
    ${achOpen ? html`<${AchievementPanel} me=${me} onClose=${() => setAchOpen(false)} />` : null}

    ${extras ? html`<${ThemeEntry} />` : null}
    ${dbOpen && extras ? html`<${ProtocolDatabase} onClose=${() => setDbOpen(false)} />` : null}
    ${sweepOpen ? html`<${SweepReport} onClose=${() => setSweepOpen(false)} />` : null}
  </div>`;
}
