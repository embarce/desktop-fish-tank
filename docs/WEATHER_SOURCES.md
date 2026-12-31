# 天气数据源接入说明

日期：2026-12-31。状态：P0/P1 已按本文落地；位置获取已升级为「IP 粗定位（默认）→ 手动全球城市 → 授权精确定位」三级策略，详见第 11 节。第 2–4 节保留接入前的现状与选型记录。

相关文档：[鱼群互动与粘性设计](INTERACTION_STICKINESS.md)（第 9 节天气反馈依赖本文的字段与时效）、[硬件映射](HARDWARE_MAPPING.md)、[潮汐回响](BEHAVIORAL_LOOP.md)、[CREDITS](CREDITS.md)。

---

## 1. 一句话

**天气继续用 Open-Meteo（免 Key），把请求字段补全让"风"和"雨势"变成真信号；位置先用 IP 做城市级粗定位（可关），也支持手动搜索全球城市，想要更准时由用户点击授权、只取一次系统定位；不内置应用密钥、不后台持续定位、不把 IP 发给天气源以外的随意第三方。**

---

## 2. 现在是怎么取的

（历史现状，已按第 5 节与第 11 节升级。）代码路径曾是：`src/components/settings.ts` 天气表单 → `bridge.getWeather(city)` → Tauri 命令 `set_weather`（`src-tauri/src/lib.rs`）→ `native::weather_hint`（`src-tauri/src/native.rs`）。

```text
城市文本框（forecastCity，最长 48 字，仅保留字母/数字/空格/-）
  └─ GET https://geocoding-api.open-meteo.com/v1/search?name=<city>&count=1&language=zh&format=json
        └─ 取 results[0].{latitude, longitude, name}
  └─ GET https://api.open-meteo.com/v1/forecast?latitude=..&longitude=..&current=temperature_2m,weather_code&timezone=auto&forecast_days=1
        └─ current.weather_code → 映射成 7 类；current.temperature_2m 只拼进提示文案
  └─ Environment { weather, hint, updated_at } 存内存；settings.forecastCity 落盘
```

当前映射（`weather_hint` 内联）：

| WMO code | 现在归到 |
| --- | --- |
| 0、1 | `clear` |
| 2、3 | `cloudy` |
| 45、48 | `fog` |
| 51–67、80–82 | `rain` |
| 71–77、85、86 | `snow` |
| 95–99 | `storm` |
| 其余（`_`） | `wind` |

### 2.1 现有实现的问题（本文要修的）

| # | 问题 | 后果 | 处理 |
| --- | --- | --- | --- |
| 1 | **重启后没有天气** | `Environment` 只在 Rust 内存；`forecastCity` 存了，但启动时没人重查；`settings.weather` 也不是表单写入的 | 持久化最后一次结果（第 6 节） |
| 2 | **`wind` 永远取不到** | 请求里没有风速；`wind` 只是未匹配 code 的兜底，任何异常 code 都变成风 | 请求补 `wind_speed_10m, wind_gusts_10m`；`wind` 改为按阈值推导（第 5.2 节） |
| 3 | **没有昼夜与降水信息** | 无法区分小雨/暴雨，也没有 `is_day`；夜间天气行为只能靠本地时钟猜 | 请求补 `is_day, precipitation, cloud_cover, relative_humidity_2m` |
| 4 | **查不到趋势** | 不知道"一小时后会不会下雨" | 可选取 `minutely_15` 未来 60 分钟降水，做"雨要来了" |
| 5 | **重名城市只取第一条** | 「朝阳」「城关」等可能落到错误城市；失败文案只提示"用英文或拼音" | `count=5`，让用户从候选里点选；候选带 `admin1 · country` |
| 6 | **只查一次，永不更新** | 早上查的雨，晚上还是雨；`autoWeather` 字段在 `Settings` 里闲置 | 前台自动刷新（可选，默认开）+ 6 小时过期中性 |
| 7 | **没有"未知"状态** | `Weather` 枚举没有 `unknown`；`Environment.weather: null` 和"已知未知"混在一起 | 统一为可空规范对象 + 6 小时过期规则 |
| 8 | **城市被持久化但无说明** | `forecastCity` 明文存在 `aquarium.json` | 继续本地保存（它是用户自己填的），设置页一句话说明"只在本机保存用于下次查询" |

---

## 3. 产品需要天气数据做什么

