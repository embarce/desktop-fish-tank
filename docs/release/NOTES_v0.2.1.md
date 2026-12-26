# 潮汐窗 v0.2.1

一片会回应电脑状态的礁石水域——v0.2.1 把 CPU、内存、温度 / 热状态、电量和磁盘余量拆成五种自然现象，让硬件读数不再只是一行数字。

## 下载

| 平台 | 文件 | 说明 |
| --- | --- | --- |
| macOS（Apple Silicon / arm64） | `潮汐窗_0.2.1_aarch64.dmg` | macOS 12+，拖入「应用程序」即可 |
| Windows（x64） | `潮汐窗_0.2.1_x64-setup.exe` | NSIS 安装包（32 位外壳，安装 64 位应用）；需 WebView2 Runtime |
| 校验和 | `SHA256SUMS.txt` | 与安装包一并附在 Release 中，请用 `shasum -a 256` / `certutil -hashfile SHA256` 核对 |

## 重要：未签名构建

这两个安装包**均未做代码签名与公证**（没有 Apple Developer / Authenticode 证书），首次打开时系统会提示来源未知。这是预期行为，不是恶意软件；请只从本仓库的 Releases 页面下载。

- **macOS**：若提示「无法打开，因为开发者无法验证」，请前往 **系统设置 → 隐私与安全性 → 仍要打开**，或右键应用 → **打开**，或执行 `xattr -dr com.apple.quarantine "/Applications/潮汐窗.app"`。
- **Windows**：SmartScreen 出现时选择 **更多信息 → 仍要运行**（也可先在文件属性里解除锁定）。

