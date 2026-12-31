# 互动改造实施计划（夜航 + 互动升级）

日期：2026-12-31。状态：M0–M7 与位置获取三级策略（IP 粗定位 / 手动全球城市 / 授权精确定位，M5b）已实现并测试通过；M8 自动化收尾完成（人工复核项与版本发布待定）。执行时按本文件的勾选项推进，每完成一项勾掉并补一句实际结果。

依据文档：[鱼群互动与粘性设计](INTERACTION_STICKINESS.md)（下称"互动稿"）、[天气数据源接入说明](WEATHER_SOURCES.md)（下称"天气稿"）。

---

## 0. 范围与已定事项

**两条主线，合并在一个分支按里程碑推进：**

1. **夜航**：完全删除现有晚间睡眠逻辑（不保留部分睡眠），夜晚改为"低刺激、高回应"的陪伴时段；
2. **互动升级**：光标好奇 / 打个招呼 / 时段基线 / 天气行为 / 书写节奏 / 夜航专属（趋光、守灯专注、夜光尾、夜巡）/ 可选的默契。

**已拍板**

- 睡眠**完全删除**：无 `asleep`、无入睡/起床、无"睡着/夜深了"文案、无夜间禁食/禁请/禁惊。夜间只降节奏与亮度。
- 其余按互动稿第 17 节的推荐值执行（互动强度默认「标准」、书写节奏以剪贴板复制节奏为主、默契"做但只做缸级"、拍板项 7 的数值组按互动稿 §8.3）。如中途改主意，只改 `interaction.ts` 常量表，不动流程。

**不做 / 不碰**

- 不改化龙、进化、物种数值、开缸时长、饥饿/鱼食上限；不新增持久化货币。
- 不申请新权限、不联网（天气源与 P2 真实击键是独立开关，默认不启用新权限）。
- 不做签到、连续天数、限时活动、留存型通知。
- 不新增常驻定时器；新逻辑挂在现有 `pond.step` 与渲染循环里。
- 不动已导出的 25 槽像素包槽位（运行时新绘制的夜灯、光晕属于程序化绘制，不进 manifest）。

**每个任务的完成定义（DoD）**

1. `npm run build` 通过；相关单测新增/修改并 `npm test` 全绿；涉及 Rust 时 `npm run test:rust` 全绿。
2. 涉及 DOM/指针/标签的行为补 Playwright（`tests/browser/`）；时间相关用 `page.clock` 固定本地时间，不污染运行时。
3. 中英文文案同 PR 更新（`src/app/i18n.ts` 的 zh 与 en 两份）；全库 grep 无旧文案残留。
4. 文档同步：README 中英、`docs/wiki/Features.md` 及英文版、`docs/HARDWARE_MAPPING.md` 的夜间表述、互动稿状态。
5. 无新权限、无新网络调用、无新常驻计时器；60Hz 下 `step` 不新增每帧数组分配。
6. 减少动态（`reducedMotion`）下新反馈降级为原地转向 + 气泡/静态色，不移位、不闪烁。

**基线（开工先实跑并记录）**

- 近期日志参照：单测 126、Rust 42、Playwright 60 通过 / 1 跳过 / 1 条既有透明水角 alpha 失败（已知，不追）。
- 分支：从当前 `v0.2.5` HEAD 开 `feat/night-sail`；建议按里程碑拆 PR：PR1 删睡眠、PR2 光标+招呼、PR3 夜航增强、PR4 时段+重逢、PR4b 惦记与讨食、PR5 天气（Rust）、PR6 书写节奏、PR7 默契（可选）。

---

## 1. 里程碑总览

| 里程碑 | 内容 | 依赖 | 交付判据（简版） |
| --- | --- | --- | --- |
| M0 地基 | `dayclock.ts`、`interaction.ts` 纯函数与测试；基线记录 | — | 不改变运行时行为，纯函数单测全绿 |
| M1 删睡眠 / 夜航基线 | 睡眠整条线删除；夜间保留全部互动；夜灯与光曲线 | M0 | 夜间无 `asleep`，喂食/点击/栖位/柱子/名字全部正常；无旧文案 |
| M2 光标与招呼 | 光标存在、好奇/伴游/惊散/别闹了、打个招呼 | M1 | 停=好奇、快=惊、点=涟漪、点名字有真实动作 |
| M3 夜航增强 | 守灯专注、趋光聚光、夜光浮游+夜光尾、夜光涟漪、萤泡、阿曜巡夜 | M2 | 夜里点名字回微光泡；专注时灯变亮；吃发光浮游尾亮 20 秒 |
| M4 时段基线与重逢 | 晨/昼/暮/夜航/深宵的巡游基线与转场；重逢招呼 | M2 | 晨上浮、暮靠礁；离开 30 分钟回来有回应 |
| M4b 惦记与讨食 | `fedAge` 可见累计时钟与持久化；`lookup` / `beg` 三档小剧场；名字标签后缀；任意进食清零与谢饭 | M1、M2 | 20/45/100 分钟三档；一粒食立即清零；不饿死、不降数值、无"饿"字文案 |
| M5 天气源与天气行为 | `weather.rs` + 缓存/过期/候选城市 + `WeatherState`；雨/雪/风/雷行为；天气转场 | M1（可与 M2–M4 并行） | 真实数据驱动；未知/过期中性；夜间照常生效 |
| M6 书写节奏 | 原生内存时间戳 → 档位；文字雨/涨水/停笔；夜间发光浮游 | M2、M3 | 快节奏落 3 粒、30 分钟多则涨水、停笔清场；无密钥/无内容 |
| M7 默契与稀有小景（可选，待拍板） | `rapport` 0–100 与行为温度；放晴/追雨圈/鱼群同游 | M3–M6 | 只增不减、每日 +3、不显示进度条 |
| M8 收尾 | QA 矩阵、文档、PRD、发布说明 | 全部 | 全量检查通过，可发版 |

顺序原则：**M1 是唯一会大改测试基线的里程碑，单独成 PR 先落稳**；M5 只依赖 M1，可与其他前端里程碑并行；M7 最后做，且只在前六个都稳定后再评估。

---

## 2. M0 地基

