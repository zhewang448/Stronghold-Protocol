import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Lobby } from '../server/lobby.js';
import { SessionRegistry } from '../server/net.js';
import { getData, getVersionData } from '../server/data.js';
import { DEFAULT_VERSION, VERSIONS } from '../shared/versions.js';
import { isCardChess } from '../shared/cardRoster.js';

const root = getData();
const first = 'act1autochess';
const versionContent = version => ({ version, vanilla: true, cs: 'a'.repeat(64), plugins: [] });
function fixture(t) {
  const registry = new SessionRegistry();
  const versions = { defaultId: DEFAULT_VERSION, isEnabled: () => true, available: () => true, offered: () => ['NORMAL'],
    content: versionContent, data: getVersionData };
  const lobby = new Lobby({ registry, versions, content: versionContent(DEFAULT_VERSION) });
  t.after(() => lobby.shutdown());
  const frames = [];
  const user = name => {
    const session = registry.create(name);
    session.connected = true;
    session.ws = { readyState: 1, bufferedAmount: 0, send: bytes => frames.push(JSON.parse(bytes)), terminate() {} };
    return session;
  };
  const host = user('Host'), guest = user('Guest');
  assert.ok(lobby.create(host, { mode: 'coop', version: DEFAULT_VERSION, difficulty: 'NORMAL' }).ok);
  const room = lobby.roomOf(host);
  const join = () => assert.ok(lobby.join(guest, { code: room.code }).ok);
  join();
  const seat = () => frames.findLast(frame => frame.t === 'room.state').seats.find(s => s?.playerId === guest.playerId);
  const reconnect = () => {
    room.seatOf(guest.playerId).connected = false;
    frames.length = 0;
    lobby.onHello(guest, { resumed: true, repeat: false });
  };
  const rejoin = () => {
    lobby.removeMember(room, guest.playerId);
    join();
  };
  return { lobby, guest, room, seat, reconnect, rejoin };
}

test('official cards, DIY-only cards and extended seat posters survive version changes, reconnects and rejoins', t => {
  const { lobby, guest, room, seat, reconnect, rejoin } = fixture(t);
  const visible = new Set(Object.values(root.chess).filter(isCardChess).map(c => c.charId));
  const diy = root.backups.diy.ownedPool.find(id => !visible.has(id));
  const poster = Object.values(root['seat-art'].chars).find(c => !lobby.officialCardIds().has(c.charId) && c.choices.some(s => s.id));
  assert.ok(diy && poster);
  for (const [charId, skinId] of [['char_494_vendla', ''], [diy, ''], [poster.charId, poster.choices.find(s => s.id).id]]) {
    assert.ok(lobby.card(guest, { charId, skinId }).ok);
    const check = () => {
      assert.equal(seat().card, charId);
      assert.equal(seat().cardSkin, skinId || null);
      assert.equal(guest.card, charId);
      assert.equal(guest.cardSkin, skinId);
    };
    for (const { id } of VERSIONS) {
      assert.ok(lobby.applyVersion(room, id, 'test').ok);
      check();
    }
    reconnect(); check();
    rejoin(); check();
  }
});

test('changing content clears an unavailable plugin card or just its unavailable skin, preserving the session preference', t => {
  const { lobby, guest, room, seat, reconnect, rejoin } = fixture(t);
  const extra = 'char_x_card_guest', official = 'char_494_vendla', skinId = 'plugin-outfit';
  const pluginData = { ...root, chess: { ...root.chess, guest: { charId: extra } },
    'seat-art': { chars: Object.fromEntries([extra, official].map(id => [id, { choices: [{ id: skinId }] }])) } };
  const content = { cs: 'b'.repeat(64), vanilla: false, plugins: [] };
  lobby.plugins = { dataOf: () => pluginData };
  for (const charId of [extra, official]) {
    lobby.applyVersion(room, DEFAULT_VERSION, 'test', content);
    assert.ok(lobby.card(guest, { charId, skinId }).ok);
    assert.equal(seat().cardSkin, skinId);
    lobby.applyVersion(room, first, 'test');
    const check = () => {
      assert.equal(seat().card ?? null, charId === extra ? null : official);
      assert.equal(seat().cardSkin ?? null, null);
      assert.equal(guest.card, charId);
      assert.equal(guest.cardSkin, skinId);
    };
    check(); reconnect(); check(); rejoin(); check();
  }
});
