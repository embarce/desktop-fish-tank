# 无权限可感知信号清单

日期：2026-12-31。状态：信号台账 / 设计底稿，供「鱼群内心戏」「书写潮汐」「夜航」等行为功能取材，尚未改动代码。

范围：**不申请任何系统权限、不弹授权框、不安装全局输入监听**的前提下，本软件在 macOS / Windows 上能拿到的用户行为与系统状态信号；以及它们如何收敛成鱼能用的档位。不覆盖需要权限的能力（另见第 5 节），不覆盖硬件映射已有条目（见 [HARDWARE_MAPPING.md](HARDWARE_MAPPING.md)）。

相关文档：[潮汐回响：行为反馈、快捷键与声音](BEHAVIORAL_LOOP.md)、[鱼群互动与粘性设计](INTERACTION_STICKINESS.md)（第 7 节书写潮汐）、[天气数据源接入说明](WEATHER_SOURCES.md)、[硬件映射](HARDWARE_MAPPING.md)、[系统架构](ARCHITECTURE.md)、[需求台账](PRD.md)。

---

## 1. 一句话

**不弹权限也能知道"人在不在、在敲没有、在不在写东西、有没有声音在放、机器忙不忙、是不是刚回来"，但拿不到按键内容、精确字数、窗口标题和正在放什么。**

三条红线（沿用 [BEHAVIORAL_LOOP.md](BEHAVIORAL_LOOP.md) 第 2 节并加严）：

1. **只取存在性与节律，不取内容**：不读键码/字符/文本/标题/文件名/URL；剪贴板已有监听除外（维持原规则）。
2. **只下发档位**：原始信号只在原生层内存里聚合成 2–4 档，前端、日志、数据库、模型都只见档位；不落盘、不写诊断日志。
3. **默认克制**：新增信号默认关闭或只做本地模板；"看不见什么"写进设置说明；平台不支持就隐藏，不做假开关。

---

## 2. 信号总表

列含义：**等级** ★★★ 稳定公开接口且长期被广泛使用；★★ 公开接口、本机打包版本需实测（确认不弹 TCC 且沙盒可用）；★ 间接推断或平台差异大，只作弱证据。

### 2.1 输入与节律

| 编号 | 信号 | macOS 取值方式 | 权限/弹窗 | 等级 | 可得到的档位 | 备注 |
| --- | --- | --- | --- | --- | --- | --- |
| S01 | 距最近一次任意输入（键/鼠/触控板）的秒数 | `CGEventSource.secondsSinceLastEventType(.combinedSessionState, eventType: .anyInputEventType)`；等效 `IOHIDSystem` 的 `HIDIdleTime` | 无，查询式，沙盒可用 | ★★★ | `idle: 'active'(<60s) / 'short'(1–5min) / 'away'(>5min)` | 不安装监听器，只轮询 |
| S02 | 距最近一次**按键**的秒数 | 同上，`eventType: .keyDown` | 无（查询式，不读键值） | ★★★ | `keyboardRecent: boolean`（最近 N 秒内有按键） | 只回答"刚刚有人敲键没有" |
| S03 | 键入活跃秒占比（粗节律） | 每秒轮询 S02，统计 60 秒窗口内"有按键的秒"占比 | 同上 | ★★ | `typingBand: 'none'(<10%) / 'light'(10–30%) / 'steady'(30–55%) / 'heavy'(>55%)` | **不是 WPM**，不数次数；只够分"偶尔敲 / 正常写 / 连续猛敲" |
| S04 | 鼠标在不在鱼缸里 / 停留 / 速度档 | 前端已有 `pointermove/leave` + 节流 | 无（应用内） | ★★★ | 见 [INTERACTION_STICKINESS.md](INTERACTION_STICKINESS.md) 第 5 节 | 已有设计，未实现 |
| S05 | 全局光标位置（只用于"在缸外/在别的屏"） | `NSEvent.mouseLocation` | 无 | ★★ | `pointerOnTank: boolean` | 只判是否落在鱼缸窗口矩形，不留轨迹 |
| S06 | 前台应用粗类别（可选，默认关） | `NSWorkspace.shared.frontmostApplication?.bundleIdentifier`，本地映射为 7 类 | 无，不弹窗 | ★★★ | `focusApp: 'browser' / 'editor' / 'terminal' / 'meeting' / 'media' / 'chat' / 'other'` | **与红线"不读进程名"冲突**，需拍板；绝不记录具体 App 名与标题 |
| S07 | 应用切换频率 | 由 S06 变化派生：60 秒内切换次数 | 同 S06 | ★★ | `switchBand: 'focused' / 'some' / 'scattered'` | 衡量"在多任务/分心"；依赖 S06 |
| S08 | 当前输入语言/输入法类别 | `TISCopyCurrentKeyboardInputSource` 取输入源 ID 前缀（拼音/英文/日文等） | 无（Carbon HIToolbox） | ★★ | `inputLang: 'latin' / 'cjk' / 'other'` | 只在 S06 未启用时有点意义；有"被察觉切输入法"的观感，谨慎 |