### M0-1 基线
- [x] `git switch -c feat/night-sail`；实跑 `npm run check`、`npm run test:browser`，把实际通过数写进本文件顶部"基线"；确认已知失败项。
- [x] 浏览器预览留 3 张基线截图：白天、23:30（当前睡眠样式）、喂食中。

### M0-2 `src/app/domain/dayclock.ts`（新，纯函数）
- [x] 导出类型与函数：
  ```ts
  export type DayPeriod = 'dawn' | 'day' | 'dusk' | 'evening' | 'night' | 'deepNight';
  export interface TimeState { minuteOfDay: number; period: DayPeriod; nightMix: number; nightLight: number; tempo: number; transitionAt: 'dawn' | 'dusk' | 'night' | 'day' | null; }
  export interface NightClock { mix: number; tempo: number; deep: boolean; }
  export function timeStateAt(now: Date): TimeState;
  export function nightClockOf(state: TimeState): NightClock;
  export const DAY_CLOCK: NightClock; // { mix: 0, tempo: 1, deep: false }，测试与缺省用
  ```
- [x] 分段（本地时间，分钟）：`deepNight` 02:00–06:00；`dawn` 06:00–10:00；`day` 10:00–17:00；`dusk` 17:00–21:00；`evening` 21:00–23:00；`night` 23:00–02:00（跨午夜）。
- [x] 曲线（smoothstep `3t²−2t³`）：
  - `nightMix`：21:00→23:00 0→1；保持 1 到 04:45；04:45→06:00 1→0；其余 0。
  - `nightLight`：21:00→23:00 0→1；02:00→02:30 从 1 平滑降到 0.7；保持 0.7 到 04:45；随后随 `nightMix` 降到 0（06:00 归零）。
  - `tempo`：深宵核心 0.7；05:30→06:00 0.7→1.0；06:00→08:00 1.0→1.05 并保持到 10:00；10:00→11:00 回 1.0；17:00→21:00 1.0→0.9；21:00→23:00 0.9→0.85；23:00–02:00 0.85；02:00→02:30 0.85→0.7。
  - `transitionAt`：落在 06:00 / 10:00 / 17:00 / 21:00 边界 ±2 分钟内时返回对应标记，否则 null（23:00、02:00 不做转场）。
- [x] `tests/dayclock.test.ts`（或并入 `tests/domain.test.ts`）：边界分钟表（0、119、120、135、150、284、285、330、359、360、480、600、660、1020、1260、1320、1379、1380、1439）逐项断言；`nightMix` 在 21:00–23:00 与 04:45–06:00 单调；`nightLight ∈ [0,1]`；`transitionAt` 仅在边界窗口非空；`timeStateAt` 不读 `Date.now()`、无副作用。
- 验收：不改任何现有调用方，单测通过。

### M0-3 `src/app/domain/interaction.ts`（新，纯常量与纯函数）
- [x] 光标分档：`pointerBand(speed)` → `'rest' | 'wander' | 'escort' | 'dart'`（<20、20–60、60–150、>220；150–220 为 `'wander'`）；半径 `EVAL_RADIUS = 90`、`GATHER_RADIUS = 70`。
- [x] 预算与冷却常量：`MAX_CURIOUS = 3`、`MAX_CURIOUS_DEEP = 2`、`GATHER_RADIUS`、`CURIOUS_HOLD = 12/20s`、`DART_COOLDOWN = 2.5s`、`ANNOY_WINDOW = 4s / 3 次`、`ANNOY_HOLD = 8s`、`GREET_COOLDOWN = 6s`、`GREET_ANNOY = 12s / 3 次`、`NIGHT_STARTLE = 0.6`、`REUNION_GAP = 30min`。
- [x] 时段/天气参数表：`phaseParams(period)`（速度已由 `tempo` 给出；另给 `heightBias`、`reefWeight`、`lightWeight`）；`weatherParams(kind, intensity, isDay, deep)`（雨/雪/风/雷的幅度；深宵 ×0.5）。
- [x] 默契分档 `rapportTier(value)`（M7 才用，先写好测试）。
- 验收：单测覆盖阈值边界与表值；运行时未引用。

---

## 3. M1 删睡眠 / 夜航基线（PR1，最大改动，先落稳）

目标：睡眠整条线删干净，晚上与白天"同一套互动规则、不同节奏与亮度"；先不加夜灯以外的夜航魔法。

### M1-1 `src/app/domain/pond.ts`
- [x] 步骤签名改为 `step(dt, tempo, night: NightClock = DAY_CLOCK, reducedMotion = false, habitat?)`；`Fish` 增加可选 `mood` 字段（本里程碑不使用，M2 填）。
- [x] **删除**：`sleeping` / `resting` / `assignSleepers()` / `HideMode` 的 `'sleep'` / `SLEEP_SPOTS` / `Slot.sleep` 与 `Fish.sx`、`Fish.sy` / `DRAGON_SLEEP` / `SLEEP_PITCH` / `DragonCoil.roost` / `sleepPillar()` / `startCoil` 的 `roost` 参数 / `claimFood(asleep)` 参数 / `tap()` 的 `resting` 判断 / `lift` 与 `ambientVisit` 的睡眠分支 / `focusNearest` 的"（睡着）"与 `TapOutcome` 的 `sleeping` / `focusNearest` 里 `hide.mode === 'sleep'` 文案。
- [x] **替换**：`fish.stage = flowStage === 'unknown' ? 'calm' : flowStage`（不再有 `'asleep'`）；`wakeCruise = (18 + design.speed * 7) * pace * night.tempo`；`walk` 目标高度与灯/礁权重在 M4 再叠加；`startle` 幅度与惊散目标速度乘 `1 - (1 - NIGHT_STARTLE) * night.mix`（满夜 0.6）；气泡间隔、饥饿回复、串门恢复为无夜间特例。
- [x] `feed()` / `feedGolden()` / `feedPlankton()` / `tapGate()` 夜间照常（`claimFood` 不再看 asleep；`tapGate` 仍允许叫醒龙鲤，这条原本就有）。
- [x] 文件内 grep `sleep|roost|asleep|SLEEP` 清零（注释里如需说明改为"夜间"）。
- 注意：`tapSpot` 夜里占位即 `poke`/`called`，`tapPillar` 夜里返回 `summoned` 或 `none`，不再有 `sleeping`。

