// Shared enums & constants (server + browser). Pure ESM, no Node APIs.

import { N_ } from './i18n.js';

export const PROTOCOL_VERSION = 1;
/** Release version shown to players (title screen, server banner, /healthz). Kept equal to package.json "version"
 * (test/version.test.js); PROTOCOL_VERSION above is the separate wire-format number. */
export const APP_VERSION = '0.4.2';
/** A development build (the public `dev` branch): the title screen, the boot banner and the README say so, and
 * tools/package.mjs refuses to build a release zip from it without --allow-dev. */
export const DEV_BUILD = /-dev$/.test(APP_VERSION);
/**
 * The plugin API levels this build supports (DESIGN §32, shared/plugins/manifest.js): a manifest 2 states the level it
 * is written for (`api`); a level outside min…current keeps the plugin out. The level rises when the data shapes, the
 * DSL vocabulary or the SDK a plugin relies on change incompatibly (CHANGELOG says how to migrate). Level 2 adds the
 * declarative `offers` part (docs/PLUGINS.md): a manifest that uses it states `"api": 2`, and a build that knows only
 * level 1 refuses that plugin instead of loading it without the part. [ASSUMED]
 */
export const PLUGIN_API = Object.freeze({ current: 2, min: 1 });

// Experimental co-op capacity. Four seats remain the default and the balance baseline.
export const BASE_SEATS = 4;
export const DEFAULT_SEATS = 4;
export const MAX_SEATS = 20;
export const ROOM_CAPACITIES = Object.freeze([4, 8, 10, 16, 20]);
export const MAX_DRAFT_CARDS = 6;
// Extension-only intent. `band_random` is the official 规程 strategy “追随者们”.
export const RANDOM_BAND_ID = 'sp_random_strategy';
/**
 * Spectator seats of a co-op room (community report #26, owner's decision 2026-10-04) — a remake feature: the official
 * room has 1–4 players and no spectator seat (there only eliminated players and 联防 bystanders watch, research 09 §3.1).
 * A spectator never counts as a player, may not act, and watches like an eliminated player (server/lobby.js spectate,
 * server/match/match/watch.js addSpectator).
 */
export const MAX_SPECTATORS = 2;
export const SPECTATOR_LIMIT_MAX = 20;
/**
 * The most candidate layouts one bot prep rehearses (server/match/bot.js arrangeSteps): up to 8 of its own plus the
 * other lineups' (Final Assault damage lineups and spaced plans, co-op alternatives); a delegated rehearsal's answer
 * names one of them (protocol 'b.rehearsalResult').
 */
export const REHEARSAL_MAX_CANDIDATES = 16;
/**
 * 重刷本局 (PR #860, DESIGN §28.21 [ASSUMED]): each seat may open one setup-reroll vote per this many ms. Shared so the
 * client's refusal toast (ui/toasts.js) names the server's value (server/match/match/setupVote.js).
 */
export const SETUP_REROLL_COOLDOWN_MS = 30_000;
export const ROOM_CODE_LEN = 4;
export const NAME_MAX_LEN = 12;

export const DIFFICULTIES = ['FUNNY', 'NORMAL', 'HARD', 'ABYSS'];
export const DIFFICULTY_NAMES = { FUNNY: N_('标准模拟'), NORMAL: N_('险境模拟'), HARD: N_('绝境模拟'), ABYSS: N_('终极模拟') };
export const DIFFICULTY_COLORS = { FUNNY: '#f6a329', NORMAL: '#e85a1a', HARD: '#e73118', ABYSS: '#ff0024' };

// modeId in data/config.json = `mode_${type}_${difficulty.toLowerCase()}` with type single|multi
export const modeIdFor = (roomMode, difficulty) =>
  `mode_${roomMode === 'solo' ? 'single' : 'multi'}_${difficulty.toLowerCase()}`;

export const PHASE = Object.freeze({
  LOBBY: 'LOBBY',
  INFO_CHECK: 'INFO_CHECK',
  BAND_DRAFT: 'BAND_DRAFT',
  CUSTOM_CHECK: 'CUSTOM_CHECK',
  BATTLE_CHECK: 'BATTLE_CHECK',
  ROUND_START: 'ROUND_START',
  SP_DRAFT: 'SP_DRAFT',
  PREP: 'PREP',
  COMBAT: 'COMBAT',
  UNITE: 'UNITE',
  SETTLE: 'SETTLE',
  FINAL_ASSAULT: 'FINAL_ASSAULT',
  HIDDEN_CORE: 'HIDDEN_CORE',
  RESULT: 'RESULT',
});

export const PHASE_NAMES = {
  LOBBY: N_('等待中'), INFO_CHECK: N_('确认本局信息'), BAND_DRAFT: N_('选择策略'), CUSTOM_CHECK: N_('选择自编'), BATTLE_CHECK: N_('协议启动'),
  ROUND_START: N_('回合开始'), SP_DRAFT: N_('机变阶段'), PREP: N_('休整期'), COMBAT: N_('作战中'), UNITE: N_('联防阶段'),
  SETTLE: N_('结算'), FINAL_ASSAULT: N_('最终攻势'), HIDDEN_CORE: N_('隐秘核心'), RESULT: N_('模拟结束'),
};