只列依赖（详见 [INTERACTION_STICKINESS.md](INTERACTION_STICKINESS.md) 第 9 节）：

| 用途 | 需要的字段 | 精度要求 | 频率 |
| --- | --- | --- | --- |
| 8 类天气外观（晴/云/雨/雾/雪/风/雷/未知） | 类别 | 城市级 | 30–60 分钟一次足够 |
| 鱼群天气行为 | 类别 + 是否白天 | 同上 | 同上 |
| 强度区分（小雨 / 大雨；微风 / 大风） | 降水量 mm/h、风速 km/h | 可有可无，P1 用 | 同上 |
| 「放晴 / 转阴」转场 | 上一次类别 vs 本次类别 | — | 每次刷新时比较 |
| 「雨要来了」提前转场（P1） | 未来 60 分钟降水（15 分钟粒度） | 时间粒度 15 分钟 | 刷新时取一次 |
| 雷惊 | 雷暴 code 或雷阵雨标志 | — | 同上 |

硬性约束：**离线/未填城市/超过 6 小时/未知 code → 不演任何天气行为，不编造。** 夜间（23:00–06:00）天气只改水面粒子，不驱动鱼群。

---

## 4. 候选数据源

### 4.1 总表

| 源 | 接入门槛 | 覆盖 | 数据粒度 | 免费/条款要点（接入时以官方为准） | 本项目定位 |
| --- | --- | --- | --- | --- | --- |
| **Open-Meteo** | 无 Key、无权限、HTTPS | 全球（含中国） | 当前 + 逐小时 + 15 分钟降水；WMO code；风速、云量、湿度、`is_day` | 免费仅限**非商业**；IP 限流 600/分、5,000/时、10,000/天；数据 CC BY 4.0 需署名；官方声明不保证可用性，日志最多保留 90 天且可能含坐标 | **默认主源** |
| 和风天气 QWeather | 用户自填 Key（或 JWT），免费订阅有月度配额，API Host 按账号分配 | 全球（国内最稳） | 实时、逐小时、逐天、预警；GeoAPI 城市搜索 | 免费订阅有额度上限，超出需付费；条款禁止转售/超范围使用；需署名 | **备用源 A（用户自填 Key）** |
| 彩云天气 | 用户自填 Key，免费额度有限 | 国内为主 | 实况 + **分钟级降水** | 免费额度与商用条款需确认；分钟级降水是独有信号 | **备用源 B（P1，可选）** |
| 高德天气 | 用户自填 Key + 开发者实名 | 仅国内 | 实况（按 adcode/城市） | 个人开发者有免费日额度；条款对桌面/开源复用有限制；实名门槛 | 不做（与"用户无需实名"冲突） |
| Apple WeatherKit | 需 Apple Developer Program 付费会员；原生端签名取 JWT | 全球 | 当前 + 逐小时 + 分钟降水 | 会员含月度调用配额；仅 macOS / iOS，Windows / Linux 无等价物 | 不做（只覆盖一半平台、增加签名依赖） |
| 系统定位（CoreLocation / Windows Geolocation） | 系统定位权限弹窗 | — | 坐标 → 仍需接上面的天气源 | 无 | **可选「授权精确定位」**：仅在用户点击按钮时申请一次（见 4.4、11） |
| IP 推断城市 | 无（在线接口免 Key） | 城市级 | 只解决"城市名"，不提供天气 | 在线接口会把 IP 交给第三方 | **默认「IP 粗定位」**：ipwho.is，失败回退 ipinfo.io（见 4.4、11） |
| METAR（aviationweather.gov） | 无 Key；用户需知机场四字码 | 机场周边 | 风、能见度、云底高 | 公共数据，无 SLA | 不做首发；可作极客彩蛋 |
| 手动模拟天气 | 无 | — | 任意类别 | 仅开发/预览/测试 | 开发开关（4.5） |

### 4.2 为什么默认还是 Open-Meteo

- 零配置：用户只填城市，不用注册、不用找 Key；开源桌面应用如果把开发者 Key 打包进客户端，等于公开泄漏，也不能给每个用户兜底。
- 字段已经够支撑全部天气行为：`weather_code` 给类别与雷暴，`is_day` 给昼夜，风速给风，`precipitation` 给雨势，`minutely_15` 给"雨要来了"。
- 风险明确且可兜底：官方条款是非商业 + 按 IP 限流 + 不保证 SLA。本项目是 MIT 开源、无订阅无广告的个人桌面挂件，符合非商业使用；但**如果将来商用（订阅/广告），必须改用付费订阅**，这要写进接入说明并在 `CREDITS.md` 保留。国内网络可达性需真机实测，不稳时由用户切备用源。
- 署名：设置页天气区与 `CREDITS.md` 写明「天气与地理编码数据：Open-Meteo（CC BY 4.0）」。

