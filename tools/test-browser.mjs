// Chromium for browser tests only. Keep the ordinary test/CI path free of downloads and browser imports.
import { statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const cache = fileURLToPath(new URL('../.cache/puppeteer/', import.meta.url));
const switches = ['SP_E2E', 'SP_REAL_E2E', 'RENDER_E2E', 'SIM_E2E'];
export const browserTestsEnabled = (env) => switches.some(key => env[key] === '1');

async function shellOptions(env) {
  const { PUPPETEER_REVISIONS } = await import('puppeteer-core');
  const browser = 'chrome-headless-shell';
  return { browser, buildId: PUPPETEER_REVISIONS[browser], cacheDir: path.resolve(env.PUPPETEER_CACHE_DIR || cache) };
}

export async function testChrome(env = process.env) {
  if (env.CHROME_PATH) return env.CHROME_PATH;
  const { computeExecutablePath } = await import('@puppeteer/browsers');
  return computeExecutablePath(await shellOptions(env));
}

// Puppeteer-core requires the binary path even when headless is set to 'shell'.
export function chromeOptions(executablePath) {
  const shell = /(?:^|[\\/])chrome-headless-shell(?:\.exe)?$/i.test(executablePath);
  return { executablePath, headless: shell ? 'shell' : true };
}

// Older standalone suites read CHROME_PATH directly. Pass it to the test process only.
export async function browserTestEnv(env, targeted = false) {
  const enabled = browserTestsEnabled(env);
  if (!enabled && !targeted) return env;
  const chrome = await testChrome(env);
  if (!statSync(chrome, { throwIfNoEntry: false })?.isFile()) {
    throw new Error(`Test browser missing: ${chrome}. Run npm run browser:install or check CHROME_PATH.`);
  }
  const childEnv = { ...env, CHROME_PATH: chrome };
  if (!enabled) childEnv.SP_E2E = '1';
  return childEnv;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url) && process.argv[2] === '--install') {
  const { install } = await import('@puppeteer/browsers');
  const installed = await install(await shellOptions(process.env));
  console.log(installed.executablePath);
}
