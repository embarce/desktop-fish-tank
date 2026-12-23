import { Pond, type PondEvent, type TapOutcome } from '../app/domain/pond';
import { SPOT_BY_ID } from '../app/domain/scenery';
import { KOI_STAGE_LABELS, koiAgeText, koiCountdownText, koiQualified, koiStageUpText, koiYoungText, pickBlessing } from '../app/domain/ascension';
import { formatClock, formatDuration, localDay, rollCompanionDay, tickCompanion, type CompanionState } from '../app/domain/companion';
import { tide, viewScale } from '../app/domain/tide';
import { fixed } from '../app/domain/tide';
import { clampResidentSelection, residentSelectionKey, type ClipboardEntry, type Environment, type KoiState, type LayerState, type Mode, type ResidentSelection, type Settings, type ShelvedFile, type Snapshot } from '../app/domain/model';
import { layerControl } from '../app/domain/ponder';
import * as bridge from '../app/domain/bridge';
import { PondAudio } from '../app/lib/audio';
import { el, ICON } from '../app/lib/dom';
import { describeResidentSelection, LOGICAL_H, LOGICAL_W, RENDER_SCALE, paintDragonGate, paintNightLights, paintPillars, paintReefBase, paintReefMotion, paintWeather } from '../app/theme/art';
import { emblemSvg } from '../app/theme/logo';

