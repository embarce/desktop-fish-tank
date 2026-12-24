# 潮汐窗 · Lantern Tide 需求与版本更新文档（PRD）

> 本文是本项目的**需求与变更台账**：记录每个版本做了什么、为什么做、改了哪些文件、怎么验收，以及如何回退或基于任意版本开分支。
> 每次发版前更新「版本总览」并追加一节「版本详情」；发版时同步更新 `package.json`、`src-tauri/Cargo.toml`、`src-tauri/tauri.conf.json`、`src/components/settings.ts` 页脚，并打同名 Git tag。

---

## 1. 版本总览

| 版本 | 日期 | 定位 | Git 标记 | 说明 |
| --- | --- | --- | --- | --- |
| v0.1.0 | 2026-12-23 | 基线版 | tag `v0.1.0`、分支 `backup/v0.1.0` | 从 `embarce/desktop-fish-tank` 克隆的原始开源版本，未做功能改动 |
| v0.2.0 | 2026-12-24 | 客户端化与体验优化 | tag `v0.2.0` | 独立客户端窗口、潮汐匣可读性与返回修复、大像素时钟、可选水体水流、底部工具栏、版本与PRD体系 |

---

## 2. v0.1.0 · 基线版

**来源**：`https://github.com/embarce/desktop-fish-tank.git`，HEAD `697b705`。

**已有能力**：
- 透明无边框桌面挂件窗口，像素鱼群 / 守护龙 / 海龟 / 章鱼 / 泳者，石洞、海草、粉珊瑚栖位互动。
- CPU / 内存 / 磁盘驱动的水温与游动节奏，本地时间夜间作息，手动城市天气。
- 潮汐匣（文件引用托盘 + 可选字节副本）、剪贴板纯文本历史、系统状态曲线与内存整理，本机 SQLite 存储。

**保留方式**：`git tag v0.1.0` + `git branch backup/v0.1.0`。任何时刻可回退或基于此版本切分支。

---

## 3. v0.2.0 · 客户端化与体验优化（本次更新）

### 3.1 需求清单与实现

| # | 需求 | 实现方案 | 主要改动文件 |
| --- | --- | --- | --- |
| 1 | 增加「打开鱼缸客户端页面」：点击后打开独立客户端窗口，不变糊、可调整大小，作为正常客户端应用游玩 | 新增 Tauri 窗口 `client`（标准标题栏、可缩放、不透明深海背景、默认 960×840、最小 640×560）；前端 `?view=client` 复用鱼缸渲染与交互；按窗口尺寸计算整数倍缩放 `zoom = floor(min(w/320, h/280))` 居中显示 320×280 逻辑画布，配合 `image-rendering: pixelated` 保证任意尺寸下像素锐利；桌面挂件底部工具栏新增「打开鱼缸客户端页面」按钮 | `src-tauri/tauri.conf.json`、`src-tauri/src/lib.rs`（`open_client_window`）、`src-tauri/capabilities/default.json`、`src/main.ts`、`src/app/domain/bridge.ts`、`src/app/lib/dom.ts`、`src/components/tank.ts` |
| 2 | 潮汐匣文字太小看不清 | 潮汐匣改为 640×560 完整尺寸展开（不再压缩到 0.5× 的 320×280），标题 22px、文件行 14px、说明 11.5–13px、按钮 13px，行距与间距同步放大 | `src-tauri/src/window.rs`（`SHELF_SCALE = 1`）、`src/app/domain/bridge.ts`、`src/components/tank.ts` |
| 3 | 打开潮汐匣后点击「返回」回不去鱼缸（Esc 可以） | **根因**：macOS 原生 `NSEvent` 拖拽监视器在 0.5× 小窗下把右上角返回按钮区域判定为拖拽把手，吞掉了鼠标按下事件。修复：新增 `SHELF_OPEN` 原子标志，抽屉打开时放行事件，不再拦截；关闭时精确恢复打开前的窗口层级（此前固定恢复为 Floating，可能偏离用户原设置） | `src-tauri/src/window.rs`、`src-tauri/src/lib.rs`（`AppState.shelf_prev_layer`、`set_shelf_open`） |
| 4 | 电脑实时时间显示更明显、像素更多 | 启用并放大程序化点阵像素时钟（`paintClock`）：4× 逻辑像素的时:分:秒 + 2× 日期，带 1px 像素边框与阶梯阴影的深色底板，暖金/薄荷配色；DOM 时钟节点保留无障碍语义但不重复绘制 | `src/app/theme/art.ts`、`src/components/tank.ts` |
| 5 | 功能按钮碍眼，先放在鱼缸底部 | 右侧竖排工具栏改为底部横排居中；分隔线改为竖向；「抬头看水」标签上移避开工具栏；桌面挂件与客户端窗口统一使用底部工具栏，仍可用右上角箭头收起/展开 | `src/components/tank.ts` |
| 6 | 增加「是否显示鱼缸的水」开关，淡淡浅蓝 + 水流效果 | 设置页新增 `showWater` 开关（默认关闭，维持透明壁纸设计）；开启后在画布底层绘制淡淡的浅蓝分层水色（alpha 0.11–0.18）、断续水面线、缓慢漂移的像素水流带与细微上浮微粒；夜间自动压暗，减少动态时水流静止；设置变更实时同步到所有已打开窗口 | `src/app/domain/model.ts`、`src/app/domain/bridge.ts`、`src/app/theme/art.ts`（`paintWater`）、`src/components/settings.ts`、`src/components/tank.ts` |
| 7 | 备份当前版本号、本次更新增加版本号、提供回退与切分支能力 | 当前版本打 `v0.1.0` tag 并建 `backup/v0.1.0` 分支；本次整体升版至 `v0.2.0`（四处版本号同步）并打 `v0.2.0` tag；工作区根目录提供 `回退到v0.1.0.command` 一键回退脚本；操作手册见第 5 节 | Git tag / branch、`package.json`、`src-tauri/Cargo.toml`、`src-tauri/tauri.conf.json`、`src/components/settings.ts`、`回退到v0.1.0.command` |
| 8 | 维护需求功能更新文档（PRD） | 建立本文件，记录版本台账、需求实现、验收方式与回退指南 | `docs/PRD.md` |

