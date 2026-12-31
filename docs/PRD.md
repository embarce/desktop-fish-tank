# 潮汐窗 · Lantern Tide 需求与版本更新文档（PRD）

> 本文是本项目的**需求与变更台账**：记录每个版本做了什么、为什么做、改了哪些文件、怎么验收，以及如何回退或基于任意版本开分支。
> 每次发版前更新「版本总览」并追加一节「版本详情」；发版时同步更新 `package.json`、`src-tauri/Cargo.toml`、`src-tauri/tauri.conf.json`、`src/components/settings.ts` 页脚，并打同名 Git tag。

---

## 1. 版本总览

| 版本 | 日期 | 定位 | Git 标记 | 说明 |
| --- | --- | --- | --- | --- |
| v0.1.0 | 2026-12-23 | 基线版 | tag `v0.1.0`、分支 `backup/v0.1.0` | 从 `embarce/desktop-fish-tank` 克隆的原始开源版本，未做功能改动 |
| v0.2.0 | 2026-12-24 | 客户端化与体验优化 | tag `v0.2.0` | 独立客户端窗口、潮汐匣可读性与返回修复、大像素时钟、可选水体水流、底部工具栏、版本与PRD体系 |
| v0.3.0 | 2026-12-24 | 精致交互与全功能入口 | tag `v0.3.0` | 细腻点阵时钟缩小 30%、工具栏右上角小按钮与收起沉底、全功能右键菜单、移除移动按钮改为长按拖动；原生长按监视器存在重入崩溃，已由 v0.3.1 修复 |
| v0.3.1 | 2026-12-24 | 长按拖动稳定性修复 | tag `v0.3.1` | 修复长按监视器 `RefCell already borrowed` 崩溃，并让短按补发 mouseDown 事件使点击正常触发 |
| v0.3.2 | 2026-12-24 | 长按拖动真正生效 | tag `v0.3.2` | 原生监视器改为被动记录真实 mouseDown、不再吞事件；前端长按 320ms 触发原生 `performWindowDragWithEvent:`，拖动窗口真正可移动 |
| v0.3.3 | 2026-12-24 | 右键菜单时间开关 | tag `v0.3.3` | 右键菜单新增「隐藏时间 / 显示时间」，同步隐藏画布点阵时钟与状态栏时间，并在设置页提供开关、偏好持久化 |
| v0.3.4 | 2026-12-24 | 长按拖动彻底重构 | tag `v0.3.4` | 长按判定与 `performWindowDragWithEvent:` 启动改在 macOS 原生事件流内完成，消除前端 IPC 往返与暂存 mouseDown 被清空的竞态；官方 `start_dragging()` 作为兜底 |
| v0.3.5 | 2026-12-24 | 悬停说明与菜单高亮修复 | tag `v0.3.5` | 功能栏每个按钮 hover 显示简要说明（自动钳制在窗口内）；右键菜单高亮改由实时指针坐标驱动，修复 `:hover` 样式卡在单项、移到其他项不更新的问题 |
| v0.3.6 | 2026-12-24 | 工具栏开关按钮位置尺寸统一 | tag `v0.3.6` | 展开/收起按钮移出工具栏独立定位，收起时只隐藏工具栏本体，按钮的位置与大小在三种尺寸模式下保持完全一致 |
| v0.3.7 | 2026-12-24 | 按下即拖，取消长按等待 | tag `v0.3.7` | 原生在真实 `LeftMouseDown` 同步启动 `performWindowDragWithEvent:`，前端按指针悬停实时同步可拖区域，移除 260ms 长按与 420ms 兜底定时器；按钮/菜单/抽屉点击不受影响 |
| v0.4.0 | 2026-12-25 | 右侧系统指标 + 上方行为提示 | tag `v0.4.0` | 鱼缸右侧新增固定 150px 实时面板（CPU / GPU / 网络上下行 / 内存），鱼缸上方新增固定 44px 行为提示带；两者均在鱼缸本体之外，不遮挡画布；macOS GPU 占用经 IOReport 免 root 采集，网络速率按网卡累计字节差分 |
| v0.4.1 | 2026-12-25 | 系统指标改底部两行紧凑栏 | tag `v0.4.1` | 系统监控从右侧 150px 竖排面板移至鱼缸底部固定 44px 两行栏（第一行 CPU / GPU，第二行 网络 / 内存），去掉卡片与进度条，仅保留标签+数值+负载色阶；窗口更小巧，画布与提示带仍零遮挡 |
| v0.2.3 | 2026-12-26 | 合并上游 v0.2.2 并贴合版本序列 | tag `v0.2.3`、分支 `sync/upstream-v0.2.2` | 在 `sync/upstream-v0.2.2` 分支合并作者 v0.2.2（专注/潮声混音/物种志/造景工坊/双语/鱼类低语/海螺/引潮台/拖放等），并重新落回本地定制：独立客户端窗口、细点阵时钟与时间开关、淡蓝水体开关、底部工具栏与折叠按钮、悬停说明与全功能右键菜单、按下即拖、底部两行系统指标栏与上方行为提示带；版本号从 v0.4.1 对齐为上游序列的 v0.2.3 |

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
- 原始浏览器回归测试 `tests/browser/tank.spec.ts` 基于 v0.1.0 的右侧工具栏与可见 DOM 时钟坐标，v0.2.0 布局变更后需按新布局更新断言（已在 v0.3.0 完成同步）。