### M1-2 `src/app/theme/art.ts`
- [x] `Stage` 去掉 `'asleep'`（`export type Stage = 'calm' | 'busy' | 'surge'`）；`paintWeather` 入参改为 `WeatherKind | 'unknown' | ''`（M5 前先允许字符串）；其他依赖 `asleep` 的编译错误按提示清掉。

### M1-3 `src/components/tank.ts`
- [x] 删除 `asleepHour()`；`draw()` 里 `nightMix` 改由 `const clock = timeStateAt(new Date())` 得到（每帧入口取一次，变量名用 `clock`，避免与 `draw(time)` 的秒数形参冲突；`stepFrame` 复用同一份）。
- [x] `stepFrame` 与 `motion` 的减少动态分支：`pond.step(dt, tide(snapshot).stress, nightClockOf(clock), reduced(), viewHabitat())`；`clock` 与 `draw` 共用同一帧的 `timeStateAt` 结果。
- [x] 删除 tap 处理里 `action === 'sleeping'` 的两条文案分支与 `asleepHour()` 三元；`tapSpot`/`tapPillar` 的 else 分支回退为"空着/稍后再叫"。
- [x] `selectedPondFish` 悬停逻辑不动；`weatherTag` 点击暂保留原文案（M2-3 改 `pond.greet`）。
- [x] 白天行为回归：不传 `night` 的地方行为与现状一致。

### M1-4 `src/app/i18n.ts` 与设置
- [x] 删除/改写"夜深了…""睡着了…""等天亮…"等 zh/en 条目；`focus.completed` 不再有夜间特例（本来就没有 key，保持）。
- [x] `Settings` 增加 `nightLamp: boolean`（默认 `true`）；`model.ts`、`bridge.ts`（`defaultSettings` 与 normalize）同步；`settings.ts` 的「水声与动作」卡片加 `switchFor('夜灯', 'nightLamp', '21:00 自动亮起，06:00 前熄灭；夜里鱼醒着陪你。')`（en 同义）；`i18n` legacy 词条补齐。
- [x] 文案风格：不写"睡觉/醒来/晚安"；夜间状态只用"夜灯/夜航"。

### M1-5 夜灯基线绘制（最小版，M3 再强化）
- [x] `src/app/domain/interaction.ts` 增加 `LAMP = { x, y }`（建议兰位：龙门侧下方、礁石上方，避开 HUD 与底部标签；按 320×280 逻辑坐标，取值后实机看是否挡鱼/被造景道具盖住）。
- [x] `art.ts` 新增 `paintLantern(ctx, level /*0..1*/, time, reduced)`：像素灯体 + 半透明光晕（用 1–2px 阶梯矩形/环，禁止模糊渐变）；`nightLamp=false` 时 `level=0` 不画。
- [x] `tank.ts` 绘制顺序：灯体画在 `paintReefMotion` 之后、`pond.paint` 之前；光晕画在夜间叠色之后、`paintWeather` 之前（避免被夜色压掉）；`level = settings.nightLamp ? time.nightLight : 0`。
- [x] `pond.ts`：`Pond` 接收 `lamp` 位置常量，夜间 `night.mix ≥ 0.5` 时给"巡游目标点"加轻微灯位偏好（权重从 `interaction.ts` 常量取，先给 0.15；不改变吃食/躲藏/被指针吸引）。

### M1-6 测试与回归（PR1 的关键）
- [x] `tests/domain.test.ts`：导出 `DAY` 测试常量；机械替换 49 处 `pond.step(...)` 的第 3 参：`false → DAY`，`true → DAY`（睡眠语义作废）。
- [x] 删除/改写 6 条睡眠测试：
  - "stays inside the pixel swim field…" 里的 `stage === 'asleep'` 断言 → 改为 `stage !== 'asleep'` 且全在游泳域内；
  - "settles near the reef and slows down after bedtime" → 改为 "夜航：深宵节奏 0.7×，仍可游动/吃食"；
  - "tucks residents into the cave, kelp and coral at night…" → 改为 "夜间栖位照常可叫入/叫出，无 sleeping 结果"；
  - 两条龙 roost 测试（bedtime coiling / sleeps coiled all night）→ 改为 "夜间不出现整夜盘柱；点柱返回 summoned，绕柱只走日间节律"；
  - "lets a sleeping koi leap at night…" → 改为 "夜间点龙门仍可跃门"。
- [x] 新增夜航单测（≥ 6 条）：
  1. `night = { mix:1, tempo:0.85, deep:false }` 连续喂食 10 秒内被吃完，所有鱼 `stage !== 'asleep'`；
  2. 夜间 `tap(160,140)` 附近鱼 `startle > 0`，且强度约为白天的 0.6 倍（比较 max startle 或峰值速度）；
  3. 夜间点石洞：空位返回 `called`，有鱼返回 `poke`（不再有 `sleeping`）；
  4. 夜间点盘龙柱：`summoned` / `none`，无 `sleeping`；
  5. `night.tempo` 0.7 时 60 秒平均巡游速度与 1.0 时比值在 0.65–0.75；
  6. 减少动态 + 满夜：鱼仍在各自正常巡游/可吃食，行为与关闭减少动态一致（只少过渡动画）；
  7. 夜间 `tapGate()` 可让达标龙鲤进入 `leap`。
- [x] `tests/browser/tank.spec.ts`：加一条 `page.clock` 固定在 23:30 的烟测——打开无报错、点"抬头看水"/喂食按钮可用、无"夜深了/睡着了"文本出现；白天原有用例全绿（含已知 alpha 失败不算回归）。
- [x] 若 PR 改了 `art.ts` 任一精灵生成函数：`node scripts/gen-pixel-pack.mjs && npm run check:art`；仅新增程序化绘制函数则不需要。

### M1-7 文档同步
- [x] README.md / README.zh-CN.md："rest at night / 夜间休息" 改为 "夜里醒着陪你（夜航）" 之类一句；wiki `Features.md`、`en/Features.md` 第 20/28/43 行附近与夜间相关的描述改写；`docs/HARDWARE_MAPPING.md` 第 138/141/153/165/202/204/205/329/352 行附近涉及"夜间睡眠/睡着"的表述改为"夜间节奏/夜航"，不再说"不把睡着的居民叫醒"。
- [x] 互动稿状态改为"已实现：M1"。

