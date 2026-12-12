// Client entry: boot (fonts, identity, socket), net → store wiring, router, global overlays.
//
// Router (derived from the store, no URL routes):
//   not entered            → Title
//   m.public.phase ≠ LOBBY → Game (screens/game.js: briefing / band draft / match / result by phase)
//   room.inMatch           → Game (match starting, m.public on its way)
//   in a room              → Room
//   otherwise              → Lobby
// Deep link `?room=CODE`: remembered at boot, auto-joined once the player has entered and the
// session is online (after a short grace period in case the server restores a room on resume).
// Reloading a tab that already passed the title re-enters automatically (sessionStorage flag) and
// resumes the server session with the saved token; stale room/match state is dropped if the
// server does not re-push it within RESTORE_GRACE_MS after `welcome`. Boot waits for
// `identity.init()` (which token this tab may use without stealing another live tab's session)
// before the first connect; a page restored from the back/forward cache reloads.
// A `welcome` with a NEW playerId (the server restarted / the session expired) while a room or match was on screen:
// toast 「服务器会话已重置，上一局模拟已结束」 (store.js sessionResetNotice) and return to the lobby with nothing stale.
//
// Shared modules are imported relatively ('../../shared/…' resolves to /shared/… in the browser).
// Multi-device support (ui/device.js + css/devices.css): feature classes on <html>, no page zoom, safe areas, rotation
// re-layout; ui/compat.js polyfills are imported before anything else.
// 干员调配 (DESIGN §16): an overlay over any route (<LoadoutHost/>, opened from lobby / room / briefing); its loadout is
// kept in sync with the server by installLoadoutSync (room.loadout after every welcome and edit), its 干员持有 tab's
// not-owned list (0.2.0 补位) by installOwnershipSync (room.ownership, likewise), the 自选编队 picks (0.2.0 DIY) by
// installDiySync (room.diy, likewise; it also keeps welcome.diyKitted for the picker).
// Game data: every text of the game is static data (/data/*.json) downloaded once per page; the in-match files are
// warmed in the background as soon as the player is in a room (warmGameData), before the match needs them.
// Language (ui/lang.js, docs/I18N.md): chosen before the first render (initLang); App re-renders on a switch (useLang).
// Server texts are translated on arrival: m.toast / m.ticker frames (msgid + params, or the text as a msgid; a
// config.broadcasts line from its id + args), error codes (ui/toasts.js describeError) and room.closed reasons.
// Cosmetic plugins (DESIGN §32 P1a): installContent (content.js) lays the room's visual set and the player's personal
// plugins over the art manifest every screen reads. Gameplay plugins (§32.6): installContentSet (content.js) downloads and
// checks a room's content set and makes it the data every screen and the battle runner read.

// Polyfills first (older Safari / Firefox ESR): every module evaluated after this one sees them.
import './ui/compat.js';
import { showReleaseNotes } from './ui/releaseNotes.js';
import { installAutoSkinRandom } from './ui/skins.js';
import { render } from '../vendor/preact.module.js';
import { useErrorBoundary, useLayoutEffect } from '../vendor/hooks.module.js';
import { html, UiHosts, Button, MicroLabel, closeAllDialogs } from './ui/components.js';
import { ChatPanel } from './ui/chat.js';
import { installChatSync } from './ui/chatStore.js';
import { AnnouncementBanner, AnnouncementHost } from './ui/announcement.js';
import { installSocial, SocialHost } from './ui/social.js';
import { announcementFromMessage } from '../../shared/announcements.js';
import { ConnectionBanner } from './ui/connBanner.js';
import { ToastHost, toast, toastError, describeError } from './ui/toasts.js';
import { net, identity, NetError } from './net.js';
import { store, useStore, shallowEqual, emptyMatch, selectRoute, sessionResetNotice, isSpectating } from './store.js';
import { data } from './data.js';
import { GAME_FILES } from './ui/gameComponents.js';
import { TitleScreen, sanitizeName } from './screens/title.js';
import { LobbyScreen, rememberRoom, parseRoomParam, joinKnown } from './screens/lobby.js';
import { RoomScreen, TrustedNotice } from './screens/room.js';
import { GameScreen } from './screens/game.js';
import { audio, installAudio } from './audio.js';
import { settingsStore, updateSettings } from './ui/settings.js';
import { setClientPreferencePolicy } from './clientPreferences.js';
import { ResourceHost } from './ui/resourcePanel.js';
import { syncResources, unsupportedReason } from './resources/index.js';
import { GuideHost } from './ui/guide.js';
import { installDeviceSupport, useFullscreen, useScreenWakeLock } from './ui/device.js';
import { pwaInstall } from './pwa.js';
import { battleRunner } from './battle/runner.js';
import { createReplayRecorder, replayStorage } from './battle/replayStore.js';
import { registerImportedAssetWorker } from './assetCache.js';
import { LoadoutHost } from './screens/loadout.js';
import { ThemeScreenHost } from './screens/themeScreen.js';
import { StatsHost, useStatsOpen } from './screens/stats.js';
import { PersonalDataHost, hasPersonalDataMigration } from './ui/personalDataPanel.js';
import { RecoveryHost, bootDomainGate } from './ui/domainRecovery.js';
import { markGameEntry } from './ui/domainRecoveryModel.js';
import { LobbyPluginHost } from './ui/pluginTag.js';
import { installRehearsal } from './battle/rehearsal.js';
import { recordId, recordResult, installStatsRecorder } from './ui/stats.js';
import { installSettingsViews, loadoutStore, installLoadoutSync, installOwnershipSync, installDiySync, installSkinsSync, installCardSync, installCardArtSync, installAvatarSync } from './ui/loadoutSync.js';
import { installNamecardSync } from './ui/namecards.js';
import { installBondPlanSync } from './ui/bondPlan.js';
import { installIllustSync } from './ui/customIllust.js';

