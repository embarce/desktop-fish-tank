# 来源、许可和术语

- 潮汐窗 / Lantern Tide 与默认 UI、鱼类拟名和画法是本脚手架的原创方向示例，不是外部生物图鉴使用的商标或既有角色。字体 Bricolage Grotesque Variable、Noto Serif SC Variable 与像素拉丁字体 Silkscreen 由 npm 包（@fontsource）引入，遵循 SIL Open Font License；不要在 final bundle 用系统专有字体替代。界面图标为项目内自绘的 16×16 像素位图（`src/app/lib/dom.ts`）；品牌徽标（潮汐灯）与舷窗应用图标由 `src/app/theme/logo.ts` 原创绘制并导出，不使用第三方图库素材。归因详见包内许可证。
- 开源依赖：Tauri 2（MIT 或 Apache-2.0）、Tauri plugins（同样 MIT/Apache）、Rust `sysinfo`、`ureq`、`serde`、`chrono` 等（各自在 Cargo.lock 元数据），`sharp` 校验图片（Apache-2.0）。完整传递依赖和版本锁定见 `package-lock.json` 与 `src-tauri/Cargo.lock`；发布前用许可扫描器，不靠此短清单做法律判断。图片生成用 `sharp`（libvips、libwebp），由 npm 构建工具安装，不进入运行时的本地文件权限。
- Open-Meteo CC BY 4.0 天气/地理编码数据：https://open-meteo.com/en/terms 与 https://open-meteo.com/en/docs 。产品若继续用实时接口，需要按服务条款进行归因并有清晰来源与访问说明；当前实现：地点来自三种用户可控方式——① 默认首次/用户点击时的 IP 城市级粗定位（向 ipwho.is 请求，失败回退 ipinfo.io；英文城市名再经 Open-Meteo geocoding 中文化）；② 手动搜索全球城市并从最多 5 个候选中点选（geocoding count=5）；③ 用户点击「授权精确定位」后经系统定位权限获取的坐标（只用于查询天气）。天气读数为 Open-Meteo 当前 `weather_code`/`temperature_2m`/`is_day`/`precipitation`/`wind_speed_10m`/`wind_gusts_10m`，归一化为 `clear/cloudy/rain/fog/snow/wind/storm/unknown`，结果只写本机 SQLite `meta`；可选自动刷新仅在前台可见时每 45 分钟一次。不做后台持续定位，应用内不内置密钥。没有假定商业 SLA、可用性或海外访问稳定。
- IP 粗定位服务：`ipwho.is`（默认，HTTPS、免 Key，失败回退 `ipinfo.io`）。仅在 IP 粗定位被触发时接收出口 IP，返回城市级名称与坐标；各自条款与额度以官网最新说明为准，不把响应原文落盘。
- 项目代码与原创像素素材以仓库根目录的 [MIT License](../LICENSE) 发布；依赖、字体与外部数据服务仍按各自条款执行，贡献者提交即视为同意其贡献按 MIT 许可发布。`package.json` 仍标记为 `private`（暂不作为 npm 包发布），临时图标与示例图是脚手架美学，不授权把它们当第三方成品出售或声称已有商业授权。
- 医学/宠物：既然喂鱼、天气与“专注”只是桌面娱乐比喻，界面不称实时生理诊断，不把系统负载说成水温实测，不把鱼可喂食视为需要付费救命的游戏。
