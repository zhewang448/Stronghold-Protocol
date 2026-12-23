# 扩展版开发笔记

## 1. 仓库与分支

当前版本为 `v0.4.2-extended.10`。[本版说明](RELEASE-V0.4.2-EXTENDED.10.md)列出玩家可见的变化和升级路径。
[维护入口](HANDOFF.md)记录本库跟进的上游提交。[历次发布](LOCAL-CHANGELOG.md)和[旧版笔记](https://github.com/zhewang448/Stronghold-Protocol/blob/f2582f02b1fb0ec57957e58227e9464ed0db67be/docs/LOCAL-DEV.md)保留早期方案、接口和验收记录。

`origin/main` 是[扩展版](https://github.com/zhewang448/Stronghold-Protocol)的维护分支，`upstream` 指向[原项目](https://github.com/sganggs/Stronghold-Protocol)。上游的稳定版和开发线进度可能不同。跟进前按[贡献指南](../CONTRIBUTING.md#上游跟进与扩展维护)选定目标。下面以开发线为例，在已配置两个远端的仓库运行。

```powershell
git status --short --branch
git fetch upstream
$target = git rev-parse --verify upstream/dev
git diff --stat $target HEAD
git diff $target HEAD -- server/match/match/prep.js server/match/rewind.js
```

部分改动是逐项迁入的。判断本库还差什么，要对比目标提交和 `HEAD` 的文件内容。三点比较从共同祖先开始，可能把已经迁入的改动也列出来。

## 2. 扩展入口

先从[架构](ARCHITECTURE.md)看代码分布，从[设计索引](DESIGN.md)查现行规则。下表只列扩展与上游交汇的地方。

| 改动 | 实现和容易遗漏的地方 | 回归入口 |
| --- | --- | --- |
| [多人同盟](EXPANDED-COOP.md) | `shared/playerCapacity.js`、`server/match/pool.js`。卡池归属和轮选分组分开，手动换池后检查开局重刷、回档、重启恢复和结算。 | `test/match/coop-options.test.js`、`test/recovery.test.js` |
| [公开房间](PUBLIC-ROOM-LOBBY.md)与[真人匹配](MATCHMAKING.md) | `server/lobby.js` 处理席位，`server/matchmaking.js` 组织本服队列。创建默认值、房主权限与匹配筛选要一致。 | `test/room-creation-settings.test.js`、`test/matchmaking.test.js` |
| [队友速查](design/client.md#队友速查等级与头像动作) | `public/js/ui/teamPanel.js`、`teamFlyout.js`、`teamActions.js`。实时提示出队时播放，重连和历史快照保持静音。 | `test/ui/audio-pools.test.js`、`test/ui/team-mobile-layout.e2e.test.js` |
| [心愿单](design/client.md#商店心愿单) | 普通商店、画布商店、卡池和详情共用名单。按玩家、对局和浏览器标签页隔离。 | `test/ui/tactical-tools.test.js` |
| [回放与试算](TRAINING.md#从回放重新推演) | `public/js/training/replan.js` 锁定原局 A，只调整 B。批量比较的同轮样本共用种子。 | `test/training-session.test.js`、`test/ui/replay.test.js` |
| [立绘和取景](SKINS.md) | `shared/cardArt.js` 校验取景，`public/js/ui/loadoutSync.js` 同步拥有者的选择。联机时检查对方和观战席看到的画面。 | `test/avatar-sharing.test.js`、`test/ui/seat-skin-picker.e2e.test.js` |
| [个人数据迁移](DOMAIN-RECOVERY.md) | `public/js/ui/personalData.js` 负责校验和回滚，`personalDataPanel.js` 管理导入和旧站授权。旧域名需能打开迁移页。 | `test/ui/personal-data.test.js`、`test/ui/personal-data.e2e.test.js` |

### 客户端偏好

在 `shared/clientPreferences.js` 登记默认值和校验规则。`server/clientPreferences.js` 提供服主策略，`public/js/clientPreferences.js` 区分个人保存值与当前生效值。设置页、快捷键和导入入口都要检查权限。

例如，玩家关闭某项后，服主临时锁定为开启。此时玩家改动另一项设置，只应保存那一项。解锁并刷新后，第一项仍应关闭。见[偏好规则](design/client.md#客户端偏好默认值与修改权限2026-11-05)和 `test/client-preferences.test.js`。

### 命名调配预设（2026-10-27）

`public/js/ui/loadoutPresetsModel.js` 构造快照、合并字段和回滚写入，`loadoutPresetsState.js` 协调应用，`loadoutPresets.js` 负责界面。导入文件与预设共用合并逻辑。应用前检查版本、名单、阶段锁和可用选项，存储成功后再同步。

- 按 `charId` 固定名单。独有干员要等六版名单全部加载后才能判断。自选编队按版本另存，随机皮肤策略是全局选项。
- 未选的字段沿用原值。选中的空自选编队表示清空，空的未持有名单表示全部持有。
- 预设库 `sp.pref.loadoutPresets` 与导出文件分别编号。限定名单对应库 v2、文件 v3，包含持有状态时用库 v3、文件 v4。

见[预设规则](design/client.md#命名调配预设2026-10-27)、`test/ui/loadout-presets.test.js` 和 `test/ui/loadout-presets.e2e.test.js`。

## 3. 对局引擎速览

`server/match/Match.js` 管理对局，`PlayerState.js` 管理单个玩家。方法分别在 `match/` 与 `player/` 子目录。阶段和经济规则见 [META](META.md)，战斗接口见 [SIM](SIM.md)。

- 随机数从对应的 `m.rng*` 流取得。用 `m.sched.now()` 读时间，`m.later()` 和 `m.setDeadline()` 安排任务，让测试时钟、回档和销毁共用同一套计时。
- 外部操作走 `m.guard()`。玩家私有状态变化时调用 `ps.dirty()`，公共状态变化时调用 `m.markPublic()`，由 `flush()` 统一下发。
- 改动涉及历史版本或玩法插件时，同步检查 `server/match/host/` 的独立宿主。控制台经 `extensions.js` 调用宿主内的操作。
- 本库源码和发行版均使用内置机器人。可选策略及回退规则见 [BOT_STRATEGIES](BOT_STRATEGIES.md)。

## 4. 回档（rewind.js）

`enterPrep()` 在机变选择之后、休整期自动效果之前调用 `capturePrep()`。`rewindToPrep()` 停止战斗、预演、交互和计时器，恢复整局，截断后续回合与回放，再进入同一休整期。玩家收到全量状态。

| 新增的状态 | 放在哪里 |
| --- | --- |
| 玩家普通数据 | 默认随 `PlayerState` 自有字段一起克隆。函数会跳过，身份、连接、固定配置和缓存见 `PS_SKIP`。 |
| 回合中会改变且需要回退的对局数据 | 加入 `server/match/rewind.js` 的 `MATCH_KEYS`。随机流在 `RNGS` 中单独保存。 |
| 类实例或带引用的对象 | `structuredClone` 不保留自定义原型。参考 `diyStock` 克隆数据并写回实例。只有后续整体替换的对象才适合放在 `refs`。 |
| 分组库存 | 每组保存席位、卡池条目和装备欠账。还原前检查组别和成员。 |
| 迟到的操作、战斗报告、轮选响应 | `uidSeq`、`_battleSeq` 和 `draftSeq` 保持单调递增，旧任务通过令牌失效。 |

改动后比较直接打完与回档重打的结果。涉及磁盘快照时，还要验证重启、重连及版本不符的处理。

```sh
node --test test/match/rewind.test.js test/recovery.test.js test/recovery-version-host.test.js
```

## 5. 主机控制台（admin.js）

默认地址为 `http://127.0.0.1:3100`。`SP_ADMIN_PORT` 可改端口，`SP_ADMIN=0` 关闭控制台。登录与非本机访问由 `server/admin-access.js` 管理，配置步骤见[部署说明](DEPLOY.md#主机控制台登录与非本机访问)。

### API 路由

`server/admin.js` 负责路由，`server/admin.html` 是控制台页面。排查问题时可按下表定位请求。

| 操作 | 主要入口 |
| --- | --- |
| 房间、可发放内容、库存与操作 | `/api/rooms`、`/api/catalog`、`/api/stock`、`/api/action` |
| 实时查看、监控墙、资源采样 | `/api/live`、`/api/wall`、`/api/resources` |
| 对局记录、跨局汇总、回放与清理 | `/api/results`、`/api/result`、`/api/results-summary`、`/api/replay`、`/api/storage` |
| 设置、访问权限、公告与域名迁移 | `/api/settings`、`/api/access`、`/api/announcement-drafts`、`/api/announcement-persistence`、`/api/domain-recovery` |
| 服务、恢复与更新 | `/api/service`、`/api/recovery`、`/api/update`、`/api/update-backups`、`/api/release-notes` |

### 实时查看与代操作

`server/admin-live.js` 和 `server/live-viewer.js` 复用游戏界面。查看时使用 `authoritative: false` 的显示副本，战斗结果仍由原本的模拟端上报。代操作开启后经普通 `g.*` 校验，切换玩家时退出代操作。检查过期的回合、阶段及状态摘要能否被拒绝。

发放自选干员时，`server/match/adminDiy.js` 先匹配原位，再找空位或没有棋子占用的位，避免改变已发放棋子的身份。指定敌人走 `server/match/enemyPicks.js`。休整期时长和联防叠层见 `server/match/hostSettings.js`。

### 整局回放与数据清理

`server/match/replay.js` 在战场启动时录入实际 `BattleSpec`，结果采纳后保存摘要。`server/replay-store.js` 分开管理回放与结算。控制台默认保留最近 50 局回放。`SP_REPLAY=0` 可关闭录制，玩家浏览器的本机回放由另一套策略控制。

`server/replay-viewer.js` 使用 `runner.setPaused()` 和 `runner.setSpeed()` 控制暂停与 1、2、4、8 倍速播放。回放核对内容指纹和实际数据。原版也有 `cs`，需看清单的 `vanilla` 标识。最终攻势与隐秘核心缺少实时共享血池和全队生命同步，重播可能有差异。删除对局记录会连同关联回放一起删除。文件位置和分享范围见[本地数据说明](PRIVACY.md)。

### 发布签名与恢复

`server/release-update.js` 选择升级路径，`server/release-signing.js` 核对签名，`server/release-stage-worker.js` 比较文件并暂存。`server/index.js` 在加载应用前由 `server/update.js` 检查手动解压的更新包。

程序更新的只读探测失败可以回退。正式启动后若已写入运行数据，按 `recovery-required` 提示停服恢复。程序备份、对局快照和玩家导出文件各有用途。操作步骤见[升级与恢复](DEPLOY.md#15-更新)，签名命令见[打包发布](DEPLOY.md#7-打包发布维护者)。

### 2026-10-18 控制台开发者模式

控制台顶栏开启「开发者模式」后，从「模拟页面」打开工具。`shared/devtools.js` 提供目录，浏览器用 `sp.admin.developer-mode` 记住开关。同一工具默认复用窗口，Ctrl / ⌘ 点击可另开。回归见 `test/ui/admin-devtools.e2e.test.js`。

## 6. 测试

按上表选取测试文件。`test/match/harness.js` 的 `makeMatch()` 可使用虚拟时钟。有真人席位时用 `h.drive()` 推进选择与就绪。浏览器开关见[贡献指南](../CONTRIBUTING.md)，分片与跨版本验证见 [CI](CI.md)。

```sh
node --test test/match/rewind.test.js test/admin.test.js
npm run ci
```

`npm run ci` 已包含全量单元与集成测试。`npm run golden` 单独比较第二期下半，其余版本用 `node tools/golden.mjs --version <id>`。

外部模型默认停用。离线策略和固定计划回放照常测试，只有依赖外部策略注册或派发的用例才通过 `test/match/externalFixture.js` 的 `externalHost` 判断是否跳过。

## 7. 本地预览与排查

- 选择空闲的游戏端口和控制台端口，如 `PORT=3005` 和 `SP_ADMIN_PORT=3105`。实例识别和启停见[开服脚本](../scripts/README.md)。
- 先用 `node tools/setup.mjs --check --no-local` 查看安装状态，再根据缺项操作。源码依赖按锁文件用 `npm ci` 安装，素材准备见[部署指南](DEPLOY.md)。
- 服务启动后若页面仍是旧版，先核对启动目录、端口和浏览器连接的实例。服务端改动需重启对应实例。
- 设置、日志和备份的位置见[数据说明](PRIVACY.md)。Windows 启动器的安装、实例发现和自更新见[启动器说明](../launcher/README.md)。

## 8. 联动干员进自选池

六个玩法版本的 5 阶和 6 阶自选均开放下列七名干员。名单由 `tools/versions/diy-collabs.mjs` 的 `DIY_COLLAB_ALLOWED` 维护，候选、槽位与盟约映射按版本核对。
kit 源自 [BBleae 的实现](https://github.com/BBleae/Stronghold-Protocol/tree/64866e81)，相关改动见[发布说明](RELEASE-V0.4.2-EXTENDED.4.md)和[署名](../NOTICE.md)。

| 干员 | kit | 盟约 |
|---|---|---|
| 灰烬 `char_456_ash`（RS01） | `op-ash.js` | 协防 |
| 麒麟R夜刀 `char_1029_yato2`（MH02） | `op-yato2.js` | 协防 |
| 焰狐龙梓兰 `char_1048_orchd2`（MH05） | `op-orchd2.js` | 协防 |
| 艾拉 `char_4123_ela`（RS05） | `op-ela.js`，召唤物雷鸣地雷 `token_10033_ela_grzmot`（手牌 4） | 协防 |
| 玛露西尔 `char_4141_marcil`（DD02） | `op-marcil.js` | 协防 |
| 丰川祥子 `char_4182_oblvns`（AM01） | `op-oblvns.js` | 协防 |
| 结城理 `char_4217_makoto`（PS33） | `op-makoto.js` | 拉特兰（隐藏势力） |

`server/sim/content/kits/index.js` 注册独立 kit。丰川祥子的音符依赖 `attackId` 和 `nextAttackId()`，其模组攻速由 kit 处理，`traitMods.js` 跳过重复加成。结城理的人格切换涉及 `public/js/render/units.js`。联动语音映射见 `tools/assets/plan.mjs`。

合并后按[数据说明](DATA.md#official-versions-m0)核对版本配置及缓存。以第三期下半为例，已有对应缓存时可先输出到独立目录。

```sh
node tools/build-data.mjs --version act3autochess@V3_1_1 --offline --out .cache/check-v3_1_1 --report .cache/check-v3_1_1.json
node --test test/diy-collabs-build.test.js test/content/kits_layout.test.js test/content/kit-coverage-versions.test.js
```

对照该版本的 `backups.json`、素材索引、译文和技能测试。生成数据通过构建器更新，玩法变化按[黄金结果说明](../test/golden/README.md)记录受影响的场景。联动选人和实战的浏览器用例见 `test/ui/diy-collab.e2e.test.js`。

## 9. 联机与主机扩展

### 聊天消息预览与爱心标点

`public/js/ui/roomChat.js` 负责共用的顶部工具栏、消息记录和输入框，`chatWindow.js` 挂载浮窗。`chat.js` 保留等待室的按名定位和发送逻辑，`matchCommunication.js` 负责局内入口与头像气泡。局内定位通过 `hudDock.js` 读取触发按钮所在的 HUD。扩展表情的顺序以 `shared/constants.js` 的 `EMOTE_PAGE_ORDER` 为准。

`server/chat.js` 维护房间消息。气泡只提示收起后收到的新消息，淡出后保留未读数。历史同步和本人消息不重复提示。新增标点类型同时检查 `shared/constants.js` 的 `PING_KINDS` 和客户端显示。见 `test/admin-chat.test.js` 和 `test/ui/admin-chat.e2e.test.js`。

### 统计、监控与公告

- `server/match/history.js` 记录回合经济、盟约和干员数据，`server/match/leak-history.js` 区分普通战斗和联防。伤害按实际扣血统计。`server/result-summary.js` 从已保存的结果汇总，旧记录缺项留空。
- 资源页和只读监控墙见 `test/resources-wall.test.js`。公告草稿与已发布公告分开存储，分别见 `server/announcement-drafts.js` 与 `server/announcements.js`。
- 结算与统计变更后运行 `node --test test/match/history-details.test.js test/result-summary.test.js`。

### 重启恢复与空闲更新

`server/recovery.js` 将最近一次休整期开始的快照保存到 `logs/recovery/`。恢复时核对规则指纹，真人用原身份重连。检查房主修改的房规、分组、席位和库存是否一致。快照含重连凭据，分享故障记录时请排除这些文件。

自动更新与重启恢复分开设置。空闲判断、版本记录和签名验证分别见 `test/idle-update.test.js`、`test/release-notes.test.js` 和 `test/release-signing.test.js`。