// Board geometry on the 19x21 stage grid (row 0 = bottom). See DESIGN §3.
export const GEO = Object.freeze({
  ROWS: 19, COLS: 21,
  FIELD: { r0: 9, r1: 12, c0: 2, c1: 10 },        // own deployable board region
  NORMAL_RECT: { r0: 9, r1: 12, c0: 0, c1: 10 },  // simulation rect for a normal battle
  UNITE_RECT: { r0: 9, r1: 12, c0: 0, c1: 20 },
  BOSS_RECT: { r0: 0, r1: 5, c0: 0, c1: 20 },
  HAND_ROW: 7, HAND_SIZE: 10,                      // hand slot idx = col 0..9
  TEMP_ROW: 8, TEMP_C0: 4, TEMP_SIZE: 5,           // temp slot idx 0..4 = cols 4..8
  PARTNER_COL_OFFSET: 8,
});

export const AREA = Object.freeze({ BOARD: 'board', HAND: 'hand', TEMP: 'temp', OUTSIDE: 'outside' });

export const PIECE_KIND = Object.freeze({ CHESS: 'chess', ITEM: 'item', TOKEN: 'token' });

/**
 * Whether the placed piece of a skill's summon (赫默's 医疗探机, 巫恋's 诅咒娃娃) also deploys once, for free, at the
 * battle start. true = the PRTS reading (卫戍协议/帮助 §作战阶段: "所有手动部署的召唤物，无视所属干员的持有状态…作战开始时
 * 立即部署一次", example 赫默's drone), settled by the user on 2026-10-01 after playtest #6 (DESIGN §20); false = the
 * playtest #4 reading ("是赫默开技能释放一次，不是开局直接就部署了"): it takes its tile only when the owner's skill gives one.
 * Either way the piece re-appears on its tile each time the owner's skill gives one.
 * One switch for everything that depends on it: the sim (server/sim/content/tokens.js dockSkillSummons) and the summon
 * card's hint (public/js/ui/detailPanel.js summonDeployHint). docs/PLAYING.md §4 and docs/SIM.md (token pieces) state
 * the rule in prose — test/ui/playtest6_summons.test.js fails until they match the value.
 */
export const SKILL_SUMMON_START_DEPLOY = true;

/**
 * Official per-bond layer cap (docs/research/11-limits-official.md §1): the client's
 * `Torappu.Battle.AutoChessBattleConst.MAX_GARRISON_STACK = 999`, and its bond counter (`AddBondCount`) stores
 * `min(L + n, 999)` — each bond stops at 999 on its own; the community reports bonds sitting at 999 while fed (巴哈姆特
 * 12534 "每把都能999层", 12316 "999謝"; research 02 §layers). The only implementation of the cap (DESIGN §20.12). Every
 * writer of a bond's layers goes through `layerGainRoom`: the prep-side gains (server/match/player/economy.js addLayers —
 * 特质, items, bands, 机变 cards, bonds), the settle of the in-battle gains (server/match/match/settle.js) and the live in-battle
 * copy (server/sim/battle/economy.js addLayers, as the client's AddBondCount) — and the dev tools' direct writes (tools/matchrun.mjs
 * --layers, tools/balance.mjs applyBoard); a gain at the cap adds 0 (no onLayers, no 'layer'
 * event), and the client-result check (server/match/fields.js) bounds a reported gain by the room left. Milestones paid
 * per N layers (远见, 奇迹, 维多利亚 …) stop with the count. 0 / Infinity = no cap.
 */
export const BOND_LAYER_CAP = 999;

/** Preview pen upper zone anchor row ((18,7); the lower anchor is (15,7)) and the client's row offsets. */
const PEN_UPPER_ROW = 18;
const PREVIEW_ROW_OFFSET = 6;
const PREVIEW_ROW_OFFSET_LEADER = 13;

/**
 * 'upper' | 'lower' preview zone of a route start (client `AutoChessEnemyPreviewManager`, research 08 §4.2) — the
 * enemy previews (server/match/waves.js) and 鸭爵's lower-lane rule (content/bands/meta.js, GitHub #839): target row =
 * start row + 6 (leader rounds: + 13); the zone is the Manhattan-nearest anchor among those with anchor row ≤ target
 * row — (18,7) upper, (15,7) lower — so only a target row ≥ 18 reaches the upper zone: normal fields row 12 (upper
 * gate (12,10); rows 9–11 lower), boss fields row 5 (rows 2–4 lower: the leaders at (3,x)/(4,x) and the (2,10) gate).
 * A target below row 15 has no zone (the client picks a random pen tile) and is reported 'lower'.
 * @param {number[]|null} start [row, col]
 * @param {boolean} [leader] leader / hidden round (default: a boss-field row, ≤ 8)
 */
export function gateOf(start, leader) {
  const r = Array.isArray(start) ? start[0] : null;
  if (!Number.isFinite(r)) return 'lower';
  const lead = typeof leader === 'boolean' ? leader : r <= 8;
  const target = r + (lead ? PREVIEW_ROW_OFFSET_LEADER : PREVIEW_ROW_OFFSET);
  // both anchors share col 7, so with target ≥ 18 the upper one is always the nearer; below it only (15,7) qualifies
  return target >= PEN_UPPER_ROW ? 'upper' : 'lower';
}

/**
 * The layers a gain of `n` actually adds to a bond holding `before` under BOND_LAYER_CAP: min(n, cap − before), never
 * negative (a count already at or over the cap gains 0 and is never lowered); 0 for a non-positive / non-finite `n`
 * except +Infinity (= "the room left").
 */
