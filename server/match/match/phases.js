// server/match/match/phases.js — Match methods: the round flow up to the prep — INFO_CHECK, the strategy draft
// (BAND_DRAFT: parallel fixed-pool groups, a BAND_TURN_SECONDS countdown per group turn, group-local 队友已选,
// the highlighted strategy on a timeout and skips),
// BATTLE_CHECK and ROUND_START (the round's enemies — a normal wave or the boss pairing — planned before the players'
// round start).
// Installed on Match.prototype by server/match/Match.js (a method container: never instantiated; `this` is the match).

import { PHASE, ERR, RANDOM_BAND_ID } from '../../../shared/constants.js';
import { msg } from '../../../shared/i18n.js';
import { buildNormalWave, buildBossWave } from '../waves.js';
import { waveSource } from '../enemyPicks.js';
import { bossPairSalt, pairPlayers } from '../finalAssault.js';
import { createRng, deriveSeed } from '../../sim/rng.js';
import { OK, fail, DELAYS, BAND_TURN_SECONDS } from './common.js';
import { createPoolGroups, bannedChessForBonds } from '../pool.js';
import { botPickBondGroup } from '../botBondGroups.js';
import { LEGACY_BOT } from '../botStrategyContract.js';
import { diySlot, diySlotIds } from '../../../shared/diy.js';
import { botPickDiy, checkDiyBring, defaultDiyBring } from '../../../shared/diyBring.js';

/** Single-pool diagnostics and old fixtures keep their readable/writable first-group fields. */
export function installDraftFacade(stage, fields) {
  for (const field of fields) Object.defineProperty(stage, field, {
    enumerable: true,
    get() { return this.groups[0]?.[field]; },
    set(value) { if (this.groups[0]) this.groups[0][field] = value; },
  });
  return stage;
}

export class MatchPhases {
  /** A stage identity must not consume the chess/equipment uid stream. */
  nextDraftId(kind) { return `${kind}:${this.battlePrefix}:${this.round}:${++this.draftSeq}`; }

  // Active manual pickers precede AI, autoplay and disconnected seats. Only pending turns are reordered.
  manualDraftPicker(ps) { return !!ps && ps.alive && !ps.left && ps.connected && !ps.botControlled; }

  /** The fixed pool membership persists; only the living, present seats have a turn in this stage. */
  makeDraftGroups({ shuffle = true, includeDeparted = false } = {}) {
    return this.draftGroups.map(({ id, playerIds }) => {
      const order = playerIds.filter((pid) => {
        const ps = this.players.get(pid);
        return ps && (includeDeparted || ps.alive && !ps.left);
      });
      if (shuffle) {
        if (!this.isSolo) this.rngDraft.shuffle(order);
        this.prioritizeDraftOrder(order, 0, true);
      }
      return { id, playerIds: playerIds.slice(), order, idx: 0, picks: {}, untimed: this.soloUntimed,
        turnDeadline: 0, turnSeconds: 0, timer: null, token: 0, done: !order.length };
    });
  }

  draftGroup(playerId = null) {
    const groups = this.draft?.groups || [];
    return playerId == null ? groups[0] || null : groups.find((g) => g.playerIds.includes(playerId)) || null;
  }

  /** Optional request metadata prevents a stale stage or a read-only other-group page being submitted. */
  draftTargetError(stage, group, { draftId, groupId } = {}) {
    if (draftId != null && draftId !== stage.id) return fail(ERR.WRONG_PHASE);
    if (!group || (groupId != null && groupId !== group.id)) return fail(ERR.BAD_TARGET);
    return null;
  }

  clearDraftGroupTimer(group) {
    this.cancel(group.timer);
    group.timer = null;
    group.turnDeadline = 0;
    group.turnSeconds = 0;
    group.token++;
    if (this._testDraftHolds) this._testDraftHolds.delete(String(group.id ?? ''));
  }

  syncDraftDeadline(stage) {
    // A shared public frame cannot have one current-turn countdown for multiple parallel groups.
    this.deadline = stage.groups.length === 1 ? stage.groups[0].turnDeadline || 0 : 0;
  }

  /** Stable partition after one shuffle, preserving the random order within each priority group. */
  prioritizeDraftOrder(order, from = 0, initial = false) {
    const single = this.draftGroups.length === 1;
    if (single && (!initial || !this.aiPicksLast)) return false;
    const pending = order.slice(from);
    const manual = [];
    const automatic = [];
    for (const pid of pending) {
      const picker = this.players.get(pid);
      (single ? !picker?.isBot : this.manualDraftPicker(picker) ? true : false) ? manual.push(pid) : automatic.push(pid);
    }
    const next = [...manual, ...automatic];
    if (next.every((pid, i) => pid === pending[i])) return false;
    order.splice(from, pending.length, ...next);
    return true;
  }

