import { useRef, useState } from '../../vendor/hooks.module.js';
import { html, Icon, Modal } from './components.js';
import { data } from '../data.js';
import { t } from '../../../shared/i18n.js';

import { UnitThumb, RichText } from './gameComponents.js';
import { useHudMeasure } from './hudDock.js';

export function PoolOverviewEntry({ onOpen, open, collapsed, canvas }) {
  const ref = useRef(null);
  useHudMeasure(ref, () => {
    const button = ref.current;
    const hud = button?.parentElement;
    const shop = hud?.querySelector(canvas ? '.shop-webgl--game' : collapsed ? '.shopbar-tab' : '.shopbar');
    if (!shop) { if (button) delete button.dataset.positioned; return; }
    const frame = hud.getBoundingClientRect();
    const stage = shop.querySelector(canvas ? '.shop-webgl__stage' : '.shopbar__cluster');
    const style = stage && getComputedStyle(stage);
    const scale = style ? parseFloat(canvas ? style.getPropertyValue('--shop-stage-scale')
      : style.getPropertyValue('--reg-k') || style.getPropertyValue('--reg-k-max')) : 1;
    button.style.setProperty('--pool-entry-scale', String(scale > 0 ? scale : 1));
    const bounds = (stage || shop).getBoundingClientRect();
    const top = Math.min(bounds.top, ...[...shop.querySelectorAll('.shopbar__tools, .scard__stock')]
      .map(node => node.getBoundingClientRect().top));
    button.style.right = `${Math.max(4, frame.right - bounds.right)}px`;
    button.style.top = `${top - frame.top - button.offsetHeight - 6}px`;
    button.dataset.positioned = '';
  }, [collapsed, canvas]);
  return html`<button ref=${ref} type="button" class="pool-overview__entry" aria-haspopup="dialog" aria-expanded=${open}
    aria-label=${t('卡池总览')} onClick=${onOpen}><span class="btn pool-overview__entry-face"><${Icon} name="search" />${t('卡池总览')}</span></button>`;
}

export function PoolOverview({ shop, scope, onClose }) {
  const [kind, setKind] = useState('chess');
  const [query, setQuery] = useState('');
  const [available, setAvailable] = useState(false);
  const [tier, setTier] = useState('');
  const [selectedId, setSelectedId] = useState(null);
  const [byStock, setByStock] = useState(false);
  const counts = kind === 'chess' ? shop.chessStock : shop.itemStock;
  const needle = query.trim().toLowerCase();
  const rows = Object.entries(counts || {}).flatMap(([id, count]) => {
    const card = data.lookup(kind === 'chess' ? 'chess' : 'items', id);
    if (!card || available && count === 0) return [];
    if (needle && ![card.name, card.appellation, id].some(value => value?.toLowerCase().includes(needle))) return [];
    return [{ id, card, name: card.name || id, tier: card.tier, count }];
  }).sort((a, b) => a.tier - b.tier || a.name.localeCompare(b.name));
  const tiers = [...new Set(rows.map(row => row.tier))];
  const visible = tier ? rows.filter(row => String(row.tier) === tier) : rows;
  if (byStock) visible.sort((a, b) => (a.count ?? Infinity) - (b.count ?? Infinity));
  const selected = visible.find(row => row.id === selectedId);
  const groups = byStock ? [[null, visible]] : tiers.map(value => [value, visible.filter(row => row.tier === value)]);
  const changeKind = value => { setKind(value); setTier(''); setSelectedId(null); };
  return html`<${Modal} open=${true} title=${t('卡池总览')} onClose=${onClose} closeX=${true} class="pool-overview" veilClass="pool-overview__veil">
    <div class="pool-overview__filters">
      <button type="button" class="btn" aria-pressed=${kind === 'chess'} onClick=${() => changeKind('chess')}>${t('干员')}</button>
      <button type="button" class="btn" aria-pressed=${kind === 'item'} onClick=${() => changeKind('item')}>${t('装备')}</button>
      <input type="search" aria-label=${t('搜索名称')} placeholder=${t('搜索名称')} value=${query} onInput=${event => setQuery(event.currentTarget.value)} />
      <select aria-label=${t('等阶')} value=${tier} onChange=${event => setTier(event.currentTarget.value)}>
        <option value="">${t('全部')} · ${t('等阶')}</option>
        ${tiers.map(value => html`<option key=${value} value=${value}>${t('等阶')} ${value}</option>`)}
      </select>
      <label><input type="checkbox" checked=${available} onChange=${event => setAvailable(event.currentTarget.checked)} /> ${t('隐藏已耗尽')}</label>
      <button type="button" class="btn" aria-pressed=${byStock} onClick=${() => setByStock(!byStock)}>${t('剩余')} ↑</button>
    </div>
    <p class="pool-overview__scope">${scope === 'independent' ? t('个人独立卡池') : scope === 'shared' ? t('同组共享卡池') : t('个人卡池')} · <b>${visible.length}</b></p>
    <div class="pool-overview__list" tabindex="0" aria-label=${t('卡池总览')}>
      ${!visible.length ? html`<p role="status">${t('没有匹配的条目')}</p>` : null}
      ${groups.filter(([, entries]) => entries.length).map(([value, entries]) => html`<section key=${value ?? 'stock'}>
        ${value !== null ? html`<h4>${t('等阶')} ${value}</h4>` : null}
        <div class="pool-overview__grid">${entries.map(row => html`<button key=${row.id} type="button"
          class=${`pool-overview__card${row.count === 0 ? ' is-empty' : ''}`} aria-pressed=${row.id === selectedId}
          onClick=${() => setSelectedId(row.id === selectedId ? null : row.id)}>
          <${UnitThumb} kind=${kind} id=${row.id} rec=${row.card} tier=${row.tier} />
          <b class="pool-overview__count num" aria-label=${row.count === null ? t('卡池不限量') : t('卡池剩余 {n} 张', { n: row.count })}>${row.count ?? '∞'}</b>
          <span>${row.name}</span>
        </button>`)}</div>
      </section>`)}
    </div>
    ${selected ? html`<section class="pool-overview__detail" aria-live="polite">
      <${UnitThumb} kind=${kind} id=${selected.id} rec=${selected.card} tier=${selected.tier} />
      <div><h4>${selected.name}</h4>
        <p>${selected.count === null ? t('卡池不限量') : t('卡池剩余 {n} 张', { n: selected.count })}
          ${selected.card.isDiy ? html` · ${t('自选个人卡池')}` : null}</p>
        ${selected.card.bonds?.length ? html`<p>${t('盟约')} · ${selected.card.bonds.map(id => data.lookup('bonds', id)?.name || id).join(' / ')}</p>` : null}
        ${selected.card.descRaw || selected.card.desc ? html`<${RichText} text=${selected.card.descRaw || selected.card.desc} />` : null}
      </div>
    </section>` : null}
  <//>`;
}
