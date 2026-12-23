// test/test-run.test.js — tools/test-run.mjs, which is `npm test`: the whole suite when SHARD is unset (a local run,
// `npm run ci`), one shard of it when CI's matrix sets SHARD. Nothing here runs a test file: the arguments are.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { ROOT, TEST_FILES } from '../tools/ci.mjs';
import { SHARD_COUNT, shardsOf } from '../tools/ci-shards.mjs';
import { browserTestEnv, chromeOptions, testChrome } from '../tools/test-browser.mjs';
import { runArgs } from '../tools/test-run.mjs';

test('SHARD unset: node --test over TEST_FILES, the globs the runner expands itself', () => {
  assert.deepEqual(runArgs({}), ['--test', '--test-concurrency=3', '--test-timeout=600000', ...TEST_FILES]);
  assert.deepEqual(runArgs({ SHARD: '' }), ['--test', '--test-concurrency=3', '--test-timeout=600000', ...TEST_FILES], 'an empty SHARD is no shard');
});

test("SHARD=n: exactly that shard's files, and the shards together are the whole suite", () => {
  const split = shardsOf();
  const seen = [];
  for (let n = 0; n < SHARD_COUNT; n++) {
    const args = runArgs({ SHARD: String(n) });
    assert.deepEqual(args, ['--test', '--test-concurrency=3', '--test-timeout=600000', ...split.files[n]]);
    seen.push(...args.slice(3));
  }
  assert.deepEqual(seen.sort(), split.files.flat().sort(), 'no file runs twice and none is left out');
});

test('a shard outside the matrix is refused, not silently run as the whole suite', () => {
  for (const bad of ['4', '9', '-1', '1.5', 'two']) assert.throws(() => runArgs({ SHARD: bad }), /SHARD=/);
});

test('browser tests use the pinned project shell and never fall back to a desktop browser', async t => {
  const { PUPPETEER_REVISIONS } = await import('puppeteer-core');
  const local = await testChrome({});
  assert.ok(local.startsWith(path.join(ROOT, '.cache', 'puppeteer', 'chrome-headless-shell') + path.sep));
  assert.ok(local.includes(PUPPETEER_REVISIONS['chrome-headless-shell']));
  assert.equal(chromeOptions(local).headless, 'shell');
  const dir = mkdtempSync(path.join(tmpdir(), 'sp browser '));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const env = { PUPPETEER_CACHE_DIR: dir };
  assert.equal(await browserTestEnv(env), env, 'ordinary tests need no browser');
  await assert.rejects(browserTestEnv(env, true), /npm run browser:install/);
  const shell = await testChrome(env);
  assert.ok(shell.startsWith(dir + path.sep));
  mkdirSync(path.dirname(shell), { recursive: true });
  writeFileSync(shell, '');
  assert.deepEqual(await browserTestEnv(env, true), { ...env, SP_E2E: '1', CHROME_PATH: shell });
  assert.deepEqual(env, { PUPPETEER_CACHE_DIR: dir }, 'only the child gets a browser and test switch');
  for (const key of ['SP_E2E', 'SP_REAL_E2E', 'RENDER_E2E', 'SIM_E2E']) {
    const selected = { ...env, [key]: '1' };
    assert.deepEqual(await browserTestEnv(selected), { ...selected, CHROME_PATH: shell });
    assert.deepEqual(await browserTestEnv(selected, true), { ...selected, CHROME_PATH: shell });
  }
});

test('Puppeteer shell mode follows the executable, including an explicit CHROME_PATH', async () => {
  for (const executablePath of ['C:\\Chrome Test\\chrome-headless-shell.exe', '/opt/chrome-headless-shell']) {
    assert.deepEqual(chromeOptions(executablePath), { executablePath, headless: 'shell' });
  }
  const env = { SP_E2E: '1', CHROME_PATH: process.execPath };
  assert.deepEqual(await browserTestEnv(env), env);
  assert.deepEqual(chromeOptions(env.CHROME_PATH), { executablePath: env.CHROME_PATH, headless: true });
});

test('test:browser requires explicit test files', () => {
  const result = spawnSync(process.execPath, ['tools/test-run.mjs', '--browser'], { cwd: ROOT, encoding: 'utf8', windowsHide: true });
  assert.equal(result.status, 2);
  assert.match(result.stderr, /Usage: npm run test:browser/);
});

test('JUNIT: a report beside the normal output, and nothing extra without it', () => {
  const args = runArgs({ SHARD: '1', JUNIT: 'junit-a.xml' });
  const split = shardsOf();
  assert.deepEqual(args.slice(0, 7), [
    '--test', '--test-concurrency=3', '--test-timeout=600000',
    '--test-reporter=spec', '--test-reporter-destination=stdout',
    '--test-reporter=junit', '--test-reporter-destination=junit-a.xml',
  ], 'the reporters come before the files: node ignores a --test-reporter after a positional test file');
  assert.deepEqual(args.slice(7), split.files[1], 'and the files are still exactly that shard');
  assert.deepEqual(runArgs({}), ['--test', '--test-concurrency=3', '--test-timeout=600000', ...TEST_FILES], 'no JUNIT, no reporter arguments');
});

test('the command line: --list prints the files of the run, and a bad SHARD exits 2', () => {
  const run = (shard) => {
    const env = { ...process.env };
    delete env.SHARD;
    if (shard !== undefined) env.SHARD = shard;
    return spawnSync(process.execPath, ['tools/test-run.mjs', '--list'], { cwd: ROOT, env, encoding: 'utf8' });
  };
  const split = shardsOf();
  const full = run();
  assert.equal(full.status, 0, full.stderr);
  assert.deepEqual(full.stdout.trim().split('\n'), split.files.flat().sort(), 'no SHARD lists the whole suite');
  const two = run('2');
  assert.equal(two.status, 0, two.stderr);
  assert.deepEqual(two.stdout.trim().split('\n'), split.files[2]);
  const bad = run('9');
  assert.equal(bad.status, 2);
  assert.match(bad.stderr, /SHARD=9/);
});