### 4.3 备用源为什么要"用户自填 Key"

沿用海螺的做法（`conch.rs`：Key 只存在系统凭据库，不写 `aquarium.json`、不写 SQLite、不进日志）：

- 「天气来源」下拉：`Open-Meteo（默认，免 Key）` / `和风天气` / `彩云天气`。
- 选中备用源时展开：Key 输入框（密码框）、保存并验证、清除 Key；验证失败的状态只写"未通过/已保存"这类短描述，不回显 Key 或后缀。
- Key 的保存走 OS 凭据库；`Settings` 只记 `weatherProvider` 与一个非敏感标记 `hasProviderKey`。
- 备用源提示"数据来源：和风天气 / 彩云天气"，按其条款署名。
- **不做自动跨源回退**：Open-Meteo 失败时，不把城市名自动发给和风或彩云——那是在用户没同意的情况下换了数据接收方。只能在设置页提供手动"改用备用来源重试一次"；用户在设置里显式打开「主来源失败时尝试备用来源」后才允许自动回退，且回退时保留提示。

### 4.4 位置解析：IP 粗定位 + 手动全球城市 + 授权精确定位（已按此实现）

用户可以在三种方式之间自由切换，互不覆盖对方的显式选择：

- **IP 粗定位（默认首次）**：设置页「按 IP 粗定位」；或者启动时还没有地点、且「启动时按 IP 粗定位」开着（默认开），自动查一次。Rust 侧 `weather::ip_locate` 请求 `https://ipwho.is/`（失败回退 `https://ipinfo.io/json`），只取城市/省/国家/经纬度；再把英文城市名交给 Open-Meteo geocoding（`language=zh`，坐标差 ≤ 0.8° 才接受）本地化成中文名。精度只到城市级，VPN / 公司出口可能偏，设置页明确提示“如果不对请手动选择城市”，且开关随时可关。
- **手动全球城市（始终可用）**：`Open-Meteo geocoding count=5`，设置页列出 `名称 · 省/州 · 国家` 让用户点选，中英文皆可，解决重名与跨语言写法。
- **精确定位（需授权）**：设置页「授权精确定位」按钮 → WebView `navigator.geolocation.getCurrentPosition`（`enableHighAccuracy: false`、10 秒超时、`maximumAge` 5 分钟、不 `watchPosition`）→ 用户授权后得到坐标 → 以 `{ name: '当前位置', admin1: '31.23°N, 121.47°E', latitude, longitude }` 作为 place 查询天气。macOS 需要 `src-tauri/Info.plist` 里的 `NSLocationWhenInUseUsageDescription`；Windows 走 WebView2 / 系统定位权限；Linux 取决于 WebKitGTK + GeoClue。拒绝、不可用、超时都只给中文说明与替代路径，不重试、不弹二次窗、不影响其他功能。

约束：不做后台持续定位；不把 IP 发给 Open-Meteo（IP 只交给 IP 定位服务）；精确定位的坐标只发往 Open-Meteo 天气接口，与普通城市查询的接收方一致；`forecastCity` 只由手动选择更新，`locationSource`（`ip / manual / precise`）只存在本地设置里用于显示来源。完整规则见第 11 节。

### 4.5 开发与测试用的模拟源

- 仅开发构建 / URL 参数（如 `?weather=rain&wind=storm`）生效，正式界面不暴露"选天气"入口。
- 浏览器预览（`isTauri() === false`）继续返回固定样例，并标注"预览值"。
- 所有映射与推导必须能在不联网的情况下单测（第 9 节）。

---

## 5. 规范化模型与映射

### 5.1 统一输出

原生层负责"取 + 归一化"，前端只消费一个规范对象，不接触任何厂商字段名：

