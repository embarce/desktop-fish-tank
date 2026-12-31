import { Pond, type Fish, type PointerPresence, type PondEvent, type TapOutcome } from '../app/domain/pond';
import { CONCH, PILLARS, SPOT_BY_ID, type PillarDef } from '../app/domain/scenery';
import type { ConchStatus, WeatherState } from '../app/domain/model';
import { EMPTY_WEATHER_STATE, weatherBand } from '../app/domain/weather';
import { KOI_STAGE_LABELS, koiAgeText, koiCountdownText, koiStageUpText, koiYoungText, pickBlessing } from '../app/domain/ascension';
import { formatClock, formatDuration, localDay, rollCompanionDay, tickCompanion, type CompanionState } from '../app/domain/companion';
import { tide, viewScale } from '../app/domain/tide';
import { fixed } from '../app/domain/tide';
import { calmHabitat, createHabitatState, evolveHabitat, habitatStatus, HardwareQuoteDirector, type HabitatState } from '../app/domain/habitat';
import { clampResidentSelection, residentSelectionKey, type ClipboardEntry, type ClipboardState, type Environment, type KoiState, type LayerState, type Mode, type ResidentSelection, type Settings, type ShelvedFile, type Snapshot } from '../app/domain/model';
import { layerControl } from '../app/domain/ponder';
import * as bridge from '../app/domain/bridge';
import { PondAudio } from '../app/lib/audio';
import { el, ICON } from '../app/lib/dom';
import { clipTime, formatBytes } from '../app/domain/status';
import { ACHIEVEMENT_BY_ID, SYSTEM_SPECIES, activeCreature, compiledVisual, completeKoiAscension, formOf, speciesById, type CodexState } from '../app/domain/species';
import { activeScenery, sceneryConch, sceneryPillars, type SceneryDesign, type SceneryObject } from '../app/domain/scenery-design';
import { describeResidentSelection, LOFT_LOGICAL, LOGICAL_H, LOGICAL_W, RENDER_SCALE, paintConch, paintDragonGate, paintLanternBody, paintLanternGlow, paintNightLights, paintPillarLightning, paintPillars, paintReefBase, paintReefMotion, paintWater, paintWaterBack, paintWaterFront, paintWeather } from '../app/theme/art';
import { paintSceneryObjects, paintSceneryProps, paintSceneryTheme, registerSceneryAssets } from '../app/theme/scenery-design-art';
import { registerCompiledVisual } from '../app/theme/species-art';
import { emblemSvg } from '../app/theme/logo';
import { mountConch } from './conch';
import { cancelFocus, consumeGoldenFeed, defaultEchoState, focusRemaining, FOCUS_DURATIONS, pauseFocus, resumeFocus, startFocus, tickFocus, type EchoState, type FocusDuration } from '../app/domain/focus';
import { locale, onLocaleChange, t } from '../app/i18n';
import { coarseFacts, createDailyFishState, dailyFishSeed, pickDailyFish, reduceDailyFish, type DailyFishFacts, type DailyFishState } from '../app/domain/daily-fish';
import { classifyClipboardPrompt } from '../app/domain/clipboard-quick';
import { applySoundPreset, SOUND_PRESETS, updateSoundChannel, type SoundMix } from '../app/domain/sound';
import { nightClockOf, timeStateAt, type DayPeriod, type TimeState } from '../app/domain/dayclock';
import { gainRapportState, lampForFocus, pointerBand, REUNION_GAP } from '../app/domain/interaction';
import { needsIpLocate } from '../app/domain/location';

