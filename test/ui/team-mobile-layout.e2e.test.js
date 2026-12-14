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
  for (const [i, row] of rows.entries()) {
    const hp = box(row.querySelector('.lp__val')), avatar = avatars[i];
    if (!hp.width || hp.top < center(avatar) || hp.bottom > avatar.bottom + 1
      || hp.left < avatar.left || hp.right > avatar.right) issues.push('misplaced HP in seat ' + (i + 1));
    const name = box(row.querySelector('.team__name'));
    if (!name.width || !name.height || name.left < avatar.right || name.right > box(row.querySelector(':scope > .team__shop-level')).left + 1) {
      issues.push('missing or misplaced nickname in seat ' + (i + 1));
    }
  }
  const levels = rows.map(el => el.querySelector(':scope > .team__shop-level'));
  if (levels.map(el => el?.dataset.level).join() !== '4,5,3,4') issues.push('missing shop levels');
  for (const el of levels) {
    if (!el) continue;
    const r = box(el);
    if (!r.width || r.right > box(document.querySelector('.team__list')).right + 1) issues.push('level outside roster');
  }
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
  await t.test('#33 themed battle rows leave compact status icons on a transparent background', async sub => {
    const context = await browser.createBrowserContext();
    sub.after(() => context.close());
    const page = await context.newPage();
    await page.setViewport({ width: 1600, height: 900 });
    await page.goto(server.url + '/dev/game-mock.html?shot=1&signal=0&phase=COMBAT&render=fallback&version=regulation');
    for (const phase of ['combat', 'settle']) {
      if (phase === 'settle') await page.evaluate(() => globalThis.__MOCK__.setPhase('SETTLE'));
      await page.waitForSelector('.gm--' + phase + ' .team--compact .team__status');
      // Supply the theme slot without depending on an installed art pack.
      const backgrounds = await page.evaluate(() => {
        const root = document.documentElement;
        root.dataset.spMatch = '';
        root.dataset.spSlot = 'own_team_row';
        root.style.setProperty('--sp-img-own_team_row', 'linear-gradient(red, blue)');
        return [...document.querySelectorAll('.team__info')].map(el => getComputedStyle(el).backgroundImage);
      });
      assert.deepEqual(backgrounds, ['none', 'none', 'none', 'none'], phase);
    }
    await page.evaluate(async () => (await import('/js/ui/settings.js')).updateSettings({ compactTeamAvatars: false }));
    await page.waitForSelector('.team:not(.team--compact) .team__name', { visible: true });
    assert.match(await page.$eval('.team__info', el => getComputedStyle(el).backgroundImage), /linear-gradient/);
  });
  await t.test('#33 desktop: live levels, simultaneous and queued actions, reduced motion', async sub => {
    const page = await browser.newPage();
    sub.after(() => page.close());
    await page.setViewport({ width: 1600, height: 900 });
    await page.goto(server.url + '/dev/game-mock.html?shot=1&signal=0&phase=PREP&render=fallback&version=regulation');
    await page.waitForSelector(seat + ' .team__btn');
    const layout = async compactTeamAvatars => page.evaluate(async compactTeamAvatars => {
      const { updateSettings } = await import('/js/ui/settings.js');
      updateSettings({ compactTeamAvatars });
    }, compactTeamAvatars);
    await page.waitForSelector('.team--compact .team__btn .lp', { visible: true });
    await page.waitForSelector(seat + ' .team__name', { hidden: true });
    await layout(false);
    await page.waitForSelector(seat + ' .team__name', { visible: true });
    await page.reload();
    await page.waitForSelector(seat + ' .team__line .lp', { visible: true });
    await layout(true);
    await page.waitForSelector('.team--compact .team__btn .lp', { visible: true });
    await page.evaluate(() => globalThis.__MOCK__.mutate(({ pub }) => { pub.combatMode = 'client'; }));
    const level = seat + ' > .team__shop-level';
    assert.equal(await page.$eval(level, el => el.offsetWidth), 0);
    await page.click(seat + ' .team__btn');
    await page.waitForSelector(level, { visible: true });
    assert.equal(await page.$$eval('.team__row .team__name', names =>
      names.filter(n => n.offsetWidth && n.textContent.trim()).length), 4, 'show every nickname during lookup');
    await page.evaluate(() => globalThis.__MOCK__.mutate(({ pub }) => { pub.players[3].shopLevel = 6; }));
    await page.waitForSelector(level + '[data-level="6"]', { visible: true });
    assert.equal(await page.$eval(level, el => el.getAttribute('aria-label')), '调度中心 Lv.6');
    await page.focus('.team__fly-cell');
    await page.keyboard.press('Escape');
    await page.waitForSelector(level, { hidden: true });
    await page.waitForSelector('.team__name', { hidden: true });
    assert.equal(await page.$$eval('.team__action', es => es.length), 0, 'snapshots are silent');
    await page.evaluate(async () => {
      const { net } = await import('/js/net.js');
      const { audio } = await import('/js/audio.js');
      window.teamSounds = [];
      audio.teamCue = kind => window.teamSounds.push(kind);
      net._emit('m.teamAction', { type: 'perfect', players: ['p1', 'ai_2', 'ai_2', 'unknown'] });
      net._emit('m.ticker', { type: 'SHOP_LEVEL', playerId: 'p3', args: ['name', '5'] });
      net._emit('m.ticker', { type: 'GOLDEN_CHAR', playerId: 'p4', charId: 'char_498_inside' });
      net._emit('m.teamAction', { type: 'elite', playerId: 'p3', charId: 'char_498_inside' });
    });
    await page.waitForSelector('.team__action.is-perfect svg');
    assert.equal(await page.$$eval('.team__action', es => es.length), 4);
    assert.ok(await page.$('.team__row.is-self .team__action.is-perfect'));
    await page.waitForFunction(() => window.teamSounds.length === 4);
    assert.deepEqual(await page.evaluate(() => [...window.teamSounds].sort()), ['elite', 'perfect', 'perfect', 'upgrade']);
    assert.equal(await page.$eval('.team__action.is-upgrade .team__shop-level', el => el.dataset.level), '5');
    assert.ok(await page.$(seat + ' .team__action.is-elite .uthumb.is-golden'));
    await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
    const queued = '.team__row[data-player-id="p3"] .team__action.is-elite';
    await page.waitForSelector(queued);
    assert.equal(await page.$eval(queued, el => getComputedStyle(el).animationName), 'none');
    await page.waitForFunction(() => window.teamSounds.length === 5);
    await page.evaluate(async () => {
      const { net } = await import('/js/net.js');
      const { pub } = globalThis.__MOCK__.S();
      pub.players[0].status = 'done';
      Object.assign(pub.players[2], { status: 'dead', alive: false, lp: 0 });
      Object.assign(pub.players[3], { connected: false, isBot: false });
      globalThis.__MOCK__.pushPublic();
      net._emit('m.teamAction', { type: 'loss', playerId: 'ai_2', loss: 3 });
      net._emit('m.teamAction', { type: 'out', playerId: 'p3' });
    });
    await page.waitForSelector('.team__row.is-self [data-status=done]');
    await page.waitForSelector('.team__row.is-dead .team__action.is-out');
    await page.waitForSelector(seat + ' [data-status=offline][aria-label="连接已断开"]');
    assert.equal(await page.$eval('.team__action.is-loss', el => el.textContent.trim()), '−3');
    await page.waitForFunction(() => window.teamSounds.includes('out'));
    await page.evaluate(async () => (await import('/js/net.js')).net._emit('welcome', {}));
    await page.waitForSelector('.team__action', { hidden: true });
    assert.equal(await page.evaluate(() => window.teamSounds.length), 6, 'no loss or snapshot audio');
  });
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
