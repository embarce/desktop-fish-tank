# 系统架构与产品边界

## 需求对应

1. 窗口：固定逻辑尺寸 `640×560`（320×280 像素画布的 2× 整数倍），无边框、独立置顶、初始在**主屏**右下并留约 54×216 的安全留边；桌宠预设 0.5× 显示为 320×280。顶部品牌徽章与拖动把手由 macOS 原生 `NSEvent` local monitor 在 webview 之前截获真实 mouseDown 并调用 `NSWindow.performWindowDragWithEvent:`（其它平台走 `startDragging`）；命中矩形由前端按真实 DOM 坐标同步给 Rust，潮汐匣打开或工具栏隐藏时撤销，异步兜底不再合成鼠标事件；手动摆放的左上角位置会被记住，缩放或开关潮汐匣只在必要时夹紧到工作区而不重新停靠右下角，尺寸未变时完全不移动窗口；右上折叠键可收起/展开右侧照料竖栏并记住偏好；设置独立、可见时使用原生所需焦点。工作区切换常驻仍需验证，尤其全屏和其它桌面。
2. 鱼缸：程序化 Canvas 在 320×280 逻辑像素上绘制透明底像素礁石岛（`src/app/theme/art.ts` 是唯一绘制源）：默认 9 条鱼（5 种：3 小丑鱼、2 蓝吊、2 黄吊、1 河豚、1 神仙鱼）+ 守护龙「阿曜」共 10 条，另有海马、贝壳、海草与顶部实时点阵时钟/日期；设置页管理缸里的居民：可选`单条`（1 位居民）或`多条`，多条时可只选一种（6 条同种）或混养 2–6 种（9 条混合，固定搭配保留原编队：鱼 9 / 龟 6 / 章鱼 7 / 泳者 6；加入鲸鱼女仆后泳者共 4 种，选满 4 种时按 9 条混合编队），勾选守护龙时再追加 1 位「阿曜」；物种池含鱼 5 种、海龟 2 种、章鱼 3 种、泳者 4 种（小汐/阿橙/桃桃/鲸鱼女仆小鲸）、守护龙 1 种（共 15 种）。守护龙「阿曜」也在物种列表里可选：单独养、或混养时带上（最多 1 位），不选则缸里无龙。切换只重建对应名册并自动分配站位与领地（默认 9 鱼沿用人工调好的礁石航道；单条给宽阔中央领地；已无夜间睡眠，夜间只改灯光、节奏与时段基线），保留鱼食、气泡与点击状态。轻触涟漪、喂食、天气粒子、龙气金点与夜色叠层即时有效。礁石上的石洞、左侧海草丛与右侧粉珊瑚顶端是三个单容量栖位（`src/app/domain/scenery.ts`）：居民可受惊钻入、被点击邀请或自主串门（`hide: hide/visit × to/inside/out`，海龟与守护龙因体型被排除；夜间同样可叫入/叫出），点水面/点栖位返回 `TapOutcome` 由鱼缸转成提示；石洞按洞口椭圆裁切压暗、海草按占用状态合拢并在鱼后层绘制，`paintReefMotion` 额外接收节奏/夜色/减少动态/沙沙响与占用状态，规则见 [SCENERY.md](SCENERY.md)。实体居民是同一个生态模型，状态不直接决定机器使用策略；只能在明确切换时改变观赏节奏。关掉数据采样仍可玩。 互动层由 `src/app/domain/dayclock.ts`（晨/昼/暮/入夜/夜航/深宵六段、夜灯与速度曲线）、`interaction.ts`（分档/阈值/时段与天气参数、默契/讨食预算）与 `pond.ts` 的 `FishMood` 状态机（curious/escort/annoyed/greet/gather-light/lookup/beg/peck-rain/storm-dive）组成；天气源在 `src-tauri/src/weather.rs`（Open-Meteo，6 小时过期，缓存于 `meta`）；地点获取由 `src/app/domain/location.ts` 与 `weather_locate_ip` 承担：IP 粗定位（ipwho.is / ipinfo.io，城市级，可关）、手动搜索全球城市、以及用户点击后向系统申请一次权限的精确定位（macOS 见 `src-tauri/Info.plist`）。
3. 系统：Rust `sysinfo` 采样 CPU、内存和可用磁盘。CPU 要短间隔两次刷新，采集在线程中，防止窗口命令阻塞。`snapshot` 的 `null` 是“未知”，沿用最近有效值，错误按字段登记。后台 `tide-sampler` 线程每 5 秒采样一次，更新快照、`emit("snapshot")` 并写入 SQLite `metrics_history`（保留 24 小时且最多 20000 条）；`sample_now` 仍可即时采样。设置页用 `metrics_history` 画最近 120 点曲线，用 `relieve_memory` 做不弹权限框的内存整理：释放本进程分配器缓存（`malloc_zone_pressure_relief`）并尝试 `/usr/sbin/purge`，用 `vm_stat` 前后差值报告实测变化与真实结果（普通用户通常得到 `permission-denied`）。`focusMinutes` 是预留数据，当前恒 0；不从 `ability` 权限猜测实际授权。UI 的浏览器预览按当日分钟做缓慢周期、有清晰边界，**只用来看交互**。
4. 天气由设置显式提交城市，服务仅 HTTPS。用 Tokyo 以外的其它城市名由地理编码回传坐标，结果可在人工断网时显示错误，不覆盖之前的有效天气。`set_weather(null)` 的 UI 按钮尚未接入，服务函数已支持。
5. 潮汐匣和复制：剪贴板引用由本机读取，原件永不删除。用户可只复制选中文件的**名称/大小报告**，或显式复制单个普通字节文件到程序缓存。两者不等价。托架引用与已暂存副本登记在 SQLite `shelf_files`，启动时恢复；缓存文件缺失则退回“仅引用”并清理孤儿缓存文件。单个副本目前无 UI 重选/重命名、跨应用粘贴、取消或不完整断点恢复。纯文本历史由后台监听写入 `clipboard_history`（仅纯文本、≤64 KB、≤200 条、去重、可暂停、跳过隐藏/临时/自动生成类型），不保存图片或文件字节；每次成功记录后广播 `clipboard-history`，鱼缸抽屉顶部的剪贴板预览实时显示最近几条。文件引用只在点击“从剪贴板拾取”时显式读取；后台没有文件剪贴板轮询，不打断访达或微信的另存为/文件承诺，`porter-shelf` 广播更新后的列表；存入副本仍需用户显式点击，完成后广播 `porter-progress` 的 `Done` 并刷新托架。
6. 设置：`aquarium.json` 通过 Tauri Store 保存，键为 `settings`。当前可用的是水声开关、减少动态、城市输入、手动天气、鱼缸大小（0.5 桌宠 / 1 标准）、竖栏折叠 `railCollapsed`、居民选择 `tankResidents`（`mode: single | school`，`species` 为去重后的物种列表，含可选物种 `dragon`；`school` 最多 6 种，缺省为 5 种鱼 + 守护龙混养的默认 9 鱼 + 1 龙名册）。旧存储的 `tankTheme` / `dragon` 在归一化时迁移为对应居民选择（`dragon: false` 迁移为不含守护龙的搭配，缺省保留守护龙）并丢弃旧字段。保存后原生经 `notify_settings` 命令广播 `settings-changed` 事件，浏览器预览经同源 `storage` 事件，已打开的鱼缸窗口实时应用新居民（不改尺寸/声音等其它状态）。自启、屏幕常亮、前台类别感知、佩戴状态没有接系统能力，三项 UI 禁用；`sound` 默认关，`reducedMotion` 尊重 OS 的减少动态。
7. 本机 SQLite：应用数据目录下 `lantern-tide.sqlite3`（WAL、文件权限 0600、`PRAGMA user_version` 迁移）。表：`metrics_history`、`clipboard_history`、`shelf_files`、`meta`。所有连接由 `Mutex<Connection>` 串行，命令与后台线程共享同一个 `Arc<Database>`。数据库查询只返回业务字段与有界预览，不返回来源路径或整段剪贴板文本；剪贴板写回由 Rust 按 id 从库中取出完整文本完成。所有 `NSPasteboard` 访问经全局互斥锁串行（并发访问曾实测触发 SIGSEGV）。

