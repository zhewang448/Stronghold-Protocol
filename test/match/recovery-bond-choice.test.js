import { test } from 'node:test';
import assert from 'node:assert/strict';
import { serialize, deserialize } from 'node:v8';
import { getVersionData } from '../../server/data.js';
import { recoveryPayload, restoreMatch } from '../../server/recovery.js';
import { restoreBondChoice } from '../../server/match/restoreBondChoice.js';
import { makeCtx } from '../../server/match/effectsMeta.js';
import { ERR } from '../../shared/constants.js';
import { makeMatch, DATA } from './harness.js';

const player = 'p_0';
const versions = ['act3autochess@V3_1', 'act3autochess@V3_1_1'];
function game(t, data, modeId, seats) {
  const h = makeMatch({ data, mode: 'solo', modeId, seats, seed: 29 });
  t.after(() => h.m.dispose());
  return h;
}

function checkpoint(h, picked = 0, rerolls = 0) {
  const { m } = h.start();
  for (let i = 0; i < rerolls; i++) assert.deepEqual(m.requestSetupReroll(player, i), { ok: true });
  if (m.bondChoice) assert.deepEqual(m.handle(player, { t: 'g.bondGroup', idx: picked, setupRevision: rerolls }), { ok: true });
  assert.deepEqual(m.handle(player, { t: 'g.infoReady', setupRevision: rerolls }), { ok: true });
  h.toPrep(1, { band: 'band_fund' });
  return deserialize(serialize(recoveryPayload(m, m.prepSnapshots.get(1))));
}

function trade(h) {
  const { m } = h, ps = h.ps(player);
  const slot = ps.shop.slots.findIndex(s => s?.kind === 'chess');
  assert.ok(slot >= 0);
  const card = ps.shop.slots[slot], id = card.id;
  const funds = ps.funds, price = ps.priceOf(card), left = ps.pool.left(id), buys = ps.stats.buys;
  assert.deepEqual(m.handle(player, { t: 'g.buy', slot }), { ok: true });
  assert.equal(card.sold, true);
  assert.equal(ps.stats.buys, buys + 1);
  assert.equal(ps.funds, funds - price);
  assert.equal(ps.pool.left(id), left - 1);
  assert.ok(ps.hand.some(p => p?.id === id));

  const [reward, gift] = [...ps.pool.entries.keys()].filter(key => key !== id && ps.pool.left(key) > 0);
  assert.ok(ps.pushRewardOffer('test', { ids: [reward] }));
  assert.deepEqual(m.handle(player, { t: 'g.reward', idx: 0 }), { ok: true });
  assert.ok(makeCtx(m, ps, { key: 'test' }, 'onRoundStart', {}).grantChess(gift));
  assert.ok(ps.hand.some(p => p?.id === reward));
  assert.ok(ps.hand.some(p => p?.id === gift));
  assert.equal(ps.stats.buys, buys + 1);
  h.invariants();
  return { funds: ps.funds, buys: ps.stats.buys, hand: ps.hand.map(p => p?.id), stock: ps.pool.entries };
}

for (const version of versions) {
  const data = getVersionData(version);
  for (const modeId of ['mode_single_funny', 'mode_single_1', 'mode_single_12']) {
    test(`${version} ${modeId}: both bond choices survive PREP recovery, including rerolls, purchases, rewards and grants`, t => {
      for (const picked of [0, 1]) for (const rerolls of [0, 2]) {
        const original = game(t, data, modeId);
        const record = checkpoint(original, picked, rerolls);
        const restored = game(t, data, modeId, record.seats);
        assert.deepEqual(record.fixed.bondChoice, original.m.bondChoice);
        restoreMatch(restored.m, record);
        restored.m.onReconnect(player);
        assert.equal(restored.m.bondChoiceOpen(), false);
        assert.equal(restored.m.setupRevision, rerolls);
        assert.equal(restored.m.bondChoice.picked, picked);
        assert.deepEqual(restored.m.publicView().bondChoice, original.m.publicView().bondChoice);
        assert.deepEqual(restored.m.disabledBonds, original.m.disabledBonds);
        assert.deepEqual(restored.m.pool.banned, original.m.pool.banned);
        assert.deepEqual(trade(restored), trade(original));
      }
    });
  }
}

