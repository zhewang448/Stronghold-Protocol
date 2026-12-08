// 规程's 「准备就绪！」 between the waiting room and 1/3 确认本局信息, as the official recording BV1hmWL6fEmQ shows it
// (0:06.5): the doctors' tall seat cards (their 名片干员 portraits, name and avatar on a bar at the bottom) side by side in
// the middle, 准备就绪！ under them in mint and STRONGHOLD PROTOCOL. It covers the first READY_MS of the briefing, once per
// match start: a page opened later in INFO_CHECK (a reconnect, a reroll of the setup) does not show it again.
// [ASSUMED] the length (the recording holds it about 1.5 s before the briefing). Styles: css/screens/protocol-boot.css.
import { html, Icon } from './components.js';
import { PlayerAvatar } from './gameComponents.js';
import { chessPortraitUrl } from './assetUrls.js';
import { cardOperators, cardContext, seatOperator, rosterOperators, seatPortrait, useSeatArt, cardStore, CARD_KEY, CARD_SKIN_KEY } from './seatArt.js';
import { useEffect, useState } from '../../vendor/hooks.module.js';
import { data, useData } from '../data.js';
import { useStore } from '../store.js';
import { useCustomIllust } from './customIllust.js';
import { CardArtImage } from './cardArt.js';
import { cardArtKey, sharedCardArt } from '../../../shared/cardArt.js';
import { t } from '../../../shared/i18n.js';

/** How long the cards stay over the briefing. */
export const READY_MS = 1600;

const shown = new Set();

/**
 * Whether the cards belong on this briefing: a match start not shown on this page yet, and — when the briefing runs on a
 * clock — its first seconds (`elapsedMs` since INFO_CHECK began: a reconnect late in the phase skips them). A co-op
 * briefing waits for every doctor (no deadline: `elapsedMs` NaN), so there only the once-per-page rule holds [ASSUMED: a
 * reload during that briefing shows the cards once more].
 * @param {string} key the match's key @param {number} elapsedMs
 */
export function readyCardsDue(key, elapsedMs) {
  if (!key || shown.has(key)) return false;
  return !Number.isFinite(elapsedMs) || (elapsedMs >= -500 && elapsedMs < 2500);
}

/** [ASSUMED] Show the local draft group when the fork has several fields. */
export function regulationDoctors(players, groups, myId) {
  const group = groups?.find((row) => row.playerIds?.includes(myId)) || groups?.[0];
  const roster = Array.isArray(players) ? players : [];
  return group ? roster.filter((player) => group.playerIds?.includes(player.playerId)) : roster;
}

function ReadyPortrait({ seat, portraits }) {
  const custom = useCustomIllust(seat.playerId);
  const [badCustom, setBadCustom] = useState(null);
  const source = seatPortrait(seat, portraits);
  const fallback = seatPortrait({ ...seat, cardSkin: null }, { ...portraits, mySkin: '' });
  const art = useSeatArt([source, fallback], seat.playerId);
  const useCustom = custom && custom !== badCustom;
  const own = seat.playerId === portraits.myId;
  const charId = seatOperator(seat, portraits, portraits)?.chess?.charId;
  const skin = own ? portraits.mySkin : seat.cardSkin;
  const key = useCustom ? (own ? 'custom' : 'custom:' + seat.playerId) : cardArtKey(charId, skin);
  const frame = own ? undefined : sharedCardArt(seat.cardArt, useCustom ? 'custom' : key);
  const src = useCustom || art.src;
  if (!src) return html`<i class="rcards__art is-empty"></i>`;
  return html`<${CardArtImage} src=${src} frameKey=${key} frame=${frame} custom=${!!useCustom} m=${portraits.m} charId=${charId} skin=${skin}
    onError=${useCustom ? () => setBadCustom(custom) : art.onError} />`;
}

function ReadyBotPortrait({ seat, portraits, fallbackUrls }) {
  const src = seatPortrait({ ...seat, isBot: false, cardSkin: null }, portraits);
  // Start a few alternatives together: a slow request may never error within READY_MS.
  const urls = [...new Set([src, ...fallbackUrls].filter(Boolean))].slice(0, 3);
  const [loaded, setLoaded] = useState([]);
  const visible = urls.find(url => loaded.includes(url));
  return html`<span class="rcards__art rcards__bot-art">
    <${Icon} name="robot" />
    ${urls.map(url => html`<img key=${url} class="rcards__art" src=${url} alt="" draggable="false" hidden=${url !== visible}
      onLoad=${() => setLoaded(previous => previous.includes(url) ? previous : [...previous, url])}
      onError=${() => setLoaded(previous => previous.filter(entry => entry !== url))} />`)}
  </span>`;
}

/**
 * The cards: each doctor's seat card operator (the room's pick, else the room screen's default; a bot from the same pool),
 * its portrait.
 * @param {{ players: any[], seats?: any[] | null, groups?: any[] | null, myId?: any, matchKey: string, elapsedMs: number }} props
 */
export function ReadyCards({ players, seats = null, groups = null, myId = null, matchKey, elapsedMs }) {
  const [on, setOn] = useState(() => readyCardsDue(matchKey, elapsedMs));
  useEffect(() => {
    if (!on) return undefined;
    shown.add(matchKey);
    const id = setTimeout(() => setOn(false), READY_MS);
    return () => clearTimeout(id);
  }, [on]);
  useData('seat-art', 'skins', 'card-roster');
  const myCard = useStore(s => s[CARD_KEY], Object.is, cardStore);
  const mySkin = useStore(s => s[CARD_SKIN_KEY], Object.is, cardStore);
  if (!on) return null;
  const m = data.get('assets');
  const skins = data.get('skins');
  const cards = cardOperators(data.list('chess'), data.get('seat-art'), m, skins);
  const ctx = cardContext(cards, rosterOperators(data.get('card-roster'), cards, m, skins));
  const portraits = { ...ctx, pool: ctx.pool.filter(card => card.assets), m, myId, myCard, mySkin };
  const list = regulationDoctors(players, groups, myId).slice(0, 4);
  const fallbackUrls = [...new Set(portraits.pool.map(card => chessPortraitUrl(m, card) || card.choices?.[0]?.portrait).filter(Boolean))];
  return html`<div class="rcards" role="status" aria-label=${t('准备就绪！')} data-testid="ready-cards">
    <div class="rcards__row">
      ${list.map((p, i) => {
        const seat = (Array.isArray(seats) ? seats.find((s) => s && s.playerId === p.playerId) : null) || { playerId: p.playerId };
        return html`<div key=${p.playerId} class="rcards__card" style=${`--i:${i}`}>
          ${!p.isBot ? html`<${ReadyPortrait} seat=${seat} portraits=${portraits} />` : html`<${ReadyBotPortrait} seat=${seat} portraits=${portraits} fallbackUrls=${fallbackUrls} />`}
          <span class="rcards__bar"><span class="rcards__face"><${PlayerAvatar} player=${p} self=${p.playerId === myId} /></span><b>${p.name || ''}</b></span>
        </div>`;
      })}
    </div>
    <h2 class="rcards__title">${t('准备就绪！')}</h2>
    <span class="rcards__sub">STRONGHOLD PROTOCOL</span>
  </div>`;
}