export function layerGainRoom(before, n) {
  if (!(n > 0)) return 0;
  const cap = BOND_LAYER_CAP > 0 ? BOND_LAYER_CAP : Infinity;
  const b = Number.isFinite(before) && before > 0 ? before : 0;
  return Math.max(0, Math.min(n, cap - b));
}

/**
 * Official boss-hit limit "限伤" (docs/research/11-limits-official.md §2): `AutoChessBattleConst.MAX_BATTLE_DAMAGE =
 * 300000`. In a boss battle outside training — our battle kinds 'boss' (Final Assault) and 'hidden' (Hidden Core) — a
 * single hit on a leader (`AutoChessBattleUtil.IsBossEnemy`: an enemyId of activity_table autoChessData.bossInfoDict
 * = data/bosses.json `enemyKey`; in the sim the tag-'boss' units: those leaders and their mirrored copies, never parts,
 * escorts or drones) whose `ceil(final damage)` ≥ this is CANCELLED: 0 damage, nothing credited to the shared pool
 * (`AutoChessStepModeManager._OnBossEnemyTakeDamage` → `modifier.Cancel()`). It is not a clamp: a hit of 299999 lands.
 * Checked by leaderHitCancelled in server/sim/attack/health.js (dealDamage after DEF / RES and every multiplier, before shields; Battle.dealHPLose — not
 * the 胄 drone link's pool share, `noHitLimit`, DESIGN §25.13.4). Minions, normal rounds and 联防 are unaffected.
 * 0 / Infinity = off.
 */
export const BOSS_HIT_LIMIT = 300000;

// Snapshot unit flag bits (DESIGN §8.2)
export const UF = Object.freeze({
  BLOCKED: 1, STUNNED: 2, FROZEN: 4, STEALTH: 8, SKILL: 16, SHIELD: 32, INVULN: 64, COLD: 128, SLEEP: 256, FLYING: 512,
});

export const ANIM = Object.freeze({ IDLE: 0, MOVE: 1, ATTACK: 2, SKILL: 3, DIE: 4, STUN: 5, DEPLOY: 6 });

export const ERR = Object.freeze({
  VERSION_UNKNOWN: 'VERSION_UNKNOWN',
  VERSION_UNSUPPORTED: 'VERSION_UNSUPPORTED',
  MATCH_UNSUPPORTED: 'MATCH_UNSUPPORTED',
  VERSION_VOTE: 'VERSION_VOTE',
  BAD_MSG: 'BAD_MSG',             // malformed / unknown message
  CHAT_MUTED: 'CHAT_MUTED',
  CHAT_DISABLED: 'CHAT_DISABLED',
  UNITE_LAYERS_LOCKED: 'UNITE_LAYERS_LOCKED',
  ROOM_OPTION_LOCKED: 'ROOM_OPTION_LOCKED',
  ROOM_RESET_BLOCKED: 'ROOM_RESET_BLOCKED',
  ROOM_RESET_CHANGED: 'ROOM_RESET_CHANGED',
  SOCIAL_DISABLED: 'SOCIAL_DISABLED',
  INVITE_UNAVAILABLE: 'INVITE_UNAVAILABLE',
  INVITE_EXPIRED: 'INVITE_EXPIRED',
  SESSION_IN_USE: 'SESSION_IN_USE', // a local recovery candidate cannot replace the connected holder
  RATE: 'RATE',                   // rate limited
  NOT_IN_ROOM: 'NOT_IN_ROOM',
  ROOM_NOT_FOUND: 'ROOM_NOT_FOUND',
  ROOM_CODE_TAKEN: 'ROOM_CODE_TAKEN',
  ROOM_FULL: 'ROOM_FULL',
  SERVER_FULL: 'SERVER_FULL',     // the online cap has no seat for a new player
  ROOM_STARTED: 'ROOM_STARTED',
  NOT_HOST: 'NOT_HOST',
  NOT_READY: 'NOT_READY',
  WRONG_PHASE: 'WRONG_PHASE',
  NO_FUNDS: 'NO_FUNDS',
  HAND_FULL: 'HAND_FULL',
  BOARD_FULL: 'BOARD_FULL',
  BAD_TILE: 'BAD_TILE',
  BAD_TARGET: 'BAD_TARGET',
  SOLD_OUT: 'SOLD_OUT',
  MAX_LEVEL: 'MAX_LEVEL',
  NOT_YOUR_TURN: 'NOT_YOUR_TURN',
  ALREADY: 'ALREADY',
  TEMP_NOT_EMPTY: 'TEMP_NOT_EMPTY',
  ELIMINATED: 'ELIMINATED',
  SPECTATOR: 'SPECTATOR',         // a spectator seat only watches (MAX_SPECTATORS)
  // room.setPlugins (DESIGN §32): a plugin this server has not installed; one a room cannot switch on in this version
  // (not a cosmetic or content plugin it loads, not of the room's scope, or not allowed by the server owner's
  // plugins/config.json); a requirement missing or out of range, or a load-order cycle; two plugins in conflict; a set
  // over the art size limit
  PLUGIN_SCRIPT_CONFLICT: 'PLUGIN_SCRIPT_CONFLICT',
  PLUGIN_SCRIPT_OVERRIDE: 'PLUGIN_SCRIPT_OVERRIDE',
  PLUGIN_SCRIPT_CHECK: 'PLUGIN_SCRIPT_CHECK',
  PLUGIN_SCRIPTS_DISABLED: 'PLUGIN_SCRIPTS_DISABLED',
  PLUGIN_TRUST_PIN: 'PLUGIN_TRUST_PIN',
  PLUGIN_TRUST_PUBLIC: 'PLUGIN_TRUST_PUBLIC',
  PLUGIN_CONSENT: 'PLUGIN_CONSENT',
  PLUGIN_UNKNOWN: 'PLUGIN_UNKNOWN',
  PLUGIN_BLOCKED: 'PLUGIN_BLOCKED',
  PLUGIN_DEPENDENCY: 'PLUGIN_DEPENDENCY',
  PLUGIN_CONFLICT: 'PLUGIN_CONFLICT',
  PLUGIN_RULE_CONFLICT: 'PLUGIN_RULE_CONFLICT',
  PLUGIN_LIMIT: 'PLUGIN_LIMIT',
  // P1c (DESIGN §32.6): a gameplay plugin made for other game versions or another plugin API (refused unless the server
  // owner allows it: plugins/config.json allowIncompatible); the server already runs as many plugin content sets as its
  // limit allows (plugins/config.json limits.maxSets); room.ready / room.start before every player's page has loaded and
  // checked the room's content (room.contentReady)
  PLUGIN_INCOMPATIBLE: 'PLUGIN_INCOMPATIBLE',
  PLUGIN_BUSY: 'PLUGIN_BUSY',
  CONTENT_NOT_READY: 'CONTENT_NOT_READY',
  // match test mode (DESIGN §34.8 phase 2): the process switch is off, or this room was not created as a test room
  TEST_CONFIRM: 'TEST_CONFIRM',
  TEST_DISABLED: 'TEST_DISABLED',
  TEST_FORBIDDEN: 'TEST_FORBIDDEN',
  INTERNAL: 'INTERNAL',
});

