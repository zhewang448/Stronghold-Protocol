# v0.3.3 整合与回归记录

2026-10-26 发布 [v0.3.3-extended.1](RELEASE-V0.3.3-EXTENDED.1.md)。上游基线 `f07b8965`，本库从 `175f2d58` 开始整合，整合提交 `e618fdfe`。下表对应当时的候选版本。[原始交接与完整验证记录](https://github.com/zhewang448/Stronghold-Protocol/blob/f2582f02b1fb0ec57957e58227e9464ed0db67be/docs/HANDOFF-V0.3.3.md)保留各轮结果和临时实例信息。当前分支的维护入口见 [HANDOFF](HANDOFF.md)。

## 迁移时改了什么

- 上游战斗修复、装备栏、满整备区互换与跨版本缓存见[整合说明](UPSTREAM-V0.3.3-INTEGRATION.md)和[逐项取舍](UPSTREAM-V0.3.3-ADOPTION.md)。四套 Golden 共 1006 个场景，变化见[迁移清单](GOLDEN-V0.3.3-MIGRATION.md)。
- 本库保留多人卡池分组、联防、主机控制台、恢复、个人数据与外观功能。整合后曾出现名片重复同步、聊天和回合统计入口丢失、禁用干员分组丢失等问题，定位见[回归修复](V0.3.3-REGRESSION-FIXES.md)。
- 真人实时伤害缺失时，检查浏览器 `runner.js` 组装的 `b.progress` 是否带上 `damage`。观战接替 AI 需区分服主授权和房主选择。重启恢复还要确认启动入口将 `recovery` 传到服务。

## 当时的验证

回归修复阶段的完整测试有 9 项失败，随后对应专项复测通过。以下各批次有重叠，修复后未在该候选版本上重跑完整 CI。

| 批次／证据 | 观察结果 | 可说明的范围 |
| --- | --- | --- |
| 整合阶段 ci-stable.txt | 11057 项：10788 通过、269 跳过、0 失败 | 回归修复前整合树；不能替代最终修复树的全量结果 |
| 修复阶段 ci-regression.txt | 11057 项：10779 通过、9 失败、269 跳过 | 8 项源码／换行结构断言及 1 项重型性能阈值；原始退出 1 |
| ci-ui-recheck-final.txt | 54 项全部通过 | 涉及断言已修正后的 7 个 UI 测试文件 |
| ui-complete.txt | 1398 项：1314 通过、84 跳过、0 失败 | 最终 UI 集合及同批文档／名片测试 |
| heavy-perf-isolated.txt | 1 项通过；190.8／153.7／148.3 微秒每 tick，阈值 500 | 独立性能复测；不是全量全绿 |
| real-features-third.txt | 合作三回合、单人两回合 2 项通过 | 消息实际送达、非零回合伤害图、禁用分组和购物部署等真实操作 |
| 聊天专项 | 2 项通过 | 输入法、历史、草稿、观战只读、真实传输 |
| pings-skins-third.txt | 标点 3 项通过；该批皮肤失败 | 桌面 fallback、桌面 engine、横屏手机标点；不要引用整份为全通过 |
| skins-fourth.txt | 皮肤 1 项通过 | 真模型前后面、动画、同步、部署、战斗、手机 |
| local-features-browser.txt | 四版本 × 桌面／手机 8 组通过，其他旧断言曾失败 | 五语言、文字大小和晋升图标专项；不宣称该文件整体通过 |
| loadout-interactions-final.txt | 2 项通过 | 显式列表／卡片切换、快速配置、Esc 层次、阶级跳转 |
| live-fifth.txt／user-create-final.txt | 旧名片配置建房无错误，单次名片请求；3 尺寸无横向溢出 | 包含实际 3001 端口建房复验 |
| tooling-final.txt／i18n-current.txt／docs-final.txt | lint 0 error，imports/types 通过；四语言各 2940 条；40 项通过 | 允许既有 lint warnings 与已列明的 Node 专用导入提示 |