  refreshDraftPriority(playerId = null) {
    if (this.emergencyFrozen) return;
    const d = this.phase === PHASE.BAND_DRAFT ? this.draft : this.phase === PHASE.SP_DRAFT ? this.sp : null;
    if (!d) return;
    for (const g of d.groups) {
      if (g.done || (playerId != null && !g.playerIds.includes(playerId))) continue;
      const turn = g.order[g.idx];
      if (!this.prioritizeDraftOrder(g.order, g.idx)) continue;
      if (turn === g.order[g.idx]) { this.markPublic(); continue; }
      if (this.phase === PHASE.BAND_DRAFT) this.startDraftTurn(g);
      else this.startSpTurn(g);
    }
  }

  chooseDiy(ps, tier, charIds, revision) {
    if (tier !== 5 && tier !== 6) return fail(ERR.BAD_TARGET);
    return this.applyDiyChoices(ps, { [tier]: charIds }, revision, false);
  }

  /** Apply every edited tier together; invalid input or a stock build failure leaves the whole selection intact. */
  applyDiyChoices(ps, choices, revision, allowFewer = true) {
    if (this.phase !== PHASE.INFO_CHECK || this.setupVote || this.gd.diyBringLimits) return fail(ERR.WRONG_PHASE);
    if (!ps || ps.isBot || ps.left || !ps.connected) return fail(ERR.NOT_IN_ROOM);
    if (revision !== this.setupRevision) return fail(ERR.BAD_TARGET);
    if (!choices || typeof choices !== 'object' || Array.isArray(choices)) return fail(ERR.BAD_TARGET);
    const entries = Object.entries(choices);
    if (!entries.length || entries.length > 2 || entries.some(([tier]) => tier !== '5' && tier !== '6')) return fail(ERR.BAD_TARGET);
    const candidate = Object.create(ps);
    const off = new Set([...this.disabledBonds, ...this.staticInactiveBonds]);
    let prepared;
    try {
      for (const [tier, charIds] of entries) if (!candidate.chooseDiy(Number(tier), charIds, allowFewer).ok) return fail(ERR.BAD_TARGET);
      if (candidate.resolveDiy(off)) prepared = candidate.buildDiyStock(off);
    } catch (e) { this.reportError('diy choice preparation', e); return fail(ERR.INTERNAL); }
    ps.diyChoice = candidate.diyChoice;
    if (prepared) {
      ps.diy = candidate.diy; ps._diyRecords = candidate._diyRecords; ps.gd = candidate.gd;
      ps.diyStock = prepared.stock; ps.diyBanned = prepared.banned;
      ps.invalidateDeployMap();
    }
    if (this._infoAdvanceTimer) {
      this.cancel(this._infoAdvanceTimer); this._infoAdvanceTimer = null;
      this.setDeadline(this.soloUntimed ? 0 : this.gd.timer('infoCheck'), () => this.enterBandDraft());
    }
    ps.infoReady = false;
    this.markPublic(); this.markPrivate(ps);
    return OK;
  }

  enterInfoCheck() {
    this._bondPreset = false;
    this.phase = PHASE.INFO_CHECK;
    for (const ps of this.order) if (ps.botControlled) {
      this.pickBotBondGroup(ps);
      ps.infoReady = true;
    }
    // 规程 solo: the official 1/3 确认本局信息 opens with the first group already activated; the player may switch until
    // 准备就绪 (the owner's recording of 2026-11-30, 0:04 – 0:36: left group lit at once, right, left again)
    this.preselectBondGroup();
    // solo: no time limit (the player confirms); co-op: the official 25 s guard
    this.setDeadline(this.soloUntimed ? 0 : this.gd.timer('infoCheck'), () => this.enterBandDraft());
    this.markPublic();
    for (const ps of this.order) this.markPrivate(ps);
    this.flush(true);
    this.maybeEndInfo();
  }

  /**
   * An AI seat's pick (at INFO_CHECK's start, or a seat handed to the AI — 托管 — during it): the group of its plan's or
   * strategy's core. The briefing's own default (preselectBondGroup) is provisional: a seat taken over before its player
   * switched groups chooses as if nothing were chosen yet (both groups open, so its plan can see either group's cores);
   * a player's own switch stays.
   */
  pickBotBondGroup(ps) {
    const choice = this.bondChoice;
    if (!choice || this.phase !== PHASE.INFO_CHECK || this.setupVote) return;
    if (choice.picked !== null && !this._bondPreset) return;
    if (choice.picked !== null) this.applyBondGroup(null);
    this.pickBondGroup(ps, botPickBondGroup(this, ps), this.setupRevision);
  }

