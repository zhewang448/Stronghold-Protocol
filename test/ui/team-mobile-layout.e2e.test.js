// Four seats in landscape. The prep mock renders the real DOM shop. The second pass supplies the
// canvas shop's button hotspots without needing an extracted theme or a working GPU.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CHROME, hasChrome } from '../e2e/client.mjs';

const seat = '.team__row[data-player-id="p4"]';
const fourth = '.team__fly-row[data-player-id="p4"]';

async function openRoster(page, base) {
  await page.goto(base + '/dev/game-mock.html?shot=1&signal=0&phase=PREP&render=fallback&version=regulation',
    { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => globalThis.__MOCK__ && document.querySelectorAll('.team__btn').length === 4);
  await page.evaluate(() => globalThis.__MOCK__.mutate(({ pub, priv }) => {
    pub.combatMode = 'client';
    const cards = priv.shop.slots.filter(s => s?.kind === 'chess').slice(0, 3);
    priv.shop.slots = [...cards, priv.shop.slots.find(s => s?.kind === 'item')]
      .map(s => ({ ...s, sold: false, remaining: 24 }));
    Object.assign(pub.players[3], { connected: true, isBot: true, bandId: 'band_humus',
      bonds: priv.bonds.slice(0, 2), boardOps: cards.map(({ id }) => ({ id })) });
  }));
  await page.waitForSelector('.shopbar.stock-above .scard__stock', { visible: true });
  await page.waitForFunction(() => ![...document.querySelectorAll('.team, .shopbar')].some(
    el => el.getAnimations().some(a => a.playState === 'running')));
  await page.tap(seat + ' .team__btn');
  await page.waitForSelector(seat + ' .team__strategy-touch', { visible: true });
  await page.waitForSelector(seat + ' .team__ob', { visible: true });
  await page.waitForSelector(fourth + ' .team__fly-opbtn', { visible: true });
  await page.waitForFunction(() => !document.querySelector('.team__fly-window').getAnimations().some(a => a.playState === 'running'));
}

function inspectRoster(fourth) {
  const box = el => el.getBoundingClientRect();
  const center = r => r.top + r.height / 2;
  const rows = [...document.querySelectorAll('.team__row')];
  const avatars = rows.map(row => box(row.querySelector('.pavatar')));
  const gapLimit = .14 * parseFloat(getComputedStyle(document.documentElement).fontSize) + 1;
  const issues = [];
  for (const [i, avatar] of avatars.slice(0, 3).entries()) {
    if (box(rows[i]).height > avatar.height + 1) issues.push('extra touch padding in seat ' + (i + 1));
    if (i === 0) continue;
    const gap = avatar.top - avatars[i - 1].bottom;
    if (gap < 0 || gap > gapLimit) issues.push('gap ' + gap);
  }
  const row = document.querySelector(fourth);
  const clip = box(document.querySelector('.team__fly-window'));
  const obstacles = document.querySelectorAll('.scard__stock, .shopbar__row, .shopbar__tools .toolbtn, .shopbar__remain, .shop-webgl__hit');
  for (const cell of row.querySelectorAll('.team__fly-cell, .team__fly-band')) {
    const r = box(cell);
    if (r.width <= 0 || r.height <= 0 || r.bottom > clip.bottom + 1 || r.right > clip.right + 1) issues.push('clipped ' + cell.className);
    if (Math.abs(center(r) - center(avatars[3])) > 1) issues.push('misaligned ' + cell.className);
    for (const obstacle of obstacles) {
      const b = box(obstacle);
      if (Math.min(r.right, b.right) - Math.max(r.left, b.left) > .5 && Math.min(r.bottom, b.bottom) - Math.max(r.top, b.top) > .5) {
        issues.push(cell.className + ' overlaps ' + obstacle.className);
      }
    }
  }
  for (const el of [row.querySelector('.team__fly-opbtn'), row.querySelector('.team__fly-band'), rows[3].querySelector('.team__ob'),
    ...document.querySelectorAll('.shopbar__tools button, .shop-webgl__hit')]) {
    const r = box(el);
    if (r.width && !el.contains(document.elementFromPoint(r.left + r.width / 2, center(r)))) issues.push('cannot tap ' + el.className);
  }
  return issues;
}

async function mountCanvasHotspots(page) {
  await page.evaluate(fourth => {
    const hud = document.querySelector('.gm__hud');
    const band = document.querySelector(fourth + ' .team__fly-band').getBoundingClientRect();
    hud.querySelector('.shopbar').style.display = 'none';
    const host = document.createElement('div');
    host.className = 'shop-webgl shop-webgl--game';
    host.dataset.shopWebgl = '';
    host.style.top = (band.top - hud.getBoundingClientRect().top) + 'px';
    host.innerHTML = '<div class="shop-webgl__stage"><div class="shop-webgl__hotspots"></div></div>';
    for (const [i, key] of ['freeze', 'refresh'].entries()) {
      const button = document.createElement('button');
      button.className = 'shop-webgl__hit shop-webgl__hit--' + key;
      button.dataset.shopWebglAction = key;
      button.style.cssText = 'top:0; width:72px; height:32px; left:' + (band.left - 80 + i * 80) + 'px';
      button.onclick = () => { host.dataset.clicked = key; };
      host.querySelector('.shop-webgl__hotspots').append(button);
    }
    hud.append(host);
    hud.dispatchEvent(new Event('shop-layout'));
  }, fourth);
  await page.waitForFunction(fourth => document.querySelector(fourth + ' .team__fly-band').getBoundingClientRect().right
    <= document.querySelector('[data-shop-webgl-action="freeze"]').getBoundingClientRect().left, {}, fourth);
}

test('touch roster keeps seat four clear of the prep shop and its canvas controls', {
  skip: process.env.SP_E2E !== '1' || !hasChrome(), timeout: 120000,
}, async t => {
  const { startServer } = await import('../../server/index.js');
  const puppeteer = (await import('puppeteer-core')).default;
  const server = await startServer({ host: '127.0.0.1', port: 0, quiet: true, assetIndex: false, recovery: false, versions: { enabled: 'all' } });
  t.after(() => server.close());
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox', '--mute-audio'] });
  t.after(() => browser.close());
  for (const [width, height] of [[844, 384], [640, 360], [667, 308]]) {
    await t.test(width + '×' + height, async sub => {
      const page = await browser.newPage();
      sub.after(() => page.close());
      await page.setViewport({ width, height, isMobile: true, hasTouch: true });
      await openRoster(page, server.url);
      assert.deepEqual(await page.evaluate(inspectRoster, fourth), [], 'DOM shop');
      if (height === 308) {
        // A short screen needs to scroll the selected row into view, but must not lock out seat one.
        await page.$eval('.team__list', list => { list.scrollTop = 0; });
        await page.waitForFunction(() => document.querySelector('.team__fly-scroll').scrollTop === 0);
        await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
        assert.equal(await page.$eval('.team__list', list => list.scrollTop), 0);
        await page.$eval('.team__list', list => { list.scrollTop = list.scrollHeight; });
        await page.waitForFunction(() => document.querySelector('.team__fly-scroll').scrollTop > 0);
      }
      await page.tap(fourth + ' .team__fly-band');
      await page.waitForSelector('.team__fly-bandpop', { visible: true });
      await page.tap('.team__fly-close');
      await page.waitForSelector('.team__fly-bandpop', { hidden: true });
      await mountCanvasHotspots(page);
      assert.deepEqual(await page.evaluate(inspectRoster, fourth), [], 'WebGL controls');
      await page.tap('[data-shop-webgl-action="freeze"]');
      await page.waitForSelector('[data-shop-webgl][data-clicked="freeze"]');
      await page.waitForSelector('.team__fly-window', { hidden: true });
    });
  }
});
