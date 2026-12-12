import { REPLAY_KIND, REPLAY_VERSION } from '../../public/js/battle/replayStore.js';

function sampleSpec(overrides = {}) {
  return {
    stageId: 'act1autochess_m01',
    round: 2,
    kind: 'normal',
    seed: 12345,
    players: [
      { playerId: 'p_0', name: '博士甲', seat: 0, bandId: 'band_amiya' },
      { playerId: 'p_1', name: '博士乙', seat: 1, bandId: 'band_sarkazb' },
    ],
    ...overrides,
  };
}

export function sampleReplay(overrides = {}) {
  return {
    kind: REPLAY_KIND,
    v: REPLAY_VERSION,
    id: 'rep_test_1',
    appVersion: '0.4.2',
    version: 'act2autochess',
    cs: null,
    mode: 'coop',
    difficulty: 'NORMAL',
    stageId: 'act1autochess_m01',
    roundsPassed: 2,
    victory: true,
    recordedAt: 1_700_000_000_000,
    selfId: 'p_0',
    players: [
      { playerId: 'p_0', name: '博士甲', seat: 0, bandId: 'band_amiya', isBot: false },
      { playerId: 'p_1', name: '博士乙', seat: 1, bandId: 'band_sarkazb', isBot: false },
    ],
    battles: [
      {
        battleId: 'b_2',
        fieldId: 'f_2',
        round: 2,
        kind: 'normal',
        speed: 2,
        players: [
          { playerId: 'p_0', name: '博士甲', seat: 0, bandId: 'band_amiya', isBot: false },
          { playerId: 'p_1', name: '博士乙', seat: 1, bandId: 'band_sarkazb', isBot: false },
        ],
        spec: sampleSpec(),
        inputs: [{ tick: 30, t: 'pool', hp: 50000, acked: 1200 }],
        expected: { leaked: 0, killed: 12, bossDamage: null, duration: 25.5 },
      },
    ],
    ...overrides,
  };
}
