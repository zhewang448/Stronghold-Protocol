import { poolRows } from './gameLogic/poolOverview.js';
import { useRef, useState } from '../../vendor/hooks.module.js';
import { html, Icon, Modal } from './components.js';
import { data } from '../data.js';
import { t } from '../../../shared/i18n.js';

import { UnitThumb, RichText } from './gameComponents.js';
import { useHudMeasure } from './hudDock.js';
import { WishStar, wishStar } from './wishlist.js';
import { ClientPreference } from './clientPreference.js';
import { settingsStore } from './settingsStore.js';
import { useStore } from '../store.js';

const poolTitle = withWishes => withWishes ? t('卡池与心愿单') : t('卡池总览');

export function PoolOverviewEntry({ onOpen, open, collapsed, canvas, withWishes = false }) {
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
  }, [collapsed, canvas, withWishes]);
  return html`<button ref=${ref} type="button" class="pool-overview__entry" aria-haspopup="dialog" aria-expanded=${open}
    aria-label=${poolTitle(withWishes)} onClick=${onOpen}><span class="btn pool-overview__entry-face"><${Icon} name="search" />${poolTitle(withWishes)}</span></button>`;
}

export function PoolOverview({ priv, scope, onClose, wishlist = null }) {
  const [tab, setTab] = useState('chess');
  const kind = tab === 'wishes' && !wishlist?.visible ? 'chess' : tab;
  const title = poolTitle(wishlist?.visible);
  const [query, setQuery] = useState('');
  const [available, setAvailable] = useState(false);
  const [tier, setTier] = useState('');
  const [selectedId, setSelectedId] = useState(null);
  const [byStock, setByStock] = useState(false);
  const { tiers, visible } = poolRows(priv, { kind, query, available, tier, byStock, wishes: wishlist?.list });
  const selected = visible.find(row => row.key === selectedId);
  const groups = byStock ? [[null, visible]] : tiers.map(value => [value, visible.filter(row => row.tier === value)]);
  const changeKind = value => {
    if (value === kind) return;
    setTab(value);
    setTier('');
    setSelectedId(null);
    if (value === 'wishes') { setQuery(''); setAvailable(false); }
  };
  return html`<${Modal} open=${true} title=${title} onClose=${onClose} closeX=${true} class="pool-overview" veilClass="pool-overview__veil">
    <div class="pool-overview__filters">
      <button type="button" class="btn" aria-pressed=${kind === 'chess'} onClick=${() => changeKind('chess')}>${t('干员')}</button>
      <button type="button" class="btn" aria-pressed=${kind === 'item'} onClick=${() => changeKind('item')}>${t('装备')}</button>
      ${wishlist?.visible && html`<button type="button" class="btn pool-overview__wishes" aria-pressed=${kind === 'wishes'} onClick=${() => changeKind('wishes')}>★ ${t('心愿单')} ${wishlist.list.length}</button>`}
      <input type="search" aria-label=${t('搜索名称')} placeholder=${t('搜索名称')} value=${query} onInput=${event => setQuery(event.currentTarget.value)} />
      <select aria-label=${t('等阶')} value=${tier} onChange=${event => setTier(event.currentTarget.value)}>
        <option value="">${t('全部')} · ${t('等阶')}</option>
        ${tiers.map(value => html`<option key=${value} value=${value}>${t('等阶')} ${value}</option>`)}
      </select>
      <label><input type="checkbox" checked=${available} onChange=${event => setAvailable(event.currentTarget.checked)} /> ${t('隐藏已耗尽')}</label>
      <button type="button" class="btn" aria-pressed=${byStock} onClick=${() => setByStock(!byStock)}>${t('剩余')} ↑</button>
      <span class="pool-overview__scope">${scope === 'independent' ? t('个人独立卡池') : scope === 'shared' ? t('同组共享卡池') : t('个人卡池')} · <b>${visible.length}</b></span>
    </div>
    <div class="pool-overview__list" tabindex="0" aria-label=${title}>
      ${!visible.length ? html`<p role="status">${kind === 'wishes' && !wishlist.list.length ? t('点击干员或装备左上角的星标，加入心愿单。') : t('没有匹配的条目')}</p>` : null}
      ${groups.filter(([, entries]) => entries.length).map(([value, entries]) => html`<section key=${value ?? 'stock'}>
        ${value !== null ? html`<h4>${t('等阶')} ${value}</h4>` : null}
        <div class="pool-overview__grid">${entries.map(row => html`<div key=${row.key} class=${wishlist?.visible ? 'pool-overview__cell has-wish-star' : 'pool-overview__cell'}><button type="button"
          class=${`pool-overview__card${row.count === 0 ? ' is-empty' : ''}`} aria-pressed=${row.key === selectedId}
          onClick=${() => setSelectedId(row.key === selectedId ? null : row.key)}>
          <${UnitThumb} kind=${row.kind} id=${row.id} rec=${row.card} tier=${row.tier} />
          <b class="pool-overview__count num" aria-label=${row.count === null ? t('卡池不限量') : t('卡池剩余 {n} 张', { n: row.count })}>${row.count ?? '∞'}</b>
          <span class="pool-overview__name" title=${row.name}>${row.name}</span>
        </button>
        ${wishlist?.visible && html`<${WishStar} star=${wishStar(row.key, row.name, wishlist.list)} toggle=${wishlist.toggle} />`}
        </div>`)}</div>
      </section>`)}
    </div>
    ${selected ? html`<section class="pool-overview__detail" aria-live="polite">
      <${UnitThumb} kind=${selected.kind} id=${selected.id} rec=${selected.card} tier=${selected.tier} />
      <div><h4>${selected.name}
        ${wishlist?.visible && html`<button class="btn" type="button" data-testid="wish-toggle" aria-pressed=${wishlist.list.includes(selected.key)}
          onClick=${() => wishlist.toggle(selected.key)}>${wishlist.list.includes(selected.key) ? t('移出心愿单') : t('加入心愿单')}</button>`}</h4>
        <p>${selected.count === null ? t('卡池不限量') : t('卡池剩余 {n} 张', { n: selected.count })}
          ${selected.card.isDiy ? html` · ${t('自选个人卡池')}` : null}</p>
        ${selected.card.bonds?.length ? html`<p>${t('盟约')} · ${selected.card.bonds.map(id => data.lookup('bonds', id)?.name || id).join(' / ')}</p>` : null}
        ${selected.card.descRaw || selected.card.desc ? html`<${RichText} text=${selected.card.descRaw || selected.card.desc} />` : null}
      </div>
    </section>` : null}
    ${wishlist?.visible && html`<div class="pool-overview__options">
      <${WishOption} name="wishGuard" label=${t('刷新保护')} />
      <${WishOption} name="wishToast" label=${t('命中提示')} />
      <${WishOption} name="wishShopStars" label=${t('显示商店星标')} />
    </div>`}
  <//>`;
}

function WishOption({ name, label }) {
  const value = useStore(s => s[name], Object.is, settingsStore);
  return html`<${ClientPreference} name=${'settings.' + name}>
    <label><input type="checkbox" checked=${value} onChange=${e => settingsStore.set({ [name]: e.currentTarget.checked })} /> ${label}</label>
  <//>`;
}