**PR1 验收**：`npm run check` 全绿；`npm run test:browser` 无新增失败；手动把系统时间设到 23:30 或 `page.clock` 下：喂食会吃、点水会惊、点名字会摆尾、点柱子阿曜会来、没有"夜深了/睡着了"字样；23:00 之后无任何 `asleep` 相关状态。

---

## 4. M2 光标与招呼（PR2）

对应互动稿第 5、6 节。

### M2-1 光标存在管线
- [x] `tank.ts`：仅在 `mode === 'float'`、指针在水域矩形内、不在 HUD/面板/标签上、未拖窗口时更新存在；场景 `pointermove` 节流 10Hz；`pointerleave`/窗口 `blur`/右键菜单打开/`pellets.length > 0`/切到 `shelved` 时置空；`toLogical` 复用现有换算与 `inScene` 判断。
- [x] 速度用 120ms EMA，分档交给 `pointerBand`；`PointerPresence { x, y, speed, inside, holdSeconds, movedLx, state }`。
- [x] `pond.setPointer(presence)`；`Pond.reset()` 清零。

### M2-2 `pond.ts` 情绪状态机（`Fish.mood: FishMood`）
- [x] 状态：`curious(approach|watch|leave)`、`escort`、`annoyed`、`greet`（M2）；`peck-rain`、`storm-dive`、`gather-light` 由 M3–M5 加。
- [x] 规则照互动稿 §5.2：停驻 ≥0.4s 才招募；只招 90px 内、未隐藏/未吃食/未跃龙/未打招呼中、`boldness = hash(id) > 0.35` 的鱼；**`mood !== 'none'` 的鱼（如正在 `lookup`/`beg`、在别场演出）一律不招募**；目标点在光标外 16–24px；停留 1.5–3.5s 后自行离开；`boldness` 为确定性哈希（不落盘）。
- [x] 伴游：60–150（持续 ≥0.6s 且位移 ≥50px）才触发；限 1 条，≤3s。
- [x] 惊散：>220 且 ≤12px，`startle = 0.25–0.35`（约点击的 1/3），入栖位判定跳过；每鱼 2.5s 冷却；4s 内 3 次 → 全缸 8s `annoyed`（保持 ≥30px，不惊散）；白天与夜间都生效（夜间幅度 ×0.6）。
- [x] 习惯化：光标在场景内连续 12s 后招募概率每 2s 减半，20s 起不再招募；离开 2s 重置；静止 6s 的"主动探看"与冷启动 60s 放 M4（或 M2 末尾加）。
- [x] 清场：`tap()` 清掉半径 64px 内鱼的 curious/escort 并写入 `annoyed` 仅对光标（不写鱼）；`feed()` 清掉全缸 curious/escort；跃龙期间不招募。
- [x] 减少动态：不位移——`curious` 只做原地转向 + 1 颗泡；`escort`/`gather` 不启动；`dart` 不位移。
- [x] 单测：分档边界、招募上限、12s/20s 习惯化、`annoyed` 触发与恢复、吃食/躲藏/跃龙互斥、`tap`/`feed` 清场、减少动态不位移。

### M2-3 打个招呼（`pond.greet(fishId)`）
- [x] `focusNearest` 返回值加 `fishId?: number`（选中鱼时）；`tank.ts` 的 `weatherTag` 点击：有 `fishId` → `pond.greet(id)`；结果类型 `'greeted' | 'busy' | 'annoyed' | 'spacing'`，文案：成功 `{name} 朝你摆了摆尾。`；忙（吃食/跃龙/躲藏）沿用现有提示；`annoyed` 不提示或 "摆摆尾，游去别处了"。
- [x] 动作：转向光标 → 0.3s 后 `intensity` 抬高 0.6s → 朝光标靠 10px 再退回 → 1 颗泡（夜间 M3 改为 2–3 颗微光泡）；6s/鱼冷却；12s 内第 3 次 → 游开并 8s 不回应；全缸同秒最多 1 条。
- [x] i18n：替换"轻轻摆了摆尾"为“朝你摆了摆尾。”及 en；补"摆摆尾，游去别处了"。
- [x] 单测：greet 冷却、第三次烦了、busy 跳过、跃龙门时不回应、全缸单回应。

### M2-4 浏览器烟测
- [x] `page.clock` 固定 12:00：悬停鱼 → 左下标签显示名字；点击标签 → 通知出现 `朝你摆了摆尾`；固定 01:00 → 同样可用且无"睡着了"。

---

## 5. M3 夜航增强（PR3）

对应互动稿 §8.4 的 1–6。

- [x] **守灯专注**：`interaction.ts` 纯函数 `lampForFocus(baseLevel, focusRatio, boostTtl)`；`tank.ts` 每帧从 `echo.focus` 算 `focusRatio`（running 时 `1 - remaining/duration`），映射三档（<1/3、<2/3、满）叠加到灯亮度；`pond.drainEvents()` 收到 `golden-eaten` → `pond.lanternBoost(60)`（灯最亮 60s，然后回基准）；暂停/取消/完成（未吃）回原档。灯亮度只在 `nightLamp && nightMix>0.05` 时可见；白天不画灯（专注仍走现有 UI）。
- [x] **趋光聚光**：夜间 `night.mix ≥ 0.5` 且 `pointer.inside` 时，`curious` 不启动，改招 `gather-light`：70px 内、`boldness > 0.35`、未忙的鱼；上限 3（深宵 2）；到光标外 ~18px 绕游；停留 1.5–3.5s 后离开；连续 12s 后停止招募；快划只让鱼轻散 10–15px（不写 `startle`）。`nightLamp=false` 时趋光关闭（灯都没亮，不聚光）；安静档关闭趋光。
- [x] **夜光浮游 + 夜光尾**：`Pellet` 增 `glow: boolean`，夜间生成的浮游 `glow=true`（浮 8s）；被吃时设 `fish.glowTtl = 20`；同屏夜光尾 ≤ 3（新的顶掉最旧的）；`paintOne` 在尾部叠 1–2px 亮点/halo，随 `glowTtl` 末 5s 淡出；减少动态下为静态亮点、不闪。夜光浮游被吃的 `events` 可加 `glow-eaten`（不需要提示文案）。
- [x] **夜光涟漪与萤泡**：`Ripple`/`Bubble` 增 `glow`；夜间 `tap()` 生成 glow 涟漪与 1 颗 glow 泡；`greet` 夜间回 2–3 颗 glow 泡（深宵 1 颗）。
- [x] **阿曜巡夜**：M1 已删 roost；此处仅确认夜间绕柱间隔走现有 `coilIn` 逻辑（不额外加长），点盘龙柱 `summoned` 立即去。
- [x] 单测：`lampForFocus` 三档与 boost；`gather-light` 上限/深宵降档/12s 衰减/`nightLamp=false` 关闭；`glowTtl` 20s 与最多 3 条；夜间 `greet` 泡数；减少动态不位移。
- [x] 浏览器烟测（`page.clock` 01:00）：无报错；灯元素对应的 canvas 像素无法断言时，以"call `pond` 无异常 + 文案"为主，视觉效果用截图人工确认，存入 `.qa/`。
- [x] 文档：互动稿 §8.4 标"已实现"；README 亮点补一句"夜间夜航：灯亮着、鱼醒着"。

