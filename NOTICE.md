# 版权与使用声明（NOTICE）

**卫戍协议：盟约 · Stronghold Protocol** 是《明日方舟》限时玩法「卫戍协议：盟约」的**非官方同人复刻**，与上海鹰角网络科技有限公司（Hypergryph）、Yostar 及其关联方**没有任何关联**，也未获得其授权或认可。

## 1. 代码许可证：GPL-3.0-or-later

Copyright (C) 2026 Stronghold-Protocol contributors

本项目自己编写的源代码与文档文字（`server/`、`shared/`、`public/` 下的 JS / CSS / HTML、`tools/`、`scripts/`、`test/`、`docs/` 等）以 **GNU 通用公共许可证第 3 版或（由你选择）任何更新版本**（GPL-3.0-or-later）发布，全文见 [LICENSE](LICENSE)。你可以在该许可证的条件下使用、修改和再分发这些代码。

例外：

- `tools/local-extract/aklz4.py` 来自 [isHarryh/Ark-Unpacker](https://github.com/isHarryh/Ark-Unpacker)，保持 BSD-3-Clause 许可（见 `tools/local-extract/LICENSE-Ark-Unpacker.txt`）。
- 通过 npm 安装的第三方库（PixiJS、pixi-spine、Preact、htm、three.js、ws 等）和字体各自保留原许可证，见 [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md)。

**英文翻译致谢**：界面英文文本 `public/i18n/en.json` 与游戏文本的补充译文 `tools/i18n/fallback-pr70.json` 以 GitHub PR #70（分支 `en-translation`）中 **@YuriRestia** 的翻译为基础，经项目所有者决定（2026-10-05）署名沿用，随本项目一同以 GPL-3.0-or-later 发布；PR #70 中取自 ak-spa-database.pages.dev（未声明许可）的文本未被采用。英文游戏文本 `data/i18n/en.json` 本身是官方英文服数据（见第 2 节）。规程（act3）版本英文游戏文本 `data/versions/act3autochess-v3_1/i18n/en.json` 以 [Terra Archive](https://terra-archive.net/) 的 TL 词典（`files.terra-archive.net/assets/tl/en/`）为主来源，条款见其 [README](https://files.terra-archive.net/assets/tl/en/README.md)（2026-11-21 查阅）；词典中不带 `"x":1` 的条目为官方英文服文本；干员技能等 kit 文本来自同清单的 `autochess-kits.json`（Terra 2026-11-22 起列入，适用同一条款；技能说明按各行 blackboard 渲染模板后再写入）——*English text: Terra Archive (terra-archive.net), unofficial (partly machine-translated) translation*。

**附加许可（GPL-3.0 第 7 条）** — Additional permission under GNU GPL version 3 section 7:

> If you modify this Program, or any covered work, by linking or combining it with the Spine Runtimes (as shipped in
> pixi-spine, or a modified version of them), containing parts covered by the terms of the Spine Runtimes License
> Agreement, the licensors of this Program grant you additional permission to convey the resulting work.
> Corresponding Source for a non-source form of such a combination shall include the source code for the parts of
> the Spine Runtimes used as well as that of the covered work.

（大意：允许把本项目与 pixi-spine 中的 Spine Runtimes 组合后再分发；Spine Runtimes 本身仍受其自己的许可证约束。）

## 2. 不属于本项目、不受 GPL 约束的内容

《明日方舟》及「卫戍协议」相关的全部**名称、角色、美术、Spine 模型、界面图、音乐音效、文本与游戏数据**，版权归上海鹰角网络科技有限公司及其授权方（Yostar 等）所有。具体包括：

- Release 完整包中的 `public/assets/**`（含从官方客户端本地提取的 3D 棋盘模型与贴图、官方战斗特效 `public/assets/local/**`）和 `public/fonts/**`（字体归各自作者）；
- 由官方数据表生成的 `data/*.json` 与 `data/i18n/*.json`（官方英文服文本），以及含有或派生自游戏数据的 `docs/research/*.json`、`test/fixtures/official-waves.json`、`public/dev/recordings/*.json`；
- `docs/img/` 中的游戏截图；
- `docs/` 中引用的 PRTS、BWIKI、NGA、巴哈姆特等社区页面的文字（仍按其来源的许可，维基文本为 CC BY-NC-SA）。

这些内容**不在 GPL-3.0 授权范围内**，本项目也无权就它们向任何人授予任何权利。

官方战斗特效（0.3.0「官方特效」）：特效的粒子系统、网格、贴图和动画从《明日方舟》官方客户端本地提取（`tools/local-extract`，完整包附带一份），同样属于上面所说、不受 GPL 约束的内容；播放它们的着色器（`public/js/render/vfx/glsl.js`）是本项目按官方客户端着色器的计算自己重写的 GLSL 代码，仓库里不含官方着色器源码。

## 3. 仅限非商业用途

- 本项目仅供**学习、研究和个人非商业娱乐**。
- 游戏素材与数据的权利人没有授权本项目或其使用者进行任何商业使用，因此包含或依赖这些素材的一切内容——Release 完整包、架设的服务器、截图、录像与直播等——都**不得用于任何形式的盈利**。包括但不限于：
  - 出售或付费分发；
  - 收费开服、付费房间或会员；
  - 植入广告；
  - 与本项目挂钩的打赏、赞助或众筹；
  - 打包进任何收费产品或服务。
- 再分发完整包时，请保留本声明、[LICENSE](LICENSE) 和 [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md)，并同样注明非官方、非商业。
- GPL 本身允许商业使用**代码**，上述限制针对的是不属于本项目的游戏素材与数据。

## 4. 权利人通知与删除

如果你是相关权利人，认为本项目的任何内容不妥，请在本仓库提交 Issue（或通过 GitHub 联系仓库所有者），我们会尽快删除相关内容，或下架完整包乃至整个仓库。

## 5. 免责声明

- 本项目按「原样」提供，**不附带任何明示或暗示的担保**（见 LICENSE 第 15、16 条）。
- 使用、架设或公开本项目的风险，包括网络安全、第三方联机工具与服务、当地法律法规，由使用者自行承担。
- 本项目不需要也不会索取任何游戏账号；可选的本地提取只读取你本机已安装的客户端文件。

---

**English summary.** Unofficial, non-commercial fan remake; not affiliated with or endorsed by Hypergryph or Yostar.
The project's own code is GPL-3.0-or-later (with the Spine Runtimes linking permission above). All Arknights names,
art, models, audio and data — including everything under `public/assets/` in the release bundle — are © Hypergryph /
Yostar and their licensors, are **not** covered by the GPL, and may be used for study and personal non-commercial
purposes only: no selling, paid distribution, paid hosting, ads, donations or any other monetisation. Rights holders
can request removal through a GitHub issue and the content will be taken down. No warranty of any kind.
The English UI strings were seeded from GitHub PR #70 by @YuriRestia (credited, released with the project under
GPL-3.0-or-later); the English game texts (`data/i18n/en.json`) are official EN client data like `data/*.json`.

