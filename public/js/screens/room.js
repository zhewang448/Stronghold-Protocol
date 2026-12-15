import { VersionPicker } from '../ui/versionPicker.js';
import { roomSeatPages } from '../ui/roomSeatPages.js';
import { VersionVote } from '../ui/versionVote.js';
import { DEFAULT_VERSION, roomVersion, serverDefaultVersion, versionLabel, needsContent, offeredDifficulties, soloTimedOf, soloTimeMsgid, ladderModes, ladderPick, seasonOf } from '../versions.js';
import { useAccount, AccountTag } from '../ui/accounts.js';
import { useCustomIllust, useOwnIllust, ownIllustSnapshot, removeOwnIllust } from '../ui/customIllust.js';
import { IllustDialog } from '../ui/illustPicker.js';
import { CardArtImage, CardArtDialog, cardArtKey, setCardArtScope } from '../ui/cardArt.js';
import { sharedCardArt } from '../../../shared/cardArt.js';
import { TrophyBadge } from '../ui/trophies.js';
import { isOwnerName, decorateOwnerName } from '../ui/ownerName.js';
import { enabled as federationEnabled, currentNode } from '../federation.js';
// Room screen (同盟等待室). 2026-10-13 (the owner's request: the event's room, video 5:22–6:29): tall seat cards side by
// side — a portrait per doctor (名片干员: the player's own pick — room.card, room.state seats[].card; one's own screen shows
// it at once, the others once the server takes room.card — else an operator chosen from the player id), 创建者, 已就绪 / 准备中
// / 失去信号, the name plate with the account avatar and #tag, the host's 移出; an empty seat is 邀请 (copies the
// alliance key) or, while searching, a waiting glyph. Top: leave, the time waited, latency, 统计 / 设置 / 玩法说明, the
// alliance key with 复制 / 链接. Bottom: 干员调配, the status line, the 精确搜寻 | difficulty | ⚙ pill (the host picks the
// difficulty in 选择模拟协议 over the room and keeps 私密房间 / 人数上限 / AI 队友最后选择 / 无限火力 branch under ⚙),
// 开始搜寻 and 开始模拟 (host) or 准备就绪. 开始搜寻 runs the server's room queue (match.queue: same mode and
// difficulty/version) and keeps it running until stopped, changed, disconnected or full. The server owns the queue;
// clients never periodically re-enqueue. Everybody sees 搜寻中 (ui/matchFlow.js), then 搜寻成功 when the seats fill or a player
// arrives through match.found. 人数上限 only shows when shared/constants.js allows more than DEFAULT_SEATS.
// Motion (the event's, css tr-*): the room comes up from black card by card and fades out when left; a doctor turning
// 已就绪 flashes green; 选择模拟协议, ⚙, 搜寻中 and 搜寻成功 stay mounted while they fade out (ui/transitions.js).
//
// Start rule (server/lobby.js): room.start needs every *other* human connected and ready; the
// host's start counts as the host's ready. So 开始模拟 is enabled exactly then and sends room.start
// alone (no separate room.ready round trip that could leave the host "ready" after a failed start).
// Solo rooms show a single seat.
// Spectator seats (community report #26, a remake feature): a co-op room with spectators shows the 观战席 strip under
// the seats — names, offline marks, the host's ✕ (room.removeSpectator) — and a spectator's own view swaps the ready
// button for 观战中 and offers 入座 (room.join of the room) while a player seat is free.
// Plugins (DESIGN §32 P1a): the tag under the title — 「原版」 or 「插件 ×N」 — opens the 插件 panel (ui/pluginPanel.js:
// the host switches the room's plugins, everybody else reads them). With gameplay plugins (§32.6: a content set of its
// own — the tag reads 「非官方」 too) every seat shows whether its page has loaded and checked the room's content
// (seats[].content: 载入中 / 就绪 / 校验失败), 准备就绪 and 开始模拟 wait for it (the server refuses them before:
// CONTENT_NOT_READY), and a plugin mode the host chose shows beside the difficulty.
// Texts go through t() (docs/I18N.md).

import { useEffect, useMemo, useRef, useState } from '../../vendor/hooks.module.js';
import { DIFFICULTIES, DIFFICULTY_NAMES, DIFFICULTY_COLORS, MAX_SPECTATORS } from '../../../shared/constants.js';
// seat counts through the namespace: the live constants (before the 10-seat package) have MAX_SEATS 4 and no DEFAULT_SEATS
import * as SEAT_CONST from '../../../shared/constants.js';
import { RANDOM_MODE, RANDOM_MODE_NAME } from '../../../shared/randomMode.js';
import {
  html, Button, Icon, MicroLabel, AvatarFrame, DifficultyIcon, Tooltip, confirmDialog, doctorNo, Spinner, Modal,
} from '../ui/components.js';
import { toast, toastError } from '../ui/toasts.js';
import { TestMark } from '../ui/testConsole.js';
import { copyText } from '../ui/clipboard.js';
import { GuideButton } from '../ui/guide.js';
import { openStats } from './stats.js';
import { openFriends } from '../ui/friends.js';
import { RoomInviteButton, PresenceSelector } from '../ui/social.js';
import { NameCardLayer, NameCardPickerHost, openNamecardPicker } from '../ui/namecards.js';
import { SettingsButton, useSettings } from '../ui/settings.js';
import { LoadoutButton } from './loadout.js';
import { PluginTag, isModdedRoom } from '../ui/pluginTag.js';
import { hasScriptConsent, rememberScriptConsent } from '../content.js';
import { net } from '../net.js';
import { store, useStore, shallowEqual, emptyMatch, isSpectating, serverNow, loadPref, savePref } from '../store.js';
import { data, useData, getConfig } from '../data.js';
import { chessAvatarUrl } from '../ui/assetUrls.js';
import { CARD_PREF, CARD_KEY, CARD_SKIN_KEY, cardStore, setCard, cardOperators, cardGroups, rosterOperators, seatPortrait, seatOperator, cardAvatarUrl, useSeatArt } from '../ui/seatArt.js';
import { C2S } from '../../../shared/protocol.js';
import { difficultyInfo, modeInfo, LadderList, ProtoCard, RegulationProtocol } from './lobby.js';
import { ProtocolScene } from '../ui/protocolScene.js';
import { SearchPanel, FoundPanel } from '../ui/matchFlow.js';
import { usePresence, useRise, afterLeave } from '../ui/transitions.js';
import { SpectatorPill } from '../ui/hud.js';
import { t, tc } from '../../../shared/i18n.js';
import { BondPlanBadge, BondPlanControl } from '../ui/bondPlan.js';
import { BondGlyph, RichText } from '../ui/gameComponents.js';
import { CONVENIENCE_DEFAULTS, roomConvenience } from '../../../shared/roomConvenience.js';
import { PoolOrder, poolOrderGroups } from '../ui/poolOrder.js';
import { GROUPED_POOL_MIN_PLAYERS } from '../../../shared/playerCapacity.js';
import { AnnouncementButton } from '../ui/announcement.js';

const MAX_SEATS = Number(SEAT_CONST.MAX_SEATS) || 4;
const DEFAULT_SEATS = Number(SEAT_CONST.DEFAULT_SEATS) || MAX_SEATS;

/**
 * Seats padded to the room's capacity (co-op 4, solo 1), each null or a seat record.
 * @param {any} room room.state payload
 * @returns {(null | {seat:number, playerId:any, name:string, isBot:boolean, ready:boolean, connected:boolean})[]}
 */
export function normalizeSeats(room) {
  const cap = room?.mode === 'solo' ? 1 : Math.min(MAX_SEATS, Math.max(DEFAULT_SEATS, Number(room?.maxSeats) || (Array.isArray(room?.seats) ? room.seats.length : DEFAULT_SEATS)));
  const src = Array.isArray(room?.seats) ? room.seats : [];
  const out = [];
  for (let i = 0; i < cap; i++) {
    const s = src[i];
    out.push(s && typeof s === 'object' ? { ...s, seat: Number.isInteger(s.seat) ? s.seat : i } : null);
  }
  return out;
}

/**
 * Derived room facts for the local player.
 * @param {any} room
 * @param {any} myId
 */
export function roomFacts(room, myId) {
  const seats = normalizeSeats(room);
  const occupied = seats.filter(Boolean);
  const humans = occupied.filter((s) => !s.isBot);
  const mine = occupied.find((s) => s.playerId === myId) || null;
  const isHost = room?.hostId != null && room.hostId === myId;
  const others = humans.filter((s) => s.playerId !== myId);
  // The host never readies: starting the match is the host's ready (server rule), so the count
  // treats the host as ready — "已就绪 0/1" next to "准许进入模拟" would contradict itself.
  const isReady = (s) => !!s.ready || s.playerId === room?.hostId;
  const readyHumans = humans.filter(isReady).length;
  const othersReady = others.every((s) => s.ready && s.connected !== false);
  // a room with gameplay plugins (DESIGN §32.6): every player's page has loaded and checked its content (the host's too)
  const modded = isModdedRoom(room);
  const loadsContent = needsContent(room);
  const contentReady = !loadsContent || humans.every((s) => s.content === 'ready');
  return {
    seats, occupied, humans, mine, isHost, readyHumans, isReady,
    emptySeats: seats.filter((s) => !s).length,
    canStart: isHost && othersReady && !!mine && contentReady && (!room?.content?.trusted || humans.every(s => room.content.trusted.consent[s.seat])),
    othersReady,
    modded,
    needsContent: loadsContent,
    versionRoom: loadsContent && !modded,
    contentReady,
    myContent: loadsContent ? (mine?.content || 'loading') : 'ready',
    // spectator seats (never players: not in `humans`, never counted for ready / start)
    spectators: Array.isArray(room?.spectators) ? room.spectators.filter((s) => s && typeof s === 'object') : [],
    spectating: isSpectating(room, myId),
  };
}

/**
 * The co-op room option 「AI 队友最后选择」 (GitHub #338; room.setAiPicksLast, room.state.aiPicksLast): in the strategy and
 * 机变 drafts every human picks before the AI teammates. null in a solo room (no AI teammates); otherwise its state (off
 * when the server sends none) and whether this player may switch it — the host only, the others see it read-only.
 * @param {any} room room.state payload
 * @param {any} myId
 * @returns {{ on: boolean, editable: boolean } | null}
 */
