import { Pond } from '../app/domain/pond';
import { tide } from '../app/domain/tide';
import { fixed } from '../app/domain/tide';
import type { Environment, LayerState, Mode, Settings, ShelvedFile, Snapshot } from '../app/domain/model';
import { layerControl } from '../app/domain/ponder';
import * as bridge from '../app/domain/bridge';
import { PondAudio } from '../app/lib/audio';
import { el, ICON } from '../app/lib/dom';
import { frondPainter, skycoat, stonePainter } from '../app/theme/art';

export const MASK = [[.061,.821],[.068,.681],[.099,.526],[.157,.405],[.251,.300],[.366,.226],[.506,.186],[.648,.193],[.788,.245],[.898,.339],[.943,.455],[.953,.620],[.950,.808],[.923,.864],[.754,.874],[.389,.875],[.091,.871]];

export async function mountTank(root: HTMLElement): Promise<void> {
  root.innerHTML = `<style>${tankCSS}</style>`;
  const scene = el('div', { class: 'aquarium', 'aria-label': '潮汐窗的玻璃生态瓶', role: 'group' });
  const canvas = el('canvas', { width: 1292, height: 1106, 'aria-hidden': 'true' });
  const button = (label: string, icon: string, cls: string) => {
    const node = el('button', { type: 'button', 'data-tip': label, 'aria-label': label, class: `ivory-btn ${cls}` }); node.innerHTML = ICON(icon as 'feed'); return node;
  };
  const top = el('div', { class: 'tank-top' });
  const brand = el('div', { class: 'plate' }, [el('span', { class: 'monogram', 'aria-hidden': 'true' }, ['潮']), el('span', {}, [el('span', { class: 'brand-kicker' }, ['LANTERN TIDE']), el('span', { class: 'brand-name' }, ['潮汐窗'])])]);
  const dragHandle = el('div', { class: 'drag-grip', 'aria-hidden': 'true' });
  const stateLine = el('span', { class: 'state-read' });
  top.append(el('div', { class: 'state-plate' }, [el('span', { class: 'led' }), stateLine]), brand, dragHandle);
  dragHandle.innerHTML = '<i></i><i></i><i></i><i></i><i></i><i></i>';
  top.addEventListener('pointerdown', event => { if (event.target === top || event.target === brand || event.target === dragHandle) void bridge.windowAction('drag').catch(() => {}); });

  const description = el('p', { class: 'tide-line', 'aria-live': 'polite' });
  const caption = el('div', { class: 'aquarium-caption' }, [el('span', { class: 'caption-rule' }, ['·']), description]);
  const weatherTag = el('button', { class: 'weather-tag', type: 'button', title: '查看天气与小鱼的状态', 'aria-label': '抬头看水' });
  const rail = el('nav', { class: 'tank-rail', 'aria-label': '照料小鱼' });
  const feedButton = button('撒一小撮鱼食（F）', 'feed', 'feed-btn'); feedButton.setAttribute('aria-keyshortcuts', 'F');
  const ampButton = button('开启水声（M）', 'sound', 'amp-btn'); ampButton.setAttribute('aria-keyshortcuts', 'M');
  const scoopButton = button('打开潮汐匣', 'scoop', 'scoop-btn'); scoopButton.innerHTML = ICON('scoop'); scoopButton.setAttribute('aria-label', '打开潮汐匣');  scoopButton.setAttribute('aria-expanded', 'false'); scoopButton.title = '打开潮汐匣，暂放片刻'; scoopButton.setAttribute('aria-controls', 'shelf');
  const pinButton = button('显示窗口层级', 'pin', 'pin-btn'); pinButton.setAttribute('aria-pressed', 'false');
  const gearButton = button('日常与设置', 'gear', 'gear-btn');
  const closeButton = button('收好鱼缸（Escape）', 'close', 'close-btn');
  rail.append(feedButton, ampButton, el('span', { class: 'rail-gap' }), scoopButton, pinButton, gearButton, closeButton);
  const tip = el('div', { class: 'tank-tip', role: 'status' });
  scene.append(canvas, top, caption, weatherTag, rail, tip);

  const drawer = el('section', { class: 'shelf-drawer', id: 'shelf', 'aria-label': '潮汐匣 · 临时存放的文件' });
  const shelfTitle = el('span', { class: 'drawer-title' }, ['潮汐匣']);
  const count = el('span', { class: 'drawer-count' });
  const shelfNote = el('p', { class: 'shelf-note' });
  const rows = el('ul', { class: 'shelf-rows', 'aria-label': '匣内文件' });
  const shelfActions = el('div', { class: 'shelf-actions' });
  const pasteButton = el('button', { type: 'button', class: 'ink-btn' }, [el('span', {}, ['从剪贴板拾取'])]);
  const stageButton = el('button', { type: 'button', class: 'ink-btn solidify-btn' });
  const allCopy = el('button', { type: 'button', class: 'quiet-text-btn' }, ['复制读取结果']);
  const back = el('button', { type: 'button', class: 'drawer-back' }); back.innerHTML = ICON('back'); back.setAttribute('aria-label', '合上匣子 · 回到鱼缸'); back.title = '合上匣子（Esc）';
  shelfActions.append(pasteButton, stageButton);
  drawer.append(el('div', { class: 'drawer-head' }, [el('span', { class: 'drawer-symbol' }, ['潮', el('small', {}, ['COLLECT'])]), el('div', { class: 'drawer-heading' }, [el('div', { class: 'drawer-title-line' }, [shelfTitle, count]), el('span', { class: 'drawer-english' }, ['P O R T E R   /   拾 起 的 片 刻'])])]), shelfNote, rows, el('div', { class: 'drawer-foot' }, [shelfActions, allCopy]), back);
  root.append(el('main', { class: 'tide-root', 'data-mode': 'float' }, [scene, drawer]));
  const shell = root.querySelector<HTMLElement>('.tide-root')!;
  let selectedPondFish: ReturnType<typeof pond.focusNearest> | null = null;

  let snapshot: Snapshot = { ...bridge.MOCK_SNAPSHOT }; let selectedFish: string | null = null;
  let settings: Settings = { ...bridge.defaultSettings }; let environment: Environment = { weather: null, hint: null, updatedAt: '' };
  let mode: Mode = 'float'; let shelf: ShelvedFile[] = []; let hintSmall: number | null = null, noticeTimer = 0;
  // The native window is sized to match this number; the shell only carries it for
  // CSS so the painted box and the window stay the same size.
  let petScale = bridge.TANK_SCALE_DEFAULT;
  // The drawer resize echoes back through `tank-scale`; remember what we asked
  // for so that echo updates the window but not the persisted preference.
  let expectedEcho: number | null = null;
  const applyScale = (scale: number, resize: boolean): void => {
    const next = bridge.clampTankScale(scale);
    shell.style.setProperty('--tank-scale', String(next));
    shell.dataset['size'] = next >= 1 ? 'full' : 'pet';
    if (resize) {
      expectedEcho = next;
      void bridge.setTankScale(next).catch(e => { if (expectedEcho === next) expectedEcho = null; bridge.reportUiIssue('settings', e); });
    }
  };
  // The shelf drawer is authored for the full 646×553 layout, so it always runs full size.
  const syncScale = (resize: boolean): void => applyScale(mode === 'shelved' ? 1 : petScale, resize);
  syncScale(false);
  let selected = new Set<number>();
  const pond = new Pond(); const audio = new PondAudio();
  const ctx = canvas.getContext('2d', { alpha: true })!; if (!ctx) throw new Error('Canvas 2D 不可用');
  let raf = 0; let lastFrame = 0; let nightMix = 0;
  const reduced = () => settings.reducedMotion || matchMedia('(prefers-reduced-motion: reduce)').matches;
  const asleepHour = () => { const h = new Date().getHours(); return h >= 23 || h < 6; };
  const clock = () => new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false });

  const updateHeader = (): void => {
    const t = tide(snapshot);
    stateLine.textContent = `潮汐平稳 · ${clock()}`;
    description.textContent = [t.notice, selectedFish, hintSmall !== null ? `${hintSmall}s 没有挪动鼠标了。` : ''].filter(Boolean).join(' ');
    document.body.dataset['stress'] = t.stress;
  };
  const drawBackground = (t: number, w: number, h: number) => {
    skycoat(ctx, w, h, t, settings.weather ?? environment.weather ?? (nightMix > .6 ? 'night' : 'dusk'));
    ctx.save(); ctx.globalAlpha = .28;
    stonePainter(ctx, 625, 326, t); ctx.restore();
    ctx.save(); ctx.translate(203, 1007); frondPainter(ctx, 195, 500, t); ctx.restore();
    ctx.save(); ctx.translate(1004, 1036); frondPainter(ctx, 159, 329, t * .82 + 3); ctx.restore();
    if (environment.weather === 'rain' && !settings.weather) {
      ctx.strokeStyle = 'rgba(205,234,226,.19)'; ctx.lineWidth = 1.2;
      for (let i = 0; i < 20; i++) { const x = (i * 39 + t * 72) % 1090 + 35, y = 112 + (i * 56 + t * 164) % 720; ctx.beginPath(); ctx.moveTo(x,y); ctx.lineTo(x - 6,y + 22); ctx.stroke(); }
    }
  };
  const draw = (time: number) => {
    const w = canvas.width, h = canvas.height;
    ctx.clearRect(0, 0, w, h);
    drawBackground(time, w, h); pond.paint(ctx, w, h, settings.weather ?? ''); 
    for (const pellet of pond.pellets) { ctx.save(); ctx.fillStyle = '#d2a054'; ctx.beginPath(); ctx.arc(pellet.x * w, (pellet.y + (pellet.rest ? 0 : 0)) * h, 3.3, 0, 7); ctx.fill(); ctx.fillStyle = 'rgba(248,213,139,.65)'; ctx.beginPath(); ctx.arc(pellet.x*w - 1, pellet.y*h - 1, 1.3, 0, 7);ctx.fill(); ctx.restore(); }
    for (const ripple of pond.ripples) { ctx.save(); ctx.strokeStyle = `rgba(205,235,222,${Math.max(0, .46 * (1 - ripple.age / 1.8))})`; ctx.lineWidth = 1.6; ctx.beginPath(); ctx.ellipse(ripple.x*w,ripple.y*h,ripple.size*w*(1 - (1-ripple.age/1.8)**2),ripple.size*w*.25,0,0,Math.PI*2);ctx.stroke();ctx.restore(); }
    // Motes are tiny rotating light carriers, not a particle physics work queue.
    ctx.save();
    for (let i = 0; i < 16; i++) { const x = .20 + ((i * .173 + time * (.006 + (i % 4) * .001)) % .63), y = .24 + ((i * .237 - time * .009 + 1.8) % .56); const a = Math.sin(i * .3 + time * .6) * .5 + .5; ctx.fillStyle = `rgba(214,232,175,${a * .22})`; ctx.beginPath(); ctx.arc(x * w, y * h, 1.1 + i % 3 * .7, 0, 7); ctx.fill(); }
    ctx.restore();
    const glow = ctx.createLinearGradient(0, .78 * h, 0, h); glow.addColorStop(0, 'rgba(117,170,115,0)'); glow.addColorStop(1, 'rgba(115,179,122,.65)'); ctx.fillStyle = glow; ctx.fillRect(.09*w, .78*h, .84*w, .19*h);
  };
  const motion = (now: number) => {
    raf = 0; if (mode !== 'float' || document.hidden) return;
    const dt = lastFrame === 0 ? 0 : (now - lastFrame) / 1000; lastFrame = now;
    const hours = new Date().getHours() + new Date().getMinutes() / 60; nightMix = hours >= 23 || hours < 6 ? 1 : 0;
    pond.step(dt, tide(snapshot).stress, asleepHour(), reduced()); draw(now / 1000);
    if (!reduced() && dt > 0) raf = requestAnimationFrame(motion); else { lastFrame = 0; if (reduced()) motionTick = window.setInterval(() => draw(performance.now() / 1000), 500); }
  };
  let motionTick = 0; const startDraw = () => { cancelAnimationFrame(raf); window.clearInterval(motionTick); raf = 0; lastFrame = 0; if (mode === 'float' && !document.hidden) raf = requestAnimationFrame(motion); };
  const notify = (message: string) => { tip.textContent = message; tip.classList.add('show'); window.clearTimeout(noticeTimer); noticeTimer = window.setTimeout(() => tip.classList.remove('show'), 3900); };
  const nextFrame = () => { if (mode === 'float') startDraw(); };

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
      act.addEventListener('click', () => void (file.needsPermission ? bridge.copyText(`${file.name} (${fixed(file.size ?? -1)})`) : bridge.removeShelfFile(file.id).then(bridge.readShelf).then(setShelf).catch(e => notify(String(e)))));
      row.append(tick, box, text, act); rows.append(row);
    }
    pasteButton.disabled = shelf.length >= 24;
    stageButton.disabled = selected.size === 0; stageButton.innerHTML = `<span>存入副本</span><small>${selected.size || ''}</small>`; stageButton.title = '只复制所选普通文件，不移动、不上传、不覆盖。';
    allCopy.disabled = shelf.length === 0;
    shell.dataset['shelfCount'] = String(shelf.length);
  };
  const setShelf = (next: ShelvedFile[]) => { shelf = next; selected = new Set(shelf.filter(file => !file.needsPermission).map(file => file.id)); refreshShelf(); };
  const setMode = (next: Mode) => {
    mode = next; shell.dataset['mode'] = mode; scoopButton.setAttribute('aria-expanded', String(mode === 'shelved'));
    syncScale(true);
    if (mode === 'shelved') { cancelAnimationFrame(raf); raf = 0; window.clearInterval(motionTick); lastFrame = 0; }
    else nextFrame();
    if (mode === 'shelved') void bridge.readShelf().then(setShelf).catch(e => notify(String(e)));
  };
  const feed = () => { pond.feed(); void audio.tone('food'); nextFrame(); };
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
  weatherTag.addEventListener('click', () => { if (selectedPondFish) { selectedFish = `${selectedPondFish.name}  ·  ${selectedPondFish.latin}\n${selectedPondFish.blurb}`; notify(`${selectedPondFish.name}轻轻摆了摆尾。`); updateHeader(); return; } selectedFish = null; notify('把鼠标移到一条小鱼旁，轻点它的名字认识它。'); updateHeader(); });
  scene.addEventListener('pointermove', event => { if (mode !== 'float') return; const r = canvas.getBoundingClientRect(); const x = (event.clientX - r.left) / r.width, y = (event.clientY - r.top) / r.height; if (x < .073 || x > .945 || y < .194 || y > .875 || pond.pellets.length) { weatherTag.textContent = '抬头看水'; weatherTag.setAttribute('aria-label', '抬头看水'); selectedPondFish = null; return; } selectedPondFish = pond.focusNearest((x - .073) / .872, (y - .194) / .681); weatherTag.setAttribute('aria-label', `认识这条鱼：${selectedPondFish.name}`); weatherTag.dataset['tip'] = `认识这条鱼：${selectedPondFish.name}`; weatherTag.textContent = `${selectedPondFish.name} · ${selectedPondFish.latin}`; }, { passive: true });
  pasteButton.addEventListener('click', () => { pasteButton.disabled = true; pasteButton.classList.add('loading'); void bridge.pasteFiles('bulk').then(async result => { setShelf(await bridge.readShelf()); notify(result.skipped ? `拾取完成，跳过 ${result.skipped} 项` : result.shelf.length ? '已选择文件；存入副本需要你点一下。' : '剪贴板里还没有可用的文件引用。'); }).catch(e => { if (!bridge.isTauri()) notify('浏览器预览只展示示例文件。使用桌面版可以读取文件引用。'); else notify(String(e)); }).finally(() => { pasteButton.disabled = false; pasteButton.classList.remove('loading'); }); });
  stageButton.addEventListener('click', () => { const pendingStage = [...selected]; if (!pendingStage.length) return; stageButton.disabled = true; void (async () => { for (const id of pendingStage) { try { await bridge.stageFiles([id]); } catch (e) { notify(String(e)); } } setShelf(await bridge.readShelf()); await audio.tone('soft'); refreshShelf(); })(); });
  allCopy.addEventListener('click', () => void bridge.copyText(shelf.map(file => `${file.name} (${fixed(file.size ?? -1)})`).join('\n')).then(() => notify('已复制文件名称和大小，不含文件内容。')).catch(e => notify(String(e))));
  scene.addEventListener('pointerdown', event => { if (event.target !== canvas) return; const r = canvas.getBoundingClientRect(); const x = (event.clientX - r.left) / r.width, y = (event.clientY - r.top) / r.height; if (x < .073 || x > .945 || y < .194 || y > .875) return; pond.tap((x - .073) / .872, (y - .194) / .681); void audio.tone('ripple'); nextFrame(); });
  const keyHandle = (event: KeyboardEvent) => { if (event.metaKey || event.ctrlKey || event.altKey || event.target instanceof HTMLInputElement) return; if (event.key.toLowerCase() === 'f') feed(); else if (event.key.toLowerCase() === 'm') amp(); else if (event.key === 'Escape') setMode('float'); };
  window.addEventListener('keydown', keyHandle);
  const pointerIdle = (event: PointerEvent) => { hintSmall = Math.floor(event.detail); updateHeader(); };
  window.addEventListener('pointermove', pointerIdle, { passive: true });
  const tema = window.setInterval(() => { stateLine.textContent = `${tide(snapshot).notice.slice(0, 4)} · ${clock()}`; }, 20000);
  const unlisten: (() => void | Promise<void>)[] = [];
  unlisten.push(await bridge.onSnapshot(s => { snapshot = s; updateHeader(); nextFrame(); }), await bridge.onShelf(setShelf));
  unlisten.push(await bridge.onTankScale(scale => {
    if (expectedEcho !== null && Math.abs(scale - expectedEcho) < 1e-6) { expectedEcho = null; return; }
    petScale = bridge.clampTankScale(scale); syncScale(false);
  }));
  unlisten.push(await bridge.onProgress(progress => { notify(progress.state === 'ready' ? '已经复制到匣内暂存。' : progress.state === 'done' ? '副本已经安稳入匣。' : `这一份没有放好：${progress.state}`); }));
  window.addEventListener('lantern-mock-sample', () => { snapshot = { ...snapshot, cpuPercent: 72, memoryPercent: 58, revision: snapshot.revision + 1 }; updateHeader(); nextFrame(); });
  document.addEventListener('visibilitychange', nextFrame);
  if (bridge.isTauri()) { notify('鱼缸已经就位。'); void bridge.getSnapshot().then(s => { document.documentElement.dataset['nativeSnapshot'] = String(s.revision); }).catch(e => bridge.reportUiIssue('sample',e)); }
  window.addEventListener('beforeunload', () => { cancelAnimationFrame(raf); window.clearInterval(motionTick); window.clearInterval(tema); window.clearTimeout(noticeTimer); window.removeEventListener('keydown', keyHandle); window.removeEventListener('pointermove', pointerIdle); for (const stop of unlisten) void stop(); }, { once: true });
  try { snapshot = await bridge.getSnapshot(); environment = await bridge.getEnvironment(); settings = await bridge.readSettings(); bridge.reportUiIssue('boot', `mounted revision ${snapshot.revision}`); } catch (e) { bridge.reportUiIssue('boot', e); notify(`暂时未读到系统数据：${String(e)}`); }
  petScale = bridge.clampTankScale(settings.tankScale); syncScale(true);
  updateHeader(); nextFrame(); void bridge.sampleNow().catch(e => notify(String(e)));
  const currentLayerCheck = ++layerOperation;
  void bridge.currentLayer().then(state => { if (currentLayerCheck === layerOperation) showLayer(state); }).catch(() => { if (currentLayerCheck === layerOperation) showLayer({ effective: 'unknown', requested: true, detail: 'error' }); });
}

