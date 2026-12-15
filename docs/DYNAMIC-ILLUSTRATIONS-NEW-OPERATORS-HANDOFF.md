# 动态立绘与三名干员的实现记录

本次改动已合入主线。动态立绘沿用 Stardust 的共享渲染结构，结合 Misyra 的帧率、分辨率和后台暂停方案。同批接入塔露拉、国度和冻河。分支基线为 `cbeb8d2a`，合并过程见[主线迁移记录](LOCAL-MAIN-MIGRATION-20261105.md)。

- [实施方案与来源](DYNAMIC-ILLUSTRATIONS-NEW-OPERATORS-PLAN.md)列出参考提交、授权和当时的验收范围。
- [实现说明](DYNAMIC-ILLUSTRATIONS-IMPLEMENTATION.md)给出渲染入口、干员数据和素材生成方式。
- [支持矩阵](DYNAMIC-ILLUSTRATIONS-SUPPORT.md)与[验收报告](DYNAMIC-ILLUSTRATIONS-ACCEPTANCE.md)分别记录可用素材和实测结果。
- [原始任务说明](https://github.com/zhewang448/Stronghold-Protocol/blob/f2582f02b1fb0ec57957e58227e9464ed0db67be/docs/DYNAMIC-ILLUSTRATIONS-NEW-OPERATORS-HANDOFF.md)保留 2026-11-04 的工作树与调查背景。
