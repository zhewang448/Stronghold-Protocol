// #33 · 队友速查与头像动作. Live events only: never replay snapshots or the ticker backlog.
import { useEffect, useRef, useState } from '../../vendor/hooks.module.js';
import { t } from '../../../shared/i18n.js';
import { net } from '../net.js';
import { audio } from '../audio.js';
import { html, roman } from './components.js';
import { UnitThumb } from './gameComponents.js';
import { PixBot } from './pixbots.js';
import { flyOpRec } from './teamFlyout.js';

const validLevel = n => Number.isInteger(n) && n >= 1 && n <= 6;
const levelText = level => t('调度中心 Lv.{level}', { level });

export function ShopLevel({ level }) {
  if (!validLevel(level)) return null;
  const label = levelText(level);
  return html`<span class="team__shop-level" data-level=${level} role="img" title=${label} aria-label=${label}>
    <b aria-hidden="true">${roman(level)}</b>
  </span>`;
}

// BV13LWM6BEvY P2, 30 fps samples. [ASSUMED] loss duration and two pending actions per seat.
const HOLD_MS = { perfect: 2200, upgrade: 2100, elite: 2150, out: 2050, loss: 1250 };
export function useTeamActions(players) {
  const [active, setActive] = useState(new Map());
  const visible = useRef(new Map());
  visible.current = new Map(players.filter(p => !p.hidden).map(p => [p.playerId, p]));
  useEffect(() => {
    audio.warmTeamCues();
    const queues = new Map();
    let seq = 0;
    const show = (id, q) => {
      const action = q.pending.shift();
      setActive(prev => {
        const next = new Map(prev);
        if (action) next.set(id, action);
        else next.delete(id);
        return next;
      });
      if (action) q.timer = setTimeout(() => show(id, q), HOLD_MS[action.kind]);
      else queues.delete(id);
    };
    const enqueue = (id, action) => {
      const player = visible.current.get(id);
      if (!player || (player.alive === false && action.kind !== 'out')) return;
      if (action.kind === 'out' || action.kind === 'loss') {
        clearTimeout(queues.get(id)?.timer);
        queues.delete(id);
      }
      const q = queues.get(id) || { pending: [], timer: null };
      q.pending.push({ ...action, seq: ++seq });
      if (q.pending.length > 2) q.pending.shift();
      if (!queues.has(id)) {
        queues.set(id, q);
        show(id, q);
      }
    };
    const elite = msg => {
      if (typeof msg.charId === 'string' && msg.charId) enqueue(msg.playerId, { kind: 'elite', charId: msg.charId });
    };
    const clear = () => {
      for (const q of queues.values()) clearTimeout(q.timer);
      queues.clear();
    };
    const offTicker = net.on('m.ticker', msg => {
      if (msg.type === 'GOLDEN_CHAR') elite(msg);
      if (msg.type === 'SHOP_LEVEL') {
        const level = Number(msg.args?.[1]);
        if (validLevel(level)) enqueue(msg.playerId, { kind: 'upgrade', level });
      }
    });
    const offAction = net.on('m.teamAction', msg => {
      if (msg.type === 'elite') elite(msg);
      if (msg.type === 'out') enqueue(msg.playerId, { kind: 'out' });
      if (msg.type === 'loss' && Number.isSafeInteger(msg.loss) && msg.loss > 0) {
        enqueue(msg.playerId, { kind: 'loss', loss: msg.loss });
      }
      if (msg.type === 'perfect' && Array.isArray(msg.players)) {
        for (const id of new Set(msg.players)) enqueue(id, { kind: 'perfect' });
      }
    });
    const offWelcome = net.on('welcome', () => { clear(); setActive(new Map()); });
    return () => { clear(); offTicker(); offAction(); offWelcome(); };
  }, []);
  return active;
}

export function TeamAction({ action, playerId, compact, still }) {
  const { kind, level, charId, loss } = action;
  // Start with the displayed action, including a queued one, never the ticker backlog.
  useEffect(() => {
    let current = true;
    if (kind !== 'loss') void audio.teamCue(kind, () => current);
    return () => { current = false; };
  }, [action]);
  const label = kind === 'perfect' ? t('完美作战！') : kind === 'upgrade' ? levelText(level)
    : kind === 'out' ? t('已淘汰') : kind === 'loss' ? t('生命值减少 −{n}', { n: loss }) : t('晋升精锐');
  return html`<span class=${'team__action is-' + kind + (still ? ' is-still' : '')} role="img" aria-label=${label}
    style=${{ '--action-ms': HOLD_MS[kind] + 'ms' }}>
    ${kind === 'perfect' ? html`<${PixBot} kind="cheer" /><b>${compact ? t('PERFECT!') : label}</b>`
      : kind === 'out' ? html`<${PixBot} kind="downed" />`
      : kind === 'loss' ? html`<b class="num">−${loss}</b>`
      : kind === 'upgrade' ? html`<${ShopLevel} level=${level} /><i aria-hidden="true"></i>`
      : html`<${UnitThumb} id=${charId} rec=${flyOpRec({ id: charId, golden: true })}
          ownerId=${playerId} size="sm" showTier=${false} golden=${true} />`}
  </span>`;
}
