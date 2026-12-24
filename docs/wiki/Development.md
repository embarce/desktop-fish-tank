# 开发与贡献

语言切换：**简体中文** · [English](https://github.com/embarce/desktop-fish-tank/blob/master/docs/wiki/en/Development.md)

PR 欢迎一切形式的改进：代码清理、Bug 修复、性能、跨平台支持、测试、像素动画与文档。本项目以 [MIT License](https://github.com/embarce/desktop-fish-tank/blob/master/LICENSE) 发布，提交 PR 即视为同意 contribution 按 MIT 授权。

## 环境

- Node.js 24+ / npm 11+
- Rust stable（[rustup](https://rustup.rs)）
- macOS 用于原生构建；Windows / Linux 构建与实机验收仍待完善

`scripts/desktop-run.mjs` 会自动寻找 `~/.cargo/bin`、Homebrew 与现有 `PATH` 中的 Cargo，无需手动改 shell 配置。

## 本地运行

```sh
npm install
npm run desktop:dev   # 原生 Tauri 窗口（首次编译 Rust）
npm run dev           # 浏览器预览，仅用于 UI 调试
```

## 目录结构

| 路径 | 职责 |
| --- | --- |
| `src/app/domain/` | 可独立测试的系统映射、鱼群物理、龙门进化、栖位几何与文案 |
| `src/app/theme/` | 程序化像素绘制源 `art.ts` 与品牌图标源 `logo.ts` |
| `src/components/` | 鱼缸、潮汐匣、设置与日常窗口 |
| `src/assets/art/` | 由绘制源导出的 19 槽 WebP 像素包 |
| `src-tauri/src/` | Tauri 入口、系统采样、SQLite、剪贴板、文件托架、窗口层级 |
| `src-tauri/capabilities/` | 最小权限配置 |
| `docs/` | 架构、造景、进化、HUD、验收、美术任务书与 Wiki 文档源 |
| `tests/` | 领域单测与 Playwright 浏览器回归 |
| `scripts/` | 像素包与图标导出/质检脚本 |

## 测试与校验

```sh
npm run check          # TypeScript + 生产构建 + 领域单测 + Rust 宿主测试
npx playwright install chromium-headless-shell   # 首次浏览器回归前
npm run test:browser   # 重建并验证可见/可操作区域
cargo test --lib --manifest-path src-tauri/Cargo.toml
npm run check:art      # 校验 19 槽像素包
npm run check:logo     # 校验品牌图标逐像素一致
node scripts/gen-pixel-pack.mjs   # 从 art.ts 重新导出像素包
npm run art:logo       # 从 logo.ts 重新导出图标
```

标了 `#[ignore]` 的 Rust 测试会真实读写系统剪贴板或执行 `/usr/sbin/purge`，运行前请备份剪贴板：`cd src-tauri && cargo test --lib -- --ignored --test-threads=1`。

## 美术与边界约定

- 像素逻辑规格 **320×280**，2× 渲染到 640×560；桌宠模式 0.5×（320×280），只按 0.5 / 1 两档显示以保持锐利。
- 修改美术请编辑 `art.ts` / `logo.ts` 并用 `scripts/` 中的脚本重新导出，不要手改导出图片。
- 造景几何与文案的唯一来源是 `src/app/domain/scenery.ts`；像素绘制唯一来源是 `art.ts`；Tauri capabilities 保持最小权限。
- 美术交付规范见 [美术交付任务书](https://github.com/embarce/desktop-fish-tank/blob/master/docs/art/%E7%BE%8E%E6%9C%AF%E4%BA%A4%E4%BB%98%E4%BB%BB%E5%8A%A1%E4%B9%A6.md) 与 [manifest.schema.json](https://github.com/embarce/desktop-fish-tank/blob/master/docs/art/manifest.schema.json)。

## PR 流程

1. Fork 并创建主题分支（`fix/...`、`feat/...`、`docs/...`），保持改动聚焦。
2. 运行 `npm run check`；涉及 UI 时再跑 `npm run test:browser`；涉及美术时补跑 `npm run check:art` / `npm run check:logo`。
3. PR 描述说明**改了什么、为什么、如何验证**，视觉改动附前后截图。
4. 不确定是否符合方向时，先开 Issue 讨论。

## 想上手？这些方向优先

- Windows 剪贴板文本监听/写回、Windows 潮汐匣文件拾取、Linux 剪贴板与内存整理
- 自动避让 Dock 可见边界、窗口层级边界情况、0.5× / 1× 像素锐度
- 领域/桥接边界重构、类型收紧、补充单测与浏览器回归
- 新增同网格居民物种、翻译与文档完善

更详细的架构与验证记录见 [ARCHITECTURE.md](https://github.com/embarce/desktop-fish-tank/blob/master/docs/ARCHITECTURE.md)、[VALIDATION.md](https://github.com/embarce/desktop-fish-tank/blob/master/docs/VALIDATION.md) 与 [NEXT.md](https://github.com/embarce/desktop-fish-tank/blob/master/docs/NEXT.md)。
