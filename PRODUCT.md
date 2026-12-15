# 卫戍协议扩展分支

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

想了解扩展版的玩家、组队的朋友和自行开服的服主。

## Product Purpose

通过[展示页](site/README.md)帮助读者判断扩展版是否适合自己，并找到下载、入房和开服入口。

## Positioning

介绍扩展版的实际操作与社区适配。共同玩法、确定性模拟、官方数据适配和插件基础来自上游。

## Stack

GitHub Pages 托管静态 HTML 和 CSS，构建时生成中文正文。界面文案使用项目的 `t()` 和语言包，原生 JavaScript 提供筛选和图片查看。

## Capabilities and Constraints

按使用场景分章，差异总表可按玩家或服主筛选。版本和提交以 [catalogue.json](site/catalogue.json) 为准。

## Brand Commitments

沿用游戏的黑绿终端视觉、薄荷青强调色与直角细框。版式见[展示页视觉约定](site/DESIGN.md)。

## Evidence on Hand

[源码对照](site/content-audit.json)和[截图来源](site/assets/sources.json)记录版本、采集日期与用途。

## Product Principles

- 从玩家要完成的操作讲起，写清入口、默认值和适用版本。
- 区分上游能力、本库改动和社区贡献，保留署名与来源。
- 用真实截图说明界面。区分同一版本的开关对照与两库对照。
- 下载入口与正式发布的附件保持一致。

## Accessibility & Inclusion

展示页可竖屏浏览、正常缩放、键盘操作，并尊重减少动画偏好。界面正文在禁用 JavaScript 后仍可阅读。
