import { getCurrentWindow } from '@tauri-apps/api/window';
import * as bridge from './domain/bridge';
import type { LanguagePreference, ResolvedLocale, Settings } from './domain/model';
import { normalizeLanguage, resolveLocale } from './i18n-core';
export { normalizeLanguage, resolveLocale } from './i18n-core';

type Params = Record<string, string | number>;
const zh = {
  'language.title': '界面语言',
  'language.system': '跟随系统',
  'language.zh': '简体中文',
  'language.en': 'English',
  'language.systemCurrent': '系统当前：{system}',
  'language.using': '正在使用：{using}',
  'language.changed': '界面语言已切换为简体中文。',
  'common.retry': '重试',
  'common.cancel': '取消',
  'common.close': '关闭',
  'common.save': '保存',
  'common.start': '开始',
  'common.pause': '暂停',
  'common.resume': '继续',
  'common.copy': '复制',
  'common.copied': '已复制',
  'common.open': '打开',
  'common.off': '关',
  'common.on': '开',
  'focus.title': '潮汐专注',
  'focus.subtitle': '完成一段，龙门会落下一颗黄金鱼粮。',
  'focus.start': '开始专注',
  'focus.pause': '暂停',
  'focus.resume': '继续',
  'focus.cancel': '结束这段',
  'focus.close': '收起面板',
  'focus.duration': '专注时长',
  'focus.tideGlow': '潮光成长',
  'focus.goldScale': '已解锁金鳞',
  'focus.started': '潮汐专注已经开始。',
  'focus.paused': '专注已暂停，时间留在这里。',
  'focus.resumed': '继续专注。',
  'focus.cancelled': '这一段已经结束，没有发放鱼粮。',
  'focus.completed': '这一段完成了。黄金鱼粮正从龙门落下。',
  'focus.completedLater': '这一段完成了。黄金鱼粮会留在水面，回到鱼缸时再落下。',
  'focus.goldenEaten': '黄金鱼粮被吃掉了，潮光向前长了一格。',
  'focus.goldenExpired': '黄金鱼粮化进了水里，潮光仍然记下了这一段。',
  'focus.dailyVisualOnly': '今天的潮光已经记满；这一颗只留下金色水光。',
  'drop.prompt': '松手，让文件漂流瓶落进潮汐匣。',
  'drop.accepted': '接住了 {count} 项，已放进潮汐匣。',
  'drop.skipped': '有 {count} 项没有接住；文件夹、隐藏项和快捷方式不会加入。',
  'drop.failed': '这次没有接住文件，请换普通本地文件再试。',
  'palette.title': '引潮台',
  'palette.search': '搜索剪贴板、文件或动作…',
  'palette.clipboard': '剪贴板',
  'palette.files': '潮汐匣',
  'palette.actions': '动作',
  'palette.emptyClipboard': '还没有剪贴板文字。',
  'palette.emptyFiles': '潮汐匣里还没有文件。',
  'palette.emptyActions': '没有匹配的动作。',
  'palette.action.showTank': '显示鱼缸并喂食',
  'palette.action.openShelf': '打开潮汐匣',
  'palette.action.startFocus': '开始专注',
  'palette.action.askConch': '问海螺一句',
  'palette.action.openSettings': '日常与设置',
  'palette.action.showTankHint': '回到水面并撒一小撮鱼食',
  'palette.action.openShelfHint': '查看剪贴板与文件',
  'palette.action.startFocusHint': '打开潮汐专注面板',
  'palette.action.askConchHint': '打开或唤回神奇海螺',
  'palette.action.openSettingsHint': '界面、声音与模型设置',
  'palette.action.openMixer': '打开潮声混音',
  'palette.action.openMixerHint': '在这里调整五条音轨、预设与交互轻响',
  'palette.action.toggleSize': '切换鱼缸大小',
  'palette.action.toggleSizeHint': '在桌宠与标准窗口之间切换',
  'palette.copied': '已写回剪贴板。',
  'clipboardQuick.title': '要不要问问神奇的海螺？',
  'clipboardQuick.translate': '刚复制的英文段落，帮你翻译。',
  'clipboardQuick.explain': '刚复制的报错，帮你看看原因。',
  'clipboardQuick.summarize': '刚复制的长文，帮你抓重点。',
  'clipboardQuick.askHint': '把刚复制的文字交给海螺看看。',
  'clipboardQuick.action': '问问海螺',
  'clipboardQuick.doneTitle': '神奇海螺回了你一句',
  'clipboardQuick.dismiss': '收起海螺提示',
  'clipboardQuick.working': '海螺在看……',
  'clipboardQuick.written': '已写回剪贴板：{text}',
  'clipboardQuick.failed': '这次没有处理成功，剪贴板保持原样。',
  'dailyFish.thinking': '水里有一条小鱼正在想……',
  'clock.ariaIdle': '当前时间，点击打开潮汐专注',
  'clock.focusRunning': '专注 {time}',
  'clock.focusPaused': '已暂停 {time}',
  'conch.open': '打开海螺',
  'conch.openTip': '问一句，合上就结束',
  'conch.ask': '问问神奇海螺',
  'conch.hintClose': '不再提示海螺入口',
  'conch.status.connected': '已连接',
  'conch.status.unconfigured': '未配置',
  'conch.status.needsCheck': '需检查',
  'conch.status.busy': '回答中…',
  'metrics.cpu': 'CPU',
  'metrics.gpu': 'GPU',
  'metrics.memory': '内存',
  'metrics.network': '网络',
} as const;

