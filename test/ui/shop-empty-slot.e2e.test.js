// Browser check of the shop bar's empty slot (GitHub #332 / PR #333; opt-in, ~8 s) on the in-match mock harness:
//   SP_E2E=1 CHROME_PATH=… node --test test/ui/shop-empty-slot.e2e.test.js
//
// A 调度中心 upgrade opens the new level's extra slot EMPTY (server/match/player/economy.js _openLevelSlots: a null slot
// in m.private shop.slots) and the next refresh or round start fills it. The bar used to draw every null slot like a
// bought one — the SOLD OUT frame with 「已招募」 — which on this slot says that somebody was recruited where nothing was.
// Asserted: the null slot is a bare frame (no text, a tooltip saying it fills at the next refresh), a bought slot still
// says 已招募, a real card is still a card, the empty frame is not a buyable card (`.scard:not(.scard--sold)` skips it)
// and a tap on it opens nothing; the refresh the mock answers fills it.

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';

const CHROME = process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const ENABLED = process.env.SP_E2E === '1' && existsSync(CHROME);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

describe('the empty slot of the shop bar', { skip: !ENABLED && 'set SP_E2E=1 (and have Chrome) to run' }, () => {
  let srv;
  let browser;
  let base;
  before(async () => {
    const { startServer } = await import('../../server/index.js');
    const puppeteer = (await import('puppeteer-core')).default;
    srv = await startServer({ port: 0, host: '127.0.0.1', quiet: true });
    base = `http://127.0.0.1:${srv.port}`;
    browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox', '--force-device-scale-factor=1'] });
  });
  after(async () => {
    await browser?.close();
    await srv?.close();
  });

  async function checkStarClearance(page) {
    const cards = await page.$$eval('.scard-tools:has(.scard__mergetag)', nodes => nodes.map(node => {
      const star = node.querySelector('.wish-star').getBoundingClientRect();
      return [...node.querySelectorAll('.scard__mergetag, .scard__pips, .scard__skill')].filter(el => {
        const r = el.getBoundingClientRect();
        return r.left < star.right && star.left < r.right && r.top < star.bottom && star.top < r.bottom;
      }).map(el => el.className);
    }));
    assert.ok(cards.length, 'fixture includes a promotable card');
    assert.deepEqual(cards.flat(), [], 'shop stars leave promotion, copy and skill marks clear');
  }

  test('wishlist star stays attached during hover, pointer handoff and buy confirmation', async () => {
    const context = await browser.createBrowserContext();
    const page = await context.newPage();
    const group = '.scard-tools:has(.scard:not(.is-disabled))';
    const read = () => page.$eval(group, async el => {
      const card = el.querySelector('.scard'), star = el.querySelector('.wish-star');
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      await Promise.all([el, card].flatMap(node => node.getAnimations())
        .filter(a => a.transitionProperty === 'transform').map(a => a.finished));
      const c = card.getBoundingClientRect(), s = star.getBoundingClientRect();
      return { top: c.top, height: c.height, offset: (s.top - c.top) / c.height, right: c.right - s.right };
    });
    try {
      await page.setViewport({ width: 1440, height: 900 });
      for (const version of ['act2autochess', 'regulation']) {
        await page.mouse.move(30, 200);
        await page.goto(`${base}/dev/game-mock.html?shot=1&phase=PREP&render=fallback&version=${version}`, { waitUntil: 'domcontentloaded' });
        await page.waitForSelector(group, { visible: true });
        await page.waitForFunction(() => !document.querySelector('.shopbar').getAnimations().some(a => a.playState === 'running'));
        const baseBox = await read();
        await page.hover(group + ' .scard');
        const hover = await read();
        assert.ok(hover.top < baseBox.top - 1, 'the card lifts');
        await page.hover(group + ' .wish-star');
        const onStar = await read();
        assert.ok(Math.abs(hover.top - onStar.top) < .5, 'the card stays lifted over its star');
        await page.click(group + ' .scard');
        await page.waitForSelector('.scard.is-armed');
        const armed = await read();
        assert.ok(armed.height > baseBox.height);
        for (const box of [hover, onStar, armed]) {
          assert.ok(Math.abs(box.offset - baseBox.offset) < .005 && Math.abs(box.right) < .5, version);
        }
      }
    } finally { await context.close(); }
  });

  test('phone wishlist stars scale with full shop cards and leave purchases and tools tappable', async () => {
    const context = await browser.createBrowserContext();
    try {
      for (const version of ['act2autochess', 'regulation']) {
        // The fixtures share a match ID. Use separate tabs so the second star starts unselected too.
        const page = await context.newPage();
        await page.setViewport({ width: 640, height: 360, isMobile: true, hasTouch: true });
        await page.goto(`${base}/dev/game-mock.html?shot=1&phase=PREP&render=fallback&version=${version}`, { waitUntil: 'domcontentloaded' });
        await page.waitForSelector('.scard-tools .wish-star');
        await page.evaluate(() => globalThis.__MOCK__.mutate(({ priv: { shop } }) => {
          const ops = shop.slots.filter(s => s?.kind === 'chess' && !s.sold);
          shop.slots = [...Array.from({ length: 5 }, (_, i) => ops[i % ops.length]), shop.slots.find(s => s?.kind === 'item')];
        }));
        await page.waitForFunction(() => document.querySelectorAll('.wish-star--shop').length === 6
          && !document.querySelector('.shopbar').getAnimations().some(a => a.playState === 'running'));
        for (const ui of [100, 75]) {
          await page.evaluate(async ui => (await import('/js/ui/screenFit.js')).updateFit({ ui }), ui);
          const hit = await page.evaluate(async () => {
            await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
            const at = (x, y) => document.elementFromPoint(x, y)?.closest('button');
            const stars = [...document.querySelectorAll('.wish-star--shop')];
            for (const star of stars) {
              const card = star.parentElement.querySelector('.scard');
              const c = card.getBoundingClientRect(), s = star.getBoundingClientRect();
              if (Math.abs(s.width / c.width - .245) > .01) return 'star size';
              if (at(c.x + c.width / 2, c.y + c.height / 2) !== card) return 'card centre';
              if (at(s.x + s.width / 2, s.y + s.height / 2) !== star) return 'star centre';
            }
            for (const tool of document.querySelectorAll('.shopbar__tools .toolbtn')) {
              const t = tool.getBoundingClientRect();
              if (at(t.x + t.width / 2, t.bottom - 1) !== tool) return tool.className;
            }
            // The first slot has empty space above it, so its entire 44px touch target is available.
            const s = stars[0].getBoundingClientRect();
            return at(s.right - 42, s.bottom - 38) === stars[0] ? 'ok' : 'touch area';
          });
          assert.equal(hit, 'ok', `${version} at ${ui}%: ${hit}`);
        }
        await page.tap('.wish-star--shop');
        await page.waitForSelector('.wish-star--shop[aria-pressed="true"]');
        assert.equal(await page.$('.scard.is-armed, .dpanel'), null);
        await page.tap('.scard-tools .scard:not(.is-disabled)');
        await page.waitForSelector('.scard.is-armed');
        await page.close();
      }
    } finally { await context.close(); }
  });

  test('wishlist survives folding, tracks detail edits, and guards both keyboard and pointer refreshes', async () => {
    const context = await browser.createBrowserContext();
    const page = await context.newPage();
    try {
      await page.setViewport({ width: 1440, height: 900 });
      await page.goto(`${base}/dev/game-mock.html?shot=1&phase=PREP&render=fallback`, { waitUntil: 'domcontentloaded' });
      await page.waitForSelector('.shopbar__cards .scard');
      await page.evaluate(async () => {
        const { settingsStore } = await import('/js/ui/settings.js');
        settingsStore.set({ coverageMap: true });
        globalThis.__MOCK__.mutate(({ priv }) => {
          const id = priv.shop.slots.find(s => s?.kind === 'chess' && !s.sold).id;
          priv.shop.chessStock = { [id]: 4 };
        });
      });
      await page.waitForSelector('.pool-overview__entry[data-positioned]');
      await page.select('[data-testid="coverage-mode"]', 'all');
      await page.waitForFunction(() => document.querySelectorAll('.tac-coverage polygon').length === 36);
      await page.click('.pool-overview__entry');
      await page.waitForSelector('.pool-overview__card');
      await page.click('.pool-overview__card');
      await page.click('[data-testid="wish-toggle"]');
      await page.keyboard.press('Escape');
      await page.waitForSelector('.pool-overview__veil', { hidden: true });
      await page.waitForSelector('[data-wish]');
      await page.click('.funds__collapse');
      await page.waitForSelector('.shopbar-tab__btn');
      await page.click('.shopbar-tab__btn');
      await page.waitForSelector('[data-wish]');
      await page.click('[data-wish]', { button: 'right' });
      const toggle = '[data-testid="detail-wish"]';
      await page.waitForSelector(toggle);
      assert.equal(await page.$eval(toggle, e => e.getAttribute('aria-pressed')), 'true');
      await page.click(toggle);
      await page.waitForSelector('[data-wish]', { hidden: true });
      await page.click(toggle);
      await page.click('.dpanel__close');
      await page.waitForSelector('.dpanel__close', { hidden: true });
      await page.evaluate(async () => (await import('/js/ui/settings.js')).settingsStore.set({ wishShopStars: false }));
      await page.waitForSelector('.wish-star--shop', { hidden: true });
      await page.click('.pool-overview__entry');
      await page.waitForSelector('.pool-overview__cell .wish-star[aria-pressed="true"]');
      assert.equal(await page.$eval('.pool-overview__options [data-client-preference="settings.wishShopStars"] input', e => e.checked), false);
      await page.keyboard.press('Escape');
      await page.waitForSelector('.pool-overview__veil', { hidden: true });
      for (const method of ['keyboard', 'button']) {
        if (method === 'keyboard') await page.keyboard.press('r');
        else await page.click('.toolbtn--amber');
        await page.waitForFunction(() => document.body.innerText.includes('仍要刷新吗'));
        await page.keyboard.press('Escape');
        await page.waitForFunction(() => !document.body.innerText.includes('仍要刷新吗'));
        assert.ok(await page.$('[data-wish]'));
      }
      await page.evaluate(async () => (await import('/js/ui/settings.js')).settingsStore.set({ wishShopStars: true }));
      await page.waitForSelector('.wish-star--shop[aria-pressed="true"]');
      await page.evaluate(async () => (await import('/js/ui/settings.js')).settingsStore.set({ shopWishlist: false }));
      await page.waitForSelector('[data-wish]', { hidden: true });
    } finally { await context.close(); }
  });

  test('shop and pool stars share one list, respect policy and only announce arriving cards', async () => {
    const context = await browser.createBrowserContext();
    const page = await context.newPage();
    const entry = '.pool-overview__entry[data-positioned]';
    const options = '.pool-overview__options';
    const selector = name => options + ' [data-client-preference="settings.' + name + '"] input';
    const poolStar = '.pool-overview__cell .wish-star';
    const closePool = async () => {
      await page.keyboard.press('Escape');
      await page.waitForSelector('.pool-overview__veil', { hidden: true });
    };
    try {
      await page.setViewport({ width: 1440, height: 900 });
      await page.goto(`${base}/dev/game-mock.html?shot=1&phase=PREP&render=fallback`, { waitUntil: 'domcontentloaded' });
      await page.waitForSelector('.shopbar__cards .scard');
      const { index, funds } = await page.evaluate(() => {
        const mock = globalThis.__MOCK__;
        const { shop, funds } = mock.S().priv;
        const index = shop.slots.findIndex(s => s?.kind === 'chess' && !s.sold);
        mock.mutate(({ priv }) => {
          priv.shop.chessStock = { [shop.slots[index].id]: 4 };
          priv.shop.itemStock = { [shop.slots.find(s => s?.kind === 'item').id]: 1 };
        });
        return { index, funds };
      });
      const card = '[data-shop-slot="' + index + '"]';
      const star = '.scard-tools:has(' + card + ') .wish-star';
      await page.hover(card);
      await page.click(star);
      await page.waitForSelector(card + '[data-wish]');
      assert.equal(await page.$eval(card, e => e.dataset.wish), '★');
      assert.equal(await page.$eval(star, e => e.textContent), '★');
      assert.equal(await page.$('.dpanel, .scard.is-armed'), null);
      assert.equal(await page.evaluate(() => globalThis.__MOCK__.S().priv.funds), funds);
      await checkStarClearance(page);
      assert.equal(await page.$eval(entry, el => el.ariaLabel), '卡池与心愿单');
      await page.click(entry);
      await page.waitForSelector(poolStar + '[aria-pressed="true"]');
      await page.click(poolStar);
      await page.waitForSelector(card + '[data-wish]', { hidden: true });
      await page.click(poolStar);
      assert.equal(await page.$('.pool-overview__detail'), null);
      await page.click('.pool-overview__filters button:nth-child(2)');
      await page.waitForSelector(poolStar + '[data-wish-id^="item/"]');
      await page.click(poolStar);
      await page.click('.pool-overview__wishes');
      await page.waitForFunction(sel => document.querySelectorAll(sel).length === 2, {}, poolStar);
      assert.equal(await page.$$eval(poolStar, stars => stars.every(el => el.ariaPressed === 'true')), true);
      for (const key of ['wishGuard', 'wishToast', 'wishShopStars']) assert.equal(await page.$eval(selector(key), e => e.checked), true);
      await page.click(selector('wishShopStars'));
      await page.waitForSelector('.wish-star--shop', { hidden: true });
      assert.equal(await page.$$eval(poolStar, stars => stars.length), 2, 'pool stars remain usable');
      assert.ok(await page.$(card + '[data-wish]'), 'matching card stays highlighted');
      assert.equal(await page.evaluate(async () => (await import('/js/ui/settings.js')).settingsStore.get().wishShopStars), false);
      await page.click(selector('wishGuard'));
      const lock = locked => page.evaluate(async locked => {
        const { setClientPreferencePolicy } = await import('/js/clientPreferences.js');
        setClientPreferencePolicy({ userControls: { 'settings.wishGuard': !locked, 'settings.wishShopStars': !locked } });
      }, locked);
      await lock(true);
      await page.waitForSelector(selector('wishGuard') + ':disabled:checked');
      await page.waitForSelector(selector('wishShopStars') + ':disabled:checked');
      await page.waitForSelector('.wish-star--shop[aria-pressed="true"]');
      await lock(false);
      await page.waitForSelector(selector('wishGuard') + ':enabled:not(:checked)');
      await page.waitForSelector(selector('wishShopStars') + ':enabled:not(:checked)');
      await page.waitForSelector('.wish-star--shop', { hidden: true });
      await closePool();
      const nextRow = () => page.evaluate(() => globalThis.__MOCK__.mutate(({ priv }) => {
        priv.shop.refreshSeq = (priv.shop.refreshSeq || 0) + 1;
      }));
      assert.doesNotMatch(await page.$eval('body', e => e.innerText), /心愿单命中 ·/);
      await nextRow();
      await page.waitForFunction(() => document.querySelector('.toast-host')?.textContent.includes('心愿单命中 ·'));
      assert.match(await page.$eval('.toast-host', e => e.textContent), /距精锐还差/);
      await page.click(entry);
      await page.waitForSelector(selector('wishToast'));
      await page.click(selector('wishToast'));
      await closePool();
      await page.waitForSelector('.toast--success', { hidden: true });
      await nextRow();
      await sleep(250);
      assert.equal(await page.$('.toast--success'), null);
      await page.evaluate(async () => (await import('/js/ui/settings.js')).settingsStore.set({ shopWishlist: false }));
      await page.waitForSelector('.wish-star', { hidden: true });
      assert.equal(await page.$eval(entry, el => el.ariaLabel), '卡池总览');
    } finally { await context.close(); }
  });

  test('pool overview resolves a DIY pick and retains the selected tier on a search miss', async () => {
    const page = await browser.newPage();
    try {
      await page.setViewport({ width: 1600, height: 900 });
      await page.goto(`${base}/dev/game-mock.html?phase=PREP&render=fallback`, { waitUntil: 'domcontentloaded' });
      await page.waitForSelector('.shopbar__cards .scard');
      await page.evaluate(() => globalThis.__MOCK__.mutate(({ priv }) => {
        priv.diy = { chess_char_6_diy1_a: { charId: 'char_003_kalts', skillIndex: 1 } };
        priv.shop.chessStock = { chess_char_6_diy1_a: 3, chess_char_1_01_a: 2 };
      }));
      const entry = '.pool-overview__entry[data-positioned]';
      await page.$eval('.mockbar', el => el.classList.add('hidden'));
      await page.waitForFunction(selector => {
        const button = document.querySelector(selector);
        if (!button) return false;
        const r = button.getBoundingClientRect();
        return button.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
      }, {}, entry);
      await page.click(entry);
      const select = '.pool-overview__filters select';
      const search = '.pool-overview__filters input[type=search]';
      await page.waitForSelector(select);
      await page.select(select, '6');
      await page.type(search, 'no-match');
      await page.waitForSelector('.pool-overview__list [role=status]');
      assert.equal(await page.$eval(select, el => el.value), '6');
      await page.focus(search);
      await page.keyboard.press('Home');
      await page.keyboard.down('Shift');
      await page.keyboard.press('End');
      await page.keyboard.up('Shift');
      await page.keyboard.sendCharacter('凯尔希');
      const card = '.pool-overview__grid button';
      await page.waitForSelector(card);
      await page.click(card);
      await page.waitForSelector('.pool-overview__detail');
      assert.match(await page.$eval('.pool-overview__detail', el => el.textContent), /凯尔希.*盟约/s);

      await page.setViewport({ width: 640, height: 360 });
      const sizes = await page.evaluate(async () => {
        const { settingsStore } = await import('/js/ui/settings.js');
        const measure = async textSize => {
          settingsStore.set({ textSize });
          await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
          const el = document.querySelector('.pool-overview__card');
          return { font: parseFloat(getComputedStyle(el).fontSize), overflow: el.scrollWidth - el.clientWidth };
        };
        const previous = settingsStore.get().textSize;
        try { return [await measure('sm'), await measure('xl')]; }
        finally { settingsStore.set({ textSize: previous }); }
      });
      assert.ok(sizes[0].font >= 12 && sizes[1].font > sizes[0].font);
      assert.ok(sizes.every(size => size.overflow <= 1));
    } finally {
      await page.close();
    }
  });

  const cards = (page) => page.evaluate(() => [...document.querySelectorAll('.shopbar__cards .scard')].map((el) => ({
    empty: el.classList.contains('scard--empty'), sold: el.classList.contains('scard--sold'), text: el.textContent.replace(/\s+/g, ' ').trim(),
    title: el.getAttribute('title') || '',
  })));

  test('a null slot is a bare frame, a bought one still says 已招募, and a refresh fills the empty one', async () => {
    const page = await browser.newPage();
    await page.setViewport({ width: 1600, height: 900 });
    const problems = [];
    page.on('console', (m) => { if (m.type() === 'error') problems.push(`console: ${m.text()}`); });
    page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
    await page.goto(`${base}/dev/game-mock.html?phase=PREP&render=fallback`, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await page.waitForSelector('.shopbar__cards .scard', { timeout: 15000 });
    await sleep(400);
    const before = await cards(page);
    const n = before.length;
    assert.ok(n >= 4 && !before[0].sold, `the mock's shop has ${n} operator cards, the first one for sale`);

    // the upgrade's new slot: a null at the end of the operator slots; one more slot bought
    await page.evaluate(() => globalThis.__MOCK__.mutate((S) => {
      const slots = S.priv.shop.slots;
      const chess = slots.filter((s) => !s || s.kind !== 'item');
      const item = slots.filter((s) => s && s.kind === 'item');
      chess[0] = { ...chess[0], sold: true };
      S.priv.shop.slots = [...chess, null, ...item];
    }));
    await sleep(300);
    const after = await cards(page);
    assert.equal(after.length, n + 1);
    const empty = after.filter((c) => c.empty);
    assert.equal(empty.length, 1, 'one empty frame');
    assert.equal(empty[0].text, '', 'no SOLD OUT, no 已招募 on it');
    assert.match(empty[0].title, /空栏位/);
    assert.ok(empty[0].sold, 'it carries the inert frame class every `:not(.scard--sold)` rule skips (no hover lift, not a buyable card)');
    assert.equal(after[0].empty, false);
    assert.match(after[0].text, /已招募/, 'a bought slot still says so');
    assert.equal(after.filter((c) => !c.sold).length, before.filter((c) => !c.sold).length - 1, 'the rest are real cards');
    assert.equal(after[after.length - 1].empty, true, 'the new slot is the last operator slot');

    // a tap on the empty frame opens nothing
    await page.evaluate(() => document.querySelector('.shopbar__cards .scard--empty').click());
    await sleep(250);
    assert.equal(await page.$('.dpanel'), null);

    // a refresh fills it: the mock rolls every slot
    await page.evaluate(() => [...document.querySelectorAll('.toolbtn')].find((b) => /刷新/.test(b.textContent))?.click());
    await page.waitForFunction(() => document.querySelectorAll('.shopbar__cards .scard--empty').length === 0, { timeout: 5000 });
    assert.equal((await cards(page)).length, n + 1);
    assert.deepEqual(problems, []);
    await page.close();
  });

  test('the upgrade itself: tapping the level card twice opens the fifth slot empty, the cards shown stay', async () => {
    const page = await browser.newPage();
    await page.setViewport({ width: 1600, height: 900 });
    const problems = [];
    page.on('console', (m) => { if (m.type() === 'error') problems.push(`console: ${m.text()}`); });
    page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
    await page.goto(`${base}/dev/game-mock.html?phase=PREP&render=fallback`, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await page.waitForSelector('.shopbar__cards .scard', { timeout: 15000 });
    // level 3 with its four operator slots, funds for the upgrade (the mock answers like the server: level 4 has five)
    await page.evaluate(() => globalThis.__MOCK__.mutate((S) => {
      const shop = S.priv.shop;
      const chess = shop.slots.filter((s) => s && s.kind === 'chess' && !s.sold).slice(0, 4);
      shop.level = 3; shop.upgradePrice = 11; S.priv.funds = 50;
      shop.slots = [...chess, shop.slots.find((s) => s && s.kind === 'item')];
    }));
    await sleep(300);
    const before = await cards(page);
    assert.equal(before.length, 4);
    assert.ok(before.every((c) => !c.sold), 'four real cards');
    await page.click('.lvcard');                      // two taps: select, confirm
    await sleep(200);
    await page.click('.lvcard');
    await page.waitForFunction(() => document.querySelectorAll('.shopbar__cards .scard--empty').length === 1, { timeout: 5000 });
    const after = await cards(page);
    assert.equal(after.length, 5);
    assert.deepEqual(after.map((c) => c.empty), [false, false, false, false, true]);
    assert.deepEqual(after.slice(0, 4).map((c) => c.text), before.map((c) => c.text), 'the cards shown stay as they were');
    assert.ok(after.slice(0, 4).every((c) => !/已招募/.test(c.text)));
    assert.deepEqual(problems, []);
    await page.close();
  });

  test('the regulation shop keeps upstream-sized cards and readable stock on short landscape screens (#30)', async () => {
    const page = await browser.newPage();
    try {
      await page.setViewport({ width: 800, height: 360, isMobile: true, hasTouch: true });
      await page.goto(`${base}/dev/game-mock.html?shot=1&phase=PREP&render=fallback&version=regulation`, { waitUntil: 'domcontentloaded' });
      const card = '.shopbar--reg .shopbar__cards .scard:not(.scard--sold)';
      await page.waitForSelector(card);
      assert.ok(await page.$('.shopbar--reg.stock-above'), 'stock defaults to above the cards');
      await page.evaluate(async () => {
        const { settingsStore } = await import('/js/ui/settings.js');
        settingsStore.set({ shopStockAbove: false });
      });
      await page.waitForSelector('.shopbar--reg:not(.stock-above)');
      const showStock = show => page.evaluate(show => globalThis.__MOCK__.mutate(state => {
        const shop = state.priv.shop;
        const operators = shop.slots.filter(slot => slot?.kind === 'chess' && !slot.sold).slice(0, 3);
        shop.slots = [...operators.map(slot => ({ ...slot, remaining: show ? 12 : undefined })), shop.slots.find(slot => slot?.kind === 'item')];
      }), show);
      const sizes = () => page.evaluate(async card => {
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        const size = selector => {
          const { width, height } = document.querySelector(selector).getBoundingClientRect();
          return [Math.round(width), Math.round(height)];
        };
        return {
          card: size(card),
          level: size('.shopbar--reg .lvcard'),
          levelPrice: size('.shopbar--reg .lvcard__price'),
          refresh: size('.shopbar--reg .toolbtn--amber'),
          freeze: size('.shopbar--reg .toolbtn--ice'),
          ready: size('.readybtn'),
          tile: size('.ff-tile'),
          viewportScale: visualViewport.scale,
        };
      }, card);

      await showStock(false);
      await page.waitForFunction(() => document.querySelectorAll('.shopbar__cards .scard').length === 3 && !document.querySelector('.scard__stock'));
      const baseline = await sizes();
      await checkStarClearance(page);
      // Upstream renders three 1.55rem-wide cards at about 71 CSS px after fitting at this viewport.
      assert.ok(baseline.card[0] >= 68 && baseline.card[0] <= 74, `card width: ${baseline.card[0]}`);
      await showStock(true);
      await page.waitForSelector('.scard__stock');
      assert.deepEqual(await sizes(), baseline);
      assert.ok(await page.$eval('.scard__stock', stock => {
        const label = stock.querySelector('.scard__stock-label');
        const bottom = stock.getBoundingClientRect().bottom;
        return bottom <= innerHeight && bottom >= innerHeight - 10 && label.scrollWidth <= label.clientWidth;
      }), 'the compact stock label fits at the bottom of the viewport');

      await page.$eval('.funds__collapse', button => button.click());
      await page.waitForSelector('.shopbar-tab__btn');
      await page.$eval('.shopbar-tab__btn', button => button.click());
      await page.waitForSelector('.scard__stock');
      assert.deepEqual((await sizes()).card, baseline.card);
      await page.evaluate(async () => {
        const { settingsStore } = await import('/js/ui/settings.js');
        settingsStore.set({ shopStockAbove: true });
        globalThis.__MOCK__.mutate(state => {
          const item = state.priv.shop.slots.find(slot => slot?.kind === 'item');
          item.remaining = 3;
        });
      });
      await page.waitForSelector('.stock-above .scard--item [data-stock="3"]');
      assert.ok(await page.$eval('.stock-above .scard--item [data-stock="3"]', badge =>
        badge.getBoundingClientRect().bottom < badge.closest('.scard').getBoundingClientRect().top));
      assert.deepEqual(await sizes(), baseline);
    } finally {
      await page.close();
    }
  });
});
