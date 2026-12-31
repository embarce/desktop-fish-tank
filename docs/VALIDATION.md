# 实测记录与未完成项

日期：2026-12-20。工作目录 macOS 27.2.1 / arm64，Rust 1.100.1 / Node 24.14.1。这里区分测试与未测试，以后可以增补，不把旧结论当新平台的保证。

| 验证 | 结果 | 范围 |
| --- | --- | --- |
| 依赖与类型 | `npm run build` 通过 | TypeScript strict、Vite 生产包；未跑 lint 或格式化工具 |
| 修复前领域单测 | vitest 12/12 通过 | 阈值、未知、范围、喂食封顶、鱼不逃逸；见 `tests/domain.test.ts` |
| 原生单测 | `cargo test --lib` 7/7 通过（修复前） | 读数恢复不误置零、美术路径校验、文件副本不覆盖、重复存入与来源变动拒绝 |
| 浏览器交互 | `tests/browser/tank.spec.ts` 5/5 通过（Dock 改动） | 喂食与控制快捷键、匣的打开/关闭、按钮有可访问名称、无可见按钮互相遮挡、设置局部保存与禁用项、长文件的内部滚动容器、640×560/520×640 截图大小 |
| 原生构建 | Tauri debug 可执行和 `.app/.dmg` 成功构建 | 架构 arm64，debug，无公证和开发者签名。构建时默认开启网络访问的代理不可见于此处；只验证了产出与本机以可执行文件启动有进程 |
| 原生基础启动 | 通过启动与 Web 挂载 | 首次启动发现窗口未显示，在 setup 阶段直接配置 AppKit 对象后不可完成。移除对初始窗口的重复配置、把首次窗口配置延后到 Ready 事件排队的闭包中；开发过程一度出现 `NSWindow.setAcceptsMouseMovedEvents` 的慢处理，最终版本改用 AppKit 的 unsafe 阅读器。详细仍见下；最终运行验证尚未完成，不把行程中的中间进展当验收 |
| 视觉审稿 | **未完成** | 本会话没有实际图像输入能力，不能用缩略图或像素统计替代人工看图。生成的方向板和 Playwright 截图需下一方实际查看 |
| Windows、Linux、x86 Mac、Release／签名分发 | 未测 | 没有相应工具链，不能保证 x86 或跨操作系统也构建；平台 API 是条件编译骨架，部分为未接入功能 |

## 原生首次启动：已绕过的故障与剩余验收

最初 Ready 事件里同步进行主线程窗口操作，诊断进程 CPU 约 70%，未观察到 Web 挂载。诊断日志曾走到原生窗口 handle、读显示器和改尺寸；将设置移到 `app.run_on_main_thread` 排队闭包后才进入挂载状态，Web 日志到达 `mounted revision 0`。去掉窗口自检时频繁的诊断打印后进程空闲。最终源码保留单独的阻塞测量线程、异步命令返回快照与延后窗口初始化；不要把这些原生调用重新挪到 setup 内。

通过的是基础启动和挂载。**视觉审稿、其他天气、系统状态实际匹配、物理置顶与透明点击、原生剪贴板和设置保存回读、睡眠/唤醒、实际版本显示都还需要开屏复测**。最终打包的 `.app/.dmg` 是较早没有这一修复的构建，不可拿它当作修复版安装来验收。首次在终端启动开发版前，先关注 stdout 的 `[web boot]`；它缺失时就不是正常挂载。该项仅表示启动，不代表所有原生按钮和持久化都已验证。此次没有安装到系统“应用程序”，也没有添加登录项。

