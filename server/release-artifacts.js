// Release assets are keyed by the complete tag, including the extension revision.
// The title-screen import example and theme packs are distributed separately.
// i18n-ignore-file: host-only update diagnostics.
export const RELEASE_TAG_PATTERN = /^v?(\d+)\.(\d+)\.(\d+)(?:-extended\.(\d+))?$/;
export function compareReleaseTags(a, b) {
  const x = RELEASE_TAG_PATTERN.exec(a), y = RELEASE_TAG_PATTERN.exec(b);
  if (!x || !y) throw new Error('无法识别扩展 Release 版本号');
  for (let i = 1; i <= 4; i++) {
    const d = Number(x[i] || 0) - Number(y[i] || 0);
    if (d) return Math.sign(d);
  }
  return 0;
}

export function releaseArtifactNames(tag) {
  const prefix = `Stronghold-Protocol-${tag}`;
  return {
    full: `${prefix}-assets.zip`,
    lite: `${prefix}-lite.zip`,
    update: `${prefix}-update.zip`,
    updateIndex: `${prefix}-update-index.json`,
    artIndex: `${prefix}-art-index.json`,
    migration: `${prefix}-migration.json`,
    groups: Object.fromEntries(['common', 'local', 'fx', 'dynamic'].map(group => [group, `${prefix}-${group}-art.zip`])),
  };
}