export async function mountTank(root: HTMLElement): Promise<void> {
  root.innerHTML = `<style>${tankCSS}</style>`;
  const scene = el('div', { class: 'aquarium', 'aria-label': '潮汐窗的像素礁石岛', role: 'group' });
  const canvas = el('canvas', { width: LOGICAL_W * RENDER_SCALE, height: LOGICAL_H * RENDER_SCALE, 'aria-hidden': 'true' });
  const button = (label: string, icon: string, cls: string) => {
    const node = el('button', { type: 'button', 'data-tip': label, 'aria-label': label, class: `ivory-btn ${cls}` }); node.innerHTML = ICON(icon as 'feed'); return node;
  };
  const top = el('div', { class: 'tank-top' });
  const brandMark = el('span', { class: 'monogram', 'aria-hidden': 'true' }); brandMark.innerHTML = emblemSvg(32);
  const brand = el('div', { class: 'plate' }, [brandMark, el('span', {}, [el('span', { class: 'brand-kicker' }, ['LANTERN TIDE']), el('span', { class: 'brand-name' }, ['潮汐窗'])])]);
  const dragHandle = el('div', { class: 'drag-grip', 'aria-hidden': 'true', title: '按住拖动鱼缸' });
  dragHandle.innerHTML = '<i></i><i></i><i></i><i></i><i></i><i></i>';
  const railToggle = el('button', { type: 'button', class: 'rail-toggle', 'aria-label': '收起工具栏', 'aria-pressed': 'false' });
  railToggle.innerHTML = ICON('collapse');
  const hideTopBar = el('button', { type: 'button', class: 'topbar-hide', 'aria-label': '隐藏右上角工具栏', 'data-tip': '隐藏右上角工具栏' });
  hideTopBar.innerHTML = ICON('hide');
  const topControls = el('div', { class: 'top-controls' }, [railToggle, dragHandle, hideTopBar]);
  const clockTime = el('time', { class: 'clock-time' });
  const clockDate = el('span', { class: 'clock-date' });
  const petRun = el('span', { class: 'pet-run' }), petDays = el('span', { class: 'pet-days' });
  // The companion readout hangs off the clock plate in pet mode like a footer on the same plaque.
  const petStats = el('button', { type: 'button', class: 'pet-stats', 'aria-label': '陪伴记录' }, [petRun, petDays]);
  const clockFace = el('div', { class: 'clock-face', role: 'timer', 'aria-label': '当前时间' }, [clockTime, clockDate]);
  const clockPlate = el('div', { class: 'clock-plate' }, [clockFace, petStats]);
  const hudBar = el('div', { class: 'hud-bar' }, [brand, clockPlate, topControls]);
  const stateLine = el('span', { class: 'state-read' });
  const stateStats = el('span', { class: 'state-stats' });
  top.append(hudBar, el('div', { class: 'state-plate' }, [el('span', { class: 'led' }), el('div', { class: 'state-copy' }, [stateLine, stateStats])]));
  top.addEventListener('pointerdown', event => {
    const target = event.target as Node;
    if (railToggle.contains(target) || hideTopBar.contains(target)) return;
    if (event.target === top || topControls.contains(target) || brand.contains(target)) {
      event.preventDefault();
      void bridge.beginTankDrag().catch(e => bridge.reportUiIssue('settings', e));
    }
  });

  const description = el('p', { class: 'tide-line', 'aria-live': 'polite' });
  const caption = el('div', { class: 'aquarium-caption' }, [el('span', { class: 'caption-rule' }, ['·']), description]);
  const weatherTag = el('button', { class: 'weather-tag', type: 'button', title: '查看天气与水中伙伴的状态', 'aria-label': '抬头看水' }, ['抬头看水']);
  const rail = el('nav', { class: 'tank-rail', 'aria-label': '照料小鱼' });
  const feedButton = button('撒一小撮鱼食（F）', 'feed', 'feed-btn'); feedButton.setAttribute('aria-keyshortcuts', 'F');
  const ampButton = button('开启水声（M）', 'sound', 'amp-btn'); ampButton.setAttribute('aria-keyshortcuts', 'M');
  const scoopButton = button('打开潮汐匣', 'scoop', 'scoop-btn'); scoopButton.innerHTML = ICON('scoop'); scoopButton.setAttribute('aria-label', '打开潮汐匣'); scoopButton.setAttribute('aria-expanded', 'false'); scoopButton.title = '打开潮汐匣，暂放片刻'; scoopButton.setAttribute('aria-controls', 'shelf');
  const pinButton = button('显示窗口层级', 'pin', 'pin-btn'); pinButton.setAttribute('aria-pressed', 'false');
  const gearButton = button('日常与设置', 'gear', 'gear-btn');
  const closeButton = button('收好鱼缸（Escape）', 'close', 'close-btn');
  rail.append(feedButton, ampButton, el('span', { class: 'rail-gap' }), scoopButton, pinButton, gearButton, closeButton);
  const tip = el('div', { class: 'tank-tip', role: 'status' });
  const bannerTitle = el('strong', { class: 'banner-title' }, ['鱼跃龙门']);
  const bannerLine = el('span', { class: 'banner-line' });
  const bannerSub = el('small', { class: 'banner-sub' }, ['守护龙「阿曜」已解锁']);
  const banner = el('section', { class: 'gate-banner', role: 'status', 'aria-live': 'polite' }, [bannerTitle, bannerLine, bannerSub]);
  scene.append(canvas, top, caption, weatherTag, rail, tip, banner);

  const drawer = el('section', { class: 'shelf-drawer', id: 'shelf', 'aria-label': '潮汐匣 · 临时存放的文件' });
  const shelfTitle = el('span', { class: 'drawer-title' }, ['潮汐匣']);
  const count = el('span', { class: 'drawer-count' });
  const shelfNote = el('p', { class: 'shelf-note' });
  // Clipboard preview rides at the top of the same drawer: copies land here
  // without leaving the tank, alongside file references picked from the pasteboard.
  const clipCount = el('span', { class: 'clip-count' });
  const clipRows = el('ul', { class: 'clip-rows', 'aria-label': '匣内剪贴板' });
  const clipboardToggle = el('button', { type: 'button', class: 'clip-toggle', 'aria-label': '展开剪贴板', 'aria-expanded': 'false', 'aria-controls': 'shelf-clipboard' });
  const clipboardSection = el('section', { class: 'clip-section', id: 'shelf-clipboard', 'aria-label': '剪贴板预览' }, [
    el('div', { class: 'clip-head' }, [el('span', { class: 'clip-title' }, ['剪贴板']), el('div', { class: 'clip-heading-end' }, [clipCount, clipboardToggle])]),
    clipRows,
  ]);
  const rows = el('ul', { class: 'shelf-rows', 'aria-label': '匣内文件' });
  const shelfActions = el('div', { class: 'shelf-actions' });
  const pasteButton = el('button', { type: 'button', class: 'ink-btn' }, [el('span', {}, ['从剪贴板拾取'])]);
  const stageButton = el('button', { type: 'button', class: 'ink-btn solidify-btn' });
  const allCopy = el('button', { type: 'button', class: 'quiet-text-btn' }, ['复制清单']);
  const back = el('button', { type: 'button', class: 'drawer-back' }); back.innerHTML = ICON('back'); back.setAttribute('aria-label', '合上匣子 · 回到鱼缸'); back.title = '合上匣子（Esc）';
  shelfActions.append(pasteButton, stageButton);
  drawer.append(el('div', { class: 'drawer-head' }, [el('span', { class: 'drawer-symbol' }, ['潮', el('small', {}, ['COLLECT'])]), el('div', { class: 'drawer-heading' }, [el('div', { class: 'drawer-title-line' }, [shelfTitle, count]), el('span', { class: 'drawer-english' }, [el('b', {}, ['PORTER']), ' / 拾起的片刻'])])]), shelfNote, clipboardSection, rows, el('div', { class: 'drawer-foot' }, [shelfActions, allCopy]), back);
  root.append(el('main', { class: 'tide-root', 'data-mode': 'float' }, [scene, drawer]));
  const shell = root.querySelector<HTMLElement>('.tide-root')!;
  let selectedPondFish: ReturnType<Pond['focusNearest']> | null = null;

  let snapshot: Snapshot = { ...bridge.MOCK_SNAPSHOT }; let selectedFish: string | null = null;
  let settings: Settings = { ...bridge.defaultSettings }; let environment: Environment = { weather: null, hint: null, updatedAt: '' };
  let mode: Mode = 'float'; let shelf: ShelvedFile[] = []; let hintSmall: number | null = null, noticeTimer = 0;
  // Feeding cooldown: one pinch at a time, so the fish can finish their flurry before the next.
  const FEED_COOLDOWN_MS = 3000; let feedReadyAt = 0, feedTimer = 0;
  // The native window is sized to match this number; the shell only carries it for
  // CSS so the painted box and the window stay the same size.
  let petScale = bridge.TANK_SCALE_DEFAULT;
  // Which residents swim here (single fish or a school, single/mixed species, optional guardian dragon); settings can change them live without reloading.
  let residents: ResidentSelection = clampResidentSelection(settings.tankResidents);
  // The outer native window stays at the user's preset; the inner tray is clipped
  // to its 0.5× footprint. Do not emit a persisted tank-scale event for the tray.
  const applyScale = (): void => {
    const next = viewScale(mode, bridge.clampTankScale(petScale), bridge.SHELF_SCALE);
    shell.style.setProperty('--tank-scale', String(next));
    shell.dataset['size'] = mode === 'shelved' || next < 1 ? 'pet' : 'full';
  };
  const syncScale = (_resize: boolean): void => applyScale();
  syncScale(false);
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
  applyRail(settings.railCollapsed);
  railToggle.addEventListener('click', () => {
    const next = !railCollapsed;
    applyRail(next);
    settings = { ...settings, railCollapsed: next };
    void bridge.saveSettings(settings);
    notify(next ? '工具栏已收起，点右上角箭头展开。' : '工具栏已展开。');
  });
  const applyTopBar = (hidden: boolean): void => { topBarHidden = hidden; shell.dataset['topbar'] = hidden ? 'hidden' : 'shown'; };
  /** Hidden toolbars come back while the pointer is in the top-right corner and leave again 1.2 s after it moves away. */
  const peekTopBar = (p: { x: number; y: number } | null): void => {
    if (!topBarHidden) return;
    if (p && p.x >= 212 && p.y <= 56) { window.clearTimeout(peekTimer); shell.dataset['topbar'] = 'peek'; return; }
    if (shell.dataset['topbar'] !== 'peek') return;
    window.clearTimeout(peekTimer); peekTimer = window.setTimeout(() => { shell.dataset['topbar'] = 'hidden'; }, 1200);
  };
  hideTopBar.addEventListener('click', () => {
    applyTopBar(true);
    settings = { ...settings, topBarHidden: true };
    void bridge.saveSettings(settings);
    notify('右上角工具栏已隐藏；把鼠标移到右上角，它会再出现。');
  });
  let selected = new Set<number>();
  const pond = new Pond(); const audio = new PondAudio();
  // The koi's progress and the dragon's lock (SQLite), the companion counters, and this session's open time.
  let koi: KoiState = { seconds: 0, unlocked: false };
  let companion: CompanionState = { firstLaunchAt: '', runSeconds: 0, openDays: 0, todaySeconds: 0, lastOpenDay: '' };
  let sessionSeconds = 0, gateDrop = 0, ticks = 0, lastTick = performance.now();
  let topBarHidden = false, peekTimer = 0, bannerTimer = 0;
  let gateWanted = false;
  const hasGate = (): boolean => residents.species.includes('koi');
  const ctx = canvas.getContext('2d', { alpha: true })!; if (!ctx) throw new Error('Canvas 2D 不可用');
  let raf = 0; let lastFrame = 0; let nightMix = 0;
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

  const updateHeader = (): void => {
    const t = tide(snapshot);
    stateLine.textContent = `潮汐平稳 · ${clock()}`;
    description.textContent = [t.notice, selectedFish, hintSmall !== null ? `${hintSmall}s 没有挪动鼠标了。` : ''].filter(Boolean).join(' ');
    document.body.dataset['stress'] = t.stress;
    syncClock(new Date());
  };
  const draw = (time: number) => {
    const now = new Date();
    syncClock(now);
    const hours = now.getHours() + now.getMinutes() / 60;
    nightMix = hours >= 23 || hours < 6 ? 1 : 0;
    ctx.setTransform(RENDER_SCALE, 0, 0, RENDER_SCALE, 0, 0);
    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, LOGICAL_W, LOGICAL_H);
    // The Dragon Gate is the farthest layer: it comes down from above the tank while a koi is in the water.
    // It stays up for the whole ceremony: while a koi is in the tank, and until the new dragon has landed.
    const gate = hasGate() || pond.ceremony();
    gateDrop = reduced() ? (gate ? 1 : 0) : gateDrop + ((gate ? 1 : 0) - gateDrop) * .14;
    // The clock only comes back once the gate has fully left the top of the tank.
    const shown = gateDrop > .02 ? 'on' : 'off';
    if (shell.dataset['gate'] !== shown) shell.dataset['gate'] = shown;
    paintDragonGate(ctx, time, { drop: gateDrop, lit: gate && koiQualified(koi.seconds) ? 1 : 0 });
    // Draw order: static reef → the dragon's far side → pillars → residents tucked behind the
    // scenery (cave mouth / kelp) → swaying plants & clam → free-swimming residents, the
    // dragon's near side, food, ripples and bubbles.
    paintReefBase(ctx);
    pond.paintDragonBack(ctx);
    paintPillars(ctx);
    pond.paintTucked(ctx);
    paintReefMotion(ctx, time, {
      tempo: tide(snapshot).stress, reduced: reduced(), night: nightMix, rustle: pond.rustle,
      kelpHidden: !!pond.spotOccupant('kelp'), kelpPeek: pond.peekAt('kelp'),
      coralPerched: !!pond.spotOccupant('coral'), caveHidden: !!pond.spotOccupant('cave'),
    });
    pond.paint(ctx);
    if (nightMix > .02) {
      ctx.save(); ctx.globalCompositeOperation = 'source-atop';
      ctx.fillStyle = `rgba(24,30,92,${Math.round(nightMix * .40 * 100) / 100})`;
      ctx.fillRect(0, 0, LOGICAL_W, LOGICAL_H); ctx.restore();
    }
    paintWeather(ctx, settings.weather ?? environment.weather ?? '', time, nightMix);
    paintNightLights(ctx, time, nightMix);
  };
  const motion = (now: number) => {
    raf = 0; if (mode !== 'float' || document.hidden) return;
    const dt = lastFrame === 0 ? 0 : (now - lastFrame) / 1000; lastFrame = now;
    pond.step(dt, tide(snapshot).stress, asleepHour(), reduced()); draw(now / 1000);
    drainPond();
    // Keep the loop alive even on the first frame (dt === 0): otherwise the whole tank freezes
    // after one paint. Reduced-motion switches to a slow redraw timer instead of RAF.
    if (!reduced()) raf = requestAnimationFrame(motion);
    else if (!motionTick) { lastFrame = 0; motionTick = window.setInterval(() => draw(performance.now() / 1000), 500); }
  };
  let motionTick = 0; const startDraw = () => { cancelAnimationFrame(raf); window.clearInterval(motionTick); raf = 0; lastFrame = 0; if (mode === 'float' && !document.hidden) raf = requestAnimationFrame(motion); };
  // The ascension banner has the stage to itself: no tip bar on top of it.
  const notify = (message: string) => { if (banner.classList.contains('show')) return; tip.textContent = message; tip.classList.add('show'); window.clearTimeout(noticeTimer); noticeTimer = window.setTimeout(() => tip.classList.remove('show'), 3900); };
  petStats.addEventListener('click', () => { void bridge.windowAction('openSettings').catch(e => notify(String(e))); });
  const nextFrame = () => { if (mode === 'float') startDraw(); };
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
  };
  /** One second of open tank: the koi grows, the companion counters tick, and every 30 s both are written back. */
  const tickClock = (): void => {
    const now = performance.now(); const dt = Math.min(2, Math.max(0, (now - lastTick) / 1000)); lastTick = now;
    if (mode !== 'float' || document.hidden) return;
    sessionSeconds += dt;
    companion = rollCompanionDay(tickCompanion(companion, dt), localDay(new Date()));
    if (pond.koiInfo()) koi = { ...koi, seconds: koi.seconds + dt };
    pond.setKoiState(koi.seconds, koi.unlocked);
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
    koi = { seconds: 0, unlocked: true };
    const next = pond.residents().selection;
    residents = next; settings = { ...settings, tankResidents: next };
    shell.dataset['residents'] = next.mode; shell.dataset['species'] = next.species.join(',');
    syncGate(false);
    selectedPondFish = null; weatherTag.textContent = '抬头看水';
    try { await bridge.koiUnlock(); await bridge.saveSettings(settings); }
    catch (e) { bridge.reportUiIssue('settings', e); }
    showBanner(pickBlessing(Math.floor(Math.random() * 1000)));
    void audio.tone('soft');
  };
  const onPondEvent = (event: PondEvent): void => {
    if (event.kind === 'koi-stage') notify(koiStageUpText(event.stage));
    else if (event.kind === 'koi-ready') notify('阿鲤养满 1 小时，可以跃龙门了。轻点鱼缸顶上的龙门。');
    else if (event.kind === 'leap-cancelled') notify('阿鲤被叫了回来，跃龙门改天再试。');
    else void onAscended();
  };
  const drainPond = (): void => { for (const event of pond.drainEvents()) onPondEvent(event); };
  /** The gate is only in the tank while a koi is; the clock moves under it (standard) or steps aside (pet). */
  const syncGate = (announce: boolean): void => {
    const on = hasGate(), was = gateWanted;
    gateWanted = on;
    if (!announce || on === was) return;
    notify(on
      ? (shell.dataset['size'] === 'pet' ? '龙门出现在鱼缸顶上了；桌宠模式下时钟先收起。' : '龙门出现在鱼缸顶上了，时钟让到了它下面。')
      : '龙门收回去了，时钟回到原位。');
  };
  const gateCopy = (outcome: Extract<TapOutcome, { kind: 'gate' }>): string => outcome.action === 'young' ? koiYoungText(outcome.seconds ?? 0)
    : outcome.action === 'hiding' ? '阿鲤正躲着，缓一缓再跃。'
    : outcome.action === 'dragon' ? '阿曜已经在缸里了，龙位只有一个。'
    : outcome.action === 'leaping' ? '阿鲤已经在路上了。'
    : outcome.action === 'leap' ? '阿鲤摆尾蓄力，朝龙门跃去。' : '';
  const applyResidents = (selection: ResidentSelection, announce = true): void => {
    const next = clampResidentSelection(selection);
    const changed = residentSelectionKey(next) !== residentSelectionKey(residents);
    residents = next;
    shell.dataset['residents'] = next.mode; shell.dataset['species'] = next.species.join(',');
    syncGate(announce);
    if (!changed) return;
    pond.setResidents(next);
    if (announce) notify(`缸里换成了${describeResidentSelection(next)}。`);
    nextFrame();
  };

  const refreshShelf = () => {
    rows.replaceChildren(); count.textContent = `${shelf.length} / 24`;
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
  // Clipboard preview in the drawer: newest copies first, bounded to six so the
  // file list keeps its room. Full text never crosses into the tank renderer.
  const CLIP_PREVIEW_LIMIT = 6;
  let clipboardExpanded = false;
  const setClipboardExpanded = (open: boolean) => {
    clipboardExpanded = open;
    clipboardSection.classList.toggle('expanded', open);
    clipboardToggle.setAttribute('aria-expanded', String(open));
    clipboardToggle.setAttribute('aria-label', open ? '收起剪贴板' : '展开剪贴板');
    clipboardToggle.textContent = open ? '收起' : '展开';
  };
  setClipboardExpanded(false);
  clipboardToggle.addEventListener('click', () => setClipboardExpanded(!clipboardExpanded));
  const refreshClipboard = (entries: ClipboardEntry[], state?: { paused: boolean; watching: boolean }) => {
    clipCount.textContent = state && !state.watching ? '仅此设备' : state?.paused ? `${entries.length} · 已暂停` : `${entries.length} 条`;
    if (!clipboardExpanded) return;
    clipRows.replaceChildren();
    if (!entries.length) {
      clipRows.append(el('li', { class: 'clip-empty' }, ['还没有文字复制。复制一段文字，它会出现在这里。']));
      return;
    }
    for (const entry of entries.slice(0, CLIP_PREVIEW_LIMIT)) {
      const copyAction = el('button', { type: 'button', class: 'clip-act', 'aria-label': `复制：${entry.preview.slice(0, 20)}`, title: '复制回系统剪贴板' }, ['复制']);
      const deleteAction = el('button', { type: 'button', class: 'clip-act quiet', 'aria-label': `删除：${entry.preview.slice(0, 20)}`, title: '删除这条预览' }, ['删']);
      copyAction.addEventListener('click', () => { copyAction.disabled = true; void bridge.copyClipboardEntry(entry.id).then(() => notify('已写回系统剪贴板。')).catch(e => notify(String(e))).finally(() => { copyAction.disabled = false; }); });
      deleteAction.addEventListener('click', () => { deleteAction.disabled = true; void bridge.deleteClipboardEntry(entry.id).then(() => bridge.getClipboardHistory(CLIP_PREVIEW_LIMIT)).then(next => refreshClipboard(next)).catch(e => { notify(String(e)); deleteAction.disabled = false; }); });
      clipRows.append(el('li', { class: 'clip-row' }, [
        el('div', { class: 'clip-copy' }, [el('p', { title: entry.preview }, [entry.preview]), el('span', {}, [`${fixed(entry.byteLen)} · ${new Date(entry.createdAt).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false })}`])]),
        copyAction, deleteAction,
      ]));
    }
    if (entries.length > CLIP_PREVIEW_LIMIT) clipRows.append(el('li', { class: 'clip-more' }, [`还有 ${entries.length - CLIP_PREVIEW_LIMIT} 条在设置页的剪贴板历史里。`]));
  };
  let clipStateCache: { paused: boolean; watching: boolean } | undefined;
  const loadClipboard = async (): Promise<void> => {
    try {
      const [state, entries] = await Promise.all([bridge.getClipboardState(), bridge.getClipboardHistory(CLIP_PREVIEW_LIMIT)]);
      clipStateCache = state;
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
  const setMode = (next: Mode) => {
    if (mode === 'float' && next !== 'float') { pond.cancelLeap(); flushProgress(); }
    mode = next; shell.dataset['mode'] = mode; scoopButton.setAttribute('aria-expanded', String(mode === 'shelved'));
    syncScale(true);
    void bridge.presentShelf(mode === 'shelved').catch(e => bridge.reportUiIssue('settings', e));
    if (mode === 'shelved') { cancelAnimationFrame(raf); raf = 0; window.clearInterval(motionTick); lastFrame = 0; }
    else nextFrame();
    if (mode === 'shelved') { void bridge.readShelf().then(setShelf).catch(e => notify(String(e))); void loadClipboard(); }
    if (mode === 'float') void bridge.clipboardKind().then(kind => { if (kind === 'files') refreshDrawer(); }).catch(() => {});
  };
  const syncFeedButton = (): void => {
    const cooling = performance.now() < feedReadyAt;
    feedButton.disabled = cooling;
    feedButton.classList.toggle('cooling', cooling);
    feedButton.setAttribute('aria-disabled', String(cooling));
  };
  const feed = () => {
    const now = performance.now();
    if (now < feedReadyAt) return;
    feedReadyAt = now + FEED_COOLDOWN_MS;
    pond.feed(); void audio.tone('food'); nextFrame();
    syncFeedButton();
    window.clearTimeout(feedTimer);
    feedTimer = window.setTimeout(syncFeedButton, FEED_COOLDOWN_MS + 20);
  };
  const amp = () => { if (typeof AudioContext === 'undefined') { settings = { ...settings, sound: false }; notify('当前环境不提供水声。'); return; } settings = { ...settings, sound: !settings.sound, ambient: settings.sound ? settings.ambient : true }; audio.set({ enabled: settings.sound, ambient: settings.ambient }); ampButton.innerHTML = ICON(settings.sound ? 'sound' : 'quiet'); ampButton.dataset['tip'] = settings.sound ? '关闭水声（M）' : '开启水声（M）'; ampButton.setAttribute('aria-label', ampButton.dataset['tip']!); ampButton.classList.toggle('on', settings.sound); void bridge.saveSettings(settings); };
  feedButton.addEventListener('click', feed); ampButton.addEventListener('click', amp); scoopButton.addEventListener('click', () => setMode(mode === 'float' ? 'shelved' : 'float'));
  back.addEventListener('click', () => setMode('float')); gearButton.addEventListener('click', () => void bridge.windowAction('openSettings').catch(e => notify(String(e)))); closeButton.addEventListener('click', () => void bridge.windowAction('close').catch(e => notify(String(e))));
  let layer: LayerState = { effective: 'unknown', requested: true, detail: 'app' };
  let layerOperation = 0;
  const showLayer = (next: LayerState) => {
    layer = next; document.body.dataset['layer'] = next.effective;
    const control = layerControl(next.effective === 'surfaces', next.effective === 'floating');
    pinButton.classList.toggle('on', control.pressed); pinButton.setAttribute('aria-pressed', String(control.pressed));
    pinButton.setAttribute('aria-label', control.label); pinButton.dataset['tip'] = control.label;
    pinButton.dataset['action'] = next.effective === 'unknown' ? '' : control.action;
    pinButton.title = next.detail === 'dock' ? '已设最高悬浮层级；可继续切到普通窗口' : next.detail === 'unsupported' ? '当前平台仅支持普通置顶' : next.detail === 'error' ? '层级变更失败，保留上一次真实状态' : '在普通窗口 / 悬浮于所有窗口之间切换';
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
  weatherTag.addEventListener('click', () => { if (selectedPondFish) { selectedFish = `${selectedPondFish.name}  ·  ${selectedPondFish.latin}\n${selectedPondFish.blurb}`; notify(`${selectedPondFish.name}轻轻摆了摆尾。`); updateHeader(); return; } selectedFish = null; notify('把鼠标移到水里的小家伙旁，轻点它的名字认识它。'); updateHeader(); });
  const toLogical = (event: { clientX: number; clientY: number }) => {
    const r = canvas.getBoundingClientRect();
    return { x: (event.clientX - r.left) / r.width * LOGICAL_W, y: (event.clientY - r.top) / r.height * LOGICAL_H };
  };
  const inScene = (p: { x: number; y: number }) => p.x >= 8 && p.x <= 312 && (p.y >= 57 || (p.y >= 0 && hasGate())) && p.y <= 270;
  scene.addEventListener('pointermove', event => {
    if (mode !== 'float') return;
    const p = toLogical(event);
    peekTopBar(p);
    if (!inScene(p) || pond.pellets.length) { weatherTag.textContent = '抬头看水'; weatherTag.setAttribute('aria-label', '抬头看水'); selectedPondFish = null; return; }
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
    if (event.target !== canvas) return;
    const p = toLogical(event);
    if (p.x < 8 || p.x > 312 || p.y > 264 || (p.y < 57 && !hasGate())) return;
    const outcome = pond.tap(p.x, p.y);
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
  const keyHandle = (event: KeyboardEvent) => { if (event.metaKey || event.ctrlKey || event.altKey || event.target instanceof HTMLInputElement) return; if (event.key.toLowerCase() === 'f') feed(); else if (event.key.toLowerCase() === 'm') amp(); else if (event.key === 'Escape') setMode('float'); };
  window.addEventListener('keydown', keyHandle);
  const pointerIdle = (event: PointerEvent) => { const seconds = Math.floor(event.detail); hintSmall = seconds > 0 ? seconds : null; updateHeader(); };
  window.addEventListener('pointermove', pointerIdle, { passive: true });
  const tema = window.setInterval(() => { stateLine.textContent = `${tide(snapshot).notice.slice(0, 4)} · ${clock()}`; }, 20000);
  const clockTick = window.setInterval(tickClock, 1000);
  const unlisten: (() => void | Promise<void>)[] = [];
  unlisten.push(await bridge.onSnapshot(s => { snapshot = s; updateHeader(); nextFrame(); }), await bridge.onShelf(s => { if (document.activeElement?.closest('.shelf-rows') && s.length === shelf.length) return; setShelf(s); }));
  // A copy lands in the drawer live; the tank stays in whatever view it was in.
  unlisten.push(await bridge.onClipboardHistory(rows => { refreshClipboard(rows, clipStateCache); if (rows.length) notify(mode === 'shelved' ? '文字已复制，匣顶已更新。' : '文字已复制，打开潮汐匣查看。'); }));
  unlisten.push(await bridge.onTankScale(scale => {
    petScale = bridge.clampTankScale(scale); syncScale(false);
  }));
  unlisten.push(await bridge.onSettingsChanged(next => {
    const selection = clampResidentSelection(next.tankResidents);
    settings = { ...settings, tankResidents: selection };
    if (typeof next.railCollapsed === 'boolean') { settings.railCollapsed = next.railCollapsed; applyRail(next.railCollapsed); }
    if (typeof next.topBarHidden === 'boolean') { settings.topBarHidden = next.topBarHidden; applyTopBar(next.topBarHidden); }
    applyResidents(selection);
  }));
  unlisten.push(await bridge.onKoiChanged(() => { void bridge.koiState().then(state => { koi = state; pond.setKoiState(koi.seconds, koi.unlocked); }).catch(e => bridge.reportUiIssue('settings', e)); }));
  unlisten.push(await bridge.onProgress(progress => { notify(progress.state === 'ready' ? '已经复制到匣内暂存。' : progress.state === 'done' ? '副本已经安稳入匣。' : `这一份没有放好：${progress.state}`); }));
  window.addEventListener('lantern-mock-sample', () => { snapshot = { ...snapshot, cpuPercent: 72, memoryPercent: 58, revision: snapshot.revision + 1 }; updateHeader(); nextFrame(); });
  document.addEventListener('visibilitychange', () => { if (document.hidden) { pond.cancelLeap(); flushProgress(); } nextFrame(); });
  if (bridge.isTauri()) { notify('鱼缸已经就位。'); void bridge.getSnapshot().then(s => { document.documentElement.dataset['nativeSnapshot'] = String(s.revision); }).catch(e => bridge.reportUiIssue('sample', e)); }
  window.addEventListener('beforeunload', () => { flushProgress(); cancelAnimationFrame(raf); window.clearInterval(motionTick); window.clearInterval(tema); window.clearInterval(clockTick); window.clearTimeout(noticeTimer); window.clearTimeout(feedTimer); window.clearTimeout(peekTimer); window.clearTimeout(bannerTimer); window.removeEventListener('keydown', keyHandle); window.removeEventListener('pointermove', pointerIdle); for (const stop of unlisten) void stop(); }, { once: true });
  try {
    snapshot = await bridge.getSnapshot(); environment = await bridge.getEnvironment(); settings = await bridge.readSettings();
    koi = await bridge.koiState(); companion = rollCompanionDay(await bridge.companionState(), localDay(new Date()));
    bridge.reportUiIssue('boot', `mounted revision ${snapshot.revision}`);
  } catch (e) { bridge.reportUiIssue('boot', e); notify(`暂时未读到系统数据：${String(e)}`); }
  pond.setKoiState(koi.seconds, koi.unlocked);
  petScale = bridge.clampTankScale(settings.tankScale);
  applyRail(settings.railCollapsed);
  applyTopBar(settings.topBarHidden);
  applyResidents(settings.tankResidents, false);
  renderStats();
  if (hasGate() && koiQualified(koi.seconds)) notify('阿鲤养满 1 小时，可以跃龙门了。轻点鱼缸顶上的龙门。');
  // The native window is already sized and placed by configure(); startup only
  // syncs CSS here so a reload never moves a manually positioned tank.
  setClipboardExpanded(false);
  syncScale(false);
  updateHeader(); nextFrame(); void bridge.sampleNow().catch(e => notify(String(e)));
  const currentLayerCheck = ++layerOperation;
  void bridge.currentLayer().then(state => { if (currentLayerCheck === layerOperation) showLayer(state); }).catch(() => { if (currentLayerCheck === layerOperation) showLayer({ effective: 'unknown', requested: true, detail: 'error' }); });
}

const tankCSS = `
.tide-root { position: relative; width: 640px; height: 560px; overflow: hidden; color: var(--cream-100, #f7efd9); font-family: "Noto Serif SC Variable", "Songti SC", serif; isolation: isolate; --tank-scale: 1; transform: scale(var(--tank-scale)); transform-origin: 0 0; }
.tide-root button { appearance: none; border: 0; color: inherit; }
.aquarium { position: absolute; inset: 0; z-index: 0; pointer-events: none; }
.aquarium canvas { position: absolute; left: 0; top: 0; width: 100%; height: 100%; pointer-events: auto; image-rendering: pixelated; user-select: none; -webkit-user-drag: none; touch-action: manipulation; }
.tank-top { position: absolute; inset: 0; pointer-events: none; }
.hud-bar { position: absolute; top: 14px; left: 14px; right: 14px; display: grid; grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr); align-items: center; gap: 10px; pointer-events: none; }

/* ---- Pixel HUD badges: hard 2px frames, square corners, stepped shadows ---- */
.plate { grid-column: 1; justify-self: start; min-height: 44px; display: flex; align-items: center; gap: 8px; padding: 4px 10px 4px 4px; background: rgba(6, 25, 31, .92); border: 2px solid #4b919a; border-radius: 0; box-shadow: 3px 3px 0 rgba(2, 13, 17, .62); pointer-events: auto; cursor: grab; }
.monogram { display: block; width: 32px; height: 32px; flex-shrink: 0; line-height: 0; }
.monogram .brand-mark { display: block; width: 32px; height: 32px; }
.brand-kicker { display: block; font: 400 8px/1.25 "Silkscreen", "Bricolage Grotesque Variable", sans-serif; letter-spacing: 1px; color: var(--mint-300, #93e6cd); padding-top: 1px; }
.brand-name { display: block; font-family: "Noto Serif SC Variable", serif; font-weight: 600; font-size: 13px; letter-spacing: 2px; line-height: 1.3; color: var(--cream-100, #f7efd9); }
.clock-plate { grid-column: 2; justify-self: center; height: 44px; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 3px; padding: 0 11px; background: rgba(6, 25, 31, .92); border: 2px solid #4b919a; border-radius: 0; box-shadow: 3px 3px 0 rgba(2, 13, 17, .62); white-space: nowrap; }
.clock-face { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 3px; }
.clock-time { display: block; font: 400 17px/1 "Silkscreen", "Bricolage Grotesque Variable", monospace; letter-spacing: -.25px; color: #d9aaa7; text-shadow: 1px 1px 0 #33212a; }
.clock-date { display: block; font: 400 8px/1 "Silkscreen", "Bricolage Grotesque Variable", monospace; letter-spacing: .6px; color: #8fc6b8; text-shadow: 1px 1px 0 #0c2e35; }
.state-plate { position: absolute; left: 14px; top: 64px; display: flex; align-items: center; gap: 6px; font-size: 10px; letter-spacing: .2px; color: #e9f1dfe0; padding: 4px 8px; background: rgba(6, 25, 31, .88); border: 1px solid #4b919aba; border-radius: 0; }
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
.top-controls { grid-column: 3; justify-self: end; display: flex; align-items: stretch; gap: 0; background: rgba(6, 25, 31, .92); border: 2px solid #4b919a; border-radius: 0; box-shadow: 3px 3px 0 rgba(2, 13, 17, .62); pointer-events: auto; }
.rail-toggle { pointer-events: auto; width: 40px; height: 40px; padding: 0; display: grid; place-items: center; background: transparent; border: 0; border-right: 2px solid #4b919a66; border-radius: 0; color: #f1e3c2; cursor: pointer; transition: background .1s, color .1s, box-shadow .1s; }
.rail-toggle .icon { width: 16px; height: 16px; display: block; }
.rail-toggle:hover { background: rgba(42, 103, 112, .62); color: var(--gold-200, #ffe6ab); }
.rail-toggle:active { background: rgba(242, 202, 132, .2); box-shadow: inset 0 0 0 2px #f2ca8455; }
.tide-root[data-rail='collapsed'] .rail-toggle { color: var(--gold-200, #ffe6ab); background: #e9bb642e; box-shadow: inset 0 0 0 2px #f1cd8066; }
.drag-grip { position: relative; display: grid; grid-template-columns: repeat(3, 3px); grid-template-rows: repeat(2, 3px); place-content: center; gap: 3px; width: 40px; height: 40px; padding: 0; border-radius: 0; background: transparent; border: 0; pointer-events: auto; cursor: grab; transition: background .1s; }
.drag-grip i { width: 3px; height: 3px; display: block; background: var(--gold-300, #f2ca84); opacity: .95; }
.drag-grip:hover { background: rgba(42, 103, 112, .62); }
.drag-grip:active { background: rgba(242, 202, 132, .16); cursor: grabbing; }
.topbar-hide { pointer-events: auto; width: 40px; height: 40px; padding: 0; display: grid; place-items: center; background: transparent; border: 0; border-left: 2px solid #4b919a66; border-radius: 0; color: #f1e3c2; cursor: pointer; }
.topbar-hide .icon { width: 16px; height: 16px; display: block; }
.topbar-hide:hover { background: rgba(42, 103, 112, .62); color: var(--gold-200, #ffe6ab); }
.tide-root[data-topbar='hidden'] .top-controls { opacity: 0; pointer-events: none; }
.gate-banner { position: absolute; left: 50%; top: 124px; translate: -50% 0; z-index: 8; display: none; flex-direction: column; align-items: center; gap: 4px; padding: 8px 16px; color: var(--cream-100, #f7efd9); background: rgba(6, 25, 31, .96); border: 2px solid var(--gold-300, #f2ca84); border-radius: 0; box-shadow: 3px 3px 0 rgba(2, 13, 17, .6); text-align: center; cursor: pointer; }
.gate-banner.show { display: flex; }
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
.tank-tip { position: absolute; left: 50%; top: 112px; translate: -50% 0; font-size: 11px; line-height: 1.55; max-width: 330px; padding: 6px 12px; color: var(--cream-100, #f7efd9); background: rgba(6, 25, 31, .96); border: 2px solid var(--gold-300, #f2ca84); border-radius: 0; opacity: 0; transition: opacity .12s steps(2); pointer-events: none; z-index: 8; text-align: center; box-shadow: 3px 3px 0 rgba(2, 13, 17, .6); }
.tank-tip.show { opacity: 1; }

/* ---- Tide shelf drawer ---- */
.shelf-drawer { display: none; position: absolute; inset: 14px; z-index: 2; background-color: var(--sea-900, #0a2128); background-image: linear-gradient(90deg, #ffffff07 1px, transparent 1px), linear-gradient(#ffffff07 1px, transparent 1px); background-size: 16px 16px; border: 2px solid var(--sea-600, #2c6b76); border-radius: 0; box-shadow: inset 0 0 0 3px #071a20, 3px 3px 0 #04161b; padding: 12px 16px; flex-direction: column; overflow: hidden; }
.tide-root[data-mode='shelved'] .shelf-drawer { display: flex; }
.tide-root[data-size='pet'] .shelf-rows { flex: 1 1 0; min-height: 0; }
.tide-root[data-size='pet'] .shelf-row { min-height: 34px; padding: 4px 6px; gap: 5px; }
.tide-root[data-size='pet'] .file-text strong { font-size: 11px; }
.tide-root[data-size='pet'] .file-text span { font-size: 8px; }
.tide-root[data-size='pet'] .file-glyph { width: 16px; height: 16px; }
.tide-root[data-size='pet'] .shelf-actions { gap: 6px; }
.tide-root[data-size='pet'] .ink-btn { padding: 5px 8px; font-size: 10px; }
.tide-root[data-size='pet'] .quiet-text-btn { font-size: 10px; }
.drawer-head { display: flex; align-items: center; gap: 10px; padding-right: 44px; flex-shrink: 0; }
.drawer-symbol { display: grid; place-items: center; align-content: center; width: 36px; height: 38px; color: var(--gold-300, #f2ca84); background: #f2ca8412; border-radius: 0; border: 2px solid #f2ca8466; box-shadow: 3px 3px 0 var(--sea-950, #04161b); font: 600 18px/1.1 "Noto Serif SC Variable", serif; }
.drawer-symbol small { margin-top: 3px; font: 400 6px/1 "Silkscreen", "Bricolage Grotesque Variable", sans-serif; letter-spacing: .8px; }
.drawer-title-line { display: flex; align-items: center; gap: 11px; }
.drawer-title { font-family: "Noto Serif SC Variable", serif; font-size: 18px; touch-action: manipulation; color: var(--cream-100, #f7efd9); font-weight: 600; letter-spacing: 3px; }
.drawer-count { font: 400 9px/1 "Silkscreen", "Bricolage Grotesque Variable", sans-serif; color: var(--gold-300, #f2ca84); padding: 4px 7px; border: 1px solid #f2ca8455; background: #f2ca8412; border-radius: 0; letter-spacing: 1px; }
.drawer-english { display: block; font: 10px/1.4 "Noto Serif SC Variable", serif; color: var(--mist-400, #7fa39a); margin-top: 5px; letter-spacing: .5px; }
.drawer-english b { font: 400 8px/1 "Silkscreen", "Bricolage Grotesque Variable", sans-serif; letter-spacing: 1.5px; color: var(--mint-300, #93e6cd); margin-right: 3px; }
.drawer-back { position: absolute; right: 10px; top: 10px; background: #0f2c35 !important; border: 2px solid #3d7f88aa !important; border-radius: 0; width: 32px; height: 32px; display: grid; place-items: center; padding: 6px; color: var(--gold-300, #f2ca84); box-shadow: 2px 2px 0 var(--sea-950, #04161b); }
.drawer-back:hover { background: var(--gold-300, #f2ca84) !important; border-color: var(--gold-200, #ffe6ab) !important; color: var(--sea-900, #0a2128); }
.drawer-back .icon { width: 16px; height: 16px; display: block; }
.shelf-note { margin: 8px 0; font: 11px/1.7 "Noto Serif SC Variable", serif; letter-spacing: .3px; color: var(--mist-300, #a9c8be); padding: 7px 10px; background: #04161b59; border: 1px solid #f2ca8433; }
/* ---- Clipboard preview inside the drawer ---- */
.clip-section { display: flex; flex-direction: column; gap: 6px; margin: 0 0 8px; flex-shrink: 0; }
.clip-heading-end { display: flex; align-items: center; gap: 8px; }
.clip-toggle { background: #0a2128; border: 1px solid #3d7f88 !important; color: var(--gold-200, #ffe6ab); padding: 3px 6px; font: 10px/1.4 "Noto Serif SC Variable", serif; cursor: pointer; }
.clip-toggle[aria-expanded='true'] { border-color: var(--gold-300, #f2ca84) !important; }
.clip-section:not(.expanded) .clip-rows { display: none; }
.clip-section.expanded .clip-rows { max-height: 112px; flex-shrink: 1; }
.clip-head { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; }
.clip-title { font: 600 12px/1.5 "Noto Serif SC Variable", serif; letter-spacing: 1px; color: var(--gold-200, #ffe6ab); }
.clip-count { font: 9px/1 "Silkscreen", "Bricolage Grotesque Variable", sans-serif; letter-spacing: .8px; color: var(--mist-400, #7fa39a); }
.clip-rows { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 4px; max-height: 132px; overflow: auto; scrollbar-width: thin; scrollbar-color: var(--sea-500, #3f8a93) transparent; }
.clip-row { display: flex; align-items: center; gap: 6px; border: 2px solid var(--sea-700, #1d4c57); background: var(--sea-850, #0f2c35); padding: 6px 8px; min-height: 40px; }
.clip-row:hover { background: var(--sea-800, #143842); border-color: var(--sea-500, #3f8a93); }
.clip-copy { flex: 1; min-width: 0; overflow: hidden; }
.clip-copy p { margin: 0; font: 11px/1.45 "Noto Serif SC Variable", serif; color: var(--cream-100, #f7efd9); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.clip-copy span { display: block; margin-top: 2px; font: 9px/1.2 "Noto Serif SC Variable", serif; color: var(--mist-400, #7fa39a); letter-spacing: .3px; }
.clip-act { flex-shrink: 0; border: 2px solid var(--sea-600, #2c6b76); background: var(--sea-900, #0a2128); color: var(--gold-300, #f2ca84); padding: 4px 7px; font: 10px/1 "Noto Serif SC Variable", serif; cursor: pointer; }
.clip-act:hover:not(:disabled) { background: var(--sea-800, #143842); border-color: var(--gold-300, #f2ca84); }
.clip-act.quiet { border-color: transparent; background: transparent; color: var(--mist-400, #7fa39a); }
.clip-act.quiet:hover:not(:disabled) { color: var(--coral-400, #f07a86); background: #f07a861a; }
.clip-act:disabled { opacity: .45; cursor: progress; }
.clip-empty { padding: 8px 2px; font: 10px/1.7 "Noto Serif SC Variable", serif; color: var(--mist-400, #7fa39a); }
.clip-more { padding: 2px 2px 0; font: 9px/1.5 "Noto Serif SC Variable", serif; color: var(--mist-400, #7fa39a); }
.shelf-rows { display: flex; flex-direction: column; gap: 6px; list-style: none; padding: 0; margin: 0 0 12px; overflow: auto; scrollbar-width: thin; scrollbar-color: var(--sea-500, #3f8a93) transparent; flex: 1; min-height: 80px; }
.shelf-row { display: flex; align-items: center; gap: 10px; border: 2px solid var(--sea-700, #1d4c57); background: var(--sea-850, #0f2c35); padding: 9px 11px; border-radius: 0; min-height: 51px; }
.shelf-row:hover { background: var(--sea-800, #143842); border-color: var(--sea-500, #3f8a93); }
.shelf-row input[type='checkbox'] { appearance: none; width: 16px; height: 16px; margin: 0 2px 0 0; border: 2px solid var(--sea-500, #3f8a93); border-radius: 0; flex-shrink: 0; display: grid; place-items: center; background: var(--sea-950, #04161b); }
.shelf-row input[type='checkbox']:checked { background: var(--gold-300, #f2ca84); border-color: var(--gold-200, #ffe6ab); }
.shelf-row input[type='checkbox']:disabled { opacity: .5; }
.shelf-row input[type='checkbox']:checked::before { content: ''; width: 10px; height: 10px; background: var(--sea-950, #04161b); clip-path: polygon(14% 44%, 0 65%, 50% 100%, 100% 16%, 80% 0%, 43% 62%); }
.file-glyph { color: var(--gold-300, #f2ca84); width: 22px; height: 22px; flex-shrink: 0; display: grid; place-items: center; }
.file-glyph .icon { width: 16px; height: 16px; display: block; }
.file-text { flex: 1; overflow: hidden; display: flex; flex-direction: column; gap: 3px; }
.file-text strong { white-space: nowrap; text-overflow: ellipsis; overflow: hidden; font-weight: 550; color: var(--cream-100, #f7efd9); font-size: 12px; }
.file-text > span { font-size: 9.5px; color: var(--mist-400, #7fa39a); letter-spacing: .4px; }
.copy-file, .remove-file { width: 28px; height: 28px; display: grid; place-items: center; padding: 6px !important; border-radius: 0; color: var(--mist-300, #a9c8be); background: transparent !important; }
.copy-file .icon, .remove-file .icon { width: 16px; height: 16px; display: block; }
.copy-file:hover, .remove-file:hover { color: var(--gold-200, #ffe6ab); background: #f2ca841f !important; box-shadow: inset 0 0 0 2px #f2ca8466; }
.shelf-empty { display: flex; flex-direction: column; justify-content: center; align-items: center; row-gap: 8px; height: 100%; min-height: 160px; text-align: center; color: #8fb1a8; }
.shelf-empty .empty-glyph { width: 44px; height: 44px; display: grid; place-items: center; border: 2px dashed var(--sea-500, #3f8a93); background: var(--sea-950, #04161b); border-radius: 0; font: 26px/1 "Noto Serif SC Variable", serif; color: var(--gold-300, #f2ca84); }
.shelf-empty p { margin: 0; font: 18px "Noto Serif SC Variable", serif; color: var(--cream-200, #e4d9be); letter-spacing: 1px; }
.shelf-empty > span:last-child { font-size: 10px; line-height: 1.85; letter-spacing: .15px; }
.drawer-foot { display: flex; align-items: center; gap: 12px; flex-shrink: 0; }
.shelf-actions { display: flex; gap: 8px; align-items: center; }
.ink-btn { background: transparent !important; color: var(--gold-300, #f2ca84); border: 2px solid #3d7f88 !important; padding: 8px 12px; border-radius: 0; font: 11px "Noto Serif SC Variable", serif; letter-spacing: .6px; box-shadow: 2px 2px 0 var(--sea-950, #04161b); }
.ink-btn:hover { background: #f2ca841a !important; border-color: var(--gold-300, #f2ca84) !important; }
.ink-btn:active { transform: translate(1px, 1px); box-shadow: 1px 1px 0 var(--sea-950, #04161b); }
.ink-btn.solidify-btn { background: var(--gold-300, #f2ca84) !important; color: var(--sea-900, #0a2128); border-color: var(--gold-200, #ffe6ab) !important; padding: 8px 14px; display: flex; gap: 8px; align-items: center; box-shadow: 2px 2px 0 var(--gold-700, #7d5a27); }
.ink-btn.solidify-btn:hover { background: var(--gold-200, #ffe6ab) !important; }
.ink-btn.solidify-btn small { font-size: 9px; opacity: .62; }
.quiet-text-btn { background: none; border: none; color: var(--mist-400, #7fa39a); font-size: 10px; padding: 8px 1px; border-bottom: 2px solid #3d7f8866; margin-left: auto; }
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
.tide-root[data-size='pet'] .weather-tag { left: calc(8px / var(--tank-scale)); bottom: calc(8px / var(--tank-scale)); gap: calc(6px / var(--tank-scale)); font-size: calc(10px / var(--tank-scale)); padding: calc(5px / var(--tank-scale)) calc(8px / var(--tank-scale)); border-radius: 0; border-width: calc(2px / var(--tank-scale)); max-width: calc(240px / var(--tank-scale)); opacity: 0; pointer-events: none; transition: opacity .18s; }
.tide-root[data-size='pet'] .weather-tag::before { width: calc(6px / var(--tank-scale)); height: calc(6px / var(--tank-scale)); box-shadow: calc(2px / var(--tank-scale)) calc(-2px / var(--tank-scale)) 0 0 #f2ca8480; }
.tide-root[data-size='pet']:hover .weather-tag { opacity: 1; pointer-events: auto; }
.tide-root[data-size='pet'] .top-controls { gap: 0; border-width: calc(2px / var(--tank-scale)); box-shadow: calc(3px / var(--tank-scale)) calc(3px / var(--tank-scale)) 0 rgba(2, 13, 17, .62); }
.tide-root[data-size='pet'] .rail-toggle { width: calc(36px / var(--tank-scale)); height: calc(36px / var(--tank-scale)); padding: 0; border-radius: 0; border-right-width: calc(2px / var(--tank-scale)); }
.tide-root[data-size='pet'] .rail-toggle .icon { width: calc(16px / var(--tank-scale)); height: calc(16px / var(--tank-scale)); }
.tide-root[data-size='pet'] .drag-grip { grid-template-columns: repeat(3, calc(3px / var(--tank-scale))); grid-template-rows: repeat(2, calc(3px / var(--tank-scale))); gap: calc(3px / var(--tank-scale)); width: calc(36px / var(--tank-scale)); height: calc(36px / var(--tank-scale)); padding: 0; border-radius: 0; border-width: 0; }
.tide-root[data-size='pet'] .drag-grip i { width: calc(3px / var(--tank-scale)); height: calc(3px / var(--tank-scale)); }
.tide-root[data-size='pet'] .tank-rail { right: calc(8px / var(--tank-scale)); top: calc(50% + 8px / var(--tank-scale)); padding: calc(5px / var(--tank-scale)) calc(4px / var(--tank-scale)); gap: calc(1px / var(--tank-scale)); border-radius: 0; border-width: calc(2px / var(--tank-scale)); box-shadow: calc(3px / var(--tank-scale)) calc(3px / var(--tank-scale)) 0 rgba(2, 13, 17, .55); }
.tide-root[data-size='pet'] .ivory-btn { width: calc(28px / var(--tank-scale)); height: calc(28px / var(--tank-scale)); padding: calc(6px / var(--tank-scale)); border-radius: 0; }
.tide-root[data-size='pet'] .ivory-btn .icon { width: calc(16px / var(--tank-scale)); height: calc(16px / var(--tank-scale)); }
.tide-root[data-size='pet'] .rail-gap { width: calc(14px / var(--tank-scale)); margin: calc(2px / var(--tank-scale)) 0; border-top-width: calc(2px / var(--tank-scale)); }
.tide-root[data-size='pet'] .tank-tip { top: calc(112px / var(--tank-scale)); font-size: calc(11px / var(--tank-scale)); max-width: calc(290px / var(--tank-scale)); padding: calc(6px / var(--tank-scale)) calc(11px / var(--tank-scale)); border-radius: 0; border-width: calc(2px / var(--tank-scale)); }
.tide-root[data-size='pet'] .rail-toggle:focus-visible { outline-width: calc(2px / var(--tank-scale)); outline-offset: calc(3px / var(--tank-scale)); }
@media (prefers-reduced-motion: reduce) { .ivory-btn, .tank-tip, .tank-rail, .rail-toggle, .drag-grip { transition: none; } }
`;
