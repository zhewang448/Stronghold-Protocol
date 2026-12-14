// MovCloud PR #922 b3a9a994 (GPL-3.0-or-later), adapted to this fork's grouped 4–20-seat roster.
// Local interaction [ASSUMED]: hover previews, avatar clicks pin, and battlefield navigation dismisses the preview.
import { useEffect, useLayoutEffect, useRef, useState } from '../../vendor/hooks.module.js';
import { html, Icon, BondDisc } from './components.js';
import { UnitThumb, BandIcon, RichText } from './gameComponents.js';
import { bondDisplay, visibleStripBonds } from './bondStrip.js';
import { bondIconUrl } from './assetUrls.js';
import { useHudMeasure } from './hudDock.js';
import { data } from '../data.js';
import { t } from '../../../shared/i18n.js';

export function flyOpChessId(unit, lookup = (id) => data.lookup('chess', id), records = () => data.list('chess')) {
  if (!unit || typeof unit.id !== 'string') return null;
  const known = lookup(unit.id);
  if (known) return unit.golden && known.goldenId ? known.goldenId : unit.id;
  const candidates = records().filter((rec) => rec.charId === unit.id);
  return (candidates.find((rec) => !!rec.isGolden === !!unit.golden) || candidates[0])?.chessId || null;
}

export function flyOpRec(unit, lookup = (id) => data.lookup('chess', id)) {
  if (!unit || typeof unit.id !== 'string' || lookup(unit.id)) return null;
  const rec = data.list('chess').find((c) => c.charId === unit.id);
  return { charId: unit.id, name: rec?.name || unit.id, tier: rec?.tier, assets: { avatar: unit.id }, isGolden: !!unit.golden };
}

/** Upstream board discs include the bond name and stack count, without a stage numeral. */
export function FlyBonds({ bonds, ownerId, onBond, layersDisabled }) {
  const manifest = data.get('assets');
  return visibleStripBonds(bonds, true)
    .map((bond) => {
      const { record: rec, thresholds, count, tier, phased, total, tempLayers } = bondDisplay(bond.bondId, bond);
      const name = rec?.name || bond.bondId;
      const title = `${name} ${count}/${thresholds[0] ?? '-'}${bond.harmony > 0 ? t('（含调和 +{harmony}）', { harmony: bond.harmony }) : ''}`;
      return html`<${BondDisc} key=${bond.bondId} name=${name} icon=${bondIconUrl(manifest, bond.bondId)}
        layers=${rec?.noStack ? undefined : total} tier=${tier} class=${tempLayers > 0 ? 'has-temp-layers' : undefined}
        members=${count} minCount=${thresholds[0] ?? 0} maxCount=${rec?.maxCount} phased=${phased}
        active=${!!bond.active} size="sm"
        layersDisabled=${layersDisabled} title=${title} onClick=${onBond ? () => onBond(bond.bondId, ownerId) : undefined} />`;
    });
}

function FlyOps({ ops, player, onOp }) {
  return ops.map((unit, index) => {
    const id = flyOpChessId(unit), rec = flyOpRec(unit);
    const thumb = html`<${UnitThumb} id=${unit.id} rec=${rec} golden=${!!unit.golden} ownerId=${player.playerId} size="xs" showTier=${true} class=${unit.golden ? 'team__fly-elite' : undefined} />`;
    const name = data.lookup('chess', id)?.name || rec?.name || unit.id;
    const eq = Array.isArray(unit.eq) ? unit.eq : [];
    const label = [name, unit.golden && t('精锐'), eq.length && `${t('装备')} ${eq.length}`].filter(Boolean).join(' · ');
    const bars = eq.length ? html`<span class=${eq.length > 3 ? 'team__fly-eq is-many' : 'team__fly-eq'} aria-hidden="true">
      ${eq.map((fused, i) => html`<i key=${i} class=${fused ? 'is-fused' : null}></i>`)}</span>` : null;
    return onOp && id ? html`<button type="button" key=${`${unit.id}:${index}`} class="team__fly-opcell team__fly-opbtn"
      aria-label=${label} title=${label}
      onClick=${() => onOp({ ...unit, id }, player)}>${bars}${thumb}</button>` : html`<span class="team__fly-opcell" key=${`${unit.id}:${index}`}>${bars}${thumb}</span>`;
  });
}