  /** Whether solo 规程's core group is unsettled or can still be switched (INFO_CHECK): no copies may leave the pool. */
  bondChoiceOpen() {
    return !!this.bondChoice && (this.bondChoice.picked === null || this.phase === PHASE.INFO_CHECK);
  }

  /** The official default: group 1 lit when the briefing opens (an AI seat's own pick, made first, stays).
   * `_bondPreset` (the match's own, not in m.public) marks it provisional until a player picks. */
  preselectBondGroup() {
    if (this.phase === PHASE.INFO_CHECK && !this.setupVote && this.bondChoice?.picked === null) {
      this.applyBondGroup(0);
      this._bondPreset = true;
    }
  }

  /**
   * g.bondGroup: activate one of solo 规程's two core groups — again and again while INFO_CHECK runs, until this player
   * confirms (准备就绪; the official switch, recording of 2026-11-30). Picking the active group again changes nothing.
   */
  pickBondGroup(ps, idx, revision) {
    if (this.phase !== PHASE.INFO_CHECK || this.setupVote || !this.bondChoice) return fail(ERR.WRONG_PHASE);
    if (ps.left || !this.players.has(ps.playerId)) return fail(ERR.NOT_IN_ROOM);
    if (revision !== this.setupRevision || !Number.isInteger(idx) || idx < 0 || idx > 1) return fail(ERR.BAD_TARGET);
    // a confirmed briefing keeps its group
    if (ps.infoReady && this.bondChoice.picked !== null) return fail(ERR.WRONG_PHASE);
    this.applyBondGroup(idx);
    this._bondPreset = false;
    return OK;
  }

  /**
   * Make group `idx` the active one: the other group's bonds join the drawn set (on a switch, the group left before
   * leaves it), and the banned chess, the pool and every player's provisional 自选 stock are rebuilt from that set.
   * `null` takes the choice back to none (both groups open, the match's opening state; pickBotBondGroup only).
   * No RNG or stock is consumed (bannedChessForBonds, createPoolGroups, buildDiyStock), so a switch leaves the match where a
   * first pick of the same group would.
   */
  applyBondGroup(idx) {
    const choice = this.bondChoice;
    if (choice.picked === idx) return;
    // INFO_CHECK has no shop roll or opening grants. Rebuild its provisional stock before the strategy draft.
    const left = choice.picked === null ? [] : choice.groups[1 - choice.picked];
    const base = this.disabledBonds.filter((b) => !left.includes(b));
    const drawn = [...base, ...(idx === null ? [] : choice.groups[1 - idx])].sort();
    const banned = bannedChessForBonds(this.gd, drawn, this.staticInactiveBonds);
    const groups = createPoolGroups(this.gd, this.order, { banned, independent: this.independentPools });
    const off = new Set([...drawn, ...this.staticInactiveBonds]);
    const stocks = this.order.map(p => p.buildDiyStock(off));
    this.disabledBonds = drawn;
    this.bannedChess = banned;
    this.poolGroups = groups;
    this.draftGroups = this.independentPools ? createPoolGroups(this.gd, this.order, { banned }) : groups;
    this.playerPools = new Map(groups.flatMap((group) => group.playerIds.map((id) => [id, group.pool])));
    this.pool = groups[0].pool;
    this.bondChoice.picked = idx;
    for (const [i, p] of this.order.entries()) {
      p.diyStock = stocks[i].stock;
      p.diyBanned = stocks[i].banned;
      this.markPrivate(p);
    }
    this.markPublic();
  }

  maybeEndInfo() {
    if (this.emergencyFrozen) return;
    if (this.phase !== PHASE.INFO_CHECK || this.setupVote || this._infoAdvanceTimer) return;
    if (this.order.every((p) => p.isBot || p.left || p.infoReady)) {
      this.setDeadline(0);
      this._infoAdvanceTimer = this.later(0, () => {
        this._infoAdvanceTimer = null;
        if (this.phase === PHASE.INFO_CHECK && !this.setupVote) this.enterBandDraft();
      });
    }
  }