export function soloUnlimitedOption(room, myId, timed) {
  if (!room || room.mode !== 'solo' || timed !== true) return null;
  return { on: room.soloUnlimited === true, editable: room.hostId != null && room.hostId === myId && room.hostControls?.['convenience.soloUnlimited'] !== false };
}

export function botNameParts(seat) {
  const m = seat?.isBot ? /^(AI\s*·\s*)(\D.*)$/su.exec(seat.name || '') : null;
  return m ? [m[1], m[2]] : null;
}

export function aiLastOption(room, myId) {
  if (!room || room.mode === 'solo') return null;
  return { on: room.aiPicksLast === true, editable: room.hostId != null && room.hostId === myId && room.hostControls?.aiPicksLast !== false };
}

export function seatAvatarOption(room, myId) {
  if (!room || room.mode === 'solo') return null;
  return { on: room.seatAvatars === true, editable: room.hostId != null && room.hostId === myId && room.hostControls?.seatAvatars !== false };
}

function bondPlanTooltip(bondId) {
  const bond = bondId ? data.lookup('bonds', bondId) : null;
  if (!bond) return null;
  return {
    text: html`<span class='rseat__avatar-tiphead'><${BondGlyph} bondId=${bondId} /><b>${bond.name || bondId}</b></span>`,
    aside: html`<${RichText} text=${bond.descRaw || bond.desc || bond.effectDescRaw || bond.effectDesc || ''} />`,
  };
}

/** Invite link for a room code (current page URL with ?room=CODE). */
export function inviteLink(code) {
  const loc = globalThis.location;
  const base = loc ? `${loc.origin}${loc.pathname}` : '';
  return `${base}?room=${encodeURIComponent(code)}${federationEnabled ? '&node='+currentNode() : ''}`;
}

/**
 * Copy text to the clipboard (async API with a textarea fallback for insecure contexts). Moved to ui/clipboard.js so
 * 干员调配 can use it without importing this screen (which imports loadout.js): re-exported here for existing callers.
 * @param {string} text
 * @returns {Promise<boolean>}
 */
export { copyText };

// 名片干员 portraits (the pick, else one chosen by the player id): ui/seatArt.js, shared with the strategy draft's rows
export { CARD_PREF, cardOperators, seatPortrait };
/** The server takes room.card (shared/protocol.js of the 10-seat package on): teammates then see one's pick. */
export const CARD_SYNC = !!C2S && Object.hasOwn(C2S, 'room.card');
// what else the server offers (its own shared/protocol.js): 开始搜寻 needs match.queue, 私密房间 room.setPrivate
const CAN_QUEUE = !!C2S && Object.hasOwn(C2S, 'match.queue');
const CAN_PRIVATE = !!C2S && Object.hasOwn(C2S, 'room.setPrivate');


/** 名片干员 picker: search, rarity, the operators' avatars; 默认 clears the pick. */
function CardPicker({ current, currentSkin, groups, m, art, onPick, onClose, customAllowed = true }) {
  const [q, setQ] = useState('');
  const [star, setStar] = useState(0);
  const [selected, setSelected] = useState(null);
  const [uploading, setUploading] = useState(false);
  const [adjusting, setAdjusting] = useState(false);
  const ownIllust = useOwnIllust();
  if (uploading) return html`<${IllustDialog} onClose=${() => setUploading(false)} />`;
  if (adjusting && art?.src) return art.custom ? html`<${IllustDialog} onClose=${() => setAdjusting(false)} />`
    : html`<${CardArtDialog} ...${art} onClose=${() => setAdjusting(false)} />`;
  if (selected) return html`<${Modal} open=${true} title=${selected.name} onClose=${onClose} width="min(9.6rem, 94vw)" class="cardpick" actions=${html`<${Button} onClick=${onClose}>${t('关闭')}<//>`}>
    <${Button} size="sm" onClick=${() => setSelected(null)}>${t('返回')}<//>
    <div class="cardpick__grid cardpick__grid--skins">
      <button type="button" class="cardpick__op" onClick=${() => onPick(selected.charId, '')}><span class="cardpick__img"><img src=${chessAvatarUrl(m, selected) || selected.choices?.[0]?.portrait} alt="" /></span><span class="cardpick__name">${t('默认')}</span></button>
      ${(selected.choices || []).map(s => html`<button key=${s.id} type="button" class=${`cardpick__op${current === selected.charId && currentSkin === s.id ? ' is-on' : ''}`} onClick=${() => onPick(selected.charId, s.id)} title=${s.name}>
        <span class="cardpick__img"><img src=${s.portrait} alt="" loading="lazy" /></span><span class="cardpick__name">${s.name}</span></button>`)}
    </div>
  <//>`;
  const needle = q.trim().toLowerCase();
  const matches = (c) => (!star || c.rarity === star) && (!needle || String(c.name || '').toLowerCase().includes(needle)
    || String(c.appellation || '').toLowerCase().includes(needle));
  return html`<${Modal} open=${true} title=${t('名片干员')} micro="SEAT CARD" onClose=${onClose} width="min(9.6rem, 94vw)" class="cardpick" actions=${html`<${Button} onClick=${onClose}>${t('关闭')}<//>`}>
    <div class="cardpick__bar">
      <label class="cardpick__search"><${Icon} name="search" /><input type="search" value=${q} placeholder=${t('搜索干员')} onInput=${(e) => setQ(e.currentTarget.value)} /></label>
      <div class="cardpick__stars" role="radiogroup" aria-label=${t('稀有度')}>
        ${[[0, t('全部')], [6, '6★'], [5, '5★'], [4, '4★']].map(([v, label]) => html`<button key=${v} type="button" role="radio" aria-checked=${star === v ? 'true' : 'false'}
          class=${star === v ? 'is-on' : ''} onClick=${() => setStar(v)}>${label}</button>`)}
      </div>
      <${Button} size="sm" variant="secondary" icon="edit" data-testid="operator-art-adjust" disabled=${!art?.src} onClick=${() => setAdjusting(true)}>${t('立绘调整')}<//>
    </div>
    <div class="cardpick__grid" data-testid="card-picker">
      <button type="button" class="cardpick__op cardpick__op--auto cardpick__op--custom" data-testid="custom-illust-entry" disabled=${!customAllowed}
        title=${customAllowed ? t('替换立绘') : t('自定义立绘已在房间设置中关闭')} onClick=${() => setUploading(true)}>
        <span class="cardpick__img"><${Icon} name="image" /></span>
        <span class="cardpick__name">${t('替换立绘')}</span>${ownIllust ? html`<span class="cardpick__star cardpick__custom-status">${t('已上传')}</span>` : null}</button>
      <button type="button" class=${`cardpick__op cardpick__op--auto${!current ? ' is-on' : ''}`} onClick=${() => onPick('')} title=${t('按博士编号自动分配')}>
        <span class="cardpick__img"><${Icon} name="refresh" /></span><span class="cardpick__name">${t('默认')}</span></button>
      ${groups.map(group => {
        const shown = group.ops.filter(matches);
        return shown.length ? html`<div key=${group.key} class="cardpick__group">${versionLabel(group.version)}</div>
      ${shown.map((c) => html`<button key=${c.charId} type="button" class=${`cardpick__op${current === c.charId ? ' is-on' : ''}`} onClick=${() => setSelected(c)} title=${c.name}>
        <span class="cardpick__img"><img src=${chessAvatarUrl(m, c) || c.choices?.[0]?.portrait} alt="" loading="lazy" draggable=${false} /></span>
        <span class=${`cardpick__name${String(c.name).split(/\s+/).some(w => w.length >= 12) ? ' is-long' : ''}`}>${c.name}</span>${c.rarity ? html`<span class=${`cardpick__star r${c.rarity}`}>${c.rarity}★</span>` : null}</button>`)}` : null;
      })}
    </div>
    <p class="cardpick__note"><${Icon} name="info" />${CARD_SYNC ? t('选择后，同盟里的博士都会看到这张立绘') : t('目前只有你自己看得到；服务器下次更新后，同盟里的其他博士也能看到你的选择')}</p>
  <//>`;
}