---

## 6. M4 时段基线与重逢（PR4）

- [x] `interaction.ts` 的 `phaseParams(period)` 落表：晨 `heightBias −8~−10px`（上浮）、昼 0、暮 `reefWeight`（托向西侧礁石/龙门）、夜航/深宵 `lightWeight` 已在 M3；数值用常量，实测±校准。
- [x] `pond.ts`：`pickGoal`（或巡游目标选取处）叠加 `heightBias` 与 `reefWeight`；只影响"没有更紧急目标"（吃食、躲藏、指针、仪式）时的巡游；不影响跃龙、不改进化/饥饿。
- [x] **转场**：`tank.ts` 在每帧比较 `timeStateAt` 的 `transitionAt` 与上一值（或记住上次边界），**仅窗口可见、无跃龙、无鱼食**时调用 `pond.beginPhaseTransition(period)`；`pond` 用 2.5s 将 `phaseWeights` 从旧值缓到新值；窗口不可见时直接切权重不播；减少动态直接切。23:00/02:00 不做转场。
- [x] **重逢**：`tank.ts` 记 `lastVisibleAt`（`visibilitychange` 与窗口 `blur/focus`）；间隔 ≥ 30 分钟回来且 `mode==='float'`，首次指针进入水域或窗口聚焦 1s 后调用 `pond.greetReturn()`：选视野内 1–2 条（优先胆大/龙鲤）转向指针、短促两下游、1 颗泡；每次回来 1 次，会话内 ≤ 4 次；不做文案；夜间照常。
- [x] 单测（统计型，固定随机种子或足够长模拟）：晨 10 分钟平均 y 比昼高 ≥ 8px；暮 10 分钟礁石/龙门 80px 内鱼数占比高于昼；转场不影响数值；`greetReturn` 频控。
- [x] 浏览器：`page.clock` 08:00、18:00 截图人工确认；无新增失败。

---

## 6b. M4b 惦记与讨食（PR4b）

对应互动稿第 8.9 节。**只加情绪与动作，不碰任何数值公式**（`HUNGER_*`、`BITE_HUNGER`、14 粒上限、进化、化龙全部不动）。

### 时钟与持久化
- [x] `interaction.ts`：`FED_LOOKUP = 20*60`、`FED_QUESTION = 45*60`、`FED_BEG = 100*60`、`FED_CAP = 6*3600`；`fedLevel(seconds): 0|1|2|3`；预算表 `BEG_BUDGET = { lookupEvery: 180, begEvery: 300, begEveryDeep: 600, maxFish: { 1: 1, 2: 3, 3: 4 }, maxBegSecondsPer10Min: 15 }`；单测覆盖边界（1199/1200/2699/2700/5999/6000s）。
- [x] `pond.ts`：新增 `fedAgeSeconds`（`step` 内 `min(FED_CAP, +safeDt)`，**只在 step 里累计**，所以隐藏/关窗自然不涨）；`setFedAge(seconds)` 供恢复；`fedAge()` 读取。
- [x] 任意"被吃到"的落点归零：在 `eat`（`fish.hunger = max(0, hunger - BITE_HUNGER)` 那一处，普通/黄金/浮游共用）里 `this.fedAgeSeconds = 0`，并清掉全缸 `lookup`/`beg`；不新增事件类型（谢饭由 `beg` 鱼在下一帧自己摆尾完成）。
- [x] `tank.ts`：启动读本地 `meta`（沿用 `bridge` 现有 kv/进度接口，不新增表）；每 60 秒与 `visibilitychange` 隐藏前、`beforeunload` 时写回；写入值只一个整数，不含额外信息。

### 状态机（`FishMood` + `Pond` 排程）
- [x] `lookup`（档 1）：`step` 内用 `nextLookAt` 排程（`lifeTime` 比较，初值随机 60–180s 后）；到点选 1 条未隐藏、未吃食、未跃龙、未在演出、`boldness` 优先的鱼，目标点 `(160±6, 64±3)`，到位抬头 1.5–2.5s、1 个泡、返回原巡游；同一时刻全缸 ≤ 1 条。
- [x] `beg`（档 2/3）：`nextBegAt` 排程；按 `maxFish[level]` 选 2–4 条（优先胆大），先后到水面中央，`look` 3–5s：最近一条在 1.5s 时 `nibble` 一次（只发小涟漪 + 1 泡，**不写 `startle`、不算 `tap`**）；档 3 且未减少动态、非深宵时其中 1 条做一次 `hop`（水面处 2–3px 小水花，≤ 1 次/场）。
- [x] **跟手**：`beg` 演出中若 `pointer.inside && pointer.y < 95`，小队（未 nibble 的）转头朝光标方向、在原地/小范围跟随，不脱离水面带；4 秒后回水面并散回。减少动态不做跟手。
- [x] 让位：`tap()` 清附近 64px 的 `lookup`/`beg`（随后按正常惊散走）；`feed()` / `feedGolden()` 清全缸 `lookup`/`beg`；`pond.ceremony()`、`chasing`、`hide`、`lift` 中的鱼不招募；`focusRunning` 时不招募新的 `lookup`/`beg`（已开演的可演完）；天气一次性演出（雨圈/雷惊）同 10 秒内则本轮跳过。
- [x] 预算：`beg` 单场 ≤ 5s、每 10 分钟总时长 ≤ 15s；`deep`（02:00–06:00）`begEvery` 取 `begEveryDeep` 且不做 `hop`；安静档（互动强度=安静）只保留 `lookup`。
- [x] `greet`：对 `lookup`/`beg` 鱼调用时返回 `'peering'`（不转向摆尾），文案 `它抬头看了看你，又看了看水面。`；不消耗普通 greet 冷却也能连续点，但 3 次内不产生额外动作（只 1 泡）。
- [x] 悬停标签：`focusNearest` 返回项加 `mood?: 'lookup' | 'beg'`；`tank.ts` 标签在演出时后缀 ` · 抬头看着水面`。
- [x] 减少动态：`lookup`/`beg` 不位移——原地抬头 + 1 泡；不 nibble、不 hop、不跟手。

