import { trackCombat } from '../battle/metrics.js';

// Re-simulate only on demand, off the UI thread. Timeline data never enters the recording.
export function traceBattle(compiled, sim, inputs = []) {
  const battle = sim.spec.createBattleFromSpec(compiled.spec, sim.ds, { quiet: true, recordEvents: true });
  const meter = trackCombat(battle);
  const events = [], units = new Map(), tracks = new Map(), grid = new Map();
  const pending = [...inputs].sort((a, b) => a.tick - b.tick);
  let cursor = 0, truncated = false;
  const add = (kind, unit) => {
    if (events.length >= 4000) { truncated = true; return; }
    events.push({ kind, at: battle.time, id: unit.id, name: unit.name || unit.defId });
  };
  // The renderer's skill tuples also delimit clips. Observe the runtime instead, including
  // passives (started by reset on deployment) and instant casts that end within one step.
  const running = new Map(), transitions = [];
  const observe = { priority: Number.MAX_VALUE };
  const begin = (unit, skill) => {
    if (!skill.active || running.has(unit.id)) return;
    running.set(unit.id, skill);
    transitions.push(['start', unit]);
  };
  battle.on('deploy', ({ unit }) => {
    if (unit.kind === 'op' && unit.skill?.kind === 'passive') begin(unit, unit.skill);
  }, observe);
  battle.on('skillStart', ({ unit, skill }) => {
    if (unit.kind !== 'op' && !unit.boss) return;
    if (skill.isTimed) begin(unit, skill);
    else transitions.push(['cast', unit]);
  }, observe);
  battle.on('skillEnd', ({ unit, reason }) => {
    if (!running.delete(unit.id)) return;
    transitions.push([reason === 'death' || reason === 'interrupted' ? 'interrupt' : 'end', unit]);
  }, observe);
  const drain = () => {
    // Hooks run before the clock advances. Stamp their events at the same frame as the HP/uptime sample.
    for (const [kind, unit] of transitions) add(kind, unit);
    transitions.length = 0;
    for (const [type, token, value] of battle.drainEvents()) {
      if (type === 'spawn') {
        units.set(token.id, token);
        if (token.boss) add('boss', token);
        else if (token.side === 'enemy') add('spawn', token);
        continue;
      }
      const unit = units.get(token) || battle.unitById(token);
      if (!unit) continue;
      if (type === 'leak') add(type, unit);
      if (type === 'skill' && !value && running.get(token)?.kind === 'passive') add('clipEnd', unit);
      if (unit.kind !== 'op') continue;
      if (type === 'die') add('down', unit);
      if (type === 'deploy' && battle.time > 0) add('deploy', unit);
    }
  };
  const marks = new WeakMap();
  battle.on('damaged', ({ source, credit, target }) => {
    const src = credit || source;
    if (src?.side !== 'ally' || target?.side !== 'enemy') return;
    const total = Number(src.stats?.dmg) || 0, amount = total - (marks.get(src) || 0);
    marks.set(src, total);
    if (amount <= 0) return;
    const key = Math.round(target.y) + ',' + Math.round(target.x);
    grid.set(key, (grid.get(key) || 0) + amount);
  }, { priority: Number.MAX_VALUE });
  const sample = () => {
    for (const u of battle.allyUnits) {
      if (u.kind !== 'op') continue;
      if (!tracks.has(u.id)) tracks.set(u.id, { id: u.id, uid: u.uid, ownerId: u.ownerId, name: u.name, active: 0, attacks: 0, hp: [], damage: 0, healing: 0 });
      const r = tracks.get(u.id);
      if (u.alive && u.skill?.active) r.active++;
      r.attacks = u.stats?.attacks || 0;
      if (battle.tickCount % 15 === 0) r.hp.push(u.alive ? Math.max(0, Math.min(1, u.hp / Math.max(1, u.s.maxHp))) : 0);
    }
  };
  battle.start();
  for (const u of battle.fieldMeta().units) units.set(u.id, u);
  drain(); sample();
  const cap = Math.min(1200, compiled.cap || 300) * 30;
  while (!battle.finished && battle.tickCount < cap) {
    while (cursor < pending.length && pending[cursor].tick <= battle.tickCount) {
      const input = pending[cursor++];
      if (input.t === 'pool') battle.sharedBoss?.sync?.(input.hp, input.acked);
      if (input.t === 'end') { battle.forceEnd(input.reason); break; }
    }
    if (battle.finished) break;
    battle.step(); drain(); sample();
  }
  const { rows } = meter();
  meter.stop();
  for (const r of tracks.values()) {
    const row = rows.find(u => r.uid === u.uid && r.ownerId === u.ownerId);
    r.damage = row?.damage || 0;
    r.healing = row?.healing || 0;
  }
  if (battle.errorCount) throw new Error('TRAINING_SIMULATION');
  return { events, tracks: [...tracks.values()], grid: [...grid], duration: battle.time, truncated: truncated || !battle.finished };
}
