# Golden results

The round 83 adoption (2026-11-19) changes 138 of the same 1,267 scenarios across five versions. See the
[scenario list](../../docs/UPSTREAM-ROUND83-GOLDEN-MOVES.md) for each changed result, with the observed fields
and the gameplay changes affecting that family.

The 2026-11-09 migration adds `act3autochess-v3_1/`: 257 regulation scenarios; the existing four versions retain
all 1,010 results. The regulation mode resolution moves only `solo-FUNNY-1` and `solo-FUNNY-2` from the 9-round fast
mode to the 14-round level-1 mode when no modeId is given. Sources and every difference from the pinned upstream
corpus are recorded in [the migration](../../docs/UPSTREAM-REGULATION-20261109.md).

The 2026-11-15 upstream adoption intentionally moves 112 of the same 1,267 scenarios: first-period core bans,
shared economy/equipment fixes, and regulation targeting, enemies and terrain. All five corpora pass read-only
comparison with zero engine errors. [The migration](../../docs/UPSTREAM-DEV-20261115.md#黄金结果变化) explains the
changes; [the complete move list](../../docs/UPSTREAM-DEV-20261115-GOLDEN-MOVES.json) names every scenario, changed
field and before/after digest. No scenario, seed or performance threshold is removed or relaxed.

The simulation is deterministic: the same seed and inputs give the same battle and the same match, bit for bit. These
files record the exact outcome of a fixed corpus of seeded scenarios, so a change that alters gameplay — even one meant
to be a pure refactor that only reorders random draws, hook order or iteration order — fails loudly instead of slipping
through.

- `tools/golden.mjs` builds the corpus from `data/*.json` (fixed order, fixed seeds) and reduces every scenario to a
  digest. Its header documents the families and the digest fields.
- `test/golden/<family>.json` hold the digests (`roster`, `bonds`, `fields`, `matches`, `standins`, `diy`).
- `test/golden.test.js` recomputes them and compares. On a mismatch it prints the scenario, the field and old → new.

## The corpus

| family | what runs |
|---|---|
| `roster` | 49 battles: every visible chess record (normal and elite) with every selectable skill and module (DESIGN §16), 12 operators per battle on a real stage (all 11 in turn) against the round's real wave three times over, every non-leader enemy kind of `data/enemies.json` as extra spawns (half of them bounties), placeable summons on the board, every equipment item, band, battle-side 机变 card and stage map card in turn, bonds from the board |
| `bonds` | 46 battles: every bond at its activation threshold (1 layer) and at its top tier (999 layers) |
| `fields` | 22 battles: every Final Assault / Hidden Core leader on a pair and a solo template (shared pool, 200 s cap) and the 联防 field with 1 and 2 helpers on the round's stage, both halves (carried HP / SP, a knocked-out operator, two leakers' enemies) |
| `matches` | Full matches in virtual time: bot-only solo and co-op, server-run combat, boosted Hidden Core runs, partially owned human rosters and a human with no NORMAL operators (AI 托管, offline; `standIns` records the fielded stand-ins per round), and human 自选 picks with 调度中心 level 5 from the first prep (`diy` records shop draws and deployed pieces). `matchScenarios()` lists every configuration. |
| `standins` | 10 battles: every NORMAL chess record (normal and elite, 110) fielded as its 补位 stand-in (`standIn: true`: the stand-in's body, backup skill / module and kit — all 17 stand-ins, every skill a chess names for them), 12 per battle by strength band, laid out by the stand-in's position on a real stage, against the round's real wave three times over plus 8 ground enemy kinds (melee stand-ins always meet an enemy), an item each, bonds from the board |
| `diy` | battles of 自选 pieces (a DIY slot with its `diy` pick, `shared/diy.js`): every owned 6★ with an operator kit (`kits/index.js OPERATOR_KITS`) in each form of tiers 5 and 6 (normal; elite with no module and with each module) under each skill, then every prototype pick with a kit at its locked selection, normal and elite, 12 per battle against the round's real wave; a new operator kit adds its scenarios (the battle count grows with the kits) |

Battles go through the production BattleSpec path (`server/sim/spec.js`, as browsers and the server's headless fields
run them); matches construct `Match` directly with a `VirtualScheduler`. Every option is explicit, so a change to a
test-harness default never moves a digest.

What a digest ignores on purpose (it does not affect gameplay): object key order, engine unit ids (snapshot ids are
renumbered by first appearance, units are named by board uid or def id), board piece uids, the order of client events
within a tick (they are counted, not hashed) and wall-clock time. Damage / healing sums are rounded to integers and HP
to 2 decimals.

`npm test` runs the fast subset: the scenarios marked `"fast": true` in the golden files, selected by `isFast` in
`tools/golden.mjs`. `GOLDEN_FULL=1` checks everything. Use the listing commands below to inspect the current corpus
and fast subset.

## Workflow

```sh
node tools/golden.mjs --list                     # list the current corpus without running it
node tools/golden.mjs --fast --list              # list only the fast subset
GOLDEN_FULL=1 node --test test/golden.test.js   # the whole corpus (≈ 20 s with 4 worker threads)
node --test test/golden.test.js                 # the fast subset
npm run golden                                  # the same comparison from the tool (all families, a short report)
npm run golden -- --version act3autochess@V3_1_1 # all families for a specific version
npm run golden:update                           # recompute and rewrite test/golden/*.json
node tools/golden.mjs --twice                   # determinism: the corpus twice in one process, the second pass reversed
```

- **Version coverage.** With no version flag, the tool uses `act2autochess`. CI checks each registered
  version independently. See [the local commands](../../docs/CI.md) to reproduce the matrix.
- **A refactor commit must never change these files.** Run `GOLDEN_FULL=1 node --test test/golden.test.js` before
  committing it. If a digest moves, the refactor changed behaviour: find out why (the first differing value of `snaps`
  says when two runs parted, in 10-game-second steps) instead of updating the files.
- **An intended gameplay change** (a fix, new content, a data rebuild): run `npm run golden:update` and commit the
  changed files together with the change, saying in the commit message which scenarios moved and why. Until the
  official versions' M1 started, `test/versions-default-guard.test.js` (G1) also pinned the sha256 of these files and
  of the default `data/*.json` as the M0 merge check (DESIGN §35.22.2); M1 deleted it (§35.23), so these files and
  `test/golden.test.js` are the only pin again.
- **Reviewing the diff:** every scenario is a block of its own and every unit / enemy / round is one line, so a diff
  shows which scenarios moved and which values changed. A change confined to the scenarios that contain the touched
  operator, enemy or rule is expected; a change everywhere (every `rngDraws`, every `snaps`) means something global
  moved — the RNG draw order, the tick order, a shared rule.
- **Adding to the corpus** (a new family, more scenarios, a new digest field) changes the files by design: do it in a
  commit of its own, never together with a refactor.
- A new engine hook, event or chess record does not change the digests of the existing scenarios by itself — the
  hook list is frozen in the tool and the corpus is regenerated only on `golden:update` — but new data records do join
  the corpus there (the roster family enumerates `data/chess.json`).

The original stand-in / DIY seeds remain as outcome regressions even when they field no such operator. The
`coop2-NORMAL-1-unowned-roster` scenario supplies no owned NORMAL operators, so stand-in coverage does not depend on
the bot choosing one of a small set of missing operators. `coop2-NORMAL-5-coverage-diy` covers the DIY path.

Historical versions (0.3.2 M2): pass `--version <official-id>` to use the snapshot in an isolated process/worker.
The six corpora live under `<versionSlug>/`; root JSON files remain the default. Generate a historical corpus with
`node tools/golden.mjs --version act1autochess --update --twice`; the second pass reverses scenario order.
`test/versions-golden.test.js` checks corpus identity, engine errors and representative worker execution.

## 本库第 91 轮 golden 变化

按 fork 的规则重算五个玩法版本，共 1267 个场景，其中 262 个摘要或用例说明发生变化。混合了多项玩法变更的场景以整组规则为原因。

| 版本 | 场景族 | 原因 | 场景 |
|---|---|---|---|
| 第一期上半 | `bonds` | 新增官方特效事件及计数（§37.358、§37.363–§37.366、§37.371） | `bond-maniShip-high`, `bond-maniShip-low` |
| 第一期上半 | `diy` | 新增官方特效事件及计数（§37.358、§37.363–§37.366、§37.371） | `diy-025`, `diy-026`, `diy-057`, `diy-058`, `diy-059` |
| 第一期上半 | `fields` | 新增官方特效事件及计数（§37.358、§37.363–§37.366、§37.371） | `boss-boss_1-pair`, `boss-boss_3-pair`, `boss-boss_4-solo`, `hidden-boss_9-pair`, `hidden-boss_9-solo` |
| 第一期上半 | `roster` | 新增官方特效事件及计数（§37.358、§37.363–§37.366、§37.371） | `roster-006`, `roster-016`, `roster-030`, `roster-031`, `roster-039` |
| 第一期下半 | `bonds` | 新增官方特效事件及计数（§37.358、§37.363–§37.366、§37.371） | `bond-maniShip-high`, `bond-maniShip-low` |
| 第一期下半 | `diy` | 新增官方特效事件及计数（§37.358、§37.363–§37.366、§37.371） | `diy-025`, `diy-026`, `diy-057`, `diy-058`, `diy-070`, `diy-071` |
| 第一期下半 | `fields` | 新增官方特效事件及计数（§37.358、§37.363–§37.366、§37.371） | `boss-boss_1-pair`, `boss-boss_3-pair`, `boss-boss_4-solo`, `hidden-boss_9-pair`, `hidden-boss_9-solo` |
| 第一期下半 | `roster` | 新增官方特效事件及计数（§37.358、§37.363–§37.366、§37.371） | `roster-006`, `roster-016`, `roster-030`, `roster-031`, `roster-039` |
| 第二期上半 | `bonds` | 新增官方特效事件及计数（§37.358、§37.363–§37.366、§37.371） | `bond-maniShip-high`, `bond-maniShip-low` |
| 第二期上半 | `diy` | 新增官方特效事件及计数（§37.358、§37.363–§37.366、§37.371） | `diy-029`, `diy-030`, `diy-078`, `diy-079`, `diy-080`, `diy-096`, `diy-119`, `diy-120` |
| 第二期上半 | `fields` | 新增官方特效事件及计数（§37.358、§37.363–§37.366、§37.371） | `boss-boss_1-pair`, `boss-boss_3-pair`, `boss-boss_7-pair`, `hidden-boss_9-pair`, `hidden-boss_9-solo` |
| 第二期上半 | `roster` | 新增官方特效事件及计数（§37.358、§37.363–§37.366、§37.371） | `roster-007`, `roster-008`, `roster-017`, `roster-036`, `roster-037`, `roster-040` |
| 第二期上半 | `roster` | 星熊 S3 增加前方切割命中（§37.360） | `roster-041` |
| 规程·序列Ⅰ | `bonds` | 规程波次与攻速、盟约结算、技能或库存变更（§37.349–§37.362） | `bond-arcaneShip-high`, `bond-arcaneShip-low`, `bond-docShip-high`, `bond-docShip-low`, `bond-emptyShip-high`, `bond-emptyShip-low`, `bond-indomShip-high`, `bond-indomShip-low`, `bond-kazimierzShip-high`, `bond-kazimierzShip-low`, `bond-lethaniaShip-high`, `bond-lethaniaShip-low`, `bond-miraShip-high`, `bond-miraShip-low`, `bond-raidShip-high`, `bond-raidShip-low`, `bond-siracusaShip-high`, `bond-siracusaShip-low`, `bond-soloShip-high`, `bond-soloShip-low`, `bond-suntShip-high`, `bond-suntShip-low`, `bond-ursusShip-high`, `bond-ursusShip-low`, `bond-visiShip-high`, `bond-visiShip-low` |
| 规程·序列Ⅰ | `bonds` | 新增官方特效事件及计数（§37.358、§37.363–§37.366、§37.371） | `bond-maniShip-high`, `bond-victoriaShip-high` |
| 规程·序列Ⅰ | `bonds` | 规程不叠层盟约的测试说明（§37.355） | `bond-maniShip-low` |
| 规程·序列Ⅰ | `diy` | 规程波次与攻速、盟约结算、技能或库存变更（§37.349–§37.362） | `diy-001`, `diy-002`, `diy-004`, `diy-007`, `diy-008`, `diy-010`, `diy-011`, `diy-013`, `diy-014`, `diy-016`, `diy-017`, `diy-019`, `diy-020`, `diy-022`, `diy-023`, `diy-025`, `diy-026`, `diy-028`, `diy-029`, `diy-031`, `diy-032`, `diy-034`, `diy-035`, `diy-037`, `diy-038`, `diy-040`, `diy-041`, `diy-043`, `diy-044`, `diy-046`, `diy-047`, `diy-049`, `diy-050`, `diy-052`, `diy-053`, `diy-055`, `diy-058`, `diy-061`, `diy-062`, `diy-064`, `diy-065`, `diy-067`, `diy-068`, `diy-070`, `diy-071`, `diy-073`, `diy-074`, `diy-076`, `diy-077`, `diy-079`, `diy-080`, `diy-082`, `diy-083` |
| 规程·序列Ⅰ | `diy` | 规程不叠层盟约的隐藏余额和快照摘要（§37.355） | `diy-005`, `diy-056`, `diy-059` |
| 规程·序列Ⅰ | `diy` | 新增官方特效事件及计数（§37.358、§37.363–§37.366、§37.371） | `diy-027`, `diy-039`, `diy-075` |
| 规程·序列Ⅰ | `fields` | 规程波次与攻速、盟约结算、技能或库存变更（§37.349–§37.362） | `boss-boss_1-pair`, `boss-boss_11-pair`, `boss-boss_12-pair`, `boss-boss_13-pair`, `boss-boss_17-pair`, `boss-boss_2-pair`, `boss-boss_3-pair`, `boss-boss_4-pair`, `boss-boss_6-pair`, `boss-boss_7-pair`, `hidden-boss_10-pair`, `hidden-boss_14-pair`, `hidden-boss_15-pair`, `hidden-boss_16-pair`, `hidden-boss_8-pair`, `hidden-boss_9-pair`, `unite-1`, `unite-2` |
| 规程·序列Ⅰ | `fields` | 新增官方特效事件及计数（§37.358、§37.363–§37.366、§37.371） | `boss-boss_12-solo`, `boss-boss_17-solo`, `boss-boss_4-solo`, `hidden-boss_9-solo` |
| 规程·序列Ⅰ | `matches` | 规程波次与攻速、盟约结算、技能或库存变更（§37.349–§37.362） | `coop2-ABYSS-10-boosted`, `coop2-HARD-4`, `coop2-NORMAL-1-coverage-standins`, `coop2-NORMAL-1-unowned-roster`, `coop2-NORMAL-14-standins`, `coop2-NORMAL-3`, `coop2-NORMAL-5-coverage-diy`, `coop2-NORMAL-70-diy`, `coop2-NORMAL-8-serverrun`, `coop3-ABYSS-5`, `coop4-ABYSS-7`, `coop4-FUNNY-6`, `solo-FUNNY-1` |
| 规程·序列Ⅰ | `roster` | 规程波次与攻速、盟约结算、技能或库存变更（§37.349–§37.362） | `roster-001`, `roster-002`, `roster-004`, `roster-005`, `roster-007`, `roster-008`, `roster-010`, `roster-011`, `roster-013`, `roster-014`, `roster-016`, `roster-017`, `roster-019`, `roster-020`, `roster-022`, `roster-023`, `roster-025`, `roster-026`, `roster-028`, `roster-029`, `roster-031`, `roster-032`, `roster-034`, `roster-035`, `roster-037`, `roster-038`, `roster-040`, `roster-041`, `roster-043`, `roster-044`, `roster-046`, `roster-047`, `roster-049`, `roster-050`, `roster-052`, `roster-053`, `roster-055`, `roster-056`, `roster-058`, `roster-059`, `roster-061`, `roster-062` |
| 规程·序列Ⅰ | `roster` | 新增官方特效事件及计数（§37.358、§37.363–§37.366、§37.371） | `roster-006`, `roster-018`, `roster-057` |
| 规程·序列Ⅰ | `standins` | 规程波次与攻速、盟约结算、技能或库存变更（§37.349–§37.362） | `standin-02`, `standin-03`, `standin-05`, `standin-06`, `standin-08`, `standin-09`, `standin-11`, `standin-12` |
| 第二期下半 | `bonds` | 新增官方特效事件及计数（§37.358、§37.363–§37.366、§37.371） | `bond-maniShip-high`, `bond-maniShip-low` |
| 第二期下半 | `diy` | 新增官方特效事件及计数（§37.358、§37.363–§37.366、§37.371） | `diy-030`, `diy-031`, `diy-045`, `diy-046`, `diy-086`, `diy-087`, `diy-088`, `diy-107`, `diy-131`, `diy-132` |
| 第二期下半 | `fields` | 新增官方特效事件及计数（§37.358、§37.363–§37.366、§37.371） | `boss-boss_1-pair`, `boss-boss_2-solo`, `boss-boss_3-pair`, `boss-boss_4-solo`, `boss-boss_5-pair`, `boss-boss_6-solo`, `boss-boss_7-pair`, `hidden-boss_10-solo`, `hidden-boss_8-solo`, `hidden-boss_9-pair`, `hidden-boss_9-solo` |
| 第二期下半 | `roster` | 新增官方特效事件及计数（§37.358、§37.363–§37.366、§37.371） | `roster-011`, `roster-013`, `roster-018`, `roster-035`, `roster-037` |
| 第二期下半 | `roster` | 星熊 S3 增加前方切割命中（§37.360） | `roster-040` |

## 本库第 92–94 轮 golden 变化

规程 `act3autochess@V3_1` 的变化来自两处结算调整：

- `boss-boss_17-pair` 和 `boss-boss_17-solo`。矩兽停止额外生成后兽，原先由【自化】强制退场的随行敌人继续走原路线，因此击杀、漏怪及伤害统计随之变化。
- `coop4-ABYSS-7`。同盟终极的矩兽复算时没有后兽的全场伤害与扣血，AI 的最终攻势阵容和输出随之变化，首领池剩余 `7121434 → 5375808`。
- `coop4-FUNNY-6`。暴躁铁皮 S1 改用射程触发，最终记录的一席累计伤害 `1798422 → 1798387`，胜负与其他结算字段一致。

第二期下半复算与原记录一致。 [上游战斗修复](https://github.com/sganggs/Stronghold-Protocol/commit/c9631835c)

## 本库第 95–96 轮 golden 变化

按本库扩展规则重算六个版本，共 1525 个场景。第二期下半 303 场（0 条变化），第一期上半 218 场（0 条变化），第一期下半 220 场（0 条变化），第二期上半 269 场（0 条变化），第三期上半 257 场（5 条变化），第三期下半 258 场（258 条变化）。变化包含新增场景和已有场景的摘要或清单变更。

| 版本 | 场景族 | 原因 | 场景 |
|---|---|---|---|
| 第三期上半 | `roster` | 装备与技能互相触发、浊心斯卡蒂耗血、投石单位动作及相关战斗事件 | `roster-013`, `roster-014`, `roster-025`, `roster-032` |
| 第三期上半 | `matches` | 战斗结算变更及规程指令自选流程（按场景实际数据触发） | `coop3-ABYSS-5` |
| 第三期下半 | `roster` | 新版本的波次、敌人、阵容、盟约、策略和装备 | `roster-001`, `roster-002`, `roster-003`, `roster-004`, `roster-005`, `roster-006`, `roster-007`, `roster-008`, `roster-009`, `roster-010`, `roster-011`, `roster-012`, `roster-013`, `roster-014`, `roster-015`, `roster-016`, `roster-017`, `roster-018`, `roster-019`, `roster-020`, `roster-021`, `roster-022`, `roster-023`, `roster-024`, `roster-025`, `roster-026`, `roster-027`, `roster-028`, `roster-029`, `roster-030`, `roster-031`, `roster-032`, `roster-033`, `roster-034`, `roster-035`, `roster-036`, `roster-037`, `roster-038`, `roster-039`, `roster-040`, `roster-041`, `roster-042`, `roster-043`, `roster-044`, `roster-045`, `roster-046`, `roster-047`, `roster-048`, `roster-049`, `roster-050`, `roster-051`, `roster-052`, `roster-053`, `roster-054`, `roster-055`, `roster-056`, `roster-057`, `roster-058`, `roster-059`, `roster-060`, `roster-061`, `roster-062` |
| 第三期下半 | `bonds` | 新版本的波次、敌人、阵容、盟约、策略和装备 | `bond-arcaneShip-high`, `bond-arcaneShip-low`, `bond-deputShip-high`, `bond-deputShip-low`, `bond-docShip-high`, `bond-docShip-low`, `bond-egirShip-high`, `bond-egirShip-low`, `bond-emptyShip-high`, `bond-emptyShip-low`, `bond-iberiaShip-high`, `bond-iberiaShip-low`, `bond-indomShip-high`, `bond-indomShip-low`, `bond-investShip-high`, `bond-investShip-low`, `bond-kazimierzShip-high`, `bond-kazimierzShip-low`, `bond-kjeragShip-high`, `bond-kjeragShip-low`, `bond-lethaniaShip-high`, `bond-lethaniaShip-low`, `bond-maniShip-high`, `bond-maniShip-low`, `bond-miraShip-high`, `bond-miraShip-low`, `bond-preciShip-high`, `bond-preciShip-low`, `bond-raidShip-high`, `bond-raidShip-low`, `bond-sargonShip-high`, `bond-sargonShip-low`, `bond-siracusaShip-high`, `bond-siracusaShip-low`, `bond-skillfulShip-high`, `bond-skillfulShip-low`, `bond-soloShip-high`, `bond-soloShip-low`, `bond-steadShip-high`, `bond-steadShip-low`, `bond-suntShip-high`, `bond-suntShip-low`, `bond-swiftShip-high`, `bond-swiftShip-low`, `bond-ursusShip-high`, `bond-ursusShip-low`, `bond-victoriaShip-high`, `bond-victoriaShip-low`, `bond-visiShip-high`, `bond-visiShip-low`, `bond-yanShip-high`, `bond-yanShip-low` |
| 第三期下半 | `fields` | 新版本的波次、敌人、阵容、盟约、策略和装备 | `boss-boss_1-pair`, `boss-boss_1-solo`, `boss-boss_11-pair`, `boss-boss_11-solo`, `boss-boss_12-pair`, `boss-boss_12-solo`, `boss-boss_13-pair`, `boss-boss_13-solo`, `boss-boss_17-pair`, `boss-boss_17-solo`, `boss-boss_2-pair`, `boss-boss_2-solo`, `boss-boss_3-pair`, `boss-boss_3-solo`, `boss-boss_4-pair`, `boss-boss_4-solo`, `boss-boss_6-pair`, `boss-boss_6-solo`, `boss-boss_7-pair`, `boss-boss_7-solo`, `hidden-boss_10-pair`, `hidden-boss_10-solo`, `hidden-boss_14-pair`, `hidden-boss_14-solo`, `hidden-boss_15-pair`, `hidden-boss_15-solo`, `hidden-boss_16-pair`, `hidden-boss_16-solo`, `hidden-boss_8-pair`, `hidden-boss_8-solo`, `hidden-boss_9-pair`, `hidden-boss_9-solo`, `unite-1`, `unite-2` |
| 第三期下半 | `matches` | 新版本的波次、敌人、阵容、盟约、策略和装备 | `coop2-ABYSS-10-boosted`, `coop2-HARD-4`, `coop2-NORMAL-1-coverage-standins`, `coop2-NORMAL-1-unowned-roster`, `coop2-NORMAL-14-standins`, `coop2-NORMAL-3`, `coop2-NORMAL-5-coverage-diy`, `coop2-NORMAL-70-diy`, `coop2-NORMAL-8-serverrun`, `coop3-ABYSS-5`, `coop4-ABYSS-7`, `coop4-FUNNY-6`, `solo-FUNNY-1`, `solo-FUNNY-2` |
| 第三期下半 | `standins` | 新版本的波次、敌人、阵容、盟约、策略和装备 | `standin-01`, `standin-02`, `standin-03`, `standin-04`, `standin-05`, `standin-06`, `standin-07`, `standin-08`, `standin-09`, `standin-10`, `standin-11`, `standin-12` |
| 第三期下半 | `diy` | 新版本的波次、敌人、阵容、盟约、策略和装备 | `diy-001`, `diy-002`, `diy-003`, `diy-004`, `diy-005`, `diy-006`, `diy-007`, `diy-008`, `diy-009`, `diy-010`, `diy-011`, `diy-012`, `diy-013`, `diy-014`, `diy-015`, `diy-016`, `diy-017`, `diy-018`, `diy-019`, `diy-020`, `diy-021`, `diy-022`, `diy-023`, `diy-024`, `diy-025`, `diy-026`, `diy-027`, `diy-028`, `diy-029`, `diy-030`, `diy-031`, `diy-032`, `diy-033`, `diy-034`, `diy-035`, `diy-036`, `diy-037`, `diy-038`, `diy-039`, `diy-040`, `diy-041`, `diy-042`, `diy-043`, `diy-044`, `diy-045`, `diy-046`, `diy-047`, `diy-048`, `diy-049`, `diy-050`, `diy-051`, `diy-052`, `diy-053`, `diy-054`, `diy-055`, `diy-056`, `diy-057`, `diy-058`, `diy-059`, `diy-060`, `diy-061`, `diy-062`, `diy-063`, `diy-064`, `diy-065`, `diy-066`, `diy-067`, `diy-068`, `diy-069`, `diy-070`, `diy-071`, `diy-072`, `diy-073`, `diy-074`, `diy-075`, `diy-076`, `diy-077`, `diy-078`, `diy-079`, `diy-080`, `diy-081`, `diy-082`, `diy-083`, `diy-084` |

## 本库第 97–101 轮 golden 变化

按 fork 的阵容、房规与两期规程重建数据复算四个受影响版本，共 1087 场。第二期上半和下半各变化 2 场，第三期上半变化 54 场，下半变化 53 场。

| 版本 | 场景族 | 原因 | 场景 |
|---|---|---|---|
| 第二期上半 | roster | 固定阵容中的技能、模组、失重、位移与相关结算 | `roster-021`, `roster-023` |
| 第三期上半 | bonds | 固定盟约阵容受参战干员和战斗结算更新影响 | `bond-victoriaShip-low` |
| 第三期上半 | diy | 自选干员的技能及放逐结算 | `diy-045` |
| 第三期上半 | fields | 规程领袖自缚、矩兽阻挡格、亡语子体与阵容技能 | `boss-boss_1-pair`, `boss-boss_3-pair`, `hidden-boss_8-pair`, `hidden-boss_9-pair`, `boss-boss_11-pair`, `boss-boss_11-solo`, `boss-boss_13-solo`, `hidden-boss_14-pair`, `hidden-boss_16-pair`, `boss-boss_17-pair`, `boss-boss_17-solo` |
| 第三期上半 | matches | 固定种子整局中的规程策略、机器人阵容与战斗结算 | `solo-FUNNY-1`, `solo-FUNNY-2`, `coop2-NORMAL-3`, `coop4-ABYSS-7`, `coop2-ABYSS-10-boosted`, `coop2-NORMAL-14-standins`, `coop2-NORMAL-1-coverage-standins`, `coop2-NORMAL-5-coverage-diy`, `coop2-NORMAL-1-unowned-roster` |
| 第三期上半 | roster | 固定阵容中的技能、模组、失重、位移与相关结算 | `roster-001`, `roster-002`, `roster-003`, `roster-004`, `roster-005`, `roster-006`, `roster-011`, `roster-016`, `roster-019`, `roster-020`, `roster-021`, `roster-022`, `roster-023`, `roster-026`, `roster-027`, `roster-028`, `roster-030`, `roster-033`, `roster-034`, `roster-037`, `roster-039`, `roster-040`, `roster-041`, `roster-043`, `roster-048`, `roster-051`, `roster-057`, `roster-058`, `roster-059`, `roster-061` |
| 第三期上半 | standins | 补位阵容中的技能、模组与战斗结算 | `standin-10`, `standin-11` |
| 第三期下半 | bonds | 固定盟约阵容受参战干员和战斗结算更新影响 | `bond-victoriaShip-low` |
| 第三期下半 | diy | 自选干员的技能及放逐结算 | `diy-022`, `diy-039`, `diy-045` |
| 第三期下半 | fields | 规程领袖自缚、矩兽阻挡格、亡语子体与阵容技能 | `boss-boss_3-pair`, `hidden-boss_8-pair`, `hidden-boss_9-pair`, `boss-boss_11-pair`, `boss-boss_11-solo`, `hidden-boss_14-pair`, `hidden-boss_16-pair`, `boss-boss_17-pair`, `boss-boss_17-solo` |
| 第三期下半 | matches | 固定种子整局中的规程策略、机器人阵容与战斗结算 | `solo-FUNNY-1`, `solo-FUNNY-2`, `coop2-NORMAL-3`, `coop3-ABYSS-5`, `coop4-ABYSS-7`, `coop2-ABYSS-10-boosted`, `coop2-NORMAL-14-standins`, `coop2-NORMAL-1-coverage-standins`, `coop2-NORMAL-1-unowned-roster` |
| 第三期下半 | roster | 固定阵容中的技能、模组、失重、位移与相关结算 | `roster-001`, `roster-002`, `roster-003`, `roster-004`, `roster-010`, `roster-016`, `roster-018`, `roster-019`, `roster-020`, `roster-021`, `roster-024`, `roster-026`, `roster-027`, `roster-028`, `roster-030`, `roster-033`, `roster-034`, `roster-036`, `roster-039`, `roster-041`, `roster-044`, `roster-046`, `roster-048`, `roster-050`, `roster-051`, `roster-052`, `roster-054`, `roster-057`, `roster-058` |
| 第三期下半 | standins | 补位阵容中的技能、模组与战斗结算 | `standin-10`, `standin-11` |
| 第二期下半 | diy | 自选干员的技能及放逐结算 | `diy-135`, `diy-136` |

## 本库第 103 轮 golden 变化

固定种子重新计算。第二期上半的整局变化涉及纯计数盟约筛选。第三期的变化涉及乌萨斯、涡轮手套、附伤分类及经营规则。下面按文件列出发生变化的场景。

- `act2autochess-v2_1/matches.json`（2）：`solo-NORMAL-2`、`solo-HARD-9-boosted`
- `act3autochess-v3_1/bonds.json`（2）：`bond-preciShip-low`、`bond-ursusShip-low`
- `act3autochess-v3_1/fields.json`（15）：`boss-boss_1-pair`、`boss-boss_1-solo`、`boss-boss_2-pair`、`boss-boss_2-solo`、`boss-boss_3-pair`、`boss-boss_4-pair`、`boss-boss_7-pair`、`hidden-boss_8-solo`、`boss-boss_11-pair`、`boss-boss_12-solo`、`boss-boss_13-pair`、`boss-boss_13-solo`、`hidden-boss_15-pair`、`hidden-boss_16-pair`、`boss-boss_17-solo`
- `act3autochess-v3_1/matches.json`（3）：`coop4-ABYSS-7`、`coop2-NORMAL-14-standins`、`coop2-NORMAL-70-diy`
- `act3autochess-v3_1/roster.json`（12）：`roster-010`、`roster-012`、`roster-017`、`roster-019`、`roster-024`、`roster-032`、`roster-036`、`roster-039`、`roster-046`、`roster-048`、`roster-053`、`roster-061`
- `act3autochess-v3_1/standins.json`（1）：`standin-03`
- `act3autochess-v3_1_1/bonds.json`（4）：`bond-arcaneShip-high`、`bond-emptyShip-high`、`bond-sargonShip-high`、`bond-ursusShip-low`
- `act3autochess-v3_1_1/fields.json`（13）：`boss-boss_1-solo`、`boss-boss_2-solo`、`boss-boss_3-pair`、`boss-boss_4-pair`、`boss-boss_6-solo`、`boss-boss_7-pair`、`hidden-boss_8-solo`、`boss-boss_11-pair`、`boss-boss_12-solo`、`boss-boss_13-pair`、`boss-boss_13-solo`、`hidden-boss_15-pair`、`hidden-boss_16-pair`
- `act3autochess-v3_1_1/matches.json`（3）：`coop3-ABYSS-5`、`coop4-ABYSS-7`、`coop2-NORMAL-8-serverrun`
- `act3autochess-v3_1_1/roster.json`（12）：`roster-003`、`roster-010`、`roster-012`、`roster-017`、`roster-024`、`roster-032`、`roster-036`、`roster-039`、`roster-046`、`roster-053`、`roster-055`、`roster-061`
- `act3autochess-v3_1_1/standins.json`（1）：`standin-03`

## 本库第 104–110 轮 golden 变化

同步 [上游第 110 轮](https://github.com/sganggs/Stronghold-Protocol/commit/296bcc21e38ea93e803dcefe797ece1478d13ff7)，从第 103 轮基线重算六版共 1580 个场景，368 个结果发生变化，场景 ID 未增删。默认版本在同一进程中正序、倒序各计算一次，其余五版写出后分别启动新进程校验。

两库共有 1512 个同名场景，另有 68 个本库场景。对照两端同步前后的完整场景结果，原来一致的 1294 个仍全部一致，同步后有 1323 个相同。仍有 189 个原有差异分布在整局（86）、自选（43）、阵容（32）、战场（14）、补位（8）和盟约（6）。本库独有的 68 个场景均为自选。此处按同名场景比较完整结果，未逐一判定原有差异的具体原因。

主要变化来自出怪顺序、生命倍率、狂躁与复活判定（§37.482–491），规程子体、敌人光环与攻击回技力（§37.496–499），各期干员和敌人的技能、选敌和触发条件（§37.502–508），以及卫戍能力叠加、简易通讯机和魔王轨道（§37.509）。依据和各轮修订见[同步记录](../../docs/history/0.4.0.md#本库跟进上游第-104110-轮)。

| 版本 | 总场景 | 结果变动 |
| --- | ---: | ---: |
| `act1autochess` | 231 | 52 |
| `act1autochess@V1_1` | 229 | 53 |
| `act2autochess` | 303 | 31 |
| `act2autochess@V2_1` | 280 | 43 |
| `act3autochess@V3_1` | 268 | 96 |
| `act3autochess@V3_1_1` | 269 | 93 |

- `act1autochess-v1_1/bonds.json`（9）`bond-egirShip-low`、`bond-emptyShip-low`、`bond-emptyShip-high`、`bond-indomShip-high`、`bond-lateranoShip-low`、`bond-skillfulShip-low`、`bond-steadShip-high`、`bond-visiShip-low`、`bond-yanShip-high`
- `act1autochess-v1_1/diy.json`（5）`diy-020`、`diy-039`、`diy-059`、`diy-100`、`diy-103`
- `act1autochess-v1_1/fields.json`（5）`boss-boss_1-solo`、`boss-boss_3-pair`、`boss-boss_6-pair`、`hidden-boss_8-pair`、`unite-2`
- `act1autochess-v1_1/matches.json`（7）`coop2-HARD-4`、`coop4-FUNNY-6`、`coop2-NORMAL-14-standins`、`coop2-NORMAL-70-diy`、`coop2-NORMAL-1-coverage-standins`、`coop2-NORMAL-5-coverage-diy`、`coop2-NORMAL-1-unowned-roster`
- `act1autochess-v1_1/roster.json`（22）`roster-004`、`roster-005`、`roster-006`、`roster-007`、`roster-008`、`roster-009`、`roster-011`、`roster-012`、`roster-013`、`roster-017`、`roster-018`、`roster-019`、`roster-020`、`roster-021`、`roster-022`、`roster-023`、`roster-027`、`roster-029`、`roster-032`、`roster-034`、`roster-036`、`roster-037`
- `act1autochess-v1_1/standins.json`（5）`standin-02`、`standin-05`、`standin-06`、`standin-08`、`standin-11`
- `act1autochess/bonds.json`（9）`bond-egirShip-low`、`bond-emptyShip-low`、`bond-emptyShip-high`、`bond-indomShip-high`、`bond-lateranoShip-low`、`bond-skillfulShip-low`、`bond-steadShip-high`、`bond-visiShip-low`、`bond-yanShip-high`
- `act1autochess/diy.json`（4）`diy-020`、`diy-039`、`diy-100`、`diy-103`
- `act1autochess/fields.json`（5）`boss-boss_1-solo`、`boss-boss_3-pair`、`boss-boss_6-pair`、`hidden-boss_8-pair`、`unite-2`
- `act1autochess/matches.json`（8）`solo-HARD-2`、`coop2-HARD-4`、`coop4-FUNNY-6`、`solo-HARD-9-boosted`、`coop2-NORMAL-14-standins`、`coop2-NORMAL-70-diy`、`coop2-NORMAL-1-coverage-standins`、`coop2-NORMAL-5-coverage-diy`
- `act1autochess/roster.json`（21）`roster-004`、`roster-005`、`roster-006`、`roster-007`、`roster-008`、`roster-009`、`roster-011`、`roster-013`、`roster-018`、`roster-019`、`roster-020`、`roster-021`、`roster-022`、`roster-023`、`roster-027`、`roster-028`、`roster-029`、`roster-032`、`roster-034`、`roster-036`、`roster-037`
- `act1autochess/standins.json`（5）`standin-02`、`standin-05`、`standin-06`、`standin-08`、`standin-11`
- `act2autochess-v2_1/bonds.json`（6）`bond-indomShip-high`、`bond-investShip-high`、`bond-kjeragShip-low`、`bond-lateranoShip-high`、`bond-skillfulShip-high`、`bond-suntShip-high`
- `act2autochess-v2_1/diy.json`（4）`diy-046`、`diy-047`、`diy-100`、`diy-129`
- `act2autochess-v2_1/fields.json`（5）`boss-boss_1-solo`、`boss-boss_3-solo`、`boss-boss_6-pair`、`hidden-boss_8-pair`、`hidden-boss_10-pair`
- `act2autochess-v2_1/matches.json`（5）`coop2-HARD-4`、`coop2-NORMAL-14-standins`、`coop2-NORMAL-70-diy`、`coop2-NORMAL-1-coverage-standins`、`coop2-NORMAL-1-unowned-roster`
- `act2autochess-v2_1/roster.json`（23）`roster-004`、`roster-009`、`roster-010`、`roster-014`、`roster-015`、`roster-016`、`roster-017`、`roster-020`、`roster-022`、`roster-023`、`roster-024`、`roster-025`、`roster-027`、`roster-028`、`roster-029`、`roster-032`、`roster-033`、`roster-034`、`roster-035`、`roster-036`、`roster-039`、`roster-043`、`roster-044`
- `act3autochess-v3_1/bonds.json`（7）`bond-arcaneShip-low`、`bond-indomShip-high`、`bond-miraShip-high`、`bond-soloShip-high`、`bond-suntShip-high`、`bond-visiShip-high`、`bond-yanShip-high`
- `act3autochess-v3_1/diy.json`（14）`diy-004`、`diy-008`、`diy-009`、`diy-020`、`diy-031`、`diy-042`、`diy-043`、`diy-045`、`diy-063`、`diy-064`、`diy-082`、`diy-083`、`diy-089`、`diy-093`
- `act3autochess-v3_1/fields.json`（19）`boss-boss_1-pair`、`boss-boss_2-pair`、`boss-boss_2-solo`、`boss-boss_3-solo`、`boss-boss_4-solo`、`boss-boss_6-solo`、`boss-boss_7-pair`、`hidden-boss_8-pair`、`hidden-boss_9-pair`、`hidden-boss_10-pair`、`boss-boss_11-pair`、`boss-boss_12-pair`、`boss-boss_13-pair`、`hidden-boss_14-pair`、`hidden-boss_14-solo`、`hidden-boss_15-pair`、`hidden-boss_15-solo`、`hidden-boss_16-solo`、`boss-boss_17-solo`
- `act3autochess-v3_1/matches.json`（14）`solo-FUNNY-1`、`solo-FUNNY-2`、`coop2-NORMAL-3`、`coop2-HARD-4`、`coop3-ABYSS-5`、`coop4-FUNNY-6`、`coop4-ABYSS-7`、`coop2-NORMAL-8-serverrun`、`coop2-ABYSS-10-boosted`、`coop2-NORMAL-14-standins`、`coop2-NORMAL-70-diy`、`coop2-NORMAL-1-coverage-standins`、`coop2-NORMAL-5-coverage-diy`、`coop2-NORMAL-1-unowned-roster`
- `act3autochess-v3_1/roster.json`（38）`roster-001`、`roster-002`、`roster-003`、`roster-004`、`roster-005`、`roster-006`、`roster-009`、`roster-010`、`roster-015`、`roster-017`、`roster-018`、`roster-019`、`roster-020`、`roster-021`、`roster-022`、`roster-023`、`roster-024`、`roster-025`、`roster-026`、`roster-028`、`roster-029`、`roster-031`、`roster-034`、`roster-035`、`roster-037`、`roster-041`、`roster-042`、`roster-043`、`roster-044`、`roster-045`、`roster-047`、`roster-048`、`roster-049`、`roster-053`、`roster-055`、`roster-057`、`roster-060`、`roster-061`
- `act3autochess-v3_1/standins.json`（4）`standin-02`、`standin-07`、`standin-08`、`standin-11`
- `act3autochess-v3_1_1/bonds.json`（9）`bond-arcaneShip-low`、`bond-arcaneShip-high`、`bond-emptyShip-high`、`bond-indomShip-high`、`bond-skillfulShip-low`、`bond-skillfulShip-high`、`bond-suntShip-high`、`bond-visiShip-high`、`bond-yanShip-high`
- `act3autochess-v3_1_1/diy.json`（14）`diy-008`、`diy-009`、`diy-022`、`diy-031`、`diy-039`、`diy-042`、`diy-043`、`diy-063`、`diy-064`、`diy-078`、`diy-079`、`diy-083`、`diy-084`、`diy-088`
- `act3autochess-v3_1_1/fields.json`（19）`boss-boss_1-pair`、`boss-boss_1-solo`、`boss-boss_2-pair`、`boss-boss_3-solo`、`boss-boss_4-solo`、`boss-boss_6-solo`、`boss-boss_7-pair`、`hidden-boss_8-pair`、`hidden-boss_9-pair`、`hidden-boss_9-solo`、`hidden-boss_10-pair`、`boss-boss_12-pair`、`boss-boss_13-pair`、`hidden-boss_14-pair`、`hidden-boss_14-solo`、`hidden-boss_15-pair`、`hidden-boss_16-solo`、`boss-boss_17-pair`、`boss-boss_17-solo`
- `act3autochess-v3_1_1/matches.json`（13）`solo-FUNNY-1`、`coop2-NORMAL-3`、`coop2-HARD-4`、`coop3-ABYSS-5`、`coop4-FUNNY-6`、`coop4-ABYSS-7`、`coop2-NORMAL-8-serverrun`、`coop2-ABYSS-10-boosted`、`coop2-NORMAL-14-standins`、`coop2-NORMAL-70-diy`、`coop2-NORMAL-1-coverage-standins`、`coop2-NORMAL-5-coverage-diy`、`coop2-NORMAL-1-unowned-roster`
- `act3autochess-v3_1_1/roster.json`（35）`roster-001`、`roster-002`、`roster-003`、`roster-004`、`roster-005`、`roster-007`、`roster-013`、`roster-017`、`roster-018`、`roster-019`、`roster-020`、`roster-021`、`roster-022`、`roster-023`、`roster-024`、`roster-026`、`roster-027`、`roster-028`、`roster-031`、`roster-034`、`roster-035`、`roster-036`、`roster-039`、`roster-041`、`roster-042`、`roster-043`、`roster-044`、`roster-045`、`roster-047`、`roster-050`、`roster-051`、`roster-054`、`roster-056`、`roster-057`、`roster-060`
- `act3autochess-v3_1_1/standins.json`（3）`standin-06`、`standin-10`、`standin-11`
- `bonds.json`（1）`bond-indomShip-high`
- `diy.json`（8）`diy-046`、`diy-047`、`diy-049`、`diy-103`、`diy-118`、`diy-153`、`diy-154`、`diy-155`
- `fields.json`（3）`boss-boss_2-pair`、`boss-boss_3-solo`、`hidden-boss_9-solo`
- `matches.json`（9）`solo-HARD-1`、`solo-ABYSS-1`、`solo-ABYSS-2`、`coop2-HARD-4`、`coop3-ABYSS-5`、`coop4-ABYSS-7`、`coop2-NORMAL-14-standins`、`coop2-NORMAL-1-coverage-standins`、`coop2-NORMAL-1-unowned-roster`
- `roster.json`（10）`roster-006`、`roster-008`、`roster-015`、`roster-017`、`roster-018`、`roster-019`、`roster-022`、`roster-029`、`roster-033`、`roster-046`

## 领袖战共享血池归零（2026-12-12）

`act3autochess-v3_1/matches.json` 仅更新 `coop4-FUNNY-6`。第 14 回合第 1339 帧，共享血池归零，队伍生命剩余 116。以前先结算的战场会再运行第 1340 帧，黑键的驻场效果因此额外触发一次。按[领袖战规则](../../docs/design/match.md#扩展版同盟的卡池与战斗速度)在归零步结束所有战场后，`ai_1` 的精准层数从 79 变为 78，激活总层数从 186 变为 185。胜负、伤害和其余记录保持一致。仅恢复旧版胜利时的收尾时机即可复现旧摘要。

## 规程贝洛内三技能「牵绊」（2026-12-12）

两期官方表的 `skchr_demetr_3.overrideTokenKey` 均指向 `token_10065_demetr_dmtpos`。生成器补齐非默认技能的召唤物后，贝洛内移动会保留原格。独立重放仅阻止该召唤物生成即可完整复现三场旧摘要，详见 [规则记录](../../docs/history/0.4.0.md)。

- `act3autochess-v3_1/roster.json` 的 `roster-056` 在 13.50 秒首次留下牵绊，击杀 39 → 77，漏怪 39 → 1，结束从 205.43 秒清场变为 230 秒超时。
- `act3autochess-v3_1_1/roster.json` 的 `roster-055` 在 115 秒首次留下牵绊，玩家阵亡次数 3 → 4。该版 `roster-056` 在 140.17 秒首次留下牵绊，战斗时长 221.50 → 220.37 秒。

## 本库第 111 轮 golden 变化

第三期下半 `act3autochess-v3_1_1/diy.json` 的两场自选战斗包含莫菲丝。按[第 111 轮规则](../../docs/history/0.4.0.md#本库跟进上游第-111-轮)修正一技能施放、噩梦、卡尔顿召唤和致命伤结算。本库的场景编号按本库自选名单生成。

- `diy-078`（12 名莫菲丝）仍击杀 114 个敌人，清场时间从 206.47 秒变为 206.87 秒。
- `diy-079`（6 名莫菲丝和 6 名职业棋子）击杀从 17 增至 44，结束时间从 214.83 秒变为 224.87 秒。

用相同输入重跑 `diy-077` 至 `diy-080`。只把 `op-morphs.js` 换回 `296bcc21e` 即可复现两场旧摘要。换用 `2d5f166aa` 本轮涉及的模拟模块并保留本库 `overdriveView` 导出，四场均与当前摘要一致。相邻的 `diy-077`、`diy-080` 未变。

## 本库第 112 轮 golden 变化

对照[上游第 112 轮](../../docs/history/0.4.0.md#本库跟进上游第-112-轮)，用本库生成器重算第三期上半 `act3autochess-v3_1` 和下半 `act3autochess-v3_1_1`。与本库 `2ad8255b2` 相比，上半 15 场、下半 27 场发生变化。两版的场景编号分别与上游 `2d5f166aa…8772b8fc7` 的变化集合一致。前两期的四个版本没有变化。

| 规则与原因 | 第三期上半 | 第三期下半 |
| --- | --- | --- |
| §37.513 同盟终极第 7 回合起，器物所需击打次数乘以 1.2 | 无 | `roster-010`、`roster-016`、`roster-022`、`roster-034`、`roster-052`、`roster-058`、`coop3-ABYSS-5`、`coop4-ABYSS-7`、`coop2-ABYSS-10-boosted`、`diy-034`、`diy-046` |
| §37.514 畸变恶性瘤在被阻挡期间将阻挡者攻速乘以 0.2 | `roster-002`、`roster-004`、`roster-006`、`roster-008`、`roster-034`、`roster-048`、`roster-058`、`standin-10`、`standin-11`、`diy-045` | `roster-001`、`roster-005`、`roster-007`、`roster-027`、`roster-051`、`roster-055`、`solo-FUNNY-1`、`coop2-NORMAL-14-standins`、`standin-10`、`standin-11`、`diy-022`、`diy-039` |
| §37.515 三人档精准覆盖可部署在远程位的近战干员 | `bond-preciShip-high`、`coop2-NORMAL-5-coverage-diy` | `bond-preciShip-high` |
| §37.516 茧的闪避只在首次越过各档血线时刷新 | `boss-boss_12-solo`、`boss-boss_12-pair`、`solo-FUNNY-2` | `boss-boss_12-solo`、`boss-boss_12-pair`、`solo-FUNNY-2` |

42 场中，28 场的新旧摘要均与上游对应结果相同。其余 14 场在同步前已与上游不同，沿用本库实算值。例如两版 `boss-boss_12-pair` 均在 200 秒结束，上半剩余生命从 1,673,706 降至 164,493，下半从 1,718,667 降至 171,399。两版 `solo-FUNNY-2` 仍然通关。

保持本轮其他改动不变，仅在测试进程中加载 `2ad8255b2` 的 `server/sim/content/regulation-bosses.js`，上述两个场景的上下半共四份旧摘要均可完整复现。

## 塔露拉三技能连续施法（2026-12-15）

第三期两版的塔露拉是常规干员。第二次「日冕重烈」的第一波再次命中同一敌人时，旧实现只结算 15% 的伤害。修正后恢复全额伤害，同一波内重复命中仍按 15% 结算。仅替换回 `f2582f02b` 的 `op-oxi.js` 即可还原下列场景的旧结果。其余场景保持原值。

下表记录 `fields` 中首次出现伤害差异的模拟时间（秒）。上半指 `act3autochess@V3_1`，下半指 `act3autochess@V3_1_1`。

| 场景 | 上半 | 下半 |
| --- | ---: | ---: |
| `boss-boss_1-pair` | 79.83 | 75.53 |
| `boss-boss_3-solo` | 75.67 | 75.67 |
| `boss-boss_7-pair` | 75.27 | 75.67 |
| `hidden-boss_9-solo` | 73.83 | 73.80 |
| `boss-boss_12-pair` | 75.67 | 75.67 |
| `hidden-boss_14-pair` | 75.67 | 137.30 |
| `hidden-boss_16-solo` | 无变化 | 129.53 |

其中上半 `hidden-boss_9-solo` 和两版 `boss-boss_12-pair` 从限时结束时领袖仍存活，变为分别在 181.83、194.33 和 188.10 秒击败领袖。第二期下半的自选场景 `diy-152` 重算结果不变。