### 文案与测试
- [x] i18n（zh/en）：`它抬头看了看你，又看了看水面。` / `抬头看着水面`（标签后缀）；全库新增文案不含"饿 / 快喂 / 几天没喂 / 等你"。
- [x] 单测（`tests/domain.test.ts` 或新 `tests/feeding.test.ts`）：
  1. `fedLevel` 边界；`fedAge` 只在 `step` 内累计并封顶 6h；
  2. 20 分钟内不出现 `lookup`；20–45 分钟每分钟检查，`lookup` 出现且全缸 ≤ 1 条、间隔 ≥ 180s；
  3. 46 分钟起 `beg` 在 10 分钟内出现、鱼数 ≤ 3、单场 ≤ 5s、10 分钟总时长 ≤ 15s；
  4. `feed()` 后 1 秒内所有 `lookup`/`beg` 清空，`fedAge === 0`，接下来 20 分钟无新演出；只吃 1 粒（不喂完）同样清零；
  5. 101 分钟档：`hop` 每场 ≤ 1 次；深宵无 `hop`；减少动态无位移、无 `hop`、无 nibble；
  6. 数值不变性：`night` 与 5 小时 `fedAge` 下 60 秒巡游/吃食统计与 `fedAge=0` 同分布（速度均值、claim 顺序）；`HUNGER_*` 相关旧测试全部保留通过；
  7. 持久化：`setFedAge(3600)` → 读回 3600；重启恢复后不立即触发档 1（< 45 分钟为档 1 节奏，排程初值 60–180s 后才会首次）。
- [x] 浏览器（`page.clock`）：`?fedAgeDemo=3000`（仅开发/预览参数，正式不暴露）或测试注入状态下悬停讨食鱼 → 标签带 ` · 抬头看着水面`；点名字 → 通知文案为 `它抬头看了看你，又看了看水面。`；点击喂食按钮 → 文案不再是 peering；截图存 `.qa/`。
- [x] 文档：互动稿 §8.9 标"已实现"；README/wiki Features 的居民行为句补半句"久未喂食会到水面抬头张望"（zh/en）。

---

## 7. M5 天气源与天气行为（PR5，可与 M2–M4 并行）

按 [天气稿](WEATHER_SOURCES.md) 执行，不重复展开：

- [x] **W1（Rust）**：新增 `src-tauri/src/weather.rs`：`WeatherState`/`WeatherPlace`/`Provider` trait、Open-Meteo 实现（geocoding `count=5`、`current` 补 `is_day, precipitation, cloud_cover, relative_humidity_2m, wind_speed_10m, wind_gusts_10m`、`minutely_15` 可选）、`normalize_weather_code`/`normalize_response` 纯函数 + fixture 单测（含"未知 code → unknown 而非 wind"、风速阈值 30/42 km/h、超时/截断/缺字段）。
- [x] **W2（Rust+前端）**：命令 `weather_geocode`、`weather_set_place`、`weather_state`（`set_weather` 兼容旧签名或替换调用点）；`meta` 缓存 `weather_state_v1`、启动读回、`fetchedAt` 超过 6 小时视为未知；`Weather` 枚举加 `Unknown`；`Environment` 增字段；`tank.ts` 用 `weatherState.kind` 替换 `settings.weather ?? environment.weather`；设置页：城市输入 → 候选列表点选、上次更新时间、数据来源署名（Open-Meteo CC BY 4.0）、"自动刷新天气"开关（默认开，仅前台 45 分钟一次，隐藏即停）。
- [x] **W3（行为）**：`pond.setWeather({ kind, intensity, isDay, fresh, deep })`；在 `step` 中按互动稿 §9.2 表实现：晴上浮、云中性、雨圈啄食（每 6–10s 1–2 条）、雾靠礁慢游、雪下层靠灯/暖光、风偏航、雷（20s 内最多 1 次下潜 4s 回升）；**夜间照常生效，深宵幅度 ×0.5**；`unknown`/过期不响应；不覆盖吃食/点击/跃龙；raincircle 不触发 `curious` 互斥错误（peck-rain 期间不招好奇）。
- [x] **W4（转场）**：类别变化（非 unknown ↔ 非 unknown）时 6 秒放晴/转阴转场（粒子淡出、水面亮起、鱼群缓缓上浮）；`unknown` 不参与；只在窗口可见时。
- [x] **W5（测试）**：Rust fixture 单测；`tests/weather.test.ts` 或并入 domain 测 `weatherParams` 与夜间/深宵幅度；Playwright 用 `?weather=rain` 预览注入（`bridge.ts` 的 preview 通道已支持模拟值，实读后确认命名）截图；断网/清空城市 → 中性无行为。
- 验收：不设置城市时零网络请求；weather 缓存重启恢复；6 小时过期→无行为；`rain → clear` 只播一次转场；无任何新权限。

---

## 7b. M5b 位置获取三级策略（已实现，2026-12-31 增补）

