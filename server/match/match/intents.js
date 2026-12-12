// server/match/match/intents.js — Match methods: the g.* / b.* intent router (_handle: the prep intents go to
// PlayerState, the drafts, watching, the pause and the battle reports to the match), emotes, AI 托管 (setAutoplay,
// kickBot) and g.unitStats (the stats the board's units start their next battle with: a preview battle, started, read
// and dropped).
// Installed on Match.prototype by server/match/Match.js (a method container: never instantiated; `this` is the match).

import { unitStatsEntry } from '../../../shared/protocol.js';
import { PHASE, ERR, EMOTE_IDS, EMOTE_COOLDOWN_MS, EMOTE_BARRAGE_COUNT_MAX, PING_KINDS, PING_COOLDOWN_MS, GEO } from '../../../shared/constants.js';
import { deriveSeed } from '../../sim/rng.js';
import { bossLayerGainsEnabled } from '../finalAssault.js';
import { OK, fail } from './common.js';
import { onHumanEmote } from '../botEmotes.js';
import { takeBarrageBudget } from '../barrage.js';
import { getEmoteBarrage, getEmoteBarrageRate } from '../hostSettings.js';

export class MatchIntents {
  _handle(ps, msg) {
    switch (msg.t) {
      case 'g.infoReady':
        if (this.phase !== PHASE.INFO_CHECK) return fail(ERR.WRONG_PHASE);
        if (this.setupVote) return fail(ERR.WRONG_PHASE, 'setup reroll vote in progress');
        if ((msg.setupRevision ?? 0) !== this.setupRevision) return fail(ERR.BAD_TARGET, 'setup changed; confirm the current revision');
        if (!ps.infoReady) { ps.infoReady = true; this.markPublic(); this.maybeEndInfo(); }
        return OK;
      case 'g.bondGroup': return this.pickBondGroup(ps, msg.idx, msg.setupRevision);
      case 'g.rerollVote': return this.voteSetupReroll(ps, msg.voteId, msg.agree);
      case 'g.diyChoose': return this.chooseDiy(ps, msg.tier, msg.charIds, msg.setupRevision);
      case 'g.diyApply': return this.applyDiyChoices(ps, msg.choices, msg.setupRevision);
      case 'g.band': return this.pickBand(ps, msg.bandId, msg);
      case 'g.bandSkip': return this.skipBand(ps, msg);
      case 'g.diyBring': return this.confirmDiyBring(ps, msg.slots);
      // the strategy highlighted in the draft screen (what a timed-out turn takes, timeoutBand)
      case 'g.bandFocus': return this.bandFocus(ps, msg.bandId ?? null, msg);
      case 'g.buy': return ps.buy(msg.slot);
      case 'g.command': return ps.useCommand(msg.effectId, msg.target);
      case 'g.commandChoice': return ps.pickCommand(msg.choiceId, msg.idx);
      case 'g.refresh': return ps.refresh();
      case 'g.freeze': return ps.freeze();
      case 'g.levelUp': return ps.levelUp();
      case 'g.sell': return ps.sell(msg.uid);
      // dir: the deploy wheel's facing (DESIGN §3; absent ⇒ PlayerState reads to.dir, then RIGHT)
      case 'g.move': return ps.move(msg.uid, msg.to, msg.dir);
      case 'g.equip': return ps.equip(msg.itemUid, msg.targetUid, msg.replaceUid ?? null);
      case 'g.art': return ps.useArt(msg.itemUid, msg.row, msg.col, msg.dir);
      case 'g.destroy': return ps.destroy(msg.uid);
      case 'g.unequip': return ps.unequip(msg.itemUid);
      case 'g.reward': return ps.pickReward(msg.idx);
      case 'g.choice': return msg.choiceId !== undefined
        ? this.pickPersonalChoice(ps, msg.idx, msg.choiceId)
        : this.pickCard(ps, msg.idx, msg);
      // a plugin interaction window (PLUGIN API v2, docs/PLUGINS.md §10b): the window's own id, not a draft card —
      // the host applies the declared primitive, a plugin never reaches the match state itself
      case 'g.offer': return this.requestOffer(ps, msg.offerId, msg.idx, msg);
      case 'g.offerRefresh': return this.requestOfferRefresh(ps, msg.offerId, msg.idx, msg);
      case 'g.ready': return ps.setReady(!!msg.ready);
      case 'g.emote': return this.emote(ps, msg.id, msg.watch ?? null, msg.count ?? 1);
      case 'g.ping': return this.ping(ps, msg.fieldId, msg.area, msg.row, msg.col, msg.kind);
      // playerId: the player tapped (a shared field names two) — the watch preference (item 56)
      case 'g.watch': return this.watch(ps, msg.fieldId, msg.playerId ?? null);
      case 'g.autoplay': return this.setAutoplay(ps, !!msg.on);
      case 'g.pause': return this.setPause(ps, !!msg.on);
      case 'g.speedVote': {
        const vote = this.speedVoteView();
        if (!vote || msg.matchId !== `${this.roomCode}:${this.battlePrefix}` || typeof msg.on !== 'boolean'
          || !vote.eligible.includes(ps.playerId)) return fail(ERR.BAD_TARGET);
        if (msg.on !== this.speedVoters.has(ps.playerId)) {
          if (msg.on) this.speedVoters.add(ps.playerId);
          else this.speedVoters.delete(ps.playerId);
          this.markPublic();
        }
        return OK;
      }
      case 'g.uniteSkipVote': return this.voteSkipUnite(ps, msg);
      case 'g.rescue': return this.rescuePlayer(ps, msg);
      // the stats the board's units start their next battle with (the detail card in prep, user playtest #4 item 7)
      case 'g.unitStats': return this.unitStats(ps, msg.seq ?? null);
      case 'g.leave': this.onLeave(ps.playerId); return OK;
      case 'g.test': return this.applyTestCommand(ps, msg);
      case 'b.progress': return this._onProgress(ps, msg);
      case 'b.result': return this._onResult(ps, msg);
      case 'b.yield': return this._onYield(ps, msg);
      // the host's answer to a delegated bot layout rehearsal (DESIGN §14): a report, never an error — an unknown,
      // expired or foreign task is ignored (MatchRehearsal._onRehearsalResult)
      case 'b.rehearsalResult': this._onRehearsalResult(ps, msg); return OK;
      default: return fail(ERR.BAD_MSG);
    }
  }