---

## 4. v0.3.0 · 精致交互与全功能入口

### 4.1 需求清单与实现

| # | 需求 | 实现方案 | 主要改动文件 |
| --- | --- | --- | --- |
| 1 | 时间像素更多、更细腻，时间区域再小 30% 左右 | v0.2.0 把 5×7 点阵直接放大 4 倍，只是「大块像素」。新增 7×9 单线细笔画点阵 `FONT_FINE`，以 2× 绘制（笔画 2px 而非 4px），数字轮廓更细腻；日期沿用 3×5 点阵 2×。时钟底板由 173×54 缩至 120×39（宽 -31%、高 -28%），整体更精致不抢戏 | `src/app/theme/art.ts`（`FONT_FINE`、`paintClock`、`fontWidth`） |
| 2 | 展开收起按钮放在功能工具栏右上角，小按钮即可；收起后按钮沉到底部 | 移除右上角 40×40 折叠按钮，改为工具栏内部右上角 18×18 小箭头（图标 10px，客户端 20×20）；收起时仅隐藏功能按钮行，工具栏整体缩小为 22×22 小按钮并下沉至窗口底部，仍可见可点（0.5× / 1× / 客户端均适配） | `src/components/tank.ts`（DOM 结构、rail CSS、pet/client 适配） |
| 3 | 所有功能都支持在右键菜单找到 | 新增像素风右键菜单 `.tank-menu`（fixed 定位、自动避开视口边缘、Esc 或点击外部关闭）：撒鱼食、水声开关、显示/隐藏水体、认识附近的小家伙、潮汐匣（打开/返回）、从剪贴板拾取、复制文件清单、打开客户端窗口、窗口层级置顶、日常与设置、收起/展开工具栏、收好鱼缸/关闭客户端，覆盖工具栏全部按钮、设置页水体开关与潮汐匣常用动作 | `src/components/tank.ts`（`menuEntries`、`openMenu`、`closeMenu`、CSS） |
| 4 | 去掉右上角移动按钮，长按鱼缸 / 长按功能栏空白区域即可拖动 | 删除 `.drag-grip` 与顶部立即拖动监听。macOS 原生本地事件监视器重写为「长按判定」：左键按下先暂存真实 `NSEvent`（320ms 阈值）——短按在 mouseUp 前重投递该事件，点击/按钮/右键菜单完全不受影响；长按后首次移动则把真实 mouseDown 交给 `performWindowDragWithEvent`，由 Window Server 启动原生拖动（避免异步 IPC 合成事件导致的 `Window move completed without beginning`）。前端按指针位置实时同步 `DRAG_ARMED`，仅在画布、工具栏空白、顶部 HUD 空白启用，按钮/抽屉/菜单区域禁用；抽屉打开时继续由 `SHELF_OPEN` 全局屏蔽 | `src-tauri/src/window.rs`（`DRAG_ARMED`、`install_drag_monitor`）、`src-tauri/src/lib.rs`（`arm_tank_drag`、`begin_tank_drag`）、`src/app/domain/bridge.ts`、`src/components/tank.ts`（`syncArm`） |

### 4.2 验收标准

- 顶部时钟笔画更细（2px 逻辑像素），底板宽度较 v0.2.0 缩小约 31%，每秒更新且仍清晰可读。
- 工具栏右上角小按钮可收起/展开；收起后仅剩底部一个小按钮，点击可恢复；刷新后记住偏好。
- 在鱼缸任意处（含客户端窗口）右键，菜单涵盖全部功能，点击后立即生效；抽屉打开时菜单额外包含拾取与复制清单。
- 不再出现右上角拖动手柄；短按水面仍有涟漪/栖位互动，长按鱼缸或工具栏空白区域后移动即可拖动窗口；长按按钮或抽屉内不会误拖。
- `npm run check` 与 `npx playwright test` 全通过；`npm run desktop:dev` 实机启动无报错。

### 4.3 已知边界

- 长按拖动阈值为 320ms；按住超过阈值后若未移动便松开，仍会补发按下的事件，作为一次正常点击处理。
- 右键菜单在 0.5× 桌宠小窗内可能高于窗口，已限制最大高度并可滚动；超出窗口边界时菜单由 `fixed` 定位在屏幕可视范围内显示。
- 客户端窗口带系统标题栏，直接拖动标题栏即可，未启用长按拖动。

---

## 5. v0.3.1 · 长按拖动稳定性修复

### 5.1 问题与修复