## 其余已观察到/需防的缺口
- macOS `.app` 为本机重新打包时未签名 ad-hoc 的正式发布包；DMG 成功生成不等于拖放安装或下载后顺利打开。Tauri bundle 的默认 `LSMinimumSystemVersion` 并非项目兼容承诺；只支持此次构建工具链验证的机器。
- 持久化文件按 store 的默认位置写，未在独立新账户读回；暂存文件为应用缓存目录下 `porter`，未做跨重启存储。真实麦克风/声音权限没有请求。
- 首轮回归暴露问题（指标错误恢复、鱼群边界、窗口按钮的 ARIA 可访问名称与截图构建）已修并有回归，测试日志只在本地 `.qa`，未当源代码提交。不把多次失败隐藏为首次就全通过。
- 截图预览可能按 DPR 2 生成 1280×1120，窗口逻辑尺寸固定 640×560。桌面窗口是否被 OS 自动缩放、实际点按坐标与眼睛辨识颜色仍需人工验证。像素美术包规格见 `docs/art/美术交付任务书.md`（v2）。

## 2026-12-20：既有终端的 Cargo 路径问题

Rust 是此次会话补装到用户目录的，临时 `PATH` 没写进用户 shell 配置，因此用户在新终端运行 `npm run desktop:dev` 时，Tauri 子进程找不到 `cargo`。Cargo 本体可运行。`desktop:dev`、`desktop:build` 和 `tauri` 已改为先由启动脚本补全工具路径，再启动 Tauri；请在项目中用这些命令。若在其它目录直接运行 `cargo` 或 `tauri`，可在 `~/.zshrc` 加入 `export PATH="$HOME/.cargo/bin:$PATH"` 后重开终端，或在该终端执行 `. "$HOME/.cargo/env"`。启动脚本不修改 shell 配置，也不自动安装 Rust。


## 2026-12-20：原生层与 Dock 的验证

重写初始化逻辑后，debug 可执行文件实际挂载成功（`[web boot] boot: mounted revision 0`）且空闲，窗口枚举报告测试进程主窗层为 26。macOS Dock 原生在 20 层左右；将普通“置顶”的悬浮层 3 换为 Dock 上方一层（26），仍低于系统弹窗等高层级。最终 21:00 版实测：`[web boot] boot: mounted revision 0`，空闲进程约占 0%，CG 主窗层为 26。仍未做真实视觉和点击动作验收。

未接入自动避开 Dock 边界：本机 CGWindowList 给出 Dock 是全屏表面，不能仅凭它得知点击的可见区域，而 Screen Recording 权限明确未获授权；因此没有靠读取桌面画面或越权阻塞。几何函数保留、直接编译的 4 项规格测试通过；默认启动坐标目前是浮层在上而位置可能覆盖部分 Dock，这属于剩余体验项，不能当成自动避让已实现。

## 2026-12-21：SQLite 数据层、系统状态/整理内存、剪贴板历史、文件中转持久化

本机 macOS arm64，Rust 1.100.1 / Node 24.14.1。`rusqlite 0.44`（`bundled`）内嵌 SQLite，无系统库依赖。

| 验证 | 结果 | 范围 |
| --- | --- | --- |
| 前端构建 | `npm run build` 通过 | TypeScript strict + Vite |
| 领域单测 | `npm run test` 18/18 通过 | 新增字节/百分比格式化、曲线断点、内存整理文案、时间显示 4 项 |
| 浏览器回归 | `npx playwright test` 6/6 通过 | 新增设置页系统状态、整理内存文案、剪贴板复制/暂停/删除/清空/清空系统、SQLite 统计、无横向溢出、按钮可访问名称；浏览器用 mock 桥接 |
| Rust 单测 | `cargo test --lib` 15 通过 / 0 失败 / 3 ignored | 新增 SQLite schema 读写与去重置顶/保留数量、枚举往返、vm_stat 解析、空白/二进制/超长过滤、暂停标记持久化、托架重启恢复/缺副本降级/孤儿清理 |
| Rust 实测（`--ignored`） | 串行与并行均 3/3 通过 | 显式运行会改动真实剪贴板 / 运行 `/usr/sbin/purge`；运行前用 `pbpaste` 备份 23 字节文本剪贴板，结束后恢复并核对字节数 |
| 完整检查脚本 | `npm run check` 通过 | 前端构建 + vitest + `rust-host-test` 几何检查（不包含 lib 单测） |

### 原生调试版实测（`cargo build` 后以 Vite dev server 运行）