  /**
   * Every fixed pool group drafts in parallel with a BAND_TURN_SECONDS clock per turn. The group view publishes its
   * own turnDeadline; single-group matches also retain m.public.deadline. No separate step cap. AI seats pick at once. A
   * turn that runs out takes the strategy the player has highlighted (g.bandFocus) while it is free, else the default
   * (timeoutBand). Solo, and any single-human match (soloUntimed): untimed. Solo also keeps seat order and has no skip.
   */
  enterBandDraft() {
    if (this.phase !== PHASE.INFO_CHECK) return;
    // the briefing opens on the first group (preselectBondGroup); kept here for a choice settled nowhere else
    if (this.bondChoice?.picked === null) this.applyBondGroup(0);
    this.phase = PHASE.BAND_DRAFT;
    const skips = this.isSolo ? 0 : this.gd.bandDraft.skipsPerPlayer;
    const untimed = this.soloUntimed;
    const groups = this.makeDraftGroups({ includeDeparted: true });
    for (const group of groups) {
      if (group.playerIds.every(pid => this.players.get(pid)?.left || !this.players.get(pid)?.alive)) group.order = [];
    }
    for (const g of groups) g.skipsLeft = Object.fromEntries(g.order.map((pid) => [pid, skips]));
    this.draft = installDraftFacade({
      id: this.nextDraftId('band'), groups, picks: {}, untimed,
      /** playerId → the strategy highlighted in the draft screen (g.bandFocus) */
      focus: new Map(),
    }, ['order', 'idx', 'skipsLeft', 'turnDeadline']);
    this.setDeadline(0);
    for (const g of groups) this.startDraftTurn(g);
    this.markPublic();
  }

  draftTurn(playerId = null) {
    const g = this.draftGroup(playerId);
    return g && !g.done ? g.order[g.idx] ?? null : null;
  }

  /** Real ms of one strategy-draft turn (BAND_TURN_SECONDS × timerScale). */
  bandTurnMs() { return this.scaled(BAND_TURN_SECONDS * 1000); }

  startDraftTurn(group = this.draftGroup()) {
    const d = this.draft;
    if (this.phase !== PHASE.BAND_DRAFT || !d || !group) return;
    const g = group;
    this.clearDraftGroupTimer(g);
    if (this.test) this.setDeadline(0);
    // loop-cap: idx walks g.order once
    while (g.idx < g.order.length) {
      const ps = this.players.get(g.order[g.idx]);
      if (ps && !d.picks[ps.playerId]) break;
      g.idx++;
    }
    this.prioritizeDraftOrder(g.order, g.idx);
    g.done = g.idx >= g.order.length;
    if (g.done) {
      this.syncDraftDeadline(d);
      this.markPublic();
      if (d.groups.every((x) => x.done) && !d.finishPending) {
        d.finishPending = true;
        this.later(0, () => {
          if (this.draft === d && this.phase === PHASE.BAND_DRAFT && d.groups.every((x) => x.done)) this.finishBandDraft(false);
        });
      }
      return;
    }
    const token = g.token;
    g.turnSeconds = g.untimed ? 0 : this.bandTurnMs() / 1000;
    if (!g.untimed) {
      const ms = this.bandTurnMs();
      g.turnDeadline = this.sched.gameNow() + ms;
      const expire = () => {
        if (this.phase !== PHASE.BAND_DRAFT || this.draft !== d || token !== g.token) return;
        const pid = this.draftTurn(g.playerIds[0]);
        if (pid) this._applyBand(this.players.get(pid), this.timeoutBand(pid));
      };
      // A single-group test match can hold the turn through setDeadline (g.test timers off).
      // Parallel groups each get a `_testDraftHolds` slot while timers are off (armDraftTurnTimer).
      this.armDraftTurnTimer(g, ms, expire, { singleGroupHold: this.test && d.groups.length === 1 });
    }
    this.syncDraftDeadline(d);
    const cur = this.players.get(g.order[g.idx]);
    if (cur && (cur.botControlled || !cur.alive || cur.left)) this.scheduleBandBot(g);
    this.markPublic();
  }

  /** An AI seat's (or an AI 托管 seat's) turn: it picks at once (user playtest #4 item 4 — nobody waits on the AI). */
  scheduleBandBot(group = this.draftGroup()) {
    const d = this.draft;
    const g = group;
    if (!d || !g || g.done) return;
    const token = g.token;
    this.later(0, () => {
      if (this.phase !== PHASE.BAND_DRAFT || this.draft !== d || token !== g.token) return;
      const ps = this.players.get(g.order[g.idx]);
      if (!ps) return;
      const departed = !this.isSolo && (!ps.alive || ps.left);
      if (!ps.botControlled && !departed) return;
      // A departed seat uses the team's deterministic pick, independently of its former AI policy.
      const bot = departed ? LEGACY_BOT : this.bot;
      if (!departed && ps.isBot && ps.botBand && this.gd.bandAllowed(ps.botBand) && !this.bandTaken(ps.botBand, ps.playerId)) {
        this._applyBand(ps, ps.botBand, { dedupe: true });
        return;
      }
      if (!departed && ps.isBot && ps.botBand) this.toast(this.players.get(this.hostId), 'warn', msg('AI 队友 {name} 的预设策略不可用，已自动改选', { name: ps.name }));
      const fallback = () => {
      // a strategy a teammate already took is not selectable (队友已选): the bot re-draws, else the first free one
      let id = bot.pickBand(this, ps);
      for (let k = 0; k < 8 && this.bandTaken(id, ps.playerId); k++) id = bot.pickBand(this, ps);
      if (this.bandTaken(id, ps.playerId)) id = this.gd.bandIds().find((b) => !this.bandTaken(b, ps.playerId)) || id;
      this._applyBand(ps, id, { dedupe: true });
      };
      if (bot.decide?.(this, ps, { kind: 'band', valid: () => this.phase === PHASE.BAND_DRAFT && this.draft === d && token === g.token, complete: () => this.draft !== d || token !== g.token || !!d.picks[ps.playerId], fallback })) return;
      fallback();
    });
  }