| # | 问题 | 根因 | 修复方案 | 改动文件 |
| --- | --- | --- | --- | --- |
| 1 | 实机交互时 Rust 主线程崩溃：`thread 'main' panicked at src/window.rs:110:39: RefCell already borrowed` | `follow_block` 在持有 `hold.borrow_mut()` 期间调用 `NSApplication.sendEvent:` / `performWindowDragWithEvent`，AppKit 同步重入 `down_block` 时再次 `borrow_mut()`；同时补发的 mouseDown 会被 `down_block` 再次拦截暂存，导致短按丢失按下事件 | ① 在 `follow_block` 中先取出 `down`/`held` 并立即释放 `RefCell` 借用，再调用任何 AppKit 方法；② 新增 `Hold.replaying` 标志，补发事件期间 `down_block` 直接放行，保证 webview 收到完整 mouseDown + mouseUp；③ `down_block` 同样缩小借用作用域 | `src-tauri/src/window.rs`（`install_drag_monitor`） |
| 2 | 四处版本号与 PRD 台账同步 | 修复发版需要可回退的稳定版本 | 升版至 `v0.3.1` 并打 tag，保留 `v0.3.0` 作为历史记录 | `package.json`、`src-tauri/Cargo.toml`、`src-tauri/tauri.conf.json`、`src/components/settings.ts`、`docs/PRD.md` |

### 5.2 验收标准

- 短按水面、栖位、工具栏按钮、右键菜单均正常触发；长按后拖动窗口不崩溃。
- `cargo check`、`npm run check`、`npx playwright test` 通过；`npm run desktop:dev` 实机启动无 panic。
- `v0.3.0` 及之前所有 tag 与回退脚本保持可用；需要稳定版时优先使用 `v0.3.1`。

---

## 6. v0.3.2 · 长按拖动真正生效

### 6.1 问题与修复

| # | 问题 | 根因 | 修复方案 | 改动文件 |
| --- | --- | --- | --- | --- |
| 1 | 用户反馈「拖动鱼缸没有实现」：长按后移动窗口不动 | v0.3.1 的本地事件监视器扣住 `LeftMouseDown`，直到首次 `LeftMouseDragged` 才调用 `performWindowDragWithEvent` 并吞掉该拖动事件；AppKit 的原生拖动跟踪循环拿不到后续 mouseDragged，窗口不会移动。另外 Vite 开发服务长时间运行后沙箱 IPC 握手过期返回 500，页面可能空白 | ① 原生监视器改为**被动记录**：只 retain 真实 `LeftMouseDown`，对 `LeftMouseDown/Up/Dragged` 一律原样放行，绝不拦截或重放；② 前端在可拖拽区域 `pointerdown` 后启动 320ms 定时器，移动超过 6px、松开、取消、右键或切换抽屉时取消；③ 长按到时调用 `begin_tank_drag`，Rust 从主线程把记录的真实 mouseDown 交给 `performWindowDragWithEvent:`，并保留 `NSApp.currentEvent()` 兜底；④ 重启过期的开发服务 | `src-tauri/src/window.rs`（`install_drag_monitor`、`begin_drag`）、`src-tauri/src/lib.rs`（`begin_tank_drag`）、`src/components/tank.ts`（长按时序与取消）、`src/app/domain/bridge.ts` |
| 2 | 版本同步 | 修复发版 | 四处版本号升至 `v0.3.2` 并打 tag | `package.json`、`src-tauri/Cargo.toml`、`src-tauri/tauri.conf.json`、`src/components/settings.ts`、`docs/PRD.md` |

### 6.2 验收标准

- 短按水面/按钮/右键菜单均正常，不触发拖动；长按鱼缸画布或工具栏空白约 0.32 秒后移动，窗口随鼠标移动。
- 移动超过 6px、松开、打开右键菜单或进入潮汐匣时取消长按，不会误拖。
- `npm run check`（37 单测 + Rust 几何测试）、`cargo check`、`npx playwright test`（16 通过 1 跳过）全通过；前端长按 IPC 触发与取消逻辑经自动化验证。

---

## 7. v0.3.3 · 右键菜单时间开关

### 7.1 需求与实现

| # | 需求 | 实现方案 | 主要改动文件 |
| --- | --- | --- | --- |
| 1 | 右键菜单增加一个显示/隐藏时间 | 菜单项「隐藏时间 / 显示时间」（带勾选态）切换 `settings.showClock`，同步控制画布点阵时钟绘制、状态栏时间文本与 `data-clock` 状态；切换后保存偏好，重启仍生效；设置页同步加入「显示鱼缸时间」开关并响应设置变更事件 | `src/components/tank.ts`、`src/components/settings.ts`、`src/app/domain/model.ts`、`src/app/domain/bridge.ts` |
| 2 | 版本同步与回归 | 四处版本号升至 `v0.3.3`，更新右键菜单浏览器回归断言并打 tag | `package.json`、`src-tauri/Cargo.toml`、`src-tauri/tauri.conf.json`、`src/components/settings.ts`、`tests/browser/tank.spec.ts`、`docs/PRD.md` |

### 7.2 验收标准

- 默认显示时间；右键菜单出现「隐藏时间」，勾选态为已选。
- 点击后画布时钟与状态栏时间同时消失，菜单项变为「显示时间」（未勾选）；再点一次恢复。
- 偏好写入本地设置，关闭重开保持；设置页「显示鱼缸时间」开关与右键菜单联动。
- `npm run check`、`cargo check`、`npx playwright test` 全通过。

---

## 8. v0.3.4 · 长按拖动彻底重构

### 8.1 问题与修复