- 启动后应用数据目录生成 `lantern-tide.sqlite3`（-rw-------，WAL/-shm 同权限），表为 `clipboard_history`、`metrics_history`、`meta`、`shelf_files`；`[web boot] boot: mounted revision 0` 正常。
- 后台采样约 10 秒写入 3 条记录，实测该时段均值 CPU 34.3%、内存 64.9%、磁盘可用 55.8%，时间为 UTC RFC3339。
- 剪贴板监听：`pbcopy` 写入标记文本后入库（16 字节）；70 KB 文本被跳过；再复制第二段得到两条记录；重复第一段后旧行被替换为新 id 并置顶，总数仍为 2；纯空白文本未入库。
- 原生写入/读取/清空（`native_roundtrip_writes_reads_and_clears`）与按 id 写回/暂停/清空系统剪贴板（`copy_pause_and_clear_commands_roundtrip`）通过；暂停标记写入 `meta` 后新 `Runtime` 可恢复。
- 整理内存实测：`before_available_bytes=395378688`、`after_available_bytes=399327232`、`released_bytes=3948544`、`process_released_bytes=0`、`purge=permission-denied`（普通用户运行 `/usr/sbin/purge` 返回 `Operation not permitted`）。界面据此显示“需要管理员权限…实测可用内存增加约 3.8 MB”，不宣称完成系统级清理。
- **并发缺陷与修复**：并行运行两个触碰真实 `NSPasteboard` 的测试稳定触发 SIGSEGV；给所有原生剪贴板调用加全局互斥锁后并行 3/3 通过。生产代码中监听线程与命令线程共用该锁。
- 冒烟测试后已删除本次生成的 SQLite 文件与临时备份，`aquarium.json` 未改动；没有留下后台进程。

### 仍未验证 / 边界

- Windows / Linux 的剪贴板监听/写回、系统级内存整理仍为诚实报错；仅 DB 与文件托架逻辑跨平台。
- 原生设置窗口内的新面板未做鼠标点击验收；界面行为仅由浏览器 mock + Playwright 覆盖，Tauri 命令参数映射未在真实 WebView 中逐项点过。
- 密码管理器真实写入的 `org.nspasteboard.ConcealedType` 等标记未用真实密码管理器验证（过滤器按 nspasteboard.org 约定实现并有单测覆盖空/超长/控制字符，隐藏类型分支尚无自动化用例）。
- 潮汐匣原生拾取/存入/重启恢复全链路未在本次重新点过；DB 恢复、副本缺失降级、孤儿清理与写入失败回滚由单测覆盖。
- `purge` 在管理员权限下的 `completed` 分支、Linux `malloc_trim` 等未实现/未测；SQLite 中的剪贴板文本尚未加密。


## 2026-12-21：像素风改造（320×280 逻辑画布 / 9 槽像素包）