export async function mountTank(root: HTMLElement, variant: 'float' | 'client' = 'float'): Promise<void> {
  const isClient = variant === 'client';
  root.innerHTML = `<style>${tankCSS}</style>`;
  let sceneryDesign: SceneryDesign | null = null;
  let activePillars: readonly PillarDef[] = PILLARS;
  let conchObject: SceneryObject | null = { id: 'conch', kind: 'conch', enabled: true, x: CONCH.sprite.x, y: CONCH.sprite.y, layer: 'front', scale: 1, flip: false };
  const scene = el('div', { class: 'aquarium', 'aria-label': '潮汐窗的像素礁石岛', role: 'group' });
  // The canvas carries both the transparent upper activity band and the 320×280 tank below it.
  const canvas = el('canvas', { width: LOGICAL_W * RENDER_SCALE, height: (LOGICAL_H + LOFT_LOGICAL) * RENDER_SCALE, 'aria-hidden': 'true' });
  const button = (label: string, icon: string, cls: string) => {
    const node = el('button', { type: 'button', 'data-tip': label, 'aria-label': label, class: `ivory-btn ${cls}` }); node.innerHTML = ICON(icon as 'feed'); return node;
  };
  const top = el('div', { class: 'tank-top' });
  const brandMark = el('span', { class: 'monogram', 'aria-hidden': 'true' }); brandMark.innerHTML = emblemSvg(32);
  const brand = el('div', { class: 'plate' }, [brandMark, el('span', {}, [el('span', { class: 'brand-kicker' }, ['LANTERN TIDE']), el('span', { class: 'brand-name' }, ['潮汐窗'])])]);
  const gripDots = el('span', { class: 'grip-dots', 'aria-hidden': 'true' });
  gripDots.innerHTML = '<i></i><i></i><i></i><i></i><i></i><i></i>';
  const dragHandle = el('div', { class: 'drag-grip', 'aria-hidden': 'true', title: '按住拖动鱼缸', 'data-tip': '按住拖动鱼缸' }, [gripDots, el('span', { class: 'control-label' }, ['拖动'])]);
  const railToggle = el('button', { type: 'button', class: 'rail-toggle', 'aria-label': '收起工具栏', 'aria-pressed': 'false' }, [el('span', { class: 'rail-toggle-label' }, ['收起工具']), el('span', { class: 'rail-toggle-icon', 'aria-hidden': 'true' })]);
  railToggle.dataset['tip'] = '收起工具栏';
  // Kept detached only so legacy helpers stay harmless; visible controls live on the bottom toolbar.
  const hideTopBar = el('button', { type: 'button', class: 'topbar-hide', 'aria-label': '隐藏右上角工具栏', 'data-tip': '隐藏工具栏' });
  hideTopBar.innerHTML = ICON('hide');
  const topControls = el('div', { class: 'top-controls', id: 'top-controls' }, [dragHandle, hideTopBar]);
  const topbarReveal = el('button', { type: 'button', class: 'topbar-reveal', 'aria-label': '点击显示右上角工具栏', 'aria-controls': 'top-controls', 'data-tip': '点击显示工具栏', title: '点击显示右上角工具栏' });
  topbarReveal.innerHTML = ICON('show');
  const clockTime = el('time', { class: 'clock-time' });
  const clockDate = el('span', { class: 'clock-date' });
  const clockFocusText = el('span', { class: 'clock-focus-text' });
  const clockFocus = el('span', { class: 'clock-focus' }, [clockFocusText]);
  clockFocus.hidden = true;
  const clockProgressFill = el('i');
  const clockProgress = el('span', { class: 'clock-progress', 'aria-hidden': 'true' }, [clockProgressFill]);
  const petRun = el('span', { class: 'pet-run' }), petDays = el('span', { class: 'pet-days' });
  const petStats = el('button', { type: 'button', class: 'pet-stats', 'aria-label': '陪伴记录' }, [petRun, petDays]);
  const clockFace = el('button', { type: 'button', class: 'clock-face', 'aria-label': '当前时间，点击打开潮汐专注' }, [clockTime, clockDate, clockFocus, clockProgress]);
  const gatePrompt = el('button', { type: 'button', class: 'gate-prompt', 'aria-label': '鱼跃龙门：请下龙门，让阿鲤跃过去', title: '点击请下龙门，让阿鲤跃过去' }, [
    el('span', { class: 'gate-prompt-title' }, ['鱼跃龙门']),
    el('span', { class: 'gate-prompt-hint' }, ['点击迎门']),
  ]);
  const clockPlate = el('div', { class: 'clock-plate' }, [clockFace, petStats]);
  const hudBar = el('div', { class: 'hud-bar' }, [brand, clockPlate, gatePrompt]);
  const stateLine = el('span', { class: 'state-read' });
  const stateStats = el('span', { class: 'state-stats' });
  const stateDetail = el('div', { class: 'state-detail', id: 'state-detail' });
  const statePlate = el('button', { type: 'button', class: 'state-plate', 'aria-label': '潮汐平稳', 'aria-expanded': 'false', 'aria-controls': 'state-detail', title: '点击或悬停查看真实读数与来源' }, [
    el('span', { class: 'led' }), el('div', { class: 'state-copy' }, [stateLine, stateStats]), stateDetail,
  ]);
  statePlate.addEventListener('click', () => {
    const expanded = statePlate.getAttribute('aria-expanded') !== 'true';
    statePlate.setAttribute('aria-expanded', String(expanded));
    if (expanded) tip.classList.remove('show');
  });
  top.append(hudBar, statePlate);
  top.addEventListener('pointerdown', event => {
    const target = event.target as Node;
    if (brand.contains(target)) {
      event.preventDefault();
      void bridge.beginTankDrag().catch(e => bridge.reportUiIssue('settings', e));
    }
  });

  const description = el('p', { class: 'tide-line', 'aria-live': 'polite' });
  const caption = el('div', { class: 'aquarium-caption' }, [el('span', { class: 'caption-rule' }, ['·']), description]);
  const weatherTag = el('button', { class: 'weather-tag', type: 'button', title: '查看天气与水中伙伴的状态', 'aria-label': '抬头看水' }, ['抬头看水']);
  const rail = el('nav', { class: 'tank-rail', 'aria-label': '照料小鱼' });
  const railActions = el('div', { class: 'rail-actions' });
  const feedButton = button('撒一小撮鱼食（F）', 'feed', 'feed-btn'); feedButton.setAttribute('aria-keyshortcuts', 'F'); feedButton.dataset['tip'] = '撒一小撮鱼食（F）· 看小鱼来抢食';
  const ampButton = button('开启水声（M）', 'sound', 'amp-btn'); ampButton.setAttribute('aria-keyshortcuts', 'M'); ampButton.dataset['tip'] = '开启水声（M）· 细小的水流声（Shift+M 混音）';
  const conchToolButton = button('打开海螺（G）', 'conch', 'conch-btn'); conchToolButton.setAttribute('aria-keyshortcuts', 'G'); conchToolButton.dataset['tip'] = '打开海螺（G）· 问一句，合上就结束';
  const scoopButton = button('打开潮汐匣', 'scoop', 'scoop-btn'); scoopButton.innerHTML = ICON('scoop'); scoopButton.setAttribute('aria-label', '打开潮汐匣'); scoopButton.setAttribute('aria-expanded', 'false'); scoopButton.dataset['tip'] = '打开潮汐匣 · 暂放文件与剪贴板'; scoopButton.setAttribute('aria-controls', 'shelf');
  const pinButton = button('显示窗口层级', 'pin', 'pin-btn'); pinButton.setAttribute('aria-pressed', 'false'); pinButton.dataset['tip'] = '置顶到普通窗口与 Dock 之上';
  const speciesButton = button('物种志', 'species', 'species-btn'); speciesButton.dataset['tip'] = '物种志 · 图鉴、养成与造景';
  const clientButton = button('打开鱼缸客户端页面', 'window', 'client-btn'); clientButton.dataset['tip'] = '打开独立鱼缸客户端窗口';
  const gearButton = button('日常与设置', 'gear', 'gear-btn'); gearButton.dataset['tip'] = '日常与设置 · 调整小鱼与偏好';
  const closeButton = button(isClient ? '关闭客户端窗口' : '收好鱼缸（Escape）', 'close', 'close-btn'); closeButton.dataset['tip'] = isClient ? '关闭客户端窗口' : '收好鱼缸（Esc）· 暂时藏起来';
  railActions.append(feedButton, ampButton, el('span', { class: 'rail-gap' }), scoopButton, conchToolButton, pinButton, speciesButton, clientButton, gearButton, closeButton);
  rail.append(railActions);
  if (isClient) rail.append(railToggle);
  const tip = el('div', { class: 'tank-tip', role: 'status' });
  const bannerTitle = el('strong', { class: 'banner-title' }, ['鱼跃龙门']);
  const bannerLine = el('span', { class: 'banner-line' });
  const bannerSub = el('small', { class: 'banner-sub' }, ['守护龙「阿曜」已解锁']);
  const banner = el('section', { class: 'gate-banner', role: 'status', 'aria-live': 'polite' }, [bannerTitle, bannerLine, bannerSub]);
  const dropVeil = el('section', { class: 'drop-veil', hidden: true, role: 'status', 'aria-live': 'polite' }, [
    el('span', { class: 'drop-bottle', 'aria-hidden': 'true' }, ['▣']),
    el('strong', {}, [t('drop.prompt')]),
  ]);
  const fishWhisperIcon = el('span', { class: 'fish-whisper-icon', 'aria-hidden': 'true' });
  fishWhisperIcon.innerHTML = '<svg viewBox="0 0 16 12" shape-rendering="crispEdges"><path fill="#8cd9d1" d="M1 5h2V3h2v2h6V3h2v2h2v2h-2v2h-2V7H5v2H3V7H1z"/><path fill="#f2f4f1" d="M10 5h1v1h-1z"/><path fill="#e9c47a" d="M13 4h1v4h-1z"/></svg>';
  const fishWhisperCopy = el('span', { class: 'fish-whisper-copy' });
  const fishWhisperDots = el('span', { class: 'fish-whisper-dots', 'aria-hidden': 'true' }, [el('i'), el('i'), el('i')]);
  const fishWhisperClose = el('button', { type: 'button', class: 'fish-whisper-close', 'aria-label': t('common.close') }, ['×']);
  const fishWhisper = el('aside', { class: 'fish-whisper', role: 'status', 'aria-live': 'polite', hidden: true }, [fishWhisperIcon, fishWhisperCopy, fishWhisperDots, fishWhisperClose]);
  const clipQuickMark = el('span', { class: 'clip-quick-mark', 'aria-hidden': 'true' });
  clipQuickMark.innerHTML = ICON('conch');
  const clipQuickTitle = el('strong', { class: 'clip-quick-title' });
  const clipQuickText = el('span', { class: 'clip-quick-text' });
  const clipQuickAction = el('button', { type: 'button', class: 'clip-quick-action' });
  const clipQuickClose = el('button', { type: 'button', class: 'clip-quick-close' }, ['×']);
  const clipQuick = el('aside', { class: 'clip-quick', role: 'status', 'aria-live': 'polite', hidden: true }, [
    clipQuickMark, el('span', { class: 'clip-quick-copy' }, [clipQuickTitle, clipQuickText]), clipQuickAction, clipQuickClose,
  ]);
  const conchRipple = el('span', { class: 'conch-ripple', 'aria-hidden': 'true' });
  const conchButton = el('button', { type: 'button', class: 'conch-hit', 'aria-label': CONCH.tip, 'data-tip': CONCH.tip, title: CONCH.tip }, [conchRipple]);
  const conchHintClose = el('button', { type: 'button', class: 'conch-hint-x', 'aria-label': '不再提示海螺入口', title: '不再显示提示' }, ['×']);
  const conchHint = el('div', { class: 'conch-hint', hidden: true, role: 'status' }, [
    el('span', { class: 'conch-hint-dot', 'aria-hidden': 'true' }),
    el('span', { class: 'conch-hint-text' }, ['问问海螺']),
    conchHintClose,
  ]);
  const conchStatusDot = el('span', { class: 'conch-status-dot', 'aria-hidden': 'true' });
  const conchStatusText = el('span', { class: 'conch-status-text' });
  const conchStatusChip = el('span', { class: 'conch-status', 'aria-hidden': 'true' }, [conchStatusDot, conchStatusText]);
  const positionConchButton = (): void => {
    const item = conchObject;
    conchButton.hidden = !item?.enabled;
    conchButton.style.pointerEvents = item?.enabled ? 'auto' : 'none';
    conchHint.hidden = true;
    conchHint.classList.remove('show');
    conchStatusChip.classList.toggle('available', !!item?.enabled);
    if (!item?.enabled) return;
    const centerX = item.x + CONCH.sprite.w / 2, centerY = item.y + CONCH.sprite.h / 2;
    conchButton.style.left = `${(centerX - CONCH.hit.r) * RENDER_SCALE}px`;
    conchButton.style.top = `${(centerY - CONCH.hit.r) * RENDER_SCALE}px`;
    conchButton.style.width = `${CONCH.hit.r * 2 * RENDER_SCALE}px`;
    conchButton.style.height = `${CONCH.hit.r * 2 * RENDER_SCALE}px`;
    // Keep the hint inside the tank width (the conch sits near the right edge) and clear of the hotspot.
    const scale = Number(root.querySelector<HTMLElement>('.tide-root')?.style.getPropertyValue('--tank-scale')) || 1;
    const hintHalf = 52 / scale;
    const hintX = Math.min(640 - hintHalf - 4, Math.max(hintHalf + 4, centerX * RENDER_SCALE));
    conchHint.style.left = `${hintX}px`;
    conchHint.style.top = `${Math.max(60, (item.y - 28) * RENDER_SCALE)}px`;
    // The status label sits to the right of the shell, clear of the bottom care rail at both scales.
    const statusX = item.x > 230 ? item.x - 52 : item.x + CONCH.sprite.w + 6;
    conchStatusChip.style.left = `${statusX * RENDER_SCALE}px`;
    conchStatusChip.style.top = `${Math.max(20, item.y - 24) * RENDER_SCALE}px`;
  };
  const conchAtLayout = (x: number, y: number): boolean => {
    if (!conchObject?.enabled) return false;
    const centerX = conchObject.x + CONCH.sprite.w / 2, centerY = conchObject.y + CONCH.sprite.h / 2;
    return Math.abs(x - centerX) <= CONCH.hit.r && Math.abs(y - centerY) <= CONCH.hit.r;
  };
  positionConchButton();
  const metricCell = (key: string, labelKey: 'metrics.cpu' | 'metrics.gpu' | 'metrics.memory') => {
    const val = el('span', { class: 'metric-val' }, ['—']);
    const label = el('span', { class: 'metric-label' }, [t(labelKey)]);
    return { key, val, node: el('div', { class: 'metric-cell', 'data-metric': key, 'data-level': 'none' }, [
      label, val,
    ]) };
  };
  const cpuCell = metricCell('cpu', 'metrics.cpu');
  const gpuCell = metricCell('gpu', 'metrics.gpu');
  const memoryCell = metricCell('memory', 'metrics.memory');
  const netDownValue = el('span', { class: 'net-num' }, ['—']);
  const netUpValue = el('span', { class: 'net-num' }, ['—']);
  const netDown = el('span', { class: 'net-val' }, [el('span', { class: 'net-arrow', 'aria-hidden': 'true' }, ['↓']), ' ', netDownValue]);
  const netUp = el('span', { class: 'net-val' }, [el('span', { class: 'net-arrow', 'aria-hidden': 'true' }, ['↑']), ' ', netUpValue]);
  const netCell = el('div', { class: 'metric-cell metric-net', 'data-metric': 'network' }, [
    el('span', { class: 'metric-label' }, [t('metrics.network')]),
    el('span', { class: 'net-row' }, [netDown, netUp]),
  ]);
  // One continuous status bar below the canvas: CPU / GPU / memory / network, then the rail toggle.
  // In the standalone client window the toggle stays with the bottom rail instead of the hidden bar.
  const frontierCells = [cpuCell.node, gpuCell.node, memoryCell.node, netCell];
  const metricsPanel = el('aside', { class: 'metrics-panel', 'aria-label': '系统实时占用' }, isClient ? frontierCells : [...frontierCells, railToggle]);
  const contextMenu = el('div', { class: 'tank-menu', role: 'menu', 'aria-label': '鱼缸功能菜单', 'aria-hidden': 'true' });
  scene.append(canvas, top, caption, weatherTag, conchButton, conchHint, conchStatusChip, rail, banner, dropVeil, fishWhisper, clipQuick);
  let pixiAtmosphere: import('../app/render/pixi-atmosphere').PixiAtmosphere | null = null;
  try {
    const { createPixiAtmosphere } = await import('../app/render/pixi-atmosphere');
    pixiAtmosphere = await createPixiAtmosphere();
    scene.insertBefore(pixiAtmosphere.canvas, canvas);
  } catch {
    // Canvas 2D remains fully usable if WebGL or the Pixi bundle is unavailable.
  }

  const drawer = el('section', { class: 'shelf-drawer', id: 'shelf', 'aria-label': '潮汐匣 · 临时存放的文件' });
  const shelfTitle = el('span', { class: 'drawer-title' }, ['潮汐匣']);
  const count = el('span', { class: 'drawer-count' });
  // The compact drawer has two clear tabs: neither clipboard history nor the
  // picked-file list has to fight the other for room in the 320×280 tray.
  const clipCount = el('span', { class: 'drawer-tab-count' });
  const fileCount = el('span', { class: 'drawer-tab-count' });
  const clipTab = el('button', { type: 'button', class: 'drawer-tab', id: 'drawer-tab-clip', role: 'tab', 'aria-selected': 'false', 'aria-controls': 'drawer-panel-clip' }, [el('span', {}, ['剪贴板']), clipCount]);
  const fileTab = el('button', { type: 'button', class: 'drawer-tab', id: 'drawer-tab-files', role: 'tab', 'aria-selected': 'true', 'aria-controls': 'drawer-panel-files' }, [el('span', {}, ['文件']), fileCount]);
  const drawerTabs = el('div', { class: 'drawer-tabs', role: 'tablist', 'aria-label': '潮汐匣内容' }, [clipTab, fileTab]);
  const clipRows = el('ul', { class: 'clip-rows', 'aria-label': '匣内剪贴板' });
  const clipMore = el('div', { class: 'clip-more', hidden: true });
  const clipboardPanel = el('section', { class: 'drawer-panel clip-panel', id: 'drawer-panel-clip', role: 'tabpanel', 'aria-labelledby': 'drawer-tab-clip', hidden: true }, [clipRows, clipMore]);
  const rows = el('ul', { class: 'shelf-rows', 'aria-label': '匣内文件' });
  const filePanel = el('section', { class: 'drawer-panel file-panel', id: 'drawer-panel-files', role: 'tabpanel', 'aria-labelledby': 'drawer-tab-files' }, [rows]);
  const shelfActions = el('div', { class: 'shelf-actions' });
  const pasteButton = el('button', { type: 'button', class: 'ink-btn' }, [el('span', {}, ['从剪贴板拾取'])]);
  const stageButton = el('button', { type: 'button', class: 'ink-btn solidify-btn' });
  const allCopy = el('button', { type: 'button', class: 'quiet-text-btn' }, ['复制清单']);
  const clipSettingsButton = el('button', { type: 'button', class: 'quiet-text-btn clip-settings-btn' }, ['管理全部历史']);
  const clipFoot = el('div', { class: 'clip-foot', hidden: true }, [el('span', { class: 'drawer-foot-note' }, ['仅保存在这台电脑']), clipSettingsButton]);
  const back = el('button', { type: 'button', class: 'drawer-back' }); back.innerHTML = ICON('back'); back.setAttribute('aria-label', '合上匣子 · 回到鱼缸'); back.title = '合上匣子（Esc）';
  const drawerStatus = el('p', { class: 'drawer-status', role: 'status', 'aria-live': 'polite' });
  shelfActions.append(pasteButton, stageButton);
  drawer.append(el('div', { class: 'drawer-head' }, [el('span', { class: 'drawer-symbol' }, ['潮', el('small', {}, ['COLLECT'])]), el('div', { class: 'drawer-heading' }, [el('div', { class: 'drawer-title-line' }, [shelfTitle, count]), el('span', { class: 'drawer-english' }, [el('b', {}, ['PORTER']), ' / 拾起的片刻'])])]), drawerTabs, el('div', { class: 'drawer-panels' }, [clipboardPanel, filePanel]), drawerStatus, el('div', { class: 'drawer-foot' }, [shelfActions, allCopy, clipFoot]), back);

  const focusTitle = el('strong', { class: 'focus-title' }, [t('focus.title')]);
  const focusSub = el('p', { class: 'focus-sub' }, [t('focus.subtitle')]);
  const focusClose = el('button', { type: 'button', class: 'focus-close', 'aria-label': t('focus.close'), title: t('focus.close') }, ['×']);
  const focusTime = el('output', { class: 'focus-time', 'aria-live': 'polite' }, ['25:00']);
  const focusDurations = el('div', { class: 'focus-durations', role: 'radiogroup', 'aria-label': t('focus.duration') });
  const focusDurationInputs: { minutes: FocusDuration; input: HTMLInputElement; label: HTMLSpanElement }[] = [];
  for (const minutes of FOCUS_DURATIONS) {
    const input = el('input', { type: 'radio', name: 'focus-duration', value: String(minutes) });
    const label = el('span', {}, [`${minutes} min`]);
    focusDurationInputs.push({ minutes, input, label });
    focusDurations.append(el('label', { class: 'focus-duration' }, [input, label]));
  }
  const focusPrimary = el('button', { type: 'button', class: 'focus-primary' }, [t('focus.start')]);
  const focusCancel = el('button', { type: 'button', class: 'focus-cancel', hidden: true }, [t('focus.cancel')]);
  const focusGlowLabel = el('span', { class: 'focus-glow-label' });
  const focusGlowFill = el('i');
  const focusGlowBar = el('div', { class: 'focus-glow-bar', role: 'progressbar', 'aria-valuemin': 0, 'aria-valuemax': 100 }, [focusGlowFill]);
  const focusStatus = el('p', { class: 'focus-status', role: 'status', 'aria-live': 'polite' });
  const focusSheet = el('section', { class: 'focus-sheet', 'aria-label': t('focus.title') }, [
    el('div', { class: 'focus-head' }, [el('div', {}, [focusTitle, focusSub]), focusClose]),
    focusDurations,
    focusTime,
    el('div', { class: 'focus-actions' }, [focusPrimary, focusCancel]),
    el('div', { class: 'focus-glow' }, [el('div', { class: 'focus-glow-copy' }, [focusGlowLabel]), focusGlowBar]),
    focusStatus,
  ]);
  const mixerTitle = el('strong', { class: 'mixer-sheet-title' }, ['潮声']);
  const mixerClose = el('button', { type: 'button', class: 'mixer-sheet-close', 'aria-label': '关闭潮声混音' }, ['×']);
  const mixerToggle = el('button', { type: 'button', class: 'mixer-sheet-toggle' }, ['播放']);
  const mixerPresets = el('div', { class: 'mixer-sheet-presets', role: 'radiogroup', 'aria-label': '潮声预设' });
  const mixerPresetButtons: { id: SoundMix['preset']; button: HTMLButtonElement }[] = [];
  for (const preset of SOUND_PRESETS) {
    const button = el('button', { type: 'button', class: 'mixer-sheet-preset', 'aria-pressed': 'false' }, [preset.label]);
    button.addEventListener('click', () => {
      settings = { ...settings, soundMix: applySoundPreset(settings.soundMix, preset.id) };
      audio.setMix(settings.soundMix); renderMixer(); void bridge.saveSettings(settings);
    });
    mixerPresetButtons.push({ id: preset.id, button }); mixerPresets.append(button);
  }
  const mixerDefs: readonly { key: keyof Pick<SoundMix, 'current' | 'rain' | 'bubbles' | 'warm' | 'piano' | 'master'>; label: string }[] = [
    { key: 'current', label: '深海暗流' }, { key: 'rain', label: '水面雨滴' }, { key: 'bubbles', label: '气泡咕噜' },
    { key: 'warm', label: '暖噪' }, { key: 'piano', label: '稀疏琴音' }, { key: 'master', label: '总音量' },
  ];
  const mixerRows = el('div', { class: 'mixer-sheet-channels' });
  const mixerSliders: { key: typeof mixerDefs[number]['key']; input: HTMLInputElement; output: HTMLOutputElement; label: string }[] = [];
  for (const def of mixerDefs) {
    const input = el('input', { type: 'range', min: 0, max: 100, step: 1, 'aria-label': def.label });
    const output = el('output', {}, ['']);
    input.addEventListener('input', () => {
      settings = { ...settings, soundMix: updateSoundChannel(settings.soundMix, def.key, Number(input.value)) };
      output.textContent = input.value; audio.setMix(settings.soundMix); renderMixer();
    });
    input.addEventListener('change', () => { void bridge.saveSettings(settings); });
    mixerSliders.push({ key: def.key, input, output, label: def.label });
    mixerRows.append(el('label', { class: 'mixer-sheet-row' }, [el('span', {}, [def.label]), input, output]));
  }
  const mixerWarm = el('select', { class: 'mixer-sheet-warm', 'aria-label': '暖噪材质' }, [el('option', { value: 'fire' }, ['篝火']), el('option', { value: 'tape' }, ['老式磁带'])]);
  mixerWarm.addEventListener('change', () => { settings = { ...settings, soundMix: { ...settings.soundMix, warmSource: mixerWarm.value === 'tape' ? 'tape' : 'fire', preset: 'custom' } }; audio.setMix(settings.soundMix); renderMixer(); void bridge.saveSettings(settings); });
  const mixerFeedback = el('input', { type: 'checkbox', 'aria-label': '交互轻响' });
  mixerFeedback.addEventListener('change', () => { settings = { ...settings, soundMix: { ...settings.soundMix, feedback: mixerFeedback.checked } }; audio.setMix(settings.soundMix); void bridge.saveSettings(settings); });
  const mixerSheet = el('section', { class: 'mixer-sheet', 'aria-label': '潮声混音', role: 'dialog' }, [
    el('div', { class: 'mixer-sheet-head' }, [mixerTitle, mixerToggle, mixerClose]),
    mixerPresets,
    mixerRows,
    el('div', { class: 'mixer-sheet-foot' }, [
      el('label', { class: 'mixer-sheet-warm-row' }, ['暖噪材质', mixerWarm]),
      el('label', { class: 'mixer-sheet-feedback' }, [mixerFeedback, el('span', {}, ['交互轻响'])]),
    ]),
  ]);
  const paletteTitle = el('strong', { class: 'palette-title' }, [t('palette.title')]);
  const paletteClose = el('button', { type: 'button', class: 'palette-close', 'aria-label': t('common.close') }, ['×']);
  const paletteInput = el('input', { class: 'palette-search', type: 'search', autocomplete: 'off', spellcheck: false, placeholder: t('palette.search'), 'aria-label': t('palette.search') });
  const paletteTabs = el('div', { class: 'palette-tabs', role: 'tablist', 'aria-label': t('palette.title') });
  const paletteList = el('div', { class: 'palette-list', role: 'listbox', 'aria-label': t('palette.title') });
  const paletteStatus = el('p', { class: 'palette-status', role: 'status', 'aria-live': 'polite' });
  const paletteTabButtons: { tab: 'clipboard' | 'files' | 'actions'; button: HTMLButtonElement }[] = [];
  for (const tab of ['clipboard', 'files', 'actions'] as const) {
    const button = el('button', { type: 'button', class: 'palette-tab', role: 'tab', 'data-tab': tab });
    button.addEventListener('click', () => openPalette(tab));
    paletteTabButtons.push({ tab, button });
    paletteTabs.append(button);
  }
  const paletteSheet = el('section', { class: 'palette-sheet', 'aria-label': t('palette.title'), role: 'dialog' }, [
    el('div', { class: 'palette-head' }, [paletteTitle, paletteClose]),
    paletteTabs,
    paletteInput,
    paletteList,
    paletteStatus,
  ]);
  root.append(el('main', { class: 'tide-root', 'data-mode': 'float', 'data-view': variant, 'data-focus': 'off', 'data-palette': 'off', 'data-mixer': 'off' }, [scene, drawer, focusSheet, paletteSheet, mixerSheet, tip, metricsPanel]), contextMenu);
  const shell = root.querySelector<HTMLElement>('.tide-root')!;
  let selectedPondFish: ReturnType<Pond['focusNearest']> | null = null;
  // Pointer presence (10 Hz sample, 120 ms speed EMA). Logical coordinates only; never stored or sent.
  const pointer: PointerPresence = { x: 0, y: 0, speed: 0, inside: false, holdSeconds: 0, movedLx: 0, state: 'rest' };
  let pointerSampleAt = 0, pointerSampleX = 0, pointerSampleY = 0;
  const clearPointerPresence = (): void => {
    if (!pointer.inside && pointer.state === 'rest') return;
    pointer.inside = false; pointer.speed = 0; pointer.state = 'rest'; pointer.holdSeconds = 0; pointer.movedLx = 0;
    pointerSampleAt = 0; pond.setPointer(null);
  };
  const samplePointer = (p: { x: number; y: number }, inside: boolean, now: number): void => {
    if (!inside) { clearPointerPresence(); return; }
    if (pointerSampleAt === 0) {
      pointerSampleAt = now; pointerSampleX = p.x; pointerSampleY = p.y;
      pointer.x = p.x; pointer.y = p.y; pointer.speed = 0; pointer.state = 'rest'; pointer.inside = true;
      pond.setPointer(pointer);
      if (pendingReunion) fireReunion();
      return;
    }
    if (now - pointerSampleAt < 100) return;
    const dt = Math.max(0.02, Math.min(0.5, (now - pointerSampleAt) / 1000));
    const inst = Math.hypot(p.x - pointerSampleX, p.y - pointerSampleY) / dt;
    pointer.speed += (inst - pointer.speed) * Math.min(1, dt / 0.12);
    pointer.x = p.x; pointer.y = p.y; pointer.state = pointerBand(pointer.speed); pointer.inside = true;
    pointerSampleAt = now; pointerSampleX = p.x; pointerSampleY = p.y;
    pond.setPointer(pointer);
  };

  let snapshot: Snapshot = { ...bridge.MOCK_SNAPSHOT }; let selectedFish: string | null = null;
  let settings: Settings = { ...bridge.defaultSettings }; let environment: Environment = { weather: null, hint: null, updatedAt: '' };
  let weatherState: WeatherState = { ...EMPTY_WEATHER_STATE };
  let weatherView = weatherBand(null);
  const applyWeatherState = (next: WeatherState): void => {
    const previous = weatherView;
    weatherState = next;
    weatherView = weatherBand(next);
    const known = weatherView.fresh && weatherView.kind !== 'unknown';
    if (known && previous.fresh && previous.kind !== 'unknown' && previous.kind !== weatherView.kind
      && mode === 'float' && !document.hidden && !reduced()) pond.beginWeatherTransition();
    environment = {
      weather: known ? weatherView.kind : null,
      hint: next.place ? next.place.name : environment.hint,
      updatedAt: next.fetchedAtSecs ? new Date(next.fetchedAtSecs * 1000).toISOString() : environment.updatedAt,
    };
  };
  const refreshWeatherIfStale = (): void => {
    const place = weatherState.place;
    if (!place || !settings.autoWeather || mode !== 'float' || document.hidden) return;
    if (Date.now() - weatherState.fetchedAtSecs * 1000 < 45 * 60000) return;
    void bridge.weatherSetPlace(place).then(applyWeatherState).catch(() => {});
  };
  // First run with no saved place: one coarse IP lookup (desktop only, can be turned off in settings).
  const autoLocateIfNeeded = (state: WeatherState): void => {
    if (!needsIpLocate(state.place, settings.autoLocateIp, bridge.isTauri())) return;
    void bridge.weatherLocateIp().then(place => bridge.weatherSetPlace(place)).then(applyWeatherState).catch(() => {});
  };
  let mode: Mode = 'float'; let shelf: ShelvedFile[] = []; let hintSmall: number | null = null, noticeTimer = 0;
  let conchStatus: ConchStatus = bridge.mockConchStatus();
  let conchBusy = false;
  let conchPreview: HTMLElement | null = null;
  let conchController: Awaited<ReturnType<typeof mountConch>> | null = null;
  // ---- Conch entry: one-shot ripple, quiet discovery hint, non-colour status text ----
  const CONCH_HINT_KEY = 'lantern-tide-conch-hint';
  const DAY_MS = 86_400_000;
  const readConchHint = (): { nextAt: number; count: number; dismissed: boolean } => {
    try {
      const parsed = JSON.parse(localStorage.getItem(CONCH_HINT_KEY) ?? 'null') as { nextAt?: unknown; count?: unknown; dismissed?: unknown } | null;
      return { nextAt: Number(parsed?.nextAt) || 0, count: Number(parsed?.count) || 0, dismissed: parsed?.dismissed === true };
    } catch { return { nextAt: 0, count: 0, dismissed: false }; }
  };
  const writeConchHint = (memo: { nextAt: number; count: number; dismissed?: boolean }): void => {
    try { localStorage.setItem(CONCH_HINT_KEY, JSON.stringify(memo)); } catch { /* storage can be unavailable */ }
  };
  let conchHintTimer = 0;
  const hideConchHint = (): void => {
    window.clearTimeout(conchHintTimer);
    conchHint.classList.remove('show');
    conchHint.hidden = true;
  };
  const dismissConchHint = (reason: 'closed' | 'opened' | 'seen'): void => {
    if (conchHint.hidden) return;
    const memo = readConchHint();
    if (reason === 'closed') {
      // The close control promises a permanent dismissal; auto-dismiss and open use cooldowns.
      writeConchHint({ count: memo.count, nextAt: 0, dismissed: true });
    } else if (reason === 'opened') {
      writeConchHint({ count: memo.count, nextAt: Date.now() + 14 * DAY_MS });
    } else {
      writeConchHint({ count: memo.count, nextAt: Date.now() + 3 * DAY_MS });
    }
    hideConchHint();
  };
  const renderConchEntry = (): void => {
    const busy = conchBusy;
    const state = busy ? 'busy' : conchStatus.state;
    const label = state === 'busy' ? t('conch.status.busy')
      : state === 'connected' ? t('conch.status.connected')
      : state === 'needs-check' ? t('conch.status.needsCheck')
      : t('conch.status.unconfigured');
    conchStatusChip.dataset['state'] = state;
    conchStatusText.textContent = label;
    conchButton.dataset['state'] = state;
    conchButton.setAttribute('aria-label', `${CONCH.tip} · ${label}`);
    conchButton.dataset['tip'] = `${CONCH.tip} · ${label}`;
    const hintText = conchHint.querySelector<HTMLElement>('.conch-hint-text');
    if (hintText) hintText.textContent = t('conch.ask');
    conchHintClose.setAttribute('aria-label', t('conch.hintClose'));
    conchHintClose.title = t('conch.hintClose');
    conchToolButton.setAttribute('aria-label', t('conch.open'));
    conchToolButton.dataset['tip'] = `${t('conch.open')} · ${t('conch.openTip')}`;
    conchToolButton.setAttribute('aria-keyshortcuts', 'G');
  };
  const maybeShowConchHint = (): void => {
    if (conchHintTimer && !conchHint.hidden) return;
    if (isClient || mode !== 'float' || document.hidden || !conchObject?.enabled || conchBusy) return;
    if (!conchHint.hidden || !fishWhisper.hidden || !clipQuick.hidden) return;
    if (focusSheetOpen || paletteOpen || mixerOpen || banner.classList.contains('show')) return;
    if (shell.dataset['gate'] === 'on' || shell.dataset['gate-ready'] === 'on') return;
    const memo = readConchHint();
    if (memo.dismissed || Date.now() < memo.nextAt) return;
    conchHint.hidden = false;
    requestAnimationFrame(() => { if (!conchHint.hidden) conchHint.classList.add('show'); });
    window.clearTimeout(conchHintTimer);
    conchHintTimer = window.setTimeout(() => dismissConchHint('seen'), 9000);
  };
  const pulseConch = (): void => {
    conchRipple.classList.remove('pulse');
    void conchRipple.offsetWidth;
    conchRipple.classList.add('pulse');
  };
  renderConchEntry();
  conchHintClose.addEventListener('click', () => dismissConchHint('closed'));
  const openConch = async (): Promise<void> => {
    pulseConch();
    if (!clipQuick.hidden) hideClipQuick();
    if (!conchHint.hidden) dismissConchHint('opened');
    if (bridge.isTauri()) {
      try { await bridge.openConchWindow(); }
      catch (e) { notify(`暂时打不开海螺窗：${String(e)}`); }
      return;
    }
    // Browser preview: a clearly labelled demo frame, no real key or direct API calls.
    if (!conchPreview) {
      conchPreview = el('div', { class: 'conch-preview-host' });
      document.body.append(conchPreview);
      conchController = await mountConch(conchPreview, { preview: true });
      window.dispatchEvent(new CustomEvent('lantern-conch-status', { detail: conchStatus }));
    } else {
      conchController?.focusInput();
      window.dispatchEvent(new CustomEvent('lantern-conch-focus'));
    }
  };
  conchButton.addEventListener('click', () => void openConch());
  conchToolButton.addEventListener('click', () => void openConch());
  window.addEventListener('lantern-conch-closed', () => { conchPreview = null; conchController = null; conchBusy = false; renderConchEntry(); });
  // Feeding cooldown: one pinch at a time, so the fish can finish their flurry before the next.
  const FEED_COOLDOWN_MS = 3000; let feedReadyAt = 0, feedTimer = 0;
  // The native window is sized to match this number; the shell only carries it for
  // CSS so the painted box and the window stay the same size.
  let petScale = bridge.TANK_SCALE_DEFAULT;
  // Which residents swim here (single fish or a school, single/mixed species, optional guardian dragon); settings can change them live without reloading.
  let residents: ResidentSelection = clampResidentSelection(settings.tankResidents);
  // Native macOS drag interception follows the actual DOM boxes. Buttons near
  // the toolbar are never guessed from hard-coded window coordinates.
  let dragRegionFrame = 0;
  let lastDragRegions = '';
  const dragRect = (node: HTMLElement): bridge.TankDragRegion | null => {
    const rect = node.getBoundingClientRect();
    const x = Math.max(0, rect.left), y = Math.max(0, rect.top);
    const right = Math.min(window.innerWidth, rect.right), bottom = Math.min(window.innerHeight, rect.bottom);
    if (!Number.isFinite(rect.left) || right - x <= 0 || bottom - y <= 0) return null;
    return { x, y, width: right - x, height: bottom - y };
  };
  const syncDragRegions = (): void => {
    dragRegionFrame = 0;
    const regions: bridge.TankDragRegion[] = [];
    if (mode !== 'shelved') {
      if (!topControls.inert) { const grip = dragRect(dragHandle); if (grip) regions.push(grip); }
      if (shell.dataset['size'] === 'full') { const plate = dragRect(brand); if (plate) regions.push(plate); }
    }
    const key = JSON.stringify(regions);
    if (key === lastDragRegions) return;
    lastDragRegions = key;
    void bridge.setTankDragRegions(regions).catch(e => bridge.reportUiIssue('settings', e));
  };
  const queueDragRegionSync = (): void => {
    if (!dragRegionFrame) dragRegionFrame = requestAnimationFrame(syncDragRegions);
  };
  let dragObserver: ResizeObserver | undefined;
  if (typeof ResizeObserver !== 'undefined') {
    dragObserver = new ResizeObserver(queueDragRegionSync);
    dragObserver.observe(dragHandle); dragObserver.observe(brand);
  }
  window.addEventListener('resize', queueDragRegionSync);
  void document.fonts.ready.then(queueDragRegionSync);
  // The outer native window stays at the user's preset; the inner tray is clipped
  // to its 0.5× footprint. Do not emit a persisted tank-scale event for the tray.
  // The standalone client window scales the 320×280 logical canvas by an integer
  // factor so every pixel stays razor sharp when the window is resized.
  const applyClientZoom = (): void => {
    const zoom = Math.max(1, Math.floor(Math.min(window.innerWidth / LOGICAL_W, window.innerHeight / LOGICAL_H)));
    shell.style.setProperty('--client-zoom', String(zoom));
    shell.dataset['size'] = 'client';
  };
  const applyScale = (): void => {
    if (isClient) { applyClientZoom(); return; }
    const next = viewScale(mode, bridge.clampTankScale(petScale), bridge.SHELF_SCALE);
    shell.style.setProperty('--tank-scale', String(next));
    shell.dataset['size'] = mode === 'shelved' || next < 1 ? 'pet' : 'full';
    positionConchButton();
    if (!clipQuick.hidden) placeClipQuick();
    queueDragRegionSync();
  };
  const syncScale = (_resize: boolean): void => applyScale();
  syncScale(false);
  if (isClient) window.addEventListener('resize', () => { applyClientZoom(); nextFrame(); });
  let railCollapsed = false;
  const applyRail = (collapsed: boolean): void => {
    railCollapsed = collapsed;
    shell.dataset['rail'] = collapsed ? 'collapsed' : 'open';
    const label = collapsed ? '展开工具栏' : '收起工具栏';
    railToggle.querySelector('.rail-toggle-label')!.textContent = collapsed ? '展开工具' : '收起工具';
    railToggle.querySelector('.rail-toggle-icon')!.innerHTML = ICON(collapsed ? 'expand' : 'collapse');
    railToggle.setAttribute('aria-label', label);
    railToggle.dataset['tip'] = label;
    railToggle.title = label;
    railToggle.setAttribute('aria-pressed', String(collapsed));
  };
  applyRail(isClient ? false : settings.railCollapsed);
  const toggleRail = (): void => {
    const next = !railCollapsed;
    applyRail(next);
    if (!isClient) { settings = { ...settings, railCollapsed: next }; void bridge.saveSettings(settings); }
    notify(next ? '工具栏已收起，点小箭头展开。' : '工具栏已展开。');
  };
  railToggle.addEventListener('click', toggleRail);
  const setTopBarState = (state: 'hidden' | 'peek' | 'shown'): void => {
    shell.dataset['topbar'] = state;
    const available = state !== 'hidden';
    topControls.inert = !available;
    topControls.setAttribute('aria-hidden', String(!available));
    queueDragRegionSync();
  };
  const applyTopBar = (hidden: boolean): void => { topBarHidden = hidden; setTopBarState(hidden ? 'hidden' : 'shown'); };
  /** Hidden toolbars come back while the pointer is in the top-right corner and leave again 1.2 s after it moves away. */
  const peekTopBar = (p: { x: number; y: number } | null): void => {
    if (!topBarHidden) return;
    if (p && p.x >= 212 && p.y <= 56) { window.clearTimeout(peekTimer); setTopBarState('peek'); return; }
    if (shell.dataset['topbar'] !== 'peek') return;
    window.clearTimeout(peekTimer); peekTimer = window.setTimeout(() => { if (topBarHidden) setTopBarState('hidden'); }, 1200);
  };
  // Touch and keyboard users can bring the toolbar back from the visible corner tab.
  topbarReveal.addEventListener('click', () => {
    if (!topBarHidden) return;
    window.clearTimeout(peekTimer);
    setTopBarState('peek');
    if (document.activeElement === topbarReveal) railToggle.focus({ preventScroll: true });
    peekTimer = window.setTimeout(() => { if (topBarHidden) setTopBarState('hidden'); }, 3200);
  });
  hideTopBar.addEventListener('click', () => {
    applyTopBar(true);
    settings = { ...settings, topBarHidden: true };
    void bridge.saveSettings(settings);
    notify('右上角工具栏已隐藏；点右上角眼睛，或把鼠标移到附近即可再显示。');
  });
  let selected = new Set<number>();
  let paletteOpen = false;
  let paletteTab: 'clipboard' | 'files' | 'actions' = 'clipboard';
  let paletteSelection = 0;
  let paletteClipboard: ClipboardEntry[] = [];
  let mixerOpen = false;
  let dailyFishState: DailyFishState = createDailyFishState();
  let dailyFishToken = 0;
  let dailyFishTimer = 0;
  let dailyFishModelTimer = 0;
  let dailyFishDrops: { day: string; count: number } = { day: '', count: 0 };
  const pond = new Pond(); const audio = new PondAudio();
  audio.set({ enabled: false, mix: settings.soundMix });
  // The koi's progress and the dragon's lock (SQLite), the companion counters, and this session's open time.
  let koi: KoiState = { seconds: 0, unlocked: false };
  let echo: EchoState = defaultEchoState();
  let echoSaveChain: Promise<void> = Promise.resolve();
  let focusSheetOpen = false;
  let companion: CompanionState = { firstLaunchAt: '', runSeconds: 0, openDays: 0, todaySeconds: 0, lastOpenDay: '' };
  let codex: CodexState | null = null;
  let codexPendingSeconds = 0;
  let codexFlushBusy = false;
  let sessionSeconds = 0, gateDrop = 0, gateAnimClock = 0, ticks = 0, lastTick = performance.now();
  let topBarHidden = false, peekTimer = 0, bannerTimer = 0;
  let goldenDrop = false, goldenSpawned = false;
  let habitat: HabitatState = createHabitatState(Date.now());
  const quoteDirector = new HardwareQuoteDirector(Date.now());
  let hardwareLine = '', lastStateKey = '', nextHeatSoundAt = 0;
  const ctx = canvas.getContext('2d', { alpha: true })!; if (!ctx) throw new Error('Canvas 2D 不可用');
  let raf = 0; let lastFrame = 0; let nightMix = 0;
  // One clock read per frame: stepFrame and draw share the same time state.
  let frameClock: TimeState = timeStateAt(new Date());
  let lastPeriod: DayPeriod = 'day';
  // Reunion after a long absence: armed on return, fired once on pointer entry or 1 s after focus.
  let pendingReunion = false, reunionTimer = 0, lastVisibleAt = Date.now();
  const focusFmt = (seconds: number): string => `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(Math.max(0, seconds % 60)).padStart(2, '0')}`;
  const safeSaveEcho = (): void => {
    const snapshot = echo;
    echoSaveChain = echoSaveChain.catch(() => {}).then(() => bridge.saveEchoState(snapshot)).catch(e => bridge.reportUiIssue('settings', e));
  };
  let fedSavedAt = 0;
  // Tank rapport: one point for the first feed / greeting / spot invite of each local day (max +3 a day, never drops).
  const gainRapport = (flag: 1 | 2 | 4): void => {
    if (settings.rapportBehavior === false) return;
    const day = localDay(new Date());
    const next = gainRapportState({ value: echo.rapport, day: echo.rapportDay, mask: echo.rapportMask }, flag, day);
    if (next.value === echo.rapport && next.day === echo.rapportDay && next.mask === echo.rapportMask) return;
    echo = { ...echo, rapport: next.value, rapportDay: next.day, rapportMask: next.mask };
    safeSaveEcho();
  };
  const flushFedAge = (): void => {
    const whole = Math.floor(pond.fedAge());
    if (whole === echo.fedAgeSeconds) return;
    echo = { ...echo, fedAgeSeconds: whole };
    safeSaveEcho();
  };
  const setFocusStatus = (message: string): void => { focusStatus.textContent = message; };
  // The loft band only shows visiting fish, so the native window lets clicks fall through it whenever no
  // modal sheet covers the window. Keep the host in sync with the real sheet state.
  let loftPassSent: boolean | null = null;
  const syncLoftPass = (): void => {
    const armed = !isClient && !focusSheetOpen && !paletteOpen && !mixerOpen;
    if (armed === loftPassSent) return;
    loftPassSent = armed;
    void bridge.setLoftPassthrough(armed).catch(() => {});
  };
  const renderFocus = (): void => {
    const remaining = focusRemaining(echo);
    const status = echo.focus.status;
    focusTime.textContent = focusFmt(remaining);
    focusTime.setAttribute('datetime', `PT${remaining}S`);
    focusTitle.textContent = t('focus.title');
    focusSub.textContent = t('focus.subtitle');
    focusStatus.setAttribute('aria-live', 'polite');
    focusPrimary.textContent = status === 'running' ? t('focus.pause') : status === 'paused' ? t('focus.resume') : t('focus.start');
    focusCancel.hidden = status === 'idle';
    focusGlowLabel.textContent = `${t('focus.tideGlow')} ${echo.tideGlow}% · ${echo.goldScale ? t('focus.goldScale') : ''}`.replace(' · ', echo.goldScale ? ' · ' : '');
    focusGlowBar.setAttribute('aria-valuenow', String(echo.tideGlow));
    focusGlowFill.style.transform = `scaleX(${Math.max(0, Math.min(1, echo.tideGlow / 100))})`;
    focusClose.setAttribute('aria-label', t('focus.close'));
    focusDurations.setAttribute('aria-label', t('focus.duration'));
    for (const item of focusDurationInputs) {
      item.input.disabled = status !== 'idle';
      item.input.checked = echo.focus.durationMinutes === item.minutes;
      item.label.textContent = `${item.minutes} min`;
    }
    renderClockFocus();
    shell.dataset['focus'] = focusSheetOpen ? 'on' : 'off';
    syncLoftPass();
  };
  /**
   * The compact top-corner clock doubles as the focus status: while a session runs or pauses it
   * adds a text label (never colour alone) plus a thin progress bar under the time.
   */
  const renderClockFocus = (): void => {
    const status = echo.focus.status;
    const remaining = focusRemaining(echo);
    const total = Math.max(1, echo.focus.durationMinutes * 60);
    const ratio = status === 'idle' ? 0 : Math.max(0, Math.min(1, remaining / total));
    clockFace.dataset['focus'] = status;
    clockFace.classList.toggle('on', status === 'running');
    clockFace.dataset['tip'] = status === 'idle' ? `${t('focus.title')} · ${echo.focus.durationMinutes} min` : `${t('focus.title')} · ${focusFmt(remaining)}`;
    clockFace.setAttribute('aria-label', status === 'idle' ? t('clock.ariaIdle') : `${t('focus.title')} · ${focusFmt(remaining)}`);
    clockFocus.hidden = status === 'idle';
    clockProgress.hidden = status === 'idle';
    clockFocusText.textContent = status === 'running' ? t('clock.focusRunning', { time: focusFmt(remaining) }) : status === 'paused' ? t('clock.focusPaused', { time: focusFmt(remaining) }) : '';
    clockProgressFill.style.transform = `scaleX(${Math.round(ratio * 1000) / 1000})`;
    clockPlate.dataset['focus'] = status;
  };
  const openFocus = (): void => { focusSheetOpen = true; renderFocus(); window.setTimeout(() => focusPrimary.focus({ preventScroll: true }), 0); };
  const closeFocus = (): void => { focusSheetOpen = false; renderFocus(); clockFace.focus({ preventScroll: true }); };
  const applyFocus = (next: EchoState): void => { echo = next; renderFocus(); shell.dataset['tideGlow'] = String(echo.tideGlow); shell.dataset['goldScale'] = String(echo.goldScale); };
  const updateFocusAction = (action: 'primary' | 'cancel'): void => {
    const status = echo.focus.status;
    if (action === 'primary') {
      if (status === 'idle') { applyFocus(startFocus(echo, echo.focus.durationMinutes)); setFocusStatus(t('focus.started')); }
      else if (status === 'running') { applyFocus(pauseFocus(echo)); setFocusStatus(t('focus.paused')); }
      else { applyFocus(resumeFocus(echo)); setFocusStatus(t('focus.resumed')); }
    } else if (status !== 'idle') {
      applyFocus(cancelFocus(echo)); setFocusStatus(t('focus.cancelled'));
    }
    safeSaveEcho();
  };
  focusPrimary.addEventListener('click', () => updateFocusAction('primary'));
  focusCancel.addEventListener('click', () => updateFocusAction('cancel'));
  focusClose.addEventListener('click', closeFocus);
  clockFace.addEventListener('click', () => { if (focusSheetOpen) closeFocus(); else openFocus(); });
  for (const item of focusDurationInputs) item.input.addEventListener('change', () => {
    if (!item.input.checked || echo.focus.status !== 'idle') return;
    applyFocus({ ...echo, focus: { ...echo.focus, durationMinutes: item.minutes, remainingSeconds: item.minutes * 60 } });
    safeSaveEcho();
  });
  void bridge.getEchoState().then(initial => {
    pond.setFedAge(initial.fedAgeSeconds);
    pond.setRapport(settings.rapportBehavior === false ? 0 : initial.rapport);
    // Preview/test-only ?fedAgeDemo=<seconds>: seeds the feeding clock and shows the look-up / gather promptly.
    const fedDemo = new URLSearchParams(location.search).get('fedAgeDemo');
    if (fedDemo != null && !bridge.isTauri()) {
      const seconds = Number(fedDemo);
      if (Number.isFinite(seconds) && seconds >= 0) { pond.setFedAge(seconds); pond.scheduleFeedingPreview(); }
    }
    applyFocus(initial); renderFocus(); window.setTimeout(() => maybeDropGolden(), 0);
  }).catch(e => bridge.reportUiIssue('settings', e));
  renderFocus();
  onLocaleChange(() => {
    renderFocus(); renderConchEntry();
    cpuCell.node.querySelector('.metric-label')!.textContent = t('metrics.cpu');
    gpuCell.node.querySelector('.metric-label')!.textContent = t('metrics.gpu');
    memoryCell.node.querySelector('.metric-label')!.textContent = t('metrics.memory');
    netCell.querySelector('.metric-label')!.textContent = t('metrics.network');
  });
  const applyReducedMotion = (): void => {
    shell.dataset['reduced'] = settings.reducedMotion || matchMedia('(prefers-reduced-motion: reduce)').matches ? 'on' : 'off';
  };
  const reduced = () => settings.reducedMotion || matchMedia('(prefers-reduced-motion: reduce)').matches;
  try {
    const motionQuery = matchMedia('(prefers-reduced-motion: reduce)');
    const onMotionChange = (): void => { applyReducedMotion(); if (mode === 'float') nextFrame(); };
    if (typeof motionQuery.addEventListener === 'function') motionQuery.addEventListener('change', onMotionChange);
  } catch { /* matchMedia events are optional */ }
  const clock = () => new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false });
  let clockStamp = '';
  const syncClock = (now: Date): void => {
    const pad = (value: number) => String(value).padStart(2, '0');
    const time = `${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`;
    const date = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
    const stamp = `${date}T${time}`;
    if (stamp === clockStamp) return;
    clockStamp = stamp;
    clockTime.textContent = time;
    clockTime.dateTime = stamp;
    clockDate.textContent = date;
    clockPlate.setAttribute('aria-label', `当前时间 ${time}，${date}`);
  };

  const applyClockVisibility = (): void => {
    shell.dataset['clock'] = settings.showClock ? 'shown' : 'hidden';
    clockFace.setAttribute('aria-hidden', String(!settings.showClock));
    clockFace.style.pointerEvents = settings.showClock ? 'auto' : 'none';
  };
  const pctText = (value: number | null): string => value !== null && Number.isFinite(value)
    ? `${Math.round(Math.min(100, Math.max(0, value)))}%` : '—';
  const rateText = (value: number | null): string => {
    if (value === null || !Number.isFinite(value) || value < 0) return '—';
    if (value < 1024) return `${Math.round(value)} B/s`;
    if (value < 1048576) return `${(value / 1024).toFixed(0)} KB/s`;
    return `${(value / 1048576).toFixed(1)} MB/s`;
  };
  const syncMetrics = (s: Snapshot): void => {
    for (const [cell, value] of [[cpuCell, s.cpuPercent], [gpuCell, s.gpuPercent], [memoryCell, s.memoryPercent]] as const) {
      cell.val.textContent = pctText(value);
      cell.node.dataset['level'] = value === null ? 'none' : value >= 85 ? 'high' : value >= 65 ? 'mid' : 'low';
    }
    netDownValue.textContent = rateText(s.networkDownBps);
    netUpValue.textContent = rateText(s.networkUpBps);
  };
  const viewHabitat = (): HabitatState => settings.hardwareMapping ? habitat : calmHabitat(habitat);
  const updateHeader = (): void => {
    const t = tide(snapshot);
    const visual = viewHabitat();
    const status = habitatStatus(visual, snapshot);
    stateLine.textContent = settings.showClock ? `${status.label} · ${clock()}` : status.label;
    const lines = status.lines.length ? status.lines : ['潮汐平稳 · 所有已接入维度正常'];
    stateDetail.replaceChildren(...lines.map(line => el('span', {}, [line])));
    // Screen-reader label changes once per stage transition, not on every live percentage tick.
    const stageKey = [visual.flow.stage, visual.pressure.stage, visual.heat.stage, visual.tide.stage, visual.storage.stage].join('|');
    if (stageKey !== lastStateKey) { lastStateKey = stageKey; statePlate.setAttribute('aria-label', status.ariaLabel); }
    description.textContent = [hardwareLine || t.notice, selectedFish, hintSmall !== null ? `${hintSmall}s 没有挪动鼠标了。` : ''].filter(Boolean).join(' ');
    document.body.dataset['stress'] = t.stress;
    document.body.dataset['habitat'] = status.primary ?? 'calm';
    document.body.dataset['flow'] = visual.flow.stage;
    document.body.dataset['pressure'] = visual.pressure.stage;
    document.body.dataset['heat'] = visual.heat.stage;
    document.body.dataset['tide'] = visual.tide.stage;
    document.body.dataset['storage'] = visual.storage.stage;
    applyClockVisibility();
    syncMetrics(snapshot);
    syncClock(new Date());
  };
  const applyHabitat = (sample: boolean): void => {
    const now = Date.now();
    const transition = evolveHabitat({ snapshot, previous: habitat, now, reducedMotion: reduced(), sample });
    habitat = transition.state;
    if (sample && settings.hardwareMapping) {
      const notice = quoteDirector.observe(transition, snapshot, now);
      if ((notice.quote || notice.precise) && mode === 'float') {
        if (notice.quote) hardwareLine = notice.quote.text;
        notify([notice.precise, notice.quote?.text].filter(Boolean).join('\n'));
      }
    }
    updateHeader();
  };
  const draw = (time: number) => {
    const now = new Date();
    syncClock(now);
    nightMix = frameClock.nightMix;
    const focusRatio = echo.focus.status === 'running'
      ? 1 - focusRemaining(echo) / Math.max(1, echo.focus.durationMinutes * 60) : null;
    const lanternLevel = settings.nightLamp ? lampForFocus(frameClock.nightLight, focusRatio, pond.lanternBoostRemaining()) : 0;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    // World y=0 is the water surface line at the top of the tank; the 40 logical rows above it
    // (negative y) are the transparent band where residents may swim up.
    ctx.setTransform(RENDER_SCALE, 0, 0, RENDER_SCALE, 0, LOFT_LOGICAL * RENDER_SCALE);
    ctx.imageSmoothingEnabled = false;
    const lifted = String(pond.fish.filter(fish => !!fish.lift && fish.y < 0).length);
    if (shell.dataset['lift'] !== lifted) shell.dataset['lift'] = lifted;
    // The Dragon Gate is the farthest layer: it descends only when the koi is
    // qualified and the dragon slot is free, then stays up through the landing.
    const gate = pond.gateVisible() || (goldenDrop && !pond.ceremony());
    const gateGoal = gate ? 1 : 0;
    const gateDt = gateAnimClock > 0 ? Math.min(.1, Math.max(0, time - gateAnimClock)) : 0;
    gateAnimClock = time;
    if (reduced()) gateDrop = gateGoal;
    else {
      const duration = gate ? 1.5 : .75;
      const step = gateDt / duration;
      gateDrop = gateDrop < gateGoal ? Math.min(gateGoal, gateDrop + step) : Math.max(gateGoal, gateDrop - step);
    }
    const easedDrop = gate ? 1 - Math.pow(1 - gateDrop, 3) : gateDrop * gateDrop * (3 - 2 * gateDrop);
    // The clock only comes back once the gate has fully left the top of the tank.
    const shown = gateDrop > .001 ? 'on' : 'off';
    if (shell.dataset['gate'] !== shown) shell.dataset['gate'] = shown;
    const promptShown = pond.gateReady() && !pond.ceremony() && gateDrop <= .001 ? 'on' : 'off';
    if (shell.dataset['gateReady'] !== promptShown) shell.dataset['gateReady'] = promptShown;
    if (goldenDrop && !goldenSpawned && gateDrop > .55 && !pond.ceremony()) {
      goldenSpawned = pond.feedGolden();
      if (goldenSpawned) { echo = consumeGoldenFeed(echo); safeSaveEcho(); }
    }
    paintDragonGate(ctx, time, { drop: easedDrop, lit: gate ? 1 : 0, golden: goldenDrop });
    const visual = viewHabitat();
    // Draw order: static reef → water behind the residents → the dragon's far side → pillars →
    // residents tucked behind scenery → swaying plants & clam → conch → free swimmers, food,
    // bubbles → night tint → water front (warmth/haze/steam/pops) → weather & night lights.
    if (settings.showWater) paintWater(ctx, time, nightMix, reduced());
    paintReefBase(ctx);
    if (settings.showWater) paintWaterBack(ctx, time, visual, { reduced: reduced(), night: nightMix });
    if (sceneryDesign) {
      paintSceneryTheme(ctx, sceneryDesign);
      paintSceneryProps(ctx, sceneryDesign, time, 'back');
      paintSceneryObjects(ctx, sceneryDesign, time, 'back');
    }
    pond.paintDragonBack(ctx);
    paintPillars(ctx, activePillars, pond.pillarPresence(), time, reduced());
    pond.paintTucked(ctx);
    paintReefMotion(ctx, time, {
      tempo: tide(snapshot).stress, reduced: reduced(), night: nightMix, rustle: pond.rustle,
      flow: visual.flow, pressure: visual.pressure, heat: visual.heat, tide: visual.tide, storage: visual.storage,
      kelpHidden: !!pond.spotOccupant('kelp'), kelpPeek: pond.peekAt('kelp'),
      coralPerched: !!pond.spotOccupant('coral'),       caveHidden: !!pond.spotOccupant('cave'),
    });
    // Night lamp body sits in the water in front of the reef, behind the free swimmers.
    paintLanternBody(ctx, lanternLevel, time, reduced());
    // Original golden conch on the foreground sand; its mouth glints only when configured.
    const connected = conchStatus.state === 'connected';
    if (conchObject?.enabled) paintConch(ctx, {
      frame: reduced() ? 0 : Math.floor(time * 0.45) % 2,
      glow: !connected ? 'off' : conchBusy ? 'steady' : 'blink',
      lit: reduced() || Math.floor(time) % 5 === 0,
      x: conchObject.x, y: conchObject.y,
    });
    pond.paint(ctx);
    if (sceneryDesign) {
      paintSceneryObjects(ctx, sceneryDesign, time, 'front');
      paintSceneryProps(ctx, sceneryDesign, time, 'front');
    }
    paintPillarLightning(ctx, activePillars, time, pond.pillarCoiled(), reduced());
    if (nightMix > .02) {
      ctx.save(); ctx.globalCompositeOperation = 'source-atop';
      ctx.fillStyle = `rgba(24,30,92,${Math.round(nightMix * .40 * 100) / 100})`;
      ctx.fillRect(0, 0, LOGICAL_W, LOGICAL_H); ctx.restore();
    }
    if (settings.showWater) paintWaterFront(ctx, time, visual, { reduced: reduced(), night: nightMix, pops: pond.pops });
    paintLanternGlow(ctx, lanternLevel, time, reduced());
    paintWeather(ctx, weatherView.kind === 'unknown' ? '' : weatherView.kind, time, nightMix);
    paintNightLights(ctx, time, nightMix, visual.tide.level);
    pixiAtmosphere?.render(time, nightMix, reduced(), settings.showWater);
  };
  const maybeHeatSound = (nowMs: number): void => {
    if (!settings.sound || mode !== 'float' || document.hidden) return;
    const stage = viewHabitat().heat.stage;
    if (stage !== 'hot' && stage !== 'boiling') return;
    const seconds = nowMs / 1000;
    if (seconds < nextHeatSoundAt) return;
    audio.bubblePop(stage === 'boiling' ? .32 : .5);
    nextHeatSoundAt = seconds + (stage === 'boiling' ? .35 + Math.random() * .6 : 1.5 + Math.random() * 1.5);
  };
  const syncDayPeriod = (): void => {
    const period = frameClock.period;
    if (period === lastPeriod) return;
    lastPeriod = period;
    // Blend only when someone is actually watching: visible float window, no ceremony, no food, motion allowed.
    const canBlend = mode === 'float' && !document.hidden && !pond.ceremony() && pond.pellets.length === 0 && !reduced() && frameClock.transitionAt !== null;
    if (canBlend) pond.beginPhaseTransition(period); else pond.setPeriod(period);
  };
  const fireReunion = (): void => {
    if (!pendingReunion) return;
    pendingReunion = false; window.clearTimeout(reunionTimer);
    if (mode !== 'float' || document.hidden) return;
    if (pond.greetReturn() > 0) nextFrame();
  };
  const armReunion = (): void => {
    if (mode !== 'float' || document.hidden || pendingReunion) return;
    pendingReunion = true; window.clearTimeout(reunionTimer);
    reunionTimer = window.setTimeout(fireReunion, 1000);
  };
  const noteAway = (): void => { lastVisibleAt = Date.now(); };
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { noteAway(); flushFedAge(); }
    else {
      refreshWeatherIfStale();
      if (Date.now() - lastVisibleAt >= REUNION_GAP * 1000) armReunion();
    }
  });
  window.addEventListener('beforeunload', flushFedAge);
  window.addEventListener('pagehide', flushFedAge);
  window.addEventListener('blur', noteAway);
  window.addEventListener('focus', () => { if (Date.now() - lastVisibleAt >= REUNION_GAP * 1000) armReunion(); });
  const stepFrame = (nowMs: number): void => {
    const dt = lastFrame === 0 ? 0 : (nowMs - lastFrame) / 1000; lastFrame = nowMs;
    if (pointer.inside && pond.pellets.length > 0) clearPointerPresence();
    pond.setNightLamp(settings.nightLamp !== false);
    pond.setQuiet(settings.interactionIntensity === 'quiet');
    frameClock = timeStateAt(new Date());
    syncDayPeriod();
    pond.setFocusRunning(echo.focus.status === 'running');
    pond.setRapport(settings.rapportBehavior === false ? 0 : echo.rapport);
    pond.setWeather(weatherView.kind, weatherView.intensity, weatherView.isDay, frameClock.period === 'deepNight');
    if (nowMs - fedSavedAt >= 60000) { fedSavedAt = nowMs; flushFedAge(); }
    pond.step(dt, tide(snapshot).stress, nightClockOf(frameClock), reduced(), viewHabitat());
    draw(nowMs / 1000);
    drainPond();
    maybeHeatSound(nowMs);
  };
  const motion = (now: number) => {
    raf = 0; if (mode !== 'float' || document.hidden) return;
    stepFrame(now);
    // Keep the loop alive even on the first frame (dt === 0): otherwise the whole tank freezes
    // after one paint. Reduced-motion switches to a slow stepping timer instead of RAF so the
    // slower bubbles and warmth still read even when motion is damped.
    if (!reduced()) raf = requestAnimationFrame(motion);
    else if (!motionTick) motionTick = window.setInterval(() => {
      if (mode !== 'float' || document.hidden) return;
      // A few small substeps keep bubbles on real-time cadence while every creature stays at 0.30× pace.
      frameClock = timeStateAt(new Date());
      syncDayPeriod();
      for (let i = 0; i < 5; i++) pond.step(.09, tide(snapshot).stress, nightClockOf(frameClock), true, viewHabitat());
      const nowMs = performance.now();
      draw(nowMs / 1000); drainPond(); maybeHeatSound(nowMs);
    }, 500);
  };
  let motionTick = 0; const startDraw = () => { cancelAnimationFrame(raf); window.clearInterval(motionTick); motionTick = 0; raf = 0; lastFrame = 0; if (mode === 'float' && !document.hidden) raf = requestAnimationFrame(motion); };
  let drawerNoticeTimer = 0;
  const announceDrawer = (message: string): void => {
    drawerStatus.textContent = message;
    drawerStatus.classList.add('show');
    window.clearTimeout(drawerNoticeTimer);
    drawerNoticeTimer = window.setTimeout(() => drawerStatus.classList.remove('show'), 2600);
  };
  // The ascension banner has the stage to itself: no tip bar on top of it.
  const notify = (message: string) => {
    if (mode === 'shelved') { announceDrawer(message); return; }
    if (banner.classList.contains('show')) return;
    tip.textContent = message; tip.classList.add('show');
    window.clearTimeout(noticeTimer); noticeTimer = window.setTimeout(() => tip.classList.remove('show'), 3900);
  };
  let evolutionOverlay: HTMLElement | null = null, evolutionOverlayTimer = 0;
  const playEvolutionCinematic = (event: bridge.EvolutionCinematicEvent): void => {
    if (reduced()) { notify(`${event.name} 进化为${event.toName}（${event.index}/${event.total}）。`); return; }
    evolutionOverlay?.remove(); window.clearTimeout(evolutionOverlayTimer);
    const layer = el('div', { class: 'evolution-cinematic', role: 'status', 'aria-live': 'polite' });
    const bolt = el('span', { class: 'evo-bolt', 'aria-hidden': 'true' });
    bolt.innerHTML = '<svg viewBox="0 0 320 280" shape-rendering="crispEdges"><path d="M171 0 148 92 181 88 136 174 160 163 121 280" fill="none" stroke="#ffe6ab" stroke-width="5"/><path d="M171 0 148 92 181 88 136 174 160 163 121 280" fill="none" stroke="#ffffff" stroke-width="2"/><path d="M192 22 177 108 204 103 166 196" fill="none" stroke="#e9c47a" stroke-width="2"/></svg>';
    const flash = el('span', { class: 'evo-flash', 'aria-hidden': 'true' });
    const label = el('div', { class: 'evo-label' });
    label.append(el('strong', {}, [`${event.name} 进化！`]), el('span', {}, [`${event.fromName} → ${event.toName} · 第 ${event.index} / ${event.total} 位`]));
    const sparks = el('span', { class: 'evo-sparks', 'aria-hidden': 'true' });
    const colors = ['#ffe6ab', '#f07a86', '#8cd9d1', '#e9c47a', '#d6b4e6'];
    for (let i = 0; i < 24; i++) {
      const angle = (i / 24) * Math.PI * 2, distance = 48 + (i % 4) * 20;
      const spark = el('i'); spark.style.setProperty('--dx', `${Math.round(Math.cos(angle) * distance)}px`); spark.style.setProperty('--dy', `${Math.round(Math.sin(angle) * distance)}px`); spark.style.setProperty('--delay', `${(i % 6) * 45}ms`); spark.style.background = colors[i % colors.length]!; sparks.append(spark);
    }
    layer.append(flash, bolt, sparks, label); scene.append(layer); evolutionOverlay = layer;
    requestAnimationFrame(() => layer.classList.add('strike'));
    evolutionOverlayTimer = window.setTimeout(() => { layer.remove(); if (evolutionOverlay === layer) evolutionOverlay = null; }, 1750);
  };
  petStats.addEventListener('click', () => { void bridge.windowAction('openSettings').catch(e => notify(String(e))); });
  const nextFrame = () => { if (mode === 'float') startDraw(); };
  const maybeDropGolden = (): void => {
    if (!echo.pendingGoldenFeed || mode !== 'float' || document.hidden || pond.ceremony() || goldenDrop || pond.pellets.some(p => p.kind === 'golden')) return;
    if (reduced()) {
      echo = consumeGoldenFeed(echo); safeSaveEcho();
      goldenSpawned = pond.feedGolden(); goldenDrop = false;
      notify(t('focus.completed')); void audio.tone('soft'); nextFrame();
      return;
    }
    goldenDrop = true; goldenSpawned = false;
    notify(t('focus.completed')); void audio.tone('soft'); nextFrame();
  };
  // The inner-voice bubble belongs to one visible fish at a time: it sits just above (or below)
  // that fish, stays fully inside the visible tank and flips its tail toward the speaker.
  let whisperSpeakerId: number | null = null;
  const pickWhisperSpeaker = (): Fish | null => {
    const fish = (pond.fish as Fish[]).filter(item => !item.hide && item.x > 26 && item.x < 294 && item.y > 74 && item.y < 244);
    if (!fish.length) return (pond.fish as Fish[]).find(item => !item.hide) ?? null;
    if (whisperSpeakerId !== null) { const same = fish.find(item => item.id === whisperSpeakerId); if (same) return same; }
    const picked = fish[Math.floor(Math.random() * fish.length)]!;
    whisperSpeakerId = picked.id;
    return picked;
  };
  const placeFishWhisper = (): void => {
    const speaker = pickWhisperSpeaker();
    const bubble = fishWhisper;
    const bubbleW = bubble.offsetWidth || 220;
    const bubbleH = bubble.offsetHeight || 56;
    const padX = 16, padTop = 12, padBottom = 16;
    // The root reserves a 44px top notice band before the aquarium starts.
    // Convert that physical band back into the root's pre-transform coordinates.
    const tankTop = 44 / petScale;
    const tankBottom = tankTop + LOGICAL_H * RENDER_SCALE;
    // Larger residents (dragon, whales) need a wider berth so the bubble clears their back.
    const gap = speaker ? 16 + Math.max(0, speaker.size - 1.15) * 20 : 16;
    const fx = speaker ? Math.max(14, Math.min(LOGICAL_W - 14, speaker.x)) * RENDER_SCALE : LOGICAL_W * RENDER_SCALE / 2;
    const fy = tankTop + (speaker ? Math.max(16, Math.min(LOGICAL_H - 12, speaker.y)) * RENDER_SCALE : LOGICAL_H * RENDER_SCALE * .62);
    // Prefer above the fish; drop below when the top of the tank has no room, then clamp.
    let place: 'above' | 'below' = 'above';
    let top = fy - gap - bubbleH;
    if (top < tankTop + padTop) { place = 'below'; top = fy + gap; }
    top = Math.max(tankTop + padTop, Math.min(tankBottom - padBottom - bubbleH, top));
    if (place === 'above' && top > fy) place = 'below';
    let left = fx - bubbleW / 2;
    left = Math.max(padX, Math.min(LOGICAL_W * RENDER_SCALE - padX - bubbleW, left));
    const tail: 'left' | 'right' = fx <= left + bubbleW / 2 ? 'left' : 'right';
    const rawTail = tail === 'left' ? fx - left - 8 : left + bubbleW - fx - 8;
    const tailX = Math.max(16, Math.min(bubbleW - 26, rawTail));
    bubble.style.left = `${Math.round(left)}px`;
    bubble.style.top = `${Math.round(top)}px`;
    bubble.style.setProperty('--whisper-tail', `${Math.round(tailX)}px`);
    bubble.dataset['place'] = place;
    bubble.dataset['tail'] = tail;
  };
  const showDailyFishBubble = (): void => {
    // One calm notice at a time: a fish whisper never shares the water with the conch hint.
    if (!conchHint.hidden) dismissConchHint('seen');
    fishWhisper.classList.remove('show');
    placeFishWhisper();
    requestAnimationFrame(() => { placeFishWhisper(); fishWhisper.classList.add('show'); });
  };
  const hideDailyFishBubble = (): void => {
    window.clearTimeout(dailyFishTimer);
    window.clearTimeout(dailyFishModelTimer);
    fishWhisper.classList.remove('show');
    fishWhisper.hidden = true;
    fishWhisper.removeAttribute('data-phase');
    fishWhisper.removeAttribute('data-source');
    fishWhisper.removeAttribute('data-place');
    fishWhisper.removeAttribute('data-tail');
    whisperSpeakerId = null;
  };
  const renderDailyFish = (state: DailyFishState): void => {
    if (state.phase === 'thinking') {
      fishWhisper.hidden = false;
      fishWhisper.dataset['phase'] = 'thinking';
      fishWhisper.dataset['source'] = 'pending';
      fishWhisperCopy.textContent = t('dailyFish.thinking');
      fishWhisperDots.hidden = false;
      // The bubble already surfaced today: a reload or a close before the model replies
      // still counts as this day's one whisper.
      try { localStorage.setItem('lantern-tide-daily-fish', state.day); } catch { /* no-op */ }
      showDailyFishBubble();
      return;
    }
    if (state.phase === 'showing') {
      fishWhisper.hidden = false;
      fishWhisper.dataset['phase'] = 'showing';
      fishWhisper.dataset['source'] = state.source ?? 'local';
      fishWhisperCopy.textContent = state.message;
      fishWhisperDots.hidden = true;
      showDailyFishBubble();
      try { localStorage.setItem('lantern-tide-daily-fish', state.day); } catch { /* no-op */ }
      window.clearTimeout(dailyFishTimer);
      dailyFishTimer = window.setTimeout(dismissDailyFish, 12_000);
      return;
    }
    hideDailyFishBubble();
  };
  const applyDailyFishState = (next: DailyFishState): void => {
    dailyFishState = next;
    window.clearTimeout(dailyFishModelTimer);
    // A model reply that never arrives must not leave "thinking…" up for the whole request timeout.
    if (next.phase === 'thinking') dailyFishModelTimer = window.setTimeout(() => {
      if (dailyFishState.phase !== 'thinking') return;
      dailyFishToken++;
      const fallback = pickDailyFish(dailyFishFacts(), dailyFishSeed());
      applyDailyFishState(reduceDailyFish(dailyFishState, { type: 'model-failed', fallback }).state);
    }, 20_000);
    renderDailyFish(next);
  };
  const dismissDailyFish = (): void => {
    const result = reduceDailyFish(dailyFishState, { type: 'dismissed' });
    dailyFishToken++;
    applyDailyFishState(result.state);
  };
  // Accepted file-bottle drops for the current local day, kept across reloads.
  const dailyFileDrops = (day: string): number => {
    if (dailyFishDrops.day !== day) {
      let count = 0;
      try {
        const raw = JSON.parse(localStorage.getItem('lantern-tide-file-drops') ?? 'null') as { day?: unknown; count?: unknown } | null;
        if (raw && raw.day === day) count = Math.max(0, Math.floor(Number(raw.count) || 0));
      } catch { /* storage can be unavailable */ }
      dailyFishDrops = { day, count };
    }
    return dailyFishDrops.count;
  };
  const recordFileDrops = (day: string, count: number): void => {
    if (!(count > 0)) return;
    dailyFishDrops = { day, count: dailyFileDrops(day) + Math.floor(count) };
    try { localStorage.setItem('lantern-tide-file-drops', JSON.stringify(dailyFishDrops)); } catch { /* no-op */ }
  };
  const dailyFishFacts = (): DailyFishFacts => {
    const today = localDay(new Date());
    return {
      locale: locale(), openMinutes: companion.todaySeconds / 60, weather: weatherView.kind === 'unknown' ? null : weatherView.kind,
      focusDone: echo.dailyFeedCount, hardwareBand: tide(snapshot).stress, fileDrops: dailyFileDrops(today),
    };
  };
  const maybeDailyFish = (): void => {
    const now = new Date(), today = localDay(now);
    if (dailyFishState.day !== today) {
      dailyFishState = createDailyFishState(today);
      try { if (localStorage.getItem('lantern-tide-daily-fish') === today) dailyFishState = { ...dailyFishState, phase: 'done' }; } catch { /* storage can be unavailable */ }
    }
    if (!settings.fishWhisper) {
      const stopped = reduceDailyFish(dailyFishState, { type: 'tick', input: { enabled: false, hour: now.getHours(), day: today, facts: dailyFishFacts(), modelAllowed: false } });
      dailyFishToken++;
      applyDailyFishState(stopped.state);
      return;
    }
    if (dailyFishState.phase === 'thinking' && !(settings.fishWhisperModel && conchStatus.configured)) {
      dailyFishToken++;
      const fallback = pickDailyFish(dailyFishFacts(), dailyFishSeed());
      const next = reduceDailyFish(dailyFishState, { type: 'model-failed', fallback });
      applyDailyFishState(next.state);
      return;
    }
    if (mode !== 'float' || document.hidden || focusSheetOpen || paletteOpen || banner.classList.contains('show') || !fishWhisper.hidden || !clipQuick.hidden) return;
    const facts = dailyFishFacts();
    const result = reduceDailyFish(dailyFishState, {
      type: 'tick',
      input: { enabled: true, hour: now.getHours(), day: today, facts, modelAllowed: settings.fishWhisperModel && conchStatus.configured },
    });
    applyDailyFishState(result.state);
    if (result.effect !== 'request-model') return;
    const token = ++dailyFishToken;
    const fallback = pickDailyFish(facts, dailyFishSeed());
    const stage = pond.koiInfo()?.stage ?? 'none';
    void bridge.fishWhisperModel(coarseFacts(facts, stage, koi.unlocked))
      .then(answer => {
        if (token !== dailyFishToken || dailyFishState.phase !== 'thinking') return;
        const next = reduceDailyFish(dailyFishState, { type: 'model-ready', text: answer.text, locale: locale(), fallback });
        applyDailyFishState(next.state);
      })
      .catch(() => {
        if (token !== dailyFishToken || dailyFishState.phase !== 'thinking') return;
        const next = reduceDailyFish(dailyFishState, { type: 'model-failed', fallback });
        applyDailyFishState(next.state);
      });
  };
  fishWhisperClose.addEventListener('click', dismissDailyFish);
  let lastQuickClipboardId = 0;
  let clipQuickTimer = 0;
  function hideClipQuick(): void {
    clipQuick.hidden = true;
    clipQuick.classList.remove('show');
    window.clearTimeout(clipQuickTimer);
    conchButton.classList.remove('attn');
  }
  /** Anchor the prompt above the conch so the bubble reads as the shell's own question. */
  function placeClipQuick(): void {
    if (clipQuick.hidden || isClient || !conchObject?.enabled) return;
    const cx = (conchObject.x + CONCH.sprite.w / 2) * RENDER_SCALE;
    const w = clipQuick.offsetWidth || 268, h = clipQuick.offsetHeight || 64;
    const left = Math.min(640 - w - 6, Math.max(6, cx - w / 2));
    const bottom = Math.max(28, (conchObject.y - 30) * RENDER_SCALE);
    clipQuick.style.left = `${Math.round(left)}px`;
    clipQuick.style.top = `${Math.round(Math.max(8, bottom - h))}px`;
    clipQuick.style.setProperty('--clip-tail', `${Math.round(Math.max(18, Math.min(w - 22, cx - left)))}px`);
  }
  const offerClipboardQuick = (entry: ClipboardEntry | undefined): boolean => {
    if (!entry || !settings.clipboardQuick || entry.id === lastQuickClipboardId || clipStateCache?.paused) return false;
    const task = classifyClipboardPrompt(entry.preview);
    if (!task) return false;
    lastQuickClipboardId = entry.id;
    // One quiet bubble at the conch at a time: the discovery hint gives way to this prompt.
    if (!conchHint.hidden) hideConchHint();
    const hintKey = task === 'translate' ? 'clipboardQuick.translate' : task === 'explain' ? 'clipboardQuick.explain' : task === 'summarize' ? 'clipboardQuick.summarize' : 'clipboardQuick.askHint';
    clipQuick.dataset['task'] = task;
    clipQuickTitle.textContent = t('clipboardQuick.title');
    clipQuickText.textContent = t(hintKey);
    clipQuickAction.textContent = t('clipboardQuick.action');
    clipQuickAction.hidden = false; clipQuickAction.disabled = false;
    clipQuickClose.setAttribute('aria-label', t('clipboardQuick.dismiss'));
    clipQuickClose.title = t('clipboardQuick.dismiss');
    clipQuick.hidden = false;
    clipQuick.classList.remove('show');
    placeClipQuick();
    requestAnimationFrame(() => { if (!clipQuick.hidden) { placeClipQuick(); clipQuick.classList.add('show'); } });
    conchButton.classList.add('attn');
    pulseConch();
    window.clearTimeout(clipQuickTimer);
    clipQuickTimer = window.setTimeout(hideClipQuick, 12_000);
    clipQuickAction.onclick = () => {
      // In the desktop app an unconfigured shell cannot answer yet: open it so its setup guide can take over.
      if (bridge.isTauri() && conchStatus.state !== 'connected') { hideClipQuick(); void openConch(); return; }
      clipQuickAction.disabled = true;
      clipQuickText.textContent = t('clipboardQuick.working');
      placeClipQuick();
      void bridge.quickClipboardAction(entry.id, task, locale())
        .then(answer => {
          if (clipQuick.hidden) return;
          clipQuickTitle.textContent = t('clipboardQuick.doneTitle');
          clipQuickText.textContent = t('clipboardQuick.written', { text: answer.text.replace(/\s+/g, ' ').slice(0, 120) });
          clipQuickAction.hidden = true;
          placeClipQuick();
          window.clearTimeout(clipQuickTimer);
          clipQuickTimer = window.setTimeout(hideClipQuick, 12_000);
        })
        .catch(() => {
          if (clipQuick.hidden) return;
          clipQuickText.textContent = t('clipboardQuick.failed');
          clipQuickAction.disabled = false;
          placeClipQuick();
        });
    };
    return true;
  };
  clipQuickClose.addEventListener('click', hideClipQuick);
  let typingReadyAt = 0;
  const syncTyping = async (): Promise<void> => {
    if (!settings.typingCompanion) { await bridge.setTypingEnabled(false).catch(() => {}); await bridge.setTypingActive(false).catch(() => {}); return; }
    try {
      await bridge.setTypingEnabled(true);
      await bridge.setTypingActive(mode === 'float' && !document.hidden);
    } catch (error) {
      settings = { ...settings, typingCompanion: false };
      void bridge.saveSettings(settings);
      notify(String(error));
    }
  };
  const onTypingMilestone = (payload?: bridge.TypingMilestonePayload): void => {
    const now = performance.now();
    if (!settings.typingCompanion || now < typingReadyAt) return;
    typingReadyAt = now + 90_000;
    const count = payload?.bloom ? 3 : 1;
    if (pond.feedPlankton(count)) {
      notify(count > 1 ? '水面落下了一阵文字浮游生物。' : '水面落下了一粒文字浮游生物。');
      nextFrame(); recordTankCare('novelty');
    }
    if (payload?.volume === 'swell') pond.setSwell(90);
  };
  const renderStats = (): void => {
    const run = `已运行 ${formatClock(sessionSeconds)}`;
    const days = `陪伴 ${companion.openDays} 天`;
    stateStats.textContent = `${run} · ${days}`;
    petRun.textContent = run; petDays.textContent = days;
    const met = new Date(companion.firstLaunchAt);
    const metDay = companion.firstLaunchAt && !Number.isNaN(met.getTime()) ? localDay(met) : '';
    const record = [metDay ? `初次相遇 ${metDay}` : '', `累计运行 ${formatDuration(companion.runSeconds)}`].filter(Boolean).join(' · ');
    petStats.title = `${record ? `${record} · ` : ''}点击打开设置查看陪伴记录`;
    petStats.setAttribute('aria-label', `陪伴记录：${run}，${days}。点击打开设置查看详情。`);
  };
  const flushProgress = (): void => {
    if (pond.koiInfo()) void bridge.koiProgress(koi.seconds).catch(e => bridge.reportUiIssue('settings', e));
    void bridge.companionProgress(companion).catch(e => bridge.reportUiIssue('settings', e));
    if (!codex || codexFlushBusy || codexPendingSeconds < .5) return;
    const seconds = Math.floor(codexPendingSeconds);
    if (!seconds) return;
    codexPendingSeconds -= seconds; codexFlushBusy = true;
    void bridge.advanceCodexOpen(seconds, localDay(new Date()), companion.openDays, pond.koiInfo() ? koi.seconds : undefined)
      .then(ids => announceAchievements(ids))
      .catch(e => { codexPendingSeconds += seconds; bridge.reportUiIssue('settings', e); })
      .finally(() => { codexFlushBusy = false; });
  };
  /** One second of open tank: the koi grows, the companion counters tick, and every 30 s both are written back. */
  const tickClock = (): void => {
    const now = performance.now(); const dt = Math.min(2, Math.max(0, (now - lastTick) / 1000)); lastTick = now;
    if (echo.focus.status === 'running') {
      const outcome = tickFocus(echo, Date.now(), localDay(new Date()));
      if (outcome.completed) {
        applyFocus(outcome.state);
        safeSaveEcho();
        if (mode === 'float' && !document.hidden) { notify(t('focus.completed')); maybeDropGolden(); }
        else if (mode === 'shelved') announceDrawer(t('focus.completedLater'));
      } else if (outcome.state.focus.remainingSeconds !== echo.focus.remainingSeconds) {
        echo = outcome.state;
        renderClockFocus();
        if (focusSheetOpen) renderFocus();
      }
    }
    if (mode !== 'float' || document.hidden) return;
    sessionSeconds += dt;
    codexPendingSeconds += dt;
    companion = rollCompanionDay(tickCompanion(companion, dt), localDay(new Date()));
    if (pond.koiInfo()) koi = { ...koi, seconds: koi.seconds + dt };
    pond.setKoiState(koi.seconds, koi.unlocked);
    applyHabitat(false);
    drainPond();
    renderStats();
    if (++ticks % 30 === 0) flushProgress();
  };
  const hideBanner = (): void => {
    if (!banner.classList.contains('show')) return;
    banner.classList.remove('show'); window.clearTimeout(bannerTimer);
    notify('阿曜已经在缸里了；到设置里可以随时请它来或送它走。');
  };
  const showBanner = (line: string): void => {
    bannerLine.textContent = line; banner.classList.add('show'); tip.classList.remove('show');
    window.clearTimeout(bannerTimer); bannerTimer = window.setTimeout(hideBanner, 6000);
  };
  banner.addEventListener('pointerdown', hideBanner);
  /** The koi became the dragon: unlock it for good, keep it in the tank, and celebrate. */
  const onAscended = async (): Promise<void> => {
    flushProgress();
    koi = { seconds: 0, unlocked: true };
    const next = pond.residents().selection;
    residents = next; settings = { ...settings, tankResidents: next };
    shell.dataset['residents'] = next.mode; shell.dataset['species'] = next.species.join(',');
    selectedPondFish = null; weatherTag.textContent = '抬头看水';
    try {
      await bridge.koiUnlock(); await bridge.saveSettings(settings);
      await bridge.mutateCodex(state => {
        const outcome = completeKoiAscension(state);
        return { state: outcome.state, result: null, changed: outcome.state !== state };
      });
    }
    catch (e) { bridge.reportUiIssue('settings', e); }
    showBanner(pickBlessing(Math.floor(Math.random() * 1000)));
    void audio.tone('soft');
  };
  const onPondEvent = (event: PondEvent): void => {
    if (event.kind === 'koi-stage') notify(koiStageUpText(event.stage));
    else if (event.kind === 'koi-ready') notify(GATE_READY_NOTICE);
    else if (event.kind === 'leap-cancelled') notify('阿鲤被叫了回来，跃龙门改天再试。');
    else if (event.kind === 'golden-eaten') { goldenDrop = false; goldenSpawned = false; pond.lanternBoost(); notify(t('focus.goldenEaten')); void audio.tone('food'); nextFrame(); window.setTimeout(maybeDropGolden, 700); }
    else if (event.kind === 'golden-expired') { goldenDrop = false; goldenSpawned = false; notify(t('focus.goldenExpired')); nextFrame(); window.setTimeout(maybeDropGolden, 700); }
    else if (event.kind === 'plankton-eaten') { void audio.tone('soft'); }
    else void onAscended();
  };
  const drainPond = (): void => { for (const event of pond.drainEvents()) onPondEvent(event); };
  const GATE_READY_NOTICE = '阿鲤养满 1 小时，可以跃龙门了。点顶部「鱼跃龙门」迎门。';
  const gateCopy = (outcome: Extract<TapOutcome, { kind: 'gate' }>): string => outcome.action === 'young' ? koiYoungText(outcome.seconds ?? 0)
    : outcome.action === 'hiding' ? '阿鲤正躲着，缓一缓再跃。'
    : outcome.action === 'dragon' ? '阿曜已经在缸里了，龙位只有一个。'
    : outcome.action === 'leaping' ? '阿鲤已经在路上了。'
    : outcome.action === 'leap' ? '阿鲤摆尾蓄力，朝龙门跃去。' : '';
  gatePrompt.addEventListener('click', () => {
    if (!pond.gateReady() || pond.ceremony()) return;
    shell.dataset['gateReady'] = 'off';
    const outcome = pond.beginGateLeap();
    if (outcome.kind === 'gate' && outcome.action === 'leap' && reduced()) pond.finishLeapNow();
    const text = outcome.kind === 'gate' ? gateCopy(outcome) : ''; if (text) notify(text);
    drainPond();
    if (outcome.kind === 'gate' && outcome.action === 'leap') void audio.tone('ripple');
    nextFrame();
  });
  const applyResidents = (selection: ResidentSelection, announce = true): void => {
    const next = clampResidentSelection(selection);
    const changed = residentSelectionKey(next) !== residentSelectionKey(residents);
    const gateWasReady = pond.gateReady();
    residents = next;
    shell.dataset['residents'] = next.mode; shell.dataset['species'] = next.species.join(',');
    if (!changed) return;
    pond.setResidents(next);
    if (announce) notify(!gateWasReady && pond.gateReady() ? GATE_READY_NOTICE : `缸里换成了${describeResidentSelection(next)}。`);
    nextFrame();
  };
  /** Compile the codex's chosen forms into drawable frames and hand them to the Pond. */
  const applyCodexState = async (next: CodexState): Promise<void> => {
    codex = next;
    const appearances: Record<string, { spriteId: string; name: string; latin: string; blurb: string; scale: number }> = {};
    for (const species of SYSTEM_SPECIES) {
      const leader = activeCreature(next, species.id);
      if (!leader?.inTank) continue;
      const visual = compiledVisual(next, species.id);
      if (!visual) continue;
      await registerCompiledVisual(visual);
      const form = formOf(species, visual.appearanceFormId ?? visual.formId);
      appearances[species.id] = { spriteId: visual.spriteKey, name: leader.name, latin: species.latin, blurb: form?.description ?? species.description, scale: visual.bodyScale };
    }
    pond.setAppearances(appearances);
    const extras = [];
    for (const speciesId of next.tankCustomIds) {
      const creature = activeCreature(next, speciesId);
      const species = speciesById(next, speciesId, creature?.speciesVersion);
      if (!species || !creature?.inTank || creature.status !== 'active') continue;
      const visual = compiledVisual(next, speciesId);
      if (!visual) continue;
      await registerCompiledVisual(visual);
      const form = formOf(species, visual.appearanceFormId ?? visual.formId);
      extras.push({
        id: creature.id, kind: visual.baseKind, spriteId: visual.spriteKey, name: creature.name,
        latin: species.latin, blurb: form?.description ?? species.description,
        size: Math.max(.55, Math.min(2.2, visual.bodyScale)),
      });
    }
    pond.setExtraResidents(extras);
    shell.dataset['customResidents'] = String(extras.length);
    shell.dataset['codexRevision'] = String(next.revision);
    nextFrame();
  };
  const applySceneryState = (next: SceneryDesign): void => {
    sceneryDesign = next;
    activePillars = sceneryPillars(next);
    conchObject = sceneryConch(next) ?? null;
    pond.setPillars(activePillars);
    positionConchButton();
    if (!clipQuick.hidden) placeClipQuick();
    window.setTimeout(maybeShowConchHint, 1200);
    shell.dataset['scenery'] = next.id;
    shell.dataset['sceneryConch'] = conchObject ? 'on' : 'off';
    shell.dataset['sceneryPillars'] = activePillars.map(item => `${item.id}:${item.x}`).join(',');
    shell.dataset['sceneryCustomProps'] = String(next.props.filter(item => item.kind === 'custom').length);
    void registerSceneryAssets(next).then(() => { if (sceneryDesign?.id === next.id) nextFrame(); }).catch(e => bridge.reportUiIssue('settings', e));
    nextFrame();
  };

  const refreshShelf = () => {
    rows.replaceChildren(); count.textContent = `${shelf.length} / 24`;
    fileCount.textContent = String(shelf.length);
    fileTab.setAttribute('aria-label', `文件，共 ${shelf.length} 项`);
    selected = new Set([...selected].filter(id => shelf.some(file => file.id === id && !file.needsPermission)));
    if (!shelf.length) rows.append(el('li', { class: 'shelf-empty' }, [el('span', { class: 'empty-glyph' }, ['“']), el('p', {}, ['舀一勺水声，再放一枚图。']), el('span', {}, ['先在访达中 ⌘C 文件，再来拾取。', el('br'), '文件的原件与剪贴板都留在原处。'])]));
    for (const file of shelf) {
      const row = el('li', { class: `shelf-row cat-${file.category}` });
      const tick = el('input', { type: 'checkbox', 'aria-label': `选择${file.name}`, checked: selected.has(file.id), disabled: file.needsPermission });
      tick.addEventListener('change', () => { if (tick.checked) selected.add(file.id); else selected.delete(file.id); refreshShelf(); });
      const box = el('span', { class: 'file-glyph', 'aria-hidden': 'true' }); box.innerHTML = ICON(file.category === 'image' ? 'image' : file.category === 'audio' || file.category === 'video' ? 'volume' : file.category === 'document' ? 'note' : 'clip');
      const text = el('div', { class: 'file-text' }, [el('strong', { title: file.name }, [file.name]), el('span', {}, [`${file.needsPermission ? '已暂存副本' : '仅引用 · 等待存入'} · ${fixed(file.size ?? -1)}`])]);
      const act = el('button', { type: 'button', class: file.needsPermission ? 'copy-file' : 'remove-file', 'aria-label': file.needsPermission ? `复制${file.name}` : `移除${file.name}` });
      act.innerHTML = ICON(file.needsPermission ? 'clip' : 'close');
      act.addEventListener('click', () => void (file.needsPermission ? bridge.copyShelfFiles([file.id]).then(() => notify(`已复制文件「${file.name}」，可粘贴到访达或聊天窗口。`)).catch(e => notify(String(e))) : bridge.removeShelfFile(file.id).then(bridge.readShelf).then(setShelf).catch(e => notify(String(e)))));
      row.append(tick, box, text, act); rows.append(row);
    }
    pasteButton.disabled = shelf.length >= 24;
    stageButton.disabled = selected.size === 0; stageButton.innerHTML = `<span>存入副本</span><small>${selected.size || ''}</small>`; stageButton.title = '只复制所选普通文件，不移动、不上传、不覆盖。';
    allCopy.disabled = shelf.length === 0;
    allCopy.title = '只复制文件名称和大小，不复制文件内容。';
    shell.dataset['shelfCount'] = String(shelf.length);
  };
  // Clipboard history in the drawer: one readable card per copy, newest first.
  // Full text never crosses into the tank renderer; only the bounded preview does.
  const CLIP_PREVIEW_LIMIT = 60;
  let activeDrawerTab: 'files' | 'clipboard' = 'files';
  let clipStateCache: ClipboardState | undefined;
  const setDrawerTab = (next: 'files' | 'clipboard'): void => {
    activeDrawerTab = next;
    const clipActive = next === 'clipboard';
    clipTab.setAttribute('aria-selected', String(clipActive)); clipTab.tabIndex = clipActive ? 0 : -1;
    fileTab.setAttribute('aria-selected', String(!clipActive)); fileTab.tabIndex = clipActive ? -1 : 0;
    clipboardPanel.hidden = !clipActive; filePanel.hidden = clipActive;
    shelfActions.hidden = clipActive; allCopy.hidden = clipActive; clipFoot.hidden = !clipActive;
  };
  clipTab.addEventListener('click', () => setDrawerTab('clipboard'));
  fileTab.addEventListener('click', () => setDrawerTab('files'));
  clipSettingsButton.addEventListener('click', () => void bridge.windowAction('openSettings').catch(e => notify(String(e))));
  drawerTabs.addEventListener('keydown', event => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    const next = activeDrawerTab === 'clipboard' ? 'files' : 'clipboard';
    setDrawerTab(next);
    (next === 'clipboard' ? clipTab : fileTab).focus();
  });
  // Files lead the drawer; a live clipboard copy switches to its own tab.
  setDrawerTab('files');
  const refreshClipboard = (entries: ClipboardEntry[], state?: ClipboardState) => {
    if (state) clipStateCache = state;
    const status = clipStateCache;
    const total = status?.count ?? entries.length;
    const badge = status && !status.watching ? '本机' : status?.paused ? '暂停' : String(total);
    clipCount.textContent = badge;
    clipTab.setAttribute('aria-label', status?.paused ? `剪贴板，已暂停，共 ${total} 条` : `剪贴板，共 ${total} 条`);
    clipRows.replaceChildren();
    const shown = entries.slice(0, CLIP_PREVIEW_LIMIT);
    if (!shown.length) {
      clipRows.append(el('li', { class: 'clip-empty' }, [status?.paused ? '剪贴板记录已暂停。已有文字仍会留在这里。' : '还没有文字复制。复制一段文字，它会出现在这里。']));
      clipMore.hidden = true;
      return;
    }
    for (const entry of shown) {
      const label = entry.preview.replace(/\s+/g, ' ').trim().slice(0, 32) || '这段文字';
      const copyAction = el('button', { type: 'button', class: 'clip-act', 'aria-label': `复制到剪贴板：${label}`, title: '复制回系统剪贴板' }, ['复制']);
      const deleteAction = el('button', { type: 'button', class: 'clip-act quiet', 'aria-label': `删除剪贴板记录：${label}`, title: '删除这条记录' }, ['删除']);
      copyAction.addEventListener('click', () => {
        copyAction.disabled = true;
        void bridge.copyClipboardEntry(entry.id)
          .then(() => {
            copyAction.textContent = '已复制';
            notify('已写回系统剪贴板。');
            window.setTimeout(() => { if (copyAction.isConnected) copyAction.textContent = '复制'; }, 1200);
          })
          .catch(e => notify(`没有写回剪贴板：${String(e)}`))
          .finally(() => { copyAction.disabled = false; });
      });
      deleteAction.addEventListener('click', () => {
        deleteAction.disabled = true;
        void bridge.deleteClipboardEntry(entry.id)
          .then(() => {
            notify('已删除这条剪贴板记录。');
            const nextState = clipStateCache ? { ...clipStateCache, count: Math.max(0, clipStateCache.count - 1) } : undefined;
            return bridge.getClipboardHistory(CLIP_PREVIEW_LIMIT).then(next => refreshClipboard(next, nextState));
          })
          .catch(e => { notify(`删除失败：${String(e)}`); deleteAction.disabled = false; });
      });
      clipRows.append(el('li', { class: 'clip-row' }, [
        el('div', { class: 'clip-copy' }, [
          el('p', { title: entry.preview }, [entry.preview]),
          el('span', {}, [`${formatBytes(entry.byteLen)} · ${clipTime(entry.createdAt)}`]),
        ]),
        el('div', { class: 'clip-actions' }, [copyAction, deleteAction]),
      ]));
    }
    const remaining = Math.max(0, total - shown.length);
    clipMore.hidden = remaining === 0;
    if (remaining > 0) {
      clipMore.replaceChildren(el('span', {}, [`还有 ${remaining} 条历史，可在设置里查看`]));
    }
  };
  const loadClipboard = async (): Promise<void> => {
    try {
      const [state, entries] = await Promise.all([bridge.getClipboardState(), bridge.getClipboardHistory(CLIP_PREVIEW_LIMIT)]);
      refreshClipboard(entries, state);
    } catch { /* clipboard panel is a convenience; failure must not break the shelf */ }
  };
  // The user may copy while the tank is visible; refresh the preview and pick up
  // any file reference the watcher just pulled in.
  const refreshDrawer = (): void => {
    void loadClipboard();
    void bridge.readShelf().then(setShelf).catch(() => {});
  };
  window.addEventListener('focus', refreshDrawer);
  const setShelf = (next: ShelvedFile[]) => { shelf = next; selected = new Set(shelf.filter(file => !file.needsPermission).map(file => file.id)); refreshShelf(); };
  // Instant drag: keep the native macOS monitor's drag-friendly flag in sync
  // with the pointer's hover target. On the real LeftMouseDown the native side
  // starts AppKit's window drag synchronously — zero hold time, no IPC delay.
  let dragArmed: boolean | null = null;
  const syncDragArm = (allowed: boolean): void => {
    if (dragArmed === allowed) return;
    dragArmed = allowed;
    void bridge.armTankDrag(allowed).catch(() => {});
  };
  const dragAllowed = (target: EventTarget | null): boolean => {
    const node = target as Element | null;
    return !!node && mode === 'float' && !isClient
      && !node.closest('button, .shelf-drawer, .tank-menu, .weather-tag, .state-plate, .tank-tip, .aquarium-caption')
      && !!node.closest('.aquarium, .tank-top, .tank-rail, .metrics-panel');
  };
  const cancelPress = (): void => { syncDragArm(false); };
  const setMode = (next: Mode) => {
    if (mode === 'float' && next !== 'float') { pond.cancelLeap(); flushProgress(); clearPointerPresence(); flushFedAge(); }
    if (next === 'shelved' && focusSheetOpen) { focusSheetOpen = false; renderFocus(); }
    if (next === 'shelved' && paletteOpen) closePalette(false);
    mode = next; shell.dataset['mode'] = mode; scoopButton.setAttribute('aria-expanded', String(mode === 'shelved'));
    if (mode === 'float') { window.clearTimeout(drawerNoticeTimer); drawerStatus.classList.remove('show'); }
    if (!isClient) {
      syncScale(true);
      void bridge.presentShelf(mode === 'shelved').catch(e => bridge.reportUiIssue('settings', e));
    }
    if (mode === 'shelved') { cancelAnimationFrame(raf); raf = 0; window.clearInterval(motionTick); motionTick = 0; lastFrame = 0; shell.dataset['lift'] = '0'; }
    else { nextFrame(); maybeDropGolden(); }
    if (mode === 'shelved') { void bridge.readShelf().then(setShelf).catch(e => notify(String(e))); void loadClipboard(); }
    if (mode === 'float') { void bridge.clipboardKind().then(kind => { if (kind === 'files') refreshDrawer(); }).catch(() => {}); window.setTimeout(maybeShowConchHint, 2500); }
    void syncTyping();
  };
  const syncFeedButton = (): void => {
    const cooling = performance.now() < feedReadyAt;
    feedButton.disabled = cooling;
    feedButton.classList.toggle('cooling', cooling);
    feedButton.setAttribute('aria-disabled', String(cooling));
  };
  const announceAchievements = (ids: string[]): void => {
    if (!ids.length) return;
    const labels = ids.map(id => ACHIEVEMENT_BY_ID[id]?.label).filter(Boolean);
    if (!labels.length) return;
    const line = `成就达成：${labels.join('、')}。新物种可以去「物种志」查看。`;
    // A care action has a more specific immediate response (invite, poke, feed). Never let
    // the asynchronous achievement receipt overwrite that answer in the same tip slot.
    window.setTimeout(() => { if (!tip.classList.contains('show')) notify(line); }, 900);
  };
  const recordTankCare = (kind: 'feed' | 'habitat' | 'social' | 'novelty'): void => {
    if (!codex) return;
    void bridge.recordCodexCare(kind, companion.openDays)
      .then(ids => announceAchievements(ids))
      .catch(e => bridge.reportUiIssue('settings', e));
  };
  const feed = () => {
    const now = performance.now();
    if (now < feedReadyAt) return;
    feedReadyAt = now + FEED_COOLDOWN_MS;
    pond.feed(); void audio.tone('food'); nextFrame(); recordTankCare('feed'); gainRapport(1);
    syncFeedButton();
    window.clearTimeout(feedTimer);
    feedTimer = window.setTimeout(syncFeedButton, FEED_COOLDOWN_MS + 20);
  };
  const amp = () => { if (typeof AudioContext === 'undefined') { settings = { ...settings, sound: false }; notify('当前环境不提供水声。'); return; } settings = { ...settings, sound: !settings.sound, ambient: settings.sound ? settings.ambient : true }; audio.set({ enabled: settings.sound, ambient: settings.ambient, mix: settings.soundMix }); ampButton.innerHTML = ICON(settings.sound ? 'sound' : 'quiet'); ampButton.dataset['tip'] = settings.sound ? '关闭水声（M）' : '开启水声（M）'; ampButton.setAttribute('aria-label', ampButton.dataset['tip']!); ampButton.classList.toggle('on', settings.sound); if (mixerOpen) renderMixer(); void bridge.saveSettings(settings); };
  ampButton.addEventListener('dblclick', () => { void bridge.windowAction('openSettings').catch(e => notify(String(e))); });
  feedButton.addEventListener('click', feed); ampButton.addEventListener('click', amp); scoopButton.addEventListener('click', () => setMode(mode === 'float' ? 'shelved' : 'float'));
  speciesButton.addEventListener('click', () => void bridge.openSpeciesWindow().catch(e => notify(String(e))));
  back.addEventListener('click', () => setMode('float')); clientButton.addEventListener('click', () => void bridge.windowAction('openClient').catch(e => notify(String(e)))); gearButton.addEventListener('click', () => void bridge.windowAction('openSettings').catch(e => notify(String(e)))); closeButton.addEventListener('click', () => void bridge.windowAction('close').catch(e => notify(String(e))));

  const paletteActionDefs = [
    { id: 'showTank', labelKey: 'palette.action.showTank' as const, hintKey: 'palette.action.showTankHint' as const, run: () => { setMode('float'); feed(); } },
    { id: 'openShelf', labelKey: 'palette.action.openShelf' as const, hintKey: 'palette.action.openShelfHint' as const, run: () => setMode('shelved') },
    { id: 'startFocus', labelKey: 'palette.action.startFocus' as const, hintKey: 'palette.action.startFocusHint' as const, run: () => { closePalette(false); openFocus(); } },
    { id: 'openMixer', labelKey: 'palette.action.openMixer' as const, hintKey: 'palette.action.openMixerHint' as const, run: () => openMixer() },
    { id: 'toggleSize', labelKey: 'palette.action.toggleSize' as const, hintKey: 'palette.action.toggleSizeHint' as const, run: () => { const next = settings.tankScale >= .75 ? .5 : 1; settings = { ...settings, tankScale: next }; void bridge.saveSettings(settings); void bridge.setTankScale(next).catch(e => notify(String(e))); } },
    { id: 'askConch', labelKey: 'palette.action.askConch' as const, hintKey: 'palette.action.askConchHint' as const, run: () => { closePalette(false); void openConch(); } },
    { id: 'openSettings', labelKey: 'palette.action.openSettings' as const, hintKey: 'palette.action.openSettingsHint' as const, run: () => { closePalette(false); void bridge.windowAction('openSettings').catch(e => notify(String(e))); } },
  ];
  const closePalette = (restoreFocus = true): void => {
    if (!paletteOpen) return;
    paletteOpen = false;
    shell.dataset['palette'] = 'off';
    syncLoftPass();
    if (restoreFocus) clockFace.focus({ preventScroll: true });
    else if (document.activeElement === paletteInput) paletteInput.blur();
  };
  const setPaletteSelection = (next: number): void => {
    const rows = [...paletteList.querySelectorAll<HTMLButtonElement>('.palette-row')];
    if (!rows.length) { paletteSelection = 0; return; }
    paletteSelection = Math.max(0, Math.min(rows.length - 1, next));
    rows.forEach((row, index) => { row.setAttribute('aria-selected', String(index === paletteSelection)); if (index === paletteSelection) row.scrollIntoView({ block: 'nearest' }); });
  };
  const renderPalette = (): void => {
    paletteTitle.textContent = t('palette.title');
    paletteInput.placeholder = t('palette.search');
    paletteInput.setAttribute('aria-label', t('palette.search'));
    paletteClose.setAttribute('aria-label', t('common.close'));
    for (const item of paletteTabButtons) {
      item.button.textContent = t(item.tab === 'clipboard' ? 'palette.clipboard' : item.tab === 'files' ? 'palette.files' : 'palette.actions');
      item.button.setAttribute('aria-selected', String(item.tab === paletteTab));
      item.button.tabIndex = item.tab === paletteTab ? 0 : -1;
    }
    paletteList.replaceChildren();
    const query = paletteInput.value.trim().toLowerCase();
    const rows: { label: string; hint: string; run: () => void }[] = [];
    if (paletteTab === 'clipboard') {
      for (const entry of paletteClipboard) {
        const text = entry.preview.replace(/\s+/g, ' ').trim();
        if (query && !text.toLowerCase().includes(query)) continue;
        rows.push({ label: text || '—', hint: `${formatBytes(entry.byteLen)} · ${clipTime(entry.createdAt)}`, run: () => { closePalette(); void bridge.copyClipboardEntry(entry.id).then(() => notify(t('palette.copied'))).catch(e => notify(String(e))); } });
      }
    } else if (paletteTab === 'files') {
      for (const file of shelf) {
        if (query && !file.name.toLowerCase().includes(query)) continue;
        rows.push({ label: file.name, hint: `${file.needsPermission ? '已暂存副本' : '仅引用 · 等待存入'} · ${fixed(file.size ?? -1)}`, run: () => {
          closePalette();
          if (file.needsPermission) void bridge.copyShelfFiles([file.id]).then(() => notify(`已复制文件「${file.name}」。`)).catch(e => notify(String(e)));
          else { selected.add(file.id); setMode('shelved'); refreshShelf(); }
        } });
      }
    } else {
      for (const action of paletteActionDefs) {
        const label = t(action.labelKey), hint = t(action.hintKey);
        if (query && !`${label} ${hint}`.toLowerCase().includes(query)) continue;
        rows.push({ label, hint, run: () => { closePalette(false); action.run(); } });
      }
    }
    if (!rows.length) paletteList.append(el('p', { class: 'palette-empty' }, [t(paletteTab === 'clipboard' ? 'palette.emptyClipboard' : paletteTab === 'files' ? 'palette.emptyFiles' : 'palette.emptyActions')]));
    else rows.forEach((row, index) => {
      const button = el('button', { type: 'button', class: 'palette-row', role: 'option', 'aria-selected': String(index === paletteSelection), 'data-index': index }, [el('strong', {}, [row.label]), el('small', {}, [row.hint])]);
      button.addEventListener('mouseenter', () => setPaletteSelection(index));
      button.addEventListener('click', row.run);
      paletteList.append(button);
    });
    setPaletteSelection(Math.min(paletteSelection, Math.max(0, rows.length - 1)));
    paletteStatus.textContent = paletteTab === 'clipboard' && clipStateCache?.paused ? '记录已暂停；仍可查看已有历史。' : '';
  };
  async function openPalette(tab: 'clipboard' | 'files' | 'actions' = 'actions'): Promise<void> {
    if (focusSheetOpen) { focusSheetOpen = false; renderFocus(); }
    paletteOpen = true; paletteTab = tab; paletteSelection = 0; paletteInput.value = '';
    shell.dataset['palette'] = 'on';
    syncLoftPass();
    renderPalette();
    window.setTimeout(() => paletteInput.focus({ preventScroll: true }), 0);
    if (tab === 'clipboard') {
      try { paletteClipboard = await bridge.getClipboardHistory(100); renderPalette(); }
      catch { paletteClipboard = []; renderPalette(); }
    }
  }
  paletteClose.addEventListener('click', () => closePalette());
  paletteInput.addEventListener('input', () => { paletteSelection = 0; renderPalette(); });
  paletteInput.addEventListener('keydown', event => {
    if (event.isComposing) return;
    if (event.key === 'ArrowDown') { event.preventDefault(); setPaletteSelection(paletteSelection + 1); }
    else if (event.key === 'ArrowUp') { event.preventDefault(); setPaletteSelection(paletteSelection - 1); }
    else if (event.key === 'Tab') {
      event.preventDefault();
      const order: ('clipboard' | 'files' | 'actions')[] = ['clipboard', 'files', 'actions'];
      paletteTab = order[(order.indexOf(paletteTab) + (event.shiftKey ? order.length - 1 : 1)) % order.length]!;
      paletteSelection = 0; renderPalette(); paletteInput.focus();
    } else if (event.key === 'Enter') { event.preventDefault(); paletteList.querySelector<HTMLButtonElement>(`.palette-row[data-index="${paletteSelection}"]`)?.click(); }
    else if (event.key === 'Escape') { event.preventDefault(); closePalette(); }
  });
  onLocaleChange(() => { if (paletteOpen) renderPalette(); });
  const renderMixer = (): void => {
    const en = locale() === 'en';
    const presetNames: Record<string, string> = { 'fine-water': 'Fine water', 'deep-sea': 'Deep sea', 'rain-night': 'Rain night', 'writing': 'Writing', 'warm-light': 'Warm light' };
    const channelNames = en ? ['Deep current', 'Rain on water', 'Bubble drift', 'Warm noise', 'Sparse keys', 'Master volume'] : ['深海暗流', '水面雨滴', '气泡咕噜', '暖噪', '稀疏琴音', '总音量'];
    mixerTitle.textContent = en ? 'Tide Audio' : '潮声';
    mixerClose.setAttribute('aria-label', en ? 'Close Tide Audio' : '关闭潮声混音');
    mixerToggle.textContent = settings.sound ? (en ? 'Pause' : '暂停') : (en ? 'Play' : '播放');
    mixerToggle.setAttribute('aria-pressed', String(settings.sound));
    mixerPresets.setAttribute('aria-label', en ? 'Tide Audio presets' : '潮声预设');
    mixerPresetButtons.forEach(({ id, button }, index) => { button.textContent = en ? presetNames[id]! : SOUND_PRESETS[index]!.label; button.setAttribute('aria-pressed', String(settings.soundMix.preset === id)); });
    mixerSliders.forEach((slider, index) => {
      const value = settings.soundMix[slider.key]; slider.input.value = String(value); slider.output.textContent = String(value);
      slider.input.setAttribute('aria-label', channelNames[index]!);
      slider.input.closest('.mixer-sheet-row')?.querySelector('span')?.replaceChildren(document.createTextNode(channelNames[index]!));
    });
    mixerWarm.value = settings.soundMix.warmSource;
    mixerWarm.setAttribute('aria-label', en ? 'Warm noise source' : '暖噪材质');
    mixerWarm.options[0]!.text = en ? 'Campfire' : '篝火'; mixerWarm.options[1]!.text = en ? 'Tape' : '老式磁带';
    mixerFeedback.checked = settings.soundMix.feedback; mixerFeedback.setAttribute('aria-label', en ? 'Interaction accents' : '交互轻响');
    mixerFeedback.nextElementSibling!.textContent = en ? 'Interaction accents' : '交互轻响';
    const warmLabel = mixerWarm.parentElement?.firstChild; if (warmLabel?.nodeType === Node.TEXT_NODE) warmLabel.nodeValue = en ? 'Warm source' : '暖噪材质';
  };
  function openMixer(): void {
    if (focusSheetOpen) { focusSheetOpen = false; renderFocus(); }
    if (paletteOpen) closePalette(false);
    mixerOpen = true; shell.dataset['mixer'] = 'on'; syncLoftPass(); renderMixer();
    window.setTimeout(() => mixerSliders[0]?.input.focus({ preventScroll: true }), 0);
  }
  function closeMixer(): void {
    if (!mixerOpen) return;
    mixerOpen = false; shell.dataset['mixer'] = 'off'; syncLoftPass(); ampButton.focus({ preventScroll: true });
  }
  mixerClose.addEventListener('click', closeMixer);
  mixerToggle.addEventListener('click', () => { amp(); renderMixer(); });
  mixerSheet.addEventListener('keydown', event => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); closeMixer(); } });
  onLocaleChange(() => { if (mixerOpen) renderMixer(); });
  let layer: LayerState = { effective: 'unknown', requested: true, detail: 'app' };
  let layerOperation = 0;
  const showLayer = (next: LayerState) => {
    layer = next; document.body.dataset['layer'] = next.effective;
    const control = layerControl(next.effective === 'surfaces', next.effective === 'floating');
    pinButton.classList.toggle('on', control.pressed); pinButton.setAttribute('aria-pressed', String(control.pressed));
    pinButton.setAttribute('aria-label', control.label);
    pinButton.dataset['tip'] = control.pressed ? '解除置顶 · 恢复普通窗口' : '置顶到普通窗口与 Dock 之上';
    pinButton.dataset['action'] = next.effective === 'unknown' ? '' : control.action;
    if (next.effective === 'unknown') notify('暂时无法确认窗口层级；请点按置顶按钮重新设置。');
  };
  const changeLayer = async () => {
    if (pinButton.disabled) return;
    const operation = ++layerOperation; const before = layer;
    pinButton.disabled = true;
    try {
      // Focus and full screen can change the level without using this button.
      // Re-read it before every change; an unknown answer never forces a toggle.
      const current = await bridge.currentLayer();
      if (operation !== layerOperation) return;
      showLayer(current);
      if (current.effective !== 'unknown') {
        const control = layerControl(current.effective === 'surfaces', current.effective === 'floating');
        const next = await bridge.setLayer(control.action === 'normal' ? 'normal' : 'surfaces');
        if (operation !== layerOperation) return;
        showLayer(next);
        notify(next.effective === 'surfaces' ? '鱼缸浮在 Dock 和普通窗口上方；系统弹窗仍可盖住它。' : next.effective === 'floating' ? '已置顶于普通窗口；Dock 仍可盖住它。' : next.effective === 'normal' ? '已解除置顶，与普通窗口平等排列。' : '未确认层级，请再试一次。');
      } else {
        notify('暂时无法确认窗口层级，本次没有改动。');
      }
    } catch (e) {
      bridge.reportUiIssue('sample', `层切换：${String(e)}`);
      if (operation === layerOperation) {
        showLayer(layer.effective === 'unknown' ? { effective: 'unknown', requested: before.requested, detail: 'error' } : layer);
        notify('窗口层级设置没有生效，保留上次确认的状态。');
      }
    } finally { if (operation === layerOperation) pinButton.disabled = false; }
  };
  pinButton.addEventListener('click', () => void changeLayer());
  weatherTag.addEventListener('click', () => {
    if (selectedPondFish) {
      selectedFish = `${selectedPondFish.name}  ·  ${selectedPondFish.latin}\n${selectedPondFish.blurb}`;
      const fishId = selectedPondFish.fishId;
      if (fishId != null) {
        const outcome = pond.greet(fishId);
        if (outcome === 'greeted') { notify(`${selectedPondFish.name} 朝你摆了摆尾。`); recordTankCare('social'); gainRapport(2); }
        else if (outcome === 'annoyed') notify(`${selectedPondFish.name}摆摆尾，游去别处了。`);
        else if (outcome === 'busy') notify(`${selectedPondFish.name}正忙着，待会儿再打招呼吧。`);
        else if (outcome === 'peering') notify('它抬头看了看你，又看了看水面。');
      } else {
        notify(`${selectedPondFish.name}轻轻摆了摆尾。`);
        recordTankCare('social');
      }
      updateHeader(); return;
    }
    selectedFish = null; notify('把鼠标移到水里的小家伙旁，轻点它的名字认识它。'); updateHeader();
  });
  const toLogical = (event: { clientX: number; clientY: number }) => {
    const r = canvas.getBoundingClientRect();
    return { x: (event.clientX - r.left) / r.width * LOGICAL_W, y: (event.clientY - r.top) / r.height * (LOGICAL_H + LOFT_LOGICAL) - LOFT_LOGICAL };
  };
  const inLoftBand = (event: { clientX: number; clientY: number }): boolean => {
    const r = canvas.getBoundingClientRect();
    return event.clientX >= r.left && event.clientX <= r.right && event.clientY >= r.top && event.clientY < r.top + r.height * (LOFT_LOGICAL / (LOGICAL_H + LOFT_LOGICAL));
  };
  const inScene = (p: { x: number; y: number }) => p.x >= 8 && p.x <= 312 && (p.y >= 57 || (p.y >= 0 && pond.gateVisible())) && p.y <= 270;
  scene.addEventListener('pointermove', event => {
    if (mode !== 'float') return;
    const p = toLogical(event);
    if (p.y < 0 || inLoftBand(event)) { syncDragArm(false); clearPointerPresence(); return; }
    const overMenu = contextMenu.classList.contains('open');
    samplePointer(p, inScene(p) && !conchAtLayout(p.x, p.y) && !pond.pellets.length && !overMenu, performance.now());
    const onReveal = (event.target as Element | null)?.closest?.('.topbar-reveal') !== null;
    if (!(topBarHidden && onReveal)) peekTopBar(p);
    if (mode === 'float' && conchAtLayout(p.x, p.y)) {
      weatherTag.textContent = CONCH.tip;
      weatherTag.setAttribute('aria-label', CONCH.tip);
      weatherTag.dataset['tip'] = CONCH.tip;
      selectedPondFish = null;
      return;
    }
    if (!inScene(p) || pond.pellets.length) { weatherTag.textContent = '抬头看水'; weatherTag.setAttribute('aria-label', '抬头看水'); delete weatherTag.dataset['tip']; selectedPondFish = null; return; }
    selectedPondFish = pond.focusNearest(p.x, p.y);
    const info = selectedPondFish.koi;
    const extra = info ? ` · ${selectedPondFish.gate ? '' : `${KOI_STAGE_LABELS[info.stage]} · `}${koiAgeText(info.seconds)} · ${koiCountdownText(info.seconds)}` : '';
    const lookSuffix = selectedPondFish.mood ? ' · 抬头看着水面' : '';
    weatherTag.setAttribute('aria-label', `认识它：${selectedPondFish.name}${lookSuffix}`); weatherTag.dataset['tip'] = `认识它：${selectedPondFish.name}${lookSuffix}`; weatherTag.textContent = `${selectedPondFish.name}${lookSuffix} · ${selectedPondFish.latin}${extra}`;
  }, { passive: true });
  scene.addEventListener('pointerleave', () => { peekTopBar(null); clearPointerPresence(); });
  pasteButton.addEventListener('click', () => { pasteButton.disabled = true; pasteButton.classList.add('loading'); void bridge.pasteFiles('bulk').then(async result => { setShelf(await bridge.readShelf()); notify(result.skipped ? `拾取完成，跳过 ${result.skipped} 项` : result.shelf.length ? '已选择文件；存入副本需要你点一下。' : '剪贴板里还没有可用的文件引用。'); }).catch(e => { if (!bridge.isTauri()) notify('浏览器预览只展示示例文件。使用桌面版可以读取文件引用。'); else notify(String(e)); }).finally(() => { pasteButton.disabled = false; pasteButton.classList.remove('loading'); }); });
  stageButton.addEventListener('click', () => { const pendingStage = [...selected]; if (!pendingStage.length) return; stageButton.disabled = true; void (async () => { for (const id of pendingStage) { try { await bridge.stageFiles([id]); } catch (e) { notify(String(e)); } } setShelf(await bridge.readShelf()); await audio.tone('soft'); refreshShelf(); })(); });
  allCopy.addEventListener('click', () => void bridge.copyText(shelf.map(file => `${file.name} (${fixed(file.size ?? -1)})`).join('\n')).then(() => notify('已复制文件清单（名称和大小），不含文件内容。')).catch(e => notify(String(e))));
  scene.addEventListener('pointerdown', event => {
    if (event.button !== 0 || event.target !== canvas) return;
    const p = toLogical(event);
    if (p.y < 0 || inLoftBand(event)) return;
    if (conchAtLayout(p.x, p.y)) { void openConch(); return; }
    if (p.x < 8 || p.x > 312 || p.y > 264 || (p.y < 57 && !pond.gateVisible())) return;
    const outcome = pond.tap(p.x, p.y);
    if (outcome.kind === 'spot' || (outcome.kind === 'water' && outcome.hid)) recordTankCare('habitat');
    if (outcome.kind === 'spot' && outcome.action === 'called') gainRapport(4);
    if (outcome.kind === 'gate') {
      if (outcome.action === 'leap' && reduced()) pond.finishLeapNow();
      const text = gateCopy(outcome); if (text) notify(text);
    } else if (outcome.kind === 'pillar') {
      if (outcome.action === 'summoned') notify('阿曜听见了，朝盘龙柱游去，绕着它盘旋而上。');
      else notify(koi.unlocked ? '缸里还没有守护龙；到设置里请出「阿曜」，它就会来盘这根柱子。' : '阿曜还没解锁；养一条龙鲤，开着鱼缸满 1 小时，它就会来。');
    } else if (outcome.kind === 'spot') {
      const label = SPOT_BY_ID[outcome.spot].label;
      const who = outcome.occupant;
      if (outcome.action === 'called' && who) notify(`${who}听见了，朝「${label}」游去。`);
      else if (outcome.action === 'poke' && who) notify(`${who}从「${label}」里游了出来。`);
      else if (outcome.action === 'wait' && who) notify(`${who}正朝「${label}」游过去。`);
      else if (outcome.action === 'leaving' && who) notify(`${who}正从「${label}」里游出来。`);
      else if (outcome.blocked) notify(`${outcome.blocked}个头太大，「${label}」装不下它。`);
      else notify(`「${label}」空着，稍后再叫一位居民来。`);
    } else if (outcome.hid) {
      notify(`${outcome.hid.name}吓了一跳，一头钻进了「${SPOT_BY_ID[outcome.hid.spot].label}」。`);
    }
    drainPond();
    void audio.tone('ripple'); nextFrame();
  });
  const toggleWater = (): void => {
    settings = { ...settings, showWater: !settings.showWater };
    void bridge.saveSettings(settings);
    notify(settings.showWater ? '已打开青蓝水体、光束与水流。' : '已隐藏水体，恢复透明背景。');
    nextFrame();
  };
  const toggleClock = (): void => {
    settings = { ...settings, showClock: !settings.showClock };
    void bridge.saveSettings(settings);
    updateHeader();
    notify(settings.showClock ? '已显示鱼缸时间。' : '已隐藏鱼缸时间，右键可再次显示。');
    nextFrame();
  };
  // ---- Pointer-driven hover ----
  // CSS :hover can get stuck on one item in a frameless always-on-top WebKit
  // window. Resolve the hovered target from live pointer coordinates instead,
  // so both the right-click menu highlight and the toolbar descriptions follow
  // the mouse reliably.
  const railTip = el('div', { class: 'rail-tip', role: 'tooltip', 'aria-hidden': 'true' });
  root.append(railTip);
  const HOVERABLE = '.menu-item:not(:disabled), .ivory-btn[data-tip], .rail-toggle[data-tip], .weather-tag';
  let hoveredElement: Element | null = null;
  const setHovered = (next: Element | null): void => {
    if (hoveredElement === next) return;
    hoveredElement?.classList.remove('is-hovered');
    hoveredElement = next;
    hoveredElement?.classList.add('is-hovered');
    const tip = next?.getAttribute('data-tip');
    if (next && tip) {
      railTip.textContent = tip;
      railTip.classList.add('show');
      railTip.setAttribute('aria-hidden', 'false');
      const box = next.getBoundingClientRect();
      const width = railTip.offsetWidth;
      const height = railTip.offsetHeight;
      const left = Math.round(Math.max(6, Math.min(box.left + box.width / 2 - width / 2, window.innerWidth - width - 6)));
      const above = box.top - height - 8;
      const top = Math.round(above >= 6 ? above : Math.min(box.bottom + 8, window.innerHeight - height - 6));
      railTip.style.left = `${left}px`;
      railTip.style.top = `${top}px`;
    } else {
      railTip.classList.remove('show');
      railTip.setAttribute('aria-hidden', 'true');
    }
  };
  const syncHover = (x: number, y: number): void => {
    const hit = document.elementFromPoint(x, y);
    setHovered(hit?.closest(HOVERABLE) ?? null);
  };
  window.addEventListener('pointermove', event => {
    syncHover(event.clientX, event.clientY);
    syncDragArm(!inLoftBand(event) && dragAllowed(document.elementFromPoint(event.clientX, event.clientY)));
  }, { passive: true });
  document.documentElement.addEventListener('pointerleave', () => { setHovered(null); syncDragArm(false); clearPointerPresence(); });
  window.addEventListener('blur', () => { setHovered(null); syncDragArm(false); clearPointerPresence(); });

  // ---- Right-click menu: every tank action is reachable in one place ----
  type MenuEntry = { label: string; hint?: string; checked?: boolean; disabled?: boolean; action: () => void };
  const menuEntries = (): MenuEntry[] => [
    { label: '撒一小撮鱼食', hint: 'F', disabled: feedButton.disabled, action: feed },
    { label: settings.sound ? '关闭水声' : '开启水声', hint: 'M', checked: settings.sound, action: amp },
    { label: settings.showWater ? '隐藏鱼缸里的水' : '显示鱼缸里的水', checked: settings.showWater, action: toggleWater },
    { label: settings.showClock ? '隐藏时间' : '显示时间', checked: settings.showClock, action: toggleClock },
    { label: '认识附近的小家伙', action: () => weatherTag.click() },
    { label: '物种志 · 图鉴与造景', action: () => void bridge.openSpeciesWindow().catch(e => notify(String(e))) },
    { label: '潮汐专注', hint: 'T', action: () => { openFocus(); } },
    { label: mixerOpen ? '关闭潮声混音' : '打开潮声混音', hint: '⇧M', action: () => { if (mixerOpen) closeMixer(); else openMixer(); } },
    { label: '神奇海螺', hint: 'G', action: () => { void openConch(); } },
    { label: mode === 'shelved' ? '合上潮汐匣 · 回到鱼缸' : '打开潮汐匣', checked: mode === 'shelved', action: () => setMode(mode === 'float' ? 'shelved' : 'float') },
    ...(mode === 'shelved' ? [
      { label: '从剪贴板拾取', disabled: pasteButton.disabled, action: () => pasteButton.click() },
      { label: '复制文件清单', disabled: allCopy.disabled, action: () => allCopy.click() },
    ] : []),
    { label: '打开鱼缸客户端页面', action: () => void bridge.windowAction('openClient').catch(e => notify(String(e))) },
    ...(!isClient ? [{ label: '切换窗口层级（置顶）', checked: layer.effective !== 'normal', action: () => void changeLayer() }] : []),
    { label: '日常与设置', action: () => void bridge.windowAction('openSettings').catch(e => notify(String(e))) },
    { label: railCollapsed ? '展开工具栏' : '收起工具栏', action: toggleRail },
    { label: isClient ? '关闭客户端窗口' : '收好鱼缸', hint: 'Esc', action: () => void bridge.windowAction('close').catch(e => notify(String(e))) },
  ];
  const closeMenu = (): void => { contextMenu.classList.remove('open'); contextMenu.setAttribute('aria-hidden', 'true'); setHovered(null); clearPointerPresence(); };
  const openMenu = (x: number, y: number): void => {
    setHovered(null);
    contextMenu.replaceChildren();
    for (const item of menuEntries()) {
      const btn = el('button', { type: 'button', class: 'menu-item', role: 'menuitem', disabled: item.disabled });
      btn.append(el('span', { class: 'menu-check' }, [item.checked ? '✓' : '']), el('span', { class: 'menu-label' }, [item.label]));
      if (item.hint) btn.append(el('span', { class: 'menu-hint' }, [item.hint]));
      btn.addEventListener('click', () => { closeMenu(); item.action(); });
      contextMenu.append(btn);
    }
    contextMenu.classList.add('open');
    contextMenu.setAttribute('aria-hidden', 'false');
    const rect = contextMenu.getBoundingClientRect();
    contextMenu.style.left = `${Math.round(Math.max(4, Math.min(x, window.innerWidth - rect.width - 4)))}px`;
    contextMenu.style.top = `${Math.round(Math.max(4, Math.min(y, window.innerHeight - rect.height - 4)))}px`;
    syncHover(x, y);
  };
  root.addEventListener('contextmenu', event => {
    event.preventDefault();
    cancelPress();
    clearPointerPresence();
    openMenu(event.clientX, event.clientY);
  });
  document.addEventListener('pointerdown', event => {
    if (contextMenu.classList.contains('open') && !contextMenu.contains(event.target as Node)) closeMenu();
  });
  // Instant drag: `syncDragArm` already reflected the hover target before the
  // press, so the native monitor starts dragging on LeftMouseDown itself. The
  // fallback command only matters on non-macOS platforms.
  root.addEventListener('pointerdown', event => {
    const allowed = event.button === 0 && dragAllowed(event.target);
    syncDragArm(allowed);
    if (allowed) void bridge.beginTankDrag().catch(e => bridge.reportUiIssue('settings', e));
  });
  const keyHandle = (event: KeyboardEvent) => {
    if (event.key === 'Escape' && contextMenu.classList.contains('open')) { closeMenu(); return; }
    if (event.repeat || event.isComposing) return;
    const key = event.key.toLowerCase();
    if ((event.metaKey || event.ctrlKey) && !event.altKey && key === 'k') { event.preventDefault(); void openPalette('actions'); return; }
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement || (event.target instanceof HTMLElement && event.target.isContentEditable)) return;
    if (key === 'f') feed();
    else if (key === 'm' && event.shiftKey) { event.preventDefault(); if (mixerOpen) closeMixer(); else openMixer(); }
    else if (key === 'm') amp();
    else if (key === 't') { event.preventDefault(); if (focusSheetOpen) closeFocus(); else openFocus(); }
    else if (key === 'c') { event.preventDefault(); void openPalette('clipboard'); }
    else if (key === 'g') { event.preventDefault(); void openConch(); }
    else if (key === 's') { event.preventDefault(); setMode(mode === 'float' ? 'shelved' : 'float'); }
    else if (key === '?' || (key === '/' && event.shiftKey)) { event.preventDefault(); void openPalette('actions'); }
    else if (key === 'escape') { if (mixerOpen) closeMixer(); else if (paletteOpen) closePalette(); else if (focusSheetOpen) closeFocus(); else setMode('float'); }
  };
  window.addEventListener('keydown', keyHandle);
  const pointerIdle = (event: PointerEvent) => { const seconds = Math.floor(event.detail); hintSmall = seconds > 0 ? seconds : null; updateHeader(); };
  window.addEventListener('pointermove', pointerIdle, { passive: true });
  const tema = window.setInterval(() => { updateHeader(); maybeDailyFish(); refreshWeatherIfStale(); }, 20000);
  const clockTick = window.setInterval(tickClock, 1000);
  const unlisten: (() => void | Promise<void>)[] = [];
  unlisten.push(await bridge.onSnapshot(s => { snapshot = s; applyHabitat(true); nextFrame(); }), await bridge.onShelf(s => { if (document.activeElement?.closest('.shelf-rows') && s.length === shelf.length) return; setShelf(s); }));
  unlisten.push(await bridge.onPorterDrag((active, count) => {
    shell.dataset['drop'] = active ? 'on' : 'off';
    dropVeil.hidden = !active;
    dropVeil.querySelector('strong')!.textContent = count > 1 ? `${t('drop.prompt')} (${count})` : t('drop.prompt');
  }), await bridge.onPorterDrop(notice => {
    shell.dataset['drop'] = 'off';
    dropVeil.hidden = true;
    if (notice.accepted) {
      setMode('shelved');
      recordFileDrops(localDay(new Date()), notice.count);
      notify(t('drop.accepted', { count: notice.count }));
      if (notice.skipped) window.setTimeout(() => announceDrawer(t('drop.skipped', { count: notice.skipped })), 300);
    } else {
      notify(t('drop.failed'));
    }
  }));
  // A copy lands in the drawer live; the tank stays in whatever view it was in.
  unlisten.push(await bridge.onClipboardHistory(rows => {
    const previous = clipStateCache?.count ?? 0;
    clipStateCache = { paused: clipStateCache?.paused ?? false, watching: clipStateCache?.watching ?? true, count: Math.max(rows.length, previous) };
    setDrawerTab('clipboard');
    refreshClipboard(rows, clipStateCache);
    const offered = offerClipboardQuick(rows[0]);
    // The conch bubble is the one calm notice for a fresh copy; the top strip stays quiet then.
    if (rows.length && !offered) notify(mode === 'shelved' ? '新文字已加入剪贴板。' : '文字已复制，打开潮汐匣查看。');
  }));
  unlisten.push(await bridge.onTankScale(scale => {
    petScale = bridge.clampTankScale(scale); syncScale(false);
  }));
  unlisten.push(await bridge.onSettingsChanged(next => {
    const selection = clampResidentSelection(next.tankResidents);
    settings = { ...settings, tankResidents: selection };
    if (typeof next.autoLocateIp === 'boolean') settings.autoLocateIp = next.autoLocateIp;
    if (typeof next.autoWeather === 'boolean') settings.autoWeather = next.autoWeather;
    // A place chosen or refreshed in the settings window applies to the tank at once.
    void bridge.weatherState().then(state => { applyWeatherState(state); autoLocateIfNeeded(state); }).catch(() => {});
    if (typeof next.reducedMotion === 'boolean') { settings.reducedMotion = next.reducedMotion; applyReducedMotion(); }
    if (typeof next.hardwareMapping === 'boolean') settings.hardwareMapping = next.hardwareMapping;
    if (typeof next.railCollapsed === 'boolean') { settings.railCollapsed = next.railCollapsed; applyRail(isClient ? railCollapsed : next.railCollapsed); }
    if (typeof next.showWater === 'boolean') { settings.showWater = next.showWater; nextFrame(); }
    if (typeof next.showClock === 'boolean') { settings.showClock = next.showClock; applyClockVisibility(); }
    if (typeof next.topBarHidden === 'boolean') { settings.topBarHidden = next.topBarHidden; applyTopBar(next.topBarHidden); }
    if (next.soundMix) { settings.soundMix = next.soundMix; audio.set({ enabled: settings.sound, ambient: settings.ambient, mix: next.soundMix }); if (mixerOpen) renderMixer(); }
    if (typeof next.typingCompanion === 'boolean') { settings.typingCompanion = next.typingCompanion; void syncTyping(); }
    if (typeof next.fishWhisper === 'boolean') settings.fishWhisper = next.fishWhisper;
    if (typeof next.fishWhisperModel === 'boolean') settings.fishWhisperModel = next.fishWhisperModel;
    if (typeof next.clipboardQuick === 'boolean') { settings.clipboardQuick = next.clipboardQuick; if (!next.clipboardQuick) hideClipQuick(); }
    applyResidents(selection);
    updateHeader();
    window.setTimeout(maybeDailyFish, 0);
    nextFrame();
  }));
  unlisten.push(await bridge.onKoiLeapPrepared(() => {
    pond.setReplayReady(true);
    if (pond.gateReady()) notify(GATE_READY_NOTICE);
    nextFrame();
  }));
  unlisten.push(await bridge.onKoiChanged(() => { void bridge.koiState().then(state => { koi = state; pond.setKoiState(koi.seconds, koi.unlocked); }).catch(e => bridge.reportUiIssue('settings', e)); }));
  unlisten.push(await bridge.onCodexChanged(() => { void bridge.loadCodex().then(applyCodexState).catch(e => bridge.reportUiIssue('settings', e)); }));
  unlisten.push(await bridge.onEvolutionCinematic(playEvolutionCinematic));
  unlisten.push(await bridge.onSceneryChanged(() => { void bridge.loadSceneryWorkspace().then(next => applySceneryState(activeScenery(next))).catch(e => bridge.reportUiIssue('settings', e)); }));
  unlisten.push(await bridge.onProgress(progress => { notify(progress.state === 'ready' ? '已经复制到匣内暂存。' : progress.state === 'done' ? '副本已经安稳入匣。' : `这一份没有放好：${progress.state}`); }));
  const applyConchStatus = (next: ConchStatus) => {
    conchStatus = next; renderConchEntry();
    window.setTimeout(maybeDailyFish, 0);
    window.setTimeout(maybeShowConchHint, 900);
  };
  unlisten.push(await bridge.onConchStatusChanged(applyConchStatus), await bridge.onConchBusy(busy => { conchBusy = busy; renderConchEntry(); }));
  unlisten.push(await bridge.onOpenTankMixer(openMixer));
  unlisten.push(await bridge.onTypingMilestone(onTypingMilestone));
  window.addEventListener('lantern-mock-sample', () => { snapshot = { ...snapshot, cpuPercent: 72, memoryPercent: 58, revision: snapshot.revision + 1, sampledAt: new Date().toISOString() }; applyHabitat(true); nextFrame(); });
  document.addEventListener('visibilitychange', () => { if (document.hidden) { pond.cancelLeap(); flushProgress(); void syncTyping(); } else { maybeDropGolden(); maybeDailyFish(); void syncTyping(); nextFrame(); } });
  if (bridge.isTauri()) { notify('鱼缸已经就位。'); void bridge.getSnapshot().then(s => { document.documentElement.dataset['nativeSnapshot'] = String(s.revision); }).catch(e => bridge.reportUiIssue('sample', e)); }
  window.addEventListener('beforeunload', () => { flushProgress(); audio.shutdown(); pixiAtmosphere?.destroy(); cancelAnimationFrame(raf); cancelAnimationFrame(dragRegionFrame); dragObserver?.disconnect(); conchPreview?.remove(); evolutionOverlay?.remove(); window.removeEventListener('resize', queueDragRegionSync); window.removeEventListener('keydown', keyHandle); window.removeEventListener('pointermove', pointerIdle); window.clearInterval(motionTick); window.clearInterval(tema); window.clearInterval(clockTick); window.clearTimeout(noticeTimer); window.clearTimeout(drawerNoticeTimer); window.clearTimeout(feedTimer); window.clearTimeout(peekTimer); window.clearTimeout(bannerTimer); window.clearTimeout(evolutionOverlayTimer); window.clearTimeout(dailyFishTimer); window.clearTimeout(conchHintTimer); window.clearTimeout(clipQuickTimer); void bridge.setTankDragRegions([]); for (const stop of unlisten) void stop(); }, { once: true });
  try {
    snapshot = await bridge.getSnapshot(); environment = await bridge.getEnvironment(); settings = await bridge.readSettings();
    void bridge.weatherState().then(state => { applyWeatherState(state); autoLocateIfNeeded(state); }).catch(() => {});
    conchStatus = await bridge.getConchStatus();
    koi = await bridge.koiState(); companion = rollCompanionDay(await bridge.companionState(), localDay(new Date()));
    bridge.reportUiIssue('boot', `mounted revision ${snapshot.revision}`);
  } catch (e) { bridge.reportUiIssue('boot', e); notify(`暂时未读到系统数据：${String(e)}`); }
  pond.setKoiState(koi.seconds, koi.unlocked);
  petScale = bridge.clampTankScale(settings.tankScale);
  applyRail(isClient ? false : settings.railCollapsed);
  applyReducedMotion();
  renderConchEntry();
  syncLoftPass();
  applyTopBar(settings.topBarHidden);
  audio.set({ enabled: settings.sound, ambient: settings.ambient, mix: settings.soundMix });
  renderMixer();
  void syncTyping();
  applyResidents(settings.tankResidents, false);
  try { codex = await bridge.loadCodex(); await applyCodexState(codex); }
  catch (e) { bridge.reportUiIssue('settings', e); }
  try { applySceneryState(activeScenery(await bridge.loadSceneryWorkspace())); }
  catch (e) { bridge.reportUiIssue('settings', e); }
  pond.drainEvents();
  window.setTimeout(maybeDailyFish, 5000);
  window.setTimeout(maybeShowConchHint, 7000);
  renderStats();
  if (pond.gateReady()) notify(GATE_READY_NOTICE);
  // The native window is already sized and placed by configure(); startup only
  // syncs CSS here so a reload never moves a manually positioned tank.
  syncScale(false);
  applyHabitat(true); nextFrame(); void bridge.sampleNow().catch(e => notify(String(e)));
  const currentLayerCheck = ++layerOperation;
  void bridge.currentLayer().then(state => { if (currentLayerCheck === layerOperation) showLayer(state); }).catch(() => { if (currentLayerCheck === layerOperation) showLayer({ effective: 'unknown', requested: true, detail: 'error' }); });
  shell.dataset['ready'] = 'on';
}

