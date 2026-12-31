import { Pond, type PondEvent, type TapOutcome } from '../app/domain/pond';
import { CONCH, PILLARS, SPOT_BY_ID, type PillarDef } from '../app/domain/scenery';
import type { ConchStatus } from '../app/domain/model';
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
import { describeResidentSelection, LOGICAL_H, LOGICAL_W, RENDER_SCALE, paintClock, paintConch, paintDragonGate, paintNightLights, paintPillarLightning, paintPillars, paintReefBase, paintReefMotion, paintWater, paintWaterBack, paintWaterFront, paintWeather } from '../app/theme/art';
import { paintSceneryObjects, paintSceneryProps, paintSceneryTheme, registerSceneryAssets } from '../app/theme/scenery-design-art';
import { registerCompiledVisual } from '../app/theme/species-art';
import { emblemSvg } from '../app/theme/logo';
import { mountConch } from './conch';
import { cancelFocus, consumeGoldenFeed, defaultEchoState, focusRemaining, FOCUS_DURATIONS, pauseFocus, resumeFocus, startFocus, tickFocus, type EchoState, type FocusDuration } from '../app/domain/focus';
import { locale, onLocaleChange, t } from '../app/i18n';
import { coarseFacts, createDailyFishState, pickDailyFish, reduceDailyFish, type DailyFishFacts, type DailyFishState } from '../app/domain/daily-fish';
import { classifyClipboard, type ClipboardTask } from '../app/domain/clipboard-quick';
import { applySoundPreset, SOUND_PRESETS, updateSoundChannel, type SoundMix } from '../app/domain/sound';