### 2.2 在场与离开

| 编号 | 信号 | 取值方式 | 权限 | 等级 | 档位 | 备注 |
| --- | --- | --- | --- | --- | --- | --- |
| S09 | 锁屏 / 解锁 | `NSWorkspace` 通知：`sessionDidResignActive` / `sessionDidBecomeActive` | 无 | ★★★ | `screenLocked: boolean` | 与 S01 互补：锁屏一定是不在 |
| S10 | 睡眠 / 唤醒及离开时长 | `NSWorkspace` 的 `willSleep` / `didWake`，记录时间差 | 无 | ★★★ | `awayMinutes`（只取 5min/30min/2h 档） | 唤醒时即知"离开了多久" |
| S11 | 屏保 / 显示器休眠 | `screensDidSleep` / `screensDidWake`；`NSScreen` + `CGDisplayIsAsleep` | 无 | ★★★ | `displayAsleep: boolean` | 无操作但没睡也可由 S01 兜底 |
| S12 | 低电量模式 | `ProcessInfo.processInfo.isLowPowerModeEnabled` | 无 | ★★★ | `lowPower: boolean` | 可提示"省电模式" |
| S13 | 电源/电量/充电（已有） | 电池快照 | 无 | ★★★ | 已有 `batteryPercent/charging` | 采纳自 `metrics.rs` |
| S14 | 跨天 / 时区变化 | `NSCalendarDayChangedNotification`、`NSSystemTimeZoneDidChangeNotification` | 无 | ★★★ | 事件一次 | 驱动"新的一天""时差/出差"彩蛋 |
| S15 | 显示器数量/分辨率变化 | `NSScreen.screens`、`didChangeScreenParametersNotification` | 无 | ★★★ | `screens: 1/2/3+` | 可演"换了大屏/合上外接屏"，价值低，仅彩蛋 |

### 2.3 音频与媒体（只知"有没有声音"，不知"放什么"）