  /**
   * g.emote { id, watch?, count? } — an ordinary 交流 emote, or a 表情弹幕 pulse. A pulse (`watch` names the board the
   * pictures fall on, `count` the clicks its client pulse merged) is relayed to every screen; each screen expands it
   * itself. No life gate (usable whenever another player's board is on screen), and the host's per-second cap is
   * applied here (server/match/barrage.js) — over the cap the pulse is truncated, or dropped when nothing is left.
   * During 联防 everyone watches the shared field, so the broadcast carries `all` and every screen plays the falls.
   * With the console switch off a pulse is a silent no-op (the client does not show the controls at all).
   */
  emote(ps, id, watch = null, count = 1) {
    if (!EMOTE_IDS.includes(id)) return fail(ERR.BAD_MSG, 'unknown emote');
    const n = Math.max(1, Math.trunc(Number(count) || 1));
    if (n > EMOTE_BARRAGE_COUNT_MAX) return fail(ERR.BAD_MSG, 'emote count out of range');
    if (watch != null) {
      if (!getEmoteBarrage()) return OK;
      if (typeof watch !== 'string' || !watch) return fail(ERR.BAD_TARGET, 'no watch target');
      const target = this.players.get(watch);
      if (!target) return fail(ERR.BAD_TARGET, 'unknown watch target');
      const allowed = takeBarrageBudget(ps, this.sched.now(), n, getEmoteBarrageRate());
      if (allowed <= 0) return OK;
      const all = this.phase === PHASE.UNITE;
      this.broadcast({ t: 'm.emote', playerId: ps.playerId, id, watch, count: allowed, ...(all ? { all: true } : {}) });
      return OK;
    }
    const now = this.sched.now();
    if (now - ps.lastEmoteAt < EMOTE_COOLDOWN_MS) return fail(ERR.RATE);
    ps.lastEmoteAt = now;
    this.broadcast({ t: 'm.emote', playerId: ps.playerId, id });
    // an AI teammate can react to a human's emote (enabled by default: server/match/botEmotes.js, SP_BOT_EMOTES=0 silences it)
    onHumanEmote(this, ps.playerId, id);
    return OK;
  }

  ping(ps, fieldId, area, row, col, kind) {
    if (area !== 'board' || !PING_KINDS.includes(kind) || !Number.isInteger(row) || row < 0 || row >= GEO.ROWS
      || !Number.isInteger(col) || col < 0 || col >= GEO.COLS) return fail(ERR.BAD_MSG);
    if (!this.canWatchField(ps, fieldId)) return fail(ERR.BAD_TARGET, 'field is not visible');
    const now = this.sched.now();
    if (now - ps.lastPingAt < PING_COOLDOWN_MS) return fail(ERR.RATE);
    ps.lastPingAt = now;
    this.broadcast({ t: 'm.ping', playerId: ps.playerId, name: ps.name, fieldId, area, row, col, kind });
    return OK;
  }

  setAutoplay(ps, on) {
    if (ps.autoplay === on) return OK;
    ps.autoplay = on;
    this.refreshDraftPriority(ps.playerId);
    this.refreshUniteSkipVote();
    this.markPublic();
    if (on) this.kickBot(ps);
    return OK;
  }

