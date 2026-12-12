import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { startServer } from '../../server/index.js';
import { CHROME, hasChrome, sleep } from '../e2e/client.mjs';
import { seedReleaseRead } from '../helpers/releaseNotes.js';

test('co-op: swap seats, vote and like another player on a different results page', {
  skip: process.env.SP_E2E !== '1' || !hasChrome(), timeout: 100000,
}, async t => {
  const srv = await startServer({ host: '127.0.0.1', port: 0, recovery: false, quiet: true,
    studio: false, assetIndex: false, heavyBurst: 100, rateBurst: 200 });
  t.after(() => srv.close());
  const browser = await (await import('puppeteer-core')).default.launch({
    executablePath: CHROME, headless: true, args: ['--edge-skip-compat-layer-relaunch', '--no-first-run', '--disable-background-networking',
      '--mute-audio', '--disable-renderer-backgrounding', '--disable-background-timer-throttling', '--disable-backgrounding-occluded-windows'],
  });
  t.after(() => browser.close());
  const errors = [];
  const dir = '.cache/coop-ui';
  mkdirSync(dir, { recursive: true });
  const enter = async (name, width, height) => {
    const page = await (await browser.createBrowserContext()).newPage();
    page.setDefaultTimeout(15000);
    page.on('pageerror', error => errors.push(error.message));
    await page.setViewport({ width, height, hasTouch: width < 900 });
    await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
    await seedReleaseRead(page);
    await page.evaluateOnNewDocument(n => { localStorage.setItem('sp.name', n); sessionStorage.setItem('sp.entered', '1'); }, name);
    await page.goto(srv.url + '?render=fallback', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => globalThis.__SP__?.store.get().connection.status === 'online');
    return page;
  };
  const request = (page, type, fields = {}) => page.evaluate(async (type, fields) =>
    (await import('/js/net.js')).net.request(type, fields), type, fields);
  const click = async (page, selector, touch = false) => {
    await page.bringToFront();
    await page.waitForSelector(selector, { visible: true });
    await page.$eval(selector, e => e.scrollIntoView({ block: 'center', behavior: 'instant' }));
    if (touch) await page.tap(selector);
    else await page.click(selector);
  };
  const host = await enter('Host', 1440, 810);
  const guest = await enter('Guest', 640, 360);
  try {
    await request(host, 'room.create', { mode: 'coop', capacity: 8, difficulty: 'NORMAL', version: 'act2autochess' });
    const code = await host.evaluate(() => globalThis.__SP__.store.get().room.code);
    for (let i = 0; i < 3; i++) await request(host, 'room.addBot');
    await request(guest, 'room.join', { code });
    for (let i = 0; i < 3; i++) await request(host, 'room.addBot');
    await click(host, '.rs-pill__gear');
    // New hosts advertise both optional controls, even when off. Old room.state packets
    // omit both keys. Switch the same open panel back and forth, keeping its eight seats.
    const advertised = await host.evaluate(() => globalThis.__SP__.store.get().room);
    assert.equal(advertised.poolOrder, null);
    assert.equal(advertised.speedVoteEnabled, false);
    const controls = '[name="manual-pools"], [name="speed-vote"]';
    await host.waitForFunction(sel => document.querySelectorAll(sel).length === 2, {}, controls);
    await host.evaluate(() => {
      const { store } = globalThis.__SP__;
      const room = { ...store.get().room };
      delete room.poolOrder;
      delete room.speedVoteEnabled;
      store.set({ room });
    });
    await host.waitForFunction(sel => document.querySelector('[name="independent-pools"]:enabled')
      && !document.querySelector(sel), {}, controls);
    await host.evaluate(room => globalThis.__SP__.store.set({ room }), advertised);
    await click(host, '[name="manual-pools"]:enabled');
    await click(host, '[data-pool-seat="1"]:enabled');
    await click(host, '[data-pool-seat="4"]:enabled');
    await guest.waitForFunction(() => globalThis.__SP__.store.get().room?.poolOrder?.[1] === 4);
    await click(host, '[name="speed-vote"]:enabled');
    await guest.waitForFunction(() => globalThis.__SP__.store.get().room.speedVoteEnabled);
    await host.screenshot({ path: dir + '/room.png' });
    await click(guest, '.rs-pill__gear', true);
    await guest.waitForSelector('[data-pool-seat="4"]:disabled');
    await guest.$eval('.rs-pools__list', e => e.scrollIntoView({ block: 'center' }));
    await guest.screenshot({ path: dir + '/room-mobile.png' });
    await request(guest, 'room.ready', { ready: true });
    await request(host, 'room.start');
    const m = srv.lobby.getRoom(code).match;
    // Advance the opening choices only. Test the live PREP, both votes and result delivery through the game UI.
    for (let i = 0; i < 200 && m.phase !== 'PREP'; i++) {
      for (const ps of m.humans()) {
        const pid = ps.playerId;
        if (m.phase === 'INFO_CHECK' && !ps.infoReady) m.handle(pid, { t: 'g.infoReady' });
        if (m.phase === 'BAND_DRAFT' && m.draftTurn(pid) === pid) m.handle(pid, { t: 'g.band', bandId: m.defaultBand(pid) });
        if (m.phase === 'CUSTOM_CHECK' && ps.diyBring == null) m.handle(pid, { t: 'g.diyBring', slots: m._diyChoice(ps) });
      }
      await sleep(100);
    }
    assert.equal(m.phase, 'PREP');
    await click(host, '.speed-vote');
    await guest.waitForFunction(() => document.querySelector('.speed-vote')?.textContent.includes('1/2'));
    await click(guest, '.speed-vote', true);
    await host.waitForFunction(() => document.querySelector('.speed-vote')?.textContent.includes('2/2'));
    assert.equal(m.speedVoteView().passed, true);
    for (const page of [host, guest]) {
      const gap = await page.$eval('.speed-vote', vote =>
        vote.getBoundingClientRect().top - document.querySelector('.gm__prep-loadout').getBoundingClientRect().bottom);
      assert.ok(gap >= 0, `speed vote overlaps prep loadout by ${-gap}px at ${page.viewport().width}px`);
    }
    await guest.screenshot({ path: dir + '/vote-mobile.png' });
    await host.screenshot({ path: dir + '/vote.png' });
    m.endPrep();
    assert.equal(m.gameSpeed, 4);
    await guest.waitForSelector('.speed-vote b');
    m.finish({ victory: false, reason: 'test' });
    for (const p of [host, guest]) {
      await click(p, '.settle__next');
      await p.waitForSelector('.steam__pages');
      await p.waitForSelector('.team-like.is-static');
      assert.equal(await p.$$eval('button.team-like', es => es.length), 0);
    }
    assert.equal(await guest.$eval('.tcard__seat', e => e.textContent), '05');
    await click(guest, '.steam__pages button:first-child', true);
    await click(guest, 'button.team-like', true);
    await host.waitForFunction(() => document.querySelector('.team-like.is-static b')?.textContent === '1');
    await click(host, '.steam__pages button:last-child');
    await click(host, 'button.team-like');
    await host.waitForSelector('.team-like.is-liked:disabled');
    await click(guest, '.steam__pages button:last-child', true);
    await guest.waitForFunction(() => document.querySelector('.team-like.is-static b')?.textContent === '1');
    await sleep(1100);
    await host.screenshot({ path: dir + '/likes.png' });
    await guest.screenshot({ path: dir + '/likes-mobile.png' });
    // A rem-size update can follow the viewport resize. A second synthetic resize must not be necessary.
    await host.setViewport({ width: 640, height: 360 });
    await host.evaluate(async () => {
      await (await import('/js/ui/lang.js')).switchLang('en');
      document.documentElement.dataset.text = 'xl';
    });
    await host.waitForFunction(() => {
      const stage = document.querySelector('.steam .settle__stage')?.getBoundingClientRect();
      const labels = document.querySelectorAll('.steam__fit, .steam__tags');
      return stage && Math.abs(stage.width - innerWidth) < 2 && labels.length > 0 && [...labels].every(el => {
        const text = el.firstElementChild.getBoundingClientRect();
        const box = el.getBoundingClientRect();
        return text.left >= box.left - 1 && text.right <= box.right + 1;
      });
    });
    assert.equal(await host.$eval('.steam__detail', el => el.textContent.trim()), 'Full Report');
    assert.ok(await host.evaluate(() => {
      const bounds = selector => document.querySelector(selector).getBoundingClientRect();
      const badge = bounds('.steam__tags .modmark');
      const back = bounds('.settle__back');
      const text = bounds('.settle__back .steam__fit > span');
      return badge.right < bounds('.steam__rounds').left && text.right <= back.right - .16 * back.width;
    }), 'unofficial badge and button caption stay clear of the rounds column and the dark button edge');
    await host.screenshot({ path: dir + '/likes-en-mobile.png' });
    assert.deepEqual(errors, []);
  } catch (error) {
    for (const [idx, page] of [host, guest].entries()) {
      await page.screenshot({ path: dir + '/failure-' + idx + '.png' });
    }
    t.diagnostic(JSON.stringify(errors));
    throw error;
  }
});
