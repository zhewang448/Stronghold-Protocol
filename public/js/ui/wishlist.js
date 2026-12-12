import { useEffect, useRef, useState } from '../../vendor/hooks.module.js';
import { mergeProgress } from './gameLogic/shop.js';
import { t } from '../../../shared/i18n.js';
import { confirmDialog, html } from './components.js';
import { toast } from './toasts.js';
import { audio } from '../audio.js';

function ownsElite(priv, id, getChess) {
  const base = getChess(id)?.baseId || id;
  return [priv.board, priv.hand, priv.temp].some(list => list?.some(piece => {
    if (piece?.kind !== 'chess') return false;
    const rec = getChess(piece.id);
    return (rec?.baseId || piece.id) === base && (piece.golden || rec?.isGolden);
  }));
}

export function wishMatches(priv, wishes, getChess) {
  const hits = [];
  for (const [index, slot] of (priv?.shop?.slots || []).entries()) {
    if (!slot?.id || slot.sold || !wishes.includes(slot.kind + '/' + slot.id)) continue;
    const chess = slot.kind === 'chess';
    if (chess && ownsElite(priv, slot.id, getChess)) continue;
    const progress = chess ? mergeProgress(priv, slot.id, getChess) : null;
    hits.push({ index, id: slot.id, kind: slot.kind, left: progress ? Math.max(0, progress.need - progress.copies) : null });
  }
  return hits;
}

// One model for the DOM buttons and the canvas shop's native hotspots.
export function wishStar(id, name, list, hit = null, hidden = false) {
  const on = list.includes(id);
  const label = on ? t('将「{name}」移出心愿单', { name }) : t('将「{name}」加入心愿单', { name });
  return { id, label, on, badge: hit ? '★' : null, hidden };
}

export function WishStar({ star, toggle, shop = false }) {
  return html`<button type="button" class=${shop ? 'wish-star wish-star--shop' : 'wish-star'}
    data-wish-id=${star.id} aria-label=${star.label} title=${star.label} aria-pressed=${star.on}
    onClick=${() => toggle(star.id)}>${star.on ? '★' : '☆'}</button>`;
}

// Only announce arrivals. A purchase, a new star, or an updated merge count on a
// card already in this row must not replay the alert. Old servers may omit refreshSeq.
export function wishArrivals(previous, current, matches) {
  if (!previous || previous.key !== current.key || previous.seq !== current.seq) return matches;
  return matches.filter(m => previous.ids[m.index] !== current.ids[m.index]);
}

const NO_WISHES = [];

export function useWishlist({ priv, pub, myId, settings, ownSeat, showShop, rewardRow, getChess, getItem, enabled, refresh }) {
  const key = JSON.stringify([pub?.matchId, myId]);
  const stored = 'sp.wishes.v1';
  const [state, setState] = useState(() => {
    try {
      const saved = JSON.parse(sessionStorage.getItem(stored));
      if (saved?.key === key && Array.isArray(saved.list)) return saved;
    } catch { /* tab memory only */ }
    return { key, list: [] };
  });
  const visible = settings.shopWishlist && ownSeat && priv?.playerId === myId;
  const list = visible && state.key === key ? state.list : NO_WISHES;
  const shop = priv?.shop;
  const row = visible && showShop && !rewardRow ? shop?.slots || [] : [];
  const matches = row.length && list.length ? wishMatches(priv, list, getChess) : [];
  const nameOf = m => (m.kind === 'item' ? getItem(m.id) : getChess(m.id))?.name || m.id;
  const slots = row.map((s, i) => !s?.id || s.sold ? null
    : wishStar(s.kind + '/' + s.id, nameOf(s), list, matches.find(m => m.index === i), !settings.wishShopStars));
  const seq = JSON.stringify([pub?.round, shop?.refreshSeq ?? priv?.stats?.refreshes]);
  const ids = slots.map(star => star?.id || null);
  const rowKey = JSON.stringify(ids);
  const previous = useRef(null);
  useEffect(() => {
    if (!row.length) return;
    const current = { key, seq, ids };
    const hits = wishArrivals(previous.current, current, matches);
    previous.current = current;
    if (!hits.length) return;
    if (settings.wishToast) {
      const names = [...new Set(hits.map(hit => hit.left
        ? t('{name}（距精锐还差 {n} 张）', { name: nameOf(hit), n: hit.left }) : nameOf(hit)))];
      toast(t('★ 心愿单命中 · {names}', { names: names.join(' · ') }), 'success');
    }
    if (settings.wishSound) audio.sfx('click', { volume: .6 });
  }, [key, seq, rowKey]);

  const toggle = id => {
    if (!visible) return;
    const next = { key, list: list.includes(id) ? list.filter(k => k !== id) : [...list, id] };
    setState(next);
    try { sessionStorage.setItem(stored, JSON.stringify(next)); } catch { /* tab memory only */ }
  };
  const latest = useRef(null), asking = useRef(false);
  const shopKey = matches.length ? JSON.stringify([key, seq, matches, rowKey, row.map(s => s?.price)]) : '';
  latest.current = { enabled, shopKey };
  useEffect(() => () => { latest.current = null; }, []);
  const guardedRefresh = async () => {
    if (asking.current || !enabled) return;
    if (settings.wishGuard && matches.length) {
      const names = [...new Set(matches.map(nameOf))];
      asking.current = true;
      let ok;
      try {
        ok = await confirmDialog({ title: t('刷新商店'), text: t('商店里还有心愿单目标「{names}」，仍要刷新吗？', { names: names.join(' · ') }), okText: t('继续刷新') });
      } finally { asking.current = false; }
      const current = latest.current;
      if (!ok || !current?.enabled || current.shopKey !== shopKey) return;
    }
    return refresh();
  };
  return { list, slots, toggle, visible, guardedRefresh };
}