const en: Record<keyof typeof zh, string> = {
  'language.title': 'Language',
  'language.system': 'System',
  'language.zh': '简体中文',
  'language.en': 'English',
  'language.systemCurrent': 'System: {system}',
  'language.using': 'Using: {using}',
  'language.changed': 'Language changed to English.',
  'common.retry': 'Retry',
  'common.cancel': 'Cancel',
  'common.close': 'Close',
  'common.save': 'Save',
  'common.start': 'Start',
  'common.pause': 'Pause',
  'common.resume': 'Resume',
  'common.copy': 'Copy',
  'common.copied': 'Copied',
  'common.open': 'Open',
  'common.off': 'Off',
  'common.on': 'On',
  'focus.title': 'Tide Focus',
  'focus.subtitle': 'Finish a session and a Golden Morsel drops from the Dragon Gate.',
  'focus.start': 'Start focus',
  'focus.pause': 'Pause',
  'focus.resume': 'Resume',
  'focus.cancel': 'End session',
  'focus.close': 'Close panel',
  'focus.duration': 'Duration',
  'focus.tideGlow': 'Tide Glow',
  'focus.goldScale': 'Gold Scale unlocked',
  'focus.started': 'Tide Focus has started.',
  'focus.paused': 'Focus paused. Your remaining time is saved.',
  'focus.resumed': 'Focus resumed.',
  'focus.cancelled': 'Session ended without a Golden Morsel.',
  'focus.completed': 'Session complete. A Golden Morsel is dropping from the Dragon Gate.',
  'focus.completedLater': 'Session complete. The Golden Morsel will wait until the tank is visible.',
  'focus.goldenEaten': 'The Golden Morsel was eaten. Tide Glow moved forward.',
  'focus.goldenExpired': 'The Golden Morsel melted into the water. Your Tide Glow still remembers the session.',
  'focus.dailyVisualOnly': 'Today’s Tide Glow is already full; this morsel leaves only a golden shimmer.',
  'drop.prompt': 'Release to let the file bottles drift into Tide Shelf.',
  'drop.accepted': 'Caught {count} items and added them to Tide Shelf.',
  'drop.skipped': '{count} items were skipped; folders, hidden items and shortcuts are not accepted.',
  'drop.failed': 'Nothing was caught. Try ordinary local files.',
  'palette.title': 'Tide Palette',
  'palette.search': 'Search clipboard, files or actions…',
  'palette.clipboard': 'Clipboard',
  'palette.files': 'Tide Shelf',
  'palette.actions': 'Actions',
  'palette.emptyClipboard': 'No clipboard text yet.',
  'palette.emptyFiles': 'No files in Tide Shelf yet.',
  'palette.emptyActions': 'No matching actions.',
  'palette.action.showTank': 'Show tank and feed',
  'palette.action.openShelf': 'Open Tide Shelf',
  'palette.action.startFocus': 'Start Tide Focus',
  'palette.action.askConch': 'Ask Tide Shell',
  'palette.action.openSettings': 'Daily & Settings',
  'palette.action.showTankHint': 'Return to the water and drop a pinch of food',
  'palette.action.openShelfHint': 'See clipboard history and files',
  'palette.action.startFocusHint': 'Open the Tide Focus panel',
  'palette.action.askConchHint': 'Open or summon Tide Shell',
  'palette.action.openSettingsHint': 'Interface, sound and model settings',
  'palette.action.openMixer': 'Open Tide Audio',
  'palette.action.openMixerHint': 'Adjust five tracks, presets and interaction accents here',
  'palette.action.toggleSize': 'Switch tank size',
  'palette.action.toggleSizeHint': 'Switch between Pet and Standard window sizes',
  'palette.copied': 'Written back to the clipboard.',
  'clipboardQuick.title': 'Ask the Magic Conch about this?',
  'clipboardQuick.translate': 'Fresh English text — I can translate it for you.',
  'clipboardQuick.explain': 'Fresh error text — I can take a look for you.',
  'clipboardQuick.summarize': 'A fresh long passage — I can pull out the key points.',
  'clipboardQuick.askHint': 'Hand the copied text to the Tide Shell.',
  'clipboardQuick.action': 'Ask Tide Shell',
  'clipboardQuick.doneTitle': 'The Tide Shell answered',
  'clipboardQuick.dismiss': 'Dismiss the Tide Shell prompt',
  'clipboardQuick.working': 'Tide Shell is reading…',
  'clipboardQuick.written': 'Written to clipboard: {text}',
  'clipboardQuick.failed': 'That did not finish. The clipboard is unchanged.',
  'dailyFish.thinking': 'A little fish in the water is thinking…',
  'clock.ariaIdle': 'Current time. Open Tide Focus',
  'clock.focusRunning': 'Focus {time}',
  'clock.focusPaused': 'Paused {time}',
  'conch.open': 'Open Tide Shell',
  'conch.openTip': 'Ask one question, close when done',
  'conch.ask': 'Ask the Magic Conch',
  'conch.hintClose': 'Do not show the Tide Shell hint',
  'conch.status.connected': 'Connected',
  'conch.status.unconfigured': 'Not set up',
  'conch.status.needsCheck': 'Needs check',
  'conch.status.busy': 'Answering…',
  'metrics.cpu': 'CPU',
  'metrics.gpu': 'GPU',
  'metrics.memory': 'Memory',
  'metrics.network': 'Network',
};