import { startBuildGuard, fetchBuild } from './ui/buildGuard.js';
import { initLang, useLang, tickerText } from './ui/lang.js';
import { t, N_, translateWire } from '../../shared/i18n.js';
import { PING_KEEP } from '../../shared/constants.js';
import { isSharedAvatar } from '../../shared/avatar.js';
import { recordError, installTrafficMeter } from './diag.js';
import { validPing } from './ui/fieldPings.js';
import { installContent, installContentSet, installLobbyPlugins } from './content.js';
import { cosmetics } from './cosmetics.js';

import { sanitizeVersions, lobbyVersion, roomVersion, isDefaultVersion, matchFrameVersion, musicSeason, seasonOf, startupVersion } from './versions.js';
import { CoveredVersionVote } from './ui/versionVote.js';
import { isCombatPhase } from './ui/gameLogic/phases.js';
import { preloadBootArt } from './ui/protocolBoot.js';

const RESTORE_GRACE_MS = 1500;
const JOIN_DELAY_MS = 350;
const TICKER_KEEP = 20;
const EMOTE_KEEP = 20;

const SCREENS = { title: TitleScreen, lobby: LobbyScreen, room: RoomScreen, game: GameScreen };

/** Copy of a server message without transport fields. */
function payload(msg) {
  const { t, rid, ...rest } = msg; // eslint-disable-line no-unused-vars
  return rest;
}

function clearRoomParam() {
  try {
    const url = new URL(location.href);
    if (!url.searchParams.has('room')) return;
    url.searchParams.delete('room');
    history.replaceState(history.state, '', url.pathname + (url.search || '') + url.hash);
  } catch { /* ignore */ }
}

// ---- net → store wiring ---------------------------------------------------------------------------

let seq = 0;
let welcomeAt = 0;
let roomStateAt = 0;
let matchAt = 0;
let restoreTimer = null;
let joinTimer = null;
let joinInFlight = false;
/** The rehearsal installer (battle/rehearsal.js): its tasks follow the match on screen (see wireNet's store hook). */
let rehearsal = null;

function clearPendingJoin() {
  store.patch('ui', { pendingJoin: null });
  clearRoomParam();
}

/** Auto-join the deep-linked room once entered + online (idempotent). */
function schedulePendingJoin() {
  clearTimeout(joinTimer);
  joinTimer = setTimeout(async () => {
    const s = store.get();
    const code = s.ui.pendingJoin;
    if (!code || joinInFlight || !s.session.entered || net.status !== 'online') return;
    if (s.room) {
      if (s.room.code !== code) toast(t('你已在其他同盟中，请先离开当前同盟'), 'warn');
      clearPendingJoin();
      return;
    }
    joinInFlight = true;
    try {
      await joinKnown('room.join', code);
    } catch (err) {
      toastError(err);
    } finally {
      joinInFlight = false;
      clearPendingJoin();
    }
  }, JOIN_DELAY_MS);
}

/** End the post-resume "syncing" state early once the server re-pushed what we were showing. */
function maybeFinishRestore() {
  const s = store.get();
  if (!s.ui.restoring) return;
  const roomOk = !s.room || roomStateAt >= welcomeAt;
  const matchOk = !s.match.public || matchAt >= welcomeAt || !s.room?.inMatch;
  if (roomOk && matchOk) {
    clearTimeout(restoreTimer);
    store.patch('ui', { restoring: false });
  }
}

/**
 * Leave whatever room / match was on screen for the lobby with nothing stale left behind: open imperative dialogs,
 * the post-resume restore timer, ticker lines and emote bubbles of the old match (the battle runner and the 暂离 flag
 * follow the store themselves).
 */
let activeReplayRecorder = null;

function backToLobby() {
  identity.rememberMatch(null);
  clearTimeout(restoreTimer);
  activeReplayRecorder?.reset();
  const s = store.get();
  if (s.room || s.match.public) closeAllDialogs();
  store.set({ room: null, roomAvatars: null, avatarCache: {}, match: emptyMatch(), ticker: [], emotes: [], pings: [] });
  store.patch('ui', { restoring: false });
}