- 视觉：透明底像素礁石岛、像素鱼群（5 种 9 条）、海马、贝壳、顶部点阵时钟/日期、日夜叠色与天气粒子、喂食/涟漪/气泡；界面重排为深色像素徽章 + 可读中文面板，窗口/画布改为 640×560（逻辑 320×280，整数 2×）。
- 自动验证：`npm run check`（TypeScript 构建 + vitest 18/18 + Rust 几何 4 项）；`cargo test --lib` 15 passed / 3 ignored；`npm run test:browser` 6/6（640×560 / 520×640 视口）；`npm run check:art` 9 槽像素包通过水平帧条/二值 alpha/色数/尺寸预算检查。
- 视觉审稿：本会话实际查看了浅/深壁纸、桌宠 0.5×、标准 1×、雨/雪夜、喂食、选中鱼与潮汐匣抽屉截图；仍未在真实 Tauri 原生窗口、透明点击穿透与真机 Dock 上人工验收。
- 未接入：运行时仍由 `art.ts` 绘制，WebP 包未热加载；透明像素穿透/异形窗口仍按 `NEXT.md` 的 M1 排期。
- 同日追加（游动自然化）：修复 `tank.ts` 动画循环首帧 `dt=0` 后不再排下一帧、导致预览/原生鱼缸实际静止的问题；`pond.ts` 改为航点巡游（3 候选取最远、地形内异步换点）+ 有限转向率 + 航向滞回（避免竖直抖动翻面）+ 三帧尾鳍（尾上/尾下/中性滑行，转向时保持中性帧 0.13s）+ 爆发-滑行速度包络 + 同种松群 + 双轮位置松弛防重叠 + 每粒鱼食按最近距离认领、近食减速啄食；夜间游向礁石睡眠点并减速。鱼精灵包升级为 3 帧水平条，`npm run art:pack` 重新导出、`npm run check:art` 通过；`vitest` 21/21（新增平滑转角、滑行/摆尾占比、吃食加速、夜间靠礁四项）。连续帧联系表见 `.qa/motion-sheet.png` / `.qa/feedseq-sheet.png`（本地 QA，不入库）。
- 同日追加（游动自然化）：修复 `tank.ts` 动画循环首帧 `dt=0` 后不再排下一帧、导致预览/原生鱼缸实际静止的问题；`pond.ts` 改为航点巡游（3 候选取最远、地形内异步换点）+ 有限转向率 + 航向滞回（避免竖直抖动翻面）+ 三帧尾鳍（尾上/尾下/中性滑行，转向时保持中性帧 0.13s）+ 爆发-滑行速度包络 + 同种松群 + 双轮位置松弛防重叠 + 每粒鱼食按最近距离认领、近食减速啄食；夜间游向礁石睡眠点并减速。鱼精灵包升级为 3 帧水平条，`npm run art:pack` 重新导出、`npm run check:art` 通过；`vitest` 21/21（新增平滑转角、滑行/摆尾占比、吃食加速、夜间靠礁四项）。连续帧联系表见 `.qa/motion-sheet.png` / `.qa/feedseq-sheet.png`（本地 QA，不入库）。


## 2026-12-22：复制真实文件剪贴板

- 潮汐匣中已存入且有扩展名的文件：逐项复制改为原生 `porter_copy`，在私有缓存创建带原名称的只读导出快照，macOS 写 `public.file-url` 文件项，Windows 写 Unicode `CF_HDROP`；不再把“文件名（大小）”当作文件写回。「复制清单」仍明确作为纯文本复制。仅引用、无扩展名或非法文件名会报错并保留原剪贴板。
- macOS 真实系统剪贴板 opt-in 测试通过（`clipboard::tests::file_roundtrip_exports_aliases_and_multiple_files -- --ignored`）：导出文件 URL、中文与二进制/常规文件数据、独立备份、UTF‑16 编解码；Rust 单元测试 18 pass / 4 ignored（真实剪贴板/临时授权/系统内存操作按原分类未默认执行）。
- Windows 文件剪贴板模块仅有 GNU 目标离线编译检查（`cargo check`，未链接）；Windows 实机读取仍未接入，此改动也不扩展纯文本历史。未在真实桌面窗口执行未来版本点击后的访达/微信粘贴；Windows 实机尚未验证。

## 2026-12-21：居民主题（鱼/海龟/章鱼/泳者）+ 守护龙「阿曜」

