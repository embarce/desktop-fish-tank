# 潮汐窗 v0.2.0

一扇看得见电脑状态的窗，一片可以停下来望一望的水——现在礁石上多了一只**会回话的神奇海螺**。

v0.2.0 基于 Tauri 2、TypeScript 与 Canvas，所有像素美术依旧由代码程序化绘制，没有第三方角色素材。这一次我们守住「海螺在缸里、对话只发生在一扇小窗里、能力有边界」三条原则，把轻量对话做成桌面水域里的一个小物件，而不是塞进鱼缸的聊天软件。

## 下载

| 平台 | 文件 | 说明 |
| --- | --- | --- |
| macOS（Apple Silicon / arm64） | `潮汐窗_0.2.0_aarch64.dmg` | macOS 12+，拖入「应用程序」即可 |
| Windows（x64） | `潮汐窗_0.2.0_x64-setup.exe` | NSIS 安装包（32 位外壳，安装 64 位应用）；需 WebView2 Runtime |
| 校验和 | `SHA256SUMS.txt` | 与安装包一并附在 Release 中，请用 `shasum -a 256` / `certutil -hashfile SHA256` 核对 |

## 重要：未签名构建

这两个安装包**均未做代码签名与公证**（没有 Apple Developer / Authenticode 证书），首次打开时系统会提示来源未知。这是预期行为，不是恶意软件；请只从本仓库的 Releases 页面下载。

- **macOS**：若提示「无法打开，因为开发者无法验证」，请前往 **系统设置 → 隐私与安全性 → 仍要打开**，或右键应用 → **打开**，或执行 `xattr -dr com.apple.quarantine "/Applications/潮汐窗.app"`。
- **Windows**：SmartScreen 出现时选择 **更多信息 → 仍要运行**（也可先在文件属性里解除锁定）。

