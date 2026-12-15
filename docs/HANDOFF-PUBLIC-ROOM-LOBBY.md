# 同盟大厅与真人匹配迁移记录

2026-10-27 合入主线，随 [v0.3.3-extended.3](RELEASE-V0.3.3-EXTENDED.3.md) 发布。首版提交 `d8878161`，续版 `bfe14ae8`，合入前主线 `06dd81aa`。[原始交接记录](https://github.com/zhewang448/Stronghold-Protocol/blob/f2582f02b1fb0ec57957e58227e9464ed0db67be/docs/HANDOFF-PUBLIC-ROOM-LOBBY.md)保留各阶段的设计讨论、测试结果与回退资料。

- [公开房间大厅](PUBLIC-ROOM-LOBBY.md)记录了目录、隐私和观战入口。目录参考 NeoPecos 的实现（`2cadc618`，GPL-3.0-or-later）。
- [真人匹配](MATCHMAKING.md)说明现行队列与协议。搜寻时可独立选择不限版本、不限难度。已有同盟只补散人，保留原版本、难度与席位，满员后仍由房主开始。
- 当时出现过不限版本搭配深渊难度仍被拒绝的情况。旧进程缺少 `match.counts` 的 `offered` 和 `features`，把偏好当成了指定条件。遇到同类问题可先检查页面与服务端版本。

首版定向测试 226 项通过，Golden 299 个场景匹配。早期完整测试有 17 项失败，修复后只重跑相关检查。续版浏览器测试覆盖混合匹配、取消和小屏触控。复测入口为 `test/matchmaking.test.js`、`test/ui/matchmaking.e2e.test.js` 与 `test/ui/room-directory.e2e.test.js`。