const tankCSS = `
/* ============================================================================
   Lantern Tide · tank window styles (deep-sea design system)
   Layout: an 80px transparent loft band on top (40 logical px at 2×) where a
   few residents come up to play, a fixed 44px notice band, the 640×560
   aquarium scaled by --tank-scale, and a compact 30px status bar below it.
   ============================================================================ */
.tide-root {
  position: relative; width: 640px; height: calc(var(--loft-h) + 560px + 74px / var(--tank-scale));
  overflow: hidden; isolation: isolate; --tank-scale: 1; --client-zoom: 2; --loft-h: 80px;
  color: var(--salt-100); font-family: var(--font-ui); font-size: 12px; line-height: 1.4;
  -webkit-font-smoothing: antialiased; transform: scale(var(--tank-scale)); transform-origin: 0 0;
}
.tide-root *, .tide-root *::before, .tide-root *::after { box-sizing: border-box; }
.tide-root button { appearance: none; border: 0; color: inherit; font: inherit; }
.tide-root [hidden] { display: none !important; }
.tide-root .icon { display: block; }
.tide-root :focus-visible { outline: calc(2px / var(--tank-scale)) solid var(--ocean-400); outline-offset: calc(2px / var(--tank-scale)); }

.aquarium { position: absolute; left: 0; top: calc(var(--loft-h) + 44px / var(--tank-scale)); width: 640px; height: 560px; z-index: 0; pointer-events: none; }
.aquarium canvas { position: absolute; left: 0; top: 0; width: 100%; height: 100%; pointer-events: auto; image-rendering: pixelated; user-select: none; -webkit-user-drag: none; touch-action: manipulation; }
/* The main canvas reaches up through the transparent activity band above the tank; overlays stay in the tank box. */
.aquarium canvas:not(.pixi-atmosphere) { top: calc(-1 * var(--loft-h)); height: calc(100% + var(--loft-h)); }
.aquarium canvas.pixi-atmosphere { z-index: 0; pointer-events: none; }
.tank-top { position: absolute; inset: 0; pointer-events: none; }

/* ---- Top HUD: brand plate on the left, light status clock in the right corner ---- */
.hud-bar { position: absolute; top: 14px; left: 14px; right: 14px; display: flex; align-items: flex-start; justify-content: space-between; gap: 10px; pointer-events: none; }
.hud-bar .clock-plate { position: absolute; top: 0; right: 0; }
.plate { order: 0; min-height: 44px; display: flex; align-items: center; gap: 9px; padding: 4px 12px 4px 4px; background: var(--glass-bg-strong); border: calc(1px / var(--tank-scale)) solid var(--line-2); border-radius: calc(10px / var(--tank-scale)); box-shadow: var(--shadow-1); pointer-events: auto; cursor: grab; -webkit-backdrop-filter: blur(8px); backdrop-filter: blur(8px); }
.monogram { display: block; width: 32px; height: 32px; flex-shrink: 0; line-height: 0; }
.monogram .brand-mark { display: block; width: 32px; height: 32px; }
.brand-kicker { display: block; font: 400 8px/1.25 var(--font-pixel); letter-spacing: 1px; color: var(--tide-300); padding-top: 1px; }
.brand-name { display: block; font-family: var(--font-ui); font-weight: 600; font-size: 13px; letter-spacing: 1.5px; line-height: 1.35; color: var(--salt-100); }

.clock-plate { order: 1; position: relative; display: flex; flex-direction: column; align-items: center; gap: 0; padding: 0; background: var(--glass-bg-strong); border: calc(1px / var(--tank-scale)) solid var(--line-2); border-radius: calc(10px / var(--tank-scale)); box-shadow: var(--shadow-1); white-space: nowrap; pointer-events: none; -webkit-backdrop-filter: blur(8px); backdrop-filter: blur(8px); }
.clock-face { position: relative; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 2px; width: 100%; padding: 6px 12px; border: 0; border-radius: calc(10px / var(--tank-scale)); background: transparent; color: inherit; pointer-events: auto; cursor: pointer; transition: background .16s ease; }
.clock-face:hover { background: var(--ocean-tint); }
.clock-face.on { background: var(--ocean-tint); }
.clock-face:focus-visible { outline-offset: calc(-2px / var(--tank-scale)); }
.clock-time { display: block; font: 600 13px/1 var(--font-ui); font-variant-numeric: tabular-nums; letter-spacing: .3px; color: var(--salt-100); }
.clock-date { display: block; font: 400 9.5px/1 var(--font-ui); font-variant-numeric: tabular-nums; letter-spacing: .2px; color: var(--tide-300); }
.clock-focus { display: inline-flex; align-items: center; gap: 4px; margin-top: 2px; font: 500 10px/1.15 var(--font-ui); font-variant-numeric: tabular-nums; color: var(--salt-200); white-space: nowrap; }
.clock-focus::before { content: ''; width: 5px; height: 5px; flex-shrink: 0; border-radius: 50%; background: var(--ocean-400); }
.clock-face[data-focus='paused'] .clock-focus { color: var(--tide-300); }
.clock-face[data-focus='paused'] .clock-focus::before { background: transparent; box-shadow: inset 0 0 0 1.5px var(--pearl-300); }
.clock-progress { display: block; width: 100%; height: 2px; margin-top: 3px; border-radius: 999px; background: var(--line-1); overflow: hidden; }
.clock-progress i { display: block; width: 100%; height: 100%; background: var(--ocean-400); transform-origin: left center; transform: scaleX(0); transition: transform .45s linear; }
.clock-face[data-focus='paused'] .clock-progress i { background: var(--pearl-300); }
.tide-root[data-gate='on'] .clock-face { visibility: hidden; }
.tide-root[data-gate='on'] .clock-plate:not(:has(.pet-stats)) { background: transparent; border-color: transparent; box-shadow: none; -webkit-backdrop-filter: none; backdrop-filter: none; }
.pet-stats { display: none; flex-direction: column; align-items: center; justify-content: center; gap: calc(1px / var(--tank-scale)); margin: 0; padding: calc(1px / var(--tank-scale)) calc(6px / var(--tank-scale)) calc(4px / var(--tank-scale)); max-width: 100%; background: none; border: 0; font: 500 calc(8px / var(--tank-scale))/1.2 var(--font-ui); font-variant-numeric: tabular-nums; letter-spacing: 0; color: var(--tide-300); white-space: nowrap; pointer-events: auto; cursor: pointer; transition: color .14s ease; text-shadow: 0 1px 2px rgba(2, 10, 18, .8); }
.tide-root[data-size='pet'] .pet-stats { display: flex; }
.pet-run { color: var(--salt-200); }
.pet-days { color: var(--pearl-300); }
.pet-stats:hover, .pet-stats:focus-visible { color: var(--salt-100); }
.pet-stats:hover .pet-run, .pet-stats:focus-visible .pet-run { color: var(--salt-100); }

.gate-prompt { display: none; position: absolute; left: 50%; top: calc(100% + 8px); translate: -50% 0; z-index: 4; min-height: 30px; padding: 6px 12px; align-items: center; justify-content: center; gap: 8px; color: var(--pearl-300); background: var(--glass-bg-strong); border: calc(1px / var(--tank-scale)) solid rgba(233, 196, 122, .6) !important; border-radius: 999px; box-shadow: var(--shadow-2); white-space: nowrap; pointer-events: auto; cursor: pointer; transition: background .14s ease, color .14s ease, translate .14s ease; -webkit-backdrop-filter: blur(8px); backdrop-filter: blur(8px); }
.tide-root[data-gate-ready='on'] .gate-prompt { display: flex; }
.gate-prompt:hover { color: #f8e7c4; background: rgba(24, 54, 74, .96); }
.gate-prompt:active { translate: -50% 1px; }
.gate-prompt-title { font: 600 11px/1 var(--font-ui); letter-spacing: 1px; }
.gate-prompt-hint { padding-left: 8px; border-left: 1px solid rgba(233, 196, 122, .35); font: 400 9.5px/1 var(--font-ui); color: var(--tide-300); letter-spacing: .3px; }

/* ---- Calm tidings + caption + weather tag ---- */
.state-plate { position: absolute; left: 14px; top: 64px; display: flex; align-items: center; gap: 6px; padding: 4px 9px; font-family: var(--font-ui); font-size: 10.5px; letter-spacing: .1px; color: var(--salt-200); background: var(--glass-bg); border: 1px solid var(--line-1); border-radius: 8px; pointer-events: auto; cursor: pointer; text-align: left; transition: border-color .14s ease, color .14s ease, background .14s ease; }
.state-plate:hover, .state-plate[aria-expanded='true'] { border-color: rgba(84, 185, 211, .45); color: var(--salt-100); background: var(--glass-bg-strong); }
.led { width: 6px; height: 6px; display: block; border-radius: 50%; background: var(--reef-300); box-shadow: 0 0 0 3px rgba(140, 217, 209, .14); flex-shrink: 0; }
.state-copy { display: flex; flex-direction: column; gap: 2px; }
.state-read { color: var(--salt-200); }
.state-stats { font-size: 9.5px; color: var(--tide-300); font-variant-numeric: tabular-nums; white-space: nowrap; }
.state-detail { display: none; position: absolute; left: 0; top: calc(100% + 6px); z-index: 12; min-width: 212px; max-width: 302px; flex-direction: column; gap: 4px; padding: 8px 10px; background: var(--glass-bg-strong); border: 1px solid var(--line-2); border-radius: 10px; box-shadow: var(--shadow-2); color: var(--salt-200); pointer-events: none; -webkit-backdrop-filter: blur(10px); backdrop-filter: blur(10px); }
.state-plate:hover .state-detail, .state-plate:focus-visible .state-detail, .state-plate[aria-expanded='true'] .state-detail { display: flex; }
.state-detail span { display: block; font: 400 10px/1.5 var(--font-ui); letter-spacing: .1px; white-space: nowrap; }

.aquarium-caption { position: absolute; left: 14px; top: 106px; width: 204px; display: flex; align-items: flex-start; padding: 7px 10px; background: var(--glass-bg); border: 1px solid var(--line-1); border-radius: 10px; box-shadow: var(--shadow-1); pointer-events: none; }
.caption-rule { display: none; }
.tide-line { font-family: var(--font-ui); font-size: 11px; letter-spacing: .2px; color: var(--salt-200); margin: 0; line-height: 1.6; white-space: pre-line; }

.weather-tag { position: absolute; left: 14px; bottom: 58px; display: flex; align-items: center; gap: 6px; max-width: 230px; padding: 5px 10px; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; text-align: left; background: var(--glass-bg-strong); border: 1px solid var(--line-1); border-radius: 999px; box-shadow: var(--shadow-1); color: var(--tide-300); font: 500 10.5px/1.3 var(--font-ui); letter-spacing: .2px; pointer-events: auto; cursor: pointer; transition: border-color .14s ease, color .14s ease; -webkit-backdrop-filter: blur(8px); backdrop-filter: blur(8px); }
.weather-tag::before { content: ''; width: 6px; height: 6px; flex-shrink: 0; border-radius: 50%; background: var(--ocean-400); opacity: .85; }
.weather-tag.is-hovered, .weather-tag:hover { border-color: rgba(84, 185, 211, .5); color: var(--salt-100); }

/* ---- Leftover detached upstream controls stay out of the layout ---- */
.top-controls, .topbar-reveal { display: none !important; }

/* ---- Bottom care rail ---- */
.tank-rail { position: absolute; z-index: 6; left: 14px; right: auto; bottom: 14px; display: flex; flex-direction: row; justify-content: flex-start; align-items: center; padding: 5px 7px; background: var(--glass-bg-strong); border: 1px solid var(--line-2); border-radius: 14px; box-shadow: var(--shadow-2); pointer-events: auto; -webkit-backdrop-filter: blur(10px); backdrop-filter: blur(10px); transition: translate .18s ease, opacity .14s ease; }
.tide-root[data-rail='collapsed'] .tank-rail { display: none; }
.rail-actions { display: flex; flex-direction: row; align-items: center; gap: 2px; }
.rail-gap { width: 0; height: 14px; border: 0; border-left: 1px solid var(--line-2); margin: 0 5px; }
.ivory-btn { appearance: none; position: relative; width: 32px; height: 32px; padding: 8px; display: grid; place-items: center; background: transparent; border-radius: 9px; color: var(--tide-300); transition: background .14s ease, color .14s ease, box-shadow .14s ease; }
.ivory-btn .icon { width: 16px; height: 16px; }
.ivory-btn.is-hovered, .ivory-btn:hover { background: var(--ocean-tint); color: var(--salt-100); }
.ivory-btn:active { transform: translateY(1px); }
.ivory-btn.on, .ivory-btn[aria-pressed='true'] { color: var(--ocean-400); background: var(--ocean-tint-strong); box-shadow: inset 0 0 0 1px rgba(84, 185, 211, .45); }
.feed-btn { color: var(--pearl-300); background: var(--pearl-tint); box-shadow: inset 0 0 0 1px rgba(233, 196, 122, .26); }
.feed-btn.is-hovered, .feed-btn:hover { color: #f6dfae; background: rgba(233, 196, 122, .2); }
.feed-btn.cooling, .feed-btn.cooling.is-hovered, .feed-btn.cooling:hover, .feed-btn.cooling:active { opacity: .42; color: var(--pearl-300); background: var(--pearl-tint); box-shadow: inset 0 0 0 1px rgba(233, 196, 122, .16); transform: none; cursor: progress; }
.conch-btn .icon { width: 17px; height: 17px; }

/* Compact fold control sits at the right end of the status bar and never moves when folded. */
.rail-toggle { position: static; flex: 0 0 auto; margin-left: calc(4px / var(--tank-scale)); min-width: calc(72px / var(--tank-scale)); height: calc(24px / var(--tank-scale)); padding: 0 calc(9px / var(--tank-scale)); display: inline-flex; align-items: center; justify-content: center; gap: calc(4px / var(--tank-scale)); background: rgba(24, 54, 74, .58); border: calc(1px / var(--tank-scale)) solid var(--line-1); border-radius: 999px; color: var(--salt-200); font: 500 calc(10px / var(--tank-scale))/1 var(--font-ui); letter-spacing: .2px; cursor: pointer; pointer-events: auto; transition: background .14s ease, color .14s ease, border-color .14s ease; }
.rail-toggle-icon, .rail-toggle-icon .icon { display: block; width: calc(11px / var(--tank-scale)); height: calc(11px / var(--tank-scale)); }
.rail-toggle-label { white-space: nowrap; }
.rail-toggle.is-hovered, .rail-toggle:hover { background: var(--ocean-tint); border-color: var(--line-2); color: var(--salt-100); }
.rail-toggle:active { background: var(--ocean-tint-strong); }
.rail-toggle:focus-visible { outline-offset: calc(-2px / var(--tank-scale)); }
.tide-root[data-rail='collapsed'] .rail-toggle { color: var(--ocean-400); background: var(--ocean-tint); border-color: rgba(84, 185, 211, .34); }
.tide-root[data-mode='shelved'] .rail-toggle,
.tide-root[data-mode='shelved'] .tank-rail,
.tide-root[data-mode='shelved'] .weather-tag,
.tide-root[data-mode='shelved'] .tank-tip,
.tide-root[data-mode='shelved'] .metrics-panel,
.tide-root[data-mode='shelved'] .hud-bar,
.tide-root[data-mode='shelved'] .state-plate,
.tide-root[data-mode='shelved'] .aquarium-caption { opacity: 0; pointer-events: none; }

/* Pointer-driven toolbar descriptions (positioned by JS, clamped inside the window). */
.rail-tip { position: fixed; z-index: 40; display: none; max-width: min(280px, calc(100vw - 12px)); padding: 6px 10px; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; background: var(--glass-bg-strong); border: 1px solid var(--line-2); border-radius: 8px; box-shadow: var(--shadow-2); color: var(--salt-100); font: 400 11.5px/1.45 var(--font-ui); pointer-events: none; -webkit-backdrop-filter: blur(8px); backdrop-filter: blur(8px); }
.rail-tip.show { display: block; }
.tide-root[data-mode='shelved'] ~ .rail-tip { display: none !important; }

/* Behavior notices live in their own 44px band above the tank, never over the fish. */
.tank-tip { position: absolute; left: 0; top: 0; z-index: 8; width: 640px; height: calc(44px / var(--tank-scale)); max-width: none; padding: calc(3px / var(--tank-scale)) calc(12px / var(--tank-scale)); display: flex; align-items: center; justify-content: center; overflow: hidden; text-align: center; color: var(--salt-100); background: var(--glass-bg-strong); border-bottom: calc(1px / var(--tank-scale)) solid var(--line-1); border-radius: 0; box-shadow: none; font: 500 calc(11.5px / var(--tank-scale))/1.4 var(--font-ui); white-space: pre-line; opacity: 0; pointer-events: none; transition: opacity .14s ease; }
.tank-tip.show { opacity: 1; }

/* ---- Bottom live status bar: a quiet instrument strip under the tank ---- */
.metrics-panel { position: absolute; left: 0; top: calc(var(--loft-h) + 560px + 44px / var(--tank-scale)); width: 640px; height: calc(30px / var(--tank-scale)); z-index: 3; display: flex; align-items: stretch; overflow: hidden; padding: 0 calc(6px / var(--tank-scale)) 0 calc(4px / var(--tank-scale)); background: linear-gradient(180deg, rgba(13, 34, 52, .97) 0%, rgba(7, 19, 31, .985) 100%); border-top: calc(1px / var(--tank-scale)) solid var(--line-2); box-shadow: inset 0 calc(1px / var(--tank-scale)) 0 rgba(255, 255, 255, .04); color: var(--tide-300); pointer-events: auto; transition: opacity .14s ease; }
.metric-cell { position: relative; display: flex; align-items: center; justify-content: flex-start; gap: calc(5px / var(--tank-scale)); padding: 0 calc(10px / var(--tank-scale)); min-width: 0; white-space: nowrap; }
.metric-cell + .metric-cell::before { content: ''; position: absolute; left: 0; top: 50%; width: calc(1px / var(--tank-scale)); height: calc(11px / var(--tank-scale)); transform: translateY(-50%); background: var(--line-2); }
.metric-label { flex-shrink: 0; font: 500 calc(9.5px / var(--tank-scale))/1 var(--font-ui); letter-spacing: .5px; color: var(--tide-400); }
.metric-val { font: 600 calc(11.5px / var(--tank-scale))/1 var(--font-ui); font-variant-numeric: tabular-nums; letter-spacing: 0; color: var(--salt-100); white-space: nowrap; }
.metric-cell[data-level='none'] .metric-val { color: var(--tide-500); }
.metric-cell[data-level='mid'] .metric-val { color: var(--pearl-300); }
.metric-cell[data-level='high'] .metric-val { color: var(--coral-400); }
.metric-net { margin-left: auto; gap: calc(6px / var(--tank-scale)); }
.net-row { display: flex; align-items: center; gap: calc(8px / var(--tank-scale)); min-width: 0; overflow: hidden; }
.net-val { display: inline-flex; align-items: baseline; gap: calc(3px / var(--tank-scale)); font: 500 calc(10px / var(--tank-scale))/1 var(--font-ui); font-variant-numeric: tabular-nums; letter-spacing: 0; color: var(--salt-200); white-space: nowrap; }
.net-val + .net-val { color: var(--tide-300); }
.net-arrow { font-size: calc(9.5px / var(--tank-scale)); color: var(--ocean-400); }
.net-val + .net-val .net-arrow { color: var(--reef-300); }

/* ---- Conch entry: generous hit square, quiet hover ring, one-shot ripple ---- */
.conch-hit { position: absolute; z-index: 3; appearance: none; padding: 0; border: 0; border-radius: 50%; background: transparent; pointer-events: auto; cursor: pointer; transition: background .18s ease, box-shadow .18s ease; }
.conch-hit:hover { background: radial-gradient(circle, rgba(84, 185, 211, .18) 0%, rgba(84, 185, 211, 0) 68%); box-shadow: inset 0 0 0 calc(1px / var(--tank-scale)) rgba(84, 185, 211, .34); }
.conch-hit:active { background: radial-gradient(circle, rgba(84, 185, 211, .26) 0%, rgba(84, 185, 211, 0) 66%); }
.conch-hit:focus-visible { outline: calc(2px / var(--tank-scale)) solid var(--ocean-500); outline-offset: calc(-4px / var(--tank-scale)); }
/* Clipboard prompt: the shell warms up with a slow pearl halo until the bubble is dismissed. */
.conch-hit.attn { background: radial-gradient(circle, rgba(233, 196, 122, .3) 0%, rgba(233, 196, 122, 0) 70%); box-shadow: 0 0 0 calc(2px / var(--tank-scale)) rgba(233, 196, 122, .24), inset 0 0 0 calc(1.5px / var(--tank-scale)) rgba(233, 196, 122, .78); animation: conchCall 1.6s ease-in-out infinite; }
@keyframes conchCall {
  0%, 100% { box-shadow: 0 0 0 calc(2px / var(--tank-scale)) rgba(233, 196, 122, .24), inset 0 0 0 calc(1.5px / var(--tank-scale)) rgba(233, 196, 122, .78); }
  50% { box-shadow: 0 0 0 calc(7px / var(--tank-scale)) rgba(233, 196, 122, .07), inset 0 0 0 calc(1.5px / var(--tank-scale)) rgba(233, 196, 122, .5); }
}
.conch-ripple { position: absolute; left: 50%; top: 50%; width: calc(24px / var(--tank-scale)); height: calc(24px / var(--tank-scale)); margin: calc(-12px / var(--tank-scale)) 0 0 calc(-12px / var(--tank-scale)); border-radius: 50%; border: calc(2px / var(--tank-scale)) solid var(--ocean-400); opacity: 0; pointer-events: none; }
.conch-ripple.pulse { animation: conchRipple .72s cubic-bezier(.2, .7, .3, 1) 1; }
@keyframes conchRipple { 0% { transform: scale(.5); opacity: .9; } 100% { transform: scale(2.1); opacity: 0; } }
.conch-hint { position: absolute; z-index: 4; translate: -50% -100%; display: flex; align-items: center; gap: calc(6px / var(--tank-scale)); padding: calc(3px / var(--tank-scale)) calc(3px / var(--tank-scale)) calc(3px / var(--tank-scale)) calc(9px / var(--tank-scale)); background: var(--glass-bg-strong); border: calc(1px / var(--tank-scale)) solid rgba(84, 185, 211, .5); border-radius: 999px; box-shadow: var(--shadow-2); color: var(--salt-100); font: 500 calc(11px / var(--tank-scale))/1.2 var(--font-ui); white-space: nowrap; pointer-events: none; opacity: 0; transform: translateY(calc(3px / var(--tank-scale))); transition: opacity .18s ease, transform .22s ease; -webkit-backdrop-filter: blur(8px); backdrop-filter: blur(8px); }
.conch-hint.show { opacity: 1; transform: translateY(0); }
.conch-hint::after { content: ''; position: absolute; left: 50%; bottom: calc(-4px / var(--tank-scale)); width: calc(7px / var(--tank-scale)); height: calc(7px / var(--tank-scale)); margin-left: calc(-3.5px / var(--tank-scale)); background: var(--abyss-900); border-right: calc(1px / var(--tank-scale)) solid rgba(84, 185, 211, .5); border-bottom: calc(1px / var(--tank-scale)) solid rgba(84, 185, 211, .5); transform: rotate(45deg); }
.conch-hint-dot { width: calc(6px / var(--tank-scale)); height: calc(6px / var(--tank-scale)); flex-shrink: 0; border-radius: 50%; background: var(--ocean-400); }
.conch-hint-text { line-height: 1.2; }
.conch-hint-x { width: calc(18px / var(--tank-scale)); height: calc(18px / var(--tank-scale)); flex-shrink: 0; padding: 0; display: grid; place-items: center; border: 0; border-radius: 50%; background: transparent; color: var(--tide-300); font: 500 calc(13px / var(--tank-scale))/1 var(--font-ui); cursor: pointer; pointer-events: auto; }
.conch-hint-x:hover, .conch-hint-x:focus-visible { background: var(--ocean-tint); color: var(--salt-100); }
.conch-status { position: absolute; z-index: 3; display: none; align-items: center; gap: calc(4px / var(--tank-scale)); padding: calc(2px / var(--tank-scale)) calc(6px / var(--tank-scale)); border-radius: 999px; background: rgba(8, 21, 33, .78); border: 1px solid var(--line-1); color: var(--tide-300); font: 500 calc(9.5px / var(--tank-scale))/1.1 var(--font-ui); white-space: nowrap; pointer-events: none; }
.conch-status.available { display: inline-flex; }
.conch-status-dot { width: calc(5px / var(--tank-scale)); height: calc(5px / var(--tank-scale)); flex-shrink: 0; border-radius: 50%; background: var(--tide-400); }
.conch-status[data-state='connected'] { color: var(--salt-200); }
.conch-status[data-state='connected'] .conch-status-dot { background: var(--ocean-400); }
.conch-status[data-state='needs-check'] { color: var(--coral-400); }
.conch-status[data-state='needs-check'] .conch-status-dot { background: var(--coral-400); }
.conch-status[data-state='busy'] { color: var(--salt-100); }
.conch-status[data-state='busy'] .conch-status-dot { background: var(--reef-300); animation: conchBusyPulse 1.05s ease-in-out infinite; }
@keyframes conchBusyPulse { 0%, 100% { opacity: .35; transform: scale(.8); } 50% { opacity: 1; transform: scale(1); } }

/* ---- Fish inner voice: a small speech bubble anchored to the speaking fish ---- */
.fish-whisper { position: absolute; left: 0; top: 0; z-index: 15; display: flex; align-items: center; gap: calc(8px / var(--tank-scale)); max-width: calc(240px / var(--tank-scale)); padding: calc(8px / var(--tank-scale)) calc(7px / var(--tank-scale)) calc(8px / var(--tank-scale)) calc(10px / var(--tank-scale)); color: var(--salt-100); background: linear-gradient(180deg, rgba(16, 36, 53, .96), rgba(8, 21, 33, .96)); border: calc(1px / var(--tank-scale)) solid rgba(140, 217, 209, .36); border-radius: calc(14px / var(--tank-scale)); box-shadow: var(--shadow-2); font: 400 calc(12px / var(--tank-scale))/1.5 var(--font-ui); text-align: left; pointer-events: none; opacity: 0; transform: translateY(calc(4px / var(--tank-scale))) scale(.96); transition: opacity .18s ease, transform .26s cubic-bezier(.16, 1, .3, 1); -webkit-backdrop-filter: blur(8px); backdrop-filter: blur(8px); }
.fish-whisper.show { opacity: 1; transform: translateY(0) scale(1); }
.fish-whisper::after { content: ''; position: absolute; left: var(--whisper-tail, 24px); bottom: calc(-5.5px / var(--tank-scale)); width: calc(10px / var(--tank-scale)); height: calc(10px / var(--tank-scale)); background: var(--abyss-950); border-right: calc(1px / var(--tank-scale)) solid rgba(140, 217, 209, .36); border-bottom: calc(1px / var(--tank-scale)) solid rgba(140, 217, 209, .36); transform: rotate(45deg); border-bottom-right-radius: 2px; }
.fish-whisper[data-tail='right']::after { left: auto; right: var(--whisper-tail, 24px); }
.fish-whisper[data-place='below']::after { bottom: auto; top: calc(-5.5px / var(--tank-scale)); transform: rotate(225deg); border-bottom-right-radius: 0; border-top-left-radius: 2px; }
.fish-whisper::before { content: ''; position: absolute; right: calc(10px / var(--tank-scale)); top: calc(-10px / var(--tank-scale)); width: calc(3px / var(--tank-scale)); height: calc(3px / var(--tank-scale)); background: var(--pearl-300); box-shadow: calc(5px / var(--tank-scale)) calc(3px / var(--tank-scale)) 0 var(--reef-300), calc(-3px / var(--tank-scale)) calc(5px / var(--tank-scale)) 0 var(--pearl-300); opacity: 0; transform: translate3d(0, 4px, 0) scale(.5); }
.fish-whisper.show[data-source='model']::before { animation: whisperSpark 1.1s steps(3) 2 .3s forwards; }
.fish-whisper-icon { width: calc(18px / var(--tank-scale)); height: calc(14px / var(--tank-scale)); flex-shrink: 0; transform-origin: 50% 50%; }
.fish-whisper-icon svg { display: block; width: 100%; height: 100%; }
.fish-whisper.show[data-phase='showing'] .fish-whisper-icon { animation: whisperFish 1.7s steps(3) 2; }
.fish-whisper-copy { min-width: 0; flex: 1; overflow-wrap: anywhere; }
.fish-whisper-dots { display: inline-flex; align-items: center; gap: calc(2px / var(--tank-scale)); flex-shrink: 0; }
.fish-whisper-dots i { width: calc(3.5px / var(--tank-scale)); height: calc(3.5px / var(--tank-scale)); border-radius: 50%; background: var(--reef-300); opacity: .35; animation: whisperDot 1.2s ease-in-out infinite; }
.fish-whisper-dots i:nth-child(2) { animation-delay: .18s; }
.fish-whisper-dots i:nth-child(3) { animation-delay: .36s; }
.fish-whisper-close { width: calc(22px / var(--tank-scale)); height: calc(22px / var(--tank-scale)); flex-shrink: 0; display: grid; place-items: center; padding: 0; pointer-events: auto; border: calc(1px / var(--tank-scale)) solid var(--line-1); border-radius: 50%; background: transparent; color: var(--tide-300); font: 500 calc(13px / var(--tank-scale))/1 var(--font-ui); cursor: pointer; transition: background .14s ease, color .14s ease, border-color .14s ease; }
.fish-whisper-close:hover, .fish-whisper-close:focus-visible { background: var(--ocean-tint); border-color: rgba(84, 185, 211, .45); color: var(--salt-100); }
@keyframes whisperFish { 0%, 100% { transform: translate3d(0, 0, 0) rotate(0deg); } 35% { transform: translate3d(2px, -2px, 0) rotate(-5deg); } 68% { transform: translate3d(-1px, 1px, 0) rotate(3deg); } }
@keyframes whisperDot { 0%, 100% { opacity: .25; transform: scale(.8); } 50% { opacity: 1; transform: scale(1.15); } }
@keyframes whisperSpark { 0% { opacity: 0; transform: translate3d(0, 4px, 0) scale(.5); } 45% { opacity: 1; transform: translate3d(0, 0, 0) scale(1); } 100% { opacity: 0; transform: translate3d(0, -4px, 0) scale(.7); } }

/* ---- Clipboard prompt: a conch-attached bubble that asks before sending anything ---- */
.clip-quick { position: absolute; left: 0; top: 0; z-index: 16; display: flex; align-items: center; gap: calc(7px / var(--tank-scale)); max-width: calc(300px / var(--tank-scale)); padding: calc(9px / var(--tank-scale)) calc(8px / var(--tank-scale)) calc(9px / var(--tank-scale)) calc(10px / var(--tank-scale)); color: var(--salt-100); background: linear-gradient(180deg, rgba(16, 36, 53, .97), rgba(8, 21, 33, .97)); border: calc(1px / var(--tank-scale)) solid rgba(233, 196, 122, .52); border-radius: calc(14px / var(--tank-scale)); box-shadow: var(--shadow-2); font: 400 calc(10px / var(--tank-scale))/1.45 var(--font-ui); pointer-events: auto; opacity: 0; transform: translateY(calc(3px / var(--tank-scale))); transition: opacity .16s ease, transform .2s ease; -webkit-backdrop-filter: blur(10px); backdrop-filter: blur(10px); }
.clip-quick.show { opacity: 1; transform: translateY(0); }
.clip-quick::after { content: ''; position: absolute; left: var(--clip-tail, 50%); bottom: calc(-5px / var(--tank-scale)); width: calc(9px / var(--tank-scale)); height: calc(9px / var(--tank-scale)); margin-left: calc(-4.5px / var(--tank-scale)); background: var(--abyss-950); border-right: calc(1px / var(--tank-scale)) solid rgba(233, 196, 122, .52); border-bottom: calc(1px / var(--tank-scale)) solid rgba(233, 196, 122, .52); transform: rotate(45deg); }
.clip-quick-mark { width: calc(22px / var(--tank-scale)); height: calc(22px / var(--tank-scale)); flex-shrink: 0; display: grid; place-items: center; border-radius: 50%; background: rgba(233, 196, 122, .16); color: var(--pearl-300); }
.clip-quick-mark .icon { width: calc(14px / var(--tank-scale)); height: calc(14px / var(--tank-scale)); }
.clip-quick-copy { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: calc(1px / var(--tank-scale)); }
.clip-quick-title { display: block; font: 600 calc(11px / var(--tank-scale))/1.35 var(--font-ui); color: var(--salt-100); }
.clip-quick-text { display: block; min-width: 0; font-size: calc(10px / var(--tank-scale)); line-height: 1.45; color: var(--salt-200); overflow-wrap: anywhere; }
.clip-quick-action { flex-shrink: 0; align-self: center; padding: calc(6px / var(--tank-scale)) calc(10px / var(--tank-scale)); border: 0; border-radius: calc(8px / var(--tank-scale)); background: var(--ocean-500); color: var(--abyss-950); font: 600 calc(10.5px / var(--tank-scale))/1 var(--font-ui); white-space: nowrap; cursor: pointer; transition: background .14s ease; }
.clip-quick-action:hover { background: var(--ocean-400); }
.clip-quick-action:disabled { opacity: .55; cursor: progress; }
.clip-quick-close { flex-shrink: 0; align-self: center; width: calc(22px / var(--tank-scale)); height: calc(22px / var(--tank-scale)); padding: 0; display: grid; place-items: center; border: 0; border-radius: 50%; background: transparent; color: var(--tide-300); font: 500 calc(13px / var(--tank-scale))/1 var(--font-ui); cursor: pointer; }
.clip-quick-close:hover, .clip-quick-close:focus-visible { background: var(--ocean-tint); color: var(--salt-100); }
.tide-root[data-view='client'] .clip-quick { left: 50%; top: 14%; translate: -50% 0; }
.tide-root[data-view='client'] .clip-quick::after { display: none; }
.tide-root[data-mode='shelved'] .clip-quick { opacity: 0; pointer-events: none; }

/* ---- Right-click menu ---- */
.tank-menu { position: fixed; z-index: 30; display: none; min-width: 196px; max-width: 240px; max-height: min(70vh, 340px); overflow-y: auto; padding: 5px; background: var(--glass-bg-strong); border: 1px solid var(--line-2); border-radius: 12px; box-shadow: var(--shadow-2); pointer-events: auto; scrollbar-width: thin; scrollbar-color: var(--ocean-600) transparent; -webkit-backdrop-filter: blur(12px); backdrop-filter: blur(12px); }
.tank-menu.open { display: flex; flex-direction: column; gap: 1px; }
.menu-item { appearance: none; display: flex; align-items: center; gap: 7px; width: 100%; padding: 6px 8px; background: transparent; border: 0; border-radius: 8px; color: var(--salt-100); font: 400 12px/1.45 var(--font-ui); text-align: left; cursor: pointer; white-space: nowrap; }
.menu-item.is-hovered:not(:disabled) { background: var(--ocean-tint); color: var(--salt-100); }
.menu-item:disabled { opacity: .42; cursor: default; }
.menu-check { width: 12px; flex-shrink: 0; color: var(--ocean-400); font-size: 11px; }
.menu-label { flex: 1; overflow: hidden; text-overflow: ellipsis; }
.menu-hint { font: 500 10px/1 var(--font-ui); font-variant-numeric: tabular-nums; color: var(--tide-400); border: 1px solid var(--line-1); padding: 2px 5px; border-radius: 5px; }

/* ---- Tide Shelf drawer (full-size panel inside the aquarium when shelved) ---- */
.shelf-drawer { display: none; position: absolute; left: 14px; top: calc(var(--loft-h) + 58px / var(--tank-scale)); width: 612px; height: 532px; transform: none; z-index: 2; flex-direction: column; overflow: hidden; padding: 16px 20px; color: var(--salt-100); background: linear-gradient(180deg, #102435 0%, #0a1c2b 100%); border: 1px solid var(--line-2); border-radius: 16px; box-shadow: var(--shadow-3); }
.tide-root[data-mode='shelved'] .shelf-drawer { display: flex; }
/* The drawer covers the tank only; clip away the upper band so no frozen visitor lingers above it. */
.tide-root[data-mode='shelved'] .aquarium canvas:not(.pixi-atmosphere) { clip-path: inset(var(--loft-h) 0 0 0); }
.drawer-head { display: flex; align-items: center; gap: 12px; margin-bottom: 10px; padding-right: 54px; flex-shrink: 0; }
.drawer-symbol { display: grid; place-items: center; align-content: center; width: 44px; height: 46px; color: var(--ocean-400); background: var(--ocean-tint); border: 1px solid rgba(84, 185, 211, .32); border-radius: 12px; font: 600 22px/1.1 var(--font-ui); }
.drawer-symbol small { margin-top: 3px; font: 400 7px/1 var(--font-pixel); letter-spacing: .8px; color: var(--tide-300); }
.drawer-heading { min-width: 0; }
.drawer-title-line { display: flex; align-items: center; gap: 12px; }
.drawer-title { font-family: var(--font-ui); font-size: 22px; line-height: 1.2; font-weight: 600; letter-spacing: 2px; color: var(--salt-100); touch-action: manipulation; }
.drawer-count { font: 600 11px/1 var(--font-ui); font-variant-numeric: tabular-nums; color: var(--ocean-400); padding: 4px 8px; border: 1px solid rgba(84, 185, 211, .3); background: var(--ocean-tint); border-radius: 999px; letter-spacing: .4px; }
.drawer-english { display: block; margin-top: 4px; font: 400 11.5px/1.4 var(--font-ui); color: var(--tide-300); letter-spacing: .4px; }
.drawer-english b { font: 400 9px/1 var(--font-pixel); letter-spacing: 1.3px; color: var(--reef-300); margin-right: 5px; }
.drawer-back { position: absolute; right: 12px; top: 12px; width: 36px; height: 36px; display: grid; place-items: center; padding: 8px; border-radius: 10px; background: var(--abyss-800) !important; border: 1px solid var(--line-2) !important; color: var(--tide-300); box-shadow: none; cursor: pointer; transition: background .14s ease, color .14s ease, border-color .14s ease; }
.drawer-back:hover { background: var(--ocean-tint-strong) !important; border-color: rgba(84, 185, 211, .5) !important; color: var(--salt-100); }
.drawer-back .icon { width: 18px; height: 18px; }
.drawer-tabs { display: flex; gap: 4px; padding: 3px; margin-bottom: 8px; flex-shrink: 0; background: var(--abyss-950); border: 1px solid var(--line-1); border-radius: 12px; }
.drawer-tab { flex: 1; height: 30px; padding: 0 8px; display: flex; align-items: center; justify-content: center; gap: 7px; color: var(--tide-300); background: transparent; border: 0 !important; border-radius: 9px; box-shadow: none; font: 500 12px/1 var(--font-ui); letter-spacing: .3px; cursor: pointer; transition: background .14s ease, color .14s ease; }
.drawer-tab:hover { color: var(--salt-100); }
.drawer-tab[aria-selected='true'] { color: var(--salt-100); background: var(--ocean-tint-strong); box-shadow: inset 0 0 0 1px rgba(84, 185, 211, .45); }
.drawer-tab-count { min-width: 18px; padding: 2px 5px; border-radius: 999px; color: var(--tide-300); background: var(--abyss-800); font: 500 9.5px/1 var(--font-ui); font-variant-numeric: tabular-nums; letter-spacing: 0; text-align: center; }
.drawer-tab[aria-selected='true'] .drawer-tab-count { color: var(--abyss-950); background: var(--ocean-400); }
.drawer-panels { position: relative; flex: 1; min-height: 0; }
.drawer-panel { height: 100%; min-height: 0; }
.file-panel, .clip-panel { display: flex; flex-direction: column; }
.clip-panel { gap: 4px; }

.clip-rows { list-style: none; margin: 0; padding: 0 2px 0 0; display: flex; flex-direction: column; gap: 8px; flex: 1; min-height: 0; overflow-y: auto; scrollbar-width: thin; scrollbar-color: var(--ocean-600) transparent; }
.clip-row { display: flex; align-items: center; gap: 10px; flex-shrink: 0; min-height: 50px; padding: 8px 10px; border: 1px solid var(--line-1); border-radius: 12px; background: var(--abyss-850); transition: background .14s ease, border-color .14s ease; }
.clip-row:hover { background: var(--abyss-800); border-color: rgba(84, 185, 211, .4); }
.clip-copy { flex: 1; min-width: 0; overflow: hidden; }
.clip-copy p { margin: 0; font: 400 13px/1.45 var(--font-ui); color: var(--salt-100); white-space: normal; overflow-wrap: anywhere; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.clip-copy span { display: block; margin-top: 3px; font: 400 11px/1.3 var(--font-ui); color: var(--tide-300); letter-spacing: .2px; }
.clip-actions { display: flex; align-items: center; flex-shrink: 0; gap: 4px; }
.clip-act { flex-shrink: 0; min-height: 30px; padding: 6px 10px; border: 1px solid var(--line-2); border-radius: 8px; background: transparent; color: var(--salt-200); font: 500 12px/1 var(--font-ui); cursor: pointer; transition: background .14s ease, border-color .14s ease, color .14s ease; }
.clip-act:hover:not(:disabled) { background: var(--ocean-tint); border-color: rgba(84, 185, 211, .55); color: var(--salt-100); }
.clip-act:active:not(:disabled) { translate: 0 1px; }
.clip-act.quiet { border-color: transparent; background: transparent; color: var(--tide-400); }
.clip-act.quiet:hover:not(:disabled) { color: var(--coral-400); background: var(--coral-tint); border-color: transparent; }
.clip-act:disabled { opacity: .45; cursor: progress; }
.clip-empty { padding: 16px 8px; font: 400 12.5px/1.7 var(--font-ui); color: var(--tide-400); text-align: center; }
.clip-more { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-shrink: 0; padding: 3px 2px 0; font: 400 11px/1.5 var(--font-ui); color: var(--tide-400); }

.shelf-rows { display: flex; flex-direction: column; gap: 8px; list-style: none; padding: 0; margin: 0 0 12px; overflow: auto; flex: 1; min-height: 80px; scrollbar-width: thin; scrollbar-color: var(--ocean-600) transparent; }
.shelf-row { display: flex; align-items: center; gap: 12px; min-height: 60px; padding: 11px 13px; border: 1px solid var(--line-1); border-radius: 12px; background: var(--abyss-850); }
.shelf-row:hover { background: var(--abyss-800); border-color: rgba(84, 185, 211, .4); }
.shelf-row input[type='checkbox'] { appearance: none; width: 20px; height: 20px; margin: 0 2px 0 0; flex-shrink: 0; display: grid; place-items: center; border: 1px solid var(--line-3); border-radius: 6px; background: var(--abyss-950); cursor: pointer; }
.shelf-row input[type='checkbox']:checked { background: var(--ocean-500); border-color: var(--ocean-400); }
.shelf-row input[type='checkbox']:disabled { opacity: .5; }
.shelf-row input[type='checkbox']:checked::before { content: ''; width: 12px; height: 12px; background: var(--abyss-950); clip-path: polygon(14% 44%, 0 65%, 50% 100%, 100% 16%, 80% 0%, 43% 62%); }
.file-glyph { color: var(--ocean-400); width: 26px; height: 26px; flex-shrink: 0; display: grid; place-items: center; }
.file-glyph .icon { width: 18px; height: 18px; }
.file-text { flex: 1; overflow: hidden; display: flex; flex-direction: column; gap: 4px; }
.file-text strong { white-space: nowrap; text-overflow: ellipsis; overflow: hidden; font-weight: 500; color: var(--salt-100); font-size: 14px; }
.file-text > span { font-size: 11.5px; color: var(--tide-300); letter-spacing: .3px; }
.copy-file, .remove-file { width: 32px; height: 32px; display: grid; place-items: center; padding: 7px !important; border-radius: 8px; color: var(--tide-300); background: transparent !important; }
.copy-file .icon, .remove-file .icon { width: 18px; height: 18px; }
.copy-file:hover, .remove-file:hover { color: var(--ocean-400); background: var(--ocean-tint) !important; box-shadow: inset 0 0 0 1px rgba(84, 185, 211, .35); }
.shelf-empty { display: flex; flex-direction: column; justify-content: center; align-items: center; row-gap: 10px; height: 100%; min-height: 160px; text-align: center; color: var(--tide-300); }
.shelf-empty .empty-glyph { width: 52px; height: 52px; display: grid; place-items: center; border: 1px dashed var(--line-3); background: var(--abyss-950); border-radius: 14px; font: 400 28px/1 var(--font-ui); color: var(--ocean-400); }
.shelf-empty p { margin: 0; font: 600 19px/1.4 var(--font-ui); color: var(--salt-100); letter-spacing: 1px; }
.shelf-empty > span:last-child { font-size: 12.5px; line-height: 1.8; letter-spacing: .15px; }
.drawer-foot { display: flex; align-items: center; gap: 14px; flex-shrink: 0; margin-top: 8px; }
.shelf-actions { display: flex; gap: 10px; align-items: center; }
.ink-btn { padding: 9px 14px; border-radius: 10px; background: transparent !important; color: var(--salt-200); border: 1px solid var(--line-2) !important; box-shadow: none; font: 500 12.5px/1.2 var(--font-ui); letter-spacing: .3px; cursor: pointer; transition: background .14s ease, border-color .14s ease, color .14s ease; }
.ink-btn:hover { background: var(--ocean-tint) !important; border-color: rgba(84, 185, 211, .55) !important; color: var(--salt-100); }
.ink-btn:active { transform: translateY(1px); }
.ink-btn.solidify-btn { background: var(--ocean-500) !important; color: var(--abyss-950); border-color: var(--ocean-400) !important; font-weight: 600; padding: 9px 16px; display: flex; gap: 8px; align-items: center; }
.ink-btn.solidify-btn:hover { background: var(--ocean-400) !important; color: var(--abyss-950); }
.ink-btn.solidify-btn small { font-size: 11px; opacity: .75; }
.quiet-text-btn { background: none; border: none; color: var(--tide-300); font: 400 11.5px/1.3 var(--font-ui); padding: 8px 2px; border-bottom: 1px solid var(--line-2); margin-left: auto; white-space: nowrap; cursor: pointer; transition: color .14s ease, border-color .14s ease; }
.quiet-text-btn:hover { color: var(--ocean-400); border-color: rgba(84, 185, 211, .5); }
.clip-foot { display: flex; flex: 1; align-items: center; justify-content: space-between; gap: 10px; }
.drawer-foot-note { font: 400 11px/1.3 var(--font-ui); color: var(--tide-400); letter-spacing: .2px; }
.clip-settings-btn { margin-left: 0; }
.drawer-status { position: absolute; left: 16px; right: 16px; bottom: 56px; z-index: 4; margin: 0; padding: 8px 10px; color: var(--salt-100); background: var(--glass-bg-strong); border: 1px solid rgba(84, 185, 211, .45); border-radius: 10px; box-shadow: var(--shadow-2); font: 500 11px/1.4 var(--font-ui); text-align: center; opacity: 0; translate: 0 4px; pointer-events: none; transition: opacity .14s ease, translate .14s ease; -webkit-backdrop-filter: blur(10px); backdrop-filter: blur(10px); }
.drawer-status.show { opacity: 1; translate: 0 0; }

/* ---- Tide Focus sheet ---- */
.focus-sheet { display: none; position: absolute; left: 14px; top: 14px; width: calc(50% - 14px); height: calc(50% - 14px); transform: scale(2); transform-origin: 0 0; z-index: 6; padding: 18px 20px; flex-direction: column; align-items: center; justify-content: center; gap: 10px; color: var(--salt-100); background: radial-gradient(120% 90% at 50% 0%, #18364a 0%, var(--abyss-900) 58%); border: 1px solid var(--line-2); border-radius: 16px; box-shadow: var(--shadow-3); }
.tide-root[data-focus='on'] .focus-sheet { display: flex; }
.focus-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; width: 100%; }
.focus-title { display: block; font: 600 19px/1.25 var(--font-ui); letter-spacing: 1.5px; color: var(--salt-100); }
.focus-sub { margin: 5px 0 0; max-width: 210px; font: 400 10.5px/1.55 var(--font-ui); color: var(--tide-300); }
.focus-close, .palette-close, .mixer-sheet-close { width: 28px; height: 28px; flex-shrink: 0; display: grid; place-items: center; padding: 0; border: 1px solid var(--line-2); border-radius: 8px; background: transparent; color: var(--tide-300); font: 500 15px/1 var(--font-ui); cursor: pointer; transition: background .14s ease, color .14s ease; }
.focus-close:hover, .palette-close:hover, .mixer-sheet-close:hover { background: var(--ocean-tint); color: var(--salt-100); }
.focus-durations { display: inline-flex; gap: 2px; padding: 2px; border: 1px solid var(--line-1); border-radius: 11px; background: var(--abyss-950); }
.focus-duration { position: relative; cursor: pointer; }
.focus-duration input { position: absolute; inset: 0; opacity: 0; margin: 0; cursor: pointer; }
.focus-duration span { display: block; min-width: 58px; padding: 7px 10px; border-radius: 8px; text-align: center; font: 500 11.5px/1 var(--font-ui); font-variant-numeric: tabular-nums; color: var(--tide-300); pointer-events: none; transition: background .14s ease, color .14s ease; }
.focus-duration input:checked + span { color: var(--salt-100); background: var(--ocean-tint-strong); box-shadow: inset 0 0 0 1px rgba(84, 185, 211, .5); font-weight: 600; }
.focus-duration input:focus-visible + span { outline: 2px solid var(--ocean-400); outline-offset: 1px; }
.focus-duration input:disabled + span { opacity: .45; }
.focus-time { font: 600 38px/1 var(--font-ui); letter-spacing: -.5px; font-variant-numeric: tabular-nums; color: var(--salt-100); }
.focus-actions { display: flex; gap: 8px; align-items: center; }
.focus-primary, .focus-cancel { min-height: 34px; padding: 8px 16px; border-radius: 10px; font: 600 12px/1 var(--font-ui); cursor: pointer; transition: background .14s ease, color .14s ease, border-color .14s ease; }
.focus-primary { background: var(--ocean-500); color: var(--abyss-950); border: 1px solid var(--ocean-400); box-shadow: var(--shadow-1); }
.focus-primary:hover { background: var(--ocean-400); }
.focus-primary:active { translate: 0 1px; }
.focus-cancel { background: rgba(8, 21, 33, .35); color: var(--salt-200); border: 1px solid var(--line-3); }
.focus-cancel:hover { background: var(--ocean-tint); color: var(--salt-100); }
.focus-glow { width: 100%; max-width: 240px; }
.focus-glow-label { display: block; margin-bottom: 5px; font: 500 10.5px/1.3 var(--font-ui); color: var(--reef-300); text-align: center; }
.focus-glow-bar { height: 6px; border-radius: 999px; border: 1px solid var(--line-1); background: var(--abyss-950); overflow: hidden; }
.focus-glow-bar i { display: block; width: 100%; height: 100%; background: linear-gradient(90deg, var(--pearl-300), #f6dfae); transform: scaleX(0); transform-origin: left center; transition: transform .3s ease; }
.focus-status { min-height: 16px; margin: 0; font: 400 10.5px/1.45 var(--font-ui); color: var(--tide-300); text-align: center; }

/* ---- Tide Palette sheet ---- */
.palette-sheet { display: none; position: absolute; left: 14px; top: 14px; width: calc(50% - 14px); height: calc(50% - 14px); transform: scale(2); transform-origin: 0 0; z-index: 8; padding: 14px; flex-direction: column; gap: 8px; color: var(--salt-100); background: linear-gradient(180deg, #102435 0%, #0a1c2b 100%); border: 1px solid var(--line-2); border-radius: 16px; box-shadow: var(--shadow-3); }
.tide-root[data-palette='on'] .palette-sheet { display: flex; }
.palette-head { display: flex; align-items: center; justify-content: space-between; }
.palette-title { font: 600 17px/1.2 var(--font-ui); letter-spacing: 1px; color: var(--salt-100); }
.palette-tabs { display: flex; gap: 2px; padding: 2px; border: 1px solid var(--line-1); border-radius: 11px; background: var(--abyss-950); }
.palette-tab { flex: 1; min-height: 28px; border: 0; border-radius: 8px; background: transparent; color: var(--tide-300); font: 500 11.5px/1 var(--font-ui); cursor: pointer; transition: background .14s ease, color .14s ease; }
.palette-tab[aria-selected='true'] { color: var(--salt-100); background: var(--ocean-tint-strong); box-shadow: inset 0 0 0 1px rgba(84, 185, 211, .5); font-weight: 600; }
.palette-search { width: 100%; min-height: 34px; padding: 8px 10px; border: 1px solid var(--line-2); border-radius: 10px; background: var(--abyss-950); color: var(--salt-100); font: 400 12px/1.3 var(--font-ui); outline: none; }
.palette-search::placeholder { color: var(--tide-500); }
.palette-search:focus, .palette-search:focus-visible { outline: none; border-color: var(--ocean-500); box-shadow: var(--focus-ring); }
.palette-list { flex: 1; min-height: 0; overflow-y: auto; display: flex; flex-direction: column; gap: 5px; scrollbar-width: thin; scrollbar-color: var(--ocean-600) transparent; }
.palette-row { width: 100%; min-height: 44px; padding: 7px 10px; border: 1px solid var(--line-1); border-radius: 10px; background: var(--abyss-850); color: var(--salt-100); text-align: left; cursor: pointer; transition: background .14s ease, border-color .14s ease; }
.palette-row[aria-selected='true'], .palette-row:hover { border-color: rgba(84, 185, 211, .55); background: var(--abyss-800); }
.palette-row strong { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font: 600 12px/1.35 var(--font-ui); color: var(--salt-100); }
.palette-row small { display: block; margin-top: 3px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font: 400 10.5px/1.3 var(--font-ui); color: var(--tide-300); }
.palette-empty { margin: auto; padding: 20px 10px; text-align: center; font: 400 11.5px/1.6 var(--font-ui); color: var(--tide-400); }
.palette-status { min-height: 14px; margin: 0; text-align: center; font: 400 10.5px/1.35 var(--font-ui); color: var(--reef-300); }

/* ---- Tide Audio mixer sheet ---- */
.mixer-sheet { display: none; position: absolute; left: 14px; top: 14px; width: calc(50% - 14px); height: calc(50% - 14px); transform: scale(2); transform-origin: 0 0; z-index: 9; padding: 12px 14px; flex-direction: column; gap: 7px; color: var(--salt-100); background: linear-gradient(180deg, #102435 0%, #0a1c2b 100%); border: 1px solid var(--line-2); border-radius: 16px; box-shadow: var(--shadow-3); }
.tide-root[data-mixer='on'] .mixer-sheet { display: flex; }
.mixer-sheet-head { display: flex; align-items: center; gap: 7px; }
.mixer-sheet-title { margin-right: auto; font: 600 17px/1.2 var(--font-ui); letter-spacing: 1px; color: var(--salt-100); }
.mixer-sheet-toggle { min-height: 28px; padding: 0 10px; border: 1px solid var(--line-2); border-radius: 8px; background: transparent; color: var(--salt-200); font: 500 11px/1 var(--font-ui); cursor: pointer; transition: background .14s ease, color .14s ease; }
.mixer-sheet-toggle:hover { background: var(--ocean-tint); color: var(--salt-100); }
.mixer-sheet-toggle[aria-pressed='true'] { background: var(--ocean-tint-strong); color: var(--salt-100); box-shadow: inset 0 0 0 1px rgba(84, 185, 211, .5); font-weight: 600; }
.mixer-sheet-presets { display: flex; flex-wrap: wrap; gap: 4px; }
.mixer-sheet-preset { padding: 5px 8px; border: 1px solid var(--line-1); border-radius: 8px; background: var(--abyss-950); color: var(--tide-300); font: 500 10.5px/1 var(--font-ui); cursor: pointer; transition: background .14s ease, color .14s ease, border-color .14s ease; }
.mixer-sheet-preset:hover { color: var(--salt-100); border-color: var(--line-3); }
.mixer-sheet-preset[aria-pressed='true'] { color: var(--salt-100); background: var(--ocean-tint-strong); border-color: rgba(84, 185, 211, .55); font-weight: 600; }
.mixer-sheet-channels { display: flex; flex-direction: column; gap: 2px; }
.mixer-sheet-row { display: grid; grid-template-columns: 72px minmax(0, 1fr) 26px; gap: 6px; align-items: center; min-height: 21px; font: 400 10.5px/1 var(--font-ui); color: var(--salt-200); }
.mixer-sheet-row input[type='range'] { width: 100%; height: 14px; accent-color: var(--ocean-500); }
.mixer-sheet-row output { text-align: right; font: 500 10px/1 var(--font-ui); font-variant-numeric: tabular-nums; color: var(--reef-300); }
.mixer-sheet-foot { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-top: auto; padding-top: 6px; border-top: 1px solid var(--line-1); font: 400 10px/1.25 var(--font-ui); color: var(--tide-300); }
.mixer-sheet-warm-row { display: flex; align-items: center; gap: 5px; }
.mixer-sheet-warm { max-width: 82px; border: 1px solid var(--line-2); border-radius: 6px; background: var(--abyss-950); color: var(--salt-100); font: 400 10.5px/1.2 var(--font-ui); }
.mixer-sheet-feedback { display: flex; align-items: center; gap: 4px; white-space: nowrap; }
.mixer-sheet-feedback input { accent-color: var(--ocean-500); }
html[data-font='latin'] .mixer-sheet-row { grid-template-columns: 86px minmax(0, 1fr) 26px; }

/* ---- Dragon Gate ritual remnants: drop veil, ascension banner, evolution beat ---- */
.drop-veil { position: absolute; left: 50%; top: 50%; translate: -50% -50%; z-index: 18; width: min(62%, 330px); padding: 15px 18px; display: flex; align-items: center; justify-content: center; gap: 12px; text-align: left; color: var(--salt-100); background: var(--glass-bg-strong); border: 1px solid rgba(84, 185, 211, .5); border-radius: 16px; box-shadow: var(--shadow-3); pointer-events: none; -webkit-backdrop-filter: blur(10px); backdrop-filter: blur(10px); }
.drop-veil strong { font: 500 11.5px/1.5 var(--font-ui); letter-spacing: .3px; }
.drop-bottle { display: grid; place-items: center; width: 28px; height: 36px; flex-shrink: 0; color: var(--ocean-400); background: var(--ocean-tint); border: 1px solid rgba(84, 185, 211, .4); border-radius: 8px; font: 16px/1 var(--font-ui); }
.tide-root[data-drop='on'] .drop-veil { animation: dropFloat .7s ease-in-out infinite alternate; }
@keyframes dropFloat { from { translate: -50% calc(-50% - 3px); } to { translate: -50% calc(-50% + 3px); } }

.gate-banner { position: absolute; left: 50%; top: 124px; translate: -50% 0; z-index: 8; display: none; flex-direction: column; align-items: center; gap: 5px; padding: 12px 20px; color: var(--salt-100); background: var(--glass-bg-strong); border: 1px solid rgba(233, 196, 122, .55); border-radius: 14px; box-shadow: var(--shadow-2); text-align: center; cursor: pointer; -webkit-backdrop-filter: blur(10px); backdrop-filter: blur(10px); }
.gate-banner.show { display: flex; }
.banner-title { font: 600 20px/1.2 var(--font-ui); letter-spacing: 4px; color: var(--pearl-300); }
.banner-line { font: 400 12px/1.5 var(--font-ui); color: var(--salt-200); }
.banner-sub { font: 400 10.5px/1.5 var(--font-ui); color: var(--tide-300); }

.evolution-cinematic { position: absolute; inset: 0; z-index: 9; display: grid; place-items: center; overflow: hidden; pointer-events: none; }
.evo-flash { position: absolute; inset: 0; background: #fff6d8; opacity: 0; }
.evo-bolt { position: absolute; inset: 0; opacity: 0; }
.evo-bolt svg { display: block; width: 100%; height: 100%; }
.evo-sparks { position: absolute; left: 50%; top: 48%; width: 0; height: 0; }
.evo-sparks i { position: absolute; left: 0; top: 0; width: 4px; height: 4px; opacity: 0; }
.evo-label { position: absolute; left: 50%; top: 62%; translate: -50% 0; min-width: 190px; max-width: 280px; display: grid; gap: 3px; padding: 10px 16px; text-align: center; background: var(--glass-bg-strong); border: 1px solid rgba(233, 196, 122, .6); border-radius: 14px; box-shadow: var(--shadow-2); opacity: 0; }
.evo-label strong { color: var(--pearl-300); font: 600 15px/1.3 var(--font-ui); letter-spacing: 1px; }
.evo-label span { color: var(--tide-300); font: 400 10.5px/1.4 var(--font-ui); }
.evolution-cinematic.strike .evo-flash { animation: evo-flash .62s steps(5) both; }
.evolution-cinematic.strike .evo-bolt { animation: evo-bolt 1.08s steps(1) both; }
.evolution-cinematic.strike .evo-sparks i { animation: evo-spark .82s steps(8) both; animation-delay: calc(.34s + var(--delay, 0ms)); }
.evolution-cinematic.strike .evo-label { animation: evo-label 1.32s steps(6) .35s both; }
@keyframes evo-flash { 0% { opacity: 0; } 8% { opacity: .8; } 18% { opacity: .08; } 30% { opacity: .42; } 44%, 100% { opacity: 0; } }
@keyframes evo-bolt { 0% { opacity: 0; } 5% { opacity: 1; } 11% { opacity: .1; } 16% { opacity: 1; } 36% { opacity: .78; } 55%, 100% { opacity: 0; } }
@keyframes evo-spark { 0% { opacity: 0; transform: translate(0, 0) scale(1); } 16% { opacity: 1; } 100% { opacity: 0; transform: translate(var(--dx, 0), var(--dy, 0)) scale(.4); } }
@keyframes evo-label { 0% { opacity: 0; transform: translateY(8px); } 16%, 78% { opacity: 1; transform: translateY(0); } 100% { opacity: 0; transform: translateY(-4px); } }

/* ---- Pet mode (0.5×): keep physical legibility for the compact HUD, rail and status bar ---- */
.tide-root[data-size='pet'] .plate,
.tide-root[data-size='pet'] .state-plate,
.tide-root[data-size='pet'] .aquarium-caption { position: absolute; width: 1px; height: 1px; padding: 0; border: 0; overflow: hidden; clip-path: inset(50%); opacity: 0; pointer-events: none; }
.tide-root[data-size='pet'] .hud-bar { top: calc(8px / var(--tank-scale)); left: calc(8px / var(--tank-scale)); right: calc(8px / var(--tank-scale)); gap: calc(6px / var(--tank-scale)); }
.tide-root[data-size='pet'] .clock-plate { max-width: calc(99px / var(--tank-scale)); border-radius: calc(10px / var(--tank-scale)); border-width: calc(1px / var(--tank-scale)); }
.tide-root[data-size='pet'] .clock-face { gap: calc(1px / var(--tank-scale)); max-width: 100%; padding: calc(4px / var(--tank-scale)) calc(8px / var(--tank-scale)); border-radius: calc(10px / var(--tank-scale)); }
.tide-root[data-size='pet'] .clock-time { font-size: calc(11px / var(--tank-scale)); letter-spacing: 0; }
.tide-root[data-size='pet'] .clock-date { font-size: calc(8.5px / var(--tank-scale)); letter-spacing: 0; }
.tide-root[data-size='pet'] .clock-focus { gap: calc(3px / var(--tank-scale)); margin-top: calc(1px / var(--tank-scale)); font-size: calc(8.5px / var(--tank-scale)); max-width: 100%; overflow: hidden; text-overflow: ellipsis; }
.tide-root[data-size='pet'] .clock-focus::before { width: calc(4px / var(--tank-scale)); height: calc(4px / var(--tank-scale)); }
.tide-root[data-size='pet'] .clock-progress { height: calc(2px / var(--tank-scale)); margin-top: calc(2px / var(--tank-scale)); }
.tide-root[data-size='pet'] .pet-stats { padding: calc(1px / var(--tank-scale)) calc(5px / var(--tank-scale)) calc(4px / var(--tank-scale)); }
.tide-root[data-size='pet'][data-gate-ready='on'] .pet-stats { display: none; }
.tide-root[data-size='pet'][data-gate='on'] .clock-plate { background: transparent; border-color: transparent; box-shadow: none; -webkit-backdrop-filter: none; backdrop-filter: none; }
.tide-root[data-size='pet'][data-gate='on'] .clock-face { display: none; }
.tide-root[data-size='pet'] .gate-prompt { top: calc(100% + calc(5px / var(--tank-scale))); min-height: 0; padding: calc(4px / var(--tank-scale)) calc(8px / var(--tank-scale)); gap: calc(5px / var(--tank-scale)); border-width: calc(1px / var(--tank-scale)) !important; border-radius: 999px; box-shadow: var(--shadow-1); }
.tide-root[data-size='pet'] .gate-prompt-title { font-size: calc(9.5px / var(--tank-scale)); letter-spacing: calc(.4px / var(--tank-scale)); }
.tide-root[data-size='pet'] .gate-prompt-hint { padding-left: calc(5px / var(--tank-scale)); font-size: calc(8px / var(--tank-scale)); letter-spacing: 0; }
.tide-root[data-size='pet'] .weather-tag { left: calc(8px / var(--tank-scale)); bottom: calc(48px / var(--tank-scale)); gap: calc(5px / var(--tank-scale)); max-width: calc(240px / var(--tank-scale)); padding: calc(4px / var(--tank-scale)) calc(8px / var(--tank-scale)); border-width: calc(1px / var(--tank-scale)); font-size: calc(9.5px / var(--tank-scale)); opacity: 0; pointer-events: none; transition: opacity .18s ease; }
.tide-root[data-size='pet'] .weather-tag::before { width: calc(5px / var(--tank-scale)); height: calc(5px / var(--tank-scale)); }
.tide-root[data-size='pet']:hover .weather-tag { opacity: 1; pointer-events: auto; }
.tide-root[data-size='pet'] .tank-rail { left: calc(8px / var(--tank-scale)); right: auto; bottom: calc(8px / var(--tank-scale)); padding: calc(4px / var(--tank-scale)) calc(5px / var(--tank-scale)); border-radius: calc(12px / var(--tank-scale)); border-width: calc(1px / var(--tank-scale)); }
.tide-root[data-size='pet'] .rail-actions { gap: calc(1px / var(--tank-scale)); }
.tide-root[data-size='pet'] .ivory-btn { width: calc(26px / var(--tank-scale)); height: calc(26px / var(--tank-scale)); padding: calc(5px / var(--tank-scale)); border-radius: calc(8px / var(--tank-scale)); }
.tide-root[data-size='pet'] .ivory-btn .icon { width: calc(15px / var(--tank-scale)); height: calc(15px / var(--tank-scale)); }
.tide-root[data-size='pet'] .conch-btn .icon { width: calc(16px / var(--tank-scale)); height: calc(16px / var(--tank-scale)); }
.tide-root[data-size='pet'] .rail-gap { height: calc(14px / var(--tank-scale)); width: 0; margin: 0 calc(3px / var(--tank-scale)); border-left-width: calc(1px / var(--tank-scale)); }
.tide-root[data-size='pet'] .metrics-panel { padding: 0 calc(4px / var(--tank-scale)) 0 calc(2px / var(--tank-scale)); }
.tide-root[data-size='pet'] .metric-cell { gap: calc(3px / var(--tank-scale)); padding: 0 calc(5px / var(--tank-scale)); }
.tide-root[data-size='pet'] .metric-label { font-size: calc(8.5px / var(--tank-scale)); letter-spacing: 0; }
.tide-root[data-size='pet'] .metric-val { font-size: calc(10px / var(--tank-scale)); }
.tide-root[data-size='pet'] .metric-net { gap: calc(4px / var(--tank-scale)); }
.tide-root[data-size='pet'] .net-row { flex-direction: column; align-items: flex-start; gap: calc(1px / var(--tank-scale)); }
.tide-root[data-size='pet'] .net-val { font-size: calc(8.5px / var(--tank-scale)); line-height: 1.05; }
.tide-root[data-size='pet'] .net-arrow { font-size: calc(8px / var(--tank-scale)); }
.tide-root[data-size='pet'] .rail-toggle { min-width: 0; height: calc(22px / var(--tank-scale)); margin-left: calc(3px / var(--tank-scale)); padding: 0 calc(7px / var(--tank-scale)); gap: calc(3px / var(--tank-scale)); font-size: calc(9.5px / var(--tank-scale)); }
.tide-root[data-size='pet'] .rail-toggle-icon, .tide-root[data-size='pet'] .rail-toggle-icon .icon { width: calc(10px / var(--tank-scale)); height: calc(10px / var(--tank-scale)); }
.tide-root[data-size='pet'] .evo-label { min-width: calc(190px / var(--tank-scale)); max-width: calc(280px / var(--tank-scale)); gap: calc(3px / var(--tank-scale)); padding: calc(10px / var(--tank-scale)) calc(16px / var(--tank-scale)); border-width: calc(1px / var(--tank-scale)); }
.tide-root[data-size='pet'] .evo-label strong { font-size: calc(15px / var(--tank-scale)); }
.tide-root[data-size='pet'] .evo-label span { font-size: calc(10.5px / var(--tank-scale)); }
.tide-root[data-size='pet'] .gate-banner { top: calc(86px / var(--tank-scale)); }

/* ---- Standalone client window: opaque deep-sea backdrop, integer pixel zoom, bottom toolbar ---- */
.tide-root[data-view='client'] { width: 100vw; height: 100vh; background: radial-gradient(120% 90% at 50% 8%, #0f2a3f 0%, var(--abyss-950) 72%); transform: none; --client-zoom: 2; }
.tide-root[data-view='client'] .aquarium { inset: 0; top: 0; left: 0; width: auto; height: auto; display: grid; place-items: center; pointer-events: none; }
.tide-root[data-view='client'] .aquarium canvas:not(.pixi-atmosphere) { position: absolute; left: 50%; top: 50%; width: calc(320px * var(--client-zoom)); height: calc(320px * var(--client-zoom)); transform: translate(-50%, calc(-180px * var(--client-zoom))); clip-path: inset(calc(40px * var(--client-zoom)) 0 0 0); pointer-events: auto; }
.tide-root[data-view='client'] .aquarium canvas.pixi-atmosphere { position: absolute; top: 50%; left: 50%; width: calc(320px * var(--client-zoom)); height: calc(280px * var(--client-zoom)); transform: translate(-50%, -50%); pointer-events: none; }
.tide-root[data-view='client'] .metrics-panel,
.tide-root[data-view='client'] .plate,
.tide-root[data-view='client'] .client-btn,
.tide-root[data-view='client'] .pin-btn,
.tide-root[data-view='client'] .clock-plate { display: none !important; }
.tide-root[data-view='client'] .conch-status,
.tide-root[data-view='client'] .conch-hint { display: none !important; }
.tide-root[data-view='client'] .hud-bar { top: 14px; left: 14px; right: 14px; }
.tide-root[data-view='client'] .state-plate { top: 14px; left: 18px; font-size: 11.5px; }
.tide-root[data-view='client'] .aquarium-caption { display: none; }
.tide-root[data-view='client'] .weather-tag { left: 18px; bottom: 64px; font-size: 12px; }
.tide-root[data-view='client'] .tank-rail { left: 18px; right: 18px; bottom: 14px; padding: 7px 96px 7px 9px; border-radius: 16px; }
.tide-root[data-view='client'] .rail-actions { gap: 4px; }
.tide-root[data-view='client'] .rail-toggle { position: absolute; right: 8px; top: 50%; translate: 0 -50%; margin: 0; min-width: 0; height: 28px; padding: 0 9px; gap: 4px; font-size: 11px; }
.tide-root[data-view='client'] .ivory-btn { width: 38px; height: 38px; padding: 9px; border-radius: 10px; }
.tide-root[data-view='client'] .ivory-btn .icon { width: 20px; height: 20px; }
.tide-root[data-view='client'] .conch-btn .icon { width: 21px; height: 21px; }
.tide-root[data-view='client'] .rail-gap { height: 20px; margin: 0 5px; }
.tide-root[data-view='client'] .tank-tip { left: 50%; top: 62px; translate: -50% 0; width: auto; height: auto; max-width: min(360px, calc(100vw - 36px)); padding: 7px 14px; font-size: 12.5px; border: 1px solid var(--line-2); border-radius: 12px; box-shadow: var(--shadow-2); }
.tide-root[data-view='client'] .shelf-drawer { inset: 50% auto auto 50%; width: min(612px, calc(100vw - 36px)); height: auto; max-height: calc(100vh - 36px); transform: translate(-50%, -50%); }
.tide-root[data-view='client'] .drawer-panels { flex: 1; min-height: 0; }
.tide-root[data-view='client'] .drawer-panel { height: auto; }
.tide-root[data-view='client'] .clip-rows { flex: 1; min-height: 0; max-height: none; }
.tide-root[data-view='client'] .shelf-rows { flex: 0 1 auto; max-height: min(360px, 45vh); }

/* ---- Reduced motion: calm everything that only decorates state ---- */
.tide-root[data-reduced='on'] .ivory-btn,
.tide-root[data-reduced='on'] .tank-tip,
.tide-root[data-reduced='on'] .tank-rail,
.tide-root[data-reduced='on'] .rail-toggle,
.tide-root[data-reduced='on'] .clock-face,
.tide-root[data-reduced='on'] .clock-progress i,
.tide-root[data-reduced='on'] .weather-tag,
.tide-root[data-reduced='on'] .drawer-status,
.tide-root[data-reduced='on'] .conch-hint,
.tide-root[data-reduced='on'] .conch-hit,
.tide-root[data-reduced='on'] .conch-hint-x,
.tide-root[data-reduced='on'] .fish-whisper-close,
.tide-root[data-reduced='on'] .menu-item,
.tide-root[data-reduced='on'] .focus-glow-bar i { transition: none; }
.tide-root[data-reduced='on'] .fish-whisper { transform: none; transition: opacity .14s linear; }
.tide-root[data-reduced='on'] .fish-whisper.show { transform: none; }
.tide-root[data-reduced='on'] .fish-whisper::before { display: none; }
.tide-root[data-reduced='on'] .fish-whisper-icon,
.tide-root[data-reduced='on'] .fish-whisper-dots i,
.tide-root[data-reduced='on'] .conch-status-dot,
.tide-root[data-reduced='on'] .conch-ripple.pulse,
.tide-root[data-reduced='on'] .gate-prompt { animation: none !important; }
.tide-root[data-reduced='on'] .conch-ripple { display: none; }
.tide-root[data-reduced='on'] .conch-hit.attn { animation: none; }
.tide-root[data-reduced='on'] .clip-quick { transform: none; transition: none; }
.tide-root[data-reduced='on'] .fish-whisper-dots i { opacity: .7; transform: none; }
.tide-root[data-reduced='on'] .conch-status[data-state='busy'] .conch-status-dot { opacity: .9; transform: none; }
.tide-root[data-reduced='on'][data-drop='on'] .drop-veil { animation: none; }

@media (prefers-reduced-motion: reduce) {
  .tide-root .ivory-btn,
  .tide-root .tank-tip,
  .tide-root .tank-rail,
  .tide-root .rail-toggle,
  .tide-root .clock-face,
  .tide-root .clock-progress i,
  .tide-root .weather-tag,
  .tide-root .drawer-status,
  .tide-root .conch-hint,
  .tide-root .conch-hit,
  .tide-root .conch-hint-x,
  .tide-root .fish-whisper-close,
  .tide-root .menu-item,
  .tide-root .focus-glow-bar i { transition: none; }
  .tide-root .fish-whisper { transform: none; transition: opacity .14s linear; }
  .tide-root .fish-whisper.show { transform: none; }
  .tide-root .fish-whisper::before { display: none; }
  .tide-root .fish-whisper-icon,
  .tide-root .fish-whisper-dots i,
  .tide-root .conch-status-dot,
  .tide-root .conch-ripple.pulse,
  .tide-root .gate-prompt { animation: none !important; }
  .tide-root .conch-ripple { display: none; }
  .tide-root .conch-hit.attn { animation: none; }
  .tide-root .clip-quick { transform: none; transition: none; }
  .tide-root .fish-whisper-dots i { opacity: .7; transform: none; }
  .tide-root .conch-status[data-state='busy'] .conch-status-dot { opacity: .9; transform: none; }
  .tide-root[data-drop='on'] .drop-veil { animation: none; }
}
`;