- 美术：`art.ts` 新增 9 种 3 帧原创像素精灵（均面朝右、与鱼共用上摆/下摆/中性滑行帧律）：守护龙 `dragon` 52×28（赤鳞金鬃、鹿角长须、金腹背棘、尾焰，12 色）；海龟 `turtle-green`/`turtle-amber` 34×24（六边甲片、大眼、前鳍划水，13 色）；章鱼 `octo-coral`/`octo-violet`/`octo-jade` 28×24（圆头耳鳍、大眼腮红、四条卷腕与吸盘，11 色）；原创二次元泳者 `swimmer-blue`（小汐）/`swimmer-sun`（阿橙）/`swimmer-rose`（桃桃）30×22（发尾/泳镜/泳衣配色区分，远侧腿压暗，16 色）。泳者为原创造型，不描摹任何既有动漫 IP。
- 领域：`pond.ts` 支持 `new Pond(theme, dragon)` / `setResidents(theme, dragon)`；`THEME_ROSTERS` 鱼 9 / 海龟 6 / 章鱼 7 / 泳者 6，龙独立追加；主题站位/领地/睡眠点确定性分配；个体间距（转向 30×平均体型、位置松弛 25×平均体型、软墙与惊散半径）按 `size` 缩放；龙体型 1.6、速度 1.3、惊吓冲刺较克制，并每 0.26–0.44s（夜间/减少动态更慢）在身后产生金色龙气像素（上限 16，渲染为 1–2px 渐隐金点）。默认鱼群 + 龙仍满足全部自然游动指标测试。
- 设置与同步：`Settings` 新增 `tankTheme` 与 `dragon`（`clampTankTheme` 归一未知值；旧存储缺失字段自动补默认）；设置页新增「缸里的居民」2×2 主题卡片（2× 最近邻精灵预览 + 文案，`radiogroup` 语义）与「养一条龙「阿曜」」开关；`bridge.saveSettings` 原生写入 store 后调用新命令 `notify_settings` 广播 `settings-changed`（Rust 端校验为对象且 ≤48 项），浏览器预览经 `storage` 事件；`tank.ts` 监听后实时 `applyResidents` 并在根节点写入 `data-residents` / `data-dragon`、弹出提示；启动时读取已保存主题。
- 素材包与文档：`gen-pixel-pack.mjs` 增导 9 个 `life` 槽位，`src/assets/art` 重建为 `studio.lanterntide.pixel-v2 0.3.0`（18 槽，76 KB）；`check-art.mjs` 增 9 项规格（龙/海龟/章鱼 ≤16 色，泳者 ≤20 色，全部 3 帧水平条 + 二值 alpha）并通过；`docs/art/manifest.schema.json`、美术任务书、交付模板升级 v3；README/ARCHITECTURE/NEXT/VALIDATION 与 `docs/art/direction.png`（默认鱼群+龙）同步更新。
- 自动验证：`npx tsc --noEmit` 通过；`npx vitest run` 24/24（新增主题名册/切主题后边界与进食、龙气生成与清空、未知主题归一 3 项）；`npm run check:art` 18/18 槽通过；`npm run test:browser` 7/7（新增跨页实时切换：鱼群→海龟→泳者、关龙、双页重载持久化、无横向溢出、按钮可访问名）；`npm run check` 通过（构建 + vitest 24/24 + Rust 几何 4 项）；`cargo test --lib` 15 passed / 0 failed / 3 ignored（含 `notify_settings` 编译）；`npm run test:browser` 7/7。
- 视觉审稿：已实际查看 9 种新精灵 8× 三帧联系表（深色底）、四主题 + 龙/关龙场景截图（浅/深壁纸）、设置页「缸里的居民」选中/取消状态与跨页切换后的鱼缸截图。仍未在真实 Tauri 原生窗口、真机双窗口（设置→鱼缸事件）与透明像素点击穿透上人工验收；`notify_settings` 原生链路只通过编译与单测几何/数据层，未在真机 WebView 点击验证。


## 2026-12-21：统一像素 UI 皮肤（设置页 / 潮汐匣 / 鱼缸 HUD）