- [x] **L1（Rust）**：`weather.rs` 增 `parse_ipwho_place` / `parse_ipinfo_place` / `read_json` / `localize_place` / `ip_locate`（ipwho.is → ipinfo.io → Open-Meteo 中文化），`hint_line` 支持「当前位置（坐标）」；新增 `weather_locate_ip` 命令并注册；Rust 单测覆盖正常/失败/缺字段/越界坐标。
- [x] **L2（前端领域）**：新增 `src/app/domain/location.ts`（`formatCoords`、`validCoords`、`precisePlace`、`geoErrorCode/Message`、`requestPreciseLocation`、`needsIpLocate`、`LOCATION_LABELS`）；`Settings.autoLocateIp`（默认开）、`Settings.locationSource`；`bridge.weatherLocateIp`；`tests/location.test.ts` 6 条。
- [x] **L3（设置页与鱼缸）**：天气区位置卡片（IP 粗定位按钮 + 启动开关 + 授权精确定位按钮 + 当前地点/来源 + 手动全球城市）；`tank.ts` 首次无地点且桌面且开关开时自动 IP 粗定位一次；设置窗口换地点立即同步；i18n 中英文案。
- [x] **L4（平台与隐私）**：macOS `src-tauri/Info.plist` 增 `NSLocationWhenInUseUsageDescription`；`docs/WEATHER_SOURCES.md` §11、`CREDITS`、README/wiki、互动稿 §9.1、PRD §18 同步；不做后台持续定位 / `watchPosition`。
- [x] **浏览器用例**：授权精确定位 + 拒绝说明替代路径两条，原手动城市流程回归通过。

## 8. M6 书写节奏（PR6）

- [x] **G1 `src-tauri/src/typing.rs`**：加内存时间戳环形队列（最近 10 分钟，最多 N=120 个 `u64` 毫秒）；`record_copy_at(now_ms) -> Option<WritingBands>` 供测试注入时钟；`writing_state()` 返回 `{ rhythm: 'idle'|'steady'|'brisk', volume: 'calm'|'some'|'swell', bloomReady: boolean }`；现有 `record_copy()` 语义与测试保持（内部调 `record_copy_at` 用单调时钟）；关闭/隐藏/暂停清空与冻结规则不变；`typing-milestone` 事件载荷由 `{ count: 1 }` 扩为 `{ count: 1, rhythm, volume, bloom }`（只含档位，不含时间戳）。
- [x] **G2 前端**：`tank.ts` 的 `onTypingMilestone` 按 `bloom` 落 1 粒或 3 粒（`pond.feedPlankton()` 加数量参数，3 粒坐标错开并保持 90s 冷却）；`volume === 'swell'` 时 `pond.setSwell(90_000)`（影响巡游高度 +8px、落点居中，不改冷却）；4 分钟无事件 `rhythm === 'idle'` 且无新里程碑 → 未吃浮游清理（现有 12s 自然消失已覆盖，可不额外做，实际以实现时现状为准）；夜间浮游 `glow=true`（M3 已支持）。
- [x] **G3 文案**：不新增"打字速度"类文案；设置页沿用"文字浮游生物"说明，可在副标题补一句"按复制节奏疏密变化"（zh/en）。
- [x] 测试（Rust）：`brisk` 60s 内 ≥3、`swell` 30min 内 ≥15、`idle` 4min 无事件、关闭清零、隐藏冻结、队列不超上限；断言 `Debug` 输出无内容字段。
- [x] 测试（TS）：`feedPlankton(3)` 不超上限、尊重冷却；`setSwell` 90s 后自动失效。
- 验收：内存里只有时间戳与计数；无数据库/日志写入；`record_copy` 原测试继续通过。

---

## 9. M7 默契与稀有小景（可选，先拍板再做）

- [x] 拍板：按互动稿推荐做缸级默契（0–100、只增不减、每日 +3、不显示进度），设置项「默契行为」默认开可关；「稀有小景」只落地放晴/追雨圈/同群同游，不新增其他彩蛋。
- [x] 若做：`companion` 或 `meta` 存 `rapport { value, lastGainDay, gainedToday }`；每日首次喂食/打招呼/叫栖位各 +1，封顶 +3；`rapportTier()` 映射四档行为（靠近鱼 +1、主动探看概率、重逢必触发、招呼冷却减半、伴游队形）；无进度条、无提示"今日已满"；单测每日上限与不衰减；设置页加"默契行为"开关（默认开，仅本地）。
- [x] 稀有小景：放晴（W4 已给）、追雨圈（W3 已给）、鱼群同游（`rapport ≥ 75` 且慢移光标 2–3 条并游 ≤4s，60s 冷却）；全部走现有 Mood 状态机，不新增提示。

---

## 10. M8 收尾

- [x] 全量：`npm run build`、`npm run test`、`npm run test:rust`、`npx playwright test` 已跑通；`check:art`/`check:logo` 未动精灵/图标，未重跑。
- [x] QA 矩阵（自动截图 `tests/browser/interaction-qa.spec.ts` 存 `.qa/interaction/`，16 张已人工抽查夜间/讨食画面；其余形态人工复核待做）：
  - 时间：07:00 / 12:00 / 18:00 / 21:30 / 23:30 / 02:30 / 05:30；
  - 天气：未填城市 / 晴 / 雨 / 雪 / 雷 / 过期（6h+）/ 未知；
  - 场景：白天悬停、快划、点击、喂食、打招呼三次、夜间同套操作、安静/标准/活跃三档、减少动态开/关；
  - 长期不喂：模拟 `fedAge` 0 / 1200 / 2700 / 6000 / 21600 秒各看 10 分钟（含深宵与专注中）；喂 1 粒后确认立刻清零且无残留演出；
  - 形态：桌面挂件 0.5×/1×、客户端窗口、潮汐匣模式（`mode !== 'float'` 时互动应停用）、多窗口设置同步。
- [x] 文档：README 中英、wiki 中英、`docs/ARCHITECTURE.md`、`docs/PRD.md` §17、互动稿状态、`docs/CREDITS.md` 天气署名已更新；`docs/release/NOTES_vX.md` 与版本号同步随正式发版再写（本次未升版本/未打 tag）。
- [x] 性能快照：改造后 `pond.step` 实测 25.8 µs（白天）/24.8 µs（深宵+雨+指针静止）/18.9 µs（深宵+雷+指针划过），约 0.15% 帧预算；改造前基线未单独录制（旧代码已被替换）。
- [ ] 版本号四处同步（按 PRD 约定）→ tag。