```ts
// 规范化后的天气观测（Rust 侧同名 struct，serde camelCase）
interface WeatherState {
  kind: 'clear' | 'cloudy' | 'rain' | 'fog' | 'snow' | 'wind' | 'storm' | 'unknown';
  intensity: 'light' | 'moderate' | 'heavy' | null;   // 雨/雪/风的强度；未知为 null
  isDay: boolean | null;                              // 优先取数据源 is_day；无则本地 06–19 时
  temperatureC: number | null;
  cloudCover: number | null;                          // 0–100
  precipitationMmH: number | null;
  windKph: number | null;
  gustKph: number | null;
  /** P1：未来 60 分钟是否将出现降水，以及最早在第几个 15 分钟 */
  rainAheadMinutes: number | null;
  observedAt: string | null;                          // 数据源给的观测时间（若有）
  fetchedAt: string;                                  // 本机取回时间（UTC RFC 3339）
  staleAfterHours: number;                            // 固定 6
  provider: 'open-meteo' | 'qweather' | 'caiyun' | 'mock';
  place: { name: string; admin1: string | null; country: string | null; latitude: number; longitude: number; timezone: string | null } | null;
}
```

`Environment` 改为：`{ weather: WeatherState | null; hint: string | null; updatedAt: string; error: string | null }`。`null` 表示"还没有数据"，`kind: 'unknown'` 表示"有数据但没法归类"——两者都不驱动鱼群行为。

### 5.2 规则（纯函数，可单测）

```text
fetch fields:
  current = weather_code, temperature_2m, is_day, precipitation,
            cloud_cover, relative_humidity_2m, wind_speed_10m, wind_gusts_10m
  minutely_15 = precipitation            (P1，仅未来 60 分钟)
  forecast_days=1, timezone=auto
```

类别推导顺序（先命中先定）：

| 顺序 | 条件 | kind | intensity |
| --- | --- | --- | --- |
| 1 | code 95–99 | `storm` | light(95) / moderate(96) / heavy(99) |
| 2 | code 71–77、85、86 | `snow` | 71/73/75/77 与 85/86 轻/中/重 |
| 3 | code 51–67、80–82 | `rain` | 51/53/55/56/57 与 61/63/65 轻/中/重；80/81/82 轻/中/重 |
| 4 | code 45、48 | `fog` | null |
| 5 | code 2、3 | `cloudy` | null |
| 6 | code 0、1 | `clear`（但先看 7） | null |
| 7 | 无降水 code 且（`wind_speed_10m ≥ 30` 或 `wind_gusts_10m ≥ 42` km/h） | `wind` | 30–39 / 40–49 / ≥50（阵风按 42/55/70） |
| 8 | 其他未识别 code、字段缺失、响应不可解析 | `unknown` | null |

- 顺序说明：**降水/雷暴优先于风**（下雨天刮风仍然是雨天）；`wind` 不再从 code 兜底产生，只由风速阈值推导。
- 只有 `weather_code` 缺失但风速可用时：仍可按风推导；两者都缺 → `unknown`。
- `hint` 文案（"杭州 · 12°C"）只用于设置页，不参与推导。
- 阈值全部集中在 `normalize` 模块常量里，实测校准后只改一处。

### 5.3 各源映射对照

| 规范字段 | Open-Meteo | 和风 | 彩云 |
| --- | --- | --- | --- |
| `kind` | `weather_code` WMO 表 | `icon` / `text`（晴、多云、阴、阵雨、雷阵雨、雾、霾、雪…） | `skycon`（CLEAR_DAY、PARTLY_CLOUDY_NIGHT、RAIN、SNOW、FOG、WIND…） |
| `intensity` | code 分档 + `precipitation` | `precip` mm/h 分档 + windScale | `precipitation` 强度字段 |
| `isDay` | `current.is_day` | `icon` 的 day/night 后缀或本地时间 | `skycon` 的 DAY/NIGHT 后缀 |
| `windKph` | `wind_speed_10m` | `windSpeed`（km/h） | `wind.speed` |
| `temperatureC` | `temperature_2m` | `temp` | `temperature` |
| `rainAheadMinutes` | `minutely_15.precipitation[0..4]` 首个 > 0 | 逐小时 `precip`（粗略，给到小时） | **分钟级降水** `precipitation[].probability` / `description` |

具体字段名、单位与错误码以接入时各官方文档为准；实现前先用真实响应存成 fixture。

---

## 6. 刷新、缓存与离线

