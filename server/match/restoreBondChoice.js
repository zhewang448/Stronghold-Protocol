// i18n-ignore-file: host recovery diagnostics.
import { createRng, deriveSeed } from '../sim/rng.js';
import { setupMatchWaves } from './waves.js';
import { bannedChessForBonds, drawDisabledBonds } from './pool.js';

const sameIds = (saved, ids) => Array.isArray(saved) && saved.length === ids.length && ids.every((id, i) => saved[i] === id);

/** Validate a PREP checkpoint before any grants run. An old checkpoint lacks the group choice, but its
 * original draw and disabled cores can identify it. Never advance the live match's RNG or rebuild its stock. */
export function restoreBondChoice(m, fixed) {
  const { gd } = m;
  const { bondChoice: saved, setupRevision, disabledBonds, staticInactiveBonds, bannedChess } = fixed;
  if (!gd.regulationBondDraw || !gd.isSolo) {
    if (saved != null) throw new Error('存档的盟约分组与对局模式不符');
    return null;
  }
  if (!Number.isSafeInteger(setupRevision) || setupRevision < 0) throw new Error('存档的开局重抽次数无效');

  // Match construction and each completed setup reroll draw waves before drawing bonds. Use the host's
  // composed GameData, including plugin weights, odd core counts and mode-specific inactive bonds.
  const rng = createRng(deriveSeed(m.seed, setupRevision ? `reroll-setup:${setupRevision}` : 'setup'));
  setupMatchWaves(gd, rng);
  const { choice: { groups }, drawn, staticOff } = drawDisabledBonds(gd, rng);
  const matches = idx => sameIds(disabledBonds, [...drawn, ...groups[1 - idx]].sort());
  let picked;
  if (Object.hasOwn(fixed, 'bondChoice')) {
    if (!Array.isArray(saved?.groups) || saved.groups.length !== 2 || !groups.every((ids, i) => sameIds(saved.groups[i], ids))
      || (saved.picked !== 0 && saved.picked !== 1) || !matches(saved.picked)) {
      throw new Error('存档的盟约分组、选择或禁用列表不符');
    }
    picked = saved.picked;
  } else {
    const candidates = [0, 1].filter(matches);
    if (candidates.length !== 1) throw new Error('旧存档缺少盟约分组，无法唯一确定原选择');
    picked = candidates[0];
  }
  if (!sameIds(staticInactiveBonds, staticOff) || !sameIds(bannedChess, bannedChessForBonds(gd, disabledBonds, staticOff))) {
    throw new Error('存档的禁用盟约或干员与原分组不符');
  }
  return { groups, picked };
}
