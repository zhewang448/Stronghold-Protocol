import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('the deployment environment index points to existing sections', () => {
  const guide = readFileSync(new URL('../docs/DEPLOY.md', import.meta.url), 'utf8');
  const sections = new Set(Array.from(guide.matchAll(/^#{2,3} (\d+(?:\.\d+)*)\.?\s/gm), m => m[1]));
  const index = guide.split(/^## \d+\. 其余环境变量\s*$/m)[1]?.split(/^## /m)[0];
  assert.ok(index, 'missing deployment environment index');
  for (const [, section] of index.matchAll(/§(\d+(?:\.\d+)*)/g)) {
    assert.ok(sections.has(section), `docs/DEPLOY.md links to missing §${section}`);
  }
});
