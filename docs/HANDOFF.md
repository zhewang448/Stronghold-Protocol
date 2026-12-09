# 项目维护交接

更新时间：2026-12-09（Asia/Shanghai）。

## 1. 当前代码

维护主线为 `origin/main`。0.4.2 以上游正式版 v0.4.1 为基线，跟进其后开发线。上一版的来源和兼容边界见 [规程迁移记录](UPSTREAM-REGULATION-20261109.md)及[增量适配](UPSTREAM-DEV-20261112.md)。

第 83 轮在 `main` 跟进固定提交 `c2b4ca01`。大厅插件预选、分组观战、临时盟约层数、v5 场景和 #948 光标的适配见 [0.4.0 历史](history/0.4.0.md#上游开发线第-83-轮2026-11-19)及[逐场 golden 记录](UPSTREAM-ROUND83-GOLDEN-MOVES.md)。

第 84 轮在 `main` 跟进固定提交 `c7cea5a9b`。玩法迁移、扩展兼容、界面和素材变更见 [第 84 轮发布说明](RELEASE-V0.4.0-EXTENDED.3.md)。

第 85–91 轮在 `main` 跟进固定提交 `4c623070f`。玩法、界面、素材和兼容记录见 [第 91 轮发布说明](RELEASE-V0.4.0-EXTENDED.4.md)及 [0.4.0 历史](history/0.4.0.md)。

main 已适配上游 `v0.4.1`，固定至 `3af8a386d`。迁移规则、测试和黄金结果见 [第 92–94 轮记录](history/0.4.0.md#本库跟进上游-v041-第-9294-轮)。

主线跟进第 95–96 轮，固定到 [`7adea300b`](https://github.com/sganggs/Stronghold-Protocol/commit/7adea300bf44592e796bce18736f56d3b1fdc8e3)。第三期下半为新玩家默认，已有选择继续优先。 [第 95–96 轮适配记录](history/0.4.0.md#本库跟进上游第-9596-轮)

主线已迁入第 97–101 轮及 [上游 v0.4.2](https://github.com/sganggs/Stronghold-Protocol/releases/tag/v0.4.2) 发版前的界面修正。
参见 [第 97–101 轮适配记录](history/0.4.0.md#本库跟进上游第-97101-轮)与 [逐场 golden 变更](../test/golden/README.md#本库第-97101-轮-golden-变化)。

主线随后跟进上游第 103 轮，扩展版加入干员和装备卡池总览、手机商店适配及局内工具显隐设置。 [第 103 轮适配记录](history/0.4.0.md#本库跟进上游第-103-轮) · [扩展版发布说明](RELEASE-V0.4.2-EXTENDED.3.md)

## 2. 最近发布版本

当前版本为 `v0.4.2-extended.4`，基础游戏 0.4.2，Windows 启动器 1.4.2。

- 本库首发作战试算：真实训练场、单干员木桩、阵容模拟、同条件 A/B 比较与图形战报，训练方案独立保存。
- 第三期下半为新玩家默认。六个玩法版本保留 4–20 席分组、独立卡池、救援、动态立绘、房间取景同步、主机工具和个人数据。
- 队友速查显示公开在场信息；官方版本房间的观战接替 AI 仍须服主允许和真人投票。
- 可露希尔终端主题默认关闭，对局主题语音默认关闭；原生帧图、窗口边框和动作时长的适配见 [主题说明](TERMINAL-THEMES.md)。
- 已安装 `v0.4.2-extended.3` 的主机可通过控制台增量更新。基础安装由 Lite 和 common、local、fx 素材分包组成，dynamic-art 可选。
- 本版在六个赛季开放 7 名联动干员，支持 5 阶和 6 阶自选编队。 [发布说明](RELEASE-V0.4.2-EXTENDED.4.md)

## 3. 维护

发布不强制重启现有服务。结束对局并备份后正常升级；PREP 快照绑定规则指纹，不承诺跨版本续局。私钥和本机凭据不进包，外部 LLM 不包含于游戏发行包。

递增 `server/release-version.js` 时，同步审核并更新 `site/catalogue.json` 的 `forkRelease`、README、本库更新记录、开发说明和交接文档。提交前运行 `node --test test/site.test.js test/local-docs-version.test.js`，检查展示页构建和文档版本。

## 4. 验证

发布回归、附件签名及独立副本升级和回滚证据保存在本机发布事务中。各版本变更见 [本库更新记录](LOCAL-CHANGELOG.md)。
