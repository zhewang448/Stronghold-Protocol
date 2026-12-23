# 扩展版维护入口

本版从上游 `7c8cb5db6` 跟进到[第 119 轮](history/0.4.0.md#本库跟进上游第-117-至-119-轮)（`cdd0bffd7`）。当前版本为 `v0.4.2-extended.10`，基础游戏 0.4.2，Windows 启动器 1.4.3。
[本版改动与升级路径](RELEASE-V0.4.2-EXTENDED.10.md) · [发布附件](https://github.com/zhewang448/Stronghold-Protocol/releases/latest) · [历次扩展更新](LOCAL-CHANGELOG.md)

| 要做的事 | 从这里开始 |
| --- | --- |
| 运行游戏、开服或升级 | [快速开始](../README.md#开始运行)、[部署与恢复](DEPLOY.md)、[Windows 启动器](../launcher/README.md) |
| 定位功能和测试 | [代码地图](ARCHITECTURE.md)、[扩展开发笔记](LOCAL-DEV.md)、[规则索引](DESIGN.md) |
| 跟进上游 | [维护原则](../CONTRIBUTING.md#上游跟进与扩展维护)、[迁移记录](history/0.4.0.md)、[逐场 Golden 变化](../test/golden/README.md) |
| 查面向玩家的说明 | [特色图鉴](FORK-FEATURES.md)、[玩法指南](PLAYING.md)、[作战试算](TRAINING.md) |

## 准备发布

扩展标签由 `server/release-version.js` 提供。更新标签时核对 `site/catalogue.json` 的 `forkRelease`、[展示页对照资料](../site/README.md)、下载地址和随包说明。

```sh
node --test test/site.test.js test/local-docs-version.test.js test/docs-consistency.test.js test/docs-paths.test.js
```

[打包工具](DEPLOY.md#7-打包发布维护者)从 Git 跟踪的文件中选取程序、文档和截图。检查新模块是否入包，用独立副本验证新装、升级和回退，最后核对签名和发布附件。
