# 潮汐窗 · Lantern Tide

> 放在桌面角落的一小片像素礁石。

[![Tauri 2](https://img.shields.io/badge/Tauri-2.0-24C8D8?logo=tauri&logoColor=white)](https://tauri.app)
[![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org)
[![版本](https://img.shields.io/badge/version-0.2.2-f2ca84)](docs/release/NOTES_v0.2.2.md)
[![平台](https://img.shields.io/badge/platform-macOS%20%7C%20Windows%20(未签名)-lightgrey)](docs/release/INSTALL.md)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

[English](README.md) | 简体中文

<p align="center">
  <img src="docs/screenshots/tank-preview.png" alt="潮汐窗像素礁石、鱼群、龙门、盘龙柱与 HUD" width="640" />
</p>
<p align="center"><sub>浏览器 2× 预览（模拟读数）：鱼群、龙门、可移动的海螺与盘龙柱，以及实时 HUD。</sub></p>

潮汐窗是一款放在桌面角落的透明像素水族箱，使用 **Tauri 2**、**TypeScript** 与 **Canvas** 构建。壁纸上浮着一片自绘像素礁石：鱼群、海龟、章鱼、原创像素泳者、龙鲤、可选的守护龙「阿曜」、呼吸贝壳、海马、天气和实时时钟都在这里生活。Rust 负责本机系统采样与持久化；画面由 `src/app/theme/art.ts` 直接绘制，并导出为 25 槽 WebP 美术包。

全部美术均为原创程序化像素绘制，不使用外部委约商业素材，也不复制任何动漫或游戏角色。

## 功能亮点

- **会生活的礁石与居民** — 可养单条居民，也可养同种或混合小鱼群（最多混养 6 种）；包含鱼、海龟、章鱼、原创泳者、不占混养名额的龙鲤，以及解锁后可选的守护龙「阿曜」。居民会群游、爆发滑行、选择性抢食、受惊躲藏；夜里不睡，在暖色夜灯下放慢节奏陪你（夜航），喂食、点击与栖位照常，并使用石洞、海草和粉珊瑚三个栖位。 光标停在水中时胆大的鱼会凑近看看、慢移时伴游一段；点名字标签鱼会真的转身摆尾；很久没喂时会有鱼游到水面抬头张望、聚拢讨食（只添情绪，不改数值）。设置改动会实时同步到已打开的鱼缸窗口。
- **鱼跃龙门与重温** — 龙鲤从鱼苗开始，在开缸 15 / 40 分钟长成鲤鱼和金鲤，满一小时后即可迎门。轻点龙门，观看跃门、烟花并解锁阿曜；首次解锁后，设置页的 **准备鱼跃龙门** 可让已解锁玩家直接重温完整仪式，不必再等一小时。
- **物种志与进化** — 独立「物种志」窗口包含 8 条系统物种线、28 个形态、4 条分支线和 11 项成就。个体拥有跨形态保留的进化等级 Lv.1–5、实际体型、活力 / 灵性 / 亲和三项特质、培养重点、只追加的进化历史和旧形外观回响。进化永远由玩家确认；满足条件的在缸居民可以按名册顺序播放连续进化仪式。
- **自定义物种工坊** — 可导入 PNG / WebP / JPEG 并在本机完成抠图、16 色量化和三帧起伏；也可用可复现的规则起稿器生成起点，或在 32×32、16 色编辑器里手绘。支持 2–5 个形态、有限条件表单、不可变版本、逐只迁移，以及本机 `.tidespecies` 导出/导入。外部图像模型只是可选起稿方式，必须由用户勾选确认并点击后才会请求。
- **造景方案工坊** — 提供五套初始方案、四种水体主题、六种内置装饰、本机自定义三帧装饰，每套最多 24 个装饰；神奇海螺、两根盘龙柱和沉船可移动或取消，沉船还可切换前后景、缩放与翻转。方案可保存并即时应用到鱼缸，也可导入/导出 `.tidescenery`。石洞、海草、粉珊瑚三个生态栖位与顶部龙门保持固定。
- **随系统状态变化的水** — CPU 驱动水流，内存驱动水压与水雾，可信的 CPU/SoC 温度或系统热状态驱动暖水与沸腾气泡，电量驱动潮位，磁盘可用量驱动礁床微光。读不到的数据保持中性，绝不把未知画成 0。点击状态牌可查看真实读数与来源；设置里也可关闭「随系统状态变化」。
- **神奇海螺** — 点礁石上的金色海螺打开独立 380×500 对话窗。可配置任意 OpenAI 兼容的 `http/https` 接口、读取模型、调整回答长度与温度，并附加最多 3 张图片。正式版 API Key 存入系统凭据库；对话只留在内存，不会自动注入鱼缸、剪贴板或系统数据。
- **潮汐专注与潮声** — 点击时钟可运行 15 / 25 / 50 分钟专注；完成后龙门落下一颗黄金鱼粮，并增加 25% 潮光（每天前四次计入，累计 100% 解锁永久金鳞）。潮声是本机 Web Audio 五轨混音台：深海暗流、水面雨滴、气泡咕噜、暖噪和稀疏琴音，带总音量、五个预设、暖噪材质与交互轻响；默认仍然静音。
- **潮汐匣、引潮台与快捷处理** — 潮汐匣把剪贴板历史和文件引用托架放在一起，并支持把本地文件直接拖入；拖入只登记引用，复制字节仍须明确点击「存入副本」。引潮台与快捷键（`C`、`Ctrl/⌘ K`、`T`、`G`、`S`、`?`）集中管理剪贴板、文件与常用动作。可选的剪贴板快捷处理只在点击后把报错、英文段落或长文交给海螺，并把结果写回剪贴板。
- **语言与安静的额外功能** — 已接入的界面文案可跟随系统语言，也可在简体中文与 English 之间实时切换，且不会自动翻译用户内容。每日「鱼鱼的内心戏」默认使用本地中英文模板；「允许海螺模型润色」是单独显式开启的选项，只发送白名单粗粒度档位。可选的「文字浮游生物」不需要额外系统权限：复用剪贴板监听，每累计复制 5 次文字落下一粒，只在内存里计数。
- **统一像素界面** — 鱼缸 HUD、潮汐匣、设置、神奇海螺、物种志与造景工坊共用深海色板、2px 硬边框、阶梯投影和 16×16 像素图标。Silkscreen 用于像素标签和数字，Noto Serif SC 与 Bricolage Grotesque 用于长文，均随应用自托管。

## 开始使用

### 环境要求

- Node.js 24.14+ / npm 11.11+
- 通过 [rustup](https://rustup.rs) 安装的 Rust stable
- macOS 是主要桌面目标。CI 也会构建未签名的 Windows NSIS 安装包，但尚未在真实 Windows 机器完成端到端验收；Linux 构建尚未验证。

`desktop:dev` 和 `desktop:build` 会在 `~/.cargo/bin`、Homebrew 或现有 `PATH` 中寻找 Cargo，无需手动修改 shell 配置。

```sh
npm install
npm run desktop:dev   # 原生 Tauri 窗口（首次会编译 Rust）
npm run dev           # 浏览器预览，仅用于 UI 调试
```

### 操作与快捷键

鱼缸快捷键只在鱼缸窗口获得焦点时生效，不是系统级全局热键。

| 输入 | 动作 |
| --- | --- |
| `F` | 撒一小撮鱼食（最多 14 粒） |
| `M` | 开关潮声 |
| `Shift M` | 打开设置（潮声混音台在其中） |
| `C` | 打开引潮台的剪贴板页 |
| `Ctrl/⌘ K` | 打开引潮台的动作页 |
| `T` | 打开或收起潮汐专注 |
| `G` | 打开或唤回神奇海螺 |
| `S` | 打开或合上潮汐匣 |
| `?` | 打开引潮台动作页 |
| `Esc` | 关闭当前面板或潮汐匣 |
| 拖动右上角拖拽点 / 左上品牌徽章 | 移动窗口 |
| 拖拽点旁的小箭头 | 收起 / 展开右侧照料竖栏（会记住） |
| 右侧照料竖栏 | 喂食、声音、潮汐匣、窗口层级、物种志、设置、收起鱼缸 |
| 悬停 / 点击居民、造景、水面或栖位 | 查看名称与说明、触发涟漪与气泡、邀请或请出躲藏的居民 |

图钉按钮会在「浮在普通窗口上方」与「普通窗口层级」之间切换。macOS 自动避让 Dock 仍待实现。

## 项目地图

```text
src/app/domain/          纯函数领域层：栖息地映射、物种/进化、造景、专注、声音、每日鱼语与鱼群物理
src/app/theme/           程序化像素引擎（art.ts）、物种/造景绘制与品牌图标
src/app/i18n.ts          类型化中英文消息与旧界面的实时 DOM 翻译
src/components/          鱼缸、潮汐匣、设置、神奇海螺、物种志与造景工坊
src/styles/index.css     共享深海色板与自托管字体变量
src/assets/art/          导出的 25 槽 WebP 美术包（manifest + assets/art/**.webp，0.5.0）
src-tauri/src/           Tauri 宿主、系统采样、SQLite、剪贴板、潮汐匣、海螺、输入计数与窗口逻辑
src-tauri/capabilities/  最小窗口权限
docs/                    架构、发布说明、隐私、硬件映射、物种、造景与验收文档
tests/                   领域单测 + Playwright DOM 交互回归
scripts/                 像素包、图标导出与桌面启动辅助脚本
```

架构边界见 [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)。各功能契约见 [docs/HARDWARE_MAPPING.md](docs/HARDWARE_MAPPING.md)、[docs/SPECIES_EVOLUTION.md](docs/SPECIES_EVOLUTION.md)、[docs/SCENERY_STUDIO.md](docs/SCENERY_STUDIO.md)、[docs/CONCH.md](docs/CONCH.md)、[docs/PORTER.md](docs/PORTER.md)、[docs/I18N.md](docs/I18N.md)、[docs/BEHAVIORAL_LOOP.md](docs/BEHAVIORAL_LOOP.md) 与 [docs/SENSING_SIGNALS.md](docs/SENSING_SIGNALS.md)。

## 验证

```sh
npm run check          # TypeScript/生产构建 + 领域单测 + Rust 宿主测试
npx playwright install chromium-headless-shell   # 首次跑浏览器回归前执行一次
npm run test:browser   # 重建后验证可见与可交互区域
npm run desktop:build  # 生产桌面安装包（正式签名需额外配置）

cargo test --lib --manifest-path src-tauri/Cargo.toml   # Rust 数据层/剪贴板/托架单测
npm run check:art      # 校验 25 槽像素包：帧数、alpha、色板与尺寸预算
npm run check:logo     # 校验导出图标与 16px/32px 像素母版一致
node scripts/gen-pixel-pack.mjs   # 从 art.ts 重新导出 src/assets/art
npm run art:logo       # 重新导出 favicon、Tauri 图标、.icns / .ico
```

标了 `#[ignore]` 的三项 Rust 测试会真正读写系统剪贴板或运行 `/usr/sbin/purge`；请先备份剪贴板，再用 `cd src-tauri && cargo test --lib -- --ignored --test-threads=1` 单独运行。覆盖范围与已知缺口见 [docs/VALIDATION.md](docs/VALIDATION.md)。

## 隐私与本机数据

偏好保存在 `aquarium.json`。运行数据保存在应用数据目录的 `lantern-tide.sqlite3`（WAL，文件权限 `0600`）：

- `metrics_history` — 最近 24 小时、最多 20000 行的 CPU / 内存 / 磁盘数值采样。
- `clipboard_history` — macOS 纯文本历史，最多 200 条、单条不超过 64 KB，可暂停与清空；内容未加密，只依赖用户目录与文件权限保护。
- `shelf_files` — 潮汐匣文件引用与显式存入副本的登记信息。
- `species_state`、`species_catalog`、`fish_creatures`、`scenery_designs`、`scenery_meta` — 物种志快照、不可变物种版本、个体、造景方案与当前应用方案。
- `meta` — 剪贴板暂停标记、专注 / 潮光状态与数据库结构标记等小型本地状态。

地点默认先按 IP 做一次城市级粗定位（可在设置关闭，会把 IP 交给 ipwho.is / ipinfo.io），也可以手动搜索全球城市；想要更准时由你点击「授权精确定位」向系统申请一次位置权限，不后台持续定位。天气由 Open‑Meteo 获取；没有遥测或隐式上传。神奇海螺的对话与图片只存在内存，不写入 SQLite。所有联网模型路径都需要明确操作或显式开启：海螺对话、点击后的剪贴板快捷处理、可选的鱼语模型润色，以及确认后的外部图像起稿。文字浮游生物只在内存中按已接受的复制事件计数，不额外读取或保存剪贴板内容，也不联网。「深海漂流瓶」弱社交概念仍暂缓，不属于 v0.2.2。详见 [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) 与 [docs/CREDITS.md](docs/CREDITS.md)。

## 文档

- [v0.2.2 发布说明](docs/release/NOTES_v0.2.2.md) · [v0.2.1](docs/release/NOTES_v0.2.1.md) · [v0.2.0](docs/release/NOTES_v0.2.0.md)
- [安装与运行说明（未签名包）](docs/release/INSTALL.md) — macOS / Windows 首次打开与放行步骤
- [发布流程](docs/release/RELEASING.md) — 本地跨平台打包与 GitHub Actions 工作流
- [Wiki 文档入口](docs/wiki/Home.md)：[功能指南](docs/wiki/Features.md) · [常见问题](docs/wiki/FAQ.md) · [开发与贡献](docs/wiki/Development.md) · [语言索引](docs/wiki/README.md)

## 参与贡献

**欢迎提交 PR。** 无论是清理代码、修复问题、优化性能、补充测试、改进跨平台支持、打磨像素动画还是完善文档，都可以先开 issue 或直接提交 pull request。

### 适合入手的方向

- **跨平台缺口**：Windows 剪贴板文本监听/写回（文字浮游生物复用同一监听）、潮汐匣 Windows 文件拾取、Linux 剪贴板与系统内存整理。
- **桌面细节**：macOS 自动避让 Dock、窗口层级边界情况，以及 0.5× / 1× 像素清晰度。
- **代码质量**：领域层 / 桥接层边界重构、类型收紧，以及领域、Rust 与浏览器回归测试。
- **内容与本地化**：沿用同一逻辑像素网格的新居民、翻译覆盖和文档修正。

### 提交 PR 前

1. Fork 仓库并创建主题分支（`fix/...`、`feat/...`、`docs/...`）。
2. 保持改动聚焦——小而清晰的 PR 最容易审阅和合并。
3. 运行 `npm run check`；涉及界面或浏览器行为时再运行 `npm run test:browser`。涉及美术时运行 `npm run check:art` / `npm run check:logo`。
4. 像素美术改 `src/app/theme/art.ts`（或 `logo.ts`），再用 `scripts/gen-pixel-pack.mjs` / `scripts/gen-logo.mjs` 重新导出；不要手改生成的 WebP/PNG。
5. 遵守文档边界：物种规则在 `src/app/domain/species.ts`，栖息地映射在 `habitat.ts`，造景方案在 `scenery-design.ts`，原生权限保持最小。
6. 在 PR 说明中写清 **改了什么、为什么改、如何验证**；视觉改动请附前后截图。

在 issue 和 review 中保持友善、具体。如果不确定某个想法是否合适，先开 issue 讨论。

## 许可

本仓库以 [MIT License](LICENSE) 开源。提交 pull request 即表示你同意贡献同样以 MIT 许可发布。第三方依赖、自托管字体（SIL OFL）与 Open‑Meteo 数据（CC BY 4.0）遵循各自条款，详见 [docs/CREDITS.md](docs/CREDITS.md)。