export const ERR_TEXT = {
  VERSION_UNKNOWN: N_('本服务器没有启用该版本'),
  VERSION_UNSUPPORTED: N_('该版本不能用于当前房间，请检查模拟方式与插件支持的版本'),
  MATCH_UNSUPPORTED: N_('服务器没有可用的版本与难度组合，请调整筛选后重试'),
  VERSION_VOTE: N_('切换版本投票进行中，请等投票结束'),
  CHAT_MUTED: N_('你已被主机禁言，请联系主机解除'),
  CHAT_DISABLED: N_('主机已暂时关闭房间文字聊天'),
  UNITE_LAYERS_LOCKED: N_('主机未允许房主修改联防叠层规则'),
  ROOM_OPTION_LOCKED: N_('主机未允许房主修改此项房间配置'),
  ROOM_RESET_BLOCKED: N_('当前成员数量或版本限制阻止恢复默认，房间设置未改变'),
  ROOM_RESET_CHANGED: N_('默认配置或房主权限已变化，请重新恢复默认'),
  SOCIAL_DISABLED: N_('主机未开启此在线玩家功能'),
  INVITE_UNAVAILABLE: N_('当前无法发送邀请，请检查房间空位和玩家状态'),
  INVITE_EXPIRED: N_('邀请已失效，请重新邀请'),
  SESSION_IN_USE: N_('此对局仍在其他窗口中，或当前浏览器无法安全恢复。请关闭原窗口后重试。'),
  BAD_MSG: N_('无效的请求'), RATE: N_('操作过于频繁'), NOT_IN_ROOM: N_('你不在房间中'), ROOM_NOT_FOUND: N_('未找到该同盟密钥对应的房间'),
  ROOM_FULL: N_('房间已满'), SERVER_FULL: N_('服务器已满'), ROOM_STARTED: N_('模拟已开始'), NOT_HOST: N_('只有房主可以操作'), NOT_READY: N_('仍有玩家未就绪'),
  ROOM_CODE_TAKEN: N_('该同盟密钥已被使用，请换一个密钥或留空自动生成'),
  WRONG_PHASE: N_('当前阶段无法进行该操作'), NO_FUNDS: N_('资金不足'), HAND_FULL: N_('整备区已满'), BOARD_FULL: N_('已达到部署上限'),
  BAD_TILE: N_('无法部署在该位置'), BAD_TARGET: N_('无效的目标'), SOLD_OUT: N_('已售出'), MAX_LEVEL: N_('调度中心已达最高等级'),
  NOT_YOUR_TURN: N_('尚未轮到你'), ALREADY: N_('已完成该操作'), TEMP_NOT_EMPTY: N_('临时整备区不为空'), ELIMINATED: N_('你已被淘汰'),
  SPECTATOR: N_('观战中无法进行该操作'), INTERNAL: N_('服务器内部错误'),
  PLUGIN_UNKNOWN: N_('本服务器没有安装该插件'), PLUGIN_BLOCKED: N_('该插件不能在房间中启用'), PLUGIN_DEPENDENCY: N_('缺少该插件需要的其他插件'),
  PLUGIN_CONFLICT: N_('所选插件互相冲突'), PLUGIN_LIMIT: N_('所选插件的素材总量超出本服务器的上限'),
  PLUGIN_RULE_CONFLICT: N_('两个插件把同一个规则开关设成了不同的选项'),
  PLUGIN_INCOMPATIBLE: N_('该插件不适配本服务器的游戏版本'), PLUGIN_BUSY: N_('本服务器同时运行的插件组合已达上限，请稍后再试'),
  PLUGIN_CONSENT: N_('还有玩家未同意运行受信任插件'),
  PLUGIN_SCRIPTS_DISABLED: N_('服主没有启用脚本插件'),
  PLUGIN_TRUST_PIN: N_('插件的锁文件或文件内容与服主钉住的哈希不符'),
  PLUGIN_TRUST_PUBLIC: N_('公网监听默认禁止受信任插件'),
  PLUGIN_SCRIPT_CONFLICT: N_('两个插件注册了同一个效果'),
  PLUGIN_SCRIPT_OVERRIDE: N_('插件未声明要替换的官方技能'),
  PLUGIN_SCRIPT_CHECK: N_('脚本未通过兼容性检查'),
  CONTENT_NOT_READY: N_('仍有博士未载入房间的插件内容'),
  TEST_CONFIRM: N_('这是测试房间，不计入任何记录。确认加入？'),
  TEST_DISABLED: N_('测试模式未开启'),
  TEST_FORBIDDEN: N_('这不是测试房间'),
};