| 项 | 规则 |
| --- | --- |
| 触发查询 | ①用户在设置页提交城市（显式）；②用户切到备用源并验证；③可选的前台自动刷新 |
| 自动刷新（P0 可做） | 设置项「自动刷新天气」默认**开**；只在鱼缸窗口可见时，每 **45 分钟**（±5 分钟抖动）刷新一次；窗口隐藏/最小化/退出即停；同一时刻只允许一个在途请求；切到后台不刷新 |
| 单次请求超时 | 7 秒（沿用现状）；不自动重试，自动刷新失败静默保留旧值 |
| 缓存 | 规范化 `WeatherState` 连同 `place` 落到本机 SQLite `meta`（键 `weather_state_v1`）；启动时读回；**不写任何 Key** |
| 过期 | `fetchedAt` 超过 **6 小时** → 视为 `unknown`：不演天气行为、不做转场；设置页显示"上次更新：xx"并给一个刷新按钮，不催 |
| 分类变化 | 新结果与缓存 `kind` 不同且两者都已知 → 触发一次转场（放晴/转阴/起风…）；`unknown` 不参与转场；夜间只换粒子 |
| 清除 | 用户清空城市 / 换地点 → 以新 place 覆盖缓存与内存；换地点时若新旧 `kind` 都已知且不同则触发转场，未知不演 |
| 隐私 | 城市名、来源与坐标只存在本机（`aquarium.json` + SQLite meta `weather_state_v1`）；不进日志、不进崩溃报告、不进海螺提示；天气查询只发往 Open-Meteo；IP 粗定位触发时会向 ipwho.is（失败时 ipinfo.io）发送 IP；精确定位坐标只在用户点击按钮授权后获取并只用于查天气；Open-Meteo 官方隐私页说明日志最多保留 90 天且可能含坐标，需在隐私说明里如实写出 |
| 网络失败提示 | 设置页表单：`城市查询失败` / `没有找到这个城市，换个写法或从候选里选` / `天气数据不可读` / `网络不通，先保留上次的天气`；不出现英文原始错误 |

---

## 7. 代码落点与改动清单

| 位置 | 改动 |
| --- | --- |
| `src-tauri/src/weather.rs`（新） | 规范模型 `WeatherState` / `WeatherPlace`；`geocode(query)`（`count=5`）、`fetch_place(place)`、`ip_locate()`（ipwho.is → ipinfo.io → Open-Meteo 中文名本地化）；`normalize_weather_code` / `parse_places` / `parse_ipwho_place` / `parse_ipinfo_place` / `hint_line` 纯函数 + 单测 |
| `src-tauri/src/native.rs` | `weather_hint` 拆成 `geocode_city`（`count=5`，返回候选）与 `fetch_weather`（补齐字段）；保留现有 URL 构造与 128 KB 响应上限、7 秒超时 |
| `src-tauri/src/lib.rs` | 命令：`weather_geocode`、`weather_locate_ip`、`weather_set_place`、`set_weather`（旧接口兼容）、`weather_state`；`Environment` 结构升级；启动时从 `meta` 读缓存；前台刷新由前端定时触发（原生不管计时） |
| `src-tauri/src/contract.rs` / `db.rs` | `Weather` 枚举加 `Unknown`；`meta` 读写 `weather_state_v1` |
| `src/app/domain/model.ts` / `bridge.ts` / `location.ts`（新） | `WeatherKind` 加 `'unknown'`；`WeatherState` / `WeatherPlace` / `LocationSource` 类型；`weatherGeocode` / `weatherLocateIp` / `weatherSetPlace` / `weatherState` 桥接；`location.ts` 负责坐标格式化、`precisePlace`、错误文案与 `requestPreciseLocation`；浏览器预览返回演示地点 |
| `src/components/settings.ts` | 位置卡片：IP 粗定位按钮 + 「启动时按 IP 粗定位」开关 + 「授权精确定位」按钮；手动城市输入 → 候选列表点选；当前地点与来源显示；「自动刷新天气」开关；Open-Meteo（CC BY 4.0）署名行 |
| `src/components/tank.ts` | 消费 `WeatherState.kind` + `isDay` + 6 小时过期判定；转场触发；自动刷新定时器（仅在可见时）；首次无地点时按设置做一次 IP 粗定位；设置窗口换地点后立即同步；把 `rainAheadMinutes` 留给 P1 |
| `src-tauri/Info.plist`（新，macOS） | `NSLocationWhenInUseUsageDescription`，仅在用户点击「授权精确定位」时由系统展示 |
| `src/app/domain/interaction.ts`（新，互动稿） | 只读 `kind/intensity/isDay`，不感知 provider |
| `src/app/theme/art.ts` | `paintWeather` 入参从 `string` 收紧到 `WeatherKind`；`unknown` 不画粒子 |
| `docs/CREDITS.md` | Open-Meteo CC BY 4.0 署名与条款快照；备用源各自的署名要求 |
| 文案（`i18n.ts` 及词条目录） | 新增错误、候选、来源、自动刷新、署名的中英文；预览值标注 |