export type MessageKey = keyof typeof zh;
export type { LanguagePreference, ResolvedLocale } from './domain/model';

let activeLocale: ResolvedLocale = 'zh-CN';
let activePreference: LanguagePreference = 'system';
let systemLanguages: string[] = [];
const listeners = new Set<(locale: ResolvedLocale) => void>();
let observer: MutationObserver | null = null;
let applying = false;

export function locale(): ResolvedLocale { return activeLocale; }
export function languagePreference(): LanguagePreference { return activePreference; }
export function getSystemLanguages(): readonly string[] { return systemLanguages; }

export function t(key: MessageKey, params: Params = {}, target: ResolvedLocale = activeLocale): string {
  const template = (target === 'en' ? en : zh)[key] ?? key;
  return template.replace(/\{(\w+)\}/g, (_, name: string) => String(params[name] ?? ''));
}

export function localeLabel(target: ResolvedLocale): string {
  return target === 'en' ? 'English' : '简体中文';
}

export function onLocaleChange(callback: (locale: ResolvedLocale) => void): () => void {
  listeners.add(callback);
  return () => listeners.delete(callback);
}

/** Legacy migration map: existing hard-coded Chinese stays readable while screens are
 * moved to typed keys. User content containers are excluded from DOM translation. */
const legacyEn: Record<string, string> = {
  '日常与设置': 'Daily & Settings',
  '保存在本次变更并关闭设置': 'Save changes and close settings',
  '关闭设置': 'Close settings',
  '偏好只保存在这台电脑。': 'Preferences stay on this computer.',
  '已记下，下一次打开时仍在这里。': 'Saved. It will still be here next time.',
  '水声与动作': 'Sound & motion',
  '细小的水声': 'Soft water sound',
  '喂食时的一粒气泡，和一点轻轻的水流。': 'A small bubble and a quiet stream when feeding.',
  '仅在开启后播放，默认静音。': 'Plays only when enabled. Muted by default.',
  '减少动态': 'Reduce motion',
  '夜灯': 'Night lamp',
  '21:00 自动亮起，06:00 前熄灭；夜里鱼醒着陪你。': 'Lights up at 21:00 and fades out by 06:00; the fish stay awake with you.',
  '互动强度': 'Interaction intensity',
  '安静': 'Quiet',
  '活跃': 'Lively',
  '「安静」只保留抬头看与夜灯；「标准」是默认；「活跃」更愿意靠近光标。': 'Quiet keeps only looking up and the night lamp; Standard is the default; Lively makes residents bolder around the pointer.',
  '默契行为': 'Bond behaviour',
  '只在本地记一个 0–100 的亲近值（每日最多 +3、不衰减、不显示进度）；让胆大的鱼更愿意靠近、主动探看、重逢与招呼更亲近。': 'Keeps a local 0–100 closeness value (at most +3 a day, never decays, never shown as progress); bold fish come closer, look over on their own, and reunions and greetings feel closer.',
  '它抬头看了看你，又看了看水面。': 'It looks up at you, then back at the water.',
  '自动刷新天气': 'Auto-refresh weather',
  '水面落下了一阵文字浮游生物。': 'A little drift of typing plankton settles on the water.',
  '按复制节奏疏密变化': 'density follows your copying rhythm',
  '仅在前台且鱼缸可见时每 45 分钟刷新一次；隐藏即停，不重新定位。': 'Refreshes every 45 minutes while the tank is visible in the foreground; pauses when hidden and never re-locates you.',
  '天气数据：Open-Meteo（CC BY 4.0）。缓存本机，超过 6 小时按未知处理。': 'Weather data: Open-Meteo (CC BY 4.0). Cached locally; readings older than 6 hours count as unknown.',
  '手动选择城市并查询；同名地点可以点选。出门时带上伞，回家时看看鱼。': 'Pick a city and fetch once; choose between places sharing a name. Take an umbrella out, watch the fish at home.',
  '按 IP 粗定位': 'Locate by IP',
  'IP 粗定位': 'IP coarse location',
  '按当前网络的 IP 判断所在城市，只到城市级；会向 ipwho.is（失败时 ipinfo.io）发送你的 IP，不申请定位权限。': 'Guesses your city from your network IP (city-level only); sends your IP to ipwho.is (ipinfo.io as fallback) and asks for no location permission.',
  '启动时按 IP 粗定位': 'Locate by IP on launch',
  '还没有地点时自动查一次；随时可以关掉。': 'One lookup on first run when no place is set; can be turned off anytime.',
  '精确定位（需授权）': 'Precise location (asks permission)',
  '只在点按钮时向系统申请一次位置权限；拒绝不影响其他功能，也不会在后台持续定位。': 'Asks the system for location permission only when you click; declining changes nothing else, and it never tracks you in the background.',
  '授权精确定位': 'Allow precise location',
  '也可以手动填写城市（全球、中英文皆可），同名地点可以点选。出门时带上伞，回家时看看鱼。': 'Or type a city (worldwide, Chinese or English) and pick between places sharing a name. Take an umbrella out, watch the fish at home.',
  '尚未查询天气。': 'Weather not fetched yet.',
  '还没有地点。从下面三种方式里选一个：': 'No place yet. Pick one of the three ways below.',
  '先填写城市。': 'Enter a city first.',
  '没有找到这个城市，换一个写法试试。': 'No such city found — try another spelling.',
  '正在按 IP 粗略判断所在城市……': 'Guessing your city from the IP…',
  '正在请求系统定位权限……': 'Asking the system for location permission…',
  '已获得授权，正在查询当前位置的天气……': 'Permission granted — fetching the weather for your position…',
  '定位超时了，请再试一次，或改用 IP 粗定位 / 手动填写城市。': 'Location timed out. Try again, or use IP lookup / a manual city.',
  '没有获得定位权限；可以到系统隐私设置里允许潮汐窗使用位置，或改用 IP 粗定位 / 手动填写城市。': 'Location permission was not granted. Allow Lantern Tide in system privacy settings, or use IP lookup / a manual city.',
  '暂时拿不到当前位置（可能没有可用的定位服务），请改用 IP 粗定位或手动填写城市。': 'Your position is unavailable right now. Use IP lookup or a manual city instead.',
  '这台设备不支持系统定位，请改用 IP 粗定位或手动填写城市。': 'This device does not support system location. Use IP lookup or a manual city instead.',
  '定位失败，请改用 IP 粗定位或手动填写城市。': 'Location failed. Use IP lookup or a manual city instead.',
  '正忙着，待会儿再打招呼吧。': 'is busy right now — try saying hello again in a moment.',
  '鱼群、水波与切换界面保持安静。': 'Keep fish, water and panels calm.',
  '使用较少动画，仍可手动喂食和触摸。': 'Use less animation while keeping every interaction.',
  '知道我在认真工作': 'Know when I am working',
  '只借用前台应用类别，不读取窗口标题。': 'Use app category only, never window titles.',
  '常驻感知为后续功能；不会默认开启。': 'Background awareness is not enabled by default.',
  '让屏幕多亮一会儿': 'Keep the screen awake a little longer',
  '赏鱼时暂缓显示器休眠。': 'Delay display sleep while watching the tank.',
  '不会修改你的系统节能设置。': 'Does not change your system power settings.',
  '开机时想起这片水': 'Bring the tide back at login',
  '登录后在桌面右下角留一盏窗。': 'Leave a window in the corner after login.',
  '由系统的登录项目管理。': 'Managed by the system login items.',
  '窗外穿过的天气': 'Weather passing outside',
  '下雨或有风的时候，水面也换一种呼吸。': 'Rain and wind change how the water breathes.',
  '仅作用于视觉，不同步系统位置。': 'Visual only. It never reads your location.',
  '在鱼缸上缘的时钟与状态栏显示实时时间；也可在鱼缸右键菜单里随时切换。': 'Show live time in the corner clock and status bar; also toggle it from the tank menu.',
  '鱼缸大小': 'Tank size',
  '桌宠': 'Pet',
  '标准': 'Standard',
  '放在桌角的大小': 'Corner size',
  '桌宠最省地方；标准是完整的一扇窗。': 'Pet saves space; Standard shows the full window.',
  '界面': 'Interface',
  '收起右侧照料竖栏': 'Collapse the care rail',
  '鱼缸右侧的喂食与设置按钮先收起来。': 'Hide the feeding and settings buttons on the right.',
  '隐藏右上角工具栏': 'Hide the top-right toolbar',
  '右上角按钮和拖拽点先收起；点右上角眼睛或移到附近即可显示。': 'Hide the buttons and drag grip; use the eye or hover the corner to reveal them.',
  '随系统状态变化': 'React to system status',
  '关闭后鱼缸恢复平静；真实读数仍然保留在下方系统状态里。': 'Keep the tank calm while real readings stay below.',
  '陪伴': 'Companion',
  '正在读取陪伴记录……': 'Reading companion history…',
  '只统计鱼缸开着、看得见水面的时候。': 'Counts only while the tank is open and visible.',
  '不足 1 分钟': 'Less than a minute',
  '暂时读不到陪伴记录。': 'Companion history is unavailable.',
  '养几条': 'How many residents',
  '单条': 'Single',
  '多条': 'School',
  '缸里的居民': 'Tank residents',
  '打开物种志': 'Open Species Codex',
  '与电脑的默契': 'Computer awareness',
  '这些开关暂未生效，不会被悄悄打开。': 'These switches are not active yet and never turn on silently.',
  '（即将开放）': '(Coming later)',
  '待接入': 'Not connected',
  '窗外的天气': 'Weather outside',
  '天气查询城市': 'Weather city',
  '看看窗外': 'Check outside',
  '联网查询一次风雨；不保存位置。': 'Fetch weather once; no location is stored.',
  '在听那边的天气……': 'Listening for the weather…',
  '窗外回到此刻的天空。': 'The weather is back to the present sky.',
  '海螺与模型': 'Tide Shell & model',
  '连接状态': 'Connection',
  '尚未配置': 'Not configured',
  '需要检查': 'Needs attention',
  '模型': 'Model',
  '读取模型': 'Load models',
  '保存并测试': 'Save & test',
  '移除连接': 'Remove connection',
  '系统状态': 'System status',
  '处理器': 'CPU',
  '内存': 'Memory',
  '磁盘可用': 'Disk free',
  '设备温度': 'Device temperature',
  '系统热状态': 'Thermal state',
  '电量': 'Battery',
  '整理内存': 'Tidy memory',
  '清除采样历史': 'Clear sample history',
  '正在读取……': 'Reading…',
  '剪切板': 'Clipboard',
  '暂停记录剪贴板': 'Pause clipboard history',
  '暂停后不再读取新的复制内容；已有记录保留。': 'Stop recording new copies while keeping existing history.',
  '剪贴板历史记录': 'Clipboard history',
  '清空历史': 'Clear history',
  '清空系统剪贴板': 'Clear system clipboard',
  '本机数据': 'Local data',
  '未知': 'Unknown',
  '未读到': 'Unavailable',
  '复制': 'Copy',
  '删除': 'Delete',
  '已复制': 'Copied',
  '隐藏': 'Hide',
  '显示': 'Show',
  '潮汐窗': 'Lantern Tide',
  '按住拖动鱼缸': 'Drag to move the tank',
  '拖动': 'Drag',
  '收起': 'Collapse',
  '收起工具栏': 'Collapse toolbar',
  '隐藏工具栏': 'Hide toolbar',
  '点击显示右上角工具栏': 'Show top-right toolbar',
  '点击显示工具栏': 'Show toolbar',
  '陪伴记录': 'Companion record',
  '当前时间': 'Current time',
  '鱼跃龙门：请下龙门，让阿鲤跃过去': 'Dragon Gate: bring the gate down for A-Li',
  '点击请下龙门，让阿鲤跃过去': 'Bring the gate down for A-Li',
  '鱼跃龙门': 'Dragon Gate',
  '点击迎门': 'Open the gate',
  '潮汐平稳': 'Tide is calm',
  '点击或悬停查看真实读数与来源': 'Click or hover for readings and sources',
  '抬头看水': 'Look at the water',
  '照料小鱼': 'Tank care',
  '撒一小撮鱼食（F）': 'Drop a pinch of food (F)',
  '开启水声（M）': 'Turn sound on (M)',
  '打开潮汐匣': 'Open Tide Shelf',
  '打开潮汐匣，暂放片刻': 'Open Tide Shelf for a moment',
  '显示窗口层级': 'Window level',
  '物种志': 'Species Codex',
  '收好鱼缸（Escape）': 'Put the tank away (Escape)',
  '守护龙「阿曜」已解锁': 'Guardian dragon A-Yao unlocked',
  '潮汐匣': 'Tide Shelf',
  '剪贴板': 'Clipboard',
  '文件': 'Files',
  '潮汐匣内容': 'Tide Shelf contents',
  '匣内剪贴板': 'Clipboard history',
  '匣内文件': 'Files in shelf',
  '从剪贴板拾取': 'Pick from clipboard',
  '复制清单': 'Copy list',
  '管理全部历史': 'Manage history',
  '仅保存在这台电脑': 'Stored only on this computer',
  '合上匣子（Esc）': 'Close shelf (Esc)',
  '展开': 'Expand',
  '神奇海螺': 'Tide Shell',
  '新对话': 'New chat',
  '海螺与模型设置': 'Tide Shell & model settings',
  '合上海螺窗': 'Close Tide Shell',
  '合上': 'Close',
  '把想问的话，轻轻放进来。': 'Let a question drift in.',
  '海螺还没连上服务，三步就能开口：': 'Connect the shell in three steps:',
  '填 Base URL': 'Enter a Base URL',
  '填 API Key、选模型': 'Add an API key and choose a model',
  '打开设置': 'Open settings',
  '与神奇海螺的对话': 'Conversation with Tide Shell',
  '写下想说的话……': 'Write a question…',
  '写下想说的话': 'Write a question',
  '待发送图片': 'Images to send',
  '添加图片（最多 3 张）': 'Add images (up to 3)',
  '选择要发送的图片': 'Choose images to send',
  '收回这句话': 'Take it back',
  '问一句': 'Ask',
  '文字与图片会发送到你设置的 Base URL。': 'Text and images are sent to the Base URL you configured.',
  '已连接': 'Connected',
  '海螺在听': 'Tide Shell is listening',
  '继续': 'Continue',
  '潮汐匣 · 临时存放的文件': 'Tide Shelf · temporary files',
  '当前环境不提供水声。': 'Water sound is unavailable in this environment.',
  '关闭水声（M）': 'Turn sound off (M)',
  '潮声混音': 'Tide Audio mix',
  '交互轻响': 'Interaction accents',
  '保留喂食与气泡等事件音；关闭后只剩环境声。': 'Keep feeding and bubble cues; turn off for ambience only.',
  '深海暗流': 'Deep current',
  '水面雨滴': 'Rain on water',
  '气泡咕噜': 'Bubble drift',
  '暖噪': 'Warm noise',
  '稀疏琴音': 'Sparse keys',
  '总音量': 'Master volume',
  '暖噪材质': 'Warm source',
  '篝火': 'Campfire',
  '老式磁带': 'Tape',
  '潮声预设': 'Tide Audio presets',
  '深海': 'Deep sea',
  '雨夜': 'Rain night',
  '写作': 'Writing',
  '暖灯': 'Warm light',
  '鱼鱼的内心戏': 'Fish inner voice',
  '每天最多一次，在你安静下来时让一条小鱼说一句。关闭后完全安静。': 'At most once a day, when things are quiet. Turn off to keep the reef silent.',
  '允许海螺模型润色': 'Let Tide Shell polish the line',
  '仅发送粗粒度聚合档位：天气类别、忙碌档位、专注档位和开缸时长档位；不发送剪贴板、文件名、路径、窗口名、进程名或聊天内容。未配置海螺或失败时自动使用本地句子。': 'Sends only coarse bands: weather kind, busy level, focus band and open-time band. Never clipboard, filenames, paths, window names, processes or chat content. Falls back locally when unavailable.',
  '本机设置 · 即时生效': 'Local settings · Live',
  '日常': 'Daily',
  '声音 · 界面': 'Sound · Interface',
  '缸里': 'Tank',
  '居民 · 陪伴': 'Residents · Companion',
  '天气': 'Weather',
  '窗外': 'Outside',
  '海螺': 'Tide Shell',
  '连接与模型': 'Connection & model',
  '系统': 'System',
  '读数与历史': 'Readings & history',
  '数据': 'Data',
  '剪贴板 · 本机': 'Clipboard · Local',
  '在鱼缸中调音 (Shift M)': 'Tune in tank (Shift M)',
  '五轨滑块、预设、暖噪材质与交互轻响移到鱼缸窗口；按 Shift M 或从引潮台打开。': 'Five tracks, presets, warm source and interaction accents now live in the tank window. Press Shift M or use Tide Palette.',
  '剪贴板快捷处理': 'Clipboard quick actions',
  '开启后，复制文字时海螺会轻轻亮起，并弹出小气泡问要不要问问神奇海螺；只有点击后才会发给海螺。': 'When on, copying text lights up the Tide Shell and pops a small bubble asking whether to ask it; nothing is sent until you click.',
  '开启后，新复制的报错、英文段落或长文会出现一个小气泡；只有点击后才会发给海螺。': 'Show a small offer for new errors, English passages or long text; nothing is sent to Tide Shell until you click.',
  '文字浮游生物': 'Typing plankton',
  '不需要系统权限；每累计复制 5 次文字，水面落下一粒。复用剪贴板监听，只在内存里计数，不额外读取或保存内容、不联网。': 'No system permission needed. Every 5 text copies drop one speck. It reuses the clipboard watcher, counts only in memory, reads or stores nothing extra, and never goes online.',
};