// ---- Emotes (交流, research 09 §4) -----------------------------------------------------------------------------
// The 36 official in-match emotes: display_meta_table emoticonData, scene AUTOCHESS_BATTLE, 6 themes × 6, one wheel
// page per theme in activity_table autoChessData.enabledEmoticonThemeIdList order, emotes by sortId. `g.emote { id }`
// / `m.emote { playerId, id }` carry the official emoji id. Generated reference: data/emotes.json
// (tools/build-emotes.mjs); test/ui/emotes.test.js keeps this table identical to it.
// Official emotes have no text (desc is null): `label` is ours and only ever an aria-label, never displayed.
// Art: extracted from a local client (tools/local-extract) to /assets/local/emoticon/<dir>/<picId>.png and listed in
// data/local-assets.json group `emoticon/<dir>`; also downloaded from the public mirror by tools/fetch-assets.mjs
// (tools/assets/plan.mjs UI_EXTRAS → data/assets.json ui['emoticon/<dir>/<picId>'], GitHub issue #42). The UI takes the
// local picture first, then the mirror copy, and shows a neutral glyph when neither is there. The picId is not
// derived from the id (autochess_battle_fooldoctor_03…06 → pic_fooldoctor_04/05/06/08_battle).
const emo = (id, sortId, picId, label) => Object.freeze({ id, sortId, picId, label });
export const EMOTE_THEMES = Object.freeze([
  { themeId: 'emoticon_autochess_basic', dir: 'basic', sortId: 100000, isBasic: true, name: N_('表情套组：卫戍协议'), emotes: [
    emo('autochess_battle_happy', 1001, 'pic_happy_battle', N_('开心')),
    emo('autochess_battle_scared', 1002, 'pic_scared_battle', N_('害怕')),
    emo('autochess_battle_sorry', 1003, 'pic_sorry_battle', N_('对不起')),
    emo('autochess_battle_thanks', 1004, 'pic_thanks_battle', N_('谢谢')),
    emo('autochess_battle_thinking', 1005, 'pic_thinking_battle', N_('思考')),
    emo('autochess_battle_nice_cooperate', 1006, 'pic_cooperate_battle', N_('合作愉快')),
  ] },
  { themeId: 'emoticon_originium_slug', dir: 'slug', sortId: 1001, isBasic: false, name: N_('表情套组：虫动'), emotes: [
    emo('slug_autochess_battle_nice_work', 2001, 'pic_nice_work_battle', N_('合作愉快！')),
    emo('slug_autochess_battle_thanks', 2002, 'pic_thanks_battle', N_('谢谢！')),
    emo('slug_autochess_battle_sorry', 2003, 'pic_sorry_battle', N_('对不起！')),
    emo('slug_autochess_battle_bye', 2004, 'pic_bye_battle', N_('再见！')),
    emo('slug_autochess_battle_distrust', 2005, 'pic_distrust_battle', '？？？'),
    emo('slug_autochess_battle_very_soon', 2006, 'pic_very_soon_battle', N_('很快就好！')),
  ] },
  { themeId: 'emoticon_autochess_basic_2', dir: 'basic_2', sortId: 100001, isBasic: true, name: N_('表情套组：卫戍协议'), emotes: [
    emo('autochess_battle_noproblem', 1007, 'pic_noproblem_battle', N_('没问题！')),
    emo('autochess_battle_respect', 1008, 'pic_respect_battle', N_('敬礼！')),
    emo('autochess_battle_call', 1009, 'pic_call_battle', N_('欢呼！')),
    emo('autochess_battle_playingcool', 1010, 'pic_playingcool_battle', N_('酷！')),
    emo('autochess_battle_sad', 1011, 'pic_sad_battle', N_('伤心')),
    emo('autochess_battle_dying', 1012, 'pic_dying_battle', N_('快死了')),
  ] },
  { themeId: 'emoticon_foolsday_doctor', dir: 'fooldoctor', sortId: 1002, isBasic: false, name: N_('表情套组：博士士'), emotes: [
    emo('autochess_battle_fooldoctor_01', 1020, 'pic_fooldoctor_01_battle', N_('博士士 1')),
    emo('autochess_battle_fooldoctor_02', 1021, 'pic_fooldoctor_02_battle', N_('博士士 2')),
    emo('autochess_battle_fooldoctor_03', 1022, 'pic_fooldoctor_04_battle', N_('博士士 3')),
    emo('autochess_battle_fooldoctor_04', 1023, 'pic_fooldoctor_05_battle', N_('博士士 4')),
    emo('autochess_battle_fooldoctor_05', 1024, 'pic_fooldoctor_06_battle', N_('博士士 5')),
    emo('autochess_battle_fooldoctor_06', 1025, 'pic_fooldoctor_08_battle', N_('博士士 6')),
  ] },
  { themeId: 'emoticon_foolsday_amiya', dir: 'foolamiya', sortId: 1003, isBasic: false, name: N_('表情套组：米米子'), emotes: [
    emo('autochess_battle_foolamiya_01', 1040, 'pic_foolamiya_01_battle', N_('米米子 1')),
    emo('autochess_battle_foolamiya_02', 1041, 'pic_foolamiya_02_battle', N_('米米子 2')),
    emo('autochess_battle_foolamiya_03', 1042, 'pic_foolamiya_03_battle', N_('米米子 3')),
    emo('autochess_battle_foolamiya_04', 1043, 'pic_foolamiya_04_battle', N_('米米子 4')),
    emo('autochess_battle_foolamiya_05', 1044, 'pic_foolamiya_05_battle', N_('米米子 5')),
    emo('autochess_battle_foolamiya_06', 1045, 'pic_foolamiya_06_battle', N_('米米子 6')),
  ] },
  { themeId: 'emoticon_foolsday_wisdel', dir: 'foolwisdel', sortId: 1004, isBasic: false, name: N_('表情套组：维维美'), emotes: [
    emo('autochess_battle_foolwisdel_01', 1060, 'pic_foolwisdel_01_battle', N_('维维美 1')),
    emo('autochess_battle_foolwisdel_02', 1061, 'pic_foolwisdel_02_battle', N_('维维美 2')),
    emo('autochess_battle_foolwisdel_03', 1062, 'pic_foolwisdel_03_battle', N_('维维美 3')),
    emo('autochess_battle_foolwisdel_04', 1063, 'pic_foolwisdel_04_battle', N_('维维美 4')),
    emo('autochess_battle_foolwisdel_05', 1064, 'pic_foolwisdel_05_battle', N_('维维美 5')),
    emo('autochess_battle_foolwisdel_06', 1065, 'pic_foolwisdel_06_battle', N_('维维美 6')),
  ] },
].map((t) => Object.freeze({ ...t, emotes: Object.freeze(t.emotes) })));
/** Every emote with its theme: `{ id, sortId, picId, label, themeId, dir }`, in wheel order. */
export const EMOTE_CATALOG = Object.freeze(EMOTE_THEMES.flatMap((t) => t.emotes.map((e) => Object.freeze({ ...e, themeId: t.themeId, dir: t.dir }))));
/** The 36 official emote ids (protocol whitelist: `EMOTES.includes(id)`). */
export const EMOTES = Object.freeze(EMOTE_CATALOG.map((e) => e.id));
// ---- server-added emote sets (this fork, 2026-10-11 / 2026-10-13) -----------------------------------
// Six sets the operator added from their own sticker folders (超辉夜姬, 鹿乃, 十年星扉, 十年星扉动态, 星白, 迷迭香). They are
// NOT official 盟约 emotes, so they stay out of EMOTE_THEMES / EMOTE_CATALOG / EMOTES: data/emotes.json keeps matching the
// official tables byte for byte (test/ui/emotes.test.js) and the generated manifests (data/local-assets.json,
// data/assets.json) are untouched. Their art ships with the server under public/assets/local/emoticon/<dir>/, so
// `emoteArtPath` resolves it exactly like the official pictures; a theme may set `ext` (default png) for animated art,
// and CUSTOM_EMOTE_ART below is what the preload manifest uses instead of a generated manifest. Adding a set here is the
// whole change: the wheel pages (EMOTE_PAGE_ORDER / ALL_EMOTE_THEMES) and the protocol whitelist (EMOTE_IDS) derive
// from this list.
const cemo = (id, sortId, picId, label) => Object.freeze({ id, sortId, picId, label, custom: true });
export const CUSTOM_EMOTE_THEMES = Object.freeze([
  { themeId: 'emoticon_weishu_kano', dir: 'kano', sortId: 2001, isBasic: false, custom: true,
    name: N_('表情套组：鹿乃'), emotes: [
      cemo('custom_battle_kano_01', 3101, 'pic_kano_01_battle', N_('鹿乃 1')),
      cemo('custom_battle_kano_02', 3102, 'pic_kano_02_battle', N_('鹿乃 2')),
      cemo('custom_battle_kano_03', 3103, 'pic_kano_03_battle', N_('鹿乃 3')),
      cemo('custom_battle_kano_04', 3104, 'pic_kano_04_battle', N_('鹿乃 4')),
      cemo('custom_battle_kano_05', 3105, 'pic_kano_05_battle', N_('鹿乃 5')),
      cemo('custom_battle_kano_06', 3106, 'pic_kano_06_battle', N_('鹿乃 6')),
    ] },
  { themeId: 'emoticon_weishu_kaguya', dir: 'kaguya', sortId: 2000, isBasic: false, custom: true,
    name: N_('表情套组：超辉夜姬'), emotes: [
      cemo('custom_battle_kaguya_wink', 3001, 'pic_kaguya_01_battle', N_('眨眼')),
      cemo('custom_battle_kaguya_cheer', 3002, 'pic_kaguya_02_battle', N_('加油')),
      cemo('custom_battle_kaguya_cute', 3003, 'pic_kaguya_03_battle', N_('可爱')),
      cemo('custom_battle_kaguya_please', 3004, 'pic_kaguya_04_battle', N_('拜托了')),
      cemo('custom_battle_kaguya_wipe', 3005, 'pic_kaguya_05_battle', N_('擦泪')),
      cemo('custom_battle_kaguya_pout', 3006, 'pic_kaguya_06_battle', N_('气鼓鼓')),
    ] },
  { themeId: 'emoticon_weishu_xingfei', dir: 'xingfei', sortId: 2002, isBasic: false, custom: true,
    name: N_('表情套组：十年星扉'), emotes: [
      cemo('custom_battle_xingfei_01', 3201, 'pic_xingfei_01_battle', N_('比心')),
      cemo('custom_battle_xingfei_02', 3202, 'pic_xingfei_02_battle', N_('好诶')),
      cemo('custom_battle_xingfei_03', 3203, 'pic_xingfei_03_battle', N_('没错没错')),
      cemo('custom_battle_xingfei_04', 3204, 'pic_xingfei_04_battle', N_('欧亚斯密')),
      cemo('custom_battle_xingfei_05', 3205, 'pic_xingfei_05_battle', N_('私密马赛')),
      cemo('custom_battle_xingfei_06', 3206, 'pic_xingfei_06_battle', N_('完蛋了')),
    ] },
  { themeId: 'emoticon_weishu_xingfei_anim', dir: 'xingfei_anim', sortId: 2003, isBasic: false, custom: true, ext: 'gif',
    name: N_('表情套组：十年星扉动态'), emotes: [
      cemo('custom_battle_xingfei_anim_01', 3301, 'pic_xingfei_anim_01_battle', N_('大哭')),
      cemo('custom_battle_xingfei_anim_02', 3302, 'pic_xingfei_anim_02_battle', N_('荷包空了')),
      cemo('custom_battle_xingfei_anim_03', 3303, 'pic_xingfei_anim_03_battle', N_('摸头')),
      cemo('custom_battle_xingfei_anim_04', 3304, 'pic_xingfei_anim_04_battle', N_('捏脸')),
      cemo('custom_battle_xingfei_anim_05', 3305, 'pic_xingfei_anim_05_battle', N_('生气')),
      cemo('custom_battle_xingfei_anim_06', 3306, 'pic_xingfei_anim_06_battle', N_('晕了')),
    ] },
  { themeId: 'emoticon_weishu_xingbai', dir: 'xingbai', sortId: 2004, isBasic: false, custom: true,
    name: N_('表情套组：星白'), emotes: [
      cemo('custom_battle_xingbai_01', 3401, 'pic_xingbai_01_battle', N_('诶嘿')),
      cemo('custom_battle_xingbai_02', 3402, 'pic_xingbai_02_battle', N_('发车')),
      cemo('custom_battle_xingbai_03', 3403, 'pic_xingbai_03_battle', N_('给心心')),
      cemo('custom_battle_xingbai_04', 3404, 'pic_xingbai_04_battle', N_('偷笑')),
      cemo('custom_battle_xingbai_05', 3405, 'pic_xingbai_05_battle', N_('星星眼')),
      cemo('custom_battle_xingbai_06', 3406, 'pic_xingbai_06_battle', N_('张口闭眼')),
    ] },
  { themeId: 'emoticon_weishu_midiexiang', dir: 'midiexiang', sortId: 2005, isBasic: false, custom: true,
    name: N_('表情套组：迷迭香'), emotes: [
      cemo('custom_battle_midiexiang_01', 3501, 'pic_midiexiang_01_battle', N_('比心')),
      cemo('custom_battle_midiexiang_02', 3502, 'pic_midiexiang_02_battle', N_('不要')),
      cemo('custom_battle_midiexiang_03', 3503, 'pic_midiexiang_03_battle', N_('愤怒')),
      cemo('custom_battle_midiexiang_04', 3504, 'pic_midiexiang_04_battle', N_('挥拳')),
      cemo('custom_battle_midiexiang_05', 3505, 'pic_midiexiang_05_battle', N_('期待')),
      cemo('custom_battle_midiexiang_06', 3506, 'pic_midiexiang_06_battle', N_('思考')),
    ] },
].map((t) => Object.freeze({ ...t, emotes: Object.freeze(t.emotes) })));

