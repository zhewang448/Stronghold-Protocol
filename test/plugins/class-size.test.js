// Class ceilings (#874). Use real small files with synthetic stat sizes, never hundreds of MiB of media.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PLUGIN_CLASSES, PLUGIN_MAX_BYTES, checkPluginFiles, pluginByteLimit, readPluginManifest } from '../../shared/plugins/manifest.js';
import { importForge, readUntrustedDir } from '../../server/plugins/forgeImport.js';
import { INSTALL_MAX_BYTES, installPluginBytes } from '../../server/plugins/install.js';
import { zipPlugin } from '../../server/plugins/pack.js';
import { readPluginFolder, readVanillaAssets } from '../../server/plugins/registry.js';
import { zipFiles } from '../../server/plugins/zip.js';
import { createPluginFiles, studioByteLimit } from '../../server/studio/files.js';
import { candidateLimits } from '../../server/studio/candidate.js';
import { canLinkFiles, symlinkSync } from '../helpers/fsLinks.js';
import { cosmetic } from '../helpers/pluginFixtures.js';

const MiB = 1024 * 1024;
const root = fileURLToPath(new URL('../../', import.meta.url));
const tooLarge = { code: 'PLUGIN_STUDIO_SIZE', status: 413 };

function tempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sp-plugin-size-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function mediaSizes(t, sizes) {
  for (const method of ['statSync', 'lstatSync']) {
    const stat = fs[method];
    t.mock.method(fs, method, (file, ...args) => {
      const info = stat(file, ...args);
      if (info && typeof file === 'string' && Object.hasOwn(sizes, path.basename(file))) info.size = sizes[path.basename(file)];
      return info;
    });
  }
}

test('only cosmetic plugins may exceed 200 MiB, up to the 512 MiB archive ceiling', () => {
  assert.equal(PLUGIN_MAX_BYTES, 512 * MiB);
  assert.equal(INSTALL_MAX_BYTES, PLUGIN_MAX_BYTES);
  for (const cls of Object.keys(PLUGIN_CLASSES)) {
    assert.equal(pluginByteLimit(cls), (cls === 'cosmetic' ? 512 : 200) * MiB);
  }
  const { manifest, problems } = readPluginManifest(cosmetic({ assets: 'assets.json' }), { id: 'cos' });
  assert.deepEqual(problems, []);
  for (const bytes of [200 * MiB, 200 * MiB + 1, 400 * MiB + 2, 512 * MiB, 512 * MiB + 1]) {
    const checked = checkPluginFiles(manifest, [{ rel: 'assets.json', bytes: 2 }, { rel: 'a.png', bytes: bytes - 2 }]);
    assert.equal(checked.bytes, bytes);
    if (bytes <= 512 * MiB) assert.deepEqual(checked.problems, []);
    else assert.match(checked.problems.join(), /more than 512 MB/);
  }
});

for (const cls of ['content', 'cosmetic']) {
  test(`${cls}: Studio writes, candidates and zip export enforce the exact aggregate cap`, t => {
    const files = createPluginFiles(tempDir(t)), id = 'size-test', dir = files.root(id, { create: true });
    const manifest = Buffer.from(JSON.stringify({ class: cls }));
    files.write(id, 'plugin.json', manifest);
    files.write(id, 'large.png', Buffer.from('x'));
    mediaSizes(t, { 'large.png': pluginByteLimit(cls) - manifest.length - 1 });
    files.write(id, 'a.txt', Buffer.from('a'));
    files.write(id, 'a.txt', Buffer.from('b'));
    assert.doesNotThrow(() => candidateLimits({ dir }));
    assert.doesNotThrow(() => zipPlugin(dir));
    assert.throws(() => files.write(id, 'b.txt', Buffer.from('b')), tooLarge);
    assert.equal(fs.existsSync(path.join(dir, 'b.txt')), false);
    fs.writeFileSync(path.join(dir, 'b.txt'), 'b');
    assert.throws(() => candidateLimits({ dir }), tooLarge);
    assert.throws(() => zipPlugin(dir), { code: 'PLUGIN_FILE_SIZE' });
  });
}

test('Studio uses the incoming class and never replaces a large cosmetic manifest on failure', t => {
  const files = createPluginFiles(tempDir(t)), id = 'size-test', dir = files.root(id, { create: true });
  assert.equal(studioByteLimit(dir), 512 * MiB);
  const manifest = Buffer.from(JSON.stringify(cosmetic()));
  files.write(id, 'plugin.json', manifest);
  files.write(id, 'large.png', Buffer.from('x'));
  mediaSizes(t, { 'large.png': 400 * MiB });
  for (const data of ['{', '{"class":"content"}', '{"class":"unknown"}', '{"class":["cosmetic"]}']) {
    assert.throws(() => files.write(id, 'plugin.json', Buffer.from(data)), tooLarge);
  }
  assert.deepEqual(fs.readFileSync(path.join(dir, 'plugin.json')), manifest);
  assert.doesNotThrow(() => candidateLimits({ dir }));
  fs.writeFileSync(path.join(dir, 'plugin.json'), '{"class":"content"}');
  assert.throws(() => candidateLimits({ dir }), tooLarge);
});

