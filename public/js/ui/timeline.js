import { useEffect, useState } from '../../vendor/hooks.module.js';
import { html } from './components.js';
import { data } from '../data.js';
import { t, N_ } from '../../../shared/i18n.js';
import { TrainingSessionClient } from '../training/client.js';

const labels = { down: N_('干员退场'), leak: N_('漏怪'), start: N_('技能开启'), end: N_('技能结束'),
  cast: N_('瞬发技能'), interrupt: N_('技能中断'), clipEnd: N_('技能动画结束'),
  deploy: N_('重新部署'), boss: N_('领袖出现'), spawn: N_('敌人出现'), note: N_('个人标记') };
const critical = ['leak', 'down', 'boss', 'note'];
const stamp = s => Math.floor(s / 60) + ':' + (s % 60).toFixed(1).padStart(4, '0');
const labelOf = e => stamp(e.at) + '  ' + t(labels[e.kind]) + ' · ' + (e.kind === 'note' ? e.name : data.localeName(e.name || ''));
function readNotes(key) {
  try {
    const notes = JSON.parse(localStorage.getItem(key));
    return Array.isArray(notes) ? notes.filter(e => e?.kind === 'note' && typeof e.name === 'string' && Number.isFinite(e.at)).slice(0, 60) : [];
  } catch { return []; }
}

function DamageMap({ grid }) {
  const [focus, setFocus] = useState('');
  if (!grid.length) return null;
  const points = grid.map(([key, damage]) => ({ key, damage, tile: key.split(',').map(Number) }));
  const peak = points.reduce((best, p) => p.damage > best.damage ? p : best);
  const selected = points.find(p => p.key === focus) || peak;
  const top = Math.max(12, ...points.map(p => p.tile[0])), bottom = Math.min(9, ...points.map(p => p.tile[0]));
  const right = Math.max(10, ...points.map(p => p.tile[1])), left = Math.min(2, ...points.map(p => p.tile[1]));
  const width = right - left + 1, height = top - bottom + 1;
  if (!Number.isFinite(width + height) || width > 40 || height > 40) return null;
  const cells = new Map(grid);
  return html`<details class="tac-damage-map"><summary>${t('实际伤害分布')}</summary>
    <div style=${{ gridTemplateColumns: 'repeat(' + width + ', 1fr)' }}>
      ${Array.from({ length: width * height }, (_, i) => {
        const key = (top - Math.floor(i / width)) + ',' + (left + i % width);
        const damage = cells.get(key);
        if (!damage) return html`<span key=${key}></span>`;
        const label = key + ' · ' + t('伤害') + ' ' + Math.round(damage);
        return html`<button key=${key} type="button" title=${label} aria-label=${label} aria-pressed=${key === selected.key}
          onClick=${() => setFocus(key)} style=${{ background: 'rgba(255,155,61,' + (.15 + .85 * Math.sqrt(damage / peak.damage)) + ')' }}></button>`;
      })}
    </div>
    <p>${selected.key} · ${t('伤害')} ${Math.round(selected.damage)}</p>
  </details>`;
}