export async function mountTank(root: HTMLElement, variant: 'float' | 'client' = 'float'): Promise<void> {
  const isClient = variant === 'client';
  root.innerHTML = `<style>${tankCSS}</style>`;
  let sceneryDesign: SceneryDesign | null = null;
  let activePillars: readonly PillarDef[] = PILLARS;
  let conchObject: SceneryObject | null = { id: 'conch', kind: 'conch', enabled: true, x: CONCH.sprite.x, y: CONCH.sprite.y, layer: 'front', scale: 1, flip: false };
  const scene = el('div', { class: 'aquarium', 'aria-label': '潮汐窗的像素礁石岛', role: 'group' });
  const canvas = el('canvas', { width: LOGICAL_W * RENDER_SCALE, height: LOGICAL_H * RENDER_SCALE, 'aria-hidden': 'true' });
  const button = (label: string, icon: string, cls: string) => {
    const node = el('button', { type: 'button', 'data-tip': label, 'aria-label': label, class: `ivory-btn ${cls}` }); node.innerHTML = ICON(icon as 'feed'); return node;
  };
  const top = el('div', { class: 'tank-top' });
  const brandMark = el('span', { class: 'monogram', 'aria-hidden': 'true' }); brandMark.innerHTML = emblemSvg(32);
  const brand = el('div', { class: 'plate' }, [brandMark, el('span', {}, [el('span', { class: 'brand-kicker' }, ['LANTERN TIDE']), el('span', { class: 'brand-name' }, ['潮汐窗'])])]);
  const gripDots = el('span', { class: 'grip-dots', 'aria-hidden': 'true' });
  gripDots.innerHTML = '<i></i><i></i><i></i><i></i><i></i><i></i>';
  const dragHandle = el('div', { class: 'drag-grip', 'aria-hidden': 'true', title: '按住拖动鱼缸', 'data-tip': '按住拖动鱼缸' }, [gripDots, el('span', { class: 'control-label' }, ['拖动'])]);
  const railToggle = el('button', { type: 'button', class: 'rail-toggle', 'aria-label': '收起工具栏', 'aria-pressed': 'false' });
  railToggle.innerHTML = ICON('collapse');
  railToggle.dataset['tip'] = '收起工具栏';
  // Kept detached only so legacy helpers stay harmless; visible controls live on the bottom toolbar.
  const hideTopBar = el('button', { type: 'button', class: 'topbar-hide', 'aria-label': '隐藏右上角工具栏', 'data-tip': '隐藏工具栏' });
  hideTopBar.innerHTML = ICON('hide');
  const topControls = el('div', { class: 'top-controls', id: 'top-controls' }, [dragHandle, hideTopBar]);
  const topbarReveal = el('button', { type: 'button', class: 'topbar-reveal', 'aria-label': '点击显示右上角工具栏', 'aria-controls': 'top-controls', 'data-tip': '点击显示工具栏', title: '点击显示右上角工具栏' });
  topbarReveal.innerHTML = ICON('show');
  const clockTime = el('time', { class: 'clock-time' });
  const clockDate = el('span', { class: 'clock-date' });
  const petRun = el('span', { class: 'pet-run' }), petDays = el('span', { class: 'pet-days' });
  const petStats = el('button', { type: 'button', class: 'pet-stats', 'aria-label': '陪伴记录' }, [petRun, petDays]);
  const clockFace = el('button', { type: 'button', class: 'clock-face', 'aria-label': '当前时间，点击打开潮汐专注' }, [clockTime, clockDate]);
  const gatePrompt = el('button', { type: 'button', class: 'gate-prompt', 'aria-label': '鱼跃龙门：请下龙门，让阿鲤跃过去', title: '点击请下龙门，让阿鲤跃过去' }, [
    el('span', { class: 'gate-prompt-title' }, ['鱼跃龙门']),
    el('span', { class: 'gate-prompt-hint' }, ['点击迎门']),
  ]);
  const clockPlate = el('div', { class: 'clock-plate' }, [clockFace, petStats, gatePrompt]);
  const hudBar = el('div', { class: 'hud-bar' }, [brand, clockPlate]);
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
  const scoopButton = button('打开潮汐匣', 'scoop', 'scoop-btn'); scoopButton.innerHTML = ICON('scoop'); scoopButton.setAttribute('aria-label', '打开潮汐匣'); scoopButton.setAttribute('aria-expanded', 'false'); scoopButton.dataset['tip'] = '打开潮汐匣 · 暂放文件与剪贴板'; scoopButton.setAttribute('aria-controls', 'shelf');
  const pinButton = button('显示窗口层级', 'pin', 'pin-btn'); pinButton.setAttribute('aria-pressed', 'false'); pinButton.dataset['tip'] = '置顶到普通窗口与 Dock 之上';
  const speciesButton = button('物种志', 'species', 'species-btn'); speciesButton.dataset['tip'] = '物种志 · 图鉴、养成与造景';
  const clientButton = button('打开鱼缸客户端页面', 'window', 'client-btn'); clientButton.dataset['tip'] = '打开独立鱼缸客户端窗口';
  const gearButton = button('日常与设置', 'gear', 'gear-btn'); gearButton.dataset['tip'] = '日常与设置 · 调整小鱼与偏好';
  const closeButton = button(isClient ? '关闭客户端窗口' : '收好鱼缸（Escape）', 'close', 'close-btn'); closeButton.dataset['tip'] = isClient ? '关闭客户端窗口' : '收好鱼缸（Esc）· 暂时藏起来';
  railActions.append(feedButton, ampButton, el('span', { class: 'rail-gap' }), scoopButton, pinButton, speciesButton, clientButton, gearButton, closeButton);
  rail.append(railActions);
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
  fishWhisperIcon.innerHTML = '<svg viewBox="0 0 16 12" shape-rendering="crispEdges"><path fill="#93e6cd" d="M1 5h2V3h2v2h6V3h2v2h2v2h-2v2h-2V7H5v2H3V7H1z"/><path fill="#e8fff7" d="M10 5h1v1h-1z"/><path fill="#f2ca84" d="M13 4h1v4h-1z"/></svg>';
  const fishWhisperCopy = el('span', { class: 'fish-whisper-copy' });
  const fishWhisperDots = el('span', { class: 'fish-whisper-dots', 'aria-hidden': 'true' }, [el('i'), el('i'), el('i')]);
  const fishWhisperClose = el('button', { type: 'button', class: 'fish-whisper-close', 'aria-label': t('common.close') }, ['×']);
  const fishWhisper = el('aside', { class: 'fish-whisper', role: 'status', 'aria-live': 'polite', hidden: true }, [fishWhisperIcon, fishWhisperCopy, fishWhisperDots, fishWhisperClose]);
  const clipQuickText = el('span', { class: 'clip-quick-text' });
  const clipQuickAction = el('button', { type: 'button', class: 'clip-quick-action' });
  const clipQuickClose = el('button', { type: 'button', class: 'clip-quick-close', 'aria-label': t('common.close') }, ['×']);
  const clipQuick = el('aside', { class: 'clip-quick', role: 'status', 'aria-live': 'polite', hidden: true }, [clipQuickText, clipQuickAction, clipQuickClose]);
  const conchButton = el('button', { type: 'button', class: 'conch-hit', 'aria-label': CONCH.tip, 'data-tip': CONCH.tip, title: CONCH.tip });
  const positionConchButton = (): void => {
    const item = conchObject;
    conchButton.hidden = !item?.enabled;
    conchButton.style.pointerEvents = item?.enabled ? 'auto' : 'none';
    if (!item?.enabled) return;
    const centerX = item.x + CONCH.sprite.w / 2, centerY = item.y + CONCH.sprite.h / 2;
    conchButton.style.left = `${(centerX - CONCH.hit.r) * RENDER_SCALE}px`;
    conchButton.style.top = `${(centerY - CONCH.hit.r) * RENDER_SCALE}px`;
    conchButton.style.width = `${CONCH.hit.r * 2 * RENDER_SCALE}px`;
    conchButton.style.height = `${CONCH.hit.r * 2 * RENDER_SCALE}px`;
  };
  const conchAtLayout = (x: number, y: number): boolean => {
    if (!conchObject?.enabled) return false;
    const centerX = conchObject.x + CONCH.sprite.w / 2, centerY = conchObject.y + CONCH.sprite.h / 2;
    return Math.abs(x - centerX) <= CONCH.hit.r && Math.abs(y - centerY) <= CONCH.hit.r;
  };
  positionConchButton();
  const metricCell = (key: string, label: string) => {
    const val = el('span', { class: 'metric-val' }, ['—']);
    return { key, val, node: el('div', { class: 'metric-cell', 'data-metric': key, 'data-level': 'none' }, [
      el('span', { class: 'metric-label' }, [label]), val,
    ]) };
  };
  const cpuCell = metricCell('cpu', 'CPU');
  const gpuCell = metricCell('gpu', 'GPU');
  const memoryCell = metricCell('memory', '内存');
  const netDown = el('span', { class: 'net-val' }, ['↓ —']);
  const netUp = el('span', { class: 'net-val' }, ['↑ —']);
  const netCell = el('div', { class: 'metric-cell metric-net', 'data-metric': 'network' }, [
    el('span', { class: 'metric-label' }, ['网络']),
    el('span', { class: 'net-row' }, [netDown, netUp]),
  ]);
  // Two compact rows below the canvas: CPU / GPU, then network / memory.
  const metricsPanel = el('aside', { class: 'metrics-panel', 'aria-label': '系统实时占用' }, [
    cpuCell.node, gpuCell.node, netCell, memoryCell.node,
  ]);
  const contextMenu = el('div', { class: 'tank-menu', role: 'menu', 'aria-label': '鱼缸功能菜单', 'aria-hidden': 'true' });
  scene.append(canvas, top, caption, weatherTag, conchButton, rail, railToggle, banner, dropVeil, fishWhisper, clipQuick);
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

  let snapshot: Snapshot = { ...bridge.MOCK_SNAPSHOT }; let selectedFish: string | null = null;
  let settings: Settings = { ...bridge.defaultSettings }; let environment: Environment = { weather: null, hint: null, updatedAt: '' };
  let mode: Mode = 'float'; let shelf: ShelvedFile[] = []; let hintSmall: number | null = null, noticeTimer = 0;
  let conchStatus: ConchStatus = bridge.mockConchStatus();
  let conchBusy = false;
  let conchPreview: HTMLElement | null = null;
  let conchController: Awaited<ReturnType<typeof mountConch>> | null = null;
  const openConch = async (): Promise<void> => {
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
  window.addEventListener('lantern-conch-closed', () => { conchPreview = null; conchController = null; conchBusy = false; });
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
    queueDragRegionSync();
  };
  const syncScale = (_resize: boolean): void => applyScale();
  syncScale(false);
  if (isClient) window.addEventListener('resize', () => { applyClientZoom(); nextFrame(); });
  let railCollapsed = false;
  const applyRail = (collapsed: boolean): void => {
    railCollapsed = collapsed;
    shell.dataset['rail'] = collapsed ? 'collapsed' : 'open';
    railToggle.innerHTML = ICON(collapsed ? 'expand' : 'collapse');
    const label = collapsed ? '展开工具栏' : '收起工具栏';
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
  const focusFmt = (seconds: number): string => `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(Math.max(0, seconds % 60)).padStart(2, '0')}`;
  const safeSaveEcho = (): void => {
    const snapshot = echo;
    echoSaveChain = echoSaveChain.catch(() => {}).then(() => bridge.saveEchoState(snapshot)).catch(e => bridge.reportUiIssue('settings', e));
  };
  const setFocusStatus = (message: string): void => { focusStatus.textContent = message; };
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
    clockFace.dataset['focus'] = status;
    clockFace.classList.toggle('on', status === 'running');
    clockFace.dataset['tip'] = status === 'idle' ? `${t('focus.title')} · ${echo.focus.durationMinutes} min` : `${t('focus.title')} · ${focusFmt(remaining)}`;
    clockFace.setAttribute('aria-label', `${t('focus.title')} · ${focusFmt(remaining)}`);
    shell.dataset['focus'] = focusSheetOpen ? 'on' : 'off';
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
  void bridge.getEchoState().then(initial => { applyFocus(initial); renderFocus(); window.setTimeout(() => maybeDropGolden(), 0); }).catch(e => bridge.reportUiIssue('settings', e));
  renderFocus();
  onLocaleChange(() => renderFocus());
  const reduced = () => settings.reducedMotion || matchMedia('(prefers-reduced-motion: reduce)').matches;
  const asleepHour = () => { const h = new Date().getHours(); return h >= 23 || h < 6; };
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
    netDown.textContent = `↓ ${rateText(s.networkDownBps)}`;
    netUp.textContent = `↑ ${rateText(s.networkUpBps)}`;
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
    const hours = now.getHours() + now.getMinutes() / 60;
    nightMix = hours >= 23 || hours < 6 ? 1 : 0;
    ctx.setTransform(RENDER_SCALE, 0, 0, RENDER_SCALE, 0, 0);
    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, LOGICAL_W, LOGICAL_H);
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
    paintWeather(ctx, settings.weather ?? environment.weather ?? '', time, nightMix);
    paintNightLights(ctx, time, nightMix, visual.tide.level);
    if (settings.showClock && shell.dataset['gate'] !== 'on') paintClock(ctx, now, nightMix);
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
  const stepFrame = (nowMs: number): void => {
    const dt = lastFrame === 0 ? 0 : (nowMs - lastFrame) / 1000; lastFrame = nowMs;
    pond.step(dt, tide(snapshot).stress, asleepHour(), reduced(), viewHabitat());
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
      for (let i = 0; i < 5; i++) pond.step(.09, tide(snapshot).stress, asleepHour(), true, viewHabitat());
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
    bolt.innerHTML = '<svg viewBox="0 0 320 280" shape-rendering="crispEdges"><path d="M171 0 148 92 181 88 136 174 160 163 121 280" fill="none" stroke="#ffe6ab" stroke-width="5"/><path d="M171 0 148 92 181 88 136 174 160 163 121 280" fill="none" stroke="#ffffff" stroke-width="2"/><path d="M192 22 177 108 204 103 166 196" fill="none" stroke="#f2ca84" stroke-width="2"/></svg>';
    const flash = el('span', { class: 'evo-flash', 'aria-hidden': 'true' });
    const label = el('div', { class: 'evo-label' });
    label.append(el('strong', {}, [`${event.name} 进化！`]), el('span', {}, [`${event.fromName} → ${event.toName} · 第 ${event.index} / ${event.total} 位`]));
    const sparks = el('span', { class: 'evo-sparks', 'aria-hidden': 'true' });
    const colors = ['#ffe6ab', '#f07a86', '#93e6cd', '#f2ca84', '#d6b4e6'];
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
  const hideDailyFishBubble = (): void => {
    fishWhisper.classList.remove('show');
    fishWhisper.hidden = true;
    fishWhisper.removeAttribute('data-phase');
    fishWhisper.removeAttribute('data-source');
  };
  const renderDailyFish = (state: DailyFishState): void => {
    if (state.phase === 'thinking') {
      fishWhisper.hidden = false;
      fishWhisper.dataset['phase'] = 'thinking';
      fishWhisper.dataset['source'] = 'pending';
      fishWhisperCopy.textContent = t('dailyFish.thinking');
      fishWhisperDots.hidden = false;
      fishWhisper.classList.remove('show');
      requestAnimationFrame(() => fishWhisper.classList.add('show'));
      return;
    }
    if (state.phase === 'showing') {
      fishWhisper.hidden = false;
      fishWhisper.dataset['phase'] = 'showing';
      fishWhisper.dataset['source'] = state.source ?? 'local';
      fishWhisperCopy.textContent = state.message;
      fishWhisperDots.hidden = true;
      fishWhisper.classList.remove('show');
      requestAnimationFrame(() => fishWhisper.classList.add('show'));
      try { localStorage.setItem('lantern-tide-daily-fish', state.day); } catch { /* no-op */ }
      window.clearTimeout(dailyFishTimer);
      dailyFishTimer = window.setTimeout(dismissDailyFish, 12_000);
      return;
    }
    hideDailyFishBubble();
  };
  const applyDailyFishState = (next: DailyFishState): void => {
    dailyFishState = next;
    renderDailyFish(next);
  };
  const dismissDailyFish = (): void => {
    const result = reduceDailyFish(dailyFishState, { type: 'dismissed' });
    dailyFishToken++;
    applyDailyFishState(result.state);
  };
  const dailyFishFacts = (): DailyFishFacts => ({
    locale: locale(), openMinutes: companion.todaySeconds / 60, weather: settings.weather ?? environment.weather,
    focusDone: echo.dailyFeedCount, hardwareBand: tide(snapshot).stress, fileDrops: 0,
  });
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
      const fallback = pickDailyFish(dailyFishFacts(), Math.floor(Date.now() / 86_400_000));
      const next = reduceDailyFish(dailyFishState, { type: 'model-failed', fallback });
      applyDailyFishState(next.state);
      return;
    }
    if (mode !== 'float' || document.hidden || focusSheetOpen || paletteOpen || banner.classList.contains('show') || !fishWhisper.hidden) return;
    const facts = dailyFishFacts();
    const result = reduceDailyFish(dailyFishState, {
      type: 'tick',
      input: { enabled: true, hour: now.getHours(), day: today, facts, modelAllowed: settings.fishWhisperModel && conchStatus.configured },
    });
    applyDailyFishState(result.state);
    if (result.effect !== 'request-model') return;
    const token = ++dailyFishToken;
    const fallback = pickDailyFish(facts, Math.floor(Date.now() / 86_400_000));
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
  const hideClipQuick = (): void => { clipQuick.hidden = true; window.clearTimeout(clipQuickTimer); };
  const offerClipboardQuick = (entry: ClipboardEntry | undefined): void => {
    if (!entry || !settings.clipboardQuick || entry.id === lastQuickClipboardId || clipStateCache?.paused) return;
    const task = classifyClipboard(entry.preview);
    if (!task) return;
    lastQuickClipboardId = entry.id;
    const promptKey = task === 'translate' ? 'clipboardQuick.translate' : task === 'explain' ? 'clipboardQuick.explain' : 'clipboardQuick.summarize';
    const actionKey = task === 'translate' ? 'clipboardQuick.actionTranslate' : task === 'explain' ? 'clipboardQuick.actionExplain' : 'clipboardQuick.actionSummarize';
    clipQuickText.textContent = t(promptKey);
    clipQuickAction.textContent = t(actionKey);
    clipQuickAction.hidden = false; clipQuickAction.disabled = false;
    clipQuick.hidden = false;
    window.clearTimeout(clipQuickTimer);
    clipQuickTimer = window.setTimeout(hideClipQuick, 12_000);
    clipQuickAction.onclick = () => {
      clipQuickAction.disabled = true;
      clipQuickText.textContent = t('clipboardQuick.working');
      void bridge.quickClipboardAction(entry.id, task as ClipboardTask, locale())
        .then(answer => { clipQuickText.textContent = t('clipboardQuick.written', { text: answer.text.replace(/\s+/g, ' ').slice(0, 120) }); clipQuickAction.hidden = true; })
        .catch(() => { clipQuickText.textContent = t('clipboardQuick.failed'); clipQuickAction.disabled = false; });
    };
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
  const onTypingMilestone = (): void => {
    const now = performance.now();
    if (!settings.typingCompanion || now < typingReadyAt) return;
    typingReadyAt = now + 90_000;
    if (pond.feedPlankton()) { notify('水面落下了一粒文字浮游生物。'); nextFrame(); recordTankCare('novelty'); }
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
    else if (event.kind === 'golden-eaten') { goldenDrop = false; goldenSpawned = false; notify(t('focus.goldenEaten')); void audio.tone('food'); nextFrame(); window.setTimeout(maybeDropGolden, 700); }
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
  setDrawerTab('clipboard');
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
    if (mode === 'float' && next !== 'float') { pond.cancelLeap(); flushProgress(); }
    if (next === 'shelved' && focusSheetOpen) { focusSheetOpen = false; renderFocus(); }
    if (next === 'shelved' && paletteOpen) closePalette(false);
    mode = next; shell.dataset['mode'] = mode; scoopButton.setAttribute('aria-expanded', String(mode === 'shelved'));
    if (mode === 'float') { window.clearTimeout(drawerNoticeTimer); drawerStatus.classList.remove('show'); }
    if (!isClient) {
      syncScale(true);
      void bridge.presentShelf(mode === 'shelved').catch(e => bridge.reportUiIssue('settings', e));
    }
    if (mode === 'shelved') { cancelAnimationFrame(raf); raf = 0; window.clearInterval(motionTick); motionTick = 0; lastFrame = 0; }
    else { nextFrame(); maybeDropGolden(); }
    if (mode === 'shelved') { void bridge.readShelf().then(setShelf).catch(e => notify(String(e))); void loadClipboard(); }
    if (mode === 'float') void bridge.clipboardKind().then(kind => { if (kind === 'files') refreshDrawer(); }).catch(() => {});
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
    pond.feed(); void audio.tone('food'); nextFrame(); recordTankCare('feed');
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
    mixerOpen = true; shell.dataset['mixer'] = 'on'; renderMixer();
    window.setTimeout(() => mixerSliders[0]?.input.focus({ preventScroll: true }), 0);
  }
  function closeMixer(): void {
    if (!mixerOpen) return;
    mixerOpen = false; shell.dataset['mixer'] = 'off'; ampButton.focus({ preventScroll: true });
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
  weatherTag.addEventListener('click', () => { if (selectedPondFish) { selectedFish = `${selectedPondFish.name}  ·  ${selectedPondFish.latin}\n${selectedPondFish.blurb}`; notify(`${selectedPondFish.name}轻轻摆了摆尾。`); recordTankCare('social'); updateHeader(); return; } selectedFish = null; notify('把鼠标移到水里的小家伙旁，轻点它的名字认识它。'); updateHeader(); });
  const toLogical = (event: { clientX: number; clientY: number }) => {
    const r = canvas.getBoundingClientRect();
    return { x: (event.clientX - r.left) / r.width * LOGICAL_W, y: (event.clientY - r.top) / r.height * LOGICAL_H };
  };
  const inScene = (p: { x: number; y: number }) => p.x >= 8 && p.x <= 312 && (p.y >= 57 || (p.y >= 0 && pond.gateVisible())) && p.y <= 270;
  scene.addEventListener('pointermove', event => {
    if (mode !== 'float') return;
    const p = toLogical(event);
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
    weatherTag.setAttribute('aria-label', `认识它：${selectedPondFish.name}`); weatherTag.dataset['tip'] = `认识它：${selectedPondFish.name}`; weatherTag.textContent = `${selectedPondFish.name} · ${selectedPondFish.latin}${extra}`;
  }, { passive: true });
  scene.addEventListener('pointerleave', () => peekTopBar(null));
  pasteButton.addEventListener('click', () => { pasteButton.disabled = true; pasteButton.classList.add('loading'); void bridge.pasteFiles('bulk').then(async result => { setShelf(await bridge.readShelf()); notify(result.skipped ? `拾取完成，跳过 ${result.skipped} 项` : result.shelf.length ? '已选择文件；存入副本需要你点一下。' : '剪贴板里还没有可用的文件引用。'); }).catch(e => { if (!bridge.isTauri()) notify('浏览器预览只展示示例文件。使用桌面版可以读取文件引用。'); else notify(String(e)); }).finally(() => { pasteButton.disabled = false; pasteButton.classList.remove('loading'); }); });
  stageButton.addEventListener('click', () => { const pendingStage = [...selected]; if (!pendingStage.length) return; stageButton.disabled = true; void (async () => { for (const id of pendingStage) { try { await bridge.stageFiles([id]); } catch (e) { notify(String(e)); } } setShelf(await bridge.readShelf()); await audio.tone('soft'); refreshShelf(); })(); });
  allCopy.addEventListener('click', () => void bridge.copyText(shelf.map(file => `${file.name} (${fixed(file.size ?? -1)})`).join('\n')).then(() => notify('已复制文件清单（名称和大小），不含文件内容。')).catch(e => notify(String(e))));
  scene.addEventListener('pointerdown', event => {
    if (event.button !== 0 || event.target !== canvas) return;
    const p = toLogical(event);
    if (conchAtLayout(p.x, p.y)) { void openConch(); return; }
    if (p.x < 8 || p.x > 312 || p.y > 264 || (p.y < 57 && !pond.gateVisible())) return;
    const outcome = pond.tap(p.x, p.y);
    if (outcome.kind === 'spot' || (outcome.kind === 'water' && outcome.hid)) recordTankCare('habitat');
    if (outcome.kind === 'gate') {
      if (outcome.action === 'leap' && reduced()) pond.finishLeapNow();
      const text = gateCopy(outcome); if (text) notify(text);
    } else if (outcome.kind === 'pillar') {
      if (outcome.action === 'summoned') notify('阿曜听见了，朝盘龙柱游去，绕着它盘旋而上。');
      else if (outcome.action === 'sleeping') notify('夜深了，阿曜已经歇下，等天亮再请它盘柱吧。');
      else notify(koi.unlocked ? '缸里还没有守护龙；到设置里请出「阿曜」，它就会来盘这根柱子。' : '阿曜还没解锁；养一条龙鲤，开着鱼缸满 1 小时，它就会来。');
    } else if (outcome.kind === 'spot') {
      const label = SPOT_BY_ID[outcome.spot].label;
      const who = outcome.occupant;
      if (outcome.action === 'called' && who) notify(`${who}听见了，朝「${label}」游去。`);
      else if (outcome.action === 'poke' && who) notify(`${who}从「${label}」里游了出来。`);
      else if (outcome.action === 'sleeping' && who) notify(`${who}在「${label}」里睡着了，只轻轻吐了个泡泡。`);
      else if (outcome.action === 'wait' && who) notify(`${who}正朝「${label}」游过去。`);
      else if (outcome.action === 'leaving' && who) notify(`${who}正从「${label}」里游出来。`);
      else if (outcome.blocked) notify(`${outcome.blocked}个头太大，「${label}」装不下它。`);
      else notify(asleepHour() ? '夜深了，居民们都歇下了，等天亮再叫它们吧。' : `「${label}」空着，稍后再叫一位居民来。`);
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
    syncDragArm(dragAllowed(document.elementFromPoint(event.clientX, event.clientY)));
  }, { passive: true });
  document.documentElement.addEventListener('pointerleave', () => { setHovered(null); syncDragArm(false); });
  window.addEventListener('blur', () => { setHovered(null); syncDragArm(false); });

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
  const closeMenu = (): void => { contextMenu.classList.remove('open'); contextMenu.setAttribute('aria-hidden', 'true'); setHovered(null); };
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
  const tema = window.setInterval(() => { updateHeader(); maybeDailyFish(); }, 20000);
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
    offerClipboardQuick(rows[0]);
    if (rows.length) notify(mode === 'shelved' ? '新文字已加入剪贴板。' : '文字已复制，打开潮汐匣查看。');
  }));
  unlisten.push(await bridge.onTankScale(scale => {
    petScale = bridge.clampTankScale(scale); syncScale(false);
  }));
  unlisten.push(await bridge.onSettingsChanged(next => {
    const selection = clampResidentSelection(next.tankResidents);
    settings = { ...settings, tankResidents: selection };
    if (typeof next.hardwareMapping === 'boolean') settings.hardwareMapping = next.hardwareMapping;
    if (typeof next.railCollapsed === 'boolean') { settings.railCollapsed = next.railCollapsed; applyRail(isClient ? railCollapsed : next.railCollapsed); }
    if (typeof next.showWater === 'boolean') { settings.showWater = next.showWater; nextFrame(); }
    if (typeof next.showClock === 'boolean') { settings.showClock = next.showClock; applyClockVisibility(); }
    if (typeof next.topBarHidden === 'boolean') { settings.topBarHidden = next.topBarHidden; applyTopBar(next.topBarHidden); }
    if (next.soundMix) { settings.soundMix = next.soundMix; audio.set({ enabled: settings.sound, ambient: settings.ambient, mix: next.soundMix }); if (mixerOpen) renderMixer(); }
    if (typeof next.typingCompanion === 'boolean') { settings.typingCompanion = next.typingCompanion; void syncTyping(); }
    if (typeof next.fishWhisper === 'boolean') settings.fishWhisper = next.fishWhisper;
    if (typeof next.fishWhisperModel === 'boolean') settings.fishWhisperModel = next.fishWhisperModel;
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
  const applyConchStatus = (next: ConchStatus) => { conchStatus = next; window.setTimeout(maybeDailyFish, 0); };
  unlisten.push(await bridge.onConchStatusChanged(applyConchStatus), await bridge.onConchBusy(busy => { conchBusy = busy; }));
  unlisten.push(await bridge.onOpenTankMixer(openMixer));
  unlisten.push(await bridge.onTypingMilestone(onTypingMilestone));
  window.addEventListener('lantern-mock-sample', () => { snapshot = { ...snapshot, cpuPercent: 72, memoryPercent: 58, revision: snapshot.revision + 1, sampledAt: new Date().toISOString() }; applyHabitat(true); nextFrame(); });
  document.addEventListener('visibilitychange', () => { if (document.hidden) { pond.cancelLeap(); flushProgress(); void syncTyping(); } else { maybeDropGolden(); maybeDailyFish(); void syncTyping(); nextFrame(); } });
  if (bridge.isTauri()) { notify('鱼缸已经就位。'); void bridge.getSnapshot().then(s => { document.documentElement.dataset['nativeSnapshot'] = String(s.revision); }).catch(e => bridge.reportUiIssue('sample', e)); }
  window.addEventListener('beforeunload', () => { flushProgress(); audio.shutdown(); pixiAtmosphere?.destroy(); cancelAnimationFrame(raf); cancelAnimationFrame(dragRegionFrame); dragObserver?.disconnect(); conchPreview?.remove(); evolutionOverlay?.remove(); window.removeEventListener('resize', queueDragRegionSync); window.removeEventListener('keydown', keyHandle); window.removeEventListener('pointermove', pointerIdle); window.clearInterval(motionTick); window.clearInterval(tema); window.clearInterval(clockTick); window.clearTimeout(noticeTimer); window.clearTimeout(drawerNoticeTimer); window.clearTimeout(feedTimer); window.clearTimeout(peekTimer); window.clearTimeout(bannerTimer); window.clearTimeout(evolutionOverlayTimer); window.clearTimeout(dailyFishTimer); void bridge.setTankDragRegions([]); for (const stop of unlisten) void stop(); }, { once: true });
  try {
    snapshot = await bridge.getSnapshot(); environment = await bridge.getEnvironment(); settings = await bridge.readSettings();
    conchStatus = await bridge.getConchStatus();
    koi = await bridge.koiState(); companion = rollCompanionDay(await bridge.companionState(), localDay(new Date()));
    bridge.reportUiIssue('boot', `mounted revision ${snapshot.revision}`);
  } catch (e) { bridge.reportUiIssue('boot', e); notify(`暂时未读到系统数据：${String(e)}`); }
  pond.setKoiState(koi.seconds, koi.unlocked);
  petScale = bridge.clampTankScale(settings.tankScale);
  applyRail(isClient ? false : settings.railCollapsed);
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
  renderStats();
  if (pond.gateReady()) notify(GATE_READY_NOTICE);
  // The native window is already sized and placed by configure(); startup only
  // syncs CSS here so a reload never moves a manually positioned tank.
  syncScale(false);
  applyHabitat(true); nextFrame(); void bridge.sampleNow().catch(e => notify(String(e)));
  const currentLayerCheck = ++layerOperation;
  void bridge.currentLayer().then(state => { if (currentLayerCheck === layerOperation) showLayer(state); }).catch(() => { if (currentLayerCheck === layerOperation) showLayer({ effective: 'unknown', requested: true, detail: 'error' }); });
}

const tankCSS = `
/* ---- Upstream v0.2.2 base styles (earlier in cascade; local overrides below win on ties) ---- */
.tide-root { position: relative; width: 640px; height: 560px; overflow: hidden; color: var(--cream-100, #f7efd9); font-family: "Noto Serif SC Variable", "Songti SC", serif; isolation: isolate; --tank-scale: 1; transform: scale(var(--tank-scale)); transform-origin: 0 0; }
.tide-root button { appearance: none; border: 0; color: inherit; }
.aquarium { position: absolute; inset: 0; z-index: 0; pointer-events: none; }
.aquarium canvas { position: absolute; left: 0; top: 0; width: 100%; height: 100%; pointer-events: auto; image-rendering: pixelated; user-select: none; -webkit-user-drag: none; touch-action: manipulation; }
.aquarium canvas.pixi-atmosphere { z-index: 0; pointer-events: none; }
.conch-hit { position: absolute; z-index: 3; appearance: none; border: 0; border-radius: 0; background: transparent; padding: 0; pointer-events: auto; cursor: pointer; }
.conch-hit:focus-visible { outline: calc(2px / var(--tank-scale)) solid var(--gold-200); outline-offset: calc(-4px / var(--tank-scale)); }
.tank-top { position: absolute; inset: 0; pointer-events: none; }
.hud-bar { position: absolute; top: 14px; left: 14px; right: 14px; display: grid; grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr); align-items: center; gap: 10px; pointer-events: none; }

/* ---- Pixel HUD badges: hard 2px frames, square corners, stepped shadows ---- */
.plate { grid-column: 1; justify-self: start; min-height: 44px; display: flex; align-items: center; gap: 8px; padding: 4px 10px 4px 4px; background: rgba(6, 25, 31, .92); border: 2px solid #4b919a; border-radius: 0; box-shadow: 3px 3px 0 rgba(2, 13, 17, .62); pointer-events: auto; cursor: grab; }
.monogram { display: block; width: 32px; height: 32px; flex-shrink: 0; line-height: 0; }
.monogram .brand-mark { display: block; width: 32px; height: 32px; }
.brand-kicker { display: block; font: 400 8px/1.25 "Silkscreen", "Bricolage Grotesque Variable", sans-serif; letter-spacing: 1px; color: var(--mint-300, #93e6cd); padding-top: 1px; }
.brand-name { display: block; font-family: "Noto Serif SC Variable", serif; font-weight: 600; font-size: 13px; letter-spacing: 2px; line-height: 1.3; color: var(--cream-100, #f7efd9); }
.clock-plate { position: relative; grid-column: 2; justify-self: center; height: 44px; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 3px; padding: 0 11px; background: rgba(6, 25, 31, .92); border: 2px solid #4b919a; border-radius: 0; box-shadow: 3px 3px 0 rgba(2, 13, 17, .62); white-space: nowrap; }
.clock-face { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 3px; border: 0; padding: 0; background: transparent; color: inherit; pointer-events: auto; cursor: pointer; }
.clock-face:hover .clock-time, .clock-face:focus-visible .clock-time { color: var(--gold-200, #ffe6ab); }
.clock-face[data-focus='running']::after { content: ''; position: absolute; left: 8px; right: 8px; bottom: -4px; height: 2px; background: var(--gold-300); box-shadow: 0 0 0 1px #7d5a2755; }
.clock-time { display: block; font: 400 17px/1 "Silkscreen", "Bricolage Grotesque Variable", monospace; letter-spacing: -.25px; color: #d9aaa7; text-shadow: 1px 1px 0 #33212a; }
.clock-date { display: block; font: 400 8px/1 "Silkscreen", "Bricolage Grotesque Variable", monospace; letter-spacing: .6px; color: #8fc6b8; text-shadow: 1px 1px 0 #0c2e35; }
.gate-prompt { display: none; position: absolute; left: 50%; top: calc(100% + 6px); translate: -50% 0; z-index: 4; min-height: 28px; padding: 5px 10px; align-items: center; justify-content: center; gap: 7px; color: var(--gold-200, #ffe6ab); background: rgba(6, 25, 31, .97); border: 2px solid var(--gold-300, #f2ca84) !important; border-radius: 0; box-shadow: 3px 3px 0 rgba(2, 13, 17, .65); white-space: nowrap; pointer-events: auto; cursor: pointer; transition: background .1s, color .1s, translate .1s; }
.tide-root[data-gate-ready='on'] .gate-prompt { display: flex; }
.gate-prompt:hover { color: #fff4c9; background: #244d53; border-color: var(--gold-200, #ffe6ab) !important; }
.gate-prompt:active { translate: -50% 1px; box-shadow: 2px 2px 0 rgba(2, 13, 17, .65); }
.gate-prompt-title { font: 600 11px/1 "Noto Serif SC Variable", serif; letter-spacing: 1px; }
.gate-prompt-hint { padding-left: 7px; border-left: 1px solid #f2ca8470; font: 9px/1 "Noto Serif SC Variable", serif; color: var(--mist-300, #a9c8be); letter-spacing: .3px; }
.state-plate { position: absolute; left: 14px; top: 64px; display: flex; align-items: center; gap: 6px; font-family: inherit; font-size: 10px; letter-spacing: .2px; color: #e9f1dfe0; padding: 4px 8px; background: rgba(6, 25, 31, .88); border: 1px solid #4b919aba; border-radius: 0; pointer-events: auto; cursor: pointer; text-align: left; }
.state-plate:hover, .state-plate[aria-expanded='true'] { border-color: var(--gold-300, #f2ca84); color: var(--cream-100, #f7efd9); }
.state-plate:focus-visible { outline: 2px solid var(--gold-200, #ffe6ab); outline-offset: 2px; }
.state-detail { display: none; position: absolute; left: 0; top: calc(100% + 6px); z-index: 12; min-width: 212px; max-width: 302px; flex-direction: column; gap: 3px; padding: 6px 9px; background: rgba(4, 22, 27, .98); border: 2px solid var(--sea-500, #3f8a93); box-shadow: 3px 3px 0 rgba(2, 13, 17, .6); color: var(--cream-100, #f7efd9); pointer-events: none; }
.state-plate:hover .state-detail, .state-plate:focus-visible .state-detail, .state-plate[aria-expanded='true'] .state-detail { display: flex; }
.state-detail span { display: block; font: 500 10px/1.45 "Noto Serif SC Variable", "Songti SC", serif; letter-spacing: .2px; white-space: nowrap; }
.state-copy { display: flex; flex-direction: column; gap: 2px; }
.state-stats { font-size: 9px; color: #b9d8cf; font-variant-numeric: tabular-nums; white-space: nowrap; }
.pet-stats { display: none; flex-direction: column; align-items: center; justify-content: center; gap: calc(1px / var(--tank-scale)); margin: calc(2px / var(--tank-scale)) 0 0; padding: calc(2px / var(--tank-scale)) 0 0; background: none; border: 0; border-top: calc(1px / var(--tank-scale)) solid rgba(75, 145, 154, .42); border-radius: 0; box-shadow: none; font-family: "Noto Serif SC Variable", "Songti SC", serif; font-size: calc(8px / var(--tank-scale)); font-weight: 500; line-height: 1.15; letter-spacing: calc(.3px / var(--tank-scale)); font-variant-numeric: tabular-nums; white-space: nowrap; pointer-events: auto; cursor: pointer; transition: color .12s steps(2); }
.tide-root[data-size='pet'] .pet-stats { display: flex; }
.tide-root .pet-stats { color: #b9d8cf; }
.tide-root .pet-stats:hover, .tide-root .pet-stats:focus-visible { color: #ffe6ab; }
.pet-run { color: #e9f1df; }
.pet-days { color: #f2ca84; letter-spacing: calc(.5px / var(--tank-scale)); }
.tide-root .pet-stats:hover .pet-run, .tide-root .pet-stats:focus-visible .pet-run,
.tide-root .pet-stats:hover .pet-days, .tide-root .pet-stats:focus-visible .pet-days { color: #ffe6ab; }
/* The Dragon Gate takes the top centre while a koi is in the tank: in full mode the clock moves under it;
 * in pet mode the clock face steps aside and only the companion footer stays as a small plaque under the gate. */
.tide-root[data-gate='on'] .clock-plate { translate: 0 50px; }
.tide-root[data-size='pet'][data-gate='on'] .clock-plate { translate: 0 calc(26px / var(--tank-scale)); min-height: 0; padding: calc(3px / var(--tank-scale)) calc(9px / var(--tank-scale)); }
.tide-root[data-size='pet'][data-gate='on'] .clock-face { display: none; }
.tide-root[data-size='pet'][data-gate='on'] .pet-stats { margin-top: 0; padding-top: 0; border-top: 0; }
.led { width: 6px; height: 6px; display: block; background: #a9e3a0; box-shadow: 0 0 0 2px #a9e3a026, 0 0 0 4px #a9e3a012; }
.top-controls { position: relative; z-index: 5; grid-column: 3; justify-self: end; display: flex; align-items: stretch; gap: 0; background: rgba(6, 25, 31, .94); border: 2px solid #4b919a; border-radius: 0; box-shadow: 3px 3px 0 rgba(2, 13, 17, .62); pointer-events: auto; transition: opacity .12s steps(2), translate .12s steps(2); }
.top-controls button, .drag-grip { position: relative; pointer-events: auto; height: 40px; padding: 0 10px; display: flex; align-items: center; justify-content: center; gap: 6px; background: transparent; color: #f1e3c2; border: 0; border-radius: 0; transition: background .1s, color .1s, box-shadow .1s; }
.top-controls .icon { width: 16px; height: 16px; display: block; flex-shrink: 0; }
.control-label { display: block; font: 600 11px/1 "Noto Serif SC Variable", "Songti SC", serif; letter-spacing: .5px; white-space: nowrap; }
.rail-toggle { min-width: 66px; border-right: 2px solid #4b919a66 !important; cursor: pointer; }
.topbar-hide { min-width: 60px; border-left: 2px solid #4b919a66 !important; cursor: pointer; }
.rail-toggle:hover, .topbar-hide:hover, .drag-grip:hover { background: rgba(42, 103, 112, .7); color: var(--gold-200, #ffe6ab); }
.rail-toggle:active, .topbar-hide:active { background: rgba(242, 202, 132, .22); box-shadow: inset 0 0 0 2px #f2ca845c; }
.tide-root[data-rail='collapsed'] .rail-toggle { color: var(--gold-200, #ffe6ab); background: #e9bb642e; box-shadow: inset 0 0 0 2px #f1cd8066; }
.drag-grip { min-width: 56px; cursor: grab; }
.grip-dots { display: grid; grid-template-columns: repeat(3, 3px); grid-template-rows: repeat(2, 3px); gap: 3px; }
.grip-dots i { width: 3px; height: 3px; display: block; background: var(--gold-300, #f2ca84); opacity: .95; }
.drag-grip:active { background: rgba(242, 202, 132, .18); cursor: grabbing; }
.topbar-reveal { position: absolute; right: 14px; top: 14px; z-index: 6; width: 32px; height: 32px; padding: 0; display: none; place-items: center; background: rgba(6, 25, 31, .88); color: var(--gold-200, #ffe6ab); border: 2px solid #4b919a; border-radius: 0; box-shadow: 2px 2px 0 rgba(2, 13, 17, .55); pointer-events: auto; cursor: pointer; }
.topbar-reveal .icon { width: 16px; height: 16px; display: block; }
.topbar-reveal:hover { background: rgba(42, 103, 112, .82); border-color: var(--gold-300, #f2ca84); }
.topbar-reveal:active { translate: 1px 1px; box-shadow: 1px 1px 0 rgba(2, 13, 17, .55); }
.tide-root[data-topbar='hidden'] .topbar-reveal { display: grid; }
.tide-root[data-topbar='hidden'] .top-controls { opacity: 0; translate: 0 calc(-4px / var(--tank-scale)); pointer-events: none; }
.tide-root[data-topbar='hidden'] .top-controls [data-tip]::after { opacity: 0 !important; }
.tide-root[data-topbar='shown'] .top-controls, .tide-root[data-topbar='peek'] .top-controls { opacity: 1; translate: 0 0; }
.top-controls [data-tip]::after, .topbar-reveal[data-tip]::after { content: attr(data-tip); position: absolute; left: 50%; top: calc(100% + 8px / var(--tank-scale)); translate: -50% 0; z-index: 12; padding: calc(5px / var(--tank-scale)) calc(8px / var(--tank-scale)); color: var(--cream-100, #f7efd9); background: rgba(4, 22, 27, .98); border: calc(1px / var(--tank-scale)) solid #5b9da5; box-shadow: calc(2px / var(--tank-scale)) calc(2px / var(--tank-scale)) 0 rgba(2, 13, 17, .6); font: 600 calc(10px / var(--tank-scale))/1.25 "Noto Serif SC Variable", serif; white-space: nowrap; opacity: 0; pointer-events: none; transition: opacity .12s steps(2); }
.top-controls [data-tip]:hover::after, .top-controls [data-tip]:focus-visible::after, .topbar-reveal[data-tip]:hover::after, .topbar-reveal[data-tip]:focus-visible::after { opacity: 1; }
.top-controls button:focus-visible, .topbar-reveal:focus-visible { outline: calc(2px / var(--tank-scale)) solid var(--gold-200, #ffe6ab); outline-offset: calc(-4px / var(--tank-scale)); }
.gate-banner { position: absolute; left: 50%; top: 124px; translate: -50% 0; z-index: 8; display: none; flex-direction: column; align-items: center; gap: 4px; padding: 8px 16px; color: var(--cream-100, #f7efd9); background: rgba(6, 25, 31, .96); border: 2px solid var(--gold-300, #f2ca84); border-radius: 0; box-shadow: 3px 3px 0 rgba(2, 13, 17, .6); text-align: center; cursor: pointer; }
.gate-banner.show { display: flex; }
.drop-veil { position: absolute; left: 50%; top: 50%; translate: -50% -50%; z-index: 18; width: min(62%, 330px); padding: 15px 18px; display: flex; align-items: center; justify-content: center; gap: 12px; color: var(--cream-100, #f7efd9); background: rgba(4, 22, 27, .96); border: 2px solid var(--mint-300, #93e6cd); box-shadow: 5px 5px 0 rgba(2, 13, 17, .72); text-align: left; pointer-events: none; }
.drop-veil[hidden] { display: none; }
.drop-veil strong { font: 600 11px/1.5 "Noto Serif SC Variable", serif; letter-spacing: .4px; }
.drop-bottle { display: grid; place-items: center; width: 28px; height: 36px; flex-shrink: 0; color: var(--gold-200); background: #93e6cd1f; border: 2px solid var(--mint-300); font: 16px/1 var(--font-pixel); }
.fish-whisper { position: absolute; right: 24px; top: 78px; z-index: 15; display: flex; align-items: center; gap: 8px; max-width: 226px; padding: 8px 7px 8px 8px; color: var(--cream-100, #f7efd9); background: rgba(6, 25, 31, .97); border: 2px solid var(--mint-300, #93e6cd); box-shadow: 3px 3px 0 rgba(2, 13, 17, .65); font: 10px/1.5 "Noto Serif SC Variable", serif; text-align: left; pointer-events: auto; opacity: 0; transform: translate3d(10px, 6px, 0) scale(.94); transform-origin: 18% 100%; transition: opacity .22s steps(3), transform .42s cubic-bezier(.16, 1, .3, 1); }
.fish-whisper.show { opacity: 1; transform: translate3d(0, 0, 0) scale(1); }
.fish-whisper::after { content: ''; position: absolute; left: 22px; bottom: -7px; width: 10px; height: 10px; background: rgba(6, 25, 31, .97); border-right: 2px solid var(--mint-300, #93e6cd); border-bottom: 2px solid var(--mint-300, #93e6cd); transform: rotate(45deg); }
.fish-whisper::before { content: ''; position: absolute; right: 9px; top: -10px; width: 3px; height: 3px; background: var(--gold-200, #ffe6ab); box-shadow: 5px 3px 0 #93e6cd, -3px 5px 0 #ffe6ab; opacity: 0; transform: translate3d(0, 4px, 0) scale(.5); }
.fish-whisper.show[data-source='model']::before { animation: whisperSpark 1.1s steps(3) 2 .3s forwards; }
.fish-whisper[hidden] { display: none; }
.fish-whisper-icon { width: 18px; height: 14px; flex-shrink: 0; transform-origin: 50% 50%; }
.fish-whisper-icon svg { display: block; width: 18px; height: 14px; }
.fish-whisper.show[data-phase='showing'] .fish-whisper-icon { animation: whisperFish 1.7s steps(3) 2; }
.fish-whisper-copy { min-width: 0; flex: 1; overflow-wrap: anywhere; }
.fish-whisper-dots { display: inline-flex; align-items: center; gap: 2px; flex-shrink: 0; }
.fish-whisper-dots[hidden] { display: none; }
.fish-whisper-dots i { width: 3px; height: 3px; background: var(--mint-300, #93e6cd); opacity: .35; animation: whisperDot 1.2s steps(2) infinite; }
.fish-whisper-dots i:nth-child(2) { animation-delay: .18s; }
.fish-whisper-dots i:nth-child(3) { animation-delay: .36s; }
.fish-whisper-close { width: 20px; height: 20px; flex-shrink: 0; border: 1px solid var(--sea-600); background: var(--sea-850); color: var(--mist-300); border-radius: 0; font: 11px/1 var(--font-pixel); }
.fish-whisper-close:hover { color: var(--gold-200); border-color: var(--gold-300); }
@keyframes whisperFish { 0%, 100% { transform: translate3d(0, 0, 0) rotate(0deg); } 35% { transform: translate3d(2px, -2px, 0) rotate(-5deg); } 68% { transform: translate3d(-1px, 1px, 0) rotate(3deg); } }
@keyframes whisperDot { 0%, 100% { opacity: .25; transform: scale(.8); } 50% { opacity: 1; transform: scale(1.15); } }
@keyframes whisperSpark { 0% { opacity: 0; transform: translate3d(0, 4px, 0) scale(.5); } 45% { opacity: 1; transform: translate3d(0, 0, 0) scale(1); } 100% { opacity: 0; transform: translate3d(0, -4px, 0) scale(.7); } }
.clip-quick { position: absolute; left: 50%; top: 90px; translate: -50% 0; z-index: 16; width: min(76%, 360px); padding: 10px 12px; display: flex; align-items: center; gap: 9px; color: var(--cream-100, #f7efd9); background: rgba(6, 25, 31, .97); border: 2px solid var(--gold-300, #f2ca84); box-shadow: 4px 4px 0 rgba(2, 13, 17, .65); font: 10px/1.45 "Noto Serif SC Variable", serif; pointer-events: auto; }
.clip-quick[hidden] { display: none; }
.clip-quick-text { flex: 1; min-width: 0; }
.clip-quick-action { flex-shrink: 0; padding: 5px 8px; border: 2px solid var(--gold-200); background: var(--gold-300); color: var(--sea-900); border-radius: 0; font: 700 10px/1 "Noto Serif SC Variable", serif; }
.clip-quick-close { flex-shrink: 0; width: 24px; height: 24px; border: 1px solid var(--sea-600); background: var(--sea-850); color: var(--mist-300); border-radius: 0; font: 13px/1 var(--font-pixel); }
.tide-root[data-drop='on'] .drop-veil { animation: dropFloat .7s steps(3) infinite alternate; }
@keyframes dropFloat { from { translate: -50% calc(-50% - 3px); } to { translate: -50% calc(-50% + 3px); } }
.banner-title { font: 600 20px/1.2 "Noto Serif SC Variable", "Songti SC", serif; letter-spacing: 4px; color: var(--gold-200, #ffe6ab); }
.banner-line { font: 12px/1.4 "Noto Serif SC Variable", "Songti SC", serif; }
.banner-sub { font: 10px/1.4 "Noto Serif SC Variable", "Songti SC", serif; color: #b9d8cf; }
.tide-root[data-size='pet'] .gate-banner { top: calc(80px / var(--tank-scale)); }
.tide-root[data-size='pet'] .topbar-hide { width: calc(24px / var(--tank-scale)); height: calc(36px / var(--tank-scale)); border-left-width: calc(2px / var(--tank-scale)); }
.tide-root[data-size='pet'] .topbar-hide .icon { width: calc(16px / var(--tank-scale)); height: calc(16px / var(--tank-scale)); }
.aquarium-caption { position: absolute; left: 14px; top: 106px; width: 204px; display: flex; align-items: flex-start; gap: 0; padding: 6px 9px; background: rgba(6, 25, 31, .88); border: 2px solid #4b919aaa; border-radius: 0; box-shadow: 3px 3px 0 rgba(2, 13, 17, .5); pointer-events: none; }
.caption-rule { display: none; }
.tide-line { font-family: "Noto Serif SC Variable", serif; font-size: 11px; letter-spacing: .3px; color: #f1ecd6; margin: 0; line-height: 1.62; white-space: pre-line; }
.weather-tag { position: absolute; left: 14px; bottom: 14px; display: flex; align-items: center; gap: 6px; background: rgba(6, 25, 31, .9); border: 2px solid #4b919aaa; border-radius: 0; box-shadow: 3px 3px 0 rgba(2, 13, 17, .45); pointer-events: auto; padding: 5px 9px; font: 10px "Noto Serif SC Variable", serif; letter-spacing: .4px; color: var(--cream-100, #f7efd9); max-width: 230px; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; text-align: left; }
.weather-tag::before { content: ''; width: 6px; height: 6px; flex-shrink: 0; background: var(--gold-300, #f2ca84); box-shadow: 2px -2px 0 0 #f2ca8480; }
.weather-tag:hover { background: rgba(21, 63, 72, .98); border-color: var(--gold-300, #f2ca84); }

.tank-rail { position: absolute; right: 14px; top: 50%; transform: translateY(-50%); display: flex; flex-direction: column; align-items: center; gap: 2px; padding: 6px 5px; background: rgba(6, 25, 31, .92); border: 2px solid #4b919aba; border-radius: 0; pointer-events: auto; box-shadow: 3px 3px 0 rgba(2, 13, 17, .55); transition: translate .16s steps(3), opacity .12s steps(2); }
.tide-root[data-rail='collapsed'] .tank-rail { translate: calc(100% + 12px) 0; opacity: 0; pointer-events: none; }
.ivory-btn { appearance: none; width: 32px; height: 32px; padding: 8px; background: transparent; border-radius: 0; display: grid; place-items: center; transition: background .1s, color .1s; color: #f1e3c2; }
.ivory-btn .icon { width: 16px; height: 16px; display: block; }
.ivory-btn:hover { background: #f0dd9d1f; color: var(--gold-200, #ffe6ab); }
.ivory-btn:active { transform: translate(1px, 1px); }
.ivory-btn.on, .ivory-btn[aria-pressed='true'] { color: var(--gold-200, #ffe6ab); background: #e9bb6424; box-shadow: inset 0 0 0 2px #f1cd8073; }
.feed-btn { color: var(--gold-200, #ffe6ab); background: #e5b65a1c; box-shadow: inset 0 0 0 2px #e5b65a40; }
.feed-btn.cooling, .feed-btn.cooling:hover, .feed-btn.cooling:active { opacity: .42; color: var(--gold-200, #ffe6ab); background: #e5b65a0f; box-shadow: inset 0 0 0 2px #e5b65a26; transform: none; cursor: progress; }
.rail-gap { height: 0; width: 14px; border-top: 2px solid #f1dfb430; margin: 3px 0; }
.tank-tip { position: absolute; left: 50%; top: 112px; translate: -50% 0; font-size: 11px; line-height: 1.55; max-width: 330px; padding: 6px 12px; color: var(--cream-100, #f7efd9); background: rgba(6, 25, 31, .96); border: 2px solid var(--gold-300, #f2ca84); border-radius: 0; opacity: 0; transition: opacity .12s steps(2); pointer-events: none; z-index: 8; text-align: center; white-space: pre-line; box-shadow: 3px 3px 0 rgba(2, 13, 17, .6); }
.tank-tip.show { opacity: 1; }

/* ---- Tide shelf drawer: counter-scaled so 320×280 still gets 1:1 readable UI ---- */
.shelf-drawer { display: none; position: absolute; left: 14px; top: 14px; width: calc(50% - 14px); height: calc(50% - 14px); transform: scale(2); transform-origin: 0 0; z-index: 2; background-color: var(--sea-900, #0a2128); background-image: linear-gradient(90deg, #ffffff07 1px, transparent 1px), linear-gradient(#ffffff07 1px, transparent 1px); background-size: 16px 16px; border: 2px solid var(--sea-600, #2c6b76); border-radius: 0; box-shadow: inset 0 0 0 3px #071a20, 3px 3px 0 #04161b; padding: 12px; flex-direction: column; overflow: hidden; }
.tide-root[data-mode='shelved'] .shelf-drawer { display: flex; }
.focus-sheet { display: none; position: absolute; left: 14px; top: 14px; width: calc(50% - 14px); height: calc(50% - 14px); transform: scale(2); transform-origin: 0 0; z-index: 6; padding: 16px; flex-direction: column; align-items: center; justify-content: center; gap: 11px; color: var(--cream-100, #f7efd9); background-color: var(--sea-900, #0a2128); background-image: linear-gradient(90deg, #ffffff07 1px, transparent 1px), linear-gradient(#ffffff07 1px, transparent 1px); background-size: 16px 16px; border: 2px solid var(--gold-300, #f2ca84); box-shadow: inset 0 0 0 3px #071a20, 4px 4px 0 #04161b; }
.tide-root[data-focus='on'] .focus-sheet { display: flex; }
.focus-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; width: 100%; }
.focus-title { display: block; font: 600 18px/1.2 "Noto Serif SC Variable", serif; letter-spacing: 2px; color: var(--gold-200); }
.focus-sub { margin: 5px 0 0; max-width: 205px; font: 10px/1.55 "Noto Serif SC Variable", serif; color: var(--mist-300); }
.focus-close { width: 26px; height: 26px; flex-shrink: 0; border: 2px solid var(--sea-600); background: var(--sea-850); color: var(--cream-200); border-radius: 0; font: 16px/1 var(--font-pixel); }
.focus-durations { display: inline-flex; border: 2px solid var(--sea-600); background: var(--sea-950); box-shadow: 2px 2px 0 var(--sea-950); }
.focus-duration { position: relative; cursor: pointer; }
.focus-duration input { position: absolute; inset: 0; opacity: 0; margin: 0; cursor: pointer; }
.focus-duration span { display: block; min-width: 56px; padding: 7px 9px; text-align: center; font: 10px/1 "Noto Serif SC Variable", serif; color: var(--mist-300); pointer-events: none; }
.focus-duration + .focus-duration span { border-left: 1px solid #245561; }
.focus-duration input:checked + span { color: var(--sea-900); background: var(--gold-300); font-weight: 700; }
.focus-duration input:focus-visible + span { outline: 2px solid var(--gold-200); outline-offset: -3px; }
.focus-duration input:disabled + span { opacity: .45; }
.focus-time { font: 400 36px/1 "Silkscreen", "Bricolage Grotesque Variable", monospace; letter-spacing: -1px; color: var(--cream-100); text-shadow: 2px 2px 0 #04161b; font-variant-numeric: tabular-nums; }
.focus-actions { display: flex; gap: 8px; align-items: center; }
.focus-primary, .focus-cancel { min-height: 32px; padding: 7px 12px; border: 2px solid var(--gold-200); border-radius: 0; background: var(--gold-300); color: var(--sea-900); box-shadow: 2px 2px 0 var(--gold-700); font: 700 11px/1 "Noto Serif SC Variable", serif; }
.focus-cancel { background: var(--sea-850); color: var(--mist-300); border-color: var(--sea-600); box-shadow: 2px 2px 0 var(--sea-950); }
.focus-glow { width: 100%; max-width: 240px; }
.focus-glow-label { display: block; margin-bottom: 5px; font: 10px/1.3 "Noto Serif SC Variable", serif; color: var(--mint-300); text-align: center; }
.focus-glow-bar { height: 6px; border: 1px solid #4b919a; background: var(--sea-950); overflow: hidden; }
.focus-glow-bar i { display: block; height: 100%; width: 100%; background: var(--gold-300); transform: scaleX(0); transform-origin: left center; transition: transform .25s steps(4); }
.focus-status { min-height: 16px; margin: 0; font: 9.5px/1.45 "Noto Serif SC Variable", serif; color: var(--mist-300); text-align: center; }
.palette-sheet { display: none; position: absolute; left: 14px; top: 14px; width: calc(50% - 14px); height: calc(50% - 14px); transform: scale(2); transform-origin: 0 0; z-index: 8; padding: 14px; flex-direction: column; gap: 8px; color: var(--cream-100, #f7efd9); background-color: var(--sea-900, #0a2128); background-image: linear-gradient(90deg, #ffffff07 1px, transparent 1px), linear-gradient(#ffffff07 1px, transparent 1px); background-size: 16px 16px; border: 2px solid var(--mint-300, #93e6cd); box-shadow: inset 0 0 0 3px #071a20, 4px 4px 0 #04161b; }
.tide-root[data-palette='on'] .palette-sheet { display: flex; }
.palette-head { display: flex; align-items: center; justify-content: space-between; }
.palette-title { font: 600 18px/1.2 "Noto Serif SC Variable", serif; letter-spacing: 2px; color: var(--gold-200); }
.palette-close { width: 26px; height: 26px; border: 2px solid var(--sea-600); background: var(--sea-850); color: var(--cream-200); border-radius: 0; font: 16px/1 var(--font-pixel); }
.palette-tabs { display: flex; border: 2px solid var(--sea-600); background: var(--sea-950); }
.palette-tab { flex: 1; min-height: 28px; border: 0; background: transparent; color: var(--mist-300); font: 600 10px/1 "Noto Serif SC Variable", serif; }
.palette-tab + .palette-tab { border-left: 1px solid #245561; }
.palette-tab[aria-selected='true'] { color: var(--sea-900); background: var(--gold-300); }
.palette-search { width: 100%; min-height: 34px; padding: 7px 10px; border: 2px solid var(--sea-600); background: var(--sea-950); color: var(--cream-100); border-radius: 0; font: 11px/1.3 "Noto Serif SC Variable", serif; outline: none; }
.palette-search:focus { border-color: var(--gold-300); }
.palette-list { flex: 1; min-height: 0; overflow-y: auto; display: flex; flex-direction: column; gap: 5px; }
.palette-row { width: 100%; min-height: 44px; padding: 7px 9px; border: 2px solid var(--sea-700); background: var(--sea-850); color: var(--cream-100); border-radius: 0; text-align: left; }
.palette-row[aria-selected='true'], .palette-row:hover { border-color: var(--gold-300); background: var(--sea-800); }
.palette-row strong { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font: 600 11px/1.35 "Noto Serif SC Variable", serif; }
.palette-row small { display: block; margin-top: 3px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font: 9px/1.25 "Noto Serif SC Variable", serif; color: var(--mist-300); }
.palette-empty { margin: auto; padding: 20px 10px; text-align: center; font: 10px/1.6 "Noto Serif SC Variable", serif; color: var(--mist-400); }
.palette-status { min-height: 14px; margin: 0; text-align: center; font: 9px/1.3 "Noto Serif SC Variable", serif; color: var(--gold-300); }
.mixer-sheet { display: none; position: absolute; left: 14px; top: 14px; width: calc(50% - 14px); height: calc(50% - 14px); transform: scale(2); transform-origin: 0 0; z-index: 9; padding: 11px 13px; flex-direction: column; gap: 7px; color: var(--cream-100, #f7efd9); background-color: var(--sea-900, #0a2128); background-image: linear-gradient(90deg, #ffffff07 1px, transparent 1px), linear-gradient(#ffffff07 1px, transparent 1px); background-size: 16px 16px; border: 2px solid var(--gold-300, #f2ca84); box-shadow: inset 0 0 0 3px #071a20, 4px 4px 0 #04161b; }
.tide-root[data-mixer='on'] .mixer-sheet { display: flex; }
.mixer-sheet-head { display: flex; align-items: center; gap: 7px; }
.mixer-sheet-title { margin-right: auto; font: 600 17px/1.1 "Noto Serif SC Variable", serif; letter-spacing: 1.5px; color: var(--gold-200); }
.mixer-sheet-toggle, .mixer-sheet-close { min-height: 25px; border: 2px solid var(--sea-600); background: var(--sea-850); color: var(--cream-100); border-radius: 0; font: 9px/1 "Noto Serif SC Variable", serif; }
.mixer-sheet-toggle { padding: 0 9px; }
.mixer-sheet-toggle[aria-pressed='true'] { background: var(--gold-300); border-color: var(--gold-200); color: var(--sea-900); font-weight: 700; }
.mixer-sheet-close { width: 25px; padding: 0; font: 14px/1 var(--font-pixel); }
.mixer-sheet-presets { display: flex; flex-wrap: wrap; gap: 4px; }
.mixer-sheet-preset { padding: 4px 7px; border: 2px solid var(--sea-700); background: var(--sea-950); color: var(--mist-300); border-radius: 0; font: 8.5px/1 "Noto Serif SC Variable", serif; }
.mixer-sheet-preset[aria-pressed='true'] { color: var(--sea-900); background: var(--gold-300); border-color: var(--gold-200); font-weight: 700; }
.mixer-sheet-channels { display: flex; flex-direction: column; gap: 2px; }
.mixer-sheet-row { display: grid; grid-template-columns: 72px minmax(0, 1fr) 26px; gap: 6px; align-items: center; min-height: 21px; font: 9px/1 "Noto Serif SC Variable", serif; }
.mixer-sheet-row input[type='range'] { width: 100%; height: 14px; accent-color: var(--gold-300); }
.mixer-sheet-row output { text-align: right; font: 8px/1 var(--font-pixel); color: var(--mint-300); }
.mixer-sheet-foot { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-top: auto; padding-top: 5px; border-top: 1px solid #245561; font: 8.5px/1.2 "Noto Serif SC Variable", serif; color: var(--mist-300); }
.mixer-sheet-warm-row { display: flex; align-items: center; gap: 5px; }
.mixer-sheet-warm { max-width: 82px; border: 1px solid var(--sea-600); background: var(--sea-950); color: var(--cream-100); font: 8.5px/1.2 "Noto Serif SC Variable", serif; }
.mixer-sheet-feedback { display: flex; align-items: center; gap: 4px; white-space: nowrap; }
.mixer-sheet-feedback input { accent-color: var(--gold-300); }
html[data-font='latin'] .mixer-sheet-row { grid-template-columns: 86px minmax(0, 1fr) 26px; }
.drawer-head { display: flex; align-items: center; gap: 9px; min-height: 32px; margin-bottom: 6px; padding-right: 42px; flex-shrink: 0; }
.drawer-symbol { display: grid; place-items: center; align-content: center; width: 30px; height: 32px; color: var(--gold-300, #f2ca84); background: #f2ca8412; border-radius: 0; border: 2px solid #f2ca8466; box-shadow: 2px 2px 0 var(--sea-950, #04161b); font: 600 16px/1.05 "Noto Serif SC Variable", serif; }
.drawer-symbol small { margin-top: 3px; font: 400 6px/1 "Silkscreen", "Bricolage Grotesque Variable", sans-serif; letter-spacing: .8px; }
.drawer-title-line { display: flex; align-items: center; gap: 11px; }
.drawer-title { font-family: "Noto Serif SC Variable", serif; font-size: 16px; line-height: 1.15; touch-action: manipulation; color: var(--cream-100, #f7efd9); font-weight: 600; letter-spacing: 2px; }
.drawer-count { font: 400 8px/1 "Silkscreen", "Bricolage Grotesque Variable", sans-serif; color: var(--gold-300, #f2ca84); padding: 3px 6px; border: 1px solid #f2ca8455; background: #f2ca8412; border-radius: 0; letter-spacing: .7px; }
.drawer-english { display: none; }
.drawer-english b { font: 400 8px/1 "Silkscreen", "Bricolage Grotesque Variable", sans-serif; letter-spacing: 1.5px; color: var(--mint-300, #93e6cd); margin-right: 3px; }
.drawer-back { position: absolute; right: 10px; top: 10px; background: #0f2c35 !important; border: 2px solid #3d7f88aa !important; border-radius: 0; width: 32px; height: 32px; display: grid; place-items: center; padding: 6px; color: var(--gold-300, #f2ca84); box-shadow: 2px 2px 0 var(--sea-950, #04161b); }
.drawer-back:hover { background: var(--gold-300, #f2ca84) !important; border-color: var(--gold-200, #ffe6ab) !important; color: var(--sea-900, #0a2128); }
.drawer-back .icon { width: 16px; height: 16px; display: block; }
.drawer-tabs { display: flex; gap: 6px; margin-bottom: 6px; flex-shrink: 0; }
.drawer-tab { flex: 1; height: 28px; padding: 0 8px; display: flex; align-items: center; justify-content: center; gap: 7px; color: var(--mist-300, #a9c8be); background: #071d23; border: 2px solid var(--sea-700, #1d4c57) !important; border-radius: 0; box-shadow: 2px 2px 0 #04161b; font: 600 11px/1 "Noto Serif SC Variable", serif; letter-spacing: .5px; cursor: pointer; }
.drawer-tab:hover { color: var(--gold-200, #ffe6ab); border-color: var(--sea-500, #3f8a93) !important; }
.drawer-tab[aria-selected='true'] { color: var(--gold-200, #ffe6ab); background: #f2ca8418; border-color: var(--gold-300, #f2ca84) !important; box-shadow: inset 0 -2px 0 var(--gold-300, #f2ca84), 2px 2px 0 #04161b; }
.drawer-tab-count { min-width: 18px; padding: 2px 4px; color: var(--mist-300, #a9c8be); background: #04161b; border: 1px solid #3d7f88; font: 400 8px/1 "Silkscreen", "Bricolage Grotesque Variable", sans-serif; letter-spacing: .3px; }
.drawer-tab[aria-selected='true'] .drawer-tab-count { color: var(--sea-900, #0a2128); background: var(--gold-300, #f2ca84); border-color: var(--gold-200, #ffe6ab); }
.drawer-panels { position: relative; flex: 1; min-height: 0; }
.drawer-panel { height: 100%; min-height: 0; }
.drawer-panel[hidden] { display: none; }
.file-panel, .clip-panel { display: flex; flex-direction: column; }
.clip-panel { gap: 4px; }
.clip-rows { list-style: none; margin: 0; padding: 0 2px 0 0; display: flex; flex-direction: column; gap: 6px; flex: 1; min-height: 0; overflow-y: auto; scrollbar-width: thin; scrollbar-color: var(--sea-500, #3f8a93) transparent; }
.clip-row { display: flex; align-items: flex-start; flex-shrink: 0; gap: 6px; border: 2px solid var(--sea-700, #1d4c57); background: var(--sea-850, #0f2c35); padding: 5px 7px; }
.clip-row:hover { background: var(--sea-800, #143842); border-color: var(--sea-500, #3f8a93); }
.clip-copy { flex: 1; min-width: 0; }
.clip-copy p { margin: 0; font: 11.5px/1.35 "Noto Serif SC Variable", serif; color: var(--cream-100, #f7efd9); white-space: normal; overflow-wrap: anywhere; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.clip-copy span { display: block; margin-top: 2px; font: 9px/1.15 "Noto Serif SC Variable", serif; color: var(--mist-400, #7fa39a); letter-spacing: .3px; }
.clip-actions { display: flex; align-items: center; flex-shrink: 0; gap: 3px; }
.clip-act { flex-shrink: 0; min-height: 28px; border: 2px solid var(--sea-600, #2c6b76); background: var(--sea-900, #0a2128); color: var(--gold-300, #f2ca84); padding: 5px 7px; font: 10px/1 "Noto Serif SC Variable", serif; cursor: pointer; }
.clip-act:hover:not(:disabled) { background: var(--sea-800, #143842); border-color: var(--gold-300, #f2ca84); }
.clip-act:active:not(:disabled) { translate: 1px 1px; }
.clip-act.quiet { border-color: transparent; background: transparent; color: var(--mist-400, #7fa39a); }
.clip-act.quiet:hover:not(:disabled) { color: var(--coral-400, #f07a86); background: #f07a861a; }
.clip-act:disabled { opacity: .45; cursor: progress; }
.clip-empty { padding: 18px 8px; font: 11px/1.7 "Noto Serif SC Variable", serif; color: var(--mist-400, #7fa39a); text-align: center; }
.clip-more { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-shrink: 0; padding: 3px 2px 0; font: 9.5px/1.4 "Noto Serif SC Variable", serif; color: var(--mist-400, #7fa39a); }
.clip-more[hidden] { display: none; }
.shelf-rows { display: flex; flex-direction: column; gap: 6px; list-style: none; padding: 0 2px 0 0; margin: 0; overflow-y: auto; scrollbar-width: thin; scrollbar-color: var(--sea-500, #3f8a93) transparent; flex: 1; min-height: 0; }
.shelf-row { display: flex; align-items: center; gap: 5px; border: 2px solid var(--sea-700, #1d4c57); background: var(--sea-850, #0f2c35); padding: 3px 6px; border-radius: 0; min-height: 32px; }
.shelf-row:hover { background: var(--sea-800, #143842); border-color: var(--sea-500, #3f8a93); }
.shelf-row input[type='checkbox'] { appearance: none; width: 16px; height: 16px; margin: 0 2px 0 0; border: 2px solid var(--sea-500, #3f8a93); border-radius: 0; flex-shrink: 0; display: grid; place-items: center; background: var(--sea-950, #04161b); }
.shelf-row input[type='checkbox']:checked { background: var(--gold-300, #f2ca84); border-color: var(--gold-200, #ffe6ab); }
.shelf-row input[type='checkbox']:disabled { opacity: .5; }
.shelf-row input[type='checkbox']:checked::before { content: ''; width: 10px; height: 10px; background: var(--sea-950, #04161b); clip-path: polygon(14% 44%, 0 65%, 50% 100%, 100% 16%, 80% 0%, 43% 62%); }
.file-glyph { color: var(--gold-300, #f2ca84); width: 16px; height: 16px; flex-shrink: 0; display: grid; place-items: center; }
.file-glyph .icon { width: 14px; height: 14px; display: block; }
.file-text { flex: 1; overflow: hidden; display: flex; flex-direction: column; gap: 1px; }
.file-text strong { white-space: nowrap; text-overflow: ellipsis; overflow: hidden; font-weight: 550; color: var(--cream-100, #f7efd9); font-size: 11px; line-height: 1.15; }
.file-text > span { font-size: 8px; line-height: 1.15; color: var(--mist-400, #7fa39a); letter-spacing: .2px; }
.copy-file, .remove-file { width: 24px; height: 24px; display: grid; place-items: center; padding: 4px !important; border-radius: 0; color: var(--mist-300, #a9c8be); background: transparent !important; }
.copy-file .icon, .remove-file .icon { width: 14px; height: 14px; display: block; }
.copy-file:hover, .remove-file:hover { color: var(--gold-200, #ffe6ab); background: #f2ca841f !important; box-shadow: inset 0 0 0 2px #f2ca8466; }
.shelf-empty { display: flex; flex-direction: column; justify-content: center; align-items: center; row-gap: 6px; min-height: 100%; text-align: center; color: #8fb1a8; }
.shelf-empty .empty-glyph { width: 36px; height: 36px; display: grid; place-items: center; border: 2px dashed var(--sea-500, #3f8a93); background: var(--sea-950, #04161b); border-radius: 0; font: 22px/1 "Noto Serif SC Variable", serif; color: var(--gold-300, #f2ca84); }
.shelf-empty p { margin: 0; font: 15px "Noto Serif SC Variable", serif; color: var(--cream-200, #e4d9be); letter-spacing: 1px; }
.shelf-empty > span:last-child { font-size: 9.5px; line-height: 1.7; letter-spacing: .15px; }
.drawer-foot { display: flex; align-items: center; gap: 8px; margin-top: 6px; flex-shrink: 0; }
.shelf-actions[hidden], .quiet-text-btn[hidden], .clip-foot[hidden] { display: none; }
.clip-foot { display: flex; flex: 1; align-items: center; justify-content: space-between; gap: 8px; }
.drawer-foot-note { font: 9.5px/1.3 "Noto Serif SC Variable", serif; color: var(--mist-400, #7fa39a); letter-spacing: .2px; }
.clip-settings-btn { margin-left: 0; }
.drawer-status { position: absolute; left: 14px; right: 14px; bottom: 44px; z-index: 4; margin: 0; padding: 6px 9px; color: var(--cream-100, #f7efd9); background: rgba(4, 22, 27, .98); border: 2px solid var(--gold-300, #f2ca84); box-shadow: 3px 3px 0 rgba(2, 13, 17, .65); font: 600 10.5px/1.35 "Noto Serif SC Variable", serif; text-align: center; opacity: 0; translate: 0 4px; pointer-events: none; transition: opacity .12s steps(2), translate .12s steps(2); }
.drawer-status.show { opacity: 1; translate: 0 0; }
.shelf-actions { display: flex; gap: 6px; align-items: center; }
.ink-btn { background: transparent !important; color: var(--gold-300, #f2ca84); border: 2px solid #3d7f88 !important; padding: 6px 9px; border-radius: 0; font: 10.5px "Noto Serif SC Variable", serif; letter-spacing: .4px; box-shadow: 2px 2px 0 var(--sea-950, #04161b); }
.ink-btn:hover { background: #f2ca841a !important; border-color: var(--gold-300, #f2ca84) !important; }
.ink-btn:active { transform: translate(1px, 1px); box-shadow: 1px 1px 0 var(--sea-950, #04161b); }
.ink-btn.solidify-btn { background: var(--gold-300, #f2ca84) !important; color: var(--sea-900, #0a2128); border-color: var(--gold-200, #ffe6ab) !important; padding: 6px 10px; display: flex; gap: 6px; align-items: center; box-shadow: 2px 2px 0 var(--gold-700, #7d5a27); }
.ink-btn.solidify-btn:hover { background: var(--gold-200, #ffe6ab) !important; }
.ink-btn.solidify-btn small { font-size: 9px; opacity: .62; }
.quiet-text-btn { background: none; border: none; color: var(--mist-400, #7fa39a); font-size: 9.5px; padding: 6px 1px; border-bottom: 2px solid #3d7f8866; margin-left: auto; white-space: nowrap; }
.quiet-text-btn:hover { color: var(--gold-200, #ffe6ab); }

/* ---- Pet mode: 0.5× keeps the same pixel grid, hiding decorative badges ---- */
.tide-root[data-size='pet'] .plate,
.tide-root[data-size='pet'] .state-plate,
.tide-root[data-size='pet'] .aquarium-caption { position: absolute; width: 1px; height: 1px; padding: 0; border: 0; overflow: hidden; clip-path: inset(50%); opacity: 0; pointer-events: none; }
.tide-root[data-size='pet'] .hud-bar { top: calc(8px / var(--tank-scale)); left: calc(8px / var(--tank-scale)); right: calc(8px / var(--tank-scale)); gap: calc(6px / var(--tank-scale)); align-items: start; }
.tide-root[data-size='pet'] .clock-plate { height: auto; min-height: calc(40px / var(--tank-scale)); padding: calc(3px / var(--tank-scale)) calc(9px / var(--tank-scale)); gap: 0; border-width: calc(2px / var(--tank-scale)); box-shadow: calc(3px / var(--tank-scale)) calc(3px / var(--tank-scale)) 0 rgba(2, 13, 17, .62); }
.tide-root[data-size='pet'] .clock-face { gap: calc(1px / var(--tank-scale)); }
.tide-root[data-size='pet'] .clock-time { font-size: calc(14px / var(--tank-scale)); letter-spacing: 0; text-shadow: calc(1px / var(--tank-scale)) calc(1px / var(--tank-scale)) 0 #33212a; }
.tide-root[data-size='pet'] .clock-date { font-size: calc(8px / var(--tank-scale)); letter-spacing: calc(.45px / var(--tank-scale)); text-shadow: calc(1px / var(--tank-scale)) calc(1px / var(--tank-scale)) 0 #0c2e35; }
.tide-root[data-size='pet'][data-gate-ready='on'] .pet-stats { display: none; }
.tide-root[data-size='pet'] .gate-prompt { position: static; translate: none; margin: calc(2px / var(--tank-scale)) 0 0; min-height: 0; padding: calc(2px / var(--tank-scale)) calc(5px / var(--tank-scale)); gap: calc(3px / var(--tank-scale)); border-width: calc(1px / var(--tank-scale)) !important; box-shadow: none; }
.tide-root[data-size='pet'] .gate-prompt:active { translate: 0 1px; }
.tide-root[data-size='pet'] .gate-prompt-title { font-size: calc(9px / var(--tank-scale)); letter-spacing: calc(.4px / var(--tank-scale)); }
.tide-root[data-size='pet'] .gate-prompt-hint { padding-left: calc(4px / var(--tank-scale)); font-size: calc(7px / var(--tank-scale)); letter-spacing: 0; }
.tide-root[data-size='pet'] .weather-tag { left: calc(8px / var(--tank-scale)); bottom: calc(8px / var(--tank-scale)); gap: calc(6px / var(--tank-scale)); font-size: calc(10px / var(--tank-scale)); padding: calc(5px / var(--tank-scale)) calc(8px / var(--tank-scale)); border-radius: 0; border-width: calc(2px / var(--tank-scale)); max-width: calc(240px / var(--tank-scale)); opacity: 0; pointer-events: none; transition: opacity .18s; }
.tide-root[data-size='pet'] .weather-tag::before { width: calc(6px / var(--tank-scale)); height: calc(6px / var(--tank-scale)); box-shadow: calc(2px / var(--tank-scale)) calc(-2px / var(--tank-scale)) 0 0 #f2ca8480; }
.tide-root[data-size='pet']:hover .weather-tag { opacity: 1; pointer-events: auto; }
.tide-root[data-size='pet'] .top-controls { gap: 0; border-width: calc(2px / var(--tank-scale)); box-shadow: calc(3px / var(--tank-scale)) calc(3px / var(--tank-scale)) 0 rgba(2, 13, 17, .62); }
.tide-root[data-size='pet'] .control-label { display: none; }
.tide-root[data-size='pet'] .top-controls button, .tide-root[data-size='pet'] .drag-grip { height: calc(36px / var(--tank-scale)); min-width: 0; padding: 0; gap: 0; }
.tide-root[data-size='pet'] .rail-toggle { width: calc(36px / var(--tank-scale)); border-radius: 0; border-right-width: calc(2px / var(--tank-scale)); }
.tide-root[data-size='pet'] .rail-toggle .icon { width: calc(16px / var(--tank-scale)); height: calc(16px / var(--tank-scale)); }
.tide-root[data-size='pet'] .drag-grip { width: calc(36px / var(--tank-scale)); border-radius: 0; border-width: 0; }
.tide-root[data-size='pet'] .grip-dots { grid-template-columns: repeat(3, calc(3px / var(--tank-scale))); grid-template-rows: repeat(2, calc(3px / var(--tank-scale))); gap: calc(3px / var(--tank-scale)); }
.tide-root[data-size='pet'] .grip-dots i { width: calc(3px / var(--tank-scale)); height: calc(3px / var(--tank-scale)); }
.tide-root[data-size='pet'] .topbar-reveal { right: calc(8px / var(--tank-scale)); top: calc(8px / var(--tank-scale)); width: calc(32px / var(--tank-scale)); height: calc(32px / var(--tank-scale)); border-width: calc(2px / var(--tank-scale)); box-shadow: calc(2px / var(--tank-scale)) calc(2px / var(--tank-scale)) 0 rgba(2, 13, 17, .55); }
.tide-root[data-size='pet'] .topbar-reveal .icon { width: calc(16px / var(--tank-scale)); height: calc(16px / var(--tank-scale)); }
.tide-root[data-size='pet'] .tank-rail { right: calc(8px / var(--tank-scale)); top: calc(50% + 20px / var(--tank-scale)); padding: calc(5px / var(--tank-scale)) calc(4px / var(--tank-scale)); gap: calc(1px / var(--tank-scale)); border-radius: 0; border-width: calc(2px / var(--tank-scale)); box-shadow: calc(3px / var(--tank-scale)) calc(3px / var(--tank-scale)) 0 rgba(2, 13, 17, .55); }
.tide-root[data-size='pet'] .ivory-btn { width: calc(28px / var(--tank-scale)); height: calc(28px / var(--tank-scale)); padding: calc(6px / var(--tank-scale)); border-radius: 0; }
.tide-root[data-size='pet'] .ivory-btn .icon { width: calc(16px / var(--tank-scale)); height: calc(16px / var(--tank-scale)); }
.tide-root[data-size='pet'] .rail-gap { width: calc(14px / var(--tank-scale)); margin: calc(2px / var(--tank-scale)) 0; border-top-width: calc(2px / var(--tank-scale)); }
.tide-root[data-size='pet'] .tank-tip { top: calc(112px / var(--tank-scale)); font-size: calc(11px / var(--tank-scale)); max-width: calc(290px / var(--tank-scale)); padding: calc(6px / var(--tank-scale)) calc(11px / var(--tank-scale)); border-radius: 0; border-width: calc(2px / var(--tank-scale)); }
/* Generic evolution beat: lightning strike, white flash, masked sparks and a short name card. */
.evolution-cinematic { position:absolute; inset:0; z-index:9; display:grid; place-items:center; overflow:hidden; pointer-events:none; }
.evo-flash { position:absolute; inset:0; background:#fff6d8; opacity:0; }
.evo-bolt { position:absolute; inset:0; opacity:0; }
.evo-bolt svg { display:block; width:100%; height:100%; }
.evo-sparks { position:absolute; left:50%; top:48%; width:0; height:0; }
.evo-sparks i { position:absolute; left:0; top:0; width:4px; height:4px; opacity:0; }
.evo-label { position:absolute; left:50%; top:62%; translate:-50% 0; min-width:190px; max-width:280px; display:grid; gap:3px; padding:8px 14px; text-align:center; background:rgba(4,22,27,.97); border:2px solid var(--gold-300, #f2ca84); box-shadow:3px 3px 0 rgba(2,13,17,.65); opacity:0; }
.evo-label strong { color:var(--gold-200, #ffe6ab); font-size:15px; letter-spacing:1px; }
.evo-label span { color:var(--mist-300, #a9c8be); font-size:10px; }
.evolution-cinematic.strike .evo-flash { animation:evo-flash .62s steps(5) both; }
.evolution-cinematic.strike .evo-bolt { animation:evo-bolt 1.08s steps(1) both; }
.evolution-cinematic.strike .evo-sparks i { animation:evo-spark .82s steps(8) both; animation-delay:calc(.34s + var(--delay, 0ms)); }
.evolution-cinematic.strike .evo-label { animation:evo-label 1.32s steps(6) .35s both; }
.tide-root[data-size='pet'] .evo-label { min-width:calc(190px / var(--tank-scale)); max-width:calc(280px / var(--tank-scale)); gap:calc(3px / var(--tank-scale)); padding:calc(8px / var(--tank-scale)) calc(14px / var(--tank-scale)); border-width:calc(2px / var(--tank-scale)); box-shadow:calc(3px / var(--tank-scale)) calc(3px / var(--tank-scale)) 0 rgba(2,13,17,.65); }
.tide-root[data-size='pet'] .evo-label strong { font-size:calc(15px / var(--tank-scale)); }
.tide-root[data-size='pet'] .evo-label span { font-size:calc(10px / var(--tank-scale)); }
@keyframes evo-flash { 0% { opacity:0; } 8% { opacity:.8; } 18% { opacity:.08; } 30% { opacity:.42; } 44%,100% { opacity:0; } }
@keyframes evo-bolt { 0% { opacity:0; } 5% { opacity:1; } 11% { opacity:.1; } 16% { opacity:1; } 36% { opacity:.78; } 55%,100% { opacity:0; } }
@keyframes evo-spark { 0% { opacity:0; transform:translate(0,0) scale(1); } 16% { opacity:1; } 100% { opacity:0; transform:translate(var(--dx,0),var(--dy,0)) scale(.4); } }
@keyframes evo-label { 0% { opacity:0; transform:translateY(8px); } 16%,78% { opacity:1; transform:translateY(0); } 100% { opacity:0; transform:translateY(-4px); } }
@media (prefers-reduced-motion: reduce) { .ivory-btn, .tank-tip, .tank-rail, .top-controls, .topbar-reveal, .rail-toggle, .drag-grip, .drawer-status { transition: none; } .fish-whisper { transform: none; transition: opacity .16s linear; } .fish-whisper.show { transform: none; } .fish-whisper-icon, .fish-whisper::before, .fish-whisper-dots i { animation: none !important; } .fish-whisper::before { display: none; } .fish-whisper-dots i { opacity: .7; transform: none; } }
/* The tank scales with the tank-scale variable; the 44px tip band above and the
   44px two-row metrics bar below stay at a fixed physical size in both presets. */
.tide-root { position: relative; width: 640px; height: calc(560px + 88px / var(--tank-scale)); overflow: hidden; color: var(--cream-100, #f7efd9); font-family: "Noto Serif SC Variable", "Songti SC", serif; isolation: isolate; --tank-scale: 1; transform: scale(var(--tank-scale)); transform-origin: 0 0; }
.tide-root button { appearance: none; border: 0; color: inherit; }
.aquarium { position: absolute; left: 0; top: calc(44px / var(--tank-scale)); width: 640px; height: 560px; z-index: 0; pointer-events: none; }
.aquarium canvas { position: absolute; left: 0; top: 0; width: 100%; height: 100%; pointer-events: auto; image-rendering: pixelated; user-select: none; -webkit-user-drag: none; touch-action: manipulation; }
.aquarium canvas.pixi-atmosphere { z-index: 0; pointer-events: none; }
.conch-hit { position: absolute; z-index: 3; appearance: none; border: 0; border-radius: 0; background: transparent; padding: 0; pointer-events: auto; cursor: pointer; }
.conch-hit:focus-visible { outline: calc(2px / var(--tank-scale)) solid var(--gold-200); outline-offset: calc(-4px / var(--tank-scale)); }
.tank-top { position: absolute; inset: 0; pointer-events: none; }
.hud-bar { position: absolute; top: 14px; left: 14px; right: 14px; display: grid; grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr); align-items: center; gap: 10px; pointer-events: none; }

/* ---- Pixel HUD badges: hard 2px frames, square corners, stepped shadows ---- */
.plate { grid-column: 1; justify-self: start; min-height: 44px; display: flex; align-items: center; gap: 8px; padding: 4px 10px 4px 4px; background: rgba(6, 25, 31, .92); border: 2px solid #4b919a; border-radius: 0; box-shadow: 3px 3px 0 rgba(2, 13, 17, .62); pointer-events: auto; cursor: grab; }
.monogram { display: block; width: 32px; height: 32px; flex-shrink: 0; line-height: 0; }
.monogram .brand-mark { display: block; width: 32px; height: 32px; }
.brand-kicker { display: block; font: 400 8px/1.25 "Silkscreen", "Bricolage Grotesque Variable", sans-serif; letter-spacing: 1px; color: var(--mint-300, #93e6cd); padding-top: 1px; }
.brand-name { display: block; font-family: "Noto Serif SC Variable", serif; font-weight: 600; font-size: 13px; letter-spacing: 2px; line-height: 1.3; color: var(--cream-100, #f7efd9); }
/* The time itself is painted as a fine bitmap clock on the canvas; this plaque is an invisible anchor for the Dragon Gate prompt. */
.clock-plate { position: relative; grid-column: 2; justify-self: center; height: 44px; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 3px; padding: 0; background: transparent; border: 0; box-shadow: none; white-space: nowrap; pointer-events: none; }
.clock-face { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 3px; border: 0; padding: 0; background: transparent; color: inherit; opacity: 0; pointer-events: auto; cursor: pointer; }
.tide-root[data-gate='on'] .clock-face { visibility: hidden; }
.pet-stats { display: none !important; }
.clock-time { display: block; font: 400 17px/1 "Silkscreen", "Bricolage Grotesque Variable", monospace; letter-spacing: -.25px; color: #d9aaa7; text-shadow: 1px 1px 0 #33212a; }
.clock-date { display: block; font: 400 8px/1 "Silkscreen", "Bricolage Grotesque Variable", monospace; letter-spacing: .6px; color: #8fc6b8; text-shadow: 1px 1px 0 #0c2e35; }
.gate-prompt { display: none; position: absolute; left: 50%; top: calc(100% + 6px); translate: -50% 0; z-index: 4; min-height: 28px; padding: 5px 10px; align-items: center; justify-content: center; gap: 7px; color: var(--gold-200, #ffe6ab); background: rgba(6, 25, 31, .97); border: 2px solid var(--gold-300, #f2ca84) !important; border-radius: 0; box-shadow: 3px 3px 0 rgba(2, 13, 17, .65); white-space: nowrap; pointer-events: auto; cursor: pointer; transition: background .1s, color .1s, translate .1s; }
.tide-root[data-gate-ready='on'] .gate-prompt { display: flex; }
.gate-prompt:hover { color: #fff4c9; background: #244d53; border-color: var(--gold-200, #ffe6ab) !important; }
.gate-prompt:active { translate: -50% 1px; box-shadow: 2px 2px 0 rgba(2, 13, 17, .65); }
.gate-prompt-title { font: 600 11px/1 "Noto Serif SC Variable", serif; letter-spacing: 1px; }
.gate-prompt-hint { padding-left: 7px; border-left: 1px solid #f2ca8470; font: 9px/1 "Noto Serif SC Variable", serif; color: var(--mist-300, #a9c8be); letter-spacing: .3px; }
.state-plate { position: absolute; left: 14px; top: 64px; display: flex; align-items: center; gap: 6px; font-family: inherit; font-size: 10px; letter-spacing: .2px; color: #e9f1dfe0; padding: 4px 8px; background: rgba(6, 25, 31, .88); border: 1px solid #4b919aba; border-radius: 0; pointer-events: auto; cursor: pointer; text-align: left; }
.state-plate:hover, .state-plate[aria-expanded='true'] { border-color: var(--gold-300, #f2ca84); color: var(--cream-100, #f7efd9); }
.state-plate:focus-visible { outline: 2px solid var(--gold-200, #ffe6ab); outline-offset: 2px; }
.state-detail { display: none; position: absolute; left: 0; top: calc(100% + 6px); z-index: 12; min-width: 212px; max-width: 302px; flex-direction: column; gap: 3px; padding: 6px 9px; background: rgba(4, 22, 27, .98); border: 2px solid var(--sea-500, #3f8a93); box-shadow: 3px 3px 0 rgba(2, 13, 17, .6); color: var(--cream-100, #f7efd9); pointer-events: none; }
.state-plate:hover .state-detail, .state-plate:focus-visible .state-detail, .state-plate[aria-expanded='true'] .state-detail { display: flex; }
.state-detail span { display: block; font: 500 10px/1.45 "Noto Serif SC Variable", "Songti SC", serif; letter-spacing: .2px; white-space: nowrap; }
.state-copy { display: flex; flex-direction: column; gap: 2px; }
.state-stats { font-size: 9px; color: #b9d8cf; font-variant-numeric: tabular-nums; white-space: nowrap; }
.pet-stats { display: none; flex-direction: column; align-items: center; justify-content: center; gap: calc(1px / var(--tank-scale)); margin: calc(2px / var(--tank-scale)) 0 0; padding: calc(2px / var(--tank-scale)) 0 0; background: none; border: 0; border-top: calc(1px / var(--tank-scale)) solid rgba(75, 145, 154, .42); border-radius: 0; box-shadow: none; font-family: "Noto Serif SC Variable", "Songti SC", serif; font-size: calc(8px / var(--tank-scale)); font-weight: 500; line-height: 1.15; letter-spacing: calc(.3px / var(--tank-scale)); font-variant-numeric: tabular-nums; white-space: nowrap; pointer-events: auto; cursor: pointer; transition: color .12s steps(2); }
.tide-root[data-size='pet'] .pet-stats { display: flex; }
.tide-root .pet-stats { color: #b9d8cf; }
.tide-root .pet-stats:hover, .tide-root .pet-stats:focus-visible { color: #ffe6ab; }
.pet-run { color: #e9f1df; }
.pet-days { color: #f2ca84; letter-spacing: calc(.5px / var(--tank-scale)); }
.tide-root .pet-stats:hover .pet-run, .tide-root .pet-stats:focus-visible .pet-run,
.tide-root .pet-stats:hover .pet-days, .tide-root .pet-stats:focus-visible .pet-days { color: #ffe6ab; }
/* The Dragon Gate takes the top centre while a koi is in the tank: in full mode the clock moves under it;
 * in pet mode the clock face steps aside and only the companion footer stays as a small plaque under the gate. */
.tide-root[data-gate='on'] .clock-plate { translate: 0 50px; }
.tide-root[data-size='pet'][data-gate='on'] .clock-plate { translate: 0 calc(26px / var(--tank-scale)); min-height: 0; padding: calc(3px / var(--tank-scale)) calc(9px / var(--tank-scale)); }
.tide-root[data-size='pet'][data-gate='on'] .clock-face { display: none; }
.tide-root[data-size='pet'][data-gate='on'] .pet-stats { margin-top: 0; padding-top: 0; border-top: 0; }
.led { width: 6px; height: 6px; display: block; background: #a9e3a0; box-shadow: 0 0 0 2px #a9e3a026, 0 0 0 4px #a9e3a012; }
/* Upstream top-right controls stay detached from the visible HUD; the fold button lives on the bottom toolbar. */
.top-controls, .topbar-reveal { display: none !important; }
/* Compact fold control sits at the toolbar's top-right corner and never moves
   or resizes when the toolbar folds away (v0.3.6). */
.rail-toggle { position: absolute; right: 19px; bottom: 19px; z-index: 7; width: 18px; height: 18px; min-width: 0; padding: 2px; display: grid; place-items: center; background: transparent; border: 1px solid #4b919a66; border-radius: 0; color: #f1e3c2; cursor: pointer; pointer-events: auto; transition: background .1s, color .1s, box-shadow .1s; }
.rail-toggle .icon { width: 10px; height: 10px; display: block; }
.rail-toggle.is-hovered { background: rgba(42, 103, 112, .62); color: var(--gold-200, #ffe6ab); }
.rail-toggle:active { background: rgba(242, 202, 132, .2); box-shadow: inset 0 0 0 1px #f2ca8455; }
.rail-toggle:focus-visible { outline: 2px solid var(--gold-200, #ffe6ab); outline-offset: 2px; }
.tide-root[data-rail='collapsed'] .rail-toggle { color: var(--gold-200, #ffe6ab); background: #e9bb642e; box-shadow: inset 0 0 0 1px #f1cd8066; }
.aquarium-caption { position: absolute; left: 14px; top: 95px; width: 204px; display: flex; align-items: flex-start; gap: 0; padding: 6px 9px; background: rgba(6, 25, 31, .88); border: 2px solid #4b919aaa; border-radius: 0; box-shadow: 3px 3px 0 rgba(2, 13, 17, .5); pointer-events: none; }
.caption-rule { display: none; }
.tide-line { font-family: "Noto Serif SC Variable", serif; font-size: 11px; letter-spacing: .3px; color: #f1ecd6; margin: 0; line-height: 1.62; white-space: pre-line; }
.weather-tag { position: absolute; left: 14px; bottom: 58px; display: flex; align-items: center; gap: 6px; background: rgba(6, 25, 31, .9); border: 2px solid #4b919aaa; border-radius: 0; box-shadow: 3px 3px 0 rgba(2, 13, 17, .45); pointer-events: auto; padding: 5px 9px; font: 10px "Noto Serif SC Variable", serif; letter-spacing: .4px; color: var(--cream-100, #f7efd9); max-width: 230px; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; text-align: left; }
.weather-tag::before { content: ''; width: 6px; height: 6px; flex-shrink: 0; background: var(--gold-300, #f2ca84); box-shadow: 2px -2px 0 0 #f2ca8480; }
.weather-tag.is-hovered { background: rgba(21, 63, 72, .98); border-color: var(--gold-300, #f2ca84); }

.tank-rail { position: absolute; z-index: 6; left: 14px; right: 14px; bottom: 14px; top: auto; transform: none; display: flex; flex-direction: row; justify-content: center; align-items: center; padding: 5px 25px 5px 7px; background: rgba(6, 25, 31, .92); border: 2px solid #4b919aba; border-radius: 0; pointer-events: auto; box-shadow: 3px 3px 0 rgba(2, 13, 17, .55); transition: translate .16s steps(3), opacity .12s steps(2); }
.rail-actions { display: flex; flex-direction: row; align-items: center; gap: 2px; }
/* Collapsed: only the rail disappears; the fold button stays put at the same size. */
.tide-root[data-rail='collapsed'] .tank-rail { display: none; }
.tide-root[data-mode='shelved'] .rail-toggle,
.tide-root[data-mode='shelved'] .tank-rail,
.tide-root[data-mode='shelved'] .weather-tag,
.tide-root[data-mode='shelved'] .tank-tip,
.tide-root[data-mode='shelved'] .metrics-panel,
.tide-root[data-mode='shelved'] .hud-bar { opacity: 0; pointer-events: none; }
.ivory-btn { appearance: none; width: 32px; height: 32px; padding: 8px; background: transparent; border-radius: 0; display: grid; place-items: center; transition: background .1s, color .1s; color: #f1e3c2; }
.ivory-btn .icon { width: 16px; height: 16px; display: block; }
.ivory-btn.is-hovered { background: #f0dd9d1f; color: var(--gold-200, #ffe6ab); }
.ivory-btn:active { transform: translate(1px, 1px); }
.ivory-btn.on, .ivory-btn[aria-pressed='true'] { color: var(--gold-200, #ffe6ab); background: #e9bb6424; box-shadow: inset 0 0 0 2px #f1cd8073; }
.feed-btn { color: var(--gold-200, #ffe6ab); background: #e5b65a1c; box-shadow: inset 0 0 0 2px #e5b65a40; }
.feed-btn.cooling, .feed-btn.cooling.is-hovered, .feed-btn.cooling:active { opacity: .42; color: var(--gold-200, #ffe6ab); background: #e5b65a0f; box-shadow: inset 0 0 0 2px #e5b65a26; transform: none; cursor: progress; }
.rail-gap { width: 0; height: 14px; border: 0; border-left: 2px solid #f1dfb430; margin: 0 4px; }
/* Pointer-driven toolbar descriptions: positioned by JS and clamped inside the window. */
.rail-tip { position: fixed; z-index: 40; display: none; max-width: min(280px, calc(100vw - 12px)); padding: 5px 9px; background: rgba(6, 25, 31, .97); border: 1px solid #4b919aba; border-radius: 0; box-shadow: 2px 2px 0 rgba(2, 13, 17, .6); color: var(--gold-200, #ffe6ab); font: 11px/1.45 "Noto Serif SC Variable", "Songti SC", serif; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; pointer-events: none; }
.rail-tip.show { display: block; }
/* Behavior notices live in their own band above the tank, never over the fish. */
.tank-tip { position: absolute; left: 0; top: 0; translate: none; max-width: none; width: 640px; height: calc(44px / var(--tank-scale)); display: flex; align-items: center; justify-content: center; padding: 3px 12px; font-size: 11px; line-height: 1.4; color: var(--cream-100, #f7efd9); background: rgba(6, 25, 31, .92); border: 2px solid var(--gold-300, #f2ca84); border-bottom: 0; border-radius: 0; opacity: 0; transition: opacity .12s steps(2); pointer-events: none; z-index: 8; text-align: center; overflow: hidden; box-shadow: 3px 0 0 rgba(2, 13, 17, .5); }
.tank-tip.show { opacity: 1; }

/* ---- Bottom live system metrics: CPU / GPU on row 1, network / memory on row 2 ---- */
.metrics-panel { position: absolute; left: 0; top: calc(560px + 44px / var(--tank-scale)); width: 640px; height: calc(44px / var(--tank-scale)); z-index: 3; display: grid; grid-template-columns: 1fr 1fr; grid-template-rows: 1fr 1fr; background: rgba(6, 25, 31, .9); border: calc(2px / var(--tank-scale)) solid #4b919aba; border-top: 0; border-radius: 0; box-shadow: 3px 0 0 rgba(2, 13, 17, .45); color: var(--cream-100, #f7efd9); pointer-events: auto; }
.metric-cell { display: flex; align-items: center; gap: calc(8px / var(--tank-scale)); padding: 0 calc(10px / var(--tank-scale)); min-width: 0; }
.metric-cell:nth-child(-n+2) { border-bottom: calc(1px / var(--tank-scale)) solid #4b919a55; }
.metric-cell:nth-child(odd) { border-right: calc(1px / var(--tank-scale)) solid #4b919a55; }
.metric-label { font: calc(10px / var(--tank-scale))/1 "Noto Serif SC Variable", "Songti SC", serif; letter-spacing: .6px; color: #a9c8be; flex-shrink: 0; }
.metric-val { font: 400 calc(12px / var(--tank-scale))/1 "Silkscreen", "Bricolage Grotesque Variable", monospace; letter-spacing: -.2px; color: #93e6cd; white-space: nowrap; }
.metric-cell[data-level='none'] .metric-val { color: #8fa8a4; }
.metric-cell[data-level='mid'] .metric-val { color: var(--gold-200, #ffe6ab); }
.metric-cell[data-level='high'] .metric-val { color: #f07a86; }
.metric-net { gap: calc(8px / var(--tank-scale)); }
.net-row { display: flex; align-items: baseline; gap: calc(8px / var(--tank-scale)); min-width: 0; }
.net-val { font: 400 calc(9px / var(--tank-scale))/1 "Silkscreen", "Bricolage Grotesque Variable", monospace; letter-spacing: -.2px; color: #d9eee6; white-space: nowrap; }

/* ---- Right-click menu: all tank actions in one pixel-styled list ---- */
.tank-menu { position: fixed; z-index: 30; display: none; min-width: 186px; max-width: 236px; max-height: min(70vh, 320px); overflow-y: auto; padding: 4px; background: rgba(6, 25, 31, .98); border: 2px solid #4b919a; border-radius: 0; box-shadow: 3px 3px 0 rgba(2, 13, 17, .72); pointer-events: auto; scrollbar-width: thin; scrollbar-color: #3f8a93 transparent; }
.tank-menu.open { display: flex; flex-direction: column; gap: 1px; }
.menu-item { appearance: none; display: flex; align-items: center; gap: 6px; width: 100%; padding: 5px 7px; background: transparent; border: 0; border-radius: 0; color: var(--cream-100, #f7efd9); font: 12px/1.45 "Noto Serif SC Variable", "Songti SC", serif; text-align: left; cursor: pointer; white-space: nowrap; }
.menu-item.is-hovered:not(:disabled) { background: #f2ca8422; color: var(--gold-200, #ffe6ab); }
.menu-item:disabled { opacity: .42; cursor: default; }
.menu-check { width: 12px; flex-shrink: 0; color: var(--gold-300, #f2ca84); font-size: 11px; }
.menu-label { flex: 1; overflow: hidden; text-overflow: ellipsis; }
.menu-hint { font: 9px/1 "Silkscreen", monospace; color: var(--mist-400, #7fa39a); border: 1px solid #4b919a66; padding: 2px 4px; }

/* ---- Tide shelf drawer (v0.2.0: full-size layout with readable typography) ---- */
.shelf-drawer { display: none; position: absolute; left: 14px; top: calc(58px / var(--tank-scale)); width: 612px; height: 532px; transform: none; z-index: 2; background-color: var(--sea-900, #0a2128); background-image: linear-gradient(90deg, #ffffff07 1px, transparent 1px), linear-gradient(#ffffff07 1px, transparent 1px); background-size: 16px 16px; border: 2px solid var(--sea-600, #2c6b76); border-radius: 0; box-shadow: inset 0 0 0 3px #071a20, 3px 3px 0 #04161b; padding: 16px 20px; flex-direction: column; overflow: hidden; }
.tide-root[data-mode='shelved'] .shelf-drawer { display: flex; }
.drawer-head { display: flex; align-items: center; gap: 12px; padding-right: 54px; flex-shrink: 0; }
.drawer-symbol { display: grid; place-items: center; align-content: center; width: 44px; height: 46px; color: var(--gold-300, #f2ca84); background: #f2ca8412; border-radius: 0; border: 2px solid #f2ca8466; box-shadow: 3px 3px 0 var(--sea-950, #04161b); font: 600 22px/1.1 "Noto Serif SC Variable", serif; }
.drawer-symbol small { margin-top: 3px; font: 400 7px/1 "Silkscreen", "Bricolage Grotesque Variable", sans-serif; letter-spacing: .8px; }
.drawer-title-line { display: flex; align-items: center; gap: 12px; }
.drawer-title { font-family: "Noto Serif SC Variable", serif; font-size: 22px; touch-action: manipulation; color: var(--cream-100, #f7efd9); font-weight: 600; letter-spacing: 3px; }
.drawer-count { font: 400 11px/1 "Silkscreen", "Bricolage Grotesque Variable", sans-serif; color: var(--gold-300, #f2ca84); padding: 5px 8px; border: 1px solid #f2ca8455; background: #f2ca8412; border-radius: 0; letter-spacing: 1px; }
.drawer-english { display: block; font: 12px/1.4 "Noto Serif SC Variable", serif; color: var(--mist-300, #a9c8be); margin-top: 5px; letter-spacing: .5px; }
.drawer-english b { font: 400 9px/1 "Silkscreen", "Bricolage Grotesque Variable", sans-serif; letter-spacing: 1.5px; color: var(--mint-300, #93e6cd); margin-right: 5px; }
.drawer-back { position: absolute; right: 12px; top: 12px; background: #0f2c35 !important; border: 2px solid #3d7f88aa !important; border-radius: 0; width: 36px; height: 36px; display: grid; place-items: center; padding: 7px; color: var(--gold-300, #f2ca84); box-shadow: 2px 2px 0 var(--sea-950, #04161b); }
.drawer-back:hover { background: var(--gold-300, #f2ca84) !important; border-color: var(--gold-200, #ffe6ab) !important; color: var(--sea-900, #0a2128); }
.drawer-back .icon { width: 18px; height: 18px; display: block; }
.shelf-note { margin: 10px 0; font: 13px/1.7 "Noto Serif SC Variable", serif; letter-spacing: .3px; color: var(--mist-300, #a9c8be); padding: 8px 12px; background: #04161b59; border: 1px solid #f2ca8433; }
/* ---- Clipboard preview inside the drawer ---- */
.clip-section { display: flex; flex-direction: column; gap: 7px; margin: 0 0 10px; flex-shrink: 0; }
.clip-heading-end { display: flex; align-items: center; gap: 10px; }
.clip-toggle { background: #0a2128; border: 1px solid #3d7f88 !important; color: var(--gold-200, #ffe6ab); padding: 4px 8px; font: 12px/1.4 "Noto Serif SC Variable", serif; cursor: pointer; }
.clip-toggle[aria-expanded='true'] { border-color: var(--gold-300, #f2ca84) !important; }
.clip-section:not(.expanded) .clip-rows { display: none; }
.clip-section.expanded .clip-rows { max-height: 132px; flex-shrink: 1; }
.clip-head { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; }
.clip-title { font: 600 14px/1.5 "Noto Serif SC Variable", serif; letter-spacing: 1px; color: var(--gold-200, #ffe6ab); }
.clip-count { font: 11px/1 "Silkscreen", "Bricolage Grotesque Variable", sans-serif; letter-spacing: .8px; color: var(--mist-300, #a9c8be); }
.clip-rows { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 5px; max-height: none; overflow: auto; scrollbar-width: thin; scrollbar-color: var(--sea-500, #3f8a93) transparent; }
.clip-row { display: flex; align-items: center; gap: 10px; border: 1px solid #245561; background: rgba(15, 44, 53, .92); padding: 8px 10px; min-height: 50px; box-shadow: inset 3px 0 0 transparent; transition: background .12s steps(2), border-color .12s steps(2), box-shadow .12s steps(2); }
.clip-row:hover { background: #143842; border-color: var(--sea-500, #3f8a93); box-shadow: inset 3px 0 0 var(--gold-300, #f2ca84); }
.clip-copy { flex: 1; min-width: 0; overflow: hidden; }
.clip-copy p { margin: 0; font: 13px/1.4 "Noto Serif SC Variable", serif; color: var(--cream-100, #f7efd9); white-space: normal; overflow-wrap: anywhere; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.clip-copy span { display: block; margin-top: 3px; font: 11px/1.3 "Noto Serif SC Variable", serif; color: var(--mist-300, #a9c8be); letter-spacing: .3px; }
.clip-act { flex-shrink: 0; border: 2px solid var(--sea-600, #2c6b76); background: var(--sea-900, #0a2128); color: var(--gold-300, #f2ca84); padding: 5px 9px; font: 12px/1 "Noto Serif SC Variable", serif; cursor: pointer; }
.clip-act:hover:not(:disabled) { background: var(--sea-800, #143842); border-color: var(--gold-300, #f2ca84); }
.clip-act.quiet { border-color: transparent; background: transparent; color: var(--mist-300, #a9c8be); }
.clip-act.quiet:hover:not(:disabled) { color: var(--coral-400, #f07a86); background: #f07a861a; }
.clip-act:disabled { opacity: .45; cursor: progress; }
.clip-empty { padding: 10px 2px; font: 12px/1.7 "Noto Serif SC Variable", serif; color: var(--mist-300, #a9c8be); }
.clip-more { padding: 3px 2px 0; font: 11px/1.5 "Noto Serif SC Variable", serif; color: var(--mist-400, #7fa39a); }
.shelf-rows { display: flex; flex-direction: column; gap: 8px; list-style: none; padding: 0; margin: 0 0 12px; overflow: auto; scrollbar-width: thin; scrollbar-color: var(--sea-500, #3f8a93) transparent; flex: 1; min-height: 80px; }
.shelf-row { display: flex; align-items: center; gap: 12px; border: 2px solid var(--sea-700, #1d4c57); background: var(--sea-850, #0f2c35); padding: 11px 13px; border-radius: 0; min-height: 60px; }
.shelf-row:hover { background: var(--sea-800, #143842); border-color: var(--sea-500, #3f8a93); }
.shelf-row input[type='checkbox'] { appearance: none; width: 20px; height: 20px; margin: 0 2px 0 0; border: 2px solid var(--sea-500, #3f8a93); border-radius: 0; flex-shrink: 0; display: grid; place-items: center; background: var(--sea-950, #04161b); }
.shelf-row input[type='checkbox']:checked { background: var(--gold-300, #f2ca84); border-color: var(--gold-200, #ffe6ab); }
.shelf-row input[type='checkbox']:disabled { opacity: .5; }
.shelf-row input[type='checkbox']:checked::before { content: ''; width: 12px; height: 12px; background: var(--sea-950, #04161b); clip-path: polygon(14% 44%, 0 65%, 50% 100%, 100% 16%, 80% 0%, 43% 62%); }
.file-glyph { color: var(--gold-300, #f2ca84); width: 26px; height: 26px; flex-shrink: 0; display: grid; place-items: center; }
.file-glyph .icon { width: 18px; height: 18px; display: block; }
.file-text { flex: 1; overflow: hidden; display: flex; flex-direction: column; gap: 4px; }
.file-text strong { white-space: nowrap; text-overflow: ellipsis; overflow: hidden; font-weight: 550; color: var(--cream-100, #f7efd9); font-size: 14px; }
.file-text > span { font-size: 11.5px; color: var(--mist-300, #a9c8be); letter-spacing: .4px; }
.copy-file, .remove-file { width: 32px; height: 32px; display: grid; place-items: center; padding: 7px !important; border-radius: 0; color: var(--mist-300, #a9c8be); background: transparent !important; }
.copy-file .icon, .remove-file .icon { width: 18px; height: 18px; display: block; }
.copy-file:hover, .remove-file:hover { color: var(--gold-200, #ffe6ab); background: #f2ca841f !important; box-shadow: inset 0 0 0 2px #f2ca8466; }
.shelf-empty { display: flex; flex-direction: column; justify-content: center; align-items: center; row-gap: 10px; height: 100%; min-height: 160px; text-align: center; color: #a9c8be; }
.shelf-empty .empty-glyph { width: 52px; height: 52px; display: grid; place-items: center; border: 2px dashed var(--sea-500, #3f8a93); background: var(--sea-950, #04161b); border-radius: 0; font: 30px/1 "Noto Serif SC Variable", serif; color: var(--gold-300, #f2ca84); }
.shelf-empty p { margin: 0; font: 21px "Noto Serif SC Variable", serif; color: var(--cream-200, #e4d9be); letter-spacing: 1px; }
.shelf-empty > span:last-child { font-size: 12.5px; line-height: 1.9; letter-spacing: .15px; }
.drawer-foot { display: flex; align-items: center; gap: 14px; flex-shrink: 0; }
.shelf-actions { display: flex; gap: 10px; align-items: center; }
.ink-btn { background: transparent !important; color: var(--gold-300, #f2ca84); border: 2px solid #3d7f88 !important; padding: 10px 14px; border-radius: 0; font: 13px "Noto Serif SC Variable", serif; letter-spacing: .6px; box-shadow: 2px 2px 0 var(--sea-950, #04161b); }
.ink-btn:hover { background: #f2ca841a !important; border-color: var(--gold-300, #f2ca84) !important; }
.ink-btn:active { transform: translate(1px, 1px); box-shadow: 1px 1px 0 var(--sea-950, #04161b); }
.ink-btn.solidify-btn { background: var(--gold-300, #f2ca84) !important; color: var(--sea-900, #0a2128); border-color: var(--gold-200, #ffe6ab) !important; padding: 10px 16px; display: flex; gap: 9px; align-items: center; box-shadow: 2px 2px 0 var(--gold-700, #7d5a27); }
.ink-btn.solidify-btn:hover { background: var(--gold-200, #ffe6ab) !important; }
.ink-btn.solidify-btn small { font-size: 11px; opacity: .68; }
.quiet-text-btn { background: none; border: none; color: var(--mist-300, #a9c8be); font-size: 12px; padding: 8px 1px; border-bottom: 2px solid #3d7f8866; margin-left: auto; }
.shelf-actions[hidden], .quiet-text-btn[hidden], .clip-foot[hidden] { display: none; }
.clip-foot { display: flex; flex: 1; align-items: center; justify-content: space-between; gap: 10px; }
.clip-settings-btn { margin-left: 0; }
.quiet-text-btn:hover { color: var(--gold-200, #ffe6ab); }

/* ---- Pet mode: 0.5× keeps the same pixel grid, hiding decorative badges ---- */
.tide-root[data-size='pet'] .plate,
.tide-root[data-size='pet'] .state-plate,
.tide-root[data-size='pet'] .aquarium-caption { position: absolute; width: 1px; height: 1px; padding: 0; border: 0; overflow: hidden; clip-path: inset(50%); opacity: 0; pointer-events: none; }
.tide-root[data-size='pet'] .hud-bar { top: calc(8px / var(--tank-scale)); left: calc(8px / var(--tank-scale)); right: calc(8px / var(--tank-scale)); gap: calc(6px / var(--tank-scale)); align-items: start; }
.tide-root[data-size='pet'] .clock-plate { height: auto; min-height: calc(40px / var(--tank-scale)); padding: calc(3px / var(--tank-scale)) calc(9px / var(--tank-scale)); gap: 0; border-width: calc(2px / var(--tank-scale)); box-shadow: calc(3px / var(--tank-scale)) calc(3px / var(--tank-scale)) 0 rgba(2, 13, 17, .62); }
.tide-root[data-size='pet'] .clock-face { gap: calc(1px / var(--tank-scale)); }
.tide-root[data-size='pet'] .clock-time { font-size: calc(14px / var(--tank-scale)); letter-spacing: 0; text-shadow: calc(1px / var(--tank-scale)) calc(1px / var(--tank-scale)) 0 #33212a; }
.tide-root[data-size='pet'] .clock-date { font-size: calc(8px / var(--tank-scale)); letter-spacing: calc(.45px / var(--tank-scale)); text-shadow: calc(1px / var(--tank-scale)) calc(1px / var(--tank-scale)) 0 #0c2e35; }
.tide-root[data-size='pet'] .weather-tag { left: calc(8px / var(--tank-scale)); bottom: calc(48px / var(--tank-scale)); gap: calc(6px / var(--tank-scale)); font-size: calc(10px / var(--tank-scale)); padding: calc(5px / var(--tank-scale)) calc(8px / var(--tank-scale)); border-radius: 0; border-width: calc(2px / var(--tank-scale)); max-width: calc(240px / var(--tank-scale)); opacity: 0; pointer-events: none; transition: opacity .18s; }
.tide-root[data-size='pet'] .weather-tag::before { width: calc(6px / var(--tank-scale)); height: calc(6px / var(--tank-scale)); box-shadow: calc(2px / var(--tank-scale)) calc(-2px / var(--tank-scale)) 0 0 #f2ca8480; }
.tide-root[data-size='pet']:hover .weather-tag { opacity: 1; pointer-events: auto; }
.tide-root[data-size='pet'] .rail-toggle { right: calc(13px / var(--tank-scale)); bottom: calc(13px / var(--tank-scale)); width: calc(18px / var(--tank-scale)); height: calc(18px / var(--tank-scale)); padding: calc(2px / var(--tank-scale)); border-width: calc(1px / var(--tank-scale)); }
.tide-root[data-size='pet'] .rail-toggle .icon { width: calc(10px / var(--tank-scale)); height: calc(10px / var(--tank-scale)); }
.tide-root[data-size='pet'] .tank-rail { left: calc(8px / var(--tank-scale)); right: calc(8px / var(--tank-scale)); bottom: calc(8px / var(--tank-scale)); padding: calc(4px / var(--tank-scale)) calc(25px / var(--tank-scale)) calc(4px / var(--tank-scale)) calc(5px / var(--tank-scale)); border-radius: 0; border-width: calc(2px / var(--tank-scale)); box-shadow: calc(3px / var(--tank-scale)) calc(3px / var(--tank-scale)) 0 rgba(2, 13, 17, .55); transform: none; top: auto; }
.tide-root[data-size='pet'] .rail-actions { gap: calc(1px / var(--tank-scale)); }
.tide-root[data-size='pet'] .ivory-btn { width: calc(28px / var(--tank-scale)); height: calc(28px / var(--tank-scale)); padding: calc(6px / var(--tank-scale)); border-radius: 0; }
.tide-root[data-size='pet'] .ivory-btn .icon { width: calc(16px / var(--tank-scale)); height: calc(16px / var(--tank-scale)); }
.tide-root[data-size='pet'] .rail-gap { height: calc(14px / var(--tank-scale)); width: 0; margin: 0 calc(3px / var(--tank-scale)); border-left-width: calc(2px / var(--tank-scale)); border-top-width: 0; }
.tide-root[data-size='pet'] .tank-tip { left: 0; top: 0; translate: none; width: 640px; height: calc(44px / var(--tank-scale)); max-width: none; font-size: calc(11px / var(--tank-scale)); padding: calc(3px / var(--tank-scale)) calc(10px / var(--tank-scale)); border-radius: 0; border-width: calc(2px / var(--tank-scale)); }
.tide-root[data-size='pet'] .clock-plate { height: calc(44px / var(--tank-scale)); padding: 0; gap: 0; background: transparent; border: 0; box-shadow: none; }
.tide-root[data-size='pet'] .rail-toggle:focus-visible { outline-width: calc(2px / var(--tank-scale)); outline-offset: calc(3px / var(--tank-scale)); }
/* ---- Standalone client window: opaque deep-sea backdrop, integer pixel zoom, bottom toolbar ---- */
.tide-root[data-view='client'] { width: 100vw; height: 100vh; background: var(--sea-900, #0a2128); transform: none; --client-zoom: 2; }
.tide-root[data-view='client'] .aquarium { inset: 0; width: auto; height: auto; display: grid; place-items: center; pointer-events: none; }
.tide-root[data-view='client'] .metrics-panel { display: none; }
.tide-root[data-view='client'] .aquarium canvas { position: static; width: calc(320px * var(--client-zoom)); height: calc(280px * var(--client-zoom)); pointer-events: auto; }
.tide-root[data-view='client'] .aquarium canvas.pixi-atmosphere { position: absolute; top: 50%; left: 50%; width: calc(320px * var(--client-zoom)); height: calc(280px * var(--client-zoom)); transform: translate(-50%, -50%); pointer-events: none; }
.tide-root[data-view='client'] .plate,
.tide-root[data-view='client'] .client-btn,
.tide-root[data-view='client'] .pin-btn,
.tide-root[data-view='client'] .clock-plate { display: none !important; }
.tide-root[data-view='client'] .hud-bar { top: 14px; left: 14px; right: 14px; }
.tide-root[data-view='client'] .state-plate { top: 14px; font-size: 11px; }
.tide-root[data-view='client'] .weather-tag { left: 18px; bottom: 62px; font-size: 12px; }
.tide-root[data-view='client'] .tank-rail { left: 18px; right: 18px; bottom: 14px; padding: 7px 30px 7px 9px; }
.tide-root[data-view='client'] .rail-actions { gap: 4px; }
.tide-root[data-view='client'] .rail-toggle { right: 25px; bottom: 21px; width: 20px; height: 20px; padding: 3px; }
.tide-root[data-view='client'] .ivory-btn { width: 38px; height: 38px; padding: 9px; }
.tide-root[data-view='client'] .ivory-btn .icon { width: 20px; height: 20px; display: block; }
.tide-root[data-view='client'] .rail-gap { height: 20px; margin: 0 5px; }
.tide-root[data-view='client'] .tank-tip { left: 50%; top: 62px; width: auto; height: auto; translate: -50% 0; font-size: 13px; max-width: 330px; padding: 6px 12px; border-width: 2px; border-bottom: 2px solid var(--gold-300, #f2ca84); }
.tide-root[data-view='client'] .shelf-drawer { inset: 50% auto auto 50%; width: min(612px, calc(100vw - 36px)); height: auto; max-height: calc(100vh - 36px); transform: translate(-50%, -50%); }
.tide-root[data-view='client'] .drawer-panels { flex: 1; min-height: 0; }
.tide-root[data-view='client'] .drawer-panel { height: auto; }
.tide-root[data-view='client'] .clip-rows { flex: 1; min-height: 0; max-height: none; }
.tide-root[data-view='client'] .shelf-rows { flex: 0 1 auto; max-height: min(360px, 45vh); }

@media (prefers-reduced-motion: reduce) { .ivory-btn, .tank-tip, .tank-rail, .rail-toggle { transition: none; } }
.tide-root[data-size='pet'] .gate-prompt { position: absolute; top: calc(100% + 4px); min-height: 0; padding: calc(3px / var(--tank-scale)) calc(6px / var(--tank-scale)); gap: calc(3px / var(--tank-scale)); border-width: calc(1px / var(--tank-scale)) !important; box-shadow: calc(2px / var(--tank-scale)) calc(2px / var(--tank-scale)) 0 rgba(2, 13, 17, .55); }
.tide-root[data-size='pet'] .gate-prompt-title { font-size: calc(9px / var(--tank-scale)); letter-spacing: calc(.4px / var(--tank-scale)); }
.tide-root[data-size='pet'] .gate-prompt-hint { padding-left: calc(4px / var(--tank-scale)); font-size: calc(7px / var(--tank-scale)); letter-spacing: 0; }
/* Generic evolution beat: lightning strike, white flash, masked sparks and a short name card. */
.evolution-cinematic { position:absolute; inset:0; z-index:9; display:grid; place-items:center; overflow:hidden; pointer-events:none; }
.evo-flash { position:absolute; inset:0; background:#fff6d8; opacity:0; }
.evo-bolt { position:absolute; inset:0; opacity:0; }
.evo-bolt svg { display:block; width:100%; height:100%; }
.evo-sparks { position:absolute; left:50%; top:48%; width:0; height:0; }
.evo-sparks i { position:absolute; left:0; top:0; width:4px; height:4px; opacity:0; }
.evo-label { position:absolute; left:50%; top:62%; translate:-50% 0; min-width:190px; max-width:280px; display:grid; gap:3px; padding:8px 14px; text-align:center; background:rgba(4,22,27,.97); border:2px solid var(--gold-300, #f2ca84); box-shadow:3px 3px 0 rgba(2,13,17,.65); opacity:0; }
.evo-label strong { color:var(--gold-200, #ffe6ab); font-size:15px; letter-spacing:1px; }
.evo-label span { color:var(--mist-300, #a9c8be); font-size:10px; }
.evolution-cinematic.strike .evo-flash { animation:evo-flash .62s steps(5) both; }
.evolution-cinematic.strike .evo-bolt { animation:evo-bolt 1.08s steps(1) both; }
.evolution-cinematic.strike .evo-sparks i { animation:evo-spark .82s steps(8) both; animation-delay:calc(.34s + var(--delay, 0ms)); }
.evolution-cinematic.strike .evo-label { animation:evo-label 1.32s steps(6) .35s both; }
.tide-root[data-size='pet'] .evo-label { min-width:calc(190px / var(--tank-scale)); max-width:calc(280px / var(--tank-scale)); gap:calc(3px / var(--tank-scale)); padding:calc(8px / var(--tank-scale)) calc(14px / var(--tank-scale)); border-width:calc(2px / var(--tank-scale)); box-shadow:calc(3px / var(--tank-scale)) calc(3px / var(--tank-scale)) 0 rgba(2,13,17,.65); }
.tide-root[data-size='pet'] .evo-label strong { font-size:calc(15px / var(--tank-scale)); }
.tide-root[data-size='pet'] .evo-label span { font-size:calc(10px / var(--tank-scale)); }
@keyframes evo-flash { 0% { opacity:0; } 8% { opacity:.8; } 18% { opacity:.08; } 30% { opacity:.42; } 44%,100% { opacity:0; } }
@keyframes evo-bolt { 0% { opacity:0; } 5% { opacity:1; } 11% { opacity:.1; } 16% { opacity:1; } 36% { opacity:.78; } 55%,100% { opacity:0; } }
@keyframes evo-spark { 0% { opacity:0; transform:translate(0,0) scale(1); } 16% { opacity:1; } 100% { opacity:0; transform:translate(var(--dx,0),var(--dy,0)) scale(.4); } }
@keyframes evo-label { 0% { opacity:0; transform:translateY(8px); } 16%,78% { opacity:1; transform:translateY(0); } 100% { opacity:0; transform:translateY(-4px); } }
@media (prefers-reduced-motion: reduce) { .ivory-btn, .tank-tip, .tank-rail, .top-controls, .topbar-reveal, .rail-toggle, .drag-grip, .drawer-status { transition: none; } .fish-whisper { transform: none; transition: opacity .16s linear; } .fish-whisper.show { transform: none; } .fish-whisper-icon, .fish-whisper::before, .fish-whisper-dots i { animation: none !important; } .fish-whisper::before { display: none; } .fish-whisper-dots i { opacity: .7; transform: none; } }
`;