完整放行步骤见 [安装与运行说明](https://github.com/embarce/desktop-fish-tank/blob/v0.2.1/docs/release/INSTALL.md)。

## 本次亮点：五维栖息地映射

v0.2.1 新增统一的 `HabitatState` 领域层。视觉、生物行为、造景和提示语只读取这一个派生状态，并带有滞回、连续确认与字段过期回退，避免系统读数在阈值附近抖动。

| 真实读数 | 水里的表现 | 主要边界 |
| --- | --- | --- |
| CPU 占用 → 水流 | 横向流线、表面折光、呼吸泡泡频率、游速与转向、海草摆幅 | CPU 只表示「忙」，不再被解释成温度 |
| 内存占用 → 水压 / 水色 | 低透明像素雾带、慢而大的礁缝气泡、鱼群聚拢、章鱼更愿躲藏 | 不改喂食、点击与栖位容量 |
| CPU/SoC 温度或系统热状态 → 水温 / 沸腾 | 暖色叠层、1→3→5 个缸底气孔、连续气泡柱、水面破泡、两侧蒸汽、生物避热 | 只有可信温度或公开热状态才触发；没有读数就保持中性 |
| 电量 / 接电 → 潮位 | 低电量时折光下移、游速降低；接电后薄荷金光屑上浮表示「回潮」 | 台式机或未读到电池时不触发；不伪造充电速度 |
| 磁盘可用量 → 礁床余量 | 沙地微光与珍珠高光逐级减少；磁盘紧张不影响鱼群、喂食或进化 | 使用所有卷的可用占比，不是某个分区已用率 |

### 平台读数与未知语义

| 读数 | macOS | Windows | Linux |
| --- | --- | --- | --- |
| CPU / 内存 / 磁盘可用 | `sysinfo` | `sysinfo` | `sysinfo` |
| 设备温度 | 未提供具体温度，使用系统热状态 | 未知 | 只读取明确标记为 CPU / SoC / 封装的可信 `hwmon` / `thermal_zone` |
| 系统热状态 | `NSProcessInfo.thermalState` | 未知 | 未知 |
| 电池与接电 | `pmset -g batt` | `GetSystemPowerStatus` | `/sys/class/power_supply` |
| 风扇百分比（可选） | 未知 | 未知 | 仅当 `fan*_input` 与可信 `fan*_max` 成对存在时读取 |

缺失、权限不足、平台不支持或采样失败统一记为 `null`；不会显示成 0%，也不会触发对应表现。设置页的「系统状态」仍显示真实读数与来源，状态牌可点击或悬停查看详情；关闭「随系统状态变化」后，鱼缸恢复平静但读数继续保留。

### 更克制的水面演出

- 气泡导演统一管理常规、流泡、礁缝慢泡、热泉和点击 / 喂食气泡，常规硬上限 64 颗；减少动态时上限 24 颗，并降低流速、关闭蒸汽位移与暖色呼吸。
- 内存雾带、暖色叠层和蒸汽只作用于已有像素，不铺不透明底，保持透明桌面背景。
- 温度、低电量、磁盘余量等变化通过真实状态与迟滞确认后才会说话；字段失效时平滑回到中性，不误报「恢复」。
- 浏览器预览新增 `?temp=&thermal=&battery=&charging=&disk=` 等模拟参数，并在界面明确标注为预览值，不冒充真实硬件读数。

## 其他改进

- **永久重温鱼跃龙门**：首次解锁阿曜后，设置页新增「准备鱼跃龙门」。它会把当前居民准备成龙鲤并亮起迎门提示，回到鱼缸即可重播完整跃门、烟花与横幅，不必再重新养满一小时；龙鲤自身进度与正常计时不受影响。
- **发布工作流更稳**：GitHub Actions 的 **Release (unsigned)** 支持 `workflow_dispatch` 手动触发，并校验输入 tag 与 `package.json`、`src-tauri/tauri.conf.json`、`src-tauri/Cargo.toml` 的版本一致；不一致会在构建前直接失败。
- **跨平台编译清理**：修复 Windows / 非 macOS 目标上的未使用导入与 `dead_code` 警告，减少发布构建噪音。

## 已知限制

- 仍未做代码签名与公证（见上文）。
- Windows 安装包由 CI 产出，**尚未在真实 Windows 机器上完成安装与冷启动验收**。
- macOS 提供系统热状态但没有具体 CPU 温度；Windows 暂未提供温度或热状态；Linux 温度依赖可信 `sysfs` 传感器，读不到时保持未知。
- 电量、温度、磁盘等字段各自独立；某个字段未知不会关闭其他维度的真实表现。
- 自动避让 Dock、Windows 剪贴板文本监听 / 写回、Windows 潮汐匣文件拾取、Linux 剪贴板与系统内存整理仍未接入；界面会如实说明。
- 本机剪贴板历史仍以未加密形式保存在 SQLite（`0600`）；城市天气只在手动查询时获取。

## 文档

- [安装与运行](https://github.com/embarce/desktop-fish-tank/blob/v0.2.1/docs/release/INSTALL.md) · [发布流程](https://github.com/embarce/desktop-fish-tank/blob/v0.2.1/docs/release/RELEASING.md)
- [硬件读数与水下世界映射](https://github.com/embarce/desktop-fish-tank/blob/v0.2.1/docs/HARDWARE_MAPPING.md) · [鲤鱼跃龙门](https://github.com/embarce/desktop-fish-tank/blob/v0.2.1/docs/EVOLUTION.md)
- [Wiki 首页](https://github.com/embarce/desktop-fish-tank/blob/v0.2.1/docs/wiki/Home.md) · [英文 Wiki](https://github.com/embarce/desktop-fish-tank/blob/v0.2.1/docs/wiki/en/Home.md) · [架构](https://github.com/embarce/desktop-fish-tank/blob/v0.2.1/docs/ARCHITECTURE.md) · [致谢与隐私](https://github.com/embarce/desktop-fish-tank/blob/v0.2.1/docs/CREDITS.md)

## 许可

[MIT License](https://github.com/embarce/desktop-fish-tank/blob/v0.2.1/LICENSE)。

**完整变更**：[v0.2.0...v0.2.1](https://github.com/embarce/desktop-fish-tank/compare/v0.2.0...v0.2.1)