**Room text chat credit:** `server/chat.js` and `public/js/ui/chatStore.js`, and the text-chat send flow in
`public/js/ui/chat.js`, are adapted from [RyantArgnisan/Stronghold-Protocol](https://github.com/RyantArgnisan/Stronghold-Protocol),
commit [a649d92dc3ffd3249f4c1dbe9d2ee1c9811bbfd6](https://github.com/RyantArgnisan/Stronghold-Protocol/commit/a649d92dc3ffd3249f4c1dbe9d2ee1c9811bbfd6),
under GPL-3.0-or-later. Adaptation keeps the current room API, four-player rules and official emote wheel.

**社区 UI 致谢**：大厅、同盟等待室、物资调配、对局 HUD 与结算界面改编自
[isomerpoi/Stronghold-Protocol](https://github.com/isomerpoi/Stronghold-Protocol) 的
`ui-redesign-upstream` 分支，提交 `b2bd17afa91783e5be05262fb9acd03a2cd4737b`，作者
**isomerpoi（雨千代chiyo）**，按 GPL-3.0-or-later 沿用；保留本仓库的皮肤、聊天、战场标点与主机扩展。
补充界面译文及后续界面适配参考了 [社区部署](https://weishuxieyi.xiaolubao.com/) 公开分发的源码
（GPL 衍生作品，抓取日期 2026-10-15；额外修改的原作者不明）。不引入赞助、付费或玩家端控制台。

2026-10-17 局内交流布局进一步移植自该站公开的 `/js/ui/emotes.js` 与 `/css/emotes.css`
（SHA-256 前缀分别为 `b7125b41d24474a1a`、`d4cadf9d41c73773`），包括左侧图标栏、单行输入、历史与头像文字气泡。
本库仅适配既有房间聊天协议与主机管理；继续保留原项目 GPL-3.0-or-later 及上述作者 / 站点来源致谢。

社区自制表情素材：按用户授权于 2026-10-16 从参考站点公布的素材地址下载 6 套（超辉夜姬、鹿乃、十年星扉、十年星扉动态、星白、迷迭香），36 张 PNG / GIF，共 2,603,782 字节。来源为该站点的 local.xiaolubao.com/Stronghold-Protocol/assets/local/emoticon/，仅存本机被忽略的 public/assets/local/emoticon/，运行时使用同源路径。逐文件 SHA-256 记录在本机 .cache/ui-hub-port/emote-downloads.json。这些社区图片不属于官方游戏表情清单，作者 / 独立素材许可未在站点源码中注明；代码 GPL 致谢不授予这些图片的权利。

参考站工具 UI（2026-10-17）：快捷键独立弹窗、资源阶段展示及 `announcementMarkdown.js` 参考 / 改编自
[xinhai-ai/Stronghold-Protocol](https://github.com/xinhai-ai/Stronghold-Protocol) 与其站点当日公开源码，
保留 GPL-3.0-or-later；具体本库适配见 `docs/REFERENCE-UI-REVIEW.md`。
公告 Markdown 分词使用 [Marked](https://github.com/markedjs/marked) 17.0.4（MIT），浏览器文件保留其许可头。

2026-10-19 手机适配继续参考该站公开的 `css/utility-mobile.css`（SHA-256 记录在
`docs/REFERENCE-UI-REVIEW.md`）及 `css/screens/room.css`：
`public/css/reference-mobile.css` 按本库 `.rs-*` 房间结构映射立绘比例、滚动、顶底栏和触摸范围规则，
并沿用其顶部 HUD 紧凑规则。仅在小屏作用，不整体替换本库业务组件。保留上述 GPL-3.0-or-later 与来源致谢。

**多人扩容致谢（2026-10-22）**：固定分组卡池、策略 / 机变并行轮选及多轮联防的核心方案来自
[LongQianChen/Stronghold-Protocol](https://github.com/LongQianChen/Stronghold-Protocol/tree/feat/IncreasePlayerCapacity)
的 `feat/IncreasePlayerCapacity` 分支，迁移采用
[SiderLock/Stronghold-Protocol](https://github.com/SiderLock/Stronghold-Protocol) 的 0.3.1 适配
（提交 `85bc37c84bf28f751f19c26bc0e5111027272b8f`），保留 GPL-3.0-or-later 许可与来源。
本库补充回档 / 重启恢复、统计、控制台与普通四人玩法兼容；具体范围见 [扩展联机说明](docs/EXPANDED-COOP.md)。

## 公开房间目录参考（2026-10-26，#12）

公开目录筛选、邀请制可见性和加入/观战状态参考 NeoPecos/Stronghold-Protocol（GPL-3.0-or-later），
固定提交 `2cadc6183c133fb22f5853c15db945bbaf4ce700`，`server/lobby.js` 与 `public/js/screens/lobby.js`。
本库保留既有组件与消息机制并适配版本、插件和扩展人数，未复制游戏素材；详细来源与差异见 `docs/PUBLIC-ROOM-LOBBY.md`。

## Stardust 分支功能参考（2026-10-29）

独立卡池、AI 策略预选、持有预设、观战扩容和队友救援参考
[Stardust-minus/Stronghold-Protocol](https://github.com/Stardust-minus/Stronghold-Protocol/tree/3dbdbc25c9cf372b31d95e48546e23ad907e8ebb)
提交 `3dbdbc25c9cf372b31d95e48546e23ad907e8ebb` 的公开实现及测试，代码许可 GPL-3.0-or-later。
本库按 0.3.3 的分组轮选、版本数据、个人预设和恢复机制重新适配；不引入参考仓库素材。

## DoraCat 社区方案（2026-11-03）

感谢 [DoraCat（@DuolaCCCCat）](https://github.com/DuolaCCCCat) 的问题反馈、方案设计、PR 实现与验收记录。

库存显示、皮肤特效映射和自定义座位立绘参考 DuolaCCCCat 为本库提交的
[PR #14](https://github.com/zhewang448/Stronghold-Protocol/pull/14)、[PR #15](https://github.com/zhewang448/Stronghold-Protocol/pull/15) 和
[PR #24](https://github.com/zhewang448/Stronghold-Protocol/pull/24)；分别固定于 c501530d、f31cab1a、198bc185，沿用本库 GPL-3.0-or-later 代码许可。
本库按分组/个人库存、资源提取、现有头像同步及统一房间设置重新适配，不包含贡献者截图或用户上传图片。

Dynamic illustration rendering and operator kits: adapted from Stardust-minus/Stronghold-Protocol commit d03ae6e7b3ab4f6f816bb21bf0c45d7558210a76 (GPL-3.0-or-later); performance policy also references Misyra commit 146007cc71c2a360514277d97a20384869ad458e. Optional artwork from PRTS, fexli/ArknightsResource and yuanyan3060/ArknightsGameResource retains its original rights and is not committed. See docs/DYNAMIC-ILLUSTRATIONS-IMPLEMENTATION.md.

## Stardust 指定 UI 迁移（2026-11-05）

损伤圆环与脚下血条、过载分段、商店人像、小地图、名片底图选择及取景、预计叠层、四候选选二及相关测试适配自 [Stardust-minus/Stronghold-Protocol](https://github.com/Stardust-minus/Stronghold-Protocol/tree/7f39464c285fde4e5ee98825ad00936cffdfffa8)，固定提交 `7f39464c285fde4e5ee98825ad00936cffdfffa8`，代码许可 GPL-3.0-or-later。保留原作者及仓库来源；本库额外适配客户端设置管控、等待室自动盟约底图、版本/重刷/恢复兼容。具体文件与取舍见 [实施说明](docs/STARDUST-UI-MIGRATION.md)。官方游戏素材不属于 GPL 代码，仍按本声明第 2 节处理，未加入 Git。

## 同盟分池、结算互赞与投票加速

感谢以下仓库的作者与贡献者。下表列出 2026-12-12 查阅的固定版本及本库实际参考的部分。三个仓库在对应版本的 `package.json` 中均声明代码许可为 GPL-3.0-or-later。

| 来源与固定版本 | 参考内容 | 本库的处理 |
| --- | --- | --- |
| [Stardust-minus/Stronghold-Protocol `63679639`](https://github.com/Stardust-minus/Stronghold-Protocol/blob/63679639c3ef3d116356d21a7e47051847bec2bf/package.json) | [点选和拖动席位](https://github.com/Stardust-minus/Stronghold-Protocol/blob/63679639c3ef3d116356d21a7e47051847bec2bf/public/js/ui/poolEditor.js)、[结算页单局互赞](https://github.com/Stardust-minus/Stronghold-Protocol/blob/63679639c3ef3d116356d21a7e47051847bec2bf/public/js/ui/likes.js)、[在战斗开始时确定加速状态](https://github.com/Stardust-minus/Stronghold-Protocol/blob/63679639c3ef3d116356d21a7e47051847bec2bf/server/match/match/speedVote.js) | 只允许跨池交换席位。每位真人对每位其他真人队友每局可赞一次，重连后恢复已赞状态。普通战斗和随后的联防使用同一速度。 |
| [Misyra/Stronghold-Protocol `6431162e`](https://github.com/Misyra/Stronghold-Protocol/blob/6431162ef7208b0935bf47b6e819688f19af37ac/package.json) | [席位与卡池的对应关系和分组校验](https://github.com/Misyra/Stronghold-Protocol/blob/6431162ef7208b0935bf47b6e819688f19af37ac/shared/poolPlan.js)，与上述 [Stardust-minus 版本的同名文件](https://github.com/Stardust-minus/Stronghold-Protocol/blob/63679639c3ef3d116356d21a7e47051847bec2bf/shared/poolPlan.js)内容相同 | 沿用本库已有的组数与各组人数，单独记录干员和装备库存归属，保留原有轮选顺序与联防上限。 |
| [YanhaoZhuang/Stronghold-actest `4440d152`](https://github.com/YanhaoZhuang/Stronghold-actest/blob/4440d152db4667d7731488375d101471d25aeac7/package.json) | [多人普通战斗全票同意的规则](https://github.com/YanhaoZhuang/Stronghold-actest/blob/4440d152db4667d7731488375d101471d25aeac7/docs/BATTLE-SPEED.md#L5-L17) | 全体在线且存活的真人同意后，下一场普通战斗以原速度的两倍进行。战斗中撤票不打断当前战斗，领袖战保持原速。 |

以上功能使用本库的房间协议与结算流程实现。多人扩容基础仍归功于 LongQianChen 和 SiderLock，原有社区界面的署名见上文。具体规则见[扩展联机说明](docs/EXPANDED-COOP.md#来源)。
