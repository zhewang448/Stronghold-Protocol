// SP_E2E=1 CHROME_PATH=... node --test test/ui/ping-shop.e2e.test.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { CHROME, hasChrome } from '../e2e/client.mjs';

const enabled = process.env.SP_E2E === '1' && hasChrome();

test('a refitted shop keeps its upgrade target clear of compact pings', { skip: !enabled, timeout: 120000 }, async t => {
  const { startServer } = await import('../../server/index.js');
  const puppeteer = (await import('puppeteer-core')).default;
  const server = await startServer({ port: 0, host: '127.0.0.1', quiet: true, assetIndex: false, studio: false, illustDir: null });
  t.after(() => server.close());
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: true,
    args: ['--edge-skip-compat-layer-relaunch', '--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--force-device-scale-factor=1'] });
  t.after(() => browser.close());
  const page = await browser.newPage();
  const url = server.url + '/dev/game-mock.html?shot=1&render=fallback&phase=PREP&version=regulation';
  const touch = (width, height) => page.setViewport({ width, height, hasTouch: true, isMobile: true });
  const level = '.shop-webgl__hit--levelUp:not([hidden])';
  const price = '.lvcard__price';
  const toggle = '.gm__ping-toggle';
  const settle = () => page.evaluate(async () => {
    await document.fonts.ready;
    await Promise.all(document.querySelector('.shopbar, .shop-webgl--game').getAnimations().map(a => a.finished));
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  });
  async function refit(selector) {
    await page.waitForSelector(selector, { visible: true });
    await settle();
    await page.evaluate(() => globalThis.__MOCK__.mutate(({ priv }) => {
      const shop = priv.shop;
      const cards = shop.slots.filter(s => s?.kind === 'chess' && !s.sold).slice(0, 3);
      shop.slots = [...cards.map(s => ({ ...s, remaining: 12 })), shop.slots.find(s => s?.kind === 'item')];
      shop.chessStock = Object.fromEntries(cards.map(s => [s.id, 12]));
      shop.level = 3;
      shop.upgradePrice = 11;
      priv.funds = 50;
    }));
    await settle();
  }
  async function tapUpgrade(selector, expanded) {
    const target = await page.$eval(selector, node => {
      const button = node.closest('button'), r = node.getBoundingClientRect();
      const x = r.left + r.width / 2, y = r.top + r.height / 2;
      const hit = document.elementFromPoint(x, y);
      const panel = document.querySelector('.gm__ping-tools').getBoundingClientRect();
      const b = button.getBoundingClientRect();
      const overlap = panel.left < b.right && panel.right > b.left && panel.top < b.bottom && panel.bottom > b.top;
      return { x, y, overlap, blockedBy: button.contains(hit) ? null : hit?.className || 'outside viewport' };
    });
    assert.equal(target.overlap, false, JSON.stringify(target));
    assert.equal(target.blockedBy, null, JSON.stringify(target));
    await page.touchscreen.tap(target.x, target.y);
    assert.equal(await page.$eval(toggle, el => el.ariaExpanded), String(expanded));
    if (selector === price) await page.waitForSelector('.lvcard.is-armed');
  }

  await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
  await page.setViewport({ width: 1440, height: 900 });
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector(price);
  await touch(800, 360);
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  // A tall roster displaces the dock to the right, next to the badge. Do not depend on the default avatar gap.
  await page.addStyleTag({ content: '.team .team__row { min-height: 44px; }' });
  await refit(price);
  assert.ok(await page.$eval('.gm__ping-buttons', row => {
    const first = row.firstElementChild.getBoundingClientRect();
    return row.clientWidth >= first.width && row.scrollWidth > row.clientWidth;
  }), 'one complete signal remains visible and the other signals can be scrolled into view');
  await tapUpgrade(price, true);
  await page.keyboard.press('Escape');
  await page.tap(toggle);
  await page.waitForSelector('.gm__ping-tools.is-collapsed');
  await settle();
  await tapUpgrade(price, false);
  await page.keyboard.press('Escape');
  await page.tap(toggle);
  await page.waitForSelector('.gm__ping-buttons');
  await touch(360, 640);
  await touch(640, 360);
  await page.evaluate(async () => {
    const { initLang, switchLang } = await import('/js/ui/lang.js');
    await initLang();
    await switchLang('en');
    (await import('/js/ui/settings.js')).settingsStore.set({ textSize: 'xl' });
  });
  await settle();
  assert.equal(await page.evaluate(() => document.documentElement.dataset.text), 'xl');
  assert.match(await page.evaluate(() => document.documentElement.lang), /^en/);
  await tapUpgrade(price, true);

  const local = new URL('../../data/local-assets.json', import.meta.url);
  const theme = existsSync(local) && JSON.parse(readFileSync(local, 'utf8')).groups?.['themes/ac_s_closur'];
  const canvas = ['shop.json', 'card.json', 'prefabs.json'].every(file => theme?.[file]);
  await t.test('canvas upgrade needs two taps and leaves pings open', { skip: !canvas }, async () => {
    await page.evaluateOnNewDocument(() => {
      localStorage.setItem('sp.pref.settings', JSON.stringify({
        uiTheme: 'ac_s_closur', dynamicIllustrations: 'static', shopPortraitFocus: false, themeMotion: false,
      }));
    });
    await touch(844, 390);
    await page.goto(url, { waitUntil: 'domcontentloaded' });
    await refit(level);
    await tapUpgrade(level, true);
    assert.equal(await page.evaluate(() => globalThis.__MOCK__.S().priv.shop.level), 3);
    await tapUpgrade(level, true);
    await page.waitForFunction(() => globalThis.__MOCK__.S().priv.shop.level === 4);
  });
});