const legacyPatterns: readonly [RegExp, string][] = [
  [/^已运行 (.+)$/, 'Running $1'],
  [/^陪伴 (\d+) 天$/, 'Companion day $1'],
  [/^当前时间 (.+)，(.+)$/, 'Current time $1, $2'],
  [/^(\d+) 条$/, '$1 items'],
  [/^文件，共 (\d+) 项$/, 'Files: $1'],
  [/^(\d+) \/ (\d+)$/, '$1 / $2'],
  [/^(\d+)s 没有挪动鼠标了。$/, '$1s without moving the pointer.'],
];

function isUserContent(node: Node): boolean {
  const element = node.nodeType === Node.ELEMENT_NODE ? node as Element : node.parentElement;
  return !!element?.closest('[data-no-i18n], .conch-bubble, .clip-copy, .shelf-row, .clip-row');
}

function translateCore(core: string): string {
  if (activeLocale !== 'en') return core;
  const exact = legacyEn[core];
  if (exact) return exact;
  for (const [pattern, replacement] of legacyPatterns) if (pattern.test(core)) return core.replace(pattern, replacement);
  return core;
}

const textOriginals = new WeakMap<Text, string>();
const textApplied = new WeakMap<Text, string>();
const attrOriginals = new WeakMap<Element, Record<string, string>>();
const attrApplied = new WeakMap<Element, Record<string, string>>();
const ATTRS = ['title', 'aria-label', 'placeholder', 'data-tip'] as const;