test('covenant has no bond choice and retains its original PREP transactions', t => {
  const original = game(t, DATA);
  const record = checkpoint(original);
  const restored = game(t, DATA, undefined, record.seats);
  delete record.fixed.bondChoice;
  restoreMatch(restored.m, record);
  restored.m.onReconnect(player);
  assert.equal(restored.m.bondChoice, null);
  assert.deepEqual(trade(restored), trade(original));
});

test('legacy records need one unique choice from the original draw, including custom bond weights', t => {
  const data = getVersionData(versions[1]);
  for (const empty of [false, true]) {
    const bonds = structuredClone(data.bonds);
    for (const bond of Object.values(bonds)) if (empty && bond.isCore) bond.weight = 0;
    bonds.yanShip.weight = 0;
    const h = game(t, { ...data, bonds }, 'mode_single_12');
    const { fixed } = checkpoint(h, 1, 2);
    const before = h.m.rngSetup.state();
    assert.deepEqual(restoreBondChoice(h.m, fixed), h.m.bondChoice);
    delete fixed.bondChoice;
    if (empty) assert.throws(() => restoreBondChoice(h.m, fixed), /无法唯一确定/);
    else assert.deepEqual(restoreBondChoice(h.m, fixed), h.m.bondChoice);
    assert.equal(h.m.rngSetup.state(), before);
  }
});

test('damaged choices, stale draws and incompatible bans fail before PREP', t => {
  const data = getVersionData(versions[1]);
  const record = checkpoint(game(t, data, 'mode_single_12'), 1, 1);
  const { m } = game(t, data, 'mode_single_12', record.seats);
  for (const damage of [
    f => { f.bondChoice = null; },
    f => { f.bondChoice.picked = null; },
    f => { f.bondChoice.picked = 0; },
    f => f.bondChoice.groups[0].reverse(),
    f => f.disabledBonds.pop(),
    f => f.staticInactiveBonds.push('invalid'),
    f => f.bannedChess.push('invalid'),
    f => { f.setupRevision = 0; },
  ]) {
    const fixed = structuredClone(record.fixed);
    damage(fixed);
    assert.throws(() => restoreMatch(m, { ...record, fixed }), /盟约|分组/);
    assert.equal(m.phase, 'LOBBY');
    assert.equal(m.prepSnapshots.size, 0);
  }
});

test('an open bond choice or refused gain never spends funds, changes stock or consumes the slot or reward', t => {
  const h = game(t, getVersionData(versions[1]), 'mode_single_1');
  checkpoint(h);
  const { m } = h, ps = h.ps(player);
  const slot = ps.shop.slots.findIndex(s => s?.kind === 'chess');
  const id = ps.shop.slots[slot].id;
  const offer = ps.pushRewardOffer('test', { ids: [id] });
  offer.slots[0].price = 1;
  const state = () => structuredClone({
    funds: ps.funds, stats: ps.stats, round: ps.round, economy: ps.economy, hand: ps.hand,
    stock: ps.pool.left(id), slots: ps.shop.slots, offers: ps.offers,
  });
  const before = state();
  for (const reason of ['open', 'refused']) {
    m.bondChoice.picked = reason === 'open' ? null : 0;
    if (reason === 'refused') ps.stow = () => null;
    assert.deepEqual(m.handle(player, { t: 'g.buy', slot }), { error: ERR.BAD_TARGET });
    assert.deepEqual(m.handle(player, { t: 'g.reward', idx: 0 }), { error: ERR.BAD_TARGET });
    assert.deepEqual(state(), before);
  }
});