## 界面皮肤（像素 HUD）

- 视觉令牌：`src/styles/index.css` 定义深海色板（`--sea-950…500`、`--cream-*`、`--gold-*`、`--mint-300`、`--coral-400`）与 `--font-ui` / `--font-pixel`。鱼缸 HUD、潮汐匣与设置窗口只使用这些令牌；硬 2px 边框、0 圆角、偏移实色阶梯投影、方形拨钮与选区、16px 像素网格底纹。
- 字体分工：中文标题与正文用 Noto Serif SC（可读性优先）；Silkscreen 只用于纯拉丁眉标、计数、版本与数字读数，混合文案拆成 `<b>` 拉丁 + 中文回退两段，避免中文被缩到 8px。
- 图标：`src/app/lib/dom.ts` 的 `ICON()` 是 16×16 单色像素位图（行合并为 SVG path + `shape-rendering="crispEdges"`），每像素 1 CSS px，不旋转，选中态用色块与内描边表达。
- 滚动：`#app` 高度 100%，设置页 `.set-body` 为内部滚动容器（标题栏固定）；鱼缸提示条位于像素日期下方（top 112px，桌宠模式按 `--tank-scale` 缩放），不遮挡时钟。
- 居民预览卡画布以整数 2× 最近邻显示且不缩放，保证与鱼缸内精灵像素一致；像素美术包（19 槽）与界面图标互不混用。
- 品牌标识：`src/app/theme/logo.ts` 是唯一母版——16×16「潮汐灯」徽标（深海方砖、海洋蓝玻璃边、暖金灯笼与礁石青潮线）用内联 SVG（按色合并成 path、`crispEdges`），在鱼缸 HUD 以 32px（2×）、设置标题栏以 40px 显示；32×32 舷窗应用图标（海洋蓝舷窗环、珍珠铆钉、同一盏灯笼、珊瑚枝与潮汐波纹）由 `scripts/gen-logo.mjs` 以最近邻导出 favicon、Tauri 桌面 PNG、`.icns`（iconutil，16px 槽用徽标）、`.ico`、android/ios 生成目录与 `docs/art/logo.png` 品牌板；`scripts/check-logo.mjs` 逐像素校验导出物未过期。