/** Wheel page order, by themeId (user-specified 2026-10-13): the six server-added sets interleave the official six. */
const EMOTE_PAGE_ORDER = Object.freeze([
  'emoticon_weishu_kano', 'emoticon_autochess_basic', 'emoticon_weishu_kaguya', 'emoticon_originium_slug',
  'emoticon_weishu_xingfei', 'emoticon_autochess_basic_2', 'emoticon_weishu_xingfei_anim', 'emoticon_foolsday_doctor',
  'emoticon_weishu_xingbai', 'emoticon_weishu_midiexiang', 'emoticon_foolsday_amiya', 'emoticon_foolsday_wisdel',
]);
const EMOTE_THEME_BY_ID = new Map();
for (const theme of [...EMOTE_THEMES, ...CUSTOM_EMOTE_THEMES]) {
  if (EMOTE_THEME_BY_ID.has(theme.themeId)) throw new Error(`duplicate emote theme id ${theme.themeId}`);
  EMOTE_THEME_BY_ID.set(theme.themeId, theme);
}
/** Wheel pages in EMOTE_PAGE_ORDER. A theme the order forgets, names twice or does not know throws at load: the page
 *  count the pager shows is always the real one, never silently short or repeated. */
export const ALL_EMOTE_THEMES = Object.freeze((() => {
  const seen = new Set();
  const pages = EMOTE_PAGE_ORDER.map((themeId) => {
    const theme = EMOTE_THEME_BY_ID.get(themeId);
    if (!theme) throw new Error(`emote wheel order: unknown theme ${themeId}`);
    if (seen.has(themeId)) throw new Error(`emote wheel order: duplicate theme ${themeId}`);
    seen.add(themeId);
    return theme;
  });
  for (const themeId of EMOTE_THEME_BY_ID.keys()) if (!seen.has(themeId)) throw new Error(`emote wheel order: missing theme ${themeId}`);
  return pages;
})());
/** Every emote the wheel offers, official and server-added, in page order (`{ id, sortId, picId, label, themeId, dir,
 *  ext?, custom? }`; `ext` is the theme's art extension and defaults to `png`). */