  /**
   * Whether `bandId` was already picked by another player in this fixed pool group. Cross-group repeats are legal.
   * Research 09 §5 / DESIGN §14 corrections:
   * the strategy draft marks a teammate's pick as 队友已选 and it cannot be chosen again (co-op). The automatic
   * assignments — a turn that runs out and a departing seat — obey the same rule: see timeoutBand / defaultBand.
   */
  bandTaken(bandId, playerId) {
    if (this.allowDuplicateBands) return false;
    const picks = this.draft?.groups.length === 1 ? this.draft.picks : this.draftGroup(playerId)?.picks || {};
    for (const [pid, id] of Object.entries(picks)) if (pid !== playerId && id === bandId) return true;
    return false;
  }

  /**
   * The strategy an automatic assignment gives `playerId` (a departing seat; a timed-out turn without a usable
   * highlight, timeoutBand): the official default 「华法琳」 (bandDraft.timeoutBandId) while no teammate holds it, else the
   * first strategy of the mode (sortId order, gd.bandIds) that nobody else in this group picked — never a duplicate (队友已选; the
   * client shows the same choice: public/js/screens/bandDraft.js timeoutBand). Solo drafts have no teammates, so it is
   * always the default.
   * @param {string} playerId
   */
  defaultBand(playerId) {
    const def = this.gd.bandDraft.timeoutBandId;
    if (this.gd.bandAllowed(def) && !this.bandTaken(def, playerId)) return def;
    return this.gd.bandIds().find((b) => !this.bandTaken(b, playerId)) || def;
  }

  /**
   * What a turn that runs out assigns (user playtest #4 item 4): the strategy the player has highlighted in the draft
   * screen (g.bandFocus — the detail pane's band, the one 确认选择 would take) while it is allowed and no teammate holds
   * it, else defaultBand.
   * @param {string} playerId
   */
  timeoutBand(playerId) {
    const saved = this.draft && this.draft.focus instanceof Map ? this.draft.focus.get(playerId) : null;
    const f = saved === 'band_random' && !this.gd.band(saved) ? RANDOM_BAND_ID : saved;
    if (f === RANDOM_BAND_ID) return f;
    if (typeof f === 'string' && this.gd.bandAllowed(f) && !this.bandTaken(f, playerId)) return f;
    return this.defaultBand(playerId);
  }

  /**
   * g.bandFocus { bandId? }: the strategy the player highlights in the draft screen (any time before its pick; also
   * while waiting for its turn). A missing / null bandId clears it. Only a timed-out turn reads it (timeoutBand).
   */
  bandFocus(ps, bandId, opts = {}) {
    // Older classic clients used this id for the extension's random choice. Never alias an official strategy.
    if (bandId === 'band_random' && !this.gd.band(bandId)) bandId = RANDOM_BAND_ID;
    if (this.phase !== PHASE.BAND_DRAFT || !this.draft) return fail(ERR.WRONG_PHASE);
    const d = this.draft;
    const targetError = this.draftTargetError(d, this.draftGroup(ps.playerId), opts);
    if (targetError) return targetError;
    if (!ps.alive || ps.left) return fail(ERR.ELIMINATED);
    if (d.picks[ps.playerId]) return fail(ERR.ALREADY);
    if (!(d.focus instanceof Map)) d.focus = new Map();
    if (bandId == null) { d.focus.delete(ps.playerId); return OK; }
    if (typeof bandId !== 'string' || (bandId !== RANDOM_BAND_ID && !this.gd.bandAllowed(bandId))) return fail(ERR.BAD_TARGET);
    d.focus.set(ps.playerId, bandId);
    return OK;
  }