| # | 问题 | 根因 | 修复方案 | 改动文件 |
| --- | --- | --- | --- | --- |
| 1 | 用户再次反馈「还是不能长按拖动」 | v0.3.2 的链路是「前端 320ms 定时器 → IPC → Rust 取回暂存的 mouseDown → `performWindowDragWithEvent:`」。用户长按结束一动鼠标，首个 `LeftMouseDragged` 到达本地监视器时会立刻清空暂存的 mouseDown；同时 IPC 往返存在时延，Rust 收到命令时往往已无可用 mouseDown，`NSApp.currentEvent()` 又是 dragged 而非 down，于是拖动不启动 | ① 长按计时与拖动启动全部移到 macOS 本地事件监视器内：被动记录真实 `LeftMouseDown`（保留引用、不吞任何事件），收到 `LeftMouseDragged` 时若按住 ≥260ms 且 `DRAG_ARMED`、非潮汐匣，直接在 `NSApplication.sendEvent:` 事件流内调用 `win.performWindowDragWithEvent(down)`，然后释放锁再调 AppKit 以避免重入；② 前端 `pointerdown` 只同步 `armTankDrag`（标识按下区域是否可拖），420ms 定时器降级为兜底；③ 兜底改走 Tauri 官方 `start_dragging()`（tao `drag_window` 会处理 `currentEvent` 并合成 `LeftMouseDown`），并用 `DRAGGING` 标志防止重复启动 | `src-tauri/src/window.rs`（`install_drag_monitor`、`native_dragging`）、`src-tauri/src/lib.rs`（`begin_tank_drag`）、`src/components/tank.ts`（`armTankDrag` 同步） |
| 2 | 版本同步 | 修复发版 | 四处版本号升至 `v0.3.4` 并打 tag | `package.json`、`src-tauri/Cargo.toml`、`src-tauri/tauri.conf.json`、`src/components/settings.ts`、`docs/PRD.md` |

### 8.2 验收标准

- 短按水面互动、按钮点击、右键菜单均正常，不会误拖。
- 在鱼缸画布或底部工具栏空白处按住约 0.26 秒后移动鼠标，窗口随鼠标移动；原生日志出现 `[tank-drag] long press confirmed, starting native window drag`。
- 按住不足 0.26 秒就移动超过 6px，或按在按钮/抽屉/菜单上，不触发拖动。
- `npm run check`、`cargo check`、`npx playwright test` 全通过；桌面应用重启加载新二进制。

---

## 9. v0.3.5 · 悬停说明与菜单高亮修复

### 9.1 需求与实现

| # | 需求 | 实现方案 | 主要改动文件 |
| --- | --- | --- | --- |
| 1 | 功能栏每个功能 hover 时显示功能简要说明 | 给全部工具栏按钮（喂食、水声、潮汐匣、置顶、客户端、设置、收好鱼缸、收起/展开工具栏）补齐 `data-tip`，水声与置顶文案随状态切换；新增 `.rail-tip` 浮层，由指针位置驱动，按 `getBoundingClientRect()` 自动钳制在窗口安全范围内，避免小尺寸桌宠模式被裁切；移除与浮层重复的系统 `title` | `src/components/tank.ts` |
| 2 | 右键菜单 hover 样式卡在一个功能，移到其他功能不出现 hover | 根因是浮动无边框 WebKit 窗口里 CSS `:hover` 伪类状态不随鼠标移动更新；改为在 `window` 的 `pointermove` 中用 `document.elementFromPoint()` 解析当前目标，统一切换 `.is-hovered` 类，菜单项与工具栏按钮不再依赖 `:hover`，保证任意时刻最多一个高亮项 | `src/components/tank.ts` |
| 3 | 版本同步与回归 | 四处版本号升至 `v0.3.5` 并打 tag；新增浏览器回归用例覆盖工具提示切换与菜单高亮转移 | `package.json`、`src-tauri/Cargo.toml`、`src-tauri/tauri.conf.json`、`src/components/settings.ts`、`tests/browser/tank.spec.ts`、`docs/PRD.md` |

### 9.2 验收标准

- 鼠标移到功能栏任意按钮上，浮层显示该功能的简要说明；移到另一个按钮时说明立即切换，移开后隐藏；小尺寸与客户端模式都不越出窗口。
- 右键打开菜单后，高亮随鼠标在菜单项之间移动，不会卡在旧项；禁用项不高亮。
- `npm run check`、`cargo check`、`npx playwright test` 全通过；桌面应用加载新代码。

---

## 10. v0.3.6 · 工具栏开关按钮位置尺寸统一

### 10.1 需求与实现

| # | 需求 | 实现方案 | 主要改动文件 |
| --- | --- | --- | --- |
| 1 | 展开和收起功能栏的按钮应统一位置和大小 | 原先展开态按钮为工具栏内 `18×18`、收起态工具栏缩成 `22×22` 小框且按钮撑满，位置与尺寸都会跳变。现将 `.rail-toggle` 移出 `.tank-rail`，与工具栏平级独立绝对定位在工具栏右上角（`right/bottom: 19px`，`18×18`），收起时仅 `display:none` 隐藏工具栏本体，按钮坐标与尺寸完全不变；补 `pointer-events: auto` 避免继承 `.aquarium` 的穿透设置，并在潮汐匣打开时一并隐藏。桌宠与客户端模式按同一规则换算，各自展开/收起前后不起作用 | `src/components/tank.ts` |
| 2 | 版本同步与回归 | 四处版本号升至 `v0.3.6` 并打 tag；回归用例新增「展开态 / 收起态 / 重载后 / 再展开」按钮 `boundingBox` 完全一致断言 | `package.json`、`src-tauri/Cargo.toml`、`src-tauri/tauri.conf.json`、`src/components/settings.ts`、`tests/browser/tank.spec.ts`、`docs/PRD.md` |