/** The unofficial plugins a server counts in welcome / /healthz `content.plugins` (absent: none — DESIGN §32 P1a). */
const pluginCount = (content) => (content && Number.isInteger(content.plugins) && content.plugins > 0 ? content.plugins : 0);

function onWelcome(msg) {
  setClientPreferencePolicy(msg.clientPreferences);
  pwaInstall.setEnabled(msg.showPwaInstall !== false);
  identity.saveToken(msg.token);
  identity.rememberMatch(null);
  const prev = store.get();
  const prevId = prev.me.playerId;
  const name = typeof msg.name === 'string' && msg.name ? msg.name : prev.me.name;
  identity.saveName(name);
  store.set({
    me: { playerId: msg.playerId ?? null, name, token: typeof msg.token === 'string' ? msg.token : null },
    // the server's content identity (DESIGN §32): the diagnostics name it (diag.js contentLine)
    content: msg.content && typeof msg.content.vanilla === 'string' ? { vanilla: msg.content.vanilla } : null,
    // how many unofficial plugins it has (P1a — absent: none; content.js fetches the catalogue only when there are some)
    installedPlugins: pluginCount(msg.content),
    installedNotices: msg.content?.notices === true,
    testMode: msg.testMode === true,
    versions: sanitizeVersions(msg.versions),
    roomCreation: msg.roomCreation || null,
    // 主机控制台 (表情弹幕 / 信号条): an absent key is the default (on / on / 20 per second)
    emoteBarrage: msg.emoteBarrage !== false,
    signalBar: msg.signalBar !== false,
    emoteBarrageRate: Number.isInteger(msg.emoteBarrageRate) && msg.emoteBarrageRate >= 0 ? msg.emoteBarrageRate : 20,
  });
  welcomeAt = Date.now();

  if (prevId != null && prevId !== msg.playerId) {
    // A brand-new server session (the server restarted — crashed / killed, so no room.closed arrived — or this session
    // expired on it): whatever we showed before is gone — back to the lobby cleanly and say why.
    const notice = sessionResetNotice(prev, msg.playerId);
    backToLobby();
    if (notice) toast(t(notice), 'warn', { ttl: 7000 });
  } else if (prev.room || prev.match.public) {
    // Resumed session: the server re-pushes room/match state; drop whatever it doesn't.
    store.patch('ui', { restoring: true });
    clearTimeout(restoreTimer);
    restoreTimer = setTimeout(() => {
      const s = store.get();
      const patch = {};
      if (s.room && roomStateAt < welcomeAt) { patch.room = null; patch.roomAvatars = null; patch.avatarCache = {}; }
      if (s.match.public && matchAt < welcomeAt) patch.match = emptyMatch();
      store.set(patch);
      store.patch('ui', { restoring: false });
    }, RESTORE_GRACE_MS);
  }
  schedulePendingJoin();
}

function onRoomState(msg) {
  const room = payload(msg);
  roomStateAt = Date.now();
  const myId = store.get().me.playerId;
  const seats = Array.isArray(room.seats) ? room.seats : [];
  if (myId != null && seats.length && !seats.some((s) => s && s.playerId === myId) && !isSpectating(room, myId)) {
    // We are no longer seated (kicked / left elsewhere) — neither in a player seat nor a spectator seat.
    if (store.get().room) toast(t('你已不在该同盟中'), 'warn');
    store.set({ room: null, roomAvatars: null, avatarCache: {}, match: emptyMatch(), pings: [] });
    return;
  }
  const prevRoom = store.get().room;
  // A (new) match starts: forget the previous match's state so stale results never show.
  if (room.inMatch && !(prevRoom && prevRoom.inMatch && prevRoom.code === room.code)) store.set({ match: emptyMatch(), pings: [] });
  if (prevRoom && prevRoom.code === room.code && !room.inMatch && roomVersion(prevRoom) !== roomVersion(room) && store.get().match.public) store.set({ match: emptyMatch(), pings: [] });
  const newRoom = prevRoom?.code !== room.code && !prevRoom?.inMatch && !room.inMatch;
  store.set({ room, ...(newRoom ? { roomAvatars: null, avatarCache: {} } : {}) });
  identity.rememberMatch(room.inMatch && seats.some((seat) => seat?.playerId === myId)
    ? { name: store.get().me.name, code: room.code || '' } : null);
  if (room.mode === 'coop' && typeof room.code === 'string') rememberRoom(room.code, room.test === true);
  maybeFinishRestore();
}

const CLOSE_REASON = {
  // 'timeout' = this player was removed after staying disconnected past the lobby grace (server/lobby.js)
  host_left: N_('创建者已离开，同盟已解散'), timeout: N_('由于长时间断开连接，你已离开同盟'), empty: N_('同盟已解散'),
  kicked: N_('你已被移出同盟'), ended: N_('模拟已结束'), expired: N_('同盟已过期'), shutdown: N_('服务器维护中，同盟已关闭'),
};