const tankCSS = `
.tide-root { position: relative; width: 646px; height: 553px; color: #f5edcf; font-family: "Bricolage Grotesque Variable", "Noto Serif SC Variable", sans-serif; isolation: isolate; --tank-scale: 1; transform: scale(var(--tank-scale)); transform-origin: 0 0; }
.tide-root button { appearance: none; border: 0; color: inherit; }
.aquarium { position: absolute; inset: 0; z-index: 0; pointer-events: none; }
.aquarium canvas { position: absolute; width: 100%; height: 100%; left: 0; top: 0; pointer-events: auto;
  clip-path: polygon(2.45% 20.6%, 6.1% 82%, 5.4% 85%, 6.5% 89%, 11.3% 89.65%, 28.6% 89.5%, 32.8% 90.15%, 56.4% 89.72%, 65.1% 90%, 86.4% 89.78%, 93.7% 88.8%, 97.6% 85.2%, 96.8% 82.2%, 96.25% 43.5%, 95.45% 36.8%, 87.3% 19.7%, 71.6% 8.2%, 58.7% 5.6%, 41.8% 5.85%, 28.1% 11.3%, 16% 19.2%, 9.3% 28%, 5.1% 38.4%, 3.35% 52.4%, 2.95% 67.5%);
}
.tank-top { position: absolute; top: 28px; left: 60px; right: 66px; display: flex; align-items: center; gap: 16px; }
.plate { display: flex; align-items: center; gap: 9px; padding: 2px 0; }
.monogram { display: grid; place-items: center; width: 28px; height: 28px; color: #263c34; background: #efd49c; border-radius: 50%; font: 500 16px "Noto Serif SC Variable"; box-shadow: 0 0 0 3px #efd49c1f; }
.brand-kicker { font-size: 7.5px; letter-spacing: 1.9px; display: block; color: #f6f1dfc7; padding-top: 2px; }
.brand-name { display: block; font-family: "Noto Serif SC Variable"; font-weight: 650; font-size: 16px; letter-spacing: 3px; line-height: 1.15; color: #fff3d1; }
.state-plate { display: flex; align-items: center; gap: 7px; font-size: 11px; letter-spacing: -.15px; color: #eff4dcca; }
.led { width: 5px; height: 5px; display: block; border-radius: 50%; background: #cee7a2; box-shadow: 0 0 0 3px #cce7a90a, 0 0 8px #cee7a24d; }
.drag-grip { display: grid; grid-template-columns: repeat(3, 3px); grid-template-rows: repeat(2, 3px); gap: 3px; padding: 10px; margin-left: auto; opacity: .73; background: transparent; }
.drag-grip i { width: 3px; height: 3px; border-radius: 50%; background: #f3e9cb; }
.drag-grip:hover { opacity: 1; }
.aquarium-caption { position: absolute; left: 125px; top: 177px; right: 112px; display: flex; align-items: center; gap: 9px; pointer-events: none; }
.caption-rule { display: none; }
.tide-line { font-family: "Noto Serif SC Variable"; font-size: 12.2px; letter-spacing: .8px; color: #f5edd4d6; margin: 0; text-shadow: 0 1px 3px #0c2926; line-height: 1.65; }
.weather-tag { position: absolute; left: 122px; top: 103px; display: flex; align-items: center; gap: 6px; background: transparent; pointer-events: auto; padding: 5px 8px; font: 10px "Bricolage Grotesque Variable"; letter-spacing: .5px; color: #f5edcfb8; opacity: .84; }
.weather-tag::before { content: ''; width: 7px; height: 7px; border: 1px solid #edc782; border-radius: 50%; box-shadow: 3px -3px 0 -2px #edc782; transform: rotate(-8deg); }
.weather-tag:hover { opacity: 1; }
.tank-rail { position: absolute; right: 43px; top: 168px; display: flex; flex-direction: column; align-items: center; gap: 3px; padding: 8px 6px; background: #102e2b58; border: 1px solid #bfd9b72b; border-radius: 25px; backdrop-filter: blur(11px); pointer-events: auto; box-shadow: 0 5px 24px #0019141c; }
.ivory-btn { appearance: none; width: 33px; height: 33px; padding: 7px; background: transparent; border-radius: 50%; display: grid; place-items: center; transition: background .16s, color .16s, transform .16s; }
.ivory-btn .icon { width: 19px; height: 19px; }
.ivory-btn:hover { background: #f0dd9d1c; color: #ffd497; transform: translateY(-1px); }
.ivory-btn.on { color: #ffe2a0; background: #e9bb6424; box-shadow: inset 0 0 0 1px #f1cd8047; }
.ivory-btn[aria-pressed='true'] svg { transform: rotate(-12deg); }
.feed-btn { color: #ffe3a4; background: #e5b65a14; }
.rail-gap { height: 0; width: 16px; border-top: 1px solid #f1dfb42f; margin: 3px 0; }
.scoop-btn { order: inherit; }
.tank-tip { position: absolute; left: 50%; top: 150px; translate: -50% 0; font-size: 11px; max-width: 356px; padding: 7px 14px; color: #233930; background: #f7e6bbed; border-radius: 16px; opacity: 0; transition: opacity .3s; pointer-events: none; z-index: 8; text-align: center; }
.tank-tip.show { opacity: 1; }
.fish-focus { position: absolute; left: 146px; bottom: 117px; font-size: 11px; }
.shelf-drawer { display: none; position: absolute; inset: 0; z-index: 2; background: #102c2b; border: 1px solid #d6bc834d; border-radius: 34px 34px 31px 35px; box-shadow: inset 0 1px 0 #f4ebc61f, inset 0 0 80px #09242880, 0 16px 50px #00161142; padding: 29px 34px 27px 38px; flex-direction: column; overflow: hidden; }
.tide-root[data-mode='shelved'] .shelf-drawer { display: flex; }
.shelf-drawer::before { content: ''; position: absolute; pointer-events: none; width: 280px; height: 280px; right: -165px; top: -170px; border: 1px solid #c9d9ad26; border-radius: 50%; box-shadow: 0 0 0 16px #bed6ac05, 0 0 0 32px #bed6ac05; }
.drawer-head { display: flex; align-items: center; gap: 14px; }
.drawer-symbol { display: grid; place-items: center; align-content: center; width: 53px; height: 55px; color: #eac982; background: #eecb8012; border-radius: 17px; font: 500 22px "Noto Serif SC Variable"; border: 1px solid #dfbd7e35; }
.drawer-symbol small { margin-top: 3px; font: 5px sans-serif; letter-spacing: .8px; }
.drawer-title-line { display: flex; align-items: center; gap: 11px; }
.drawer-title { font-family: "Noto Serif SC Variable"; font-size: 22px; touch-action: manipulation; color: #f7ebcc; font-weight: 540; letter-spacing: 3px; }
.drawer-count { font: 9px "Bricolage Grotesque Variable"; color: #e8c684; padding: 3px 7px; border: 1px solid #efd39829; border-radius: 14px; letter-spacing: 1px; }
.drawer-english { display: block; font: 8px "Bricolage Grotesque Variable"; color: #d0ceb18b; margin-top: 4px; letter-spacing: .45px; }
.drawer-back { position: absolute; right: 25px; top: 29px; background: #e8d9a40d !important; border: 1px solid #e9dbb928 !important; border-radius: 50%; width: 31px; height: 31px; display: grid; place-items: center; padding: 8px; }
.drawer-back:hover { background: #efda9a29 !important; }
.shelf-note { margin: 20px 0 11px; font: 11px/1.7 "Noto Serif SC Variable"; letter-spacing: .3px; color: #d6dec19e; padding-left: 11px; border-left: 1px solid #efc57d6b; }
.shelf-rows { display: flex; flex-direction: column; gap: 5px; list-style: none; padding: 0; margin: 0 0 12px; overflow: auto; scrollbar-width: thin; scrollbar-color: #b5bf9c54 transparent; flex: 1; min-height: 80px; }
.shelf-row { display: flex; align-items: center; gap: 10px; border: 1px solid #c0d5b613; background: #c5daad08; padding: 10px 12px; border-radius: 13px; min-height: 51px; }
.shelf-row:hover { background: #d7e5b70d; }
.shelf-row input[type='checkbox'] { appearance: none; width: 15px; height: 15px; margin: 0 2px 0 0; border: 1px solid #c4cbb17e; border-radius: 4px; flex-shrink: 0; display: grid; place-items: center; }
.shelf-row input[type='checkbox']:checked { background: #e9c47d; border-color: #e9c47d; }
.shelf-row input[type='checkbox']:checked::before { content: ''; width: 7px; height: 3.5px; border-left: 1.4px solid #243826; border-bottom: 1.4px solid #243826; transform: translateY(-1px) rotate(-45deg); }
.file-glyph { color: #dfc58d; width: 22px; height: 22px; flex-shrink: 0; display: grid; place-items: center; }
.file-glyph .icon { width: 20px; height: 20px; }
.file-text { flex: 1; overflow: hidden; display: flex; flex-direction: column; gap: 3px; }
.file-text strong { white-space: nowrap; text-overflow: ellipsis; overflow: hidden; font-weight: 450; color: #e9e7cb; font-size: 12px; }
.file-text > span { font-size: 9px; color: #d2d2af82; letter-spacing: .45px; }
.copy-file, .remove-file { width: 27px; height: 27px; display: grid; place-items: center; padding: 5px !important; border-radius: 9px; color: #dcc69bb8; background: transparent !important; }
.copy-file:hover, .remove-file:hover { color: #ffdd99; background: #e6ce981b !important; }
.shelf-empty { display: flex; flex-direction: column; justify-content: center; align-items: center; row-gap: 7px; height: 100%; min-height: 160px; text-align: center; color: #b9c9ac99; }
.shelf-empty .empty-glyph { width: 41px; height: 41px; display: grid; place-items: center; border: 1px solid #d6c28b40; background: #d2bd7c09; border-radius: 50%; font: 30px serif; color: #d8c293a1; }
.shelf-empty p { margin: 0; font: 18px "Noto Serif SC Variable"; color: #dce4c8b8; letter-spacing: 1px; }
.shelf-empty > span:last-child { font-size: 10px; line-height: 1.85; letter-spacing: .15px; }
.drawer-foot { display: flex; align-items: center; gap: 18px; }
.shelf-actions { display: flex; gap: 7px; align-items: center; }
.ink-btn { background: transparent !important; color: #f0dca6; border: 1px solid #efcf844a !important; padding: 9px 12px; border-radius: 9px; font: 11px "Noto Serif SC Variable"; letter-spacing: .6px; }
.ink-btn:hover { background: #e5bf6d23 !important; border-color: #efd18d86 !important; }
.ink-btn.solidify-btn { background: #e8bf79 !important; color: #243d35; border-color: #e8bf79 !important; padding: 9px 16px; display: flex; gap: 8px; align-items: center; }
.ink-btn.solidify-btn small { font-size: 9px; opacity: .62; }
.quiet-text-btn { background: none; border: none; color: #d8d4b48e; font-size: 10px; padding: 8px 1px; border-bottom: 1px solid #d8d4b42c; margin-left: auto; }
.quiet-text-btn:hover { color: #f0dca6; }
.ts-cover { background: #102c2b54; border: 0; width: 31px; height: 31px; }
.tide-root[data-size='pet'] .state-plate,
.tide-root[data-size='pet'] .plate,
.tide-root[data-size='pet'] .aquarium-caption,
.tide-root[data-size='pet'] .weather-tag { opacity: 0; transition: opacity .18s; }
.tide-root[data-size='pet']:hover .state-plate,
.tide-root[data-size='pet']:hover .plate,
.tide-root[data-size='pet']:hover .aquarium-caption,
.tide-root[data-size='pet']:hover .weather-tag { opacity: 1; }
.tide-root[data-size='pet'] .state-plate { font-size: calc(11px / var(--tank-scale)); letter-spacing: 0; }
.tide-root[data-size='pet'] .led { width: calc(5px / var(--tank-scale)); height: calc(5px / var(--tank-scale)); }
.tide-root[data-size='pet'] .monogram { width: calc(28px / var(--tank-scale)); height: calc(28px / var(--tank-scale)); font-size: calc(16px / var(--tank-scale)); }
.tide-root[data-size='pet'] .brand-kicker { font-size: calc(7.5px / var(--tank-scale)); letter-spacing: calc(1.9px / var(--tank-scale)); }
.tide-root[data-size='pet'] .brand-name { font-size: calc(16px / var(--tank-scale)); letter-spacing: calc(3px / var(--tank-scale)); }
.tide-root[data-size='pet'] .tide-line { font-size: calc(12.2px / var(--tank-scale)); letter-spacing: 0; }
.tide-root[data-size='pet'] .aquarium-caption { right: 140px; }
.tide-root[data-size='pet'] .weather-tag { font-size: calc(10px / var(--tank-scale)); padding: calc(5px / var(--tank-scale)) calc(8px / var(--tank-scale)); }
.tide-root[data-size='pet'] .drag-grip { transform: scale(calc(1 / var(--tank-scale))); transform-origin: top right; }
.tide-root[data-size='pet'] .tank-rail { top: auto; bottom: 70px; padding: calc(5px / var(--tank-scale)) calc(4px / var(--tank-scale)); gap: calc(2px / var(--tank-scale)); border-radius: calc(25px / var(--tank-scale)); }
.tide-root[data-size='pet'] .ivory-btn { width: calc(24px / var(--tank-scale)); height: calc(24px / var(--tank-scale)); padding: calc(4px / var(--tank-scale)); }
.tide-root[data-size='pet'] .ivory-btn .icon { width: calc(15px / var(--tank-scale)); height: calc(15px / var(--tank-scale)); }
.tide-root[data-size='pet'] .rail-gap { width: calc(14px / var(--tank-scale)); margin: calc(2px / var(--tank-scale)) 0; }
.tide-root[data-size='pet'] .tank-tip { font-size: calc(11px / var(--tank-scale)); max-width: calc(280px / var(--tank-scale)); padding: calc(7px / var(--tank-scale)) calc(14px / var(--tank-scale)); border-radius: calc(16px / var(--tank-scale)); }
@media (prefers-reduced-motion: reduce) { .ivory-btn, .tank-tip { transition: none; } }
`;