**不做**：后台持续定位 / `watchPosition`、应用内置密钥、自建代理后端、请求用户未选的源、把城市或坐标写入日志。

---

## 8. 分期

| 阶段 | 内容 | 验收口径 |
| --- | --- | --- |
| **P0（必要）** | 补齐 Open-Meteo 字段；`weather.rs` 规范模型与纯函数映射；持久化缓存 + 启动恢复；6 小时过期当未知；`wind` 改阈值推导；`unknown` 状态贯通；候选城市 `count=5`；位置三级策略（IP 粗定位 / 手动全球城市 / 授权精确定位）；设置页署名 | 断网重启仍显示上次结果（标注时间）；6 小时后自动回中性；`wind` 只在风速达标时出现；查"朝阳"能看到多个候选；关掉 IP 定位后启动不再发 IP 请求；拒绝精确定位只给说明 |
| **P1（推荐）** | 「自动刷新天气」前台 45 分钟；`minutely_15` 的 `rainAheadMinutes` → 提前 15 分钟的"雨要来了"转场；来源抽象 + 和风（用户 Key，OS 凭据库）；手动"用备用来源重试" | 前台 2 小时只发 ≤3 次请求、隐藏后 0 次；Key 不出现在 `aquarium.json`/SQLite/日志；切源后 `provider` 与署名同步 |
| **P2（可选）** | 彩云分钟级降水（更细的"雨要来了"）；可选的离线 IP 库（不联网即可估城市，替代在线 IP 粗定位）；温度用于水色提示（可选，非必须） | 先有需求再做；不阻塞 P0/P1 |

---

## 9. 验收与测试

单元（Rust，`weather.rs`，不联网，读 fixture）：

- WMO code 全表：每个已定义 code 的 `kind/intensity`；未定义 code（如 4、60 之外的自造值）→ `unknown`，**不**变 `wind`。
- 风速推导：有雨 code + 大风 → 仍为 `rain`；无降水 + 风速 35 km/h → `wind`/`light`；阵风 45 → `moderate`；无风字段缺失 → 按 code 判定。
- 缺失字段：`weather_code` 缺失、`current` 为空、JSON 截断、超 128 KB 上限 → 明确错误或 `unknown`，不 panic。
- `is_day` 缺失时按本地 06–19 回退；`timezone=auto` 的本地时间解析。
- 过期：`fetchedAt` = 现在 − 5h59m 仍有效；− 6h01m → 视为未知。
- 缓存：写入/读回后字段一致；清空城市后缓存删除；缓存里不含任何 Key 或请求头。

桥接/原生（不联网用 mock transport）：

- `weather_geocode` 返回 0 / 1 / 5 个候选的三种情况；选中的 `place` 原样进入 `weather_set_place`。
- `fetch_weather` 超时（7s）返回错误文案，不覆盖旧缓存；自动刷新失败静默。
- Key 存储：保存后 `aquarium.json`、`lantern-tide.sqlite3`、日志里 grep 不到 Key；清除后凭据库无残留。
- 请求计数：自动刷新开启时，模拟 2 小时前台只发 ≤3 次；隐藏 1 小时发 0 次；未填城市发 0 次。

前端/浏览器（stub `bridge`，Playwright 不联网）：

- 设置页：提交城市 → 候选列表 → 点选后显示 `hint · 已更新`；清空城市 → "窗外回到此刻的天空"。
- 6 小时过期：注入旧 `fetchedAt` 的缓存 → 打开页面无天气行为；设置页显示上次更新时间。
- 夜间：`isDay=false` 或本地 23–06 时，雨/雪只有粒子，鱼群不做天气行为（与互动稿验收一致）。

条款复核（发版前）：