function wireNet() {
  installSocial();
  net.on('status', (snap) => {
    if (snap.status !== 'online') store.set({ matchmaking: { status: 'idle' }, matchmakingCounts: null, matchmakingVersions: null, matchmakingFeatures: null });
    const cur = store.get().connection;
    store.set({
      connection: {
        status: snap.status, ping: snap.ping, attempt: snap.attempt, retryAt: snap.retryAt,
        lastError: snap.lastError, everOnline: cur.everOnline || snap.status === 'online',
      },
    });
  });
  net.on('clock', (c) => store.set({ clock: { offset: c.offset, rtt: c.rtt, synced: c.synced } }));
  net.on('welcome', onWelcome);
  net.on('helloError', (err) => {
    if (err.code === 'SESSION_IN_USE') identity.rejectToken();
    toastError(err);
  });
  net.on('replaced', () => toast(t('该身份已在其他页面登录，本页已断开'), 'warn', { ttl: 6000 }));
  net.on('unhandledError', (err) => toastError(err));
  net.on('room.state', onRoomState);
  net.on('room.likes', msg => {
    const { room, match } = store.get();
    if (!room || room.inMatch || !match.result || !msg.matchId || match.public?.matchId !== msg.matchId) return;
    store.patch('match', { likes: payload(msg) });
    if (msg.from) toast(t('{name} 赞了你', { name: msg.from }), 'info');
  });
  net.on('room.avatars', message => {
    const state = store.get();
    if (message.code !== state.room?.code && !(state.room?.inMatch && message.code === state.roomAvatars?.code)) return;
    const avatars = Object.fromEntries(Object.entries(message.avatars || {}).filter(([, avatar]) => avatar && isSharedAvatar(avatar)));
    // The frame is a full snapshot: replacing by playerId also removes avatars deleted during the match.
    store.set({ roomAvatars: { code: message.code, avatars }, avatarCache: avatars });
  });
  net.on('match.state', msg => { store.set({ matchmaking: payload(msg) }); if (msg.error) toastError({ code: msg.error }); });
  net.on('match.found', msg => store.set({ matchmaking: { ...payload(msg), status: 'found' } }));
  net.on('match.counts', msg => {
    const byVersion = msg.byVersion == null ? null : { ...msg.byVersion };
    if (byVersion) for (const version of store.get().versions || [{ id: lobbyVersion(store.get()) }]) {
      const exact = byVersion[version.id] || { total: 0, byDifficulty: {} };
      const byDifficulty = { ...exact.byDifficulty };
      for (const [difficulty, count] of Object.entries(msg.anyVersion?.byDifficulty || {})) {
        if (msg.offered?.[version.id] && !msg.offered[version.id].includes(difficulty)) continue;
        byDifficulty[difficulty] = (byDifficulty[difficulty] || 0) + count;
      }
      const anyDifficulty = (exact.anyDifficulty || 0) + (msg.anyVersion?.anyDifficulty || 0);
      for (const difficulty of msg.offered?.[version.id] || Object.keys(byDifficulty)) byDifficulty[difficulty] = (byDifficulty[difficulty] || 0) + anyDifficulty;
      byVersion[version.id] = { total: exact.total + (msg.anyVersion?.anyDifficulty || 0)
        + Object.entries(msg.anyVersion?.byDifficulty || {}).filter(([d]) => !msg.offered?.[version.id] || msg.offered[version.id].includes(d)).reduce((sum, [, n]) => sum + n, 0), byDifficulty };
    }
    store.set({ matchmakingCounts: byVersion, matchmakingVersions: msg.offered ?? null, matchmakingFeatures: msg.features ?? {} });
  });
  net.on('site.announcement', (message) => store.set({ announcement: announcementFromMessage(message) }));
  net.on('site.settings', (message) => {
    if (Object.hasOwn(message, 'clientPreferences')) setClientPreferencePolicy(message.clientPreferences);
    pwaInstall.setEnabled(message.showPwaInstall);
    if (Object.hasOwn(message, 'roomCreation')) store.set({ roomCreation: message.roomCreation });
    // 表情弹幕 / 信号条 (host console): live, no reload — an open match re-renders its signal bar in place
    const patch = {};
    if (Object.hasOwn(message, 'emoteBarrage')) patch.emoteBarrage = message.emoteBarrage !== false;
    if (Object.hasOwn(message, 'signalBar')) patch.signalBar = message.signalBar !== false;
    if (Object.hasOwn(message, 'emoteBarrageRate')) patch.emoteBarrageRate = Number.isInteger(message.emoteBarrageRate) && message.emoteBarrageRate >= 0 ? message.emoteBarrageRate : 20;
    if (Object.keys(patch).length) store.set(patch);
  });
  net.on('room.closed', (msg) => {
    backToLobby();
    const known = Object.hasOwn(CLOSE_REASON, String(msg.reason)) ? CLOSE_REASON[msg.reason] : null;
    toast(known ? t(known) : typeof msg.reason === 'string' && msg.reason.length < 60 ? t('同盟已关闭：{reason}', { reason: msg.reason }) : t('同盟已关闭'), 'warn');
  });
  net.on('m.public', (msg) => {
    matchAt = Date.now();
    const prev = store.get().match.public;
    const cut = msg.replayCuts?.at(-1), previousCut = prev?.replayCuts?.at(-1);
    if (cut && (cut[0] !== previousCut?.[0] || cut[1] !== previousCut?.[1])) {
      activeReplayRecorder?.applyRewind(msg.replayCuts);
    }
    if (prev?.phase !== msg.phase || prev?.round !== msg.round) store.set({ pings: [] });
    store.patch('match', { public: payload(msg) }); maybeFinishRestore();
  });
  net.on('m.private', (msg) => { matchAt = Date.now(); store.patch('match', { private: payload(msg) }); });
  net.on('m.layer', (msg) => {
    const s = store.get();
    if (selectRoute(s) === 'game' && msg.playerId === s.me?.playerId) audio.layerGain(msg.bondId, msg.add);
  });
  // Client-side battle replay recorder (captures b.start specs, exact-tick b.pool/b.end, and outcomes).
  const replayRecorder = battleRunner ? createReplayRecorder(battleRunner, {
    getState: () => {
      const s = store.get();
      return {
        pub: s.match.public,
        room: s.room,
        myId: s.me.playerId,
        content: s.room?.content ?? null,
        version: s.room ? roomVersion(s.room) : matchFrameVersion({ public: s.match.public }),
      };
    },
  }) : null;
  activeReplayRecorder = replayRecorder;
  let warnedReplayId = null;

  net.on('m.field', (msg) => store.patch('match', { field: payload(msg) }));
  net.on('m.result', (msg) => {
    const res = payload(msg);
    store.patch('match', { result: res });
    // 本机统计 (PR #323): every arrival, including the lobby's result replay after a reconnect / reload —
    // replays dedupe by content id inside recordResult (spectator seats' copies build no record at all)
    // (`vs`: the room's cosmetic plugins, recorded — such a match still counts as the original game: ui/stats.js)
    // (`content`: the room's content set when it played gameplay plugins — such a match is unofficial: ui/stats.js)
    const s = store.get();
    const version = s.room ? roomVersion(s.room) : matchFrameVersion({ result: res, public: s.match.public });
    if (s.room?.test !== true && s.match.public?.test !== true) {
      recordResult(res, { myId: s.me.playerId, roomMode: s.room?.mode ?? null, vs: s.room?.content?.vs ?? null, content: s.room?.content ?? null, version: isDefaultVersion(version) ? null : version, now: Date.now() });
      if (replayRecorder && settingsStore.get().autoSaveReplay !== false) {
        const warnOnce = (text) => {
          const id = recordId(res, s.me.playerId);
          if (warnedReplayId === id) return;
          warnedReplayId = id;
          toast(text, 'warn', { ttl: 6000 });
        };
        try {
          const pkg = replayRecorder.finalize(res, {
            pub: s.match.public,
            selfId: s.me.playerId,
            content: s.room?.content ?? null,
            version: isDefaultVersion(version) ? null : version,
          });
          if (pkg) replayStorage.save(pkg).then(saved => {
            if (!saved) warnOnce(t('战斗回放未保存，请检查本机存储空间和浏览器权限。'));
          });
        } catch (err) {
          warnOnce(t('战斗回放录制失败（{code}）', { code: err?.code || 'replay-invalid' }));
        }
      } else {
        replayRecorder?.reset();
      }
    } else {
      replayRecorder?.reset();
    }
  });
  net.on('m.toast', (msg) => {
    const kind = ['info', 'success', 'warn', 'error'].includes(msg.kind) ? msg.kind : 'info';
    // msgid + params (server ≥ 0.2.0) or the text itself as a msgid, in the current language
    toast(translateWire(msg), kind);
  });
  net.on('m.ticker', (msg) => {
    if (typeof msg.text !== 'string') return;
    const text = tickerText(msg);
    // type, player + the round it came in: a BOSS_HIT line is dropped once its boss round is over and superseded by the
    // same player's next one (ui/ticker.js tickerLineLive / tickerSupersedes)
    const type = typeof msg.type === 'string' ? msg.type : null;
    const playerId = typeof msg.playerId === 'string' ? msg.playerId : null;
    // its broadcast priority: the strip plays the highest first (ui/ticker.js enqueueTickerLines)
    const priority = Number.isFinite(msg.priority) ? msg.priority : 0;
    store.set((s) => ({ ticker: [...s.ticker.slice(-(TICKER_KEEP - 1)), { id: ++seq, text, at: Date.now(), type, playerId, round: s.match?.public?.round ?? null, priority }] }));
  });
  net.on('m.emote', (msg) => {
    // 表情弹幕: `watch` is the board the pictures fall on, `count` the clicks the sender's 200 ms pulse merged, `all`
    // the server's 联防 broadcast (every screen plays it). An ordinary 交流 emote carries none of them (a bubble).
    const watch = typeof msg.watch === 'string' && msg.watch ? msg.watch : null;
    const count = Number.isInteger(msg.count) && msg.count > 0 ? Math.min(msg.count, 1000) : 1;
    store.set((s) => ({ emotes: [...s.emotes.slice(-(EMOTE_KEEP - 1)), { seq: ++seq, playerId: msg.playerId, id: msg.id, at: Date.now(), watch, count, all: msg.all === true }] }));
  });
  net.on('m.ping', (msg) => {
    if (!validPing(msg)) return;
    store.set((s) => ({ pings: [...s.pings.slice(-(PING_KEEP - 1)), { ...payload(msg), seq: ++seq, at: Date.now() }] }));
  });

  // Entering (title → lobby) while already online also needs the deep-link join.
  store.subscribe((s, prev) => {
    if (s.session.entered && !prev.session.entered) schedulePendingJoin();
    // in a room (co-op or solo, also a resumed one) a match is near: its data starts downloading
    if (s.room && !prev.room) warmGameData();
    // the match on screen is over (left, closed, kicked, a new session): a rehearsal task of it is dead, and the frame
    // that cancels it may never arrive (a disposed match sends nothing) — the page stops what it is running itself
    if (selectRoute(prev) === 'game' && selectRoute(s) !== 'game') rehearsal?.clear();
  });
}

