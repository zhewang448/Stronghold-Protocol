import { data } from '../../data.js';
import { ownDiyRecord } from './diy.js';

// Keep tier options stable while the query or live stock changes.
export function poolRows(priv, { kind, query = '', available = false, tier = '', byStock = false }) {
  const { shop } = priv;
  const diyData = { chess: data.get('chess'), backups: data.get('backups') };
  const counts = kind === 'chess' ? shop.chessStock : shop.itemStock;
  const needle = query.trim().toLowerCase();
  const rows = Object.entries(counts || {}).flatMap(([id, count]) => {
    const base = data.lookup(kind === 'chess' ? 'chess' : 'items', id);
    if (!base) return [];
    const card = kind === 'chess' && base.isDiy ? ownDiyRecord(base, priv, diyData) || base : base;
    return [{ id, card, name: card.name || id, tier: card.tier, count }];
  }).sort((a, b) => a.tier - b.tier || a.name.localeCompare(b.name));
  const tiers = [...new Set(rows.map(row => row.tier))];
  const visible = rows.filter(({ card, id, count }) =>
    (!tier || String(card.tier) === tier) && (!available || count !== 0) &&
    (!needle || [card.name, card.appellation, id].some(value => value?.toLowerCase().includes(needle))));
  if (byStock) visible.sort((a, b) => (a.count ?? Infinity) - (b.count ?? Infinity));
  return { tiers, visible };
}
