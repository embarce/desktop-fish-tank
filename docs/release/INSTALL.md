# 潮汐窗 · 安装与运行说明

适用版本：`0.2.2`。发布包：`潮汐窗_0.2.2_aarch64.dmg`（macOS Apple Silicon）与 `潮汐窗_0.2.2_x64-setup.exe`（Windows x64 应用，NSIS 安装程序外壳为 32 位），校验和见 Release 附带的 `SHA256SUMS.txt`。各版本完整说明见 [发布说明](RELEASING.md#发布说明)。

> **签名状态：当前发布包未做代码签名，也未做 Apple 公证（Notarization）/ Windows Authenticode 签名。**
> 因此 macOS Gatekeeper 与 Windows SmartScreen 会在首次打开时提示「身份不明的开发者 / 保护了你的电脑」。这是没有购买签名证书的预期行为，不代表包被篡改。请只从本仓库的 Releases 页面下载，并按下方步骤放行。若你希望避免手动放行，需要后续配置 Apple Developer 与代码签名证书。

## 系统要求

| 平台 | 要求 |
| --- | --- |
| macOS | macOS 12+，Apple Silicon（arm64）原生；Intel Mac 需安装 [Rosetta 2](https://support.apple.com/HT211861) 或自行构建 x86_64 包 |
| Windows | Windows 10/11 64 位，需 [Microsoft Edge WebView2 Runtime](https://developer.microsoft.com/microsoft-edge/webview2/)（Win11 一般已内置） |

应用默认不申请辅助功能、屏幕录制或管理员权限；系统状态采样、透明窗口与置顶由 Tauri 原生层完成。只有用户主动开启「文字浮游生物」时，macOS 才需要手动授予辅助功能权限，且原生层只累计普通输入动作，不保存键值或文本。

## macOS

### 安装

1. 下载 releases 中的 `.dmg`，双击挂载。
2. 将「潮汐窗.app」拖入「应用程序」文件夹，推出 DMG 镜像。
3. 首次打开时若提示 **「无法打开"潮汐窗"，因为来自身份不明的开发者」**，按下面任一方式放行：

**方式 A：系统设置（推荐）**
1. 先双击一次 App，让系统记录拦截。
2. 打开「系统设置」→「隐私与安全性」，在「安全性」一栏找到「潮汐窗」的提示，点「仍要打开」。
3. 再次打开 App，之后不再提示。

**方式 B：右键打开**
- 在「应用程序」中按住 `Control` 点击（或右键点击）「潮汐窗.app」→「打开」→ 弹窗中再点「打开」。

**方式 C：终端清除隔离属性**
```sh
xattr -dr com.apple.quarantine "/Applications/潮汐窗.app"
open "/Applications/潮汐窗.app"
```
该命令只移除下载文件的 quarantine 标记，不修改应用内容；执行后正常打开即可。

> 不建议为了单个应用全局关闭 Gatekeeper（`spctl --master-disable`），会降低系统整体安全性。

### 窗口层级

默认窗口浮在普通窗口与 Dock 上方、低于系统菜单与弹窗；点击右侧工具栏的图钉可在「悬浮」与「普通窗口」层级间切换。Dock 临时弹窗、全屏应用可能有自己的层级行为，本应用不作为锁屏或安全覆盖层。

## Windows

### 安装

1. 下载 releases 中的 `*-setup.exe`（NSIS 安装程序），双击运行。
2. 若出现 **「Windows 保护了你的电脑」**（SmartScreen）：
   - 点击「更多信息」→「仍要运行」→「仍要运行」。
   - 若浏览器下载时附加了锁定标记，也可右键安装包 →「属性」→ 勾选「解除锁定」→「应用」后再运行。
3. 按安装向导选择安装位置并完成安装；可从开始菜单或桌面快捷方式启动。
4. 若提示缺少 WebView2 Runtime，先安装微软官方运行时再启动。

### 已知平台边界

Windows 版已做编译与部分适配，但纯文本剪贴板监听/写回、潮汐匣文件拾取、Linux 剪贴板与系统内存整理等能力仍未接入；遇到未实现的能力界面会如实提示，不会伪造数据。详见 [FAQ](../wiki/FAQ.md) 与 [PORTER.md](../PORTER.md)。

## 首次运行与操作速查

| 操作 | 效果 |
| --- | --- |
| `F` | 撒鱼食（最多 14 粒） |
| `M` | 开关合成水声（默认关闭） |
| `Shift M` | 打开设置（潮声混音台在其中） |
| `C` | 打开引潮台的剪贴板页 |
| `Ctrl/⌘ K` | 打开引潮台动作页 |
| `T` | 打开或收起潮汐专注 |
| `G` | 打开或唤回神奇海螺 |
| `S` | 打开或合上潮汐匣 |
| `?` | 打开引潮台动作页 |
| `Esc` | 关闭当前面板或潮汐匣 |
| 拖拽右上角拖拽点 / 左上品牌徽标 | 移动鱼缸窗口 |
| 右上角工具栏 | 收起/展开右侧竖栏、隐藏工具栏（可唤回） |
| 右侧竖栏 | 喂食、声音、潮汐匣、窗口层级、物种志、设置、收起鱼缸 |
| 悬停 / 点击水面或栖位 | 查看居民与造景、投出涟漪、邀请或请出躲藏的居民 |

守护龙「阿曜」初始锁定：养龙鲤并在鱼缸可见、未打开潮汐匣时累计满 60 分钟，轻点龙门即可化龙解锁。解锁后设置页会保留永久重温入口。引潮台快捷键只在鱼缸窗口获得焦点时生效。

## 本地数据与卸载

| 平台 | 数据目录 |
| --- | --- |
| macOS | `~/Library/Application Support/studio.lanterntide.aquarium/` |
| Windows | `%APPDATA%\studio.lanterntide.aquarium` |

目录内的 `aquarium.json` 保存偏好，`lantern-tide.sqlite3` 保存系统采样历史、剪贴板文本历史（仅 macOS）、潮汐匣引用、专注 / 潮光状态、物种与个体、造景方案及运行进度。天气只在设置里手动查询城市时联网，不后台定位、不隐式上传；模型功能只在用户主动发送或显式开启后联网。卸载应用后删除上述目录即可清除全部本地数据。

## 从源码运行（开发者）

```sh
npm install
npm run desktop:dev   # 需要 Node.js 24+、Rust stable
npm run dev           # 浏览器预览，仅用于 UI 调试
```

打包与发布流程见 [RELEASING.md](RELEASING.md)。

---

## English Quick Guide (Unsigned Builds)

The distributed builds are **unsigned** (no Apple Developer / Authenticode certificate, no notarization), so your OS will warn on first launch.

- **macOS (Apple Silicon)**: open the `.dmg`, drag `潮汐窗.app` to Applications, then either right-click → Open, or go to *System Settings → Privacy & Security → Open Anyway*, or run `xattr -dr com.apple.quarantine "/Applications/潮汐窗.app"`.
- **Windows (x64)**: run `*-setup.exe`; on SmartScreen choose *More info → Run anyway* (or unblock the file in Properties first). WebView2 Runtime is required.
- **Data**: `~/Library/Application Support/studio.lanterntide.aquarium` (macOS) or `%APPDATA%\studio.lanterntide.aquarium` (Windows). Delete the folder after uninstalling to remove all local data.
- **Privacy**: all sampling, clipboard history and shelf data stay local; city weather is fetched only when you query it manually.
- **Optional permissions & models**: Typing Plankton is macOS-only and asks for Accessibility permission only when enabled; it stores no keys or text. Model calls happen only through user-configured Tide Shell actions or explicit opt-ins, and conversations are memory-only.
