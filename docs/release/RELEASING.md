# 发布流程与无签名打包说明

`0.2.0` 起，发版走 **GitHub Actions 自动构建**：把版本号升好、合并代码后推送 `v*` tag（如 `v0.2.1`），`.github/workflows/release.yml` 会在 macOS / Windows runner 上分别构建，并把 DMG、NSIS 安装包与自动生成的 `SHA256SUMS.txt` 汇总进一个**草稿 Release**（附自动 release notes）。到 Releases 页面确认草稿、补充说明后发布即可。两个平台的包**均不携带代码签名证书**，用户首次打开需按 [INSTALL.md](INSTALL.md) 放行。

也可以不手动推 tag：在 GitHub Actions 打开 **Release (unsigned)** → **Run workflow**，选择分支并填写 `tag`（默认 `v0.2.2`）；`draft` 默认保持勾选（创建草稿），取消勾选则构建完成后直接发布。工作流会先校验 `tag` 与 `package.json` / `src-tauri/tauri.conf.json` / `src-tauri/Cargo.toml` 的版本一致，不一致会直接失败，避免产物版本与 Release 标题错位。

发布任务会读取 `docs/release/NOTES_<tag>.md` 与 `NOTES_<tag>.en.md`，把中文和英文发布说明合并进草稿 Release 正文，再附上 GitHub 自动生成的 changelog。若某个版本没有对应 notes 文件，则仍回退到自动生成的发布说明。

## 发布说明

- `v0.2.1`：[中文](NOTES_v0.2.1.md) · [English](NOTES_v0.2.1.en.md)
- `v0.2.2`：[中文](NOTES_v0.2.2.md) · [English](NOTES_v0.2.2.en.md)
- `v0.2.0`：[中文](NOTES_v0.2.0.md) · [English](NOTES_v0.2.0.en.md)

## 0.2.2 变更

- 跟随系统语言并支持简体中文 / English 实时切换；新增潮汐专注、黄金鱼粮、潮光与金鳞；新增五轨本机 Web Audio 混音台「潮声」。
- 新增独立「物种志」窗口：8 条系统物种线、28 个形态、4 条分支线、11 项成就、Lv.1–5 等级与体型、连续进化仪式，以及本机图片导入 / 三帧编辑 / `.tidespecies` 导入导出的创作工坊。
- 新增「造景方案」：五套预设、四种水体主题、内置与自定义装饰、可移动海螺 / 盘龙柱 / 沉船，以及 `.tidescenery` 导入导出。
- 新增潮汐匣本地文件拖放、引潮台与鱼缸内快捷键；新增默认本地的「鱼鱼的内心戏」、可选的模型润色、剪贴板快捷处理与 macOS 文字浮游生物。
- 保留 v0.2.1 的五维栖息地映射与永久重温鱼跃龙门；SQLite schema 升至 v4，物种、个体、造景与当前方案分表持久化。

## 0.2.1 变更

- 新增硬件读数到水下世界的五维映射（见 [../HARDWARE_MAPPING.md](../HARDWARE_MAPPING.md)）：CPU 水流、内存水压/水色、设备温度或系统热状态的暖水与沸腾、电量潮位/回潮、磁盘可用量礁床微光。
- 新增 `HabitatState` 领域层、滞回与连续确认、字段陈旧回退 `unknown`、`H01–H24` 硬件语录；原生快照补齐可空 `deviceTempC`、`thermalState`、`fanRpmPercent`，macOS 使用系统热状态与电池，Linux/Windows 使用公开平台接口。
- 鱼缸新增气泡导演与预算（常规硬上限 64、减少动态 24）、水面破泡、蒸汽、暖色 `source-atop` 叠层、流线、雾带、沙地微光与珍珠贝开合；生物获得组合 pace/depth 与避热行为，不改变龙鲤成长、解锁、喂养或栖位容量。
- 设置页新增设备温度、系统热状态、电量来源展示与“随系统状态变化”开关；状态牌可点击/悬停查看真实读数与来源；浏览器预览支持 `?temp=&thermal=&battery=&charging=&disk=` 等参数并明确标注预览值。

> `v0.2.1` 仍未做 Apple 公证与 Windows Authenticode 签名；请在 Release 说明中保留未签名提示并链接 [INSTALL.md](INSTALL.md)。

## 0.2.0 变更

- 新增「神奇海螺」：鱼缸内的轻量 LLM 对话入口、独立 380×500 对话窗、自定义 OpenAI 兼容 Base URL / API Key / 模型与参数（回答长度、温度）、图文输入（≤3 张）。
- 本版本起产物由 CI 产出，文件名仍为 `潮汐窗_<版本>_aarch64.dmg` / `潮汐窗_<版本>_x64-setup.exe`，校验和见 Release 附带的 `SHA256SUMS.txt`。

## 产物清单

本次已构建并汇总到项目根目录 `release/`（该目录已加入 `.gitignore`，二进制应上传到 GitHub Releases，不要提交进源码仓库）：

| 平台 | 架构 | 文件 | 大小 | SHA256 |
| --- | --- | --- | --- | --- |
| macOS | Apple Silicon (arm64) | `release/潮汐窗_0.1.0_aarch64.dmg` | 12 MB | `f932e3e1c19157f94161ca74739572ca4ee56bd091de778144fdacd5f3f8c28c` |
| Windows | x64 应用（NSIS 外壳为 32 位） | `release/潮汐窗_0.1.0_x64-setup.exe` | 10.14 MiB | `e9e92cd2c7dd445a60fd335dca723c5c9a834bd083936b10f3acacdbdec1489b` |

> 上表为 `0.1.0` 本地构建的历史记录；`0.2.0` 起产物由 CI 构建，校验和以 Release 附带的 `SHA256SUMS.txt` 为准。