function translateText(node: Text): void {
  if (isUserContent(node)) return;
  const raw = node.nodeValue ?? '';
  const match = raw.match(/^(\s*)([\s\S]*?)(\s*)$/);
  if (!match) return;
  const [, lead, core, tail] = match;
  if (!core) return;
  const lastApplied = textApplied.get(node);
  if (lastApplied === undefined || raw !== lastApplied) {
    if (textOriginals.get(node) === undefined || lastApplied !== undefined) textOriginals.set(node, core);
  }
  const original = textOriginals.get(node) ?? core;
  const next = translateCore(original);
  const finalText = `${lead}${next}${tail}`;
  if (raw !== finalText) { applying = true; node.nodeValue = finalText; applying = false; }
  textApplied.set(node, finalText);
}

function translateElementAttrs(element: Element): void {
  if (isUserContent(element)) return;
  const originals = attrOriginals.get(element) ?? {};
  const applied = attrApplied.get(element) ?? {};
  for (const attr of ATTRS) {
    const raw = element.getAttribute(attr);
    if (raw === null) continue;
    if (applied[attr] === undefined || raw !== applied[attr]) originals[attr] = raw;
    const next = translateCore(originals[attr] ?? raw);
    if (raw !== next) element.setAttribute(attr, next);
    applied[attr] = next;
  }
  attrOriginals.set(element, originals);
  attrApplied.set(element, applied);
}