- 视觉系统：`src/styles/index.css` 定义深海像素色板与字体变量；设置页由浅色纸张稿改为深海像素控制台（16px 像素网格底纹、2px 硬边框、0 圆角、阶梯实色投影、方形拨钮、像素选择卡），潮汐匣与鱼缸 HUD（品牌/状态/描述、提示条、天气/名字标签、竖向工具栏）统一为同套像素框 + 16×16 像素图标；新增自托管 Silkscreen（仅拉丁眉标/计数/数字读数），中文仍用 Noto Serif SC。
- 图标：`ICON()` 从 20px 描边线性 SVG 换成 13 张 16×16 单色像素位图（`crispEdges` + 行合并 path）；设置页关闭按钮改用同一 `close` 图标；居民预览画布实测 CSS 尺寸等于固有尺寸（192×44 等），无小数缩放。
- 交互修复：`#app { height: 100% }` 让 `.set-body` 成为真实滚动容器——此前 `#app` 高度 auto，`.set-body` 被内容撑到 2581px 又被 `body{overflow:hidden}` 裁切，真实滚轮无法滚动设置页（旧测试只做程序化滚动，未暴露）。提示条下移到 `top: 112px`（在像素日期下沿 102px 之下；桌宠模式同步按 `--tank-scale` 缩放），不再遮挡时钟日期；潮汐匣副标拆为像素拉丁 `PORTER` + 可读中文「拾起的片刻」；设置页脚改为 `TIDE 0.1.0 / 像素礁石`。
- 验证：`npx tsc --noEmit` 通过；`npm run check` 通过（构建 + vitest 24/24 + Rust 几何 4 项）；`npm run test:browser` 8/8（新增「设置页真实滚轮滚动」回归）；`npm run check:art` 18 槽通过。已实际查看设置页顶部/居民/天气/系统/剪贴板/存储、鱼缸标准模式与喂食提示、潮汐匣、桌宠模式及像素图标联系表截图。未在真实 Tauri 原生窗口人工点验；字体 Silkscreen 与新增 `#app` 高度规则在原生 WebView 中仍需一次目视确认。


## 2026-12-21：像素品牌标识（潮鱼徽标 + 舷窗应用图标）

- 母版：新增 `src/app/theme/logo.ts`——16×16「潮鱼」徽标（深海色圆角方砖、1px 礁蓝边框、金鱼/叉尾/薄荷潮线/气泡）与 32×32「舷窗鱼」应用图标（贤者绿舷窗环 + 4 枚金铆钉 + 同一尾鱼、斜向潮线）；两张网格均在代码中逐像素生成，配色沿用 HUD 色板。
- 应用内：鱼缸品牌徽章 `.monogram` 从金色「潮」字方块改为 32px（2×）徽标，plate 高度 36→44px，状态徽章/描述徽章随之下移到 62/94px 不重叠；设置标题栏 `.set-mark` 从 38px 金色方块改为 48px（3×）徽标；`public/icon.svg` favicon 改为 16×16 网格 `crispEdges` SVG。
- 导出：新增 `scripts/gen-logo.mjs`（`npm run art:logo`）输出 `public/icon.svg`、`public/icon.png`(128)、16 个桌面 PNG（32/64/128/256/512/1024 与 Windows Square*/StoreLogo）、`icon.icns`（iconutil，10 个尺寸槽）、`icon.ico`（手写 ICO 容器，16/32/64/128/256）、同步重写 android/ios 生成目录 33 个 PNG 以及 `docs/art/logo.png` 品牌板；全部最近邻缩放。新增 `scripts/check-logo.mjs`（`npm run check:logo`）逐像素核对导出物与母版、favicon 链接、tauri.conf.json 图标与 ico/icns 容器；移除失效的 `check:app-icon` 命令。
- 验证：`npx tsc --noEmit` 通过；`npm run check` 通过（构建 + vitest 24/24 + Rust 几何 4 项）；`npm run test:browser` 9/9（新增「鱼缸与设置标题栏使用像素鱼徽标、32/48px 整数尺寸、不遮挡状态徽章、favicon 可取」回归）；`npm run check:logo` 通过（16 桌面 PNG + favicon SVG/PNG + ico/icns 与母版一致）；`npm run check:art` 18 槽不受影响。已查看品牌板、鱼缸与设置页截图、favicon 渲染及 ico/icns 回读尺寸。仍未在真实 Tauri 原生窗口与 Dock/安装包里目视确认新图标；替换系统缓存中的旧图标可能需要清理图标缓存或重新构建。

## 2026-12-22：造景交互（栖位 / 躲藏 / 水草 / 石洞）

