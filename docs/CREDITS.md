# 来源、许可和术语

- 潮汐窗 / Lantern Tide 与默认 UI、鱼类拟名和画法是本脚手架的原创方向示例，不是外部生物图鉴使用的商标或既有角色。字体 Bricolage Grotesque Variable、Noto Serif SC Variable 与像素拉丁字体 Silkscreen 由 npm 包（@fontsource）引入，遵循 SIL Open Font License；不要在 final bundle 用系统专有字体替代。界面图标为项目内自绘的 16×16 像素位图（`src/app/lib/dom.ts`）；品牌徽标（潮鱼）与舷窗应用图标由 `src/app/theme/logo.ts` 原创绘制并导出，不使用第三方图库素材。归因详见包内许可证。
- 开源依赖：Tauri 2（MIT 或 Apache-2.0）、Tauri plugins（同样 MIT/Apache）、Rust `sysinfo`、`ureq`、`serde`、`chrono` 等（各自在 Cargo.lock 元数据），`sharp` 校验图片（Apache-2.0）。完整传递依赖和版本锁定见 `package-lock.json` 与 `src-tauri/Cargo.lock`；发布前用许可扫描器，不靠此短清单做法律判断。图片生成用 `sharp`（libvips、libwebp），由 npm 构建工具安装，不进入运行时的本地文件权限。
- Open-Meteo CC BY 4.0 天气/地理编码数据：https://open-meteo.com/en/terms 与 https://open-meteo.com/en/docs 。产品若继续用实时接口，需要按服务条款进行归因并有清晰来源与访问说明；当前运行脚手架只做了手动城市查询，非隐私安全的代理后端。没有假定商业 SLA、可用性或海外访问稳定。
- 项目代码与原创像素素材以仓库根目录的 [MIT License](../LICENSE) 发布；依赖、字体与外部数据服务仍按各自条款执行，贡献者提交即视为同意其贡献按 MIT 许可发布。`package.json` 仍标记为 `private`（暂不作为 npm 包发布），临时图标与示例图是脚手架美学，不授权把它们当第三方成品出售或声称已有商业授权。
- 医学/宠物：既然喂鱼、天气与“专注”只是桌面娱乐比喻，界面不称实时生理诊断，不把系统负载说成水温实测，不把鱼可喂食视为需要付费救命的游戏。