完整校验和见 `release/SHA256SUMS.txt`；原始构建目录为 `src-tauri/target/release/bundle/`（macOS `.app` 亦在此）与 `src-tauri/target/x86_64-pc-windows-msvc/release/bundle/nsis/`。

应用可执行文件名：`lantern-tide`（macOS 为 `潮汐窗.app/Contents/MacOS/lantern-tide`）。签名状态：macOS 仅 ad-hoc（linker-signed，无 TeamIdentifier），Windows 未做 Authenticode 签名；两个包均在本次构建环境中产出，**尚未在真实 Windows 机器上做安装与冷启动验收**。

## 环境

- Node.js 24+ / npm 11+
- Rust stable
- macOS 原生打包：`hdiutil`（系统自带）
- Windows 交叉编译（从 macOS，Tauri v2 官方推荐路径）：`x86_64-pc-windows-msvc` Rust target、`cargo-xwin`、LLVM 工具（`lld-link`、`llvm-ar`、`llvm-rc`）、`makensis`（NSIS 3）

## 本地构建

### macOS

```sh
npm install
npm run desktop:build
```

产物在 `src-tauri/target/release/bundle/`。若 Tauri 的 `bundle_dmg.sh` 在新版 macOS 上因 `hdiutil` 输出格式变化而失败（典型报错 `grep: bad regex '/dev/diskNs'` / `interstitial disk image was not found`），`.app` 已构建成功，可用系统命令补打 DMG：

```sh
# 先卸载失败脚本残留的挂载镜像（按 hdiutil info 实际设备名）
hdiutil detach /dev/disk4
rm -f src-tauri/target/release/bundle/macos/rw.*.dmg

hdiutil create -volname "潮汐窗" \
  -srcfolder "src-tauri/target/release/bundle/macos/潮汐窗.app" \
  -ov -format UDZO \
  "src-tauri/target/release/bundle/dmg/潮汐窗_0.1.0_aarch64.dmg"
hdiutil verify "src-tauri/target/release/bundle/dmg/潮汐窗_0.1.0_aarch64.dmg"
```

> 打包前若 `dist/` 中含大量旧资源，Vite 清空目录可能触发工作环境的批量删除保护；可先把旧 `dist` 移到临时目录再构建。

### Windows（从 macOS 交叉编译，cargo-xwin）

```sh
rustup target add x86_64-pc-windows-msvc
rustup component add llvm-tools-preview
cargo install --locked cargo-xwin
brew install llvm nsis

# 若 Homebrew 的 llvm 未链接到 /opt/homebrew/opt/llvm/bin，需让 lld-link / llvm-ar / llvm-rc 在 PATH 中
export PATH="/opt/homebrew/opt/llvm/bin:$PATH"
export NSISDIR="$(brew --prefix)/share/nsis"
export XWIN_CACHE_DIR="$HOME/.cache/xwin"

npm run desktop:build -- --runner cargo-xwin --target x86_64-pc-windows-msvc --bundles nsis
```

产物在 `src-tauri/target/x86_64-pc-windows-msvc/release/bundle/nsis/`。说明：

- 交叉编译时 Tauri 会跳过 Windows 安装包签名（当前本来也没有签名证书）。
- `.msi` 依赖 WiX Toolset，只能在 Windows 上生成；这里产出的是 NSIS `-setup.exe`，其外壳是 32 位 PE，安装的应用本体是 x64。
- 若本机 Homebrew 安装受限，可从已缓存的 bottle 中只提取 `makensis`、`llvm-rc` 与 `libLLVM`，并用 `rustup component add llvm-tools-preview` 提供的 `llvm-ar`、`rust-lld`（链接为 `lld-link`）替代；注意修复 bottle 中的 `@@HOMEBREW_PREFIX@@` 动态库路径并重新 ad-hoc 签名。

### 使用 GitHub Actions 自动构建

仓库提供 `.github/workflows/release.yml`：在 macOS 与 Windows runner 上分别构建并上传 artifacts；推送 `v*` tag 时创建草稿 Release（含双平台文件与自动生成的 release notes）。无需本地安装交叉编译工具链，也无需签名证书；这是后续发版最省心的路径。

## 发布检查清单

1. 同步 `package.json` 与 `src-tauri/tauri.conf.json` 的版本号，更新 `Cargo.toml` 版本（如需要）。
2. 运行 `npm run check`、`npm run test:browser`、`npm run check:art`、`npm run check:logo`。
3. 构建双平台包，核对产物文件名、体积与 DMG 校验和（`hdiutil verify` / `shasum -a 256`）。
4. 在 Release 说明中明确标注：**未签名、未公证**，并链接 [INSTALL.md](INSTALL.md) 说明首次打开放行步骤；列出各平台已知边界。
5. 上传 macOS `.dmg` 与 Windows `-setup.exe`（可选择附带 `.app` 便于高级用户）。
6. 建议在 macOS 真机与 Windows 真机各做一次冷启动验收，再发布正式版。

## 签名与公证（后续）

当前没有 Apple Developer Program 账号与 Windows 代码签名证书，因此不做签名/公证。若要启用：

- **macOS**：需要 Developer ID Application 证书，构建后执行 `codesign --options runtime --timestamp --sign ...` 与 `xcrun notarytool submit` / `xcrun stapler staple`，并在 `tauri.conf.json` 配置 `bundle.macOS.signingIdentity`。
- **Windows**：需要 Authenticode 证书（OV/EV），在 Windows 或支持签名服务的 CI 上对 NSIS 安装包签名。
- 在 CI 中以 secrets 保存证书与密码，不要把密钥写入仓库。