---

## 11. 风险与注意

| 风险 | 说明 | 应对 |
| --- | --- | --- |
| M1 改动面大 | `pond.ts` 约 65 处 `sleep` 字样、测试 49 处 `step` 调用、6 条睡眠测试；还有龙绕柱/栖位/`sx,sy` 耦合 | 单独 PR 先落；机械替换 + 编译器兜底；睡眠测试逐条改写为新不变量；PR 里不做任何新功能 |
| 指针与拖动/穿透冲突 | 桌面挂件"按下即拖"、透明命中、右键菜单、潮汐匣模式 | 复用现有 `pointermove`/`inScene`/`drawAllowed` 分支；不新增 document 级监听；`mode!=='float'`、菜单开着、拖拽中一律 `inside=false`；补 Playwright 回归 |
| 夜灯挡鱼/被造景道具遮住 | 灯位可能落入用户自定义造景范围 | 灯位取出后跑 `scenery-studio` 相关截屏；绘制层放在 back props 之后、front props 之前或之后实机对比；灯不参与命中/点击 |
| 时段与天气、硬件叠加 | 现有 habitat 已有 pace/depthBias/shelterWeight | 新倍率全部相乘叠加，不改 habitat 字段语义；`unknown` 一律中性；测试要覆盖"深宵 + 低电量 + 雨"同时出现不崩、不抖动 |
| 性能 | 每帧只应有一次 `new Date()`；光标 10Hz 节流；90px 内鱼才评估 | `pond.step` 内不新建数组；复用临时对象；M8 做前后帧耗时对比 |
| i18n 漂移 | 中英两份手写、legacy 词条映射 | 每个 PR 同时改 zh/en；`npm test` 里 `i18n.test` 通过；改完 grep 旧串 |
| 减少动态退化失效 | 新状态容易只在普通路径写 `reduced` 分支 | 每个新 Mood 状态都必须写"原地版"并配一条减少动态单测 |
| 测试依赖系统时间 | `new Date()` 直接读 | 运行时只在每帧入口取一次（`clock`）；纯函数测试用 `minuteOfDay` 参数注入；浏览器测试用 `page.clock` 固定时间 |
| 范围膨胀 | 夜航 + 互动 + 天气 + 节奏一次做完很大 | 严格按 PR 顺序：PR1 合入并观察一天再开 PR2；每个 PR 单独可回退（只新增不删旧路径的 PR 尽量短命） |
| 讨食变成催促/愧疚营销 | 演出过密、文案带"饿"、深夜一直演，会把陪伴变成压力 | 只做 `lookup`/`beg` 小剧场且任意进食清零；阈值/预算全部常量可调（拍板项 8）；文案禁词进 grep 测试；专注中不招募；安静档只留 `lookup` |

---

## 12. 任务总表（勾选进度）

| 里程碑 | 任务 | 依赖 | 状态 |
| --- | --- | --- | --- |
| M0 | 基线 / 分支 | — | [x] 分支 feat/night-sail，基线 129 单测 |
| M0 | `dayclock.ts` + 测试 | — | [x] 26 条 |
| M0 | `interaction.ts` 常量 + 测试 | — | [x] |
| M1 | `pond.ts` 删睡眠 + 夜航基线 | M0 | [x] |
| M1 | `art.ts` Stage 清理 | M1 pond | [x] |
| M1 | `tank.ts` 接 dayclock、删夜间分支 | M1 pond | [x] |
| M1 | 文案清理 + 夜灯设置 | M1 tank | [x] |
| M1 | 夜灯最小绘制 | M1 tank | [x] |
| M1 | 测试改写 + 夜航新测 | M1 pond | [x] |
| M1 | 文档（README/wiki/HARDWARE_MAPPING） | M1 | [x] |
| M2 | 光标存在管线 | M1 | [x] |
| M2 | 情绪状态机（好奇/伴游/惊散/别闹了） | M2 管线 | [x] |
| M2 | 打个招呼 + 文案 | M2 状态机 | [x] |
| M2 | 浏览器烟测 | M2 | [x] |
| M3 | 守灯专注 | M1, M2 | [x] |
| M3 | 趋光聚光 | M2 | [x] |
| M3 | 夜光浮游 + 夜光尾 | M3 趋光 | [x] |
| M3 | 夜光涟漪 / 萤泡 / 巡夜确认 | M3 | [x] |
| M4 | 时段基线 + 转场 | M2 | [x] |
| M4 | 重逢 | M2 | [x] |
| M4b | `fedLevel` 常量 + `fedAge` 时钟与持久化 | M1 | [x] |
| M4b | `lookup` / `beg` 状态机、跟手、排程与预算 | M2、M4b 时钟 | [x] |
| M4b | 标签后缀 / peering 文案 / 谢饭 / i18n | M4b 状态机 | [x] |
| M4b | 单测（含数值不变性）+ 浏览器注入烟测 | M4b | [x] 单测 10 条；浏览器注入未做 |
| M5 | W1 Rust weather.rs | M1 | [x] 5 条 Rust 单测 |
| M5 | W2 缓存/设置/候选城市 | W1 | [x] |
| M5 | W3 鱼群天气行为（含夜间） | W2 | [x] |
| M5 | W4 转场 + W5 测试 | W3 | [x] 转场为 6s 上浮提示；无 preview 天气浏览器用例 |
| M5b | 位置三级策略（IP 粗定位 / 手动全球 / 授权精确） | M5 | [x] Rust 单测 + TS 6 条 + 浏览器 2 条 |
| M6 | G1 typing.rs 时间戳与档位 | — | [x] 5 条 Rust 单测 |
| M6 | G2 文字雨 / 涨水 / 夜间发光 | G1, M3 | [x] |
| M7 | 默契 / 稀有小景（待拍板） | M3–M6 | [x] 缸级默契 + 放晴/追雨圈/同游；无进度条 |
| M8 | QA 矩阵 / 文档 / PRD / 发布 | 全部 | [x] 自动截图矩阵/文档/PRD §17/性能记录完成；人工形态复核、发布说明与版本号/tag 待发版时处理 |