export const ALL_EMOTE_CATALOG = Object.freeze(ALL_EMOTE_THEMES.flatMap((t) => t.emotes.map((e) => Object.freeze({ ...e, themeId: t.themeId, dir: t.dir, ...(t.ext ? { ext: t.ext } : {}) }))));
/** Protocol whitelist of `g.emote { id }`: the official 36 plus the server-added sets. */
export const EMOTE_IDS = Object.freeze(ALL_EMOTE_CATALOG.map((e) => e.id));

const EMOTE_INDEX = new Map(ALL_EMOTE_CATALOG.map((e) => [e.id, e]));
/** Catalog record of an emote id (official or server-added), or null (safe for any input, including '__proto__'). */
export const emoteInfo = (id) => (typeof id === 'string' && EMOTE_INDEX.get(id)) || null;
// id-keyed maps without a prototype: a wire id like '__proto__' / 'toString' looks up undefined, never an Object method
const emoteMap = (pick) => Object.freeze(Object.assign(Object.create(null), Object.fromEntries(EMOTE_CATALOG.map((e) => [e.id, pick(e)]))));
/** Emote id → theme id (official 36; server-added sets are only in `emoteInfo`). */
export const EMOTE_THEME = emoteMap((e) => e.themeId);
/** Emote id → our aria-label (never displayed; official 36). */
export const EMOTE_LABEL = emoteMap((e) => e.label);
/** data/local-assets.json group of an emote's art (`emoticon/<dir>`), or null. A server-added set has no manifest group. */
export const emoteArtGroup = (id) => { const e = emoteInfo(id); return e ? `emoticon/${e.dir}` : null; };
/** Canonical URL of an emote's art (`/assets/local/emoticon/<dir>/<picId>.<ext>`, `ext` `png` unless the theme sets one,
 *  e.g. the animated 十年星扉动态 `.gif`), or null for unknown ids. Official art is extracted from a local client and
 *  also mirrored (data/assets.json); a server-added set ships only with the server. */