/**
 * Download every data file of the match UI (gameComponents GAME_FILES: operators, skills, bonds, items, enemies, 特质 …)
 * in the background once the player is in a room — a match is near (the lobby alone never downloads them). The game's
 * texts are static data loaded once per page — never fetched during a match — and the match screen waits for these
 * files, so with them warmed it opens at once and no text ever appears late (user playtest #3 item 9). Idempotent (the
 * data store shares each file's promise).
 */
function warmGameData() {
  // a room with gameplay plugins: content.js downloads its content set's files instead (DESIGN §32.6)
  const go = () => { const room = store.get().room; if (room?.content?.vanilla === false) return; if (room?.version) { data.load('assets').then(() => preloadBootArt(), () => {}); return; } data.loadAll(GAME_FILES).then(() => preloadBootArt(), () => {}); };
  if (typeof globalThis.requestIdleCallback === 'function') globalThis.requestIdleCallback(go, { timeout: 2500 });
  else setTimeout(go, 600);
}

// ---- UI chrome (the connection banner lives in ui/connBanner.js) -----------------------------------

function ScreenCrashed({ error, reset }) {
  return html`<div class="screen crash">
    <div class="crash__box brackets">
      <${MicroLabel} tone="mint">SYSTEM FAULT<//>
      <h2>${t('界面发生错误')}</h2>
      <p class="t-lo">${String(error?.message || error).slice(0, 200)}</p>
      <${Button} variant="primary" icon="refresh" onClick=${reset}>${t('重新加载界面')}<//>
    </div>
  </div>`;
}