| 编号 | 信号 | 取值方式 | 权限 | 等级 | 档位 | 备注 |
| --- | --- | --- | --- | --- | --- | --- |
| S16 | 系统是否有声音在输出 | CoreAudio 默认输出设备的 `kAudioDevicePropertyDeviceIsRunningSomewhere` | 无 | ★★ | `audioOutput: boolean` | 我们自己的水声也会让它为真，需扣减自身播放状态 |
| S17 | 外部声音持续时间 | 轮询 S16（扣除自身）得连续秒数与 10 分钟累计 | 同 S16 | ★★ | `soundBand: 'quiet' / 'brief' / 'long'` | "在放歌/看视频/开会"的模糊代理 |
| S18 | 默认输出设备类型 | `kAudioDevicePropertyTransportType` + 数据源：内置扬声器/耳机/蓝牙/AirPlay/USB/HDMI | 无 | ★★ | `outputKind: 'speaker' / 'headphones' / 'wireless' / 'other'` | **不读设备名**（AirPods 名可能含人名） |
| S19 | 输出音量 / 静音 | 默认输出设备 `kAudioDevicePropertyVolumeScalar` / `kAudioDevicePropertyMute` | 无 | ★★ | `volumeBand: 'mute' / 'low' / 'mid' / 'high'` | 设"外放很响"→ 鱼嫌吵之类；需实测 |
| S20 | 麦克风是否被占用 | 默认输入设备 `kAudioDevicePropertyDeviceIsRunningSomewhere` | 无 | ★★ | `micInUse: boolean`（持续 ≥20s 才算） | 间接推"通话/会议/录音中"→ 鱼保持安静；**不录任何音频** |
| S21 | 默认设备插拔 | `kAudioHardwarePropertyDefaultOutputDevice` 属性监听 | 无 | ★★ | 事件一次 | "戴上了耳机"可作开场契机 |
| S22 | 机器是否在高负载媒体渲染 | GPU 持续偏高 + S17 在放声 | 无（已有指标） | ★ | `maybeVideo: boolean` | 只是推断，文案不能说"在看视频" |
| S23 | 按住按键（如讲会按键） | 不可得 | — | — | — | 不放宽到按键状态 |

### 2.4 系统资源与网络（多数已有，这里只列可派生的节律）

| 编号 | 信号 | 来源 | 等级 | 可派生 | 备注 |
| --- | --- | --- | --- | --- | --- |
| S24 | CPU / 内存 / GPU / 温度 / 热节流 / 电池 | `metrics.rs` 已有 | ★★★ | `hardwareBand: calm/busy/surge` | 已有 `tide()` |
| S25 | 网络上下行速率 | `metrics.rs` 已有 Δ bytes | ★★★ | `netBand: idle / trickle / stream / flood` | 持续大下行 = "可能在看/在下载"，只说"水在灌"不猜内容 |
| S26 | 网络空闲（速率≈0） | 同上 | ★★★ | `netQuiet: boolean` | 与 S06 组合可弱推"离线专注" |
| S27 | 磁盘剩余比例及 10 分钟跌幅 | `metrics.rs` 已有 `diskFreePercent`；加差分 | ★★ | `diskDropBand: none / some / big` | "在整理文件/下载大东西"；只说"礁床在变" |
| S28 | 内存压力 / swap 增长 | `memory.rs` 已有 | ★★★ | 已有 | 与 S24 合并使用 |
| S29 | 进程数 / 负载均值 | 不读进程名，仅系统 load average | ★ | 已有/可加 | 价值低，能不用就不用 |

### 2.5 应用内信号（零权限、已有或已在用）

| 编号 | 信号 | 现状 | 可派生 |
| --- | --- | --- | --- |
| S30 | 剪贴板复制事件（时间戳/长度档/本地粗分类） | 已有 watcher 与分类器 | `copyRhythm: idle/steady/brisk`、`copyVolume: calm/some/swell`（[INTERACTION_STICKINESS](INTERACTION_STICKINESS.md) §7.2）；**不读内容进鱼缸逻辑** |
| S31 | 剪贴板数据类型切换（text/image/file-url） | 现有 watcher 可读 `types`，只记类别 | "复制了一张图/一个文件" |
| S32 | 拖入文件数量与类别 | 潮汐匣 `onPorterDrop`（已接入内心戏 `fileDrops`） | `filesBand` |
| S33 | 专注计时状态与完成次数 | `echo.focus`（已接入 `focusDone`） | 已有 |
| S34 | 开缸时长 / 开缸天数 / 最近一次回访间隔 | `companion` 已有 | `openMinutesBand`、`awayBand` |
| S35 | 鱼缸窗口可见性 / 前台（自己窗口的 focus/blur） | `document.visibilityState` + 窗口事件 | `tankFocused: boolean`；用于"你切走了/回来了" |
| S36 | 缸内直接互动：点击、喂食、打个招呼、开抽屉、快捷键 | 已有 | 即时反馈（优先级最高） |
| S37 | 缸内大事件：进化、跃龙门、专注完成（黄金鱼粮） | 已有 | 已有 |
| S38 | 系统语言 / 时区（语言偏好） | 已有 `system_locale` | 已有 |
| S39 | 天气类别 | 已有（手动城市） | 已有 `weatherKind` |
| S40 | 声音开关 / 环境声开关 | 已有设置 | 判断"缸本身在出声"→ 扣减 S16 |

