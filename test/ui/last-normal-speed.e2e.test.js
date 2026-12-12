import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';

const executablePath = process.env.CHROME_PATH;

test('the final normal round shows its locked speed and submits the current Unite and rescue IDs', {
  skip: process.env.SP_E2E !== '1' || !executablePath || !existsSync(executablePath), timeout: 90000,
}, async t => {
  const { startServer } = await import('../../server/index.js');
  const srv = await startServer({ host: '127.0.0.1', port: 0, quiet: true, recovery: false, studio: false,
    assetIndex: false, workers: 0, roomWorkers: 0, matchWorkers: 0 });
  t.after(() => srv.close());
  const browser = await (await import('puppeteer-core')).default.launch({
    executablePath, headless: true, args: ['--edge-skip-compat-layer-relaunch', '--no-first-run', '--disable-background-networking', '--mute-audio'],
  });
  t.after(() => browser.close());
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.setViewport({ width: 640, height: 360, hasTouch: true });
  await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
  await page.goto(srv.url + '/dev/game-mock.html?phase=PREP&render=fallback&shot=1', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => !!globalThis.__MOCK__);
  const show = (phase, round, active = false, passed = true) => page.evaluate(async (phase, round, active, passed) => {
    const mock = globalThis.__MOCK__;
    mock.setPhase(phase);
    mock.mutate(({ pub }) => {
      pub.bossRound = 9;
      pub.round = round;
      pub.speedVote = round >= pub.bossRound ? null : { active, passed, eligible: ['p1'], voters: passed ? ['p1'] : [] };
    });
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const el = document.querySelector('.gm__effects .speed-vote');
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { tag: el.tagName, text: el.textContent, title: el.title, role: el.getAttribute('role'),
      fits: r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight && el.scrollWidth <= el.clientWidth + 1 };
  }, phase, round, active, passed);
  for (const [phase, round] of [['COMBAT', 7], ['PREP', 8]]) {
    const next = await show(phase, round);
    assert.equal(next.tag, 'BUTTON');
    assert.match(next.text, /下一战 ×2/);
    assert.match(next.title, /下一场普通战斗/);
  }
  for (const phase of ['COMBAT', 'UNITE']) {
    for (const active of [false, true]) {
      const status = await show(phase, 8, active, !active);
      assert.equal(status.role, 'status');
      assert.match(status.text, active ? /本轮 ×2/ : /本轮原速/);
      assert.match(status.text, /领袖战保持原速/);
      assert.doesNotMatch(status.text + status.title, /下一战|下一场/);
      assert.ok(status.fits, JSON.stringify(status));
    }
  }
  await page.evaluate(async () => {
    const { loadLangIndex, switchLang } = await import('/js/ui/lang.js');
    await loadLangIndex();
    await switchLang('en');
    (await import('/js/ui/settings.js')).updateSettings({ textSize: 'xl' });
  });
  const english = await show('UNITE', 8);
  assert.match(english.text, /Boss fights stay at normal speed/);
  assert.ok(english.fits, JSON.stringify(english));
  const sent = await page.evaluate(async () => {
    const mock = globalThis.__MOCK__, requests = [];
    const { net } = await import('/js/net.js');
    const request = net.request.bind(net);
    net.request = async (type, fields, ...rest) => {
      if (!['g.uniteSkipVote', 'g.rescue'].includes(type)) return request(type, fields, ...rest);
      requests.push({ type, fields });
      return {};
    };
    const paint = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    mock.mutate(({ pub }) => {
      pub.unite = { ...pub.unite, round: 1, roundsMax: 2,
        skipVote: { id: 'wave-1', eligible: ['p1'], voters: [], needed: 1, open: true, passed: false } };
    });
    await paint();
    document.querySelector('[data-testid="unite-skip-vote"]').click();
    mock.setPhase('SETTLE');
    mock.mutate(({ pub }) => {
      pub.matchId = 'mid';
      pub.round = 8;
      pub.players.find(p => p.playerId === 'p1').lp = 20;
      pub.rescue = { id: 'window-1', round: 8, eligible: ['p1'], targets: ['p3'] };
    });
    await paint();
    document.querySelector('.gm-rescue button').click();
    return requests;
  });
  assert.deepEqual(sent, [
    { type: 'g.uniteSkipVote', fields: { voteId: 'wave-1' } },
    { type: 'g.rescue', fields: { playerId: 'p3', matchId: 'mid', round: 8, windowId: 'window-1' } },
  ]);
  assert.equal(await show('FINAL_ASSAULT', 9), null);
  assert.deepEqual(errors, []);
});