  /** Let the bot act for a (newly) bot-controlled seat in the current phase. */
  kickBot(ps) {
    if (this.emergencyFrozen) return;
    if (!ps.botControlled || this.ended) return;
    this.offersChanged();
    if (this.phase === PHASE.INFO_CHECK && !ps.infoReady) { this.pickBotBondGroup(ps); ps.infoReady = true; this.markPublic(); this.maybeEndInfo(); }
    else if (this.phase === PHASE.BAND_DRAFT && this.draftTurn(ps.playerId) === ps.playerId) this.scheduleBandBot(this.draftGroup(ps.playerId));
    else if (this.phase === PHASE.CUSTOM_CHECK && ps.diyBring == null) { this._applyDiyBring(ps, this._diyChoice(ps)); this.markPublic(); this.maybeEndCustom(); }
    else if (this.phase === PHASE.SP_DRAFT && this.spTurn(ps.playerId) === ps.playerId) this.scheduleSpBot(this.spGroup(ps.playerId));
    else if (this.phase === PHASE.PREP && ps.alive && !ps.ready) this.scheduleBotPrep(ps, 0);
  }

  /**
   * g.unitStats { seq? } (user playtest #4 item 7: the detail card showed fixed record stats): the stats every unit of
   * the player's board will fight with at the start of its next battle — equipment, bonds and their layers, 特质, the
   * band and 机变 effects — computed exactly by the shared sim. The player's battle input after the onBattleStart meta
   * handlers (`ev.preview: true`, no enemies — those handlers must not change the match for a preview) builds a Battle
   * of the battle's options that is started (initial deployment + battleStart hooks), read and dropped: it is never
   * stepped: deployment skills contribute their initial stats but their timers do not advance. No SP / skill timer is
   * sent, and the real battle gets fresh units. Pushed to the player as `m.unitStats { seq, round, units }`
   * (units: shared/protocol.js unitStatsEntry, board operators and summons by uid); cached per input (a build costs
   * ≈ 0.3–0.7 ms). Prep phases only (ROUND_START, 机变, PREP); a battle's live stats come from the browser's own sim.
   * @param {PlayerState} ps @param {number|null} seq echoed (the client keeps the newest answer)
   */
  unitStats(ps, seq = null) {
    if (!ps.alive) return fail(ERR.ELIMINATED);
    if (this.phase !== PHASE.ROUND_START && this.phase !== PHASE.SP_DRAFT && this.phase !== PHASE.PREP) return fail(ERR.WRONG_PHASE);
    const units = this._unitStatsOf(ps);
    this.sendTo(ps.playerId, { t: 'm.unitStats', seq: Number.isInteger(seq) ? seq : null, round: this.round, units });
    return OK;
  }

  /** The start-of-battle stats of a player's board units (see unitStats); [] when the preview battle cannot be built. */
  _unitStatsOf(ps) {
    const input = ps.battleInput({ side: 'L', colOffset: 0 });
    const ev = { input, kind: 'normal', round: this.round, preview: true };
    this.dispatch(ps, 'onBattleStart', ev);
    const players = [ev.input && typeof ev.input === 'object' ? ev.input : input];
    let key = null;
    try { key = JSON.stringify([this.round, this.stageId, this.battleContent, players]); } catch { key = null; }
    if (!this._unitStatsCache) this._unitStatsCache = new WeakMap(); // PlayerState → { key, units } (the last preview)
    const cached = this._unitStatsCache.get(ps);
    if (key && cached && cached.key === key) return cached.units;
    const units = [];
    // the flags of the battle it previews: a normal round gains IN_BATTLE layers from its start (a <战斗开始时> layer gain
    // raises bond stats at t = 0 there too); the Final Assault / Hidden Core fight without (previewed as a normal field)
    const bossRound = this.round === this.gd.bossRound || this.round === this.gd.hiddenRound;
    const b = this.newBattle({
      seed: deriveSeed(this.seed, `preview:${this.round}:${ps.seat}`), kind: 'normal', modeId: this.modeId, round: this.round,
      stageId: this.stageId, rect: { ...GEO.NORMAL_RECT }, timeLimit: 60, players, spawns: [], routes: this.wave ? this.wave.routes : [],
      sharedBoss: null, flags: { layerGainsEnabled: !bossRound || bossLayerGainsEnabled(this.gd), ...this.gd.dp }, fieldId: `n:${ps.playerId}`, recordEvents: false,
    });
    try {
      if (typeof b.start === 'function') b.start();
      for (const u of Array.isArray(b.allyUnits) ? b.allyUnits : []) {
        if (u && Number.isInteger(u.uid) && (u.kind === 'op' || u.kind === 'token')) units.push(unitStatsEntry(u, u.s));
      }
    } catch (e) { this.reportError('unitStats', e); }
    this._unitStatsCache.set(ps, { key, units });
    return units;
  }
}
