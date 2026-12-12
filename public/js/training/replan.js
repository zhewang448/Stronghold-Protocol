import { cloneScenario } from '../../../shared/studio/scenario.js';
import { newTraining, validateTraining } from '../../../shared/training.js';
import { sanitizeSpec } from '../battle/replayStore.js';

export const REPLAN_KEY = 'sp.replan.v1';
export function canReplan(entry) {
  const spec = entry?.spec;
  return entry?.kind === 'normal' && spec?.kind === 'normal' && Array.isArray(spec.players) && spec.players.length === 1 &&
    Array.isArray(spec.players[0]?.units) && spec.players[0].units.some(u => u.chessId) && !spec.players[0].units.some(u => u.diy) &&
    !entry.inputs?.some(input => input.t === 'pool');
}

// The new tab receives a private copy. No player nickname, token, or battle data in the URL.
export function openReplan(replay, entry) {
  if (!canReplan(entry)) throw new Error('TRAINING_VERSION');
  const tab = window.open('about:blank', '_blank');
  if (!tab) throw new Error('TRAINING_TAB');
  try {
    tab.opener = null;
    tab.sessionStorage.setItem(REPLAN_KEY, JSON.stringify({ version: replay.version,
      cs: entry.spec.cs || replay.cs, spec: sanitizeSpec(entry.spec) }));
    tab.location.replace('/training/?replan=1&version=' + encodeURIComponent(replay.version));
  } catch (e) { tab.close(); throw e; }
}

export function fromRecording(payload, options) {
  const spec = sanitizeSpec(payload?.spec);
  if (!canReplan({ kind: spec?.kind, spec }) || payload.version !== options.version ||
      (payload.cs && payload.cs !== options.cs) || (spec.cs && spec.cs !== options.cs)) throw new Error('TRAINING_VERSION');
  const doc = newTraining({ version: options.version, cs: options.cs, scenario: spec });
  doc.mode = 'team';
  doc.environment = { ...doc.environment, round: spec.round, seed: spec.seed, seconds: spec.timeLimit || 240 };
  const owner = spec.players[0], player = doc.plans.A[0];
  player.bandId = owner.bandId || null;
  player.units = owner.units.map(u => {
    const allowed = u.kind === 'token' ? ['tokenId','ownerUid'] :
      ['chessId','items','skillIndex','moduleId','potential','cultivate','standIn'];
    const unit = { uid: u.uid, kind: u.kind || 'chess', row: u.row, col: u.col, dir: u.dir };
    for (const key of allowed) if (u[key] != null && u[key] !== false) unit[key] = u[key];
    if (unit.kind === 'chess') unit.items ??= [];
    return unit;
  });
  player.bonds = Object.fromEntries(Object.entries(owner.bonds || {}).filter(([, b]) => b.layers > 0)
    .map(([id, b]) => [id, { tier: b.tier || 0, layers: b.layers }]));
  doc.plans.B = cloneScenario(doc.plans.A);
  return { doc: validateTraining(doc), spec };
}

export function remainingItems(original, proposed) {
  const stock = new Map();
  for (const id of original.flatMap(u => u.items || [])) stock.set(id, (stock.get(id) || 0) + 1);
  for (const id of proposed.flatMap(u => u.items || [])) stock.set(id, (stock.get(id) || 0) - 1);
  return stock;
}

export function withinInventory(original, proposed) {
  if (proposed.length !== original.length) return false;
  const stable = ({ row, col, dir, items, ...rest }) => rest;
  return proposed.every((u, i) => JSON.stringify(stable(u)) === JSON.stringify(stable(original[i]))) &&
    [...remainingItems(original, proposed).values()].every(n => n >= 0);
}

// Preserve the recorded field, waves, affixes and operator effects for movement trials.
// An edited roster uses the training compiler's player and recalculated bonds.
export function replayBuild(built, recording, doc, side) {
  if (!recording) return built;
  const spec = cloneScenario(recording.spec), original = recording.doc.plans.A[0].units;
  const edited = doc.plans[side][0].units;
  const bondsChanged = JSON.stringify(doc.plans[side][0].bonds) !== JSON.stringify(recording.doc.plans.A[0].bonds);
  if (side === 'B' && (bondsChanged || JSON.stringify(edited) !== JSON.stringify(original))) {
    const owner = spec.players[0];
    const sameLoadout = withinInventory(original, edited);
    if (sameLoadout) {
      owner.units = owner.units.map((u, i) => ({ ...u, ...edited[i] }));
      if (bondsChanged || edited.some((u, i) => JSON.stringify(u.items) !== JSON.stringify(original[i].items))) {
        owner.bonds = built.spec.players[0].bonds;
      }
    } else {
      const player = built.spec.players[0];
      spec.players = [{ ...player, playerId: owner.playerId, seat: owner.seat }];
    }
  }
  return { ...built, spec, cap: doc.environment.seconds };
}
