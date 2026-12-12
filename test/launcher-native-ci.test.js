// The Windows job builds this console harness once. Normal Node shards only test the runner contract.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { ROOT } from '../tools/ci.mjs';

// Keep an explicit allowlist. Live proxy, device inventory and real archive/runtime commands are manual.
// Instance management also checks that the old file scanner is absent.
const suites = [
  [[], 'standalone_install=true multi_instance=true'],
  [['--portable-runtime', process.execPath], 'portable_runtime=true'],
  [['--split-install'], 'split_install=true'],
  [['--self-update'], 'self_update=true'],
  [['--download-proxy'], 'download_proxy=true'],
  [['--launcher-location'], 'launcher_location=true exact_path_and_hash=true'],
  [['--naming'], 'standardized_names=true'],
  [['--instance-index'], 'indexed=true automatic_registration=true'],
  [['--instance-management', '--headless'], 'discover=true deletion_validation=true'],
  [['--live-discovery'], 'live_ports=true'],
  [['--launch-cancellation', process.execPath], 'launch_cancellation=true'],
];

// Missing compile-time features can return false and exit 0. A misspelled flag can run the default suite.
function checkResult(stdout, expected) {
  const lines = stdout.split(/\r?\n/);
  const results = lines.filter((line) => line.startsWith('RESULT '));
  const passed = lines.filter((line) => line.startsWith('PASS ')).length;
  assert.ok(passed > 0, 'native suite reported no passing checks');
  assert.deepEqual(results, [`RESULT ${expected} checks=${passed}`]);
}

test('native launcher results reject skipped checks, mismatched counts and unrelated suites', () => {
  const expected = 'split_install=true';
  checkResult('PASS fixture\r\nRESULT split_install=true checks=1\r\n', expected);
  for (const output of [
    'RESULT split_install=false checks=0',
    'RESULT split_install=true checks=0',
    'PASS fixture\nRESULT split_install=true checks=2',
    'PASS fixture\nRESULT standalone_install=true multi_instance=true checks=1',
  ]) assert.throws(() => checkResult(output, expected), assert.AssertionError);
});

test('Windows launcher CI runs the compiled native harness against the project target', () => {
  const read = (file) => readFileSync(new URL(file, import.meta.url), 'utf8').replaceAll('\r', '');
  const project = read('./launcher-native/Launcher.Native.Tests.csproj');
  const target = project.match(/<TargetFramework>(net\d+\.\d+)<\/TargetFramework>/)?.[1];
  assert.ok(target);
  const workflow = read('../.github/workflows/launcher-native.yml');
  assert.match(workflow, /^on:\n  push:\n  pull_request:\n  workflow_dispatch:/m);
  assert.match(workflow, /runs-on: windows-latest/);
  assert.ok(workflow.includes(`dotnet-version: '${target.slice(3)}.x'`));
  assert.ok(workflow.includes('dotnet build test/launcher-native/Launcher.Native.Tests.csproj --configuration Release'));
  assert.ok(workflow.includes(`SP_LAUNCHER_NATIVE_DLL: test/launcher-native/bin/Release/${target}/Launcher.Native.Tests.dll`));
  assert.match(workflow, /run: node --test test\/launcher-native-ci\.test\.js/);
  assert.doesNotMatch(workflow, /continue-on-error|pull_request_target/);
});

const dll = process.env.SP_LAUNCHER_NATIVE_DLL;
if (dll) {
  for (const [args, expected] of suites) {
    test(`native launcher ${args[0] ?? 'default install'}`, () => {
      const result = spawnSync('dotnet', [dll, ...args], {
        cwd: ROOT, encoding: 'utf8', windowsHide: true, timeout: 60000,
      });
      if (result.error) throw result.error;
      assert.equal(result.status, 0, result.stdout + result.stderr);
      checkResult(result.stdout, expected);
    });
  }
}
