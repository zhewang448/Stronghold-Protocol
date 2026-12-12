import { useEffect, useRef, useState } from '../../vendor/hooks.module.js';
import { html } from '../ui/components.js';
import { t } from '../../../shared/i18n.js';
import { data } from '../data.js';
import { TrainingSessionClient } from './client.js';
import { trialSeed, summarizeTrials } from './batch.js';
import { Select, numeric } from './ui.js';

export function BatchPanel({ doc, raw, side, build, onClose, onPlay, cache }) {
  // Training documents are immutable. Samples are valid until the next edit or import.
  const saved = cache.current?.doc === doc ? cache.current : null;
  const available = ['A', 'B'].filter(k => doc.plans[k].some(p => p.units.some(u => u.chessId)));
  const [mode, setMode] = useState(saved?.mode || available.join('') || side);
  const [count, setCount] = useState(saved?.count ?? '10'), [delay, setDelay] = useState(saved?.delay ?? '40');
  const [noDeaths, setNoDeaths] = useState(saved?.noDeaths || false), [limit, setLimit] = useState(saved?.limit ?? '');
  const [rows, setRows] = useState(saved?.rows || []), [error, setError] = useState('');
  const remember = () => { cache.current = { doc, mode, count, delay, noDeaths, limit, rows }; };
  const close = () => { remember(); onClose(); };
  const [status, setStatus] = useState('idle'), active = useRef(null), panel = useRef(null);
  const stop = () => {
    const job = active.current; active.current = null;
    job?.client.stop(); job?.resume?.();
  };
  useEffect(() => {
    const dialog = panel.current;
    dialog.showModal();
    return () => { stop(); dialog.close(); };
  }, []);
  const busy = status !== 'idle';
  const run = async () => {
    stop(); setError(''); setRows([]); setStatus('running');
    let job;
    try {
      job = { client: new TrainingSessionClient() };
      active.current = job;
      const builds = {};
      for (const s of mode) {
        builds[s] = await build(s);
        if (active.current !== job) return;
      }
      await job.client.rpc('prepareTrials', { builds, raw });
      for (let i = 0; i < +count && active.current === job; i++) {
        if (job.paused) await new Promise(resolve => { job.resume = resolve; });
        if (active.current !== job) return;
        const row = await job.client.rpc('trial', { seed: trialSeed(doc.environment.seed, i) });
        if (active.current !== job) return;
        setRows(previous => [...previous, row]);
        if (+delay) await new Promise(resolve => setTimeout(resolve, +delay));
      }
    } catch {
      if (active.current === job || !job) setError(t('试算失败，请检查部署和战斗条件。'));
    } finally {
      if (active.current === job || !job) { stop(); setStatus('idle'); }
    }
  };
  const toggle = () => {
    const job = active.current;
    if (!job) return;
    job.paused = !job.paused;
    if (!job.paused) job.resume?.();
    setStatus(job.paused ? 'paused' : 'running');
  };
  const sides = rows.length ? ['A', 'B'].filter(k => rows[0][k]) : [];
  return html`<dialog class="tf-batch" ref=${panel} onCancel=${close} aria-label=${t('批量试算')}>
    <header><h2>${t('批量试算')}</h2><button type="button" onClick=${close}>${t('关闭')}</button></header>
    <p>${t('两边使用同一组种子。达标需要无漏怪且在时限内清场，木桩或领袖需击破。')}</p>
    <div class="tf-trial-options">
      <${Select} label=${t('方案')} value=${mode} disabled=${busy} options=${available.length === 2 ? [['AB', 'A / B'], ['A','A'], ['B','B']] : [[mode, mode]]} onChange=${v => { setMode(v); setRows([]); }} />
      <label>${t('次数')} <input data-testid="trial-count" type="number" min="1" max="100" step="1" disabled=${busy} value=${count} onInput=${e => { setCount(e.currentTarget.value); setRows([]); }} /></label>
      ${[10,30,100].map(n => html`<button type="button" disabled=${busy} aria-pressed=${+count === n} onClick=${() => { setCount(String(n)); setRows([]); }}>${n}</button>`)}
      <${Select} label=${t('计算负载')} value=${delay} disabled=${busy} options=${[['300', t('低')], ['40', t('标准')], ['0', t('高')]]} onChange=${setDelay} />
      <label><input type="checkbox" checked=${noDeaths} onChange=${e => setNoDeaths(e.currentTarget.checked)} /> ${t('无阵亡')}</label>
      <label>${t('限时（秒）')} <input type="number" min="0" max="1200" placeholder="—" value=${limit} onInput=${e => setLimit(e.currentTarget.value)} /></label>
    </div>
    <div class="tf-trial-options">
      ${busy ? html`<button type="button" onClick=${toggle}>${status === 'paused' ? t('继续') : t('暂停')}</button>
        <button type="button" onClick=${() => { stop(); setStatus('idle'); }}>${t('停止并保留结果')}</button>`
        : html`<button class="tf-primary" data-testid="trial-start" disabled=${!available.length || !Number.isInteger(+count) || +count < 1 || +count > 100} onClick=${run}>${t('开始计算')}</button>`}
      <progress value=${rows.length} max=${+count || 1}></progress><output data-testid="trial-progress">${rows.length} / ${count}</output>
    </div>
    ${!available.length && html`<p role="alert">${t('请先选择干员并完成部署。')}</p>`}
    ${error && html`<p role="alert">${error}</p>`}
    <div class="tf-trial-results">${sides.map(k => {
      const v = summarizeTrials(rows, k, { noDeaths, limit: Math.max(0, +limit) });
      const pct = n => numeric(n * 100 / rows.length) + '%';
      return html`<section key=${k}><h2>${k} · ${t('达标率')} ${pct(v.passed)}</h2>
        <dl>${[[t('无漏怪率'), pct(v.clean)], [t('平均漏怪'), numeric(v.leaks)], [t('漏怪分布（0 / 1 / 2 / 3+）'), v.distribution.join(' / ')],
          [t('平均阵亡'), numeric(v.deaths)], [t('平均用时'), numeric(v.seconds)+'s'], [t('平均伤害'), numeric(v.damage)], [t('伤害范围'), numeric(v.low)+' – '+numeric(v.high)]]
          .map(([name, value]) => html`<dt>${name}</dt><dd>${value}</dd>`)}</dl>
        <div class="tf-trial-options">${[[t('最佳'), v.best], [t('最差'), v.worst], [t('首次漏怪'), v.leak], [t('仅本方案达标'), v.edge]].map(([label, row]) =>
          row && html`<button type="button" disabled=${busy} title=${String(row.seed)} onClick=${() => { remember(); onPlay(row.seed, sides); }}>▶ ${label}</button>`)}</div>
        <details><summary>${t('干员伤害（最低 / 平均 / 最高）')}</summary>${v.units.map(u => {
          const unit = doc.plans[k][Number(String(u.ownerId).split('-').at(-1)) - 1]?.units.find(x => x.uid === u.uid);
          return html`<p>${data.localeName(data.lookup('chess', unit?.chessId)?.name || u.name || String(u.uid))} · ${[u.low, u.average, u.high].map(numeric).join(' / ')}</p>`;
        })}</details>
      </section>`;
    })}</div>
  </dialog>`;
}
