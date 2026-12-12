import { useEffect, useRef, useState } from '../../vendor/hooks.module.js';
import { t, N_ } from '../../../shared/i18n.js';
import { attackRangeGrid } from '../../../shared/loadoutRecord.js';
import { html, Icon } from './components.js';
import { rotateOffset } from './facing.js';
import { isHealingRange } from './rangeStyle.js';

const modes = { off: N_('关闭'), all: N_('攻击覆盖'), phys: N_('物理'), arts: N_('法术'), air: N_('对空'),
  heal: N_('治疗覆盖'), block: N_('阻挡'), skill: N_('技能范围') };

export function CoverPicker({ value, change, compact = false }) {
  return html`<label class=${compact ? 'gm__gear tac-picker' : 'tac-train-picker'} data-active=${value !== 'off'} title=${t('覆盖热力图')}>
    ${compact ? html`<${Icon} name="eye" />` : t('覆盖')}
    <select data-testid="coverage-mode" aria-label=${t('覆盖热力图')} value=${value} onChange=${e => change(e.currentTarget.value)}>
      ${Object.entries(modes).map(([id, text]) => html`<option value=${id}>${t(text)}</option>`)}
    </select></label>`;
}

// Static placement ranges are not predictions of damage, targeting or skill uptime.
export function coverage(units, mode, lookup) {
  const cells = new Map();
  for (const u of units) {
    const rec = lookup(u);
    if (!rec || !Number.isInteger(u.row) || !Number.isInteger(u.col)) continue;
    const healing = isHealingRange(rec);
    if (mode === 'all' && (healing || !rec.dmgType && !rec.attackKind)) continue;
    if (mode === 'heal' && !healing || mode === 'air' && (healing || !rec.canHitFly)) continue;
    if ((mode === 'phys' || mode === 'arts') && rec.dmgType !== mode) continue;
    const amount = mode === 'block' ? Number(rec.stats?.blockCnt) || 0 : 1;
    if (amount <= 0) continue;
    const offsets = mode === 'block' ? [[0, 0]] : mode === 'skill' ? rec.skill?.rangeGrid : attackRangeGrid(rec);
    const seen = new Set();
    for (const [row, col] of offsets || []) {
      const [dr, dc] = rotateOffset(row, col, u.dir || 'RIGHT');
      const key = [u.row + dr, u.col + dc].join(',');
      if (seen.has(key)) continue;
      seen.add(key);
      if (!cells.has(key)) cells.set(key, { n: 0, names: [] });
      const cell = cells.get(key);
      cell.n += amount; cell.names.push(rec.name || u.id || u.chessId);
    }
  }
  return cells;
}

export function Coverage({ view, units, lookup, mode, preview }) {
  const ref = useRef(null), [tiles, setTiles] = useState([]), [focus, setFocus] = useState('');
  const initial = coverage(units, mode, lookup);
  const current = preview ? coverage([...units.filter(u => u.uid !== preview.uid), preview], mode, lookup) : initial;
  // Project the actual placement quadrilaterals, including zoom and mirrored boss prep.
  useEffect(() => {
    if (!view?.tileScreen || !ref.current) return;
    const svg = ref.current;
    let frame, last = '', next = 0;
    const project = now => {
      frame = requestAnimationFrame(project);
      if (now < next) return;
      next = now + 65;
      const rect = svg.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const anchor = view.tileScreen(9, 2), opposite = view.tileScreen(12, 10);
      const signature = [rect.x, rect.y, rect.width, rect.height, anchor?.x, anchor?.y, anchor?.s, opposite?.x, opposite?.y].join('/');
      if (last === signature && anchor) return;
      last = signature;
      const items = [];
      for (let row = 9; row <= 12; row++) for (let col = 2; col <= 10; col++) {
        const tile = view.tileScreen(row, col);
        if (!tile?.poly?.length) continue;
        const x = tile.x - rect.x, y = tile.y - rect.y;
        const points = tile.poly.map(([px, py]) => [px - rect.x, py - rect.y].join(',')).join(' ');
        items.push({ x, y, points, size: tile.s, key: row + ',' + col });
      }
      setTiles(items);
    };
    frame = requestAnimationFrame(project);
    return () => cancelAnimationFrame(frame);
  }, [view]);
  const selected = current.get(focus);
  const colors = ['#15262b','#4b9cf6','#24d7a0','#fbd94f','#ff6355'];
  return html`<div class="tac-coverage" data-testid="coverage-map">
    <svg ref=${ref} width="100%" height="100%">
      ${tiles.map(({ x, y, points, size, key }) => {
        const n = current.get(key)?.n || 0;
        const delta = n - (initial.get(key)?.n || 0);
        return html`<g key=${key}>
          <polygon points=${points} fill=${colors[Math.min(4, n)]} fill-opacity=${n ? '.36' : '.17'}
            stroke=${delta > 0 ? '#80ffae' : delta < 0 ? '#ff7567' : '#ffffff55'} stroke-width=${delta ? 3 : 1} />
          <text x=${x} y=${y + (size || 42)*.26} text-anchor="middle" font-size=${Math.min(20,Math.max(10, (size || 42)*.21))}>${n}</text>
        </g>`;
      })}
    </svg>
    <div class="tac-legend"><span>${t(modes[mode])}</span>${colors.map((color,i) => html`<i style=${{background:color}}>${i === 4 ? '4+' : i}</i>`)}
      <select aria-label=${t('地格详情')} value=${focus} onChange=${e => setFocus(e.currentTarget.value)}>
        <option value="">${t('地格详情')}</option>${tiles.map(tile => html`<option value=${tile.key}>${tile.key} · ${current.get(tile.key)?.n || 0}</option>`)}
      </select>
      ${focus ? html`<span>${selected?.names.join(' · ') || '—'}</span>` : null}
      ${mode === 'skill' && html`<span>${t('仅含独立技能范围')}</span>`}
    </div>
  </div>`;
}