- 设计文档：`docs/SCENERY.md`（栖位表、占位状态机、六种进入/两种离开方式、绘制分层、交互文案、未做项）。
- 实现：新增 `src/app/domain/scenery.ts`（石洞/海草/粉珊瑚三栖位的锚点、门洞、命中圈、`maxSize`、文案、`CAVE_CLIP`）；`pond.ts` 新增 `Fish.hide`（`hide/visit/sleep × to/inside/out`）、`Pond.tap()` 返回 `TapOutcome`、`spotOccupant/peekAt/rustle`、`paintTucked()`，受惊躲藏、邀请占位、请出、夜间归栖、食物诱出、开缸 80s 后的自主串门；`art.ts` 的 `paintReefMotion(ctx, t, opts?)` 支持节奏/夜色/减少动态/沙沙响/海草合拢/珊瑚高光，并加两簇前景短草；`tank.ts` 调整绘制顺序并接入悬停标签与点击提示。
- 自动验证：`npx tsc --noEmit` 通过；`npm run check` 通过（构建 + vitest 32/32 + Rust 几何 4 项）；`npx playwright test` 12/12（新增「悬停/点击栖位：邀请、等待、请出、恢复为空」回归，使用真实画布坐标）；本次未改动 `src/assets/art` 与 18 槽契约（校验时 `check:art` 报 `dragon.webp` 为 216×28 而非 156×28，该文件在 22:03 被并行会话改写，不属本次改动，未回滚）。
- 截图审稿（本地 `.qa/`，不入库）：`scenery-day-a/b.png`、`scenery-zoom-day-*.png` 实看白天三栖位被占（团子缩在石洞洞口裁切压暗、蓝吊藏于海草后、蓝吊停在粉珊瑚顶、两簇前景短草可见），`scenery-night.png` 实看夜间睡眠者、夜色叠层与月夜微光；`scenery-day-b.png` 悬停标签显示「石洞 · 团子 · TIDE CAVE」。第一版短草放在右侧肩部，截图发现会被右侧竖栏 HUD（逻辑 x 272–312、y 43–237）遮住，已移到管珊瑚与石洞之间及石洞右脚。
- 未验证：真实 Tauri 原生窗口内的悬停/点击与 0.5× 桌宠模式手感；仅浏览器预览（含 640×560 下自动 0.5× 与 520×640 设置页）实测。

## 2026-12-22：新泳者物种「鲸鱼女仆 · 小鲸」（`swimmer-whale`）

- 造型：按用户提供的蓝发鲸尾女仆形象手写像素精灵 `buildWhaleSwimmer()`（48×36，面朝右，23 色）：蓝色长卷发与青蓝发梢、白色荷叶边女仆头饰与呆毛、鳍状耳与浅蓝蝴蝶结、大眼腮红笑脸、海军蓝女仆裙 + 绣小鲸的白围裙 + 金色滚边、白泡泡袖、白袜深蓝鞋、深蓝鲸尾与双叶尾鳍。三帧是同一条行进波的均匀相位（0→1→2→0）：鲸尾扫动、长发/呆毛/裙边/腿/手臂按相位差依次摆动。
- 动作连贯：`pond.ts` 抽出 `creatureFrame(kind, beat, intensity, turnHold)`（保留并行会话的守护龙连续循环逻辑），`swimmer-whale` 按 `floor(beat*3)%3` 连续循环 0→1→2→0，滑行/转身时停在划水中帧，不再套用「上摆/下摆/中性」跳帧。
- 物种接入：`art.ts`（`SwimmerKind`、`residents` 设计元数据/简介、`SPECIES_LABELS`、`fishBuilders`）、`model.ts`（`RESIDENT_SPECIES`、`SPECIES_GROUPS` 泳者组第 4 位）。设置页自动出现第 4 张泳者卡（单条可选「单条『小鲸』鲸鱼女仆」，多条单选 6 条、混养 9 条）。
- 美术包：`gen-pixel-pack.mjs` 增导 `swimmer-whale` 并把包版本升到 `0.4.0`（19 槽）；`check-art.mjs` 增规格 `48×36 / 3 帧 / ≤24 色`；`manifest.schema.json`、交付模板、美术交付任务书、README、ARCHITECTURE 同步 19 槽/15 物种。`gen-pixel-pack.mjs` 改为经 Vite `ssrLoadModule` 加载 `art.ts`，修复 Node 22 下无扩展名 TS 导入报 `ERR_MODULE_NOT_FOUND` 的问题；`npm run art:pack` 重导出，`npm run check:art` 19 槽通过（守护龙 72×28 的并行改动一并保留并重新导出）。
- 自动验证：`npx tsc --noEmit` 通过；`npm run check` 通过（构建 + vitest 34/34，新增 2 项鲸鱼女仆测试：三帧互异/≤24 色/轮廓体量相近/0→1→2→0 连续帧序/龙帧序未变；单条/6 条/混养 9 条游动、受惊、进食）；`npx playwright test` 13/13（新增「设置页泳者组 4 张卡、单条小鲸、6 条鲸鱼女仆、混养 9 条、预览条与设置页无横向溢出」回归）。
- 截图审稿（本地 `.qa/`）：`whale-dark.png` / `whale-light.png`（8× 三帧联系表）、`tank-whale-single.png`、`whale-intank-zoom.png`、`tank-whale-seq.png` / `whale-seq-crop.png`（1× 缸内 6 连拍，可见尾巴/长发/腿/手臂相位连续变化）、`tank-whale-school.png`（6 条鲸鱼女仆群游）、`settings-whale-swimmer.png`（泳者组新卡片，48×36 卡面比原泳者大且自动换行，无溢出）。
- 未验证：真实 Tauri 原生窗口与 0.5× 桌宠模式下的实际观感；仅浏览器预览（1× 与 0.5× 自动缩放）实测。