function BandPopup({ band, onClose }) {
  const rec = data.lookup('bands', band.id);
  if (!rec) return null;
  return html`<div class="team__fly-bandpop" role="dialog" aria-label=${t('策略')}
    style=${{ left: `${band.left}px`, top: `${band.top}px` }}>
    <header class="team__fly-bandpop-head">
      <${BandIcon} bandId=${band.id} />
      <div><small>${band.owner ? t('{bandOwner} 的策略', { bandOwner: band.owner }) : t('我的策略')}</small>
        <b>${rec.name}${rec.effectName ? html` <small>${rec.effectName}</small>` : null}</b></div>
      <button type="button" class="team__fly-close" aria-label=${t('关闭')} onClick=${onClose}><${Icon} name="close" /></button>
    </header>
    <${RichText} as="p" text=${rec.descRaw || rec.desc} />
  </div>`;
}

// The DOM stock strip sits above its card. The canvas spans the whole HUD, so only its visible
// hotspots describe occupied space. Keep cards below the roster and tools to the right of it.
const SHOP_CARDS = '.shopbar__row, .scard__stock, .shop-webgl--game .shop-webgl__slot:not([hidden]), [data-shop-webgl-action="levelUp"]:not([hidden])';
const FLYOUT_BLOCKERS = '.readywrap, .shopbar__tools .toolbtn, .shopbar__remain, .shopbar-tab, .pool-overview__entry, .shop-webgl--game .shop-webgl__hit:not([hidden])';

function fitRoster(panel, list, hud, open) {
  const frame = hud.getBoundingClientRect();
  let bottom = frame.bottom;
  if (open) {
    for (const card of hud.querySelectorAll(SHOP_CARDS)) {
      const r = card.getBoundingClientRect();
      if (r.width && r.height) bottom = Math.min(bottom, r.top - 4);
    }
  }
  panel.style.setProperty('--team-shop-clearance', `${frame.bottom - bottom}px`);
  if (panel.classList.contains('team--many')) {
    panel.removeAttribute('data-scroll');
    return;
  }
  // scrollHeight also counts the transparent 44px hit areas of the first/last controls.
  const last = list.lastElementChild;
  const height = last ? last.getBoundingClientRect().bottom - list.getBoundingClientRect().top + list.scrollTop : 0;
  panel.style.setProperty('--team-height', `${height}px`);
  const corner = parseFloat(getComputedStyle(hud).getPropertyValue('--hud-corner-clearance')) || 0;
  const available = Math.min(bottom, frame.bottom - corner) - panel.getBoundingClientRect().top;
  panel.toggleAttribute('data-scroll', height > available + 1);
}