- Open-Meteo：当前为非商业免费、日/时/分限流、CC BY 4.0；**若项目转为商业发布，先改付费订阅或换源**；`CREDITS.md` 写明。
- 和风 / 彩云：接入当天按官方最新条款核对免费额度、署名与使用范围，记录在 `CREDITS.md` 的条款快照里。

---

## 10. 风险与待拍板

| # | 事项 | 建议 |
| --- | --- | --- |
| 1 | 国内 Open-Meteo 可达性未经真机验证 | P0 发版前在目标网络实测 1 周；不稳则把"来源"下拉提前到 P0，和风作为首个备用源 |
| 2 | `autoWeather` 字段已存在但是死字段 | 要么按本文改成「自动刷新天气」开关，要么删除；**建议改名后接线**，默认开 |
| 3 | 自动刷新频率与限流 | 前台 45 分钟一次、单窗口、隐藏即停，离 Open-Meteo 免费限流（10,000/天）差两个数量级；即便全量用户也安全，但绝不做分钟级轮询 |
| 4 | 跨源自动回退 | 默认不自动；只在用户显式开启后允许，且保持"数据来源：xx"署名可见 |
| 5 | 和风 Key 的存储形态 | 复用海螺的 OS 凭据库模式；若平台无凭据库，复用其现有降级策略，不新发明 |
| 6 | 城市与坐标的隐私说明 | 更新 README 隐私段与设置页说明：城市只存本机，查询发往所选来源；Open-Meteo 日志保留条款如实引用 |
| 7 | 是否做"雨要来了" | 依赖 `minutely_15`，收益是体验最"活"的一刻；放 P1，不影响 P0 |
| 8 | 商业发布条款 | 一旦产品收费或有广告，Open-Meteo 免费层不再适用；提前决定付费订阅预算或换备用源为默认 |
| 9 | IP 粗定位的隐私与准确性 | 默认开启会把 IP 发给 ipwho.is / ipinfo.io；VPN、公司出口、移动网络会偏；无离线兜底 | 设置页逐项说明并默认可关；结果只到城市级并提示可手动纠正；只用 HTTPS、7 秒超时、不重试；CREDITS 记录数据接收方；后续可换离线库 |
| 10 | 精确定位的权限与平台差异 | macOS 需 Info.plist 说明；Windows / Linux 的 WebView 定位支持不一；未签名 dev 构建可能拿不到权限 | 仅点击时申请一次；失败给中文说明 + 替代路径；不 `watchPosition`、不在后台运行；把「授权精确定位」当作可选增强而非主路径 |

---

## 11. 位置获取：三级策略（2026-12-31 已实现）

### 11.1 三种方式对照

| 方式 | 入口 | 权限 | 精度 | 数据去向 | 失败 / 兜底 |
| --- | --- | --- | --- | --- | --- |
| **IP 粗定位**（首次默认） | 设置页「按 IP 粗定位」；首次启动无地点且「启动时按 IP 粗定位」开着时自动一次 | 无系统权限 | 城市级 | 向 `ipwho.is` 发一次 HTTPS 请求；失败回退 `ipinfo.io/json`；拿到英文城市名后再向 Open-Meteo geocoding 请求中文化名 | 提示「IP 定位失败，请手动填写城市」；可换手动或授权精确定位；不反复重试 |
| **手动全球城市**（始终可用） | 设置页输入框（中英文）+「看看窗外」 | 无 | 城市级，用户从同名候选中选定 | 城市名发往 Open-Meteo geocoding 与 forecast | 「没有找到这个城市，换一个写法试试」；候选带 `省/州 · 国家` |
| **授权精确定位**（可选增强） | 设置页「授权精确定位」按钮 | 仅点击按钮时向系统申请一次位置权限 | 设备 / 街区级 | 坐标只发往 Open-Meteo forecast（与普通查询同一接收方） | 拒绝 / 不可用 / 超时都有中文说明并指向 IP 粗定位或手动城市；不二次弹窗 |

### 11.2 行为规则