## 2026-12-31：品牌标识更新（潮汐灯徽标 + 舷窗灯笼应用图标）与 README 改版

- 母版：重写 `src/app/theme/logo.ts` 两张像素母版以匹配 UI 改造后的深海色板——16×16「潮汐灯」徽标（2px 切角深海方砖、海洋蓝玻璃边、暖金灯笼：提环 / 灯帽 / 8px 宽灯身 / 珊瑚灯火 / 底座，礁石青两行潮线与气泡，柔和暖色光晕）与 32×32 舷窗应用图标（切角深海砖 + 海洋蓝渐变舷窗环、4 枚珍珠金铆钉、深水光柱、同一盏 12px 宽灯笼与珊瑚灯焰、礁石青潮线、珊瑚枝与气泡）。`emblemSvg()` 输出结构与 `conchIconSvg()` 保持不变。
- 导出：`scripts/gen-logo.mjs` 品牌板改为 800×300 深海径向渐变背景（`docs/art/logo.png`）；`npm run art:logo` 重新导出 `public/icon.svg`、`public/icon.png`(128)、16 个桌面 PNG、`icon.icns`、`icon.ico`、android/ios 33 个 PNG 与品牌板；`npm run check:logo` 通过。
- 文档：重写 `README.zh-CN.md` 与 `README.md`（居中品牌板 + 新徽章配色 + 新 hero 截图 + 2×2 截图画廊；更新居民、透明活动带、鱼对白与复制气泡、新 HUD、深海玻璃界面、品牌与配色等亮点；更新快捷键、拖拽 / 工具栏 / 右键菜单说明、项目地图、隐私说明与文档索引）；`docs/ARCHITECTURE.md`、`docs/CREDITS.md` 的品牌标识描述由「潮鱼」改为「潮汐灯」；`tests/browser/tank.spec.ts` 回归标题同步更名。
- 截图：更新 `docs/screenshots/tank-preview.png`（2× 混合鱼群 + 阿曜游出上沿活动带，模拟桌面渐变背景与白天时钟），新增 `clipboard-conch.png`、`settings.png`、`species.png`、`conch.png`，全部由当前构建实拍并压缩。
- 验证：`npm run check` 通过（构建 + vitest 18 文件 238 条 + Rust 宿主测试 9 项）；`npm run art:logo` / `npm run check:logo` 通过；`npx playwright test` 72 通过 / 1 跳过 / 1 既有失败（透明水角像素 alpha 基线，与本次无关，改前即 60/1/1）；品牌标识回归 `uses the pixel tide-lantern emblem…` 通过。未在真实 Tauri 安装包 / Dock 里目视新图标（沿用既有系统图标缓存说明）；README 未在 GitHub 网页端实渲染，本地已校验全部相对链接与图片路径存在。
