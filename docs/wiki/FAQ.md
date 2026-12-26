# 常见问题

语言切换：**简体中文** · [English](https://github.com/embarce/desktop-fish-tank/blob/master/docs/wiki/en/FAQ.md)

## 安装与安全

### 打开时提示「无法验证开发者 / 来自身份不明的开发者」怎么办？

当前发布的安装包**没有购买 Apple Developer 证书，也没有做公证（Notarization）**，因此 macOS Gatekeeper 会拦截首次打开。这不是病毒提示，而是缺少签名的正常结果。处理方式见[安装与运行](https://github.com/embarce/desktop-fish-tank/blob/master/docs/release/INSTALL.md#macos)。

### Windows 提示「Windows 保护了你的电脑」或 SmartScreen 拦截？

安装包**未做 Authenticode 代码签名**，首次运行会出现 SmartScreen 警告。确认下载自本仓库 Releases 后，选择「更多信息」→「仍要运行」即可；详细步骤见[安装与运行](https://github.com/embarce/desktop-fish-tank/blob/master/docs/release/INSTALL.md#windows)。

### 为什么不直接签名？

代码签名需要 Apple Developer Program 年费与 Windows 代码签名证书，目前项目尚未配置。签名/公证流程是后续发布待办；未签名包的功能与本仓库源码一致，只是首次启动多一步手动放行。

### Windows 运行需要什么？

Windows 10/11 64 位，以及 **Microsoft Edge WebView2 Runtime**（Windows 11 通常已内置；Windows 10 若缺失，安装程序会提示或可从微软官网下载）。macOS 包当前按 Apple Silicon（arm64）构建，Intel Mac 需 Rosetta 2 或自行构建 x86_64。

## 权限与隐私

### 需要辅助功能、屏幕录制或管理员权限吗？

不需要。透明窗口、置顶与拖拽由 Tauri 窗口与原生事件实现，不申请辅助功能/屏幕录制权限。「整理内存」只在权限允许时尝试系统 purge，不会弹管理员授权框。

### 会把我的文件、剪贴板或系统信息上传吗？

不会。系统采样、剪贴板历史与潮汐匣全部留在本机 SQLite；只有你在设置里**手动查询城市天气**时，才会向 Open-Meteo 请求该城市天气，不取后台定位、不隐式上传。天气服务条款见 [CREDITS.md](https://github.com/embarce/desktop-fish-tank/blob/master/docs/CREDITS.md)。

### 本地数据放在哪里？怎么彻底卸载？

| 平台 | 数据目录 |
| --- | --- |
| macOS | `~/Library/Application Support/studio.lanterntide.aquarium/` |
| Windows | `%APPDATA%\studio.lanterntide.aquarium` |

目录内有 `aquarium.json`（偏好）和 `lantern-tide.sqlite3`（历史与进度）。卸载应用后手动删除该目录即可清除全部数据。剪贴板历史为明文存储，敏感使用场景可在设置中暂停或清空。

## 使用与计时

### 龙鲤的 60 分钟怎么算？

只统计**鱼缸窗口开着、未隐藏、未打开潮汐匣、且页面可见**的时间；关应用、收起鱼缸、打开潮汐匣都不算。机器休眠导致的定时器延迟不会补算（单次增量封顶 2 秒）。进度每 30 秒与切换状态时落盘，意外退出最多丢 30 秒。资格不会过期，取消勾选龙鲤后进度冻结。详见 [EVOLUTION.md](https://github.com/embarce/desktop-fish-tank/blob/master/docs/EVOLUTION.md)。

### 为什么某些功能在 Windows 上不可用？

Windows 已适配文件写回与剪贴板相关模块构建，但纯文本剪贴板监听/写回、Windows 文件拾取、Linux 剪贴板与内存整理等能力仍待接入；界面会如实标注或报错，不伪造读数。当前各平台覆盖情况见 [VALIDATION.md](https://github.com/embarce/desktop-fish-tank/blob/master/docs/VALIDATION.md) 与 [PORTER.md](https://github.com/embarce/desktop-fish-tank/blob/master/docs/PORTER.md)。

### 可以自己改像素鱼或新增物种吗？

可以。像素素材由 `src/app/theme/art.ts` 直接绘制，导出脚本在 `scripts/`，校验命令为 `npm run check:art` / `npm run check:logo`。不要直接修改导出的 WebP/PNG。欢迎提 PR，流程见[[Development|开发与贡献]]。