- **首次启动**：无缓存地点且 `autoLocateIp`（默认开）→ `weather_locate_ip` 得到城市级地点 → `weather_set_place` 拉当前天气并写入 `meta.weather_state_v1`。失败保持中性（`unknown`），不自动重试。
- **用户显式选择优先**：手动选中写入 `locationSource = 'manual'`，授权精确写入 `'precise'`，按 IP 按钮写入 `'ip'`；之后启动不会被 IP 粗定位覆盖。`forecastCity` 只由手动选择更新。
- **刷新与过期不重新定位**：45 分钟前台自动刷新与 6 小时过期只复用缓存 `place`；切到后台 / 隐藏即停。
- **精确定位只在点击时**：`requestPreciseLocation()` 调 `navigator.geolocation.getCurrentPosition`（`enableHighAccuracy: false`、10 秒超时、`maximumAge` 5 分钟），不 `watchPosition`、不后台运行；坐标以 `{ name: '当前位置', admin1: '31.23°N, 121.47°E' }` 保存，`hint_line` 显示为「当前位置（31.23°N, 121.47°E） · 22°C」。
- **可关**：设置页「启动时按 IP 粗定位」关掉后，启动不再查 IP；已有地点保留，仍可主动点「按 IP 粗定位」或手动选择。
- **预览 / 浏览器**：`weatherLocateIp()` 返回演示城市（杭州）不发起真实 IP 请求；`needsIpLocate()` 确保自动定位只在桌面（`isTauri()`）发生。
- **拒绝权限的体验**：只显示解释与替代路径；不改变其他功能；不引导去系统设置反复弹窗。
- **不做**：后台持续定位、`watchPosition`、把 IP 发给 Open-Meteo（IP 只交 IP 定位服务）、把坐标/城市写入日志或遥测。

### 11.3 代码落点

| 位置 | 内容 |
| --- | --- |
| `src-tauri/src/weather.rs` | `parse_ipwho_place`、`parse_ipinfo_place`、`read_json`、`localize_place`、`ip_locate`；`hint_line` 支持精确坐标显示 |
| `src-tauri/src/lib.rs` | 新命令 `weather_locate_ip`；注册进 `invoke_handler` |
| `src-tauri/Info.plist`（新） | macOS `NSLocationWhenInUseUsageDescription`（点击授权时系统弹窗文案） |
| `src/app/domain/location.ts`（新） | `formatCoords`、`validCoords`、`precisePlace`、`geoErrorCode` / `geoErrorMessage`、`requestPreciseLocation`、`needsIpLocate`、`LOCATION_LABELS` |
| `src/app/domain/model.ts` / `bridge.ts` | `LocationSource`、`Settings.autoLocateIp`（默认 `true`）、`Settings.locationSource`；`weatherLocateIp()` 桥接；旧设置自动补默认值 |
| `src/components/settings.ts` | 天气区位置卡片：当前地点与来源行、IP 粗定位按钮 + 开关、授权精确定位按钮、手动全球城市表单与候选 |
| `src/components/tank.ts` | 首次启动 IP 粗定位（仅桌面 + 开关开 + 无地点）；设置窗口换地点后立即同步 |

### 11.4 隐私、条款与平台

- **ipwho.is / ipinfo.io**：仅在 IP 粗定位触发时收到一次 IP；无需 Key；只取城市/省/国家/经纬度；不保存响应原文。写入 `CREDITS.md` 的数据来源说明。
- **Open-Meteo**：只收到城市名或坐标，不接收 IP 定位服务的 IP；精确定位坐标与其城市查询走同一接收方；条款仍是 CC BY 4.0 + 非商业免费层，商业化前需换付费订阅或备用源。
- **macOS**：`src-tauri/Info.plist` 的 `NSLocationWhenInUseUsageDescription` 供系统弹窗使用；Tauri 打包时合并到应用 Info.plist。未签名 dev 构建可能拿不到权限，属系统限制，不是错误。
- **Windows / Linux**：WebView2 / WebKitGTK 的系统定位支持因环境而异；拿不到时提示改用 IP 粗定位或手动城市。

### 11.5 验收

- Rust 单测：`parse_ipwho_place` / `parse_ipinfo_place` 的正常、失败、缺字段、越界坐标；`hint_line` 的精确坐标格式；`cargo test --lib` 全部通过。
- TS 单测 `tests/location.test.ts`：坐标格式化/校验、`precisePlace`、错误映射、`needsIpLocate`、`requestPreciseLocation` 成功 / 拒绝 / 超时 / 不支持。
- 浏览器（`tests/browser/tank.spec.ts`）：`weather location: IP coarse lookup then authorized precise location`（授权选址并显示来源）、`weather location: denied precise location explains alternatives and leaves the place unchanged`（拒绝时给替代说明）、设置页手动城市与持久化回归通过。