## 数据流

```text
系统采样线程 ── snapshot ──► 映射(tide.ts) ──► 鱼缸节奏 / 状态文案
      │
      └─► metrics_history (SQLite) ──► 设置页系统状态曲线
内存整理 ── 进程压力释放 + purge 尝试 + vm_stat 前后差值 ──► 结构化结果（仅实测值）
时钟 / 天气 / 本地偏好 ───────────────┘
原生剪贴板 ── 仅文件引用元数据 ──► porter_pick ─► 潮汐匣 UI ─ 选择/显式操作 ─► 私有副本
                                               └─ 名称大小只读报告（不含字节）
潮汐匣引用/副本登记 ◄── SQLite shelf_files ──► 启动时恢复 Ledger
原生剪贴板文本 ── 650ms 轮询 changeCount + 类型过滤 ──► clipboard_history (SQLite)
设置窗口 ── settings（本机偏好）──► aquarium.json ── notify_settings / storage ──► 鱼缸实时换居民
         ── metrics_history / relief / clipboard_* / storage_stats ──► SQLite 与系统
```

公开边界以 `src/app/domain/model.ts` 与 `src-tauri/src/contract.rs` 为准。IPC 命令返回业务字段，不带任意本地路径、文件名所隐含的 URL、原始窗口内容。`porter_pick` 丢弃的文件只给跳过计数，避免把名字渲染成 HTML。凭 app identifier 隔离不同用户/系统账户下的存储。文件名用 `textContent`/`setAttribute` 写入，网址不进入图片 `src`。

## 不做与以后做

- 不接生物识别、摄像头、自动签到/游戏脚本、键盘记录、录屏；没有追踪分析。剪贴板只记录纯文本历史并支持暂停/清空，不保存图片、文件字节或网页历史。
- 登录自启要走平台登录项和明确关闭方式，不能用隐藏计划任务；本机实际登录项没有被脚本添加。
- 没有自签名。默认 `desktop:build` 可以制作 `.app/.dmg` 等开发包；不是公证发布版。macOS 达发展系统与旧系统兼容性分别测，Windows 需要 WebView2、窗口置顶、AllowsTransparency 和通知边界实测。
- 图片资产按 19 槽像素契约（`docs/art/美术交付任务书.md` v3：场景/海马/鱼食/5 鱼/龙/2 海龟/3 章鱼/4 泳者，含 48×36 的鲸鱼女仆）交付，由 Canvas 整数倍最近邻合成；运行时当前直接由 `art.ts` 的像素缓冲绘制，`src/assets/art` 的 0.4.0 WebP 包（19 槽，已通过 `check:art`）尚未热加载。将来真实美术若需要骨骼/视频，先改渲染层，别假设静态精灵支持。透明像素点击穿透、Windows click-through 与原生异形窗口是工艺阶段，当前窗口仍是透明矩形。
- 扩展功能在 NEXT 排队，美术不阻塞先做采样、透明命中与数据通路的安全评审。