export function applyI18n(root: Node = document.body): void {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  let node: Node | null = root.nodeType === Node.TEXT_NODE ? root : walker.currentNode;
  if (node?.nodeType === Node.ELEMENT_NODE) translateElementAttrs(node as Element);
  if (node?.nodeType === Node.TEXT_NODE) translateText(node as Text);
  while ((node = walker.nextNode())) {
    if (node.nodeType === Node.TEXT_NODE) translateText(node as Text);
    else if (node.nodeType === Node.ELEMENT_NODE) translateElementAttrs(node as Element);
  }
}

function setDocumentLocale(next: ResolvedLocale): void {
  activeLocale = next;
  document.documentElement.lang = next;
  document.documentElement.dataset.locale = next;
  document.documentElement.dataset.font = next === 'en' ? 'latin' : 'cjk';
  applyI18n(document.body);
  for (const listener of listeners) listener(next);
  const view = new URLSearchParams(location.search).get('view') ?? 'tank';
  const titles: Record<string, Record<ResolvedLocale, string>> = {
    tank: { 'zh-CN': '潮汐窗 · Lantern Tide', en: 'Lantern Tide' },
    settings: { 'zh-CN': '潮汐窗 · 日常与设置', en: 'Lantern Tide · Settings' },
    conch: { 'zh-CN': '潮汐窗 · 神奇海螺', en: 'Lantern Tide · Tide Shell' },
    species: { 'zh-CN': '潮汐窗 · 物种志', en: 'Lantern Tide · Species Codex' },
  };
  document.title = titles[view]?.[next] ?? 'Lantern Tide';
  if (bridge.isTauri()) void getCurrentWindow().setTitle(document.title).catch(() => {});
}