### 10.2 验收标准

- 点击「收起工具栏」「展开工具栏」时，按钮不跳动、不变大变小，仅工具栏本身出现/消失。
- 桌宠 0.5×、完整 1× 与独立客户端窗口三种模式下，按钮均在工具栏右上角安全区内且位置尺寸稳定。
- 潮汐匣打开时按钮随工具栏一起隐藏，不会浮在抽屉上方。
- `npm run check`、`cargo check`、`npx playwright test` 全通过。

---

## 11. v0.3.7 · 按下即拖，取消长按等待

### 11.1 需求与实现

| # | 需求 | 实现方案 | 主要改动文件 |
| --- | --- | --- | --- |
| 1 | 长按 0.3s 才能拖动，希望按下就能立马拖动 | 去掉原生侧 260ms 长按判定与前端 420ms 兜底定时器。前端在 `pointermove` 中用 `document.elementFromPoint()` 实时计算「当前位置是否可拖」，仅在状态变化时通过 `armTankDrag` 同步给原生；macOS 本地事件监视器只监听 `LeftMouseDown`，在真实鼠标按下时同步调用 `performWindowDragWithEvent:`，与 tao 的 `sendEvent:` 模式一致，返回事件原样放行，因此点击、按钮、状态条与右键菜单不受影响。打开潮汐匣、打开右键菜单、指针离开窗口或失焦时立即解除可拖状态 | `src-tauri/src/window.rs`、`src-tauri/src/lib.rs`、`src/components/tank.ts`、`src/app/domain/bridge.ts` |
| 2 | 非 macOS 兼容与清理 | `begin_tank_drag` 在 macOS 上改为无操作（避免异步 IPC 到达时 `currentEvent` 已失效而误触发 `start_dragging()`），仅在其他平台作为即时拖动入口；移除不再使用的 `PRESS`、`HOLD`、`MOVE_TOLERANCE` 与 `native_dragging` | `src-tauri/src/lib.rs`、`src-tauri/src/window.rs` |
| 3 | 版本同步与回归 | 四处版本号升至 `v0.3.7` 并打 tag | `package.json`、`src-tauri/Cargo.toml`、`src-tauri/tauri.conf.json`、`src/components/settings.ts`、`docs/PRD.md` |

### 11.2 验收标准

- 鼠标移到鱼缸画布或底部工具栏空白处，按下后**立即移动**即可拖动窗口，无需等待。
- 按钮、状态条、天气标签、潮汐匣、右键菜单上按下不会触发窗口拖动，点击与悬停说明照常工作。
- 实机后台日志出现 `[tank-drag] immediate native window drag`，不再出现 `long press confirmed`。
- `npm run check`、`cargo check`、`npx playwright test` 全通过。

---

## 12. v0.4.0 · 右侧系统指标 + 上方行为提示

### 12.1 需求与实现

| # | 需求 | 实现方案 | 主要改动文件 |
| --- | --- | --- | --- |
| 1 | 在鱼缸右侧显示 CPU 占用、GPU 占用、网络上下行、内存占用，不遮住鱼缸 | 桌宠窗口在鱼缸本体（640×560 逻辑点）右侧扩展固定 150px 的 `.metrics-panel`，画布仍保持原尺寸与位置，面板与画布零重叠。CPU/内存沿用 `sysinfo`；GPU 在 macOS 通过 `dlopen` 动态加载 `/usr/lib/libIOReport.dylib`，订阅 `GPU Stats` 通道，对 `GPUPH` 的 P-state 驻留时间作差分计算 active 占比（免 root、无需 powermetrics）；网络速率开启 `sysinfo` 的 `network` feature，对非 loopback 网卡累计收发字节作时间差分。`Snapshot` 新增 `gpuPercent` / `networkDownBps` / `networkUpBps`，浏览器预览使用动态模拟值 | `src-tauri/src/metrics.rs`、`src-tauri/src/contract.rs`、`src-tauri/src/lib.rs`、`src-tauri/Cargo.toml`、`src/app/domain/model.ts`、`src/app/domain/tide.ts`、`src/app/domain/bridge.ts`、`src/components/tank.ts` |
| 2 | 鱼类行为提示弹窗显示在鱼缸上方，不遮住鱼缸 | 窗口顶部扩展固定 44px 的提示带 `.tank-tip`（由 `.aquarium` 内移到 `.tide-root` 平级），`notify()` 的所有鱼类行为/操作提示统一落在带内，画布从 `top: 44px` 开始，因此任何提示都不会盖住鱼 | `src/components/tank.ts` |
| 3 | 0.5× 桌宠与 1× 完整模式都要清晰 | 右侧面板与上方提示带改为**固定物理尺寸**：CSS 中按 `calc(150px / var(--tank-scale))`、`calc(44px / var(--tank-scale))` 抵消整体缩放，原生窗口尺寸为 `640 * scale + 150` × `560 * scale + 44`（0.5×：470×324；1×：790×604），字号与进度条在两档下物理尺寸一致。工具栏、抽屉、右键菜单及即时拖动同步适配；右侧面板空白区也可按下即拖 | `src-tauri/src/window.rs`、`src-tauri/tauri.conf.json`、`src/components/tank.ts` |
| 4 | 版本同步与回归 | 四处版本号升至 `v0.4.0` 并打 tag；新增回归用例断言右侧面板与上方提示带不与画布相交、四项指标渲染正常、提示出现时位于鱼缸上方 | `package.json`、`src-tauri/Cargo.toml`、`src-tauri/tauri.conf.json`、`src/components/settings.ts`、`tests/browser/tank.spec.ts`、`docs/PRD.md` |