---

## 3. 收敛后的"鱼能读懂的状态"

上层只消费这一组词汇（每秒最多变一次，1 分钟滑动窗口，全在内存）：

```ts
// 建议新增的感知档位（不落盘、不进日志、White-list 进模型只到 rhythm）
type Presence = 'here' | 'nearby' | 'away' | 'locked';          // S01/S09/S10/S11
type TypingRhythm = 'none' | 'light' | 'steady' | 'heavy';      // S02 + S03
type CopyRhythm = 'idle' | 'steady' | 'brisk';                 // S30
type FocusApp = 'browser' | 'editor' | 'terminal' | 'meeting' | 'media' | 'chat' | 'other' | 'unknown'; // S06
type AudioPresence = 'quiet' | 'sound' | 'call';               // S16/S17/S20
type Rhythm =
  | 'writing'      // typing steady/heavy，或 copy brisk
  | 'editing'      // copy steady 且切换应用少，或复制后键盘安静
  | 'focus'        // typing heavy + 硬件 busy，且不在会议
  | 'idle'         // presence nearby/away 但未到离开
  | 'resting'      // sound/long sound + 低输入（"歇一会儿"）
  | 'call'         // micInUse ≥20s 或 focusApp=meeting
  | 'away'         // away / locked
  | 'back'         // away→here 的 20 秒窗口内（一次性）
  | 'night'        // 23:00–05:00 且 presence=here
```

阈值全部集中在 `src/app/domain/rhythm.ts`（新），原生层只上报布尔/时间戳/枚举，不写魔法数。

| 状态 | 判据（草案，可调） | 鱼群/水面 | 内心戏语气 |
| --- | --- | --- | --- |
| `writing` | typing `steady/heavy` ≥30s，或 60s 内复制 ≥3 | 不围光标、浮游生物略密、单条小鱼偶尔偷看 | 轻、短、不打断："还在写呀。" |
| `editing` | 复制节奏 `steady` + 应用切换少 | 一条鱼来回折返打转 | "翻来覆去，是在找哪一句呢。" |
| `focus` | typing `heavy` ≥60s 且 `hardwareBand=busy` | 水流加快、鱼群巡游上扬；**不弹主动气泡** | 仅环境，不开口 |
| `resting` | 输入 `idle` ≥3min 且 `audioOutput` | 靠礁石吐泡、节奏 0.9× | "有声音在放，我也歇一会儿。" |
| `call` | `micInUse` 持续 20s 或 `focusApp=meeting` | 全缸安静：不主动气泡、轻动作 | 不出现 |
| `away` | `locked` 或 `away`（空闲 >5min / 睡眠 >5min） | 灯保持、鱼群散开 | 不出现 |
| `back` | `away→here` 后 20s 窗口 | 1–2 条鱼转身朝玻璃、吐 1 泡 | "你回来啦。"（每日 ≤4 次） |
| `night` | 23:00–05:00 且 `here` | 沿用夜航灯与 0.7–0.85× 节奏 | "夜深了，水还亮着。"（不说"该睡了"） |

诚实用词：`resting` 文案只说"有声音在放 / 水里有响声"，**不写"你在听歌/看视频"**；`typingBand` 不写"打字速度 / 字数"。

---

## 4. 接入内心戏的落点

现有链路（`daily-fish.ts` → `tank.ts: maybeDailyFish`）只认 `DailyFishFacts`；扩展分两层：