function App() {
  const route = useStore(selectRoute);
  const combatActive = useStore(s => selectRoute(s) === 'game' && s.room?.inMatch === true && !s.match?.result && isCombatPhase(s.match?.public?.phase));
  const fullscreenWakeLock = useStore(s => s.fullscreenWakeLock, Object.is, settingsStore);
  const fullscreenActive = useFullscreen();
  useScreenWakeLock(combatActive || (fullscreenWakeLock && fullscreenActive));
  useLang(); // a language switch re-renders the whole tree in place
  const [error, resetError] = useErrorBoundary((err) => console.error('[ui] screen crashed', err));
  const Screen = SCREENS[route] || LobbyScreen;
  const resources = useStore((s) => s, shallowEqual, settingsStore);
  const homeSeason = useStore(s => seasonOf(route === 'title' ? startupVersion(s) : lobbyVersion(s)));
  const homeAccent = resources.homeAccent === 'version' ? (homeSeason === 'act3autochess' ? 'red' : 'mint') : resources.homeAccent;
  useLayoutEffect(() => {
    const root = document.documentElement;
    if (route === 'title' || route === 'lobby') root.dataset.homeAccent = homeAccent;
    else delete root.dataset.homeAccent;
    return () => { delete root.dataset.homeAccent; };
  }, [route, homeAccent]);
  // the backdrop comes after the screen (its z-index keeps it under): theme.css hides it under a screen that paints all of
  // itself with a sibling rule (§37.413)
  return html`<div class="app-root">
    ${error ? html`<${ScreenCrashed} error=${error} reset=${resetError} />` : html`<${Screen} key=${route} />`}
    <div class="app-bg" aria-hidden="true"></div>
    ${route !== 'game' ? html`<${ChatPanel} />` : null}
    <${AnnouncementBanner} /><${AnnouncementHost} />
    <${SocialHost} />
    <${TrustedNotice} />
    <${ConnectionBanner} />
    <${ToastHost} />
    <${UiHosts} />
    <${GuideHost} />
    <${LoadoutHost} />
    <${LobbyPluginHost} />
    <${StatsHost} />
    <${ThemeScreenHost} />
    <${VoteOverOverlays} />
    <${PersonalDataHost} />
    <${RecoveryHost} />
    <${ResourceHost} enabled=${resources.preload} optional=${resources.preloadOptional} dynamic=${resources.preloadDynamic} onDynamic=${(preloadDynamic) => updateSettings({ preloadDynamic })} voiceLang=${resources.preloadVoiceLang}
      onChange=${(preload) => updateSettings({ preload })} onOptional=${(preloadOptional) => updateSettings({ preloadOptional })}
      onVoiceLang=${(preloadVoiceLang) => updateSettings({ preloadVoiceLang })} />
  </div>`;
}