### 12.2 验收标准

- 右侧面板始终位于鱼缸画布右侧，显示 CPU、GPU、网络 ↓/↑、内存四项，0.5× 与 1× 模式下均不折行、不裁切。
- 鱼类行为提示（点鱼、点天气标签、撒食等）显示在鱼缸上方的提示带内，不遮挡任何鱼或礁石。
- 原生 GPU 占用与网络速率在 macOS 免 root 可读；采样失败时显示 `—` 而非伪造 0。
- `npm run check`、`cargo check`、`cargo test --lib`、`npx playwright test` 全通过。

---

## 13. v0.4.1 · 系统指标改底部两行紧凑栏（当前版本）

### 13.1 需求与实现

| # | 需求 | 实现方案 | 主要改动文件 |
| --- | --- | --- | --- |
| 1 | 系统监控有点大，改成放底部，两行：第一行 CPU 和 GPU，第二行网络和内存，简单展示数据 | 把 `.metrics-panel` 从右侧 150px 竖向卡片面板改为鱼缸下方固定 44px 的 2×2 网格栏（第一列 CPU / 网络，第二列 GPU / 内存），渲染顺序 `[cpu, gpu, network, memory]` 保证视觉上第一行 CPU+GPU、第二行网络+内存。去掉标题、卡片边框与进度条，仅保留「标签 + 数值」，按负载级别给数值着薄荷/金黄/珊瑚色；网络以 `↓ 速率 ↑ 速率` 并排显示 | `src/components/tank.ts` |
| 2 | 窗口更小巧且两档缩放都清晰 | 原生窗口尺寸公式改为 `640 * scale` × `560 * scale + 44（提示带）+ 44（指标栏）`，0.5× 为 320×368、1× 为 640×648；CSS 用 `calc(... / var(--tank-scale))` 抵消整体缩放，字号、分隔线与内边距在两档下物理尺寸一致；底部指标栏空白区仍支持按下即拖 | `src-tauri/src/window.rs`、`src-tauri/tauri.conf.json`、`src/components/tank.ts` |
| 3 | 版本同步与回归 | 四处版本号升至 `v0.4.1`；回归测试更新两档窗口视口，断言指标栏固定 44px 且位于画布下方、两行分组正确、行为提示仍在画布上方 | `package.json`、`src-tauri/Cargo.toml`、`src-tauri/tauri.conf.json`、`src/components/settings.ts`、`tests/browser/tank.spec.ts`、`docs/PRD.md` |

### 13.2 验收标准

- 底部指标栏只有两行：第一行 CPU / GPU，第二行 网络 / 内存；无遮住鱼缸画布，0.5× 与 1× 下均不折行、不溢出。
- 上方行为提示带仍在画布之外，提示出现时不盖住鱼。
- `npm run check`、`cargo check`、`cargo test --lib`、`npx playwright test` 全通过。

---

## 14. 后续版本模板（复制后填写）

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

## 15. 版本管理操作手册

所有命令在 `desktop-fish-tank` 目录下执行。

### 15.1 查看版本与历史

```sh
git tag -l -n1          # 列出所有版本标签及说明
git branch -a           # 列出所有分支
git log --oneline -10   # 查看提交历史
```

### 15.2 回到某个版本（回退）

一键回退：双击工作区根目录的 **`回退版本.command`**，从列表选择 `v0.1.0` / `v0.2.0` / `v0.3.0` / `v0.3.1` / `v0.3.2` / `v0.3.3` / `v0.3.4` / `v0.3.5` / `v0.3.6` / `v0.3.7` / `v0.4.0` / `v0.4.1`；或双击 `回退到v0.1.0.command` 直达基线版。脚本会基于所选 tag 新建 `rollback-<版本>` 分支，不会覆盖 `master` 和现有标签。

手动回退到任意版本（以 v0.2.0 为例）：

```sh
git checkout v0.2.0
```

> 这是「分离 HEAD」状态，只用于查看或临时运行；若要继续改代码，建议用下面的切分支方式，避免丢失提交。

### 15.3 将某个版本拿出一个分支（推荐）

```sh
git checkout -b feature/from-v0.2.0 v0.2.0
```

这样会在 `v0.2.0` 的基础上新建 `feature/from-v0.2.0` 分支，不影响 `master` 和 `v0.4.1`。以后想基于任意版本做实验，把 `v0.2.0` 换成对应 tag 即可（如 `v0.1.0`、`v0.4.1`）。