function SeatCard({ seat, index, animationIndex = index, room, facts, myId, busy, online, onKick, onInvite, onAddBot, onRemoveBot, onBotBand, searching, portraits, onPickCard = null, onSpectate = null }) {
  const seatAccount = useAccount(seat && !seat.isBot ? seat.playerId : null);
  const customIllust = useCustomIllust(seat && !seat.isBot ? seat.playerId : null);
  const [badCustom, setBadCustom] = useState(null);
  const bondTip = room.seatAvatars === true ? bondPlanTooltip(seat?.bondPlan) : null;
  const flash = useRise(!!seat && (seat.ready || seat.isBot || seat.playerId === room.hostId));
  const portrait = seat?.isBot ? null : seatPortrait(seat, portraits);
  const portraitOperator = seatOperator(seat, portraits, { myId, myCard: portraits.myCard });
  const portraitDefault = !seat || seat.isBot ? null : seatPortrait({ ...seat, cardSkin: null }, { ...portraits, mySkin: '' });
  const art = useSeatArt([portrait, portraitDefault], `${room.code}:${seat?.playerId}`);
  const src = art.src;
  if (!seat) {
    const invitable = room.mode !== 'solo' && !facts.spectating;
    return html`<article class=${`rseat rseat--empty${searching ? ' is-searching' : ''}`} style=${`--i:${animationIndex}`}>
      <span class="rseat__clip" aria-hidden="true"></span>
      <header class="rseat__strip"><i></i><span class="num">P${index + 1}</span></header>
      <div class="rseat__art">
        ${searching
          ? html`<span class="rseat__wait"><svg viewBox="0 0 40 48" aria-hidden="true"><path d="M20 2l5 5-5 5-5-5z" /><rect x="10" y="16" width="14" height="22" rx="3" /><path d="M24 22h10l-4 7 4 7H24" /></svg><small>STRONGHOLD PROTOCOL</small></span>`
          : invitable
            ? html`<button type="button" class="rseat__invite" onClick=${onInvite} title=${t('复制同盟密钥以邀请队友')}>
                <span class="rseat__plus" aria-hidden="true"></span><b>${t('邀请')}</b><small>${t('复制同盟密钥以邀请队友')}</small></button>`
            : html`<span class="rseat__wait"><small>${t('等待博士加入')}</small></span>`}
        <span class="rseat__noinfo" aria-hidden="true">NOINFO</span>
      </div>
      <div class="rseat__plate rseat__plate--empty">
        ${facts.isHost && room.mode !== 'solo' ? html`<${Button} size="sm" icon="robot" class="rseat__bot-add" disabled=${!!busy || !online}
          data-testid="add-bot" onClick=${onAddBot}>${t('添加 AI 队友')}<//>` : null}
      </div>
    </article>`;
  }
  const pool = poolOrderGroups(room.poolOrder).find(g => g.seats.includes(index));
  const consent = room.content?.trusted?.consent?.[seat.seat];
  const isMe = seat.playerId === myId;
  const isHostSeat = seat.playerId === room.hostId;
  const offline = seat.connected === false && !seat.isBot;
  const ready = seat.ready || seat.isBot || isHostSeat;
  const custom = customIllust && customIllust !== badCustom ? customIllust : null;
  const frameKey = custom ? (isMe ? 'custom' : 'custom:' + seat.playerId)
    : cardArtKey(portraitOperator?.chess?.charId, isMe ? portraits.mySkin : seat.cardSkin);
  const sharedFrame = isMe ? undefined : sharedCardArt(seat.cardArt, custom ? 'custom' : frameKey);
  const owner = isOwnerName(seat.name);
  const canPick = isMe && !seat.isBot && !!onPickCard;
  return html`<article class=${`rseat${ready ? ' is-ready is-lit' : ''}${flash ? ' is-flash' : ''}${isMe ? ' is-me' : ''}${isHostSeat ? ' is-host' : ''}${offline ? ' is-offline' : ''}${seat.isBot ? ' is-bot' : ''}`}
      style=${`--i:${animationIndex}`}>
    ${consent ? html`<span data-testid="script-consented">${t('已同意')}</span>` : null}
    ${facts.needsContent && !seat.isBot ? html`<span class=${`seat__content is-${seat.content || 'loading'}`} data-testid="seat-content">${facts.versionRoom ? (seat.content === 'ready' ? t('版本数据就绪') : seat.content === 'failed' ? t('版本数据校验失败') : t('版本数据载入中')) : (seat.content === 'ready' ? t('插件内容就绪') : seat.content === 'failed' ? t('插件内容校验失败') : t('插件内容载入中'))}</span>` : null}
    <span class="rseat__clip" aria-hidden="true"></span>
    <header class="rseat__strip"><i></i>
      ${pool ? html`<span title=${t('{group}组 · 同组共享卡池', { group: pool.label })}>${t('卡池 {group}', { group: pool.label })}</span>` : null}
      <span class="num">P${index + 1}</span></header>
    <div class=${`rseat__art${canPick ? ' is-pickable' : ''}`} onClick=${canPick ? onPickCard : undefined} title=${canPick ? t('点击更换名片干员') : undefined}>
      ${custom ? html`<${CardArtImage} frameKey=${frameKey} frame=${sharedFrame} src=${custom} custom=${true} interactive=${canPick} onError=${() => setBadCustom(custom)} />`
        : src ? html`<${CardArtImage} frameKey=${frameKey} frame=${sharedFrame} src=${src} m=${portraits.m} charId=${portraitOperator?.chess?.charId} interactive=${canPick}
          skin=${isMe ? portraits.mySkin : seat.cardSkin} onError=${art.onError} />`
        : html`<span class="rseat__glyph">${seat.isBot ? html`<${Icon} name="robot" />` : [...(seat.name || '?')][0]}</span>`}
      ${canPick ? html`<button type="button" class="rseat__pick" onClick=${(e) => { e.stopPropagation(); onPickCard(); }} aria-label=${t('更换名片干员')}><${Icon} name="edit" /><span>${t('更换立绘')}</span></button>` : null}
      ${isHostSeat ? html`<span class="rseat__host">${t('创建者')}</span>` : null}
      ${offline ? html`<span class="rseat__lost"><${Icon} name="wifiOff" />${t('失去信号')}</span>` : null}
      <span class="rseat__state">${ready
        ? html`<span class="rseat__box"><${Icon} name="check" /></span>${isHostSeat && !seat.ready ? t('待命中') : t('已就绪')}`
        : html`<span class="rseat__box"></span>${t('准备中')}`}</span>
    </div>
    ${seat.isBot && facts.isHost ? html`<button type="button" class="rseat__kick" disabled=${!!busy || !online} data-testid="remove-bot"
      onClick=${() => onRemoveBot(index)} title=${t('移除 AI 队友')} aria-label=${t('移除 AI 队友')}><${Icon} name="robot" /><${Icon} name="close" /></button>` : null}
    ${!seat.isBot && !isMe && facts.isHost ? html`<button type="button" class="rseat__kick" disabled=${busy === `kick${index}`}
      onClick=${() => onKick(index, seat.name, seat.playerId)} title=${t('将该博士移出同盟')} aria-label=${t('移出该博士')}><${Icon} name="user" /><${Icon} name="close" /></button>` : null}
    ${isMe && room.mode !== 'solo' && onSpectate ? html`<button type="button" class="rseat__spectate" data-testid="seat-spectate"
      disabled=${!!busy || !!spectateSwitchReason(room, facts, myId)} title=${spectateSwitchReason(room, facts, myId) || t('转为观战')}
      aria-label=${t('转为观战')} onClick=${onSpectate}><${Icon} name="eye" /></button>` : null}
    <div class=${`rseat__plate${seat.namecard?.resolved ? ' has-room-nc' : ''}`}>
      <${NameCardLayer} waitingRoom=${true} card=${seat.namecard} />
      ${isMe ? html`<span class="rseat__me" title=${t('你')}><${Icon} name="info" /></span>` : null}
      ${bondTip ? html`<${Tooltip} text=${bondTip.text} aside=${bondTip.aside} tap=${true} tipClass='rseat__avatar-tooltip'>
        <button type='button' class='rseat__avatar-help' aria-label=${t('查看预选盟约')}>
          <${AvatarFrame} size='sm' name=${seat.name} src=${seat.isBot ? undefined : seatAccount?.avatar || undefined} seat=${index} bot=${seat.isBot} self=${isMe} />
        </button>
      <//>` : html`<${AvatarFrame} size='sm' name=${seat.name} src=${room.seatAvatars === true ? (seat.isBot ? undefined : seatAccount?.avatar || undefined) : cardAvatarUrl(seat.card, seat.cardSkin, portraits.m) || seatAccount?.avatar || undefined}
        m=${portraits.m} charId=${room.seatAvatars !== true ? seat.card : null} skin=${seat.cardSkin} seat=${index} bot=${seat.isBot} self=${isMe} />`}
      ${isMe ? html`<button type="button" class="room-nc-open" onClick=${openNamecardPicker} title=${t('名片底图')} aria-label=${t('名片底图')}><${Icon} name="image" /></button>` : null}
      <span class="rseat__who">
        <${TrophyBadge} count=${seatAccount?.trophies} class="tbadge--inline" /><b class=${`rseat__name${owner ? ' sp-owner-name' : ''}`}>${seat.name || t('博士')}</b><${AccountTag} playerId=${seat.isBot ? null : seat.playerId} />
        ${owner ? html`<span class="sp-owner-badge">${t('服主')}</span>` : null}
        <${BondPlanBadge} bondId=${seat.bondPlan} />
      </span>
      <small class="rseat__doc">${seat.isBot ? 'AUTONOMOUS UNIT' : `DOCTOR #${doctorNo(seat.playerId)}`}</small>
    </div>
    ${seat.isBot ? html`<label class="rseat__bot-band"><span>${t('AI 开局策略')}</span>
      <select aria-label=${t('AI 开局策略')} value=${seat.botBand || ''} disabled=${!facts.isHost || !!busy || !online || room.inMatch === true}
        onChange=${event => onBotBand(index, event.currentTarget.value || null)}>
        <option value="">${t('自动选择')}</option>
        ${Object.values(data.get('bands') || {}).filter(band => !band.modeTypeList || band.modeTypeList.includes('MULTI')).sort((first, second) => (first.sortId || 0) - (second.sortId || 0)).map(band => html`<option key=${band.bandId} value=${band.bandId}>${data.lookup('bands', band.bandId)?.name || band.name}</option>`)}
      </select></label>` : null}
  </article>`;
}

/** 观战席: the room's spectators (host: ✕ frees a seat), and 入座 for a spectator while a player seat is free. */
export function spectateSwitchReason(room, facts, myId) {
  if (room.inMatch) return t('模拟已开始');
  if (room.mode === 'solo' || !facts.mine) return t('至少保留一名参赛博士');
  if (!facts.humans.some(s => s.playerId !== myId && s.connected !== false)) return t('至少保留一名参赛博士');
  if (facts.spectators.length >= (room.spectatorLimit ?? MAX_SPECTATORS)) return t('观战席已满');
  return '';
}

function SpectatorBar({ room, facts, myId, busy, onRemove, onSit, onSpectate }) {
  if (room.mode === 'solo') return null;
  const reason = spectateSwitchReason(room, facts, myId);
  const compact = facts.spectators.length > 3;
  return html`<section class=${`specbar${facts.spectators.length ? '' : ' specbar--empty'}${compact ? ' specbar--compact' : ''}`} aria-label=${t('观战席')}>
    <span class="specbar__label"><${Icon} name="eye" />${t('观战席')}<b class="num">${facts.spectators.length}</b><span class="num t-dim">/${room.spectatorLimit ?? MAX_SPECTATORS}</span></span>
    ${facts.mine ? html`<${Button} size="sm" data-testid="room-spectate" icon="eye" disabled=${!!busy || !!reason} title=${reason}
      onClick=${onSpectate}>${t('转为观战')}<//>` : null}
    ${compact ? html`<${SpectatorPill} spectators=${facts.spectators} myId=${myId} isHost=${facts.isHost} onRemove=${onRemove} />`
      : facts.spectators.map((s) => html`<span key=${s.playerId} class=${`specbar__who${s.playerId === myId ? ' is-me' : ''}${s.connected === false ? ' is-offline' : ''}`}>
      ${s.connected === false ? html`<${Icon} name="wifiOff" />` : null}${s.name || t('博士')}${s.playerId === myId ? html`<span class="seat__you">${t('你')}</span>` : null}
      ${facts.isHost ? html`<${Button} variant="ghost" size="sm" square=${true} icon="close" loading=${busy === `rs${s.playerId}`}
        onClick=${() => onRemove(s.playerId)} aria-label=${t('移出观战者 {name}', { name: s.name || '' })} title=${t('移出该观战者')} />` : null}
    </span>`)}
    ${facts.spectating && facts.emptySeats > 0 ? html`<${Button} size="sm" icon="user" loading=${busy === 'sit'} onClick=${onSit}>${t('入座')}<//>` : null}
  </section>`;
}

/** The 「AI 队友最后选择」 switch (co-op): the host toggles it, everybody else sees its state. */
function AiLastToggle({ option, busy, onToggle }) {
  if (!option) return null;
  return html`<div class="ailast">
    <${Tooltip} text=${t('策略与机变轮选时，所有博士先于 AI 队友选择')}>
      <button type="button" role="switch" aria-checked=${option.on ? 'true' : 'false'}
          class=${`dpick__opt ailast__opt${option.on ? ' is-active' : ''}`} disabled=${!option.editable || !!busy}
          onClick=${() => option.editable && onToggle(!option.on)}>
        <${Icon} name="check" class=${option.on ? 'is-on' : ''} />${t('AI 队友最后选择')}
      </button>
    <//>
    ${option.editable ? null : html`<span class="t-dim">${t('由创建者设置')}</span>`}
  </div>`;
}

/** mm:ss of a duration in seconds. */
const clock = (s) => `${String(Math.floor(Math.max(0, s) / 60)).padStart(2, '0')}:${String(Math.floor(Math.max(0, s)) % 60).padStart(2, '0')}`;

/** 选择模拟协议 over the room (host): the difficulty cards and 确认. */
function RoomProtocol({ room, variant, onClose, onPick, onMode, busy, leaving = false, official = false, online = true }) {
  const ladder = room.random === true ? null : ladderModes(getConfig(), room.mode);
  const [pick, setPick] = useState(ladder ? ladderPick(ladder, room.modeId, room.difficulty) : room.difficulty);
  const selected = ladder ? modeInfo(pick) : null;
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape' && (!official || room.random)) { e.stopPropagation(); onClose(); } };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, []);
  if (official && !room.random) return html`<${RegulationProtocol} roomMode=${room.mode} difficulty=${ladder ? room.difficulty : pick}
    season=${seasonOf(roomVersion(room))} difficulties=${offeredDifficulties(getConfig(), room.mode)} ladder=${ladder} modeId=${ladder ? pick : null}
    onMode=${setPick} onDifficulty=${setPick} onClose=${onClose} online=${online} busy=${busy} readOnly=${room.hostControls?.difficulty === false}
    action=${t('确认')} onCreate=${() => ladder ? (pick === room.modeId ? onClose() : onMode(pick)) : (pick === room.difficulty ? onClose() : onPick(pick))} />`;
  return html`<div class=${`rs-proto${leaving ? ' is-leaving' : ''}`} style=${`--d-color:${selected?.color || DIFFICULTY_COLORS[pick]}`} data-season=${seasonOf(roomVersion(room))} role="dialog" aria-label=${t('选择模拟协议')}
      onMouseDown=${(e) => { if (e.target === e.currentTarget) onClose(); }}>
    <div class="rs-proto__scene" aria-hidden="true"><${ProtocolScene} key=${pick} difficulty=${pick} /></div>
    <section class="rs-proto__side">
      <h2 class="rs-proto__title">${t('选择模拟协议')}</h2>
      <div class="proto-list rs-proto__list" role="radiogroup" aria-label=${t('模拟难度')}>
        ${ladder ? html`<${LadderList} ladder=${ladder} modeId=${pick} onMode=${setPick} disabled=${!!busy || room.hostControls?.difficulty === false} />`
          : offeredDifficulties(getConfig(), room.mode).map((d) => html`<${ProtoCard} key=${d} roomMode=${room.mode} difficulty=${d} selected=${pick === d} onSelect=${setPick}
          random=${room.random === true} variant=${variant} />`)}
      </div>
      <button type="button" class="proto-start rs-proto__ok" disabled=${!!busy || room.hostControls?.difficulty === false} onClick=${() => ladder ? (pick === room.modeId ? onClose() : onMode(pick)) : (pick === room.difficulty ? onClose() : onPick(pick))}>
        <span class="proto-start__mark" aria-hidden="true"><span class="proto-start__rook"><i>[</i><${Icon} name="rook" /><i>]</i></span><small>STRONGHOLD<br />PROTOCOL</small></span>
        <span class="proto-start__label">${busy === 'diff' ? html`<${Spinner} size="sm" />` : null}${t('确认')}</span>
        <span class="proto-start__deco" aria-hidden="true"></span>
      </button>
    </section>
  </div>`;
}

/** ⚙ of the bottom pill: 私密房间, 人数上限, AI 队友最后选择, room-local 联防叠层, 无限火力 branch. */
function RoomOptions({ room, facts, myId, busy, online, variant, onPrivate, onMaxSeats, onSpectatorLimit, onAiLast, onSeatAvatars, onCustomIllust, onAiTakeover, onUniteLayerGains, onConvenience, onEnemyHpMultiplier, onIndependentPools, onPoolOrder, onSpeedVote, onAllowDuplicateBands, onRescue, onReset, onVariant, onClose, leaving = false }) {
  const coop = room.mode !== 'solo';
  const host = facts.isHost;
  const locked = key => room.hostControls?.[key] === false;
  const [hpMultiplier, setHpMultiplier] = useState(String(room.enemyHpMultiplier ?? 1));
  useEffect(() => setHpMultiplier(String(room.enemyHpMultiplier ?? 1)), [room.enemyHpMultiplier]);
  const [spectatorLimit, setSpectatorLimit] = useState(String(room.spectatorLimit ?? MAX_SPECTATORS));
  useEffect(() => setSpectatorLimit(String(room.spectatorLimit ?? MAX_SPECTATORS)), [room.spectatorLimit]);
  const choices = roomConvenience(room.convenience);
  const config = getConfig();
  const nativeEquipHand = config?.version?.id === roomVersion(room) && config.version.rules?.equipHand === true;
  const conveniences = [
    ['benchEquip', t('允许整备区装备'), t('第一期也可直接给整备区干员配发装备；第二期原本支持')],
    ['soloUnlimited', t('独立模拟不限时'), t('第一期独立模拟不再计时；第二期原本不限时，同盟不受此项影响')],
    ['prepLoadout', t('休整期调整技能与模组'), t('休整期未准备就绪时，可以调整干员技能与模组')],
    ['unequip', t('允许卸下装备'), t('可单独取回已配发装备；整备区与临时区都满时无法卸下')],
    ['morphPairing', t('变形同构体增强规则'), t('同构体不占装备格，每名干员限一件，仅配对最左侧盟约装备')],
    ['equipHand', t('独立装备区'), t('其他版本也使用 5 格永久装备区，装备不占干员手牌；规程版本原本支持')],
  ];
  useEffect(() => {
    const away = (e) => { if (!e.target.closest?.('.rs-opts, .rs-pill__gear')) onClose(); };
    const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } };
    addEventListener('pointerdown', away); addEventListener('keydown', onKey);
    return () => { removeEventListener('pointerdown', away); removeEventListener('keydown', onKey); };
  }, []);
  return html`<div class=${`rs-opts${leaving ? ' is-leaving' : ''}`} role="dialog" aria-label=${t('同盟设置')}>
    <h4>${t('同盟设置')}${host ? null : html`<small>${t('由创建者设置')}</small>`}</h4>
    ${Object.keys(room.hostControls || {}).length ? html`<small>${t('主机未允许房主修改此项房间配置')}</small>` : null}
    ${coop && CAN_PRIVATE ? html`<label class="rs-opt"><input name="private-room" type="checkbox" checked=${room.private === true} disabled=${!host || !!busy || !online || room.inMatch === true || locked('private')} onChange=${(e) => onPrivate(e.currentTarget.checked)} />
      <span>${t('私密房间')}<small>${room.private ? t('不在公开大厅显示，仅通过房间码或邀请加入') : t('公开大厅可见，可直接加入或观战')}</small></span></label>` : null}
    ${coop && MAX_SEATS > DEFAULT_SEATS ? html`<label class="rs-opt rs-opt--cap"><span>${t('人数上限')}<small>${facts.seats.length > DEFAULT_SEATS ? t('扩展房间 · 固定分组卡池') : t('可搜寻队友')}</small></span>
      <select value=${String(facts.seats.length)} disabled=${!host || !!busy || !online || room.inMatch === true || locked('capacity')} onChange=${(e) => onMaxSeats(Number(e.currentTarget.value))}>
        ${SEAT_CONST.ROOM_CAPACITIES.map((n) => html`<option key=${n} value=${String(n)} selected=${n === facts.seats.length}>${t('{n} 人', { n })}</option>`)}
      </select></label>` : null}
    ${coop && C2S['room.setSpectatorLimit'] ? html`<form class="rs-opt rs-opt--hp" onSubmit=${event => { event.preventDefault(); const limit = Number(spectatorLimit); if (Number.isInteger(limit) && limit >= 2 && limit <= 20) onSpectatorLimit(limit); }}>
      <label for="spectator-limit">${t('观战席上限')}</label>
      <input id="spectator-limit" name="spectator-limit" type="number" min="2" max="20" step="1" required value=${spectatorLimit}
        disabled=${!host || !!busy || !online || room.inMatch === true || locked('spectatorLimit')}
        onInput=${event => setSpectatorLimit(event.currentTarget.value)} />
      <button type="submit" disabled=${!host || !!busy || !online || room.inMatch === true || locked('spectatorLimit')}>${t('确认')}</button></form>` : null}
    <${AiLastToggle} option=${aiLastOption(room, myId)} busy=${busy} onToggle=${onAiLast} />
    ${coop ? html`<label class="rs-opt"><input name="seat-avatars" type="checkbox" checked=${room.seatAvatars === true}
      disabled=${!host || !!busy || !online || room.inMatch === true || locked('seatAvatars')} onChange=${(e) => onSeatAvatars(e.currentTarget.checked)} />
      <span>${t('座位卡优先显示头像')}<small>${t('开启后显示同房间玩家上传的头像；AI 保留策略头像')}</small></span></label>` : null}
    ${C2S['room.setCustomIllust'] ? html`<label class="rs-opt"><input name="custom-illust" type="checkbox" checked=${room.customIllust !== false}
      disabled=${!host || !!busy || !online || room.inMatch === true || locked('customIllust')} onChange=${event => onCustomIllust(event.currentTarget.checked)} />
      <span>${t('显示玩家自定义立绘')}</span></label>` : null}
    ${coop ? html`<label class="rs-opt"><input name="ai-takeover" type="checkbox" checked=${room.aiTakeoverEnabled === true} disabled=${!host || !!busy || !online || room.inMatch === true || room.canSetAiTakeover !== true} onChange=${(e) => onAiTakeover(e.currentTarget.checked)} />
      <span>${t('允许观战者接替 AI')}<small>${room.aiTakeoverAllowed !== true ? t('主机尚未允许观战接替 AI') : room.content?.vanilla === false ? t('玩法插件房间不支持观战接替 AI') : room.inMatch === true ? t('开局后不可修改观战接替 AI 设置') : t('默认关闭。开启后，观战者可在休整期经同房间真人投票接替 AI；继承记录不计个人统计或奖励。')}</small></span></label>` : null}
    ${typeof room.uniteLayerGains === 'boolean' ? html`<label class="rs-opt"><input name="unite-layer-gains" type="checkbox" checked=${room.uniteLayerGains} disabled=${!host || room.canSetUniteLayerGains !== true || !!busy || !online || room.inMatch === true} onChange=${(e) => onUniteLayerGains(e.currentTarget.checked)} />
      <span>${t('允许联防叠层')}<small>${room.canSetUniteLayerGains === true ? t('仅本房间生效，开局后不可修改；最终攻势和隐秘核心不叠层') : t('主机未允许房主修改联防叠层规则')}</small></span></label>` : null}
    <fieldset class="rs-convenience"><legend>${t('便利设置')}</legend>
      <small>${t('仅本房间生效，开局后不可修改；修改后其他博士需要重新准备')}</small>
      <form class="rs-opt rs-opt--hp" onSubmit=${e => { e.preventDefault(); const value = Number(hpMultiplier); if (Number.isFinite(value) && value >= 0.1 && value <= 100) onEnemyHpMultiplier(value); }}>
        <label for="enemy-hp-multiplier">${t('敌人血量倍率')}<small>${t('与难度及回合倍率相乘，也影响领袖血池；范围 0.1–100 倍')}</small></label>
        <input id="enemy-hp-multiplier" name="enemy-hp-multiplier" type="number" min="0.1" max="100" step="any" required value=${hpMultiplier} disabled=${!host || !!busy || !online || room.inMatch === true || locked('enemyHpMultiplier')} onInput=${e => setHpMultiplier(e.currentTarget.value)} />
        <button type="submit" disabled=${!host || !!busy || !online || room.inMatch === true || locked('enemyHpMultiplier')}>${t('确认')}</button>
      </form>
      ${coop ? html`<label class="rs-opt"><input name="allow-duplicate-bands" type="checkbox" checked=${room.allowDuplicateBands === true} disabled=${!host || !!busy || !online || room.inMatch === true || locked('allowDuplicateBands')} onChange=${event => onAllowDuplicateBands(event.currentTarget.checked)} />
        <span>${t('允许重复选择策略')}<small>${t('同组博士和 AI 可选择相同策略，随机与超时选择也适用；本局不计入官方统计')}</small></span></label>` : null}
      ${coop ? html`<label class="rs-opt"><input name="independent-pools" type="checkbox" checked=${room.independentPools === true} disabled=${!host || !!busy || !online || room.inMatch === true || locked('independentPools')} onChange=${event => onIndependentPools(event.currentTarget.checked)} />
        <span>${t('独立卡池')}<small>${t('每位博士和 AI 使用独立的干员与装备库存；本局不计入官方统计')}</small></span></label>` : null}
      ${coop && Object.hasOwn(room, 'poolOrder') && facts.seats.length >= GROUPED_POOL_MIN_PLAYERS ? html`<${PoolOrder}
        key=${room.poolOrder?.join(',') || 'auto'} room=${room} onChange=${onPoolOrder}
        disabled=${!host || !!busy || !online || room.inMatch === true || locked('independentPools')} />` : null}
      ${coop && typeof room.speedVoteEnabled === 'boolean' ? html`<label class="rs-opt"><input name="speed-vote" type="checkbox"
        checked=${room.speedVoteEnabled} disabled=${!host || !!busy || !online || room.inMatch === true || locked('speedVoteEnabled')}
        onChange=${event => onSpeedVote(event.currentTarget.checked)} />
        <span>${t('联机投票加速')}<small>${t('全体在线存活真人同意后，普通战斗及联防以双倍速度进行，领袖战保持原速。')}</small></span></label>` : null}
      ${coop ? html`<label class="rs-opt"><input name="rescue-enabled" type="checkbox" checked=${room.rescueEnabled === true} disabled=${!host || !!busy || !online || room.inMatch === true || locked('rescueEnabled')} onChange=${event => onRescue(event.currentTarget.checked)} />
        <span>${t('队友救援')}<small>${t('联防后符合条件的博士可消耗 10 生命救援队友；本局不计入官方统计')}</small></span></label>` : null}
      ${conveniences.map(([key, label, hint]) => {
        const plugin = room.content?.rules && Object.hasOwn(room.content.rules, key);
        const native = key === 'equipHand' && nativeEquipHand;
        const pluginOn = key === 'prepLoadout' ? room.content?.rules?.[key] === 'prep' : key === 'unequip' ? room.content?.rules?.[key] === 'allow' : key === 'equipHand' ? room.content?.rules?.[key] === 'separate' : room.content?.rules?.[key] === 'plus';
        return html`<label key=${key} class="rs-opt"><input type="checkbox" name=${`convenience-${key}`} checked=${native || (plugin ? pluginOn : choices[key])} disabled=${native || !host || !!busy || !online || room.inMatch === true || !!plugin || locked('convenience.' + key) || (key === 'soloUnlimited' && coop)} onChange=${e => onConvenience(key, e.currentTarget.checked)} /><span>${label}<small>${!native && plugin ? t('由房间玩法插件决定') : hint}</small></span></label>`;
      })}
    </fieldset>
    ${room.random === true ? html`<div class="rs-opt rs-opt--variant"><span>${t('模式分支')}</span>
      <div class="dpick" role="radiogroup" aria-label=${t('模式分支')}>
        ${[['blitz', t('快速突袭 {totalRounds} 回合', { totalRounds: RANDOM_MODE.totalRounds })], ['endurance', t('持久鏖战 {totalRounds} 回合', { totalRounds: RANDOM_MODE.endurance.totalRounds })], ['marathon', t('最长时赛 {totalRounds} 回合', { totalRounds: RANDOM_MODE.marathon.totalRounds })]].map(([v, label]) => html`
          <button key=${v} type="button" role="radio" aria-checked=${variant === v ? 'true' : 'false'} class=${`dpick__opt${variant === v ? ' is-active' : ''}`}
            disabled=${!!busy || !host} onClick=${() => variant !== v && host && onVariant(v)}>${label}</button>`)}
      </div></div>` : null}
    ${C2S['room.resetSettings'] ? html`<div class="rs-defaults">
      <${Button} variant="secondary" size="sm" data-testid="room-reset-settings" disabled=${!host || !!busy || !online || room.inMatch === true || !!room.versionVote} onClick=${onReset}>${t('恢复默认')}<//>
      <small>${t('恢复主机默认配置，当前难度保持不变')}</small>
    </div>` : null}
  </div>`;
}

/** Room screen component. */
export function RoomScreen() {
  const classicUi = useSettings().classicUi === true;
  const versions = useStore(s => s.versions);
  const serverDefault = useStore(serverDefaultVersion);
  const [versionOpen, setVersionOpen] = useState(false);
  const room = useStore((s) => s.room);
  const me = useStore((s) => s.me, shallowEqual);
  const conn = useStore((s) => s.connection, shallowEqual);
  const mm = useStore((s) => s.matchmaking, shallowEqual);
  const [busy, setBusy] = useState(null);
  const [picker, setPicker] = useState(false);
  const [opts, setOpts] = useState(false);
  const [seatPage, setSeatPage] = useState(null);
  const [found, setFound] = useState(false);
  const [since] = useState(() => Date.now());
  const alive = useRef(true);
  const inFlight = useRef(false); // synchronous guard against double clicks (state updates are async)
  const [, tick] = useState(0);
  useEffect(() => { const id = setInterval(() => tick((x) => x + 1), 1000); return () => { clearInterval(id); alive.current = false; }; }, []);
  useData('config', 'chess', 'assets', 'seat-art', 'skins', 'bands', 'bonds', 'card-roster');
  const m = data.get('assets');
  // 名片干员: the pickable operators, the default pool (5★/6★ by charId, the same order on every client), one's pick
  const cardList = useMemo(() => cardOperators(data.list('chess'), data.get('seat-art'), m, data.get('skins')),
    [data.get('chess'), data.get('seat-art'), m, data.get('skins')]);
  const roster = data.get('card-roster');
  const otherCards = useMemo(() => rosterOperators(roster, cardList, m, data.get('skins')), [roster, cardList, m, data.get('skins')]);
  const myCard = useStore(s => s[CARD_KEY], Object.is, cardStore);
  const mySkin = useStore(s => s[CARD_SKIN_KEY], Object.is, cardStore);
  const myCustomIllust = useCustomIllust(me.playerId);
  const [picking, setPicking] = useState(false);
  const [artAdjusting, setArtAdjusting] = useState(false);
  const portraits = useMemo(() => ({
    pool: cardList.filter((c) => (c.rarity ?? 0) >= 5 && c.assets).sort((a, b) => (a.charId < b.charId ? -1 : 1)),
    byChar: new Map([...otherCards, ...cardList].map((c) => [c.charId, c])), m, myId: me.playerId, myCard, mySkin,
  }), [cardList, otherCards, m, me.playerId, myCard, mySkin]);
  const pickCard = (charId, skinId = '') => run('card', async () => {
    if (facts.mine?.illust || await ownIllustSnapshot()) await removeOwnIllust();
    setCard(charId, skinId); setPicking(false); setArtAdjusting(true);
  });
  // arrived through 搜寻队友 (match.found for this room): 搜寻成功 once
  useEffect(() => {
    if (room && mm?.status === 'found' && mm.roomCode === room.code) {
      setFound(mm.full !== false);
      store.patch('matchmaking', { status: 'idle' });
    }
  }, [room?.code, mm?.status]);
  useEffect(() => { if (!found) return undefined; const id = setTimeout(() => alive.current && setFound(false), 1900); return () => clearTimeout(id); }, [found]);

  const online = conn.status === 'online';
  const coop = room ? room.mode !== 'solo' : false;
  const facts = room ? roomFacts(room, me.playerId) : null;
  const seatPages = roomSeatPages(facts?.seats, me.playerId, room?.hostId);
  const shownPage = seatPages.find(page => page.index === seatPage) || seatPages.find(page => page.mine) || seatPages[0];
  const shownSeats = shownPage?.entries || [];
  useEffect(() => setSeatPage(null), [room?.code]);
  const mineOperator = facts?.mine ? seatOperator(facts.mine, portraits, { myId: me.playerId, myCard }) : null;
  const mineChar = mineOperator?.chess?.charId;
  const currentArt = { frameKey: myCustomIllust ? 'custom' : cardArtKey(mineChar, mySkin),
    src: myCustomIllust || (facts?.mine ? seatPortrait({ ...facts.mine, card: myCard, cardSkin: mySkin }, portraits) : null), custom: !!myCustomIllust,
    m, charId: mineChar, skin: mySkin, name: mineOperator?.chess?.name };
  useEffect(() => {
    setCardArtScope(facts?.mine ? { roomCode: room.code, playerId: me.playerId,
      key: currentArt.custom ? 'custom' : currentArt.frameKey, frameKey: currentArt.frameKey } : null);
  }, [room?.code, me.playerId, facts?.mine?.playerId, currentArt.frameKey, currentArt.custom]);
  const vote = room?.versionVote;
  const versionWhy = null;
  const searchable = CAN_QUEUE && !!room && coop && facts.isHost && room.private !== true && !room.test && !isModdedRoom(room) && !room.versionVote && room.aiPicksLast === true && !room.aiTakeoverEnabled && !room.uniteLayerGains && !room.independentPools && !room.poolOrder && !room.speedVoteEnabled && !room.allowDuplicateBands && !room.rescueEnabled && (room.enemyHpMultiplier ?? 1) === 1 && Object.entries(CONVENIENCE_DEFAULTS).every(([key, value]) => room.convenience?.[key] === value) && facts.seats.length === DEFAULT_SEATS && facts.humans.every(s => s.connected) && !room.inMatch;
  const firepower = room?.random === true;
  const variant = room?.variant === 'endurance' || room?.variant === 'marathon' ? room.variant : 'blitz';

  const searching = !!room?.matching && coop && facts.emptySeats > 0;
  // the overlays stay mounted while they fade out; 离开同盟 fades the room before the request goes out
  const [searchShown, searchLeaving] = usePresence(searching && !found, 220);
  const [foundShown, foundLeaving] = usePresence(found, 320);
  const [protoShown, protoLeaving] = usePresence(picker && !!facts?.isHost, 220);
  const [optsShown, optsLeaving] = usePresence(opts, 160);
  const [exiting, setExiting] = useState(false);

  if (!room) return null;
  const myReady = !!facts.mine?.ready;
  const info = room.modeId && !firepower ? modeInfo(room.modeId) : difficultyInfo(room.mode, room.difficulty, { random: firepower, variant });
  const soloBrief = soloTimeMsgid('brief', { timed: soloTimedOf(getConfig(), roomVersion(room)), unlimited: room.soloUnlimited === true });
  const variantName = variant === 'endurance' ? t('持久鏖战') : variant === 'marathon' ? t('最长时赛') : t('快速突袭');
  const modeName = firepower ? `${RANDOM_MODE_NAME} · ${variantName}` : coop ? t('同盟模拟') : t('独立模拟');
  const searchElapsed = room.matching?.startedAt ? Math.max(0, (serverNow() - room.matching.startedAt) / 1000) : 0;

  const run = async (kind, fn) => {
    if (inFlight.current) return;
    if (!online) { toast(t('连接中断，请稍候重试'), 'warn'); return; }
    inFlight.current = true;
    setBusy(kind);
    try { await fn(); } catch (err) { toastError(err); } finally {
      inFlight.current = false;
      if (alive.current) setBusy(null);
    }
  };

  const toggleReady = () => run('ready', () => net.request('room.ready', { ready: !myReady }));
  const addBot = () => run('add-bot', async () => {
    const nextSeat = facts.seats.findIndex(seat => !seat);
    await net.request('room.addBot', {});
    const page = seatPages.find(page => page.entries.some(row => row.index === nextSeat));
    if (page) setSeatPage(page.index);
  });
  const removeBot = (seat) => run(`remove-bot-${seat}`, () => net.request('room.removeBot', { seat }));
  const start = () => run('start', () => net.request('room.start', {}));
  const queueMatch = () => run('match', () => net.request('match.queue', { mode: 'coop', version: roomVersion(room), difficulty: room.difficulty, fillBots: false }));
  // 房主切换无限火力分支（blitz / endurance）——room.setRandom 带 variant
  const setVariant = (v) => run('variant', () => net.request('room.setRandom', { random: true, variant: v }));
  const cancelMatch = () => run('cancel-match', () => net.request('match.cancel'));
  // the host removes a human before the match (community report #17): asked first; the player may join again. The
  // confirmed player's id goes along: if they left and someone else took the seat meanwhile, the server refuses it.
  const kick = async (seat, name, playerId) => {
    if (inFlight.current) return;
    const ok = await confirmDialog({ title: t('移出同盟'), text: t('确定将「{name}」移出同盟吗？对方可以凭同盟密钥重新加入。', { name: name || t('博士') }), okText: t('移出'), danger: true });
    if (ok) run(`kick${seat}`, () => net.request('room.kick', { seat, playerId }));
  };
  const setPrivate = (isPrivate) => run('privacy', () => net.request('room.setPrivate', { private: isPrivate }));
  const setMaxSeats = (n) => run('cap', () => net.request('room.setMaxSeats', { n })); // 2026-10-12: 4–10 seats
  const setSpectatorLimit = limit => run('spectators', () => net.request('room.setSpectatorLimit', { limit }));
  const setDifficulty = (difficulty) => run('diff', async () => { const pluginMode = room.content?.modeId ? (room.content.modes || []).find(mode => mode.id === room.content.modeId)?.name || room.content.modeId : null; await net.request('room.setDifficulty', { difficulty }); savePref('lobby.difficulty', difficulty); setPicker(false); if (pluginMode) toast(t('已退出插件模式「{name}」', { name: pluginMode }), 'info'); });
  const setOfficialMode = modeId => run('diff', async () => { await net.request('room.setMode', { modeId }); setPicker(false); });
  const setAiTakeover = (on) => run('ai-takeover', () => net.request('room.setAiTakeover', { on }));
  const setAiLast = (on) => run('ailast', async () => {
    await net.request('room.setAiPicksLast', { on });
    savePref('lobby.aiPicksLast', on);
  });
  const setSeatAvatars = (on) => run('seat-avatars', () => net.request('room.setSeatAvatars', { on }));
  const setCustomIllust = on => run('custom-illust', () => net.request('room.setCustomIllust', { on }));
  const resetSettings = () => run('reset-defaults', async () => {
    setOpts(false);
    const confirmed = await confirmDialog({ title: t('恢复默认'), text: t('恢复主机设定的所有可修改房间配置，难度保持不变。版本变化需要全员同意。'), okText: t('恢复默认') });
    if (!confirmed) return;
    await net.request('room.resetSettings');
    if (!store.get().room?.versionVote) toast(t('房间设置已恢复主机默认，难度保持不变'), 'info');
  });
  const setBotBand = (seat, bandId) => run(`bot-band-${seat}`, () => net.request('room.setBotBand', { seat, bandId }));
  const setUniteLayerGains = (on) => run('unite-layers', () => net.request('room.setUniteLayerGains', { on }));
  const setConvenience = (key, on) => run(`convenience-${key}`, () => net.request('room.setConvenience', { key, on }));
  const setEnemyHpMultiplier = (multiplier) => run('enemy-hp-multiplier', () => net.request('room.setEnemyHpMultiplier', { multiplier }));
  const setPoolOrder = order => run('manual-pools', () => net.request('room.setPoolOrder', { order }));
  const setSpeedVote = on => run('speed-vote', () => net.request('room.setSpeedVote', { on }));
  const setIndependentPools = (on) => run('independent-pools', () => net.request('room.setIndependentPools', { on }));
  const setAllowDuplicateBands = on => run('duplicate-bands', () => net.request('room.setAllowDuplicateBands', { on }));
  const setRescue = (on) => run('rescue', () => net.request('room.setRescue', { on }));
  // spectator seats: the host frees one; a spectator takes a free player seat with room.join of this room
  const removeSpectator = (playerId) => run(`rs${playerId}`, () => net.request('room.removeSpectator', { playerId }));
  const sit = () => run('sit', () => net.request('room.join', { code: room.code, ...(room.test ? { testAck: true } : {}) }));
  const spectate = async () => {
    if (inFlight.current) return;
    const ok = await confirmDialog({ title: t('转为观战'),
      text: facts.isHost ? t('转入观战席后，创建者身份将移交给其他博士。有空位时可以重新入座。')
        : t('转入观战席后仅观看模拟，有空位时可以重新入座。'), okText: t('转为观战') });
    if (ok) run('spectate', () => net.request('room.spectate', { code: room.code, ...(room.test ? { testAck: true } : {}) }));
  };
  const copy = async (what) => {
    const modeLabel = firepower ? `${RANDOM_MODE_NAME} · ` : '';
    const invitation = t('{name}邀请你加入卫戍协议：盟约·{version}【{difficulty}】', { name: me.name, version: versionLabel(roomVersion(room)), difficulty: DIFFICULTY_NAMES[room.difficulty] });
    const ok = await copyText(what === 'code' ? room.code : inviteLink(room.code) + ' ' + invitation);
    if (ok) toast(what === 'code' ? t('同盟密钥复制成功，可前往邀请队友') : t('已复制邀请链接'), 'success');
    else toast(t('复制失败，请手动复制'), 'warn');
  };

  const leave = async () => {
    if (inFlight.current) return;
    const othersHere = facts.humans.some((s) => s.playerId !== me.playerId);
    if (facts.isHost && othersHere) {
      const ok = await confirmDialog({ title: t('离开同盟'), text: t('你是同盟的创建者，离开后创建者身份将移交或同盟解散。确定离开吗？'), okText: t('离开'), danger: true });
      if (!ok) return;
    }
    inFlight.current = true;
    setBusy('leave');
    setExiting(true);
    await afterLeave(200);
    try {
      await net.request('room.leave', {});
    } catch (err) {
      if (err?.code !== 'NOT_IN_ROOM') toastError(err);
    } finally {
      // Leaving locally is always safe: the server either confirmed or no longer has us in the room.
      store.set({ room: null, match: emptyMatch() });
      inFlight.current = false;
      if (alive.current) setBusy(null);
    }
  };

  const toFill = Math.max(0, Math.min(DEFAULT_SEATS, facts.seats.length) - facts.occupied.length);
  const statusLine = !online
    ? html`<span class="t-orange"><${Icon} name="wifiOff" />${t('连接中断，正在重连…')}</span>`
    : facts.spectating
      ? html`<span class="t-lo"><${Icon} name="eye" />${t('观战中 · 不占博士席位，模拟开始后可切换观看各位博士')}</span>`
    : !coop
      ? html`<span class="t-mint">${t('*模拟协议已就绪，准许进入模拟')}</span>`
    : facts.modded && !facts.contentReady
      ? html`<span class="t-lo">${t('等待所有博士载入房间的插件内容')}</span>`
    : facts.isHost
      ? facts.canStart
        ? facts.emptySeats && searchable
          ? html`<span>${t('精确搜寻：将搜寻 {n} 位同难度的博士', { n: toFill })}<span class="t-mint"> · ${t('也可直接开始模拟')}</span></span>`
          : html`<span class="t-mint">${t('*同盟人数达标，准许进入模拟')}</span>`
        : html`<span class="t-lo">${t('等待所有博士准备就绪')}</span>`
      : myReady
        ? html`<span class="t-mint">${t('已就绪 · 等待创建者开始模拟')}</span>`
        : html`<span class="t-lo">${t('准备就绪后，创建者即可开始模拟')}</span>`;

  const official = seasonOf(roomVersion(room)) === 'act3autochess' && !classicUi;
  return html`<div class=${`screen room-screen rs${coop ? '' : ' rs--solo'}${facts.seats.length > DEFAULT_SEATS ? ' rs--big' : ''}${seatPages.length > 1 ? ' rs--paged' : ''}${exiting ? ' is-leaving' : ''}`} data-season=${seasonOf(roomVersion(room))} style=${`--d-color:${DIFFICULTY_COLORS[room.difficulty]}; --n:${shownSeats.length}`}>
    <div class="rs__bg" aria-hidden="true"></div>
    <${NameCardPickerHost} />
    ${versionOpen ? html`<${VersionPicker} mode="room" versions=${versions || []} current=${roomVersion(room)} serverDefault=${serverDefault} roomMode=${room.mode} onClose=${() => setVersionOpen(false)} note=${versionWhy} editable=${!versionWhy && room.hostControls?.version !== false} onPick=${async version => { try { await net.request('room.proposeVersion', { version }); setVersionOpen(false); } catch (err) { toastError(err); } }} />` : null}
    <header class="rs-top">
      <div class="rs-top__left">
        <${Tooltip} text=${t('离开同盟')} placement="bottom">
          <button type="button" class="rs-exit" disabled=${busy === 'leave'} onClick=${leave} aria-label=${t('离开同盟')}><${Icon} name="exit" /></button>
        <//>
        <div class="rs-clock">
          <b>${modeName}<span class="rs-clock__sep"></span>${t('同盟已等待')} <span class="num">${clock((Date.now() - since) / 1000)}</span></b>
          <span>${t('当前延迟')}<b class=${`num rs-ping rs-ping--${!online || !Number.isFinite(conn.ping) ? 'off' : conn.ping < 60 ? 'low' : conn.ping < 200 ? 'mid' : 'high'}`}>${online && Number.isFinite(conn.ping) ? Math.round(conn.ping) : '--'}</b>ms</span>
        </div>
        <div class="rs-tools">
          <${AnnouncementButton} />
          <${Button} variant="secondary" size="sm" square=${true} icon="chart" class="stats-entry" onClick=${openStats} title=${t('统计数据')} aria-label=${t('统计数据')} />
          ${coop && !openFriends.unavailable ? html`<${Button} variant="secondary" size="sm" square=${true} icon="users" class="rs-friends" onClick=${() => openFriends()} title=${t('好友 · 邀请好友加入')} aria-label=${t('好友')} />` : null}
          <${SettingsButton} class="room-settings" variant="secondary" square=${true} />
          <${GuideButton} class="room-guide" variant="secondary" square=${true} />
        </div>
      </div>
      <div class="rs-top__right">
        <${PresenceSelector} />
        ${room.test ? html`<${TestMark} />` : null}

        <${PluginTag} room=${room} myId=${me.playerId} />
        ${room.content?.modeId ? html`<span class="room-mode" data-testid="room-mode">${(room.content.modes || []).find((m) => m.id === room.content.modeId)?.name || room.content.modeId}</span>` : null}
        ${facts.mine ? html`<${BondPlanControl} />` : null}
        <${LoadoutButton} from="room" size="md" class="hub-plate hub-plate--loadout rs-loadout room-loadout" label=${official ? t('物资调配处') : t('干员调配')} />
        ${coop ? html`<div class="rs-key">
          <span class="rs-key__k">${t('同盟密钥')}</span>
          <b class="rs-key__code num selectable" aria-label=${t('同盟密钥 {code}', { code: room.code })}>${room.code}</b>
          <button type="button" class="rs-key__copy" onClick=${() => copy('code')}>${t('复制')}</button>
          <button type="button" class="rs-key__link" onClick=${() => copy('link')} title=${t('复制邀请链接')} aria-label=${t('复制邀请链接')}><${Icon} name="link" /></button>
          <${RoomInviteButton} />
          ${openFriends.unavailable ? null : html`<button type="button" class="rs-key__friends" onClick=${() => openFriends('list')} title=${t('从好友列表邀请好友加入同盟')}><${Icon} name="users" /><span>${t('邀请好友')}</span></button>`}
        </div>` : html`<div class="rs-key rs-key--solo"><${MicroLabel}>SINGLE OPERATOR<//><span>${t('仅限 1 名博士')}</span></div>`}
      </div>
    </header>

    ${seatPages.length > 1 ? html`<nav class="rs-seat-pages" aria-label=${t('席位分组')}>
      ${seatPages.map(page => html`<button type="button" key=${page.index} aria-pressed=${page.index === shownPage.index ? 'true' : 'false'}
        data-testid=${`room-seat-page-${page.index}`} onClick=${() => setSeatPage(page.index)}>
        <b>${room.poolOrder ? `P${page.entries[0].index + 1}–${page.entries.at(-1).index + 1}` : t('{group}组', { group: page.label })}</b><span class="num">${page.occupied}/${page.entries.length}</span>
        ${page.mine ? html`<span>${room.poolOrder ? t('（你）') : t('（本组）')}</span>` : null}<small>${t('已就绪')} ${page.ready}</small>
      </button>`)}
    </nav>` : null}
    <main class=${`rs-seats${coop ? '' : ' seats--solo'}`} key=${shownPage?.index}>
      ${shownSeats.map(({ seat: s, index: i }, pageIndex) => html`<${SeatCard} key=${s ? `p${s.playerId}` : `e${i}`} seat=${s} index=${i} animationIndex=${pageIndex} room=${room} facts=${facts}
        myId=${me.playerId} busy=${busy} online=${online} onKick=${kick} onInvite=${() => copy('code')} onAddBot=${addBot} onRemoveBot=${removeBot} onBotBand=${setBotBand} searching=${searching} portraits=${portraits}
        onSpectate=${spectate} onPickCard=${CARD_SYNC && cardList.length ? () => setPicking(true) : null} />`)}
      ${coop ? null : html`<aside class="solo-brief rs-brief brackets">
        <${MicroLabel} tone="mint">BRIEFING<//>
        <h2>${room.modeId ? info.name : DIFFICULTY_NAMES[room.difficulty] ? t(DIFFICULTY_NAMES[room.difficulty]) : ''}<span class="num t-dim"> ${info.code}</span></h2>
        <p>${info.desc}</p>
        <ul>
          ${info.effects.map((e) => html`<li key=${e}>${e}</li>`)}
          <li>${t('共')} <b class="num">${info.rounds}</b> ${tc('rounds', '回合')}${info.hidden ? t('，满足条件时进入隐秘核心') : ''}</li>
          ${soloBrief ? html`<li>${t(soloBrief)}</li>` : null}
        </ul>
      </aside>`}
    </main>
    <${SpectatorBar} room=${room} facts=${facts} myId=${me.playerId} busy=${busy} onRemove=${removeSpectator} onSit=${sit} onSpectate=${spectate} />
    <${VersionVote} room=${room} />

    <footer class=${optsShown ? 'rs-foot rs-foot--options' : 'rs-foot'}>
      <div class="rs-foot__left" aria-hidden="true"></div>
      <div class="rs-foot__center">
        <p class="rs-hint">${coop ? html`<span class="rs-ready num" title=${t('已就绪')}>${facts.humans.map((s) => html`<${Icon} key=${s.playerId} name="user" class=${facts.isReady(s) ? 'is-on' : ''} />`)}<b>${facts.readyHumans}</b>/${facts.humans.length}</span>` : null}${statusLine}</p>
        <div class="rs-pill">
          ${Array.isArray(versions) ? html`<button type="button" class="rs-pill__ver" data-testid="room-version" disabled=${!facts.isHost || !!busy || !!room.versionVote || room.hostControls?.version === false} onClick=${() => setVersionOpen(true)}><${Icon} name="book" /><span>${versionLabel(roomVersion(room))}</span></button>` : null}
          ${coop && CAN_QUEUE ? html`<span class="rs-pill__mode" title=${t('精确搜寻：只与选择相同难度的博士组成同盟')}><${Icon} name="search" />${t('精确搜寻')}</span><i class="rs-pill__sep"></i>` : null}
          <button type="button" class="rs-pill__diff" disabled=${!facts.isHost || !!busy || room.hostControls?.difficulty === false} onClick=${() => setPicker(true)}
            title=${facts.isHost ? t('更改模拟难度') : t('由创建者选择')}><${DifficultyIcon} difficulty=${room.difficulty} />${room.modeId ? info.name : t(DIFFICULTY_NAMES[room.difficulty])}</button>
          <button type="button" class=${`rs-pill__gear${opts ? ' is-on' : ''}`} onClick=${() => setOpts((v) => !v)} title=${t('同盟设置')} aria-label=${t('同盟设置')} aria-expanded=${opts ? 'true' : 'false'}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10.3 2h3.4l.5 2.6 1.9.8 2.2-1.5 2.4 2.4-1.5 2.2.8 1.9 2.6.5v3.4l-2.6.5-.8 1.9 1.5 2.2-2.4 2.4-2.2-1.5-1.9.8-.5 2.6h-3.4l-.5-2.6-1.9-.8-2.2 1.5-2.4-2.4 1.5-2.2-.8-1.9L2 13.7v-3.4l2.6-.5.8-1.9-1.5-2.2 2.4-2.4 2.2 1.5 1.9-.8zM12 8.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7z" fill-rule="evenodd" /></svg>
          </button>
          ${optsShown ? html`<${RoomOptions} room=${room} facts=${facts} myId=${me.playerId} busy=${busy || (room.versionVote?.resetSettings ? 'reset-vote' : null)} online=${online} variant=${variant}
            onPrivate=${setPrivate} onMaxSeats=${setMaxSeats} onSpectatorLimit=${setSpectatorLimit} onAiLast=${setAiLast} onSeatAvatars=${setSeatAvatars} onCustomIllust=${setCustomIllust} onAiTakeover=${setAiTakeover} onUniteLayerGains=${setUniteLayerGains} onConvenience=${setConvenience} onEnemyHpMultiplier=${setEnemyHpMultiplier} onIndependentPools=${setIndependentPools} onPoolOrder=${setPoolOrder} onSpeedVote=${setSpeedVote} onAllowDuplicateBands=${setAllowDuplicateBands} onRescue=${setRescue} onReset=${resetSettings} onVariant=${setVariant} onClose=${() => setOpts(false)} leaving=${optsLeaving} />` : null}
        </div>
      </div>
      <div class="rs-foot__right">
        ${facts.isHost && searchable && facts.emptySeats > 0 && !searching
          ? html`<button type="button" class="rs-search" disabled=${!online || busy === 'match'} onClick=${queueMatch}>
              <${Icon} name="search" />${t('开始搜寻')}${busy === 'match' ? html`<${Spinner} size="sm" />` : null}</button>` : null}
        ${facts.isHost
          ? html`<button type="button" class="proto-start rs-go" disabled=${!facts.canStart || !online || busy === 'start' || !!vote} onClick=${start}
              title=${facts.canStart ? undefined : !facts.contentReady ? t('仍有博士未载入房间的插件内容') : t('仍有博士未准备就绪')}>
              <span class="proto-start__mark" aria-hidden="true"><span class="proto-start__rook"><i>[</i><${Icon} name="rook" /><i>]</i></span><small>STRONGHOLD<br />PROTOCOL</small></span>
              <span class="proto-start__label">${busy === 'start' ? html`<${Spinner} size="sm" />` : null}${t('开始模拟')}</span>
              <span class="proto-start__deco" aria-hidden="true"></span></button>`
          : facts.spectating
            ? html`<button type="button" class="proto-start rs-go" disabled=${true}><span class="proto-start__label"><${Icon} name="eye" />${t('观战中')}</span></button>`
          : html`<button type="button" class=${`proto-start rs-go${myReady ? ' is-ready' : ''}`} disabled=${!online || !facts.mine || busy === 'ready' || (!myReady && facts.myContent !== 'ready')} onClick=${toggleReady}
              title=${myReady ? t('再次点击取消就绪') : undefined}>
              <span class="rs-go__box" aria-hidden="true">${myReady ? html`<${Icon} name="check" />` : null}</span>
              <span class="proto-start__label">${busy === 'ready' ? html`<${Spinner} size="sm" />` : null}${myReady ? t('已就绪') : t('准备就绪')}</span>
              <span class="proto-start__deco" aria-hidden="true"></span></button>`}
      </div>
    </footer>

    ${searchShown ? html`<${SearchPanel} class=${`rs-searchpanel${searchLeaving ? ' is-leaving' : ''}`} elapsed=${searchElapsed}
      onStop=${facts.isHost ? cancelMatch : null} stopping=${busy === 'cancel-match'}
      note=${facts.isHost ? t('停止搜寻后，可沿用准备流程开始模拟') : t('创建者正在搜寻队友')}
      tags=${[{ key: 'mode', label: t('精确搜寻'), icon: html`<${Icon} name="search" />` },
        { key: 'diff', label: t(DIFFICULTY_NAMES[room.difficulty]), color: DIFFICULTY_COLORS[room.difficulty], icon: html`<${DifficultyIcon} difficulty=${room.difficulty} />` }]} />` : null}
    ${foundShown ? html`<${FoundPanel} class=${foundLeaving ? 'is-leaving' : ''} seats=${facts.seats.length} text=${t('同盟集结完毕')} />` : null}
    ${picking ? html`<${CardPicker} current=${myCard} currentSkin=${mySkin} groups=${cardGroups(cardList, otherCards, roomVersion(room))} m=${m} art=${currentArt} customAllowed=${room.customIllust !== false} onPick=${pickCard} onClose=${() => setPicking(false)} />` : null}
    ${artAdjusting && currentArt.src && !currentArt.custom ? html`<${CardArtDialog} ...${currentArt} onClose=${() => setArtAdjusting(false)} />` : null}
    ${protoShown ? html`<${RoomProtocol} room=${room} variant=${variant} busy=${busy} onClose=${() => setPicker(false)} onPick=${setDifficulty} onMode=${setOfficialMode} leaving=${protoLeaving} official=${official} online=${online} />` : null}
  </div>`;
}

/** Persistent across room/game routes, including spectators who never consent. */
export function TrustedNotice() {
  const state = useStore(s => s);
  const room = state.room, cs = room?.content?.cs, trusted = room?.content?.trusted;
  const seat = room?.seats?.find(s => s && s.playerId === state.me?.playerId);
  const [dismissed,setDismissed] = useState(null);
  const [busy,setBusy] = useState(false);
  const [review,setReview] = useState(false);
  const choose = async accept => {
    setBusy(true);
    try {
      if (seat) await net.request('room.consent',{cs,accept});
      rememberScriptConsent(cs,accept);
      setDismissed(cs); setReview(false);
      if (accept && trusted.plugins.some(p => p.permissions.includes('trusted.page'))) {
        const url = new URL(location.href); url.searchParams.set('cs',cs); url.searchParams.set('room',room.code);
        location.assign(url.href); return;
      }
      store.set({room:{...store.get().room}}); // wake the content loader after local persistence
    } catch (e) { toastError(e); }
    finally { setBusy(false); }
  };
  useEffect(() => {
    if (trusted && seat && hasScriptConsent(cs) && !trusted.consent?.[seat.seat] && !room.inMatch) {
      net.request('room.consent',{cs,accept:true}).catch(toastError);
    }
  },[cs,seat?.seat,!!trusted?.consent?.[seat?.seat]]);
  if (!trusted) return null;
  return html`<aside class="trusted-banner" data-testid="trusted-banner">
    <strong>${t('受信任插件')}</strong>
    <button onClick=${() => setReview(true)}>${t('查看风险与同意状态')}</button>
    <${Modal} open=${review || (dismissed !== cs && !hasScriptConsent(cs))} title=${t('受信任插件')} tone="red" closeOnBackdrop=${false}
      onClose=${() => room.inMatch ? setReview(false) : choose(false)} actions=${html`<${Button} disabled=${busy} onClick=${() => choose(false)} data-testid="script-decline">${t('拒绝')}<//>
        <${Button} disabled=${busy} onClick=${() => choose(true)} data-testid="script-accept">${t('同意运行')}<//>`}>
      <p>${t('它可以完全控制你的游戏页面')}</p>
      <p>${t('仅在你信任所有作者及以下代码时同意。换了内容组合需要重新同意。')}</p>
      <ul>${trusted.plugins.map(p => html`<li key=${p.id}><strong>${p.id} ${p.version}</strong>
        <p>${t('作者：{authors}',{authors:(p.authors || []).join(', ') || '—'})}</p>
        <p class="trusted-hash">SHA-256: ${p.hash}</p><p>${t('权限：{permissions}',{permissions:p.permissions.join(', ')})}</p></li>`)}</ul>
    <//>
  </aside>`;
}