export const emoteArtPath = (id) => { const e = emoteInfo(id); return e ? `/assets/local/emoticon/${e.dir}/${e.picId}.${e.ext || 'png'}` : null; };
/** Every art URL of the server-added sets (`/assets/local/emoticon/<dir>/<picId>.png|.gif`, 36 files). No generated
 *  manifest lists them (they are not official art and not in the mirror), so the preload manifest would never fetch
 *  them: server/resources.js adds these URLs itself, tier essential, and sizes/hashes them from the files on disk. */
export const CUSTOM_EMOTE_ART = Object.freeze(ALL_EMOTE_CATALOG.filter((e) => e.custom).map((e) => emoteArtPath(e.id)));
export const EMOTE_COOLDOWN_MS = 1000; // activity_table autoChessData.constData.chatCD (s)
export const EMOTE_BUBBLE_MS = 3000;   // constData.chatTime (s): how long a bubble stays up
// 表情弹幕 (emote barrage, host console): a pulse is `g.emote { id, watch, count }` — it never shows a bubble, only the
// falling pictures over the watched board. The host console caps how many pictures one player may send per rolling
// second (0 = no cap). The client merges rapid clicks into one pulse, so `count` is bounded here as a sanity check.
export const EMOTE_BARRAGE_RATE_DEFAULT = 20;
export const EMOTE_BARRAGE_RATE_MAX = 1000;
export const EMOTE_BARRAGE_COUNT_MAX = 1000;
// A watcher switching to a teammate replays that teammate's last second of barrage (the 观战脉冲).
export const EMOTE_BARRAGE_REPLAY_MS = 1000;

// [ASSUMED] Remake-only field pings. They are ephemeral room events, independent of the official emote wheel.
export const PING_KINDS = Object.freeze(['attention', 'attack', 'danger', 'retreat', 'question', 'heart']);
export const PING_COOLDOWN_MS = 500;
export const PING_TTL_MS = 2500;
export const PING_KEEP = 32;

// [ASSUMED] Remake-only room text chat, requested by the owner; independent of the official emote wheel.
export const CHAT_MAX_CHARS = 200;
export const CHAT_HISTORY_LIMIT = 50;
export const CHAT_COOLDOWN_MS = 1000;