### 15.4 发布新版本

```sh
# 1. 同步升级 package.json / src-tauri/Cargo.toml / src-tauri/tauri.conf.json / settings.ts 页脚
# 2. 更新本 PRD 文档
npm run check
git add -A && git commit -m "feat: vX.Y.Z 简述"
git tag -a vX.Y.Z -m "vX.Y.Z 简述"
```


---

## 16. v0.2.3 · 合并上游 v0.2.2（2026-12-26）

### 16.1 背景与策略
- 上游作者发布到 `v0.2.2`（`origin/master` `62de6da`），本地 fork 基于旧基线做了 v0.2.0–v0.4.1 定制，两套版本号并行且 tag `v0.2.0` 冲突。
- 按用户要求：新建分支 `sync/upstream-v0.2.2` → 合并 `origin/master`（v0.2.2）→ 把版本号贴合上游序列，发 `v0.2.3`。
- 冲突集中在 16 个双方都改过的文件；采用「以上游新架构为基座，重新落回本地定制」的方式合并，而不是保留旧实现。

### 16.2 上游带入的新能力
- 界面语言跟随系统并可实时切换（i18n）；潮汐专注（T / 点击时钟）、潮光与金鳞成长；五轨本机潮声混音（M / Shift M）。
- 物种志窗口、物种进化与创作工坊、造景工坊与沉船/盘龙柱/海螺布局；神奇海螺对话窗口；引潮台（C / Ctrl+K / ? 等快捷键）。
- 鱼类低语、剪贴板快捷动作、拖放文件到鱼缸进入潮汐匣、硬件/温度/电量/热状态采样（`AmbientSampler`）。

### 16.3 保留并重新接入的本地定制
- **独立客户端窗口**：`client` 窗口、`open_client_window` 命令、工具栏与右键菜单入口、客户端整数倍像素缩放。
- **时钟**：canvas 细点阵时钟（`paintClock`）保留；DOM `.clock-face` 作为透明热区承接点击开专注；`显示/隐藏时间` 同时控制点阵时钟、状态栏时间与热区。
- **水体**：`showWater` 开关同时控制本地淡蓝水体（`paintWater`）与上游 `paintWaterBack/Front` 层。
- **工具栏**：底部横向工具栏（含上游新增「物种志」与本地「客户端」按钮）、固定在工具栏右上角的 `.rail-toggle`、`.rail-tip` 悬停说明、指针驱动的 `.is-hovered` 与全功能右键菜单（已补物种志/专注/混音/海螺入口）。
- **按下即拖**：采用上游 `setTankDragRegions` 矩形命中 + 本地 `arm_tank_drag`/`DRAG_ARMED` 悬停同步，macOS 原生 `LeftMouseDown` 同步启动拖动；`begin_tank_drag` 在 macOS 保持 no-op 避免双触发。
- **布局**：窗口尺寸仍为 `640*scale × (560*scale + 44 + 44)`；上方 44px 提示带、下方 44px 两行指标栏（CPU/GPU、网络/内存）；`SHELF_SCALE` 保持 1× 全尺寸抽屉保证字号可读。
- **海螺位置**：上游默认海螺位于画布底部，与本地底部工具栏重叠；默认坐标上移至 `(94, 204)`（碰撞中心 `(104, 212)`），两种缩放下均不与工具栏重叠。

### 16.4 验收
- `npm run check`（116 单测 + Rust 几何测试）、`cargo check`、`cargo test --lib`、`npx playwright test` 全部通过。
- 截图核对 0.5× / 1× 布局：上方提示带、底部工具栏与折叠按钮、底部两行指标栏、抽屉、专注、混音与设置页均正常。

### 16.5 回退
- 想回到合并前的本地分支：`git checkout master`（停在 v0.4.1）；回退脚本 `回退版本.command` 会自动列出 `v0.2.3`。

---

## 17. 互动改造（夜航 + 互动升级，2026-12-31）

### 17.1 范围
- 按 `docs/INTERACTION_REFACTOR_PLAN.md` 落地 M0–M7：删除全部夜间睡眠；夜晚改为低刺激、高回应的「夜航」；光标好奇/伴游/惊散/别闹了；名字标签「打个招呼」；时段基线与转场、重逢；久未喂食的惦记与讨食；Open-Meteo 天气源升级与鱼群天气行为；书写节奏档位；缸级默契行为。
- 不改化龙/进化/物种/饥饿/鱼食上限/开缸时长；不新增系统权限、不自动定位、不内置密钥、不新增常驻货币或打卡。