```ts
// 1) 本地模板路径（默认）：加入档位，文案只在本机生成
interface DailyFishFacts {
  // …现有：locale, openMinutes, weather, focusDone, hardwareBand, fileDrops
  rhythm: Rhythm;                 // 新增
  typingBand: TypingRhythm;       // 新增（本地模板用，不进模型）
  audioPresence: AudioPresence;   // 新增
  tankFocused: boolean;           // 新增
}

// 2) 可选模型路径：只加粗粒度、可解释的档位到白名单
interface FishWhisperModelFacts {
  // …现有 8 项
  rhythm: Rhythm;                 // 新增（9 项）
  soundOn: boolean;               // 新增：是否有外部声音（不写"音乐/视频"）
}
```

- Rust `FishWhisperFacts` 与 `fish_whisper_prompt` 的 `allowed` 白名单必须同步加字段，否则旧版会按 `invalid-facts` 拒绝；`validateModelWhisper` 仍拦数字/链接/隐私词/语言不符。
- 提示词新增限制："不可声称知道具体应用、歌曲、视频、字数、键速；只可描述节奏与氛围。"
- 触发预算沿用现有原则：**每日鱼语仍是每天最多一次**；`rhythm` 只决定"哪一句、什么时候适合冒"和轻量表现（浮游生物/巡游/安静），不新增常驻弹窗；单气泡互斥与 cool-down 沿用 `tank.ts` 现有逻辑。
- 新增设置项放进「潮汐回响 → 鱼鱼的内心戏」卡内：**感知节奏**（默认关，仅本地）与**感知在场/回来**（默认开）；每项一行"能看到/看不到"说明；关闭即清空内存计数，页面不显示档位名。

---

## 5. 不做与需权限的（明确画在墙外）

| 想要 | 需要什么 | 结论 |
| --- | --- | --- |
| 精确打字速度 / 字数 / 删改次数 / 键位 | macOS 输入监控或辅助功能；Windows 全局钩子 | **不做**。S03 只能给粗节律；[INTERACTION_STICKINESS](INTERACTION_STICKINESS.md) §7.3 的 P2 "按键次数"继续为可选且默认关（注：若只要"有无按键"，S02 其实零权限即可，不需要 P2 权限） |
| 正在听什么歌 / 看什么视频 / 媒体标题 | 自动化(Apple Events) TCC、MediaRemote 私有 API、SMTC 注册 | **不做**。只知有无声音（S16–S19） |
| 窗口标题 / 网页 URL / 文档名 | 屏幕录制或辅助功能 | **不做** |
| 摄像头是否被占用 / 拍到了什么 | 无公开无权限 API | **不做** |
| 系统专注模式/勿扰是否开启 | 需授权或未公开 | **不做** |
| 具体应用名称、进程列表、运行中的窗口列表 | 无权限虽可读进程列表，但违反红线 | **不做**；S06 只允许本地 7 类映射 |
| 定位 / Wi-Fi SSID | 定位权限 | **不做**（天气仍手动城市） |
| 外接屏幕内容 / 截图 / OCR | 屏幕录制 | **不做** |
| 通知内容、输入内容、其他应用聊天 | 无接口 / 侵犯 | **不做** |

---

## 6. 行为到"内心戏"的示例（本地模板，zh / en）

仅示例语气，正式文案新增时仍需过 [I18N.md](I18N.md) 双语与 [QUOTES.md](QUOTES.md) 口径：

| 状态 | 中文 | English |
| --- | --- | --- |
| `writing` 偷看 | 又敲了好一会儿，水都跟着起波纹了。 | So much typing tonight. The water is rippling along. |
| `writing` 偷看 | 先写着，我在这儿慢慢游。 | Keep going. I'll just swim around here. |
| `editing` | 翻来翻去，是在找哪一句呢。 | Back and forth… must be looking for the right line. |
| `resting` | 有声音在放，我也歇一会儿。 | Something is playing. I'll rest a while too. |
| `call`（之后） | （不主动出现；结束后只做轻动作） | — |
| `back` | 你回来啦，水里刚安静了一会儿。 | You're back. It was quiet in the water for a bit. |
| `night` | 夜深了，灯还亮着，鱼也醒着。 | It's late. The light is on, and so are the fish. |
| `focus`（仅氛围） | 水流快了点，大家都在赶路。 | The current is quick tonight. Everyone seems busy. |