function VoteOverOverlays() { const lo = useStore(s => !!s.open, Object.is, loadoutStore); const st = useStatsOpen(); return html`<${CoveredVersionVote} covered=${lo || st} />`; }

// ---- boot -----------------------------------------------------------------------------------------

async function waitForFonts(ms) {
  const fonts = document.fonts;
  if (!fonts || typeof fonts.load !== 'function') return;
  const loads = [
    fonts.load('900 1em "Noto Sans SC"', '卫戍协议盟约'), // i18n-ignore (font sample)
    fonts.load('700 1em "Noto Sans SC"', '开始'), // i18n-ignore (font sample)
    fonts.load('700 1em Bender', '0123456789'),
    fonts.load('700 1em Rajdhani', '0123456789'),
  ].map((p) => p.catch(() => null));
  await Promise.race([Promise.all(loads), new Promise((r) => setTimeout(r, ms))]);
}

function installGlobalErrorHandlers() {
  window.addEventListener('unhandledrejection', (ev) => {
    const err = ev.reason;
    // Media autoplay/abort rejections (audio.play() before a user gesture, interrupted loads) are
    // expected browser behaviour, not app errors: log quietly, never toast.
    if (err && (err.name === 'NotAllowedError' || err.name === 'AbortError')) { console.warn('[app] ignored rejection', err.name); return; }
    console.error('[app] unhandled rejection', err);
    recordError('rejection', err);
    if (err instanceof NetError) toastError(err);
    else toast(t('发生意外错误：{error}', { error: describeError(err) }).slice(0, 120), 'error');
  });
  window.addEventListener('error', (ev) => {
    if (!(ev instanceof ErrorEvent)) return; // resource load errors are not script errors
    console.error('[app] uncaught error', ev.error || ev.message);
    recordError('error', ev.error || ev.message, ev.error ? null : `${ev.filename || '?'}:${ev.lineno || 0}:${ev.colno || 0}`);
  });
}