### 17.2 主要变化
- **夜航**：`pond.ts` 删除 `sleeping/resting`、`assignSleepers`、`HideMode 'sleep'`、`SLEEP_SPOTS`、`roost` 等整条睡眠线；`step(dt, tempo, night, reduced, habitat)` 只按 `night.mix/tempo/deep` 调整惊散幅度、趋光与节奏；夜灯 `nightLamp`（21:00 亮、深宵 70%、06:00 灭）；全部「夜深了/睡着了/等天亮」文案移除。
- **光标与招呼**：10Hz 指针存在采样；`FishMood` 状态机；`pond.greet` 冷却/连续点击游开/全缸同秒单回应；`focusNearest` 返回 `fishId`。
- **夜航增强**：守灯专注三档 + 吃完黄金鱼粮最亮 60 秒；趋光 `gather-light`；夜光浮游/夜光尾 20 秒（≤3 条）；发光涟漪与气泡；夜聊微光泡。
- **时段与重逢**：`dayclock.ts` 六段与曲线；晨上浮、暮靠礁、夜间趋灯；2.5 秒转场；离开 ≥30 分钟重逢招呼（会话 ≤4 次）。
- **惦记与讨食**：`fedAge` 仅按可见时间累计（封顶 6 小时），持久化为 `EchoState.fedAgeSeconds`；20/45/100 分钟三档 `lookup`/`beg`；任意一粒食被吃到立即清零；专注中不招募；数值规则不变。
- **天气源**：新增 `src-tauri/src/weather.rs`（Open-Meteo geocoding `count=5`、补全字段、归一化优先序、6 小时 TTL、`meta` 缓存 `weather_state_v1`）；命令 `weather_geocode / weather_set_place / weather_state`；设置页候选点选、自动刷新（仅前台可见每 45 分钟，默认开）与 CC BY 4.0 署名；`pond.setWeather` 驱动雨圈啄食/雷惊下潜/晴/雾/雪/风基线，深宵减半、未知中性。
- **书写节奏**：`typing.rs` 内存时间戳环（30 分钟、≤120 条）输出 `rhythm/volume/bloom`；里程碑掉 1 或 3 粒浮游，`swell` 持续 90 秒；无内容/无落盘。
- **默契（M7）**：`EchoState.rapport/rapportDay/rapportMask` 本地 0–100，只增不减，每日首次喂食/招呼/叫栖位各 +1（≤+3/天），设置项「默契行为」默认开、可关闭；影响：胆大鱼 +1、静止光标主动探看、重逢保底、招呼冷却减半、老友同行 2–3 条；不显示进度条、无衰减/断签。

### 17.3 验收
- TS 17 个测试文件 229 条全绿（含新增 dayclock/interaction/pointer/night/phase/feeding/weather/typing/rapport 测试）；Rust `cargo test --lib` 50 通过 / 4 忽略（新增 weather 5、typing 5）；`npm run build` 通过。
- Playwright：70 通过 / 1 跳过 / 1 失败（唯一失败为基线已知的透明水角 alpha 断言，与本次无关）；新增 23:30/01:00/12:00 招呼、天气预览、`?fedAgeDemo` 讨食、`tests/browser/interaction-qa.spec.ts` 截图矩阵（`.qa/interaction/`，16 张）。
- `pond.step` 单帧耗时约 19–26 µs（9 鱼，含深宵+雨/雷+指针），远低于 16.6 ms 帧预算。

---

## 18. 位置获取三级策略（2026-12-31）

### 18.1 目标
- 让用户不用先填城市也能看见窗外天气，同时保留手动填写全球城市与授权精确定位；不后台持续定位、不内置密钥。

### 18.2 实现
- **IP 粗定位（默认首次）**：Rust `weather::ip_locate` 请求 `ipwho.is`（失败回退 `ipinfo.io`），仅取城市/省/国家/经纬度；再经 Open-Meteo geocoding（`language=zh`、坐标差 ≤0.8°）本地化中文名。命令 `weather_locate_ip`。首次启动且无缓存地点、`autoLocateIp`（默认开）时自动查一次；设置页「按 IP 粗定位」可随时主动触发。
- **手动全球城市**：沿用 `weather_geocode`（`count=5`）候选点选，输入中英文皆可；`forecastCity` 只由手动选择更新；`locationSource = manual/precise/ip` 只存本地用于显示来源。
- **授权精确定位**：设置页「授权精确定位」→ `location.ts` 的 `requestPreciseLocation` 调 `navigator.geolocation.getCurrentPosition`（`enableHighAccuracy:false`、10 秒超时、`maximumAge` 5 分钟，不 `watchPosition`）→ `precisePlace(lat, lon)` 生成「当前位置（31.23°N, 121.47°E）」→ `weather_set_place` 查询并缓存。macOS 增加 `src-tauri/Info.plist` 的 `NSLocationWhenInUseUsageDescription`。
- **设置页**：天气区改为位置卡片（当前地点与来源、IP 粗定位按钮 + 启动开关、授权精确定位按钮、手动全球城市表单与候选、自动刷新 45 分钟（隐藏即停、不重新定位）、Open-Meteo 署名）。
- **错误处理**：拒绝/不可用/超时均给中文说明并指向 IP 粗定位或手动城市；不重试不弹二次窗；IP 失败提示手动填写；`unknown`/过期保持中性。

### 18.3 验收
- Rust `cargo test --lib` 51 通过 / 4 忽略（新增 `parse_ipwho_place` / `parse_ipinfo_place` / 精确 `hint_line` 用例）。
- TS 新增 `tests/location.test.ts` 6 条；总测试文件 18、全部通过。
- 浏览器新增 `weather location: IP coarse lookup then authorized precise location` 与 `denied precise location...` 两条，原设置页手动城市与持久化回归通过。
- 文档：`docs/WEATHER_SOURCES.md` §11、`docs/CREDITS.md`、README 中英、wiki 中英、互动稿 §9.1 已同步。