  pickBand(ps, bandId, opts = {}) {
    if (bandId === 'band_random' && !this.gd.band(bandId)) bandId = RANDOM_BAND_ID;
    if (this.phase !== PHASE.BAND_DRAFT || !this.draft) return fail(ERR.WRONG_PHASE);
    const targetError = this.draftTargetError(this.draft, this.draftGroup(ps.playerId), opts);
    if (targetError) return targetError;
    if (!ps.alive || ps.left) return fail(ERR.ELIMINATED);
    if (this.draft.picks[ps.playerId]) return fail(ERR.ALREADY);
    if (this.draftTurn(ps.playerId) !== ps.playerId) return fail(ERR.NOT_YOUR_TURN);
    const random = bandId === RANDOM_BAND_ID;
    if (typeof bandId !== 'string' || (!random && !this.gd.bandAllowed(bandId))) return fail(ERR.BAD_TARGET);
    if (!random && this.bandTaken(bandId, ps.playerId)) return fail(ERR.BAD_TARGET, '队友已选'); // i18n-ignore: developer detail (players see ERR_TEXT)
    if (random && !this.gd.bandIds().some(candidate => !this.bandTaken(candidate, ps.playerId))) return fail(ERR.BAD_TARGET);
    this._applyBand(ps, bandId);
    return OK;
  }

  _applyBand(ps, bandId, { dedupe = false } = {}) {
    if (bandId === 'band_random' && !this.gd.band(bandId)) bandId = RANDOM_BAND_ID;
    const d = this.draft;
    const g = ps && this.draftGroup(ps.playerId);
    if (!d || !g || !ps || d.picks[ps.playerId]) return;
    const randomBonus = bandId === RANDOM_BAND_ID;
    let id = randomBonus ? this.rngDraft.pick(this.gd.bandIds().filter(candidate => !this.bandTaken(candidate, ps.playerId)))
      : this.gd.bandAllowed(bandId) ? bandId : this.defaultBand(ps.playerId);
    if (!id) id = this.defaultBand(ps.playerId);
    if (dedupe && this.bandTaken(id, ps.playerId)) id = this.gd.bandIds().find((b) => !this.bandTaken(b, ps.playerId)) || id;
    d.picks[ps.playerId] = id;
    g.picks[ps.playerId] = id;
    ps.bandId = id;
    if (ps.alive && !ps.left) {
      ps.lp = this.gd.startLp(id) + (randomBonus ? 1 : 0);
      if (randomBonus) ps.funds += 1;
    }
    this.markPrivate(ps);
    this.markPublic();
    this.startDraftTurn(g);
  }

  skipBand(ps, opts = {}) {
    if (this.phase !== PHASE.BAND_DRAFT || !this.draft) return fail(ERR.WRONG_PHASE);
    const d = this.draft;
    const g = this.draftGroup(ps.playerId);
    const targetError = this.draftTargetError(d, g, opts);
    if (targetError) return targetError;
    if (this.isSolo) return fail(ERR.WRONG_PHASE, 'no skip in solo');
    if (!ps.alive || ps.left) return fail(ERR.ELIMINATED);
    if (d.picks[ps.playerId]) return fail(ERR.ALREADY);
    if (this.draftTurn(ps.playerId) !== ps.playerId) return fail(ERR.NOT_YOUR_TURN);
    if (!(g.skipsLeft[ps.playerId] > 0)) return fail(ERR.ALREADY, 'no skip left');
    if (d.groups.length === 1) {
      if (g.order.length - g.idx <= 1) return fail(ERR.BAD_TARGET, 'nobody to pass to');
      g.skipsLeft[ps.playerId]--;
      g.order.splice(g.idx, 1);
      let at = g.order.length;
      if (this.aiPicksLast) {
        for (let j = g.order.length - 1; j >= g.idx; j--) {
          if (!this.players.get(g.order[j])?.isBot) { at = j + 1; break; }
        }
      }
      g.order.splice(at, 0, ps.playerId);
      this.startDraftTurn(g);
      return OK;
    }
    if (!g.order.slice(g.idx + 1).some((pid) => !d.picks[pid] && this.manualDraftPicker(this.players.get(pid)))) {
      return fail(ERR.BAD_TARGET, 'no manual teammate to pass to');
    }
    g.skipsLeft[ps.playerId]--;
    g.order.splice(g.idx, 1);
    g.order.push(ps.playerId);
    this.prioritizeDraftOrder(g.order, g.idx);
    this.startDraftTurn(g);
    return OK;
  }

  finishBandDraft(timeout) {
    if (this.phase !== PHASE.BAND_DRAFT) return;
    for (const g of this.draft.groups) this.clearDraftGroupTimer(g);
    for (const ps of this.order) {
      if (!this.draft.picks[ps.playerId]) {
        // One after another in seat order, so each default sees earlier assignments within its group.
        const id = this.defaultBand(ps.playerId);
        this.draft.picks[ps.playerId] = id;
        this.draftGroup(ps.playerId).picks[ps.playerId] = id;
        ps.bandId = id;
        if (ps.alive && !ps.left) ps.lp = this.gd.startLp(id);
      }
      this.markPrivate(ps);
    }
    void timeout;
    if (this.gd.diyBringLimits) this.enterCustomCheck();
    else this.enterBattleCheck();
  }