async function boot() {
  if (await bootDomainGate()) return;
  const installPolicyReady = fetchBuild((...args) => fetch(...args), {
    onHealth: h => { pwaInstall.setEnabled(h.siteSettings?.showPwaInstall); setClientPreferencePolicy(h.siteSettings?.clientPreferences); },
  });
  installChatSync({ net, store });
  installGlobalErrorHandlers();
  // what this page downloads, by category, for the 问题反馈 report's traffic line (diag.js; nothing is sent anywhere)
  installTrafficMeter();
  // touch / hover / fullscreen classes, zoom-gesture blocking, rotation re-layout (ui/device.js, css/devices.css)
  installDeviceSupport();
  // Hashed art a player imported. HTTPS or localhost only; a failure here must not stop boot.
  void registerImportedAssetWorker();
  // A page restored from the back/forward cache has a dead socket and a stale token choice: start over.
  window.addEventListener('pageshow', (ev) => { if (ev.persisted) location.reload(); });
  // Pick this tab's reconnect token (asks other live tabs; ≤150 ms) while fonts load.
  const identityReady = identity.init();

  const pendingJoin = parseRoomParam(location.search);
  const savedName = sanitizeName(identity.loadName());
  const entered = identity.wasEntered() && !!savedName;
  if (entered && !hasPersonalDataMigration) markGameEntry();
  store.set((s) => ({
    me: { ...s.me, name: savedName },
    session: { entered },
    ui: { ...s.ui, pendingJoin },
  }));

  wireNet();
  const syncPreload = (s) => { if (!unsupportedReason()) void syncResources(s.preload, s.preloadOptional, s.preloadVoiceLang, s.preloadDynamic); };
  settingsStore.subscribe(syncPreload); syncPreload(settingsStore.get());
  installStatsRecorder(store); // follows the match on screen, so a 放弃模拟 can be recorded (ui/stats.js)
  // Register content-set sync before the pref syncs so room.contentReady is always sent before room.loadout / room.diy
  // when entering a room whose modded/version content set is already ready from lobby preview.
  installContent({ toast });
  installContentSet({ toast });
  installLobbyPlugins({ net, toast });
  // the loadout / 干员持有 / 自选 settings by operator, shown for the data on screen (DESIGN §35.23; a v1 store migrates)
  installSettingsViews();
  installLoadoutSync({ net });
  installSkinsSync({ net });
  installAutoSkinRandom(store);
  installBondPlanSync({ net });
  installNamecardSync({ net });
  installOwnershipSync({ net });
  installDiySync({ net });
  installCardSync({ net });
  installCardArtSync({ net });
  installAvatarSync({ net });
  installIllustSync({ net });
  // 干员皮肤 (docs/SKINS.md): keeps the server's copy of this browser's chosen appearances current (room.skins), from
  // ui/skins.js' own store — its 皮肤 section is rendered by screens/loadout.js.
  // A bot prep's layout rehearsal the server offers this host's browser (DESIGN §14, SP_BOT_REHEARSAL=host on the
  // server): a same-origin module Worker simulates the candidates off the main thread and answers with its pick; a
  // browser that cannot run one answers `error` and the server rehearses itself. Nothing happens while the server
  // does not delegate. A gameplay-plugin room is never offered (the server keeps that rehearsal).
  rehearsal = installRehearsal({ net });
  net.attachBrowserHooks();
  // Audio: unlock on first gesture, BGM follows the route / match phase (js/audio.js).
  // a cosmetic plugin's sound that will not load falls back like its art (content.js, DESIGN §32 P1a)
  installAudio({ getManifest: () => data.get('assets'), subscribe: store.subscribe, getState: store.get, selectRoute, seasonOf: musicSeason, settings: settingsStore.get(),
    onFailed: (url) => cosmetics.fail(url) });
  // …and the music follows the art: the screen's track again when the cosmetic layers change its URLs.
  // installAudio runs before assets load, so the seasons key is chosen again once the manifest is in: a version id
  // only when that file lists audio.seasons[<id>] (versions.js musicSeason). A missing file leaves the key alone.
  cosmetics.subscribe(() => audio.refreshBgm());
  data.subscribe((name) => {
    if (name !== 'assets') return;
    const manifest = data.get('assets');
    if (!manifest || typeof manifest !== 'object') return;
    audio.setSeason(musicSeason(store.get(), manifest));
  });
  data.load('assets').catch(() => {});
  // Warm the data cache in the background (missing files are tolerated).
  data.loadAll('config').catch(() => {});
  // Optional local-client art manifest (emotes, tutorial pages, official UI sprites; DESIGN §13).
  data.load('local').catch(() => {});

  const connectWhenReady = identityReady.then(() => {
    if (entered) net.setName(savedName);
    else net.connect();
  });
  // the language (and its UI translations) before the first render: no Chinese flash for an English player
  const langReady = initLang().catch((err) => console.warn('[app] language setup failed', err));
  await Promise.all([waitForFonts(1200), connectWhenReady, langReady, installPolicyReady]);
  const root = document.getElementById('app');
  render(html`<${App} />`, root);

  const splash = document.getElementById('boot');
  if (splash) {
    splash.classList.add('is-done');
    setTimeout(() => splash.remove(), 300);
  }
  const readNotes = (url) => fetch(url, { cache: 'no-store' }).then((r) => r.ok ? r.json() : null).catch(() => null);
  Promise.all([readNotes('/release-notes.json'), readNotes('/upstream-release-notes.json')]).then(([extension, upstream]) =>
    showReleaseNotes(extension, { upstream, preferences: settingsStore.get(), chineseOnly: document.documentElement.lang !== 'zh-CN' })).catch(() => {});
  globalThis.__SP__ = { store, net, data, version: 1 };
  // A page keeps the modules it imported at load time for its whole lifetime, so a deploy cannot reach an open tab
  // (ui/buildGuard.js): watch `/healthz.build`. Outside a match the page reloads itself; during a match the guard says
  // so instead (the connection banner offers 刷新页面) and reloads once the match — settlement screen included — is over,
  // so a running game is never thrown away.
  try {
    startBuildGuard({
      inMatch: () => selectRoute(store.get()) === 'game',
      onStale: ({ waiting }) => { if (waiting) store.patch('ui', { buildStale: true }); },
      // the same /healthz names how many plugins the server has: the title screen shows it before any hello
      onHealth: (h) => {
        pwaInstall.setEnabled(h.siteSettings?.showPwaInstall);
        setClientPreferencePolicy(h.siteSettings?.clientPreferences);
        const n = pluginCount(h.content), notices = h.content?.notices === true;
        if (n !== store.get().installedPlugins || notices !== store.get().installedNotices) store.set({ installedPlugins: n, installedNotices: notices });
      },
    });
  } catch (err) {
    console.warn('[app] build guard failed to start', err);
  }
}

boot().catch((err) => {
  console.error('[app] boot failed', err);
  const el = document.getElementById('boot-err');
  if (el) el.textContent = t('启动失败，请刷新页面重试');
});