Intel Mac 需要 Rosetta 2 或本地构建 x86_64 包。完整放行步骤见 [安装与运行说明](https://github.com/embarce/desktop-fish-tank/blob/v0.2.0/docs/release/INSTALL.md)。

## 本次亮点：神奇海螺

- **海螺就在礁石上**：左前景沙面新增一只原创 20×16 金色两帧螺壳，40×40 宽松命中区避开石洞、海草、粉珊瑚与盘龙柱；悬停提示 `神奇海螺 · 轻点问一句`，键盘也能聚焦进入。已配置且连接可用时螺口偶尔亮一格金色，回答时稳定浅亮；点它不会惊动鱼群或激起涟漪。
- **一扇 380×500 的小窗**：独立无边框窗，默认居中、不遮鱼缸，跟随鱼缸的置顶层级；重复点海螺只会唤回并聚焦，不新建第二扇窗。合上即结束本次对话，不弹确认、不恢复历史。
- **自带接口，不绑死 OpenAI**：可填任意 http/https 的 OpenAI 兼容 `/v1` 地址（默认预填 `https://api.openai.com/v1`）；API Key 可留空用于本机无鉴权服务，填写后正式版存入系统凭据库（macOS Keychain / Windows 凭据管理器 / Linux Secret Service），开发构建改用 0600 权限本地文件以避免 ad-hoc 重编译反复弹授权。留空表示沿用已保存密钥；更换 Base URL 时必须重填，防止旧密钥发往新地址。
- **模型不用硬填**：点「读取模型」从所填地址拉取 `/models` 候选并自动选中（OpenRouter 等聚合器数百个模型也能完整读取）；也可手工输入模型 ID，或留空自动取第一个可用模型。
- **参数可简单调节**：设置页可填「回答长度」（`max_tokens`，64–8192，默认 2048）与「温度」（`temperature`，0–2，留空用服务默认）。回答若被长度上限截断，气泡下会出现「继续说下去」按钮。
- **图文输入**：支持选图或直接粘贴图片，最多 3 张、单张压缩至 ≤1 MB，随文字一起发送；回答仍按纯文本显示与复制，不解析 HTML 或 Markdown。
- **短回合、不打扰**：不发包固定人设或系统提示词，不注入天气、系统读数、剪贴板、文件名、居民或应用标识；上下文最多最近 10 条、文本 8,000 字符；单请求在途、可取消，取消后的迟到响应不会写回；错误按原因给出明确动作，不自动重试。关闭窗口即丢弃消息与草稿，SQLite 不新增表，也不落盘任何对话内容。

浏览器预览仅提供明确标注为「演示」的假对话与设置状态，不接收真实密钥、不直连外部服务；页面 CSP 依旧不允许前端直连模型域名，所有出站请求由原生层发起。完整设计与安全边界见 [docs/CONCH.md](https://github.com/embarce/desktop-fish-tank/blob/v0.2.0/docs/CONCH.md)。

## 沿用与改进

- 保留 v0.1.0 的全部玩法：龙鲤养满 1 小时跃过龙门解锁守护龙「阿曜」，单条/同种/混养居民实时切换，石洞/海草/粉珊瑚栖位互动，盘龙柱与系统状态感知的水体呼吸，像素时钟与陪伴统计，潮汐匣文件暂存，隐藏工具栏与置顶层级。
- 发布工作流产物新增 `SHA256SUMS.txt` 自动校验和，并开启产物缺失校验；中英 Wiki、FAQ 与特性说明同步更新。

## 已知限制

- 仍未做代码签名与公证（见上文）。
- 自定义 Base URL 支持任意 http/https：明文 HTTP 会传输密钥（如有填写）与对话内容；内容将按你所填服务的条款与数据政策处理，潮汐窗本身不保存对话，也不保证服务商零日志。请只填写你信任的地址。
- 回答为整段返回，暂不做流式逐字显示；不同兼容服务对 `max_tokens` / `temperature` 和图片输入的支持程度不一，不满足时会给出对应错误提示。
- Windows 剪贴板文字监听 / 写回、潮汐匣 Windows 文件读取、Linux 剪贴板与内存整理尚未接入；界面会如实说明，不伪造数据。
- macOS 自动避让 Dock 仍待实现。
- Windows 安装包由 macOS 交叉编译产出，**尚未在真实 Windows 机器上完成安装与冷启动验收**。
- 本机剪贴板历史仍以未加密形式保存在 SQLite（`0600`），可在设置中暂停或清空；城市天气只在手动查询时获取，不后台定位或隐式上传。

## 文档

- [安装与运行](https://github.com/embarce/desktop-fish-tank/blob/v0.2.0/docs/release/INSTALL.md) · [发布流程](https://github.com/embarce/desktop-fish-tank/blob/v0.2.0/docs/release/RELEASING.md) · [神奇海螺设计](https://github.com/embarce/desktop-fish-tank/blob/v0.2.0/docs/CONCH.md)
- [Wiki 首页](https://github.com/embarce/desktop-fish-tank/blob/v0.2.0/docs/wiki/Home.md) · [特性](https://github.com/embarce/desktop-fish-tank/blob/v0.2.0/docs/wiki/Features.md) · [常见问题](https://github.com/embarce/desktop-fish-tank/blob/v0.2.0/docs/wiki/FAQ.md) · [开发](https://github.com/embarce/desktop-fish-tank/blob/v0.2.0/docs/wiki/Development.md)
- [英文 Wiki](https://github.com/embarce/desktop-fish-tank/blob/v0.2.0/docs/wiki/en/Home.md) · [架构](https://github.com/embarce/desktop-fish-tank/blob/v0.2.0/docs/ARCHITECTURE.md) · [致谢与隐私](https://github.com/embarce/desktop-fish-tank/blob/v0.2.0/docs/CREDITS.md)

## 许可

[MIT License](https://github.com/embarce/desktop-fish-tank/blob/v0.2.0/LICENSE)。

**完整变更**：[v0.1.0...v0.2.0](https://github.com/embarce/desktop-fish-tank/compare/v0.1.0...v0.2.0)