### 3.2 验收标准

- 点击底部「打开鱼缸客户端页面」弹出独立窗口，可自由拖拽缩放；放大缩小时鱼、礁石、时钟均保持硬像素边缘，不模糊；可喂食、点水、点栖位、开关水声、打开潮汐匣与设置。
- 打开潮汐匣后文字清晰；点击右上角返回按钮立即回到鱼缸，窗口层级恢复为打开前的状态；Esc 仍可返回。
- 鱼缸顶部的大号点阵时:分:秒与日期清晰醒目，随系统时间每秒更新。
- 所有功能按钮位于鱼缸底部，不再遮挡右侧水面；右上角仍可折叠工具栏。
- 设置中打开「显示鱼缸里的水」后呈现淡淡浅蓝色与缓慢水流；关闭后恢复完全透明背景；切换即时生效且重启保留。
- `npm run check` 通过；`npm run desktop:dev` 启动正常，无 Rust/TypeScript 报错。

### 3.3 已知边界

- 客户端窗口的缩放采用整数倍居中，因此非整数倍尺寸周围会留深海色留白（这是保证像素锐利的取舍）。
- 潮汐匣展开时桌面挂件窗口临时变为 640×560，返回后恢复用户此前选择的桌宠/标准尺寸与位置。
- 原始浏览器回归测试 `tests/browser/tank.spec.ts` 基于 v0.1.0 的右侧工具栏与可见 DOM 时钟坐标，v0.2.0 布局变更后需按新布局更新断言。

---

## 4. 后续版本模板（复制后填写）

```markdown
## vX.Y.Z · 一句话主题（YYYY-MM-DD）

### 需求与实现
| # | 需求 | 实现方案 | 主要改动文件 |
| --- | --- | --- | --- |
| 1 | ... | ... | ... |

### 验收标准
- ...

### 已知边界 / 回退说明
- ...
```

---

## 5. 版本管理操作手册

所有命令在 `desktop-fish-tank` 目录下执行。

### 5.1 查看版本与历史

```sh
git tag -l -n1          # 列出所有版本标签及说明
git branch -a           # 列出所有分支
git log --oneline -10   # 查看提交历史
```

### 5.2 回到某个版本（回退）

一键回退到 v0.1.0：双击工作区根目录的 `回退到v0.1.0.command`。

手动回退到任意版本（以 v0.1.0 为例）：

```sh
git checkout v0.1.0
```

> 这是「分离 HEAD」状态，只用于查看或临时运行；若要继续改代码，建议用下面的切分支方式，避免丢失提交。

### 5.3 将某个版本拿出一个分支（推荐）

```sh
git checkout -b feature/from-v0.1.0 v0.1.0
```

这样会在 `v0.1.0` 的基础上新建 `feature/from-v0.1.0` 分支，不影响 `master` 和 `v0.2.0`。以后想基于任意版本做实验，把 `v0.1.0` 换成对应 tag 即可（如 `v0.2.0`）。

### 5.4 发布新版本

```sh
# 1. 同步升级 package.json / src-tauri/Cargo.toml / src-tauri/tauri.conf.json / settings.ts 页脚
# 2. 更新本 PRD 文档
npm run check
git add -A && git commit -m "feat: vX.Y.Z 简述"
git tag -a vX.Y.Z -m "vX.Y.Z 简述"
```
