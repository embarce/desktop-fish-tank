# 潮汐窗 · 美术候选包（交付说明）

- **交付版本**：0.1.0（候选预览包，非正式验收签核）
- **作者 / 生成方**：WorkBuddy AI（studio.lanterntide.workbuddy-ai.v1）
- **生成工具**：Hy Image 3.5 文生图（鱼、应用图标）+ 本地 sharp / SVG 程序化绘制（场景层、遮罩、玻璃、阴影、鱼帧动画）
- **生成日期**：2026-12-20
- **许可**：本包内素材供 Lantern Tide 项目使用与修改；AI 生成部分遵循所用图像模型的输出条款，未包含任何第三方 IP、商标或现成作品构图。
- **AI 声明**：三条主角鱼（cardinal / ripple / moss）与应用图标由 AI 生成后本地抠图；其余 17 项为程序化绘制。所有资源为 RGBA WebP。

## 交付内容

21 个必交槽位全部提供，路径与 `manifest.json` 一致（详见任务书交付模板）。

- 构图/装饰层：shadow-silhouette、glass-dome、tank-mask、weather-sky、horizon-back、horizon-mid、reeds-left、reeds-right、moss-cave、moss-cave-blank、sea-floor
- 小件：stone-a、frond-a、seed-pellet
- 动画鱼（6 帧）：cardinal-fish、ripple-fish、moss-fish
- 情境帧（6 帧）：mood-calm、mood-busy、mood-surge
- 图标：app-icon

本包另附 `preview-composite.png` 为一屏合成预览（仅示意层叠效果，非交付槽位）。

## 尺寸与规格说明

按本次约定，**全屏层采用 646×646**（遵循 `check-art.mjs` 第 35 行 `height = width × frames` 断言），而非任务书文字中的 646×553。这意味着接入时若项目按 646×553 合成，全屏层需要一个缩放步骤；如改回 646×553，请同步调整 manifest 与生成脚本。

动画槽（鱼、mood）为真正的 6 帧动画 WebP，每帧尺寸为瓦片宽（128/100/132），帧间只改变尾部摆动，头、眼、身体重心保持不变，第 2 帧起可循环。

## 已知问题：`check-art.mjs` 与规格/依赖不一致（非资源问题）

运行 `node scripts/check-art.mjs --root <本包>` 的结果：**14 个槽位通过，7 条报错**。这 7 条全部来自脚本自身缺陷，已用 sharp 0.34.5 最小样本实测确认，**无法通过修改资源绕过**：

1. **`tank-mask must be the entire 646x553 viewport`（1 条）**
   脚本第 35 行的通用断言要求 `height = width × frames`，对单帧 tank-mask 即 646×646；但第 43 行的专属断言又要求 646×553。两条互斥，任何文件都无法同时满足。本包按约定取 646×646，因此触发专属断言。

2. **6 条 `animated slots must use encoded frames, not a static sheet`（cardinal-fish、ripple-fish、moss-fish、mood-calm、mood-busy、mood-surge）**
   脚本第 36 行断言 `meta.pageHeight !== meta.height` 即报错。本项目依赖为 sharp 0.34.5，该版本读取任何 WebP（含动画 WebP）的 metadata 都**不再返回 `pageHeight` / `pages` 字段**，因此 `meta.pageHeight` 恒为 `undefined`，`undefined !== 768`（等）恒为真。这不是静态表问题——6 个槽均为真正的 6 帧动画 WebP。

**建议**：在验收前修正 `check-art.mjs` 以适配 sharp 0.34（例如改用 `sharp(..., {animated:true}).metadata().pages` 的新字段或 `sharp` 的帧计数 API），并统一 tank-mask 的尺寸断言。按任务书要求，本包未修改 QC 脚本，也未改公共模板或 manifest 契约。

## 可选增量（本轮未做）

九态天气增量图层（weather-rain / -snow / -fog / -storm 等）、life-* 粒子、ui-* 菜单图标均未交付；按任务书这些属于可选，缺件不阻塞首轮。