export function Timeline({ load, onSeek, onClose, now, noteKey }) {
  const [index, setIndex] = useState(null), [error, setError] = useState(false);
  const [filter, setFilter] = useState('key'), [unit, setUnit] = useState('');
  const [notes, setNotes] = useState(() => noteKey ? readNotes(noteKey) : []);
  const [message, setMessage] = useState(''), [unsaved, setUnsaved] = useState(false);
  const [page, setPage] = useState(0);
  useEffect(() => {
    let active = true, client;
    const collect = async () => {
      try {
        const request = await load();
        if (!active) return;
        client = new TrainingSessionClient();
        const value = await client.rpc('timeline', request);
        if (active) {
          setIndex(value);
          if (!notes.length && !value.events.some(e => critical.includes(e.kind))) setFilter('all');
        }
      } catch { if (active) setError(true); }
      finally { client?.stop(); }
    };
    collect();
    return () => { active = false; client?.stop(); };
  }, []);
  const save = next => {
    setNotes(next);
    if (noteKey) try { localStorage.setItem(noteKey, JSON.stringify(next)); } catch { setUnsaved(true); }
  };
  const source = [...(index?.events || []), ...notes].sort((a, b) => a.at - b.at);
  const rows = source.filter(e => (!unit || String(e.id) === unit) &&
    (filter === 'all' || (filter === 'key' ? critical.includes(e.kind) : e.kind === filter)));
  const track = index?.tracks.find(r => String(r.id) === unit);
  const jump = e => onSeek(Math.max(0, e.at - (e.kind === 'note' ? 0 : 2)));
  const start = Math.min(page, Math.max(0, Math.ceil(rows.length / 60) - 1));
  const listed = rows.slice(start * 60, (start + 1) * 60);
  return html`<aside class="tac-events" data-testid="battle-events" onKeyDown=${e => { e.stopPropagation(); if (e.key === 'Escape') onClose(); }}>
    <header><b>${t('战斗事件')} · ${stamp(now)}</b><button type="button" onClick=${onClose}>${t('关闭')}</button></header>
    ${!index ? html`<p role="status">${error ? t('无法分析该战斗的事件。') : t('正在重算战斗事件…')}</p>` : html`
      <div class="tac-event-filters">
        <select aria-label=${t('事件类型')} value=${filter} onChange=${e => { setFilter(e.currentTarget.value); setPage(0); }}>
          <option value="key">${t('关键事件')}</option><option value="all">${t('全部')}</option>
          ${Object.entries(labels).map(([k, label]) => html`<option value=${k}>${t(label)}</option>`)}
        </select>
        <select aria-label=${t('追踪干员')} value=${unit} onChange=${e => { setUnit(e.currentTarget.value); setFilter('all'); setPage(0); }}>
          <option value="">${t('全部干员')}</option>
          ${index.tracks.map(r => html`<option value=${r.id}>${data.localeName(r.name)} #${r.id}</option>`)}
        </select>
      </div>
      ${track && html`<p>${t('技能覆盖率')} ${Math.min(100, Math.round(100 * track.active / Math.max(1,index.duration * 30)))}% · ${t('攻击次数')} ${track.attacks}
        <br/>${t('伤害')} ${Math.round(track.damage)} · ${t('治疗')} ${Math.round(track.healing)}</p>
        <svg viewBox="0 0 300 30" width="100%" height="30" role="img" aria-label=${t('生命值变化')}>
          <polyline stroke="#6bedc7" stroke-width="1.5" fill="none" points=${track.hp.map((v,i) => (i*299/Math.max(1,track.hp.length-1))+','+(29-v*28)).join(' ')} />
        </svg>`}
      <${DamageMap} grid=${index.grid} />
      <div class="tac-rail" aria-label=${t('战斗时间轴')}>
        ${listed.map(e => html`<button type="button" title=${labelOf(e)} aria-label=${labelOf(e)} data-kind=${e.kind} style=${{ left: Math.min(100,100 * e.at / (index.duration || 1))+'%' }} onClick=${() => jump(e)}></button>`)}
        <i style=${{left: Math.min(100,100*now/(index.duration||1))+'%'}}></i>
      </div>
      <p>${t('点击事件回看前两秒，标记直接定位。')}</p>
      <form onSubmit=${e => { e.preventDefault(); if (!message.trim() || notes.length >= 60) return;
        save([...notes, { kind: 'note', name: message.trim(), at: now }]); setUnit(''); setFilter('note'); setPage(0); setMessage(''); }}>
        <input placeholder=${noteKey ? t('本机备注') : t('临时备注')} maxLength="100" value=${message} onInput=${e => setMessage(e.currentTarget.value)} />
        <button disabled=${!message.trim() || notes.length >= 60}>${t('标记')}</button>
      </form>
      ${unsaved && html`<p>${t('浏览器无法保存。')}</p>`}
      ${index.truncated && html`<p>${t('仅显示部分事件。')}</p>`}
      ${!rows.length && html`<p>${t('没有匹配的事件')}</p>`}
      ${listed.map(e => html`<div class="tac-event-row"><button type="button" data-kind=${e.kind} onClick=${() => jump(e)}>${labelOf(e)}</button>
        ${e.kind === 'note' && html`<button type="button" onClick=${() => save(notes.filter(n => n !== e))}>${t('删除')}</button>`}</div>`)}
      ${rows.length > 60 && html`<footer><button disabled=${!start} onClick=${() => setPage(start-1)}>‹</button> ${start+1} / ${Math.ceil(rows.length/60)}
        <button disabled=${(start+1)*60 >= rows.length} onClick=${() => setPage(start+1)}>›</button></footer>`}
    `}
  </aside>`;
}
