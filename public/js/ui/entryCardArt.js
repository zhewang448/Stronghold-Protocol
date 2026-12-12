// Entry screens resolve the same room card and outfit as the waiting-room seat cards.
import { useMemo } from '../../vendor/hooks.module.js';
import { data, useData } from '../data.js';
import { useStore } from '../store.js';
import { CARD_ROSTER } from '../../../shared/cardRoster.js';
import { CARD_KEY, CARD_SKIN_KEY, cardStore, cardOperators, cardContext, rosterOperators, seatOperator, seatCardSkin } from './seatArt.js';
import { SKINS_KEY, skinsStore } from './skins.js';
import { settingsStore } from './settingsStore.js';

/** Resolve a real seat's pick and outfit, with the same default for an unset card. Bots get the default operator. */
export function entryCardAppearance(seat, ctx, own = {}) {
  const pick = seatOperator({ ...seat, isBot: false }, ctx, { myId: own.myId, myCard: own.myCard ?? seat?.card });
  if (!pick) return null;
  const cardSkin = seat.playerId === own.myId ? own.mySkin : seat.cardSkin;
  const override = own.otherSkins !== false || seat.playerId === own.myId ? cardSkin : null;
  return { ...pick, skinId: override || seatCardSkin(seat, pick.chess.charId, own) };
}

/** The live entry screens use the current room's pool, cross-period roster and local/published skin preferences. */
export function useEntryCardOptions(players, seats, myId) {
  useData('chess', 'backups', 'assets', 'seat-art', 'skins', CARD_ROSTER);
  const chess = data.get('chess'), backups = data.get('backups'), roster = data.getRaw(CARD_ROSTER);
  const m = data.get('assets'), skins = data.get('skins'), catalogue = data.get('seat-art');
  const rosterState = data.status(CARD_ROSTER);
  const portraits = useMemo(() => {
    // The extension catalogue supplies outfit choices, not the period or elite form of a card.
    const list = cardOperators(Object.values(chess || {}), backups, m, skins);
    const extra = rosterOperators(roster, list, m, skins);
    const ctx = cardContext(list, { extra, pending: !backups || rosterState === 'idle' || rosterState === 'loading' });
    if (catalogue) {
      for (const card of cardOperators([], catalogue, m, skins)) {
        const official = ctx.byChar.get(card.charId);
        ctx.byChar.set(card.charId, official ? { ...official, choices: card.choices } : card);
      }
    }
    return { ...ctx, m };
  }, [chess, backups, roster, rosterState, m, skins, catalogue]);
  const mySkin = useStore(s => s[CARD_SKIN_KEY], Object.is, cardStore);
  const myCard = useStore(s => s[CARD_KEY], Object.is, cardStore);
  const localSkins = useStore(s => s[SKINS_KEY], Object.is, skinsStore);
  const otherSkins = useStore(s => s.otherSkins !== false, Object.is, settingsStore);
  // an empty seats list (a match screen before the room state arrives) must not hide the match players' outfits (§37.493)
  return { portraits, own: { myId, myCard, mySkin, localSkins, players: Array.isArray(seats) && seats.length ? seats : players, otherSkins } };
}