  _diyOff() { return new Set([...this.disabledBonds, ...this.staticInactiveBonds]); }

  /** Bond-excluded slot ids of this player's current roster (the cards 选择自编 greys out). */
  _diyBannedSlots(ps) {
    const off = this._diyOff();
    const banned = [];
    for (const slotId of Object.keys(ps?.diy || {})) {
      const rec = ps._diyRecords.get(slotId);
      if (rec && this.gd.bondsExclude(rec, off)) banned.push(slotId);
    }
    return banned;
  }

  /**
   * The bring for a controlled seat: a bot's ranked picks, or the first legal slots for a player who enabled autoplay
   * [ASSUMED]. An empty bot roster is synthesized first. A live human who does not confirm brings nothing.
   * @param {any} ps
   * @returns {string[]}
   */
  _diyChoice(ps) {
    const limits = this.gd.diyBringLimits;
    const off = this._diyOff();
    if (ps.isBot && Object.keys(ps.diy || {}).length === 0) ps.synthesizeBotRoster(off, limits);
    const data = this.gd.raw;
    const tierOf = (id) => diySlot(id, data)?.tier ?? null;
    const order = diySlotIds(data);
    const ctx = { roster: ps.diy || {}, banned: this._diyBannedSlots(ps), limits, tierOf };
    if (ps.isBot) {
      return botPickDiy(order, {
        ...ctx,
        rank: (id) => {
          const rec = ps._diyRecords.get(id);
          const bonds = Array.isArray(rec?.bonds) ? rec.bonds : [];
          return { count: bonds.filter((b) => !off.has(b)).length, charId: ps.diy[id]?.charId || '' };
        },
      });
    }
    return defaultDiyBring(order, ctx);
  }

  _applyDiyBring(ps, slots) {
    if (!ps || ps.diyBring != null) return;
    ps.diyBring = Object.freeze([...slots]);
    const built = ps.buildDiyStock(this._diyOff());
    ps.diyStock = built.stock;
    ps.diyBanned = built.banned;
    this.markPrivate(ps);
  }

  /**
   * 选择自编. Bot-controlled seats confirm immediately.
   * [ASSUMED] Solo and a lone human are untimed, like the other decision steps. Co-op with two or more humans uses
   * the enter-step seconds (30 on 规程).
   */
  enterCustomCheck() {
    if (!this.gd.diyBringLimits) { this.enterBattleCheck(); return; }
    this.phase = PHASE.CUSTOM_CHECK;
    for (const ps of this.order) {
      if (ps.botControlled) this._applyDiyBring(ps, this._diyChoice(ps));
    }
    this.setDeadline(this.soloUntimed ? 0 : this.gd.customCheckSeconds(), () => this.finishCustomCheck(true));
    this.markPublic();
    for (const ps of this.order) this.markPrivate(ps);
    this.flush(true);
    this.maybeEndCustom();
  }

  /**
   * g.diyBring { slots }: confirm the slots this match brings. Any illegal slot refuses the whole list.
   * An empty list is 禁用自选.
   * @param {any} ps
   * @param {string[]} slots
   */
  confirmDiyBring(ps, slots) {
    if (this.phase !== PHASE.CUSTOM_CHECK || !this.gd.diyBringLimits) return fail(ERR.WRONG_PHASE);
    if (!ps || ps.left || ps.spectator || !this.players.has(ps.playerId)) return fail(ERR.NOT_IN_ROOM);
    if (ps.diyBring != null) return fail(ERR.ALREADY);
    const data = this.gd.raw;
    const res = checkDiyBring(slots, {
      roster: ps.diy || {},
      banned: this._diyBannedSlots(ps),
      limits: this.gd.diyBringLimits,
      tierOf: (id) => diySlot(id, data)?.tier ?? null,
    });
    if (!res.ok) return fail(res.error === 'BAD_MSG' ? ERR.BAD_MSG : ERR.BAD_TARGET, res.detail);
    this._applyDiyBring(ps, res.slots);
    this.markPublic();
    this.maybeEndCustom();
    return OK;
  }

  maybeEndCustom() {
    if (this.phase !== PHASE.CUSTOM_CHECK || this._diyAdvanceTimer) return;
    if (!this.order.every((p) => p.diyBring != null || p.left)) return;
    this.setDeadline(0);
    this._diyAdvanceTimer = this.later(0, () => {
      this._diyAdvanceTimer = null;
      if (this.phase === PHASE.CUSTOM_CHECK) this.finishCustomCheck(false);
    });
  }