export function TeamFlyout({ panelRef, players, myId = null, phaseKey = null, viewKey = null, openRequest = null, avatarClickGap = 500, hoverExpand = false, layersDisabled = false, bondsForPlayer = null, onBond = null, onOp = null }) {
  const [open, setOpen] = useState(false), [present, setPresent] = useState(false), [layout, setLayout] = useState(null), [band, setBand] = useState(null);
  const scroll = useRef(null), drag = useRef(null), dragged = useRef(false);
  const hoverTimer = useRef(0), hover = useRef({ inside: false, pinned: false, blocked: false });
  const lastAvatar = useRef(null);
  const ids = players.map((p) => p.playerId).join(':');
  const close = () => {
    clearTimeout(hoverTimer.current);
    lastAvatar.current = null;
    hover.current.pinned = false;
    hover.current.blocked = hover.current.inside;
    setOpen(false);
  };
  useEffect(() => {
    if (!openRequest) return;
    if (hover.current.pinned && lastAvatar.current?.id === openRequest.id) {
      if (openRequest.at - lastAvatar.current.at >= avatarClickGap) close();
      return;
    }
    lastAvatar.current = openRequest;
    clearTimeout(hoverTimer.current);
    hover.current.pinned = true;
    hover.current.blocked = false;
    setOpen(true);
  }, [openRequest]);
  // A navigation takes priority over an avatar request from the same event.
  useEffect(() => { close(); setBand(null); }, [phaseKey, viewKey]);
  useEffect(() => {
    if (!hoverExpand) {
      hover.current.inside = false;
      hover.current.blocked = false;
      if (!hover.current.pinned) setOpen(false);
      return;
    }
    const panel = panelRef.current;
    if (!panel) return;
    const enter = (event) => {
      if (event.pointerType === 'touch' || !matchMedia('(hover: hover) and (pointer: fine)').matches) return;
      hover.current.inside = true;
      clearTimeout(hoverTimer.current);
      if (hover.current.blocked || hover.current.pinned) return;
      hoverTimer.current = setTimeout(() => setOpen(true), 100);
    };
    const leave = () => {
      hover.current.inside = false;
      hover.current.blocked = false;
      clearTimeout(hoverTimer.current);
      if (!hover.current.pinned) hoverTimer.current = setTimeout(() => {
        if (!hover.current.inside && !hover.current.pinned) setOpen(false);
      }, 90);
    };
    panel.addEventListener('pointerenter', enter);
    panel.addEventListener('pointerleave', leave);
    return () => { clearTimeout(hoverTimer.current); panel.removeEventListener('pointerenter', enter); panel.removeEventListener('pointerleave', leave); };
  }, [panelRef, hoverExpand]);
  useEffect(() => {
    if (open) { setPresent(true); return; }
    if (!present) return;
    const timer = setTimeout(() => setPresent(false), matchMedia('(prefers-reduced-motion: reduce)').matches ? 80 : 120);
    return () => clearTimeout(timer);
  }, [open, present]);
  useEffect(() => {
    if (open) return;
    setBand(null);
    drag.current = null;
    dragged.current = false;
  }, [open]);
  useHudMeasure(panelRef, () => {
    const panel = panelRef.current, list = panel?.querySelector('.team__list');
    if (!list) return;
    const hud = panel.closest('.gm__hud');
    if (hud) fitRoster(panel, list, hud, open);
    if (!open) return;
    const base = panel.getBoundingClientRect(), box = list.getBoundingClientRect();
    const effects = hud?.querySelector('.gm__effects');
    const edge = effects?.getBoundingClientRect();
    let right = Math.min(innerWidth, hud?.getBoundingClientRect().right ?? innerWidth) - 8;
    if (edge?.width && edge.left > base.right) right = Math.min(right, edge.left - 8);
    for (const tool of hud?.querySelectorAll(FLYOUT_BLOCKERS) || []) {
      const r = tool.getBoundingClientRect();
      if (r.width && r.height && r.top < box.bottom && r.bottom > box.top && r.right > base.right) right = Math.min(right, r.left - 8);
    }
    const minSquare = panel.classList.contains('team--many') && matchMedia('(pointer: coarse)').matches ? 44 : 0;
    let end = 0;
    const rows = [...list.querySelectorAll('.team__row[data-player-id]')].map((row) => {
      const rect = row.getBoundingClientRect(), top = rect.top - box.top + list.scrollTop;
      const square = Math.min(rect.height, Math.max(minSquare, row.querySelector('.pavatar')?.getBoundingClientRect().height || rect.height));
      const item = { id: row.dataset.playerId, height: rect.height, square, gap: Math.max(0, top - end) };
      end = top + rect.height;
      return item;
    });
    const next = { rows, bottom: Math.max(0, list.scrollHeight - end), top: box.top - base.top, height: list.clientHeight,
      backdropLeft: -base.left, backdropWidth: right, width: Math.max(0, right - base.right) };
    setLayout((old) => JSON.stringify(old) === JSON.stringify(next) ? old : next);
  }, [open, ids, panelRef], open ? '.gm__effects, .readywrap, .pool-overview__entry, .shopbar__tools, .scard__stock' : '');
  useEffect(() => {
    const list = panelRef.current?.querySelector('.team__list');
    if (!open || !list) return;
    // Opening the watch action can grow a row or shorten the list. Reveal it once, then allow
    // scrolling back to the other players without snapping to the selected avatar again.
    const selected = list.querySelector('.team__row.is-open');
    if (selected && list.scrollHeight > list.clientHeight) {
      const row = selected.getBoundingClientRect(), box = list.getBoundingClientRect();
      if (row.bottom > box.bottom) list.scrollTop += row.bottom - box.bottom;
      else if (row.top < box.top) list.scrollTop -= box.top - row.top;
    }
    const sync = () => { if (scroll.current) scroll.current.scrollTop = list.scrollTop; };
    sync();
    list.addEventListener('scroll', sync, { passive: true });
    return () => list.removeEventListener('scroll', sync);
  }, [open, ids, panelRef, openRequest, layout?.height]);
  useEffect(() => {
    const window = scroll.current?.parentElement;
    if (!open || !window) return;
    const tracks = [...window.querySelectorAll('.team__fly-track')];
    const padding = node => {
      const style = getComputedStyle(node);
      return parseFloat(style.paddingLeft) + parseFloat(style.paddingRight);
    };
    const measure = () => {
      const rows = [...window.querySelectorAll('.team__fly-row')];
      const contentWidth = selector => Math.max(0, ...tracks.filter(track => track.parentElement.matches(selector))
        .map(track => track.getBoundingClientRect().width + padding(track.parentElement)));
      const bonds = contentWidth('.team__fly-bonds');
      const ops = contentWidth('.team__fly-ops');
      for (const row of rows) {
        const square = row.querySelector('.team__fly-band').getBoundingClientRect().width;
        const available = Math.max(0, row.clientWidth - square - 2 * parseFloat(getComputedStyle(row).columnGap));
        const opMinimum = Math.min(ops, available / 2);
        row.style.setProperty('--fly-bonds', `${Math.min(Math.max(bonds, available / 2), available - opMinimum)}px`);
      }
    };
    const resize = new ResizeObserver(measure);
    resize.observe(window);
    for (const track of tracks) resize.observe(track);
    measure();
    return () => resize.disconnect();
  }, [open, layout, players]);
  useEffect(() => {
    if (!open || !scroll.current) return;
    scroll.current.scrollTop = panelRef.current?.querySelector('.team__list')?.scrollTop || 0;
  }, [open, layout, panelRef]);
  useEffect(() => {
    if (!open) return;
    const away = (event) => {
      if (event.button === 0 && !panelRef.current?.contains(event.target)) close();
    };
    document.addEventListener('pointerdown', away, true);
    return () => document.removeEventListener('pointerdown', away, true);
  }, [open, panelRef]);
  useLayoutEffect(() => {
    const panel = panelRef.current;
    if (!open || !panel) return;
    panel.setAttribute('data-flyout-open', '');
    return () => panel.removeAttribute('data-flyout-open');
  }, [open, panelRef]);
  const down = (event) => {
    dragged.current = false;
    if (event.pointerType !== 'mouse' || event.button !== 0) return;
    const cell = event.target instanceof Element ? event.target.closest('.team__fly-cell') : null;
    if (!cell || cell.scrollWidth <= cell.clientWidth + 1) return;
    drag.current = { cell, id: event.pointerId, x: event.clientX, left: cell.scrollLeft, moved: false };
  };
  const move = (event) => {
    const current = drag.current;
    if (!current || current.id !== event.pointerId) return;
    const dx = event.clientX - current.x;
    if (!current.moved && Math.abs(dx) > 4) {
      current.moved = true;
      dragged.current = true;
      current.cell.classList.add('is-dragging');
      current.cell.setPointerCapture(event.pointerId);
    }
    if (current.moved) { event.preventDefault(); current.cell.scrollLeft = current.left - dx; }
  };
  const up = (event) => {
    const current = drag.current;
    if (!current || current.id !== event.pointerId) return;
    drag.current = null;
    current.cell.classList.remove('is-dragging');
    if (current.cell.hasPointerCapture(event.pointerId)) current.cell.releasePointerCapture(event.pointerId);
  };
  const openBand = (player, element) => {
    const rect = element.getBoundingClientRect();
    const width = Math.min(360, innerWidth - 16);
    setBand({ id: player.bandId, owner: player.playerId === myId ? null : player.name,
      left: Math.max(8, Math.min(rect.left - width - 8, innerWidth - width - 8)),
      top: Math.max(8, Math.min(rect.top, innerHeight - Math.min(280, innerHeight - 16))) });
  };
  const byId = new Map(players.map((p) => [p.playerId, p]));
  return html`${open && layout ? html`<div class="team__fly-bg" style=${{ left: layout.backdropLeft, width: layout.backdropWidth }} aria-hidden="true"></div>` : null}<div class=${`team__fly${open ? ' is-open' : present ? ' is-closing' : ''}`} onKeyDown=${(event) => {
    if (event.key === 'Escape' && open) { event.stopPropagation();
      const id = lastAvatar.current?.id;
      close();
      const buttons = [...(panelRef.current?.querySelectorAll('.team__row:not(.is-self) .team__btn') || [])];
      const origin = buttons.find(button => button.closest('.team__row')?.dataset.playerId === id);
      (origin || buttons[0])?.focus({ preventScroll: true }); }
  }}>
    ${(open || present) && layout ? html`<div id="team-bonds" class="team__fly-window" role="region" aria-label=${t('队友速查')}
      aria-hidden=${String(!open)} inert=${!open}
      style=${{ top: `${layout.top}px`, height: `${layout.height}px`, width: `${layout.width}px` }}>
      <div class="team__fly-scroll" ref=${scroll} onPointerDown=${down} onPointerMove=${move} onPointerUp=${up} onPointerCancel=${up}
        onClickCapture=${(event) => { if (dragged.current) { dragged.current = false; event.preventDefault(); event.stopPropagation(); } }}>
        ${(layout.rows || []).filter((row) => byId.has(row.id)).map((row) => {
          const player = byId.get(row.id), empty = player.hidden || player.alive === false;
          const bonds = empty ? [] : bondsForPlayer?.(player.playerId) ?? player.bonds ?? [];
          const ops = !empty && Array.isArray(player.boardOps) ? player.boardOps.filter((unit) => unit && typeof unit.id === 'string') : [];
          const strategy = !empty && player.bandId ? data.lookup('bands', player.bandId) : null;
          return html`<section key=${row.id} class="team__fly-row" data-player-id=${row.id} aria-label=${player.name}
            style=${{ height: `${row.height}px`, marginTop: `${row.gap}px`, '--fly-square': `${row.square}px` }}>
            <div class="team__fly-cell team__fly-bonds" tabindex="0" aria-label=${t('盟约')}>
              <div class="team__fly-track"><${FlyBonds} bonds=${bonds} ownerId=${player.playerId} onBond=${onBond} layersDisabled=${layersDisabled} /></div>
            </div>
            <div class="team__fly-cell team__fly-ops" tabindex="0" aria-label=${t('在场')}>
              <div class="team__fly-track"><${FlyOps} ops=${ops} player=${player} onOp=${onOp} /></div>
            </div>
            ${strategy ? html`<button type="button" class="team__fly-band" aria-label=${t('策略')} title=${strategy.name || ''}
              onClick=${(event) => openBand(player, event.currentTarget)}><${BandIcon} bandId=${player.bandId} />
              <span class="team__fly-band__zoom" aria-hidden="true"><${Icon} name="search" /></span></button>`
              : html`<div class="team__fly-band is-empty" aria-label=${t('策略')}></div>`}
          </section>`;
        })}
        <span class="team__fly-spacer" style=${{ height: `${layout.bottom}px` }} aria-hidden="true"></span>
      </div>
    </div>` : null}
    ${open && band ? html`<${BandPopup} band=${band} onClose=${() => setBand(null)} />` : null}
  </div>`;
}