---

## 7. 平台与实现备注

- **macOS 优先**：上述 S01–S03、S06–S22 均以 macOS 公开框架为主（CoreGraphics / AppKit / CoreAudio / IOKit）。本项目打包版的沙盒与签名形态下，需逐个实测"是否弹 TCC 提示"（重点复核：`NSPasteboard.types`、`TISCopyCurrentKeyboardInputSource`、CoreAudio 音量读取）。
- **Windows 等价物（后补，需各自实测）**：空闲/最近输入 `GetLastInputInfo`；前台进程 `GetForegroundWindow` + `GetWindowThreadProcessId`（只映射粗类）；音频有无 `IAudioSessionManager2` 会话状态或 `IAudioMeterInformation`；麦克风占用需读 CapabilityAccessManager 注册表（复杂，可暂缺）；睡眠/锁屏 `WM_POWERBROADCAST` / `WTSRegisterSessionNotification`。
- **Linux**：第一版不做，缺信号时档位恒为 `unknown`，表现回落到现有基线。
- **轮询开销**：新增采样全部挂在 1s–5s 级定时器（沿用现有 `metrics` 节拍）；S02/S03 每秒一次 `CGEventSource` 查询即可，不新建高频循环、不装事件监听。
- **未知不演**：查询失败/平台无此能力 → 档位 `unknown`，鱼回到现状行为，不编造。这与 [INTERACTION_STICKINESS.md](INTERACTION_STICKINESS.md) "不知道就不演"一致。
- **关开关要真清**：关闭感知开关（或暂停剪贴板、鱼缸隐藏）立即清空对应内存环形缓冲；退出进程不留任何状态文件。

---

## 8. 分期与验收

### P0（只做零权限、体感最强）

- 接入 S01/S02/S03（在场 + 键入粗节律）、S09/S10（离开/回来）、S16（是否有声音）→ `presence / typingBand / audioPresence / back`。
- `rhythm.ts` 纯函数 + 单测；`DailyFishFacts` 加字段；本地模板新增 6–10 句（中英）；设置页加两项开关与"能看到/看不到"说明。
- 验收：不弹任何系统授权；断网可用；关闭开关后内存计数为 0、日志/数据库无信号残留；不打开剪贴板也能感知"在敲 / 歇着 / 离开 / 回来"；文案不出现"打字速度、听歌、看视频、字数"。

### P1（可选，需要拍板）

- S06/S07（前台应用粗类 + 切换频率）：**需先修订 [BEHAVIORAL_LOOP.md](BEHAVIORAL_LOOP.md) "不读进程名"条文**；默认关，只映射 7 类。
- S18/S19/S20（耳机/音量/麦克风占用）：`call` 静默状态、`resting` 更准的判定。
- S25/S27 派生：网络/磁盘节律接入 `rhythm`，只做氛围。

### P2（观察后再说）

- S08 输入语言、S14 跨天彩蛋、S15 外接屏；Windows 等价实现；S31 剪贴板类型切换的文案。

### 待验证清单（合入前逐项勾）

- [ ] 目标 macOS 版本上 `CGEventSource.secondsSinceLastEventType(.keyDown)` 沙盒内返回合理值，切换前台应用后仍更新
- [ ] CoreAudio `DeviceIsRunningSomewhere` 在无音频时返回 false，自身水声开启时能正确扣减
- [ ] `frontmostApplication.bundleIdentifier` 不触发任何提示
- [ ] `TISCopyCurrentKeyboardInputSource` 在沙盒/签名构建下可用且不弹窗
- [ ] `NSPasteboard.types` 读取不触发新版 macOS 剪贴板提示
- [ ] Windows 各接口在未签名桌面构建下的表现与失败回退