test('installation checks a non-cosmetic folder against 200 MiB after opening the archive', t => {
  const manifest = Buffer.from(JSON.stringify({
    manifest: 2, version: '1.0.0', app: '*', api: 1, class: 'ui', permissions: ['ui.frame'], entry: { client: 'ui/index.html' },
  }));
  const zip = zipFiles([
    { name: 'size-ui/plugin.json', data: manifest },
    { name: 'size-ui/ui/index.html', data: Buffer.from('ui') },
    { name: 'size-ui/ui/image.png', data: Buffer.from('x') },
  ]);
  const sizes = { 'image.png': 200 * MiB - manifest.length - 2 };
  mediaSizes(t, sizes);
  assert.equal(installPluginBytes(zip, { pluginsDir: tempDir(t) }).id, 'size-ui');
  sizes['image.png']++;
  const pluginsDir = tempDir(t);
  assert.throws(() => installPluginBytes(zip, { pluginsDir }), { code: 'PLUGIN_INSTALL_CHECK', message: /more than 200 MB/ });
  assert.equal(fs.existsSync(path.join(pluginsDir, 'size-ui')), false);
});

test('Studio class detection refuses a linked manifest', t => {
  const base = tempDir(t), files = createPluginFiles(base), id = 'size-test', dir = files.root(id, { create: true });
  // Windows without file symlink privileges can still create a directory junction.
  const outside = canLinkFiles ? path.join(base, 'outside.json') : tempDir(t);
  if (canLinkFiles) fs.writeFileSync(outside, JSON.stringify(cosmetic()));
  symlinkSync(outside, path.join(dir, 'plugin.json'));
  const refused = { code: 'PLUGIN_STUDIO_PATH', status: 403 };
  assert.throws(() => files.write(id, 'a.txt', Buffer.from('a')), refused);
  assert.throws(() => candidateLimits({ dir }), refused);
});

test('Forge preview and import count the final report before publishing any folders', async t => {
  const pluginsDir = tempDir(t), vanilla = readVanillaAssets(path.join(root, 'data'));
  mediaSizes(t, { 'IMPORT-REPORT.md': PLUGIN_MAX_BYTES });
  for (const dryRun of [true, false]) {
    const result = await importForge(path.join(root, 'test/fixtures/forge/skin-pack'), { root, pluginsDir, vanilla, dryRun });
    assert.equal(result.ok, false);
    assert.match(result.issues[0].detail, /more than 512 MB including IMPORT-REPORT\.md/);
    assert.deepEqual(fs.readdirSync(pluginsDir), []);
  }
});

test('a 400 MiB cosmetic folder survives Forge import, Studio editing, zip export and installation', async t => {
  const pluginsDir = tempDir(t), id = 'rose-skin', dir = path.join(pluginsDir, id);
  const vanilla = readVanillaAssets(path.join(root, 'data'));
  const files = readUntrustedDir(path.join(root, 'test/fixtures/forge/skin-pack'));
  // Exercise the outer cap using the same 1 MiB of unreferenced data for every entry.
  const padding = Buffer.alloc(MiB);
  for (let i = 0; i < 400; i++) files.set(`padding/${i}.png`, padding);
  // Only the referenced art counts towards the independent 300 MiB visual-set limit.
  mediaSizes(t, { 'avatar.png': 250 * MiB, 'README.md': 150 * MiB });
  const result = await importForge({ files }, { root, pluginsDir, vanilla });
  assert.equal(result.wrote, true, JSON.stringify(result.issues));
  createPluginFiles(pluginsDir).write(id, 'notes.txt', Buffer.from('edited'));
  candidateLimits({ dir });
  const installed = installPluginBytes(zipPlugin(dir).body, { pluginsDir: tempDir(t) });
  const loaded = readPluginFolder(installed.dir, { vanilla });
  assert.deepEqual(loaded.problems, []);
  assert.ok(loaded.plugin.bytes > 400 * MiB);
  assert.ok(loaded.plugin.visual.bytes < 300 * MiB);
  assert.equal(fs.readFileSync(path.join(installed.dir, 'notes.txt'), 'utf8'), 'edited');
  for (let i = 400; i < 512; i++) files.set(`padding/${i}.png`, padding);
  const over = await importForge({ files }, { root, pluginsDir, vanilla });
  assert.equal(over.issues[0].code, 'PLUGIN_FORGE_ZIP');
  assert.match(over.issues[0].detail, /larger than 536870912 bytes/);
});
