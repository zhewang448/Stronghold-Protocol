// Occupied seats only. Room pages keep their physical seat order, including empty slots.
import { useState } from '../../vendor/hooks.module.js';
import { html } from './components.js';
import { poolGroupIdentity } from './gameLogic/groups.js';
import { GROUPED_POOL_MIN_PLAYERS, poolGroupSizes } from '../../../shared/playerCapacity.js';
import { t } from '../../../shared/i18n.js';

export function poolOrderGroups(order) {
  if (!order) return [];
  let start = 0;
  return poolGroupSizes(order.length).map((size, index) => {
    const seats = order.slice(start, start + size);
    start += size;
    return { ...poolGroupIdentity(index + 1), seats };
  });
}

export function PoolOrder({ room, disabled, onChange }) {
  const [selected, setSelected] = useState(null);
  const occupied = room.seats.filter(Boolean).map(s => s.seat);
  const available = occupied.length >= GROUPED_POOL_MIN_PLAYERS && !room.independentPools;
  const order = room.poolOrder;
  const groups = poolOrderGroups(order);
  const pick = (seat, drop = false) => {
    if (disabled || !order) return;
    const from = order.indexOf(selected);
    const to = order.indexOf(seat);
    if (from < 0 || groups.some(g => g.seats.includes(selected) && g.seats.includes(seat))) {
      setSelected(drop || selected === seat ? null : seat);
      return;
    }
    const next = [...order];
    [next[from], next[to]] = [next[to], next[from]];
    setSelected(null);
    onChange(next);
  };
  const hint = room.independentPools ? t('请先关闭独立卡池')
    : !available ? t('至少需要 6 个已入座席位，含 AI')
      : t('仅调整干员和装备库存，轮选不变。席位增减时恢复自动分组。本局不计入官方统计。');
  return html`<div class="rs-pools">
    <label class="rs-opt"><input name="manual-pools" type="checkbox" checked=${!!order} disabled=${disabled || !available}
      onChange=${event => onChange(event.currentTarget.checked ? occupied : null)} />
      <span>${t('手动卡池分组')}<small>${hint}</small></span>
    </label>
    ${order ? html`<div class="rs-pools__list">
      ${!disabled ? html`<small>${t('依次点选不同卡池的两名玩家，或拖动交换')}</small>` : null}
      ${groups.map(g => html`<div class="rs-pools__row" key=${g.id} style=${{ '--pool-color': g.color }}>
        <b>${g.label}</b>
        ${g.seats.map(i => {
          const seat = room.seats[i];
          return html`<button type="button" key=${i} data-pool-seat=${i} disabled=${disabled} title=${seat.name}
            aria-pressed=${selected === i} draggable=${!disabled} onClick=${() => pick(i)}
            onDragStart=${e => { e.dataTransfer.setData('text/plain', String(i)); setSelected(i); }}
            onDragOver=${e => e.preventDefault()} onDrop=${e => { e.preventDefault(); pick(i, true); }}
            onDragEnd=${() => setSelected(null)}>
            <b class="num">${String(i + 1).padStart(2, '0')}</b><span>${seat.name}</span>
          </button>`;
        })}
      </div>`)}
    </div>` : null}
  </div>`;
}