  finishCustomCheck(timeout) {
    if (this.phase !== PHASE.CUSTOM_CHECK) return;
    this.cancel(this._diyAdvanceTimer);
    this._diyAdvanceTimer = null;
    void timeout;
    for (const ps of this.order) {
      if (ps.diyBring == null) this._applyDiyBring(ps, ps.botControlled ? this._diyChoice(ps) : []);
    }
    this.enterBattleCheck();
  }

  enterBattleCheck() {
    this.phase = PHASE.BATTLE_CHECK;
    this.setDeadline(this.gd.timer('battleCheck'), () => this.afterBattleCheck(), { silent: this.soloUntimed });
    this.markPublic();
  }

  /**
   * BATTLE_CHECK is over: R1 is about to begin. A plugin window declared at `battleCheck` for this round opens here —
   * "before the round begins", the host's own step first (docs/PLUGINS.md §10b) — and holds R1 back until it closes; a
   * content set without a window continues exactly as before (`openOfferWindow` returns before it touches anything).
   */
  afterBattleCheck() {
    this.startRound(1);
  }

  startRound(r, afterStart = null) {
    // Every round, including boss rounds. [ASSUMED] Expire nonblocking windows at the next round.
    for (const w of this.offerWin) this._closeOffer(w);
    this.offersDispose(); // A test-console round jump must discard the older continuation too.
    const step = () => { this._startRoundAfterOffers(r); afterStart?.(); };
    if (this.openOfferWindow('battleCheck', r) !== 'open') { step(); return; }
    this._offerResume = step;
  }

  _startRoundAfterOffers(r) {
    this.phase = PHASE.ROUND_START;
    this.round = r;
    this.fields = [];
    this.watchers.clear();
    this.unitePlan = null;
    this.uniteResultView = null;
    this.sp = null;
    this.wave = null;
    this.bossWaves = null;
    const alive = this.alivePlayers();
    // the round's enemies (shared composition, generated now so the prep preview is exact). Planned BEFORE the players'
    // round start: its recompute() checks the board on the field the player deploys on this round (deployFieldOf reads
    // the boss pairing), so R14 → R15 never re-checks a boss-field board against the normal field (user playtest #5
    // item 7). rngWaves is used only here, so the order leaves every random stream unchanged.
    const isBoss = r === this.gd.bossRound || r === this.gd.hiddenRound;
    if (isBoss) {
      this._planBossWaves();
    } else {
      // waveSource: the match's schedule with the local console's overrides (enemyPicks.js)
      this.wave = buildNormalWave(this.gd, this.rngWaves, waveSource(this), r);
    }
    for (const ps of alive) ps.startRound(r);
    for (const ps of alive) this.dispatch(ps, 'onRoundStart', { round: r });
    // an eliminated player's pending 信标 gift still goes to its teammate (effects flagged afterElimination; GitHub #86)
    for (const ps of this.order) {
      if (ps.alive) continue;
      try { this.dispatcher.dispatchEliminated(ps, 'onRoundStart', { round: r }); } catch (e) { this.reportError('dispatch onRoundStart (eliminated)', e); }
    }
    for (const ps of alive) ps.recompute();
    this.setDeadline(DELAYS.ROUND_START / 1000, () => this.afterRoundStart(), { silent: this.soloUntimed });
    this.markPublic();
    // eliminated humans and spectator seats scout the board of the player they follow through the round's prep, not
    // their own empty board (community report of 2026-10-06, item 56; MatchWatch._followScout)
    for (const ps of this._viewers()) this._followScout(ps);
  }

  /** Stable per-match pairs and their templates, generated before the prep preview / board validation. */
  _planBossWaves() {
    const r = this.round;
    const bossId = r === this.gd.hiddenRound && r !== this.gd.bossRound ? this.hiddenBossId : this.bossId;
    // Pairing uses an independent seeded draw, consuming no shop, wave, draft or battle randomness.
    const previous = this.bossPairsRound === r || r === this.gd.bossRound ? this.bossPairs : null;
    const groups = pairPlayers(this.alivePlayers(), createRng(deriveSeed(this.seed, bossPairSalt(this.gd, r))), previous);
    this.bossPairs = groups.map(g => g.map(p => p.playerId));
    this.bossPairsRound = r;
    this.bossWaves = groups.map((g) => ({
      players: g.map((p) => p.playerId),
      wave: buildBossWave(this.gd, this.rngWaves, waveSource(this), r, { bossId, solo: this.isSolo || g.length === 1 }),
    }));
  }

  afterRoundStart() {
    if (this.gd.spRounds().includes(this.round)) this.enterSpDraft();
    else this.beforePrepOffers();
  }

  beforePrepOffers() {
    // The official round start and its draw/draft finish first; only entering prep waits.
    this.sp = null;
    const step = () => this.enterPrep();
    if (this.openOfferWindow('prep', this.round) !== 'open') { step(); return; }
    this._offerResume = step;
  }
}