export function setLanguagePreference(preference: LanguagePreference, languages: readonly string[] = systemLanguages): ResolvedLocale {
  activePreference = normalizeLanguage(preference);
  if (languages.length) systemLanguages = [...languages];
  const next = resolveLocale(activePreference, systemLanguages);
  if (next !== activeLocale) setDocumentLocale(next);
  else { document.documentElement.lang = next; document.documentElement.dataset.locale = next; document.documentElement.dataset.font = next === 'en' ? 'latin' : 'cjk'; applyI18n(document.body); }
  return next;
}

async function refreshSystemLocale(settings: Settings): Promise<void> {
  if (settings.language !== 'system') return;
  const languages = await bridge.getSystemLanguages();
  setLanguagePreference('system', languages);
}

export async function initI18n(): Promise<ResolvedLocale> {
  let settings: Settings = { ...bridge.defaultSettings };
  try { settings = await bridge.readSettings(); } catch { /* preview */ }
  systemLanguages = await bridge.getSystemLanguages();
  activePreference = normalizeLanguage(settings.language);
  const resolved = resolveLocale(activePreference, systemLanguages);
  setDocumentLocale(resolved);
  if (typeof MutationObserver !== 'undefined' && !observer) {
    observer = new MutationObserver(records => {
      if (applying) return;
      for (const record of records) {
        if (record.type === 'characterData') translateText(record.target as Text);
        else if (record.type === 'attributes') translateElementAttrs(record.target as Element);
        else {
          record.addedNodes.forEach(node => applyI18n(node));
          if (record.target.nodeType === Node.ELEMENT_NODE) translateElementAttrs(record.target as Element);
        }
      }
    });
    observer.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: [...ATTRS] });
  }
  void bridge.onSettingsChanged(next => {
    const merged = { ...settings, ...next } as Settings;
    settings = merged;
    if (next.language) void refreshSystemLocale(merged);
  });
  window.addEventListener('focus', () => { void refreshSystemLocale(settings); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) void refreshSystemLocale(settings); });
  return resolved;
}
