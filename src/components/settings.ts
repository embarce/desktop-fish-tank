import { clampResidentSelection, MAX_MIXED_SPECIES, residentRoster, SPECIES_GROUPS, type ClipboardEntry, type ClipboardState, type ConchFailure, type ConchStatus, type KoiState, type LocationSource, type MemoryRelief, type MetricPoint, type ResidentSelection, type ResidentSpecies, type Settings, type Snapshot, type WeatherPlace, type WeatherState } from '../app/domain/model';
import { LOCATION_LABELS, precisePlace, requestPreciseLocation } from '../app/domain/location';
import { WEATHER_LABELS } from '../app/domain/weather';
import * as bridge from '../app/domain/bridge';
import { describeResidentSelection, SPECIES_LABELS, creatureDesign, creaturePix } from '../app/theme/art';
import { emblemSvg } from '../app/theme/logo';
import { el, ICON } from '../app/lib/dom';
import { clipTime, describeRelief, formatBytes, percentText, sparklinePath } from '../app/domain/status';
import { KOI_STAGE_LABELS, koiCountdownText, koiQualified, koiStage, type KoiStage } from '../app/domain/ascension';
import { formatDuration, localDay, type CompanionState } from '../app/domain/companion';
import { knownReadings, THERMAL_LABELS } from '../app/domain/habitat';
import { getSystemLanguages, localeLabel, onLocaleChange, resolveLocale, setLanguagePreference, t } from '../app/i18n';

const copy = {
  sound: ['细小的水声', '喂食时的一粒气泡，和一点轻轻的水流。', '仅在开启后播放，默认静音。'],
  reducedMotion: ['减少动态', '鱼群、水波与切换界面保持安静。', '使用较少动画，仍可手动喂食和触摸。'],
  contextHint: ['知道我在认真工作', '只借用前台应用类别，不读取窗口标题。', '常驻感知为后续功能；不会默认开启。'],
  keepAwake: ['让屏幕多亮一会儿', '赏鱼时暂缓显示器休眠。', '不会修改你的系统节能设置。'],
  autoStart: ['开机时想起这片水', '登录后在桌面右下角留一盏窗。', '由系统的登录项目管理。'],
  wear: ['窗外穿过的天气', '下雨或有风的时候，水面也换一种呼吸。', '仅作用于视觉，不同步系统位置。'],
} as const;

type SettingsSection = 'daily' | 'tank' | 'weather' | 'conch' | 'system' | 'data';

const SVG_NS = 'http://www.w3.org/2000/svg';

/** Crisp 2× sprites for the species picker (no smoothing). One canvas per species so a long
 *  mixed selection wraps onto the next line instead of pushing the settings body sideways. */
function spriteRow(kinds: readonly ResidentSpecies[], scale = 2, frame = 2, koiVariant?: KoiStage): HTMLElement {
  const row = el('span', { class: 'art-row', 'aria-hidden': 'true' });
  for (const kind of kinds) {
    const pix = creaturePix(kind, frame, kind === 'koi' ? koiVariant : undefined);
    const canvas = document.createElement('canvas');
    canvas.width = pix.w * scale; canvas.height = pix.h * scale;
    canvas.setAttribute('aria-hidden', 'true');
    const ctx = canvas.getContext('2d')!;
    ctx.imageSmoothingEnabled = false;
    const tmp = document.createElement('canvas'); tmp.width = pix.w; tmp.height = pix.h;
    const tctx = tmp.getContext('2d')!;
    const image = tctx.createImageData(pix.w, pix.h); image.data.set(pix.data); tctx.putImageData(image, 0, 0);
    ctx.drawImage(tmp, 0, 0, pix.w * scale, pix.h * scale);
    row.append(canvas);
  }
  return row;
}

export async function mountSettings(root: HTMLElement): Promise<void> {
  document.documentElement.dataset['view'] = 'settings';
  root.innerHTML = '<style>' + css + '</style>';
  let settings = await bridge.readSettings();
  let koi: KoiState = await bridge.koiState().catch(() => ({ seconds: 0, unlocked: false }));
  document.documentElement.dataset['residents'] = settings.tankResidents.mode;
  document.documentElement.dataset['species'] = settings.tankResidents.species.join(',');
  const env = await bridge.getEnvironment();
  const saveState = el('span', { class: 'save-state', role: 'status' }, ['偏好只保存在这台电脑。']);
  const titlebar = el('header', { class: 'set-titlebar' });
  const mark = el('span', { class: 'set-mark', 'aria-hidden': 'true' }); mark.innerHTML = emblemSvg(48);
  titlebar.append(el('div', { class: 'set-lockup' }, [mark, el('div', {}, [el('span', { class: 'eyebrow' }, ['LANTERN TIDE  /  TIDE SETTINGS']), el('strong', {}, ['日常与设置'])])]), el('span', { class: 'set-header-note' }, ['本机设置 · 即时生效']));
  const close = el('button', { class: 'set-x', type: 'button', 'aria-label': '保存在本次变更并关闭设置' }); close.innerHTML = ICON('close'); close.title = '关闭设置'; close.addEventListener('click', () => void bridge.windowAction('close')); titlebar.append(close);
  const nav = el('aside', { class: 'set-nav', 'aria-label': '设置分区' });
  const content = el('div', { class: 'set-body' });
  const commit = (change?: () => void) => { change?.(); saveState.textContent = '已记下，下一次打开时仍在这里。'; void bridge.saveSettings(settings); };
  const sectionSpecs: readonly { id: SettingsSection; label: string; caption: string }[] = [
    { id: 'daily', label: '日常', caption: '声音 · 界面' },
    { id: 'tank', label: '缸里', caption: '居民 · 陪伴' },
    { id: 'weather', label: '天气', caption: '窗外' },
    { id: 'conch', label: '海螺', caption: '连接与模型' },
    { id: 'system', label: '系统', caption: '读数与历史' },
    { id: 'data', label: '数据', caption: '剪贴板 · 本机' },
  ];
  let activeSection: SettingsSection = 'daily';
  const navButtons = new Map<SettingsSection, HTMLButtonElement>();
  const sectionNodes = new Map<SettingsSection, HTMLElement[]>();
  const selectSection = (id: SettingsSection): void => {
    activeSection = id;
    for (const [key, nodes] of sectionNodes) for (const node of nodes) node.hidden = key !== id;
    for (const [key, button] of navButtons) button.setAttribute('aria-current', key === id ? 'page' : 'false');
    content.scrollTop = 0;
  };
  for (const spec of sectionSpecs) {
    const button = el('button', { type: 'button', class: 'set-nav-btn', 'aria-current': 'false' }, [
      el('strong', {}, [spec.label]), el('small', {}, [spec.caption]),
    ]);
    button.addEventListener('click', () => selectSection(spec.id));
    navButtons.set(spec.id, button); nav.append(button);
  }
  const addSection = (id: SettingsSection, node: HTMLElement): void => {
    node.dataset['settingsSection'] = id;
    const nodes = sectionNodes.get(id) ?? [];
    nodes.push(node); sectionNodes.set(id, nodes);
    content.append(node);
    selectSection(activeSection);
  };
  const switchFor = (label: string, key: keyof Settings, subtitle: string) => {
    const input = el('input', { type: 'checkbox', role: 'switch', checked: settings[key] === true, 'aria-label': label });
    input.addEventListener('change', () => commit(() => { Object.assign(settings, { [key]: input.checked }); }));
    return el('div', { class: 'set-line' }, [el('div', {}, [el('span', { class: 'set-label' }, [label]), el('small', {}, [subtitle])]), el('label', { class: 'switch' }, [input, el('span')])]);
  };
  const rowGroup = el('div', { class: 'set-card' });
  rowGroup.append(switchFor(copy.sound[0], 'sound', copy.sound[1]));
  const mixerShortcut = el('button', { type: 'button', class: 'set-btn ghost mixer-shortcut-btn' }, ['在鱼缸中调音 (Shift M)']);
  mixerShortcut.addEventListener('click', () => void bridge.openTankMixer().catch(e => { saveState.textContent = String(e); }));
  rowGroup.append(
    switchFor('显示鱼缸里的水', 'showWater', '青蓝水体、阶梯光束、水面波纹与气泡；关闭时保持全透明壁纸效果。'),
    switchFor('显示鱼缸时间', 'showClock', '在鱼缸上缘的时钟与状态栏显示实时时间；也可在鱼缸右键菜单里随时切换。'),
    switchFor('夜灯', 'nightLamp', '21:00 自动亮起，06:00 前熄灭；夜里鱼醒着陪你。'),
    (() => {
      const select = el('select', { class: 'set-select', 'aria-label': '互动强度' }, [
        el('option', { value: 'quiet' }, ['安静']),
        el('option', { value: 'standard' }, ['标准']),
        el('option', { value: 'active' }, ['活跃']),
      ]);
      select.value = settings.interactionIntensity;
      select.addEventListener('change', () => commit(() => { settings.interactionIntensity = select.value as Settings['interactionIntensity']; }));
      return el('div', { class: 'set-line' }, [
        el('div', {}, [el('span', { class: 'set-label' }, ['互动强度']), el('small', {}, ['「安静」只保留抬头看与夜灯；「标准」是默认；「活跃」更愿意靠近光标。'])]),
        select,
      ]);
    })(),
    switchFor('默契行为', 'rapportBehavior', '只在本地记一个 0–100 的亲近值（每日最多 +3、不衰减、不显示进度）；让胆大的鱼更愿意靠近、主动探看、重逢与招呼更亲近。'),
    switchFor(copy.reducedMotion[0], 'reducedMotion', copy.reducedMotion[1]),
    el('div', { class: 'set-line set-inline-action' }, [
      el('div', {}, [el('span', { class: 'set-label' }, ['潮声混音']), el('small', {}, ['五轨滑块、预设、暖噪材质与交互轻响移到鱼缸窗口；按 Shift M 或从引潮台打开。'])]),
      mixerShortcut,
    ]),
  );
  addSection('daily', el('section', { class: 'set-section' }, [el('div', { class: 'set-kicker' }, [el('span', {}, ['水声与动作']), el('span', { class: 'kicker-count' }, ['AQUARIUM'])]), rowGroup]));
  // ---- Interface: what stays out of the way in the tank window ----
  const interfaceCard = el('div', { class: 'set-card' });
  const fishWhisperRow = switchFor('鱼鱼的内心戏', 'fishWhisper', '每天最多一次，在你安静下来时让一条小鱼说一句。关闭后完全安静。');
  const fishModelRow = switchFor('允许海螺模型润色', 'fishWhisperModel', '仅发送粗粒度聚合档位：天气类别、忙碌档位、专注档位和开缸时长档位；不发送剪贴板、文件名、路径、窗口名、进程名或聊天内容。未配置海螺或失败时自动使用本地句子。');
  const fishWhisperInput = fishWhisperRow.querySelector<HTMLInputElement>('input')!;
  const fishModelInput = fishModelRow.querySelector<HTMLInputElement>('input')!;
  const syncFishModel = (): void => { fishModelInput.disabled = !settings.fishWhisper; };
  fishWhisperInput.addEventListener('change', syncFishModel);
  syncFishModel();
  const languageRow = el('div', { class: 'set-line language-row' });
  const languageCopy = el('div', {});
  const languageTitle = el('span', { class: 'set-label' });
  const languageStatus = el('small', {});
  const languageChoices = el('div', { class: 'size-choices language-choices', role: 'radiogroup' });
  const languageInputs: { value: 'system' | 'zh-CN' | 'en'; input: HTMLInputElement; text: HTMLSpanElement }[] = [];
  for (const value of ['system', 'zh-CN', 'en'] as const) {
    const input = el('input', { type: 'radio', name: 'ui-language', value });
    const text = el('span', {});
    input.addEventListener('change', () => {
      if (!input.checked) return;
      settings = { ...settings, language: value };
      setLanguagePreference(value);
      commit();
    });
    languageInputs.push({ value, input, text });
    languageChoices.append(el('label', { class: 'size-choice' }, [input, text]));
  }
  const refreshLanguageRow = (): void => {
    languageTitle.textContent = t('language.title');
    languageChoices.setAttribute('aria-label', t('language.title'));
    const system = resolveLocale('system', getSystemLanguages());
    const using = resolveLocale(settings.language, getSystemLanguages());
    languageStatus.textContent = `${t('language.systemCurrent', { system: localeLabel(system) })} · ${t('language.using', { using: localeLabel(using) })}`;
    for (const item of languageInputs) {
      item.input.checked = settings.language === item.value;
      item.input.setAttribute('aria-label', item.value === 'system' ? t('language.system') : item.value === 'zh-CN' ? t('language.zh') : t('language.en'));
      item.text.textContent = item.value === 'system' ? t('language.system') : item.value === 'zh-CN' ? t('language.zh') : t('language.en');
    }
  };
  languageRow.append(languageCopy, languageChoices);
  languageCopy.append(languageTitle, languageStatus);
  refreshLanguageRow();
  onLocaleChange(refreshLanguageRow);
  interfaceCard.append(
    languageRow,
    switchFor('收起右侧照料竖栏', 'railCollapsed', '鱼缸右侧的喂食与设置按钮先收起来。'),
    switchFor('隐藏右上角工具栏', 'topBarHidden', '右上角按钮和拖拽点先收起；点右上角眼睛或移到附近即可显示。'),
    switchFor('随系统状态变化', 'hardwareMapping', '关闭后鱼缸恢复平静；真实读数仍然保留在下方系统状态里。'),
    switchFor('剪贴板快捷处理', 'clipboardQuick', '开启后，复制文字时海螺会轻轻亮起，并弹出小气泡问要不要问问神奇海螺；只有点击后才会发给海螺。'),
    switchFor('文字浮游生物', 'typingCompanion', '不需要系统权限；每累计复制 5 次文字，水面落下一粒，按复制节奏疏密变化。复用剪贴板监听，只在内存里计数，不额外读取或保存内容、不联网。'),
    fishWhisperRow,
    fishModelRow,
  );
  addSection('daily', el('section', { class: 'set-section' }, [el('div', { class: 'set-kicker' }, [el('span', {}, ['界面']), el('span', { class: 'kicker-count' }, ['INTERFACE'])]), interfaceCard]));
  // ---- Companion: how long the tank has been open, and on how many days ----
  const companionLine = el('p', { class: 'companion-line', role: 'status' }, ['正在读取陪伴记录……']);
  addSection('tank', el('section', { class: 'set-section' }, [el('div', { class: 'set-kicker' }, [el('span', {}, ['陪伴']), el('span', { class: 'kicker-count' }, ['COMPANION'])]), el('div', { class: 'set-card' }, [companionLine, el('p', { class: 'micro' }, ['只统计鱼缸开着、看得见水面的时候。'])])]));
  void bridge.companionState().then((state: CompanionState) => {
    const first = new Date(state.firstLaunchAt);
    const span = (seconds: number): string => seconds < 60 ? '不足 1 分钟' : ` ${formatDuration(seconds)}`;
    companionLine.textContent = `初次相遇 ${Number.isNaN(first.getTime()) ? '—' : localDay(first)} · 陪伴 ${state.openDays} 天 · 累计运行${span(state.runSeconds)} · 今日${span(state.todaySeconds)}`;
  }).catch(() => { companionLine.textContent = '暂时读不到陪伴记录。'; });
  // ---- Residents: one resident or a school (single species or mixed); the guardian dragon 阿曜 is an optional species ----
  const residentsCard = el('div', { class: 'residents-card' });
  const modeInputs: HTMLInputElement[] = [];
  const modeChoices = el('div', { class: 'size-choices', role: 'radiogroup', 'aria-label': '养几条' });
  for (const [mode, label] of [['single', '单条'], ['school', '多条']] as const) {
    const input = el('input', { type: 'radio', name: 'resident-mode', value: mode, 'aria-label': label });
    input.checked = settings.tankResidents.mode === mode;
    input.addEventListener('change', () => {
      if (!input.checked) return;
      const cur = settings.tankResidents;
      applyResidentSelection({ mode, species: mode === 'single' ? [cur.species[0] ?? 'clown'] : cur.species });
    });
    modeInputs.push(input);
    modeChoices.append(el('label', { class: 'size-choice' }, [input, el('span', {}, [label])]));
  }
  const previewArt = el('span', { class: 'preview-art', 'aria-hidden': 'true' });
  const previewTitle = el('strong', { class: 'preview-title' });
  const previewNote = el('small', { class: 'preview-note' });
  residentsCard.append(
    el('div', { class: 'resident-mode-row' }, [
      el('div', {}, [el('span', { class: 'set-label' }, ['养几条']), el('small', {}, [`单条只留一位居民；多条可以只养一种，也可以混养（最多 ${MAX_MIXED_SPECIES} 种，含守护龙；龙鲤不占名额）。`])]),
      modeChoices,
    ]),
  );
  const speciesChips: { kind: ResidentSpecies; input: HTMLInputElement }[] = [];
  const koiNote = el('p', { class: 'species-note' }), dragonNote = el('p', { class: 'species-note' });
  for (const group of SPECIES_GROUPS) {
    const chips = el('div', { class: 'species-chips' });
    for (const kind of group.species) {
      const design = creatureDesign(kind);
      const label = SPECIES_LABELS[kind];
      const input = el('input', { type: 'radio', name: 'resident-species', value: kind, 'aria-label': `${label} · ${design.name}` });
      input.addEventListener('change', () => {
        const cur = settings.tankResidents;
        if (cur.mode === 'single') {
          if (input.checked) applyResidentSelection({ mode: 'single', species: [kind] });
          return;
        }
        if (input.checked) {
          if (!cur.species.includes(kind) && kind !== 'koi' && cur.species.filter(k => k !== 'koi').length >= MAX_MIXED_SPECIES) {
            input.checked = false;
            previewNote.textContent = `最多混养 ${MAX_MIXED_SPECIES} 种；先取消一种再添加。`;
            return;
          }
          applyResidentSelection({ mode: 'school', species: [...cur.species, kind] });
        } else {
          if (cur.species.length <= 1) {
            input.checked = true;
            previewNote.textContent = '至少留一种居民在缸里。';
            return;
          }
          applyResidentSelection({ mode: 'school', species: cur.species.filter(k => k !== kind) });
        }
      });
      speciesChips.push({ kind, input });
      chips.append(el('label', { class: 'species-chip' }, [
        input,
        el('span', { class: 'chip-art', 'aria-hidden': 'true' }, [spriteRow([kind], 2, 2)]),
        el('span', { class: 'chip-copy' }, [el('strong', {}, [label]), el('small', {}, [design.name])]),
      ]));
    }
    const groupNode = el('div', { class: 'species-group', role: 'group', 'aria-label': group.label }, [
      el('span', { class: 'species-group-label' }, [group.label, el('em', {}, [group.caption])]),
      chips,
    ]);
    if (group.category === 'koi') groupNode.append(koiNote);
    if (group.category === 'dragon') groupNode.append(dragonNote);
    residentsCard.append(groupNode);
  }
  residentsCard.append(el('div', { class: 'resident-preview', role: 'status' }, [previewArt, el('div', { class: 'resident-preview-copy' }, [previewTitle, previewNote])]));
  const replayButton = el('button', { type: 'button', class: 'set-btn koi-replay-btn' }, ['准备鱼跃龙门']);
  const replayLine = el('p', { class: 'koi-replay-line', role: 'status' }, ['']);
  const replayRow = el('div', { class: 'koi-replay-row', hidden: true }, [
    el('div', { class: 'koi-replay-copy' }, [el('span', { class: 'set-label' }, ['重温鱼跃龙门']), replayLine]),
    replayButton,
  ]);
  residentsCard.append(replayRow);
  const syncResidentPicker = (): void => {
    const sel = settings.tankResidents;
    const unlocked = koi.unlocked;
    replayRow.hidden = !unlocked;
    replayButton.disabled = !unlocked;
    if (unlocked && !replayLine.textContent) replayLine.textContent = '首次跃门已永久解锁，不必重新养满 1 小时；也可以继续养龙鲤，成长进度和 60 分钟自动够格都保留。';
    for (const input of modeInputs) input.checked = input.value === sel.mode;
    for (const { kind, input } of speciesChips) {
      input.type = sel.mode === 'single' ? 'radio' : 'checkbox';
      input.name = sel.mode === 'single' ? 'resident-single' : 'resident-school';
      input.checked = sel.species.includes(kind);
      input.disabled = kind === 'dragon' && !unlocked;
    }
    document.documentElement.dataset['residents'] = sel.mode;
    document.documentElement.dataset['species'] = sel.species.join(',');
    previewArt.replaceChildren(spriteRow(sel.species, 2, 2, koiStage(koi.seconds)));
    previewTitle.textContent = describeResidentSelection(sel, unlocked);
    const roster = residentRoster(sel, unlocked);
    const dragonOnly = sel.species.length === 1 && sel.species[0] === 'dragon';
    previewNote.textContent = sel.mode === 'single'
      ? dragonOnly
        ? '只养守护龙「阿曜」一位，它会独自在缸里巡游、等开饭；也可以改选其它物种。'
        : '只养这一位居民，它会独自在缸里巡游、等开饭；想请龙可以改选守护龙。'
      : dragonOnly
        ? '只养守护龙「阿曜」一位（龙只有一位）；继续勾选其它物种就会变成混养。'
        : sel.species.length === 1
          ? `单鱼种 · ${roster.length} 条同种小伙伴；继续勾选其它物种就会变成混合鱼种。`
          : `混合鱼种 · 已选 ${sel.species.length} 种，共 ${roster.length} 条；最多混养 ${MAX_MIXED_SPECIES} 种（含守护龙；龙鲤不占名额）。`;
    koiNote.textContent = sel.species.includes('koi')
      ? `${KOI_STAGE_LABELS[koiStage(koi.seconds)]}，${koiCountdownText(koi.seconds)}。开着鱼缸才算时间。`
      : '龙种鲤鱼：开着鱼缸陪它满 1 小时，它就能跃过龙门，化作守护龙。';
    dragonNote.textContent = unlocked ? '已解锁，最多养一位。'
      : sel.species.includes('koi')
        ? (koiQualified(koi.seconds) ? '未解锁：龙鲤已经可以跃龙门了，跃过去就解锁。' : `未解锁：龙鲤${koiCountdownText(koi.seconds)}，跃过去就解锁。`)
        : '未解锁：养一条龙鲤，开着鱼缸满 1 小时解锁。';
  };
  replayButton.addEventListener('click', () => {
    if (!koi.unlocked) return;
    const current = settings.tankResidents;
    const prepared: ResidentSelection = current.mode === 'single'
      ? { mode: 'single', species: ['koi'] }
      : { mode: 'school', species: [...current.species.filter(kind => kind !== 'dragon' && kind !== 'koi'), 'koi'] };
    settings = { ...settings, tankResidents: clampResidentSelection(prepared) };
    syncResidentPicker();
    replayButton.disabled = true;
    replayLine.textContent = '正在准备鱼跃龙门……';
    void bridge.saveSettings(settings)
      .then(() => bridge.prepareKoiLeap())
      .then(() => {
        replayLine.textContent = '已准备好。回到鱼缸，点击时钟上的「鱼跃龙门」迎门。';
        saveState.textContent = '龙鲤已就位，龙门准备就绪。';
      })
      .catch(e => { replayLine.textContent = `没能准备迎门：${String(e)}`; })
      .finally(() => { replayButton.disabled = false; });
  });
  const applyResidentSelection = (next: ResidentSelection): void => {
    settings = { ...settings, tankResidents: clampResidentSelection(next) };
    syncResidentPicker();
    commit();
  };
  syncResidentPicker();
  addSection('tank', el('section', { class: 'set-section species-section' }, [
    el('div', { class: 'set-kicker' }, [el('span', {}, ['缸里的居民']), el('span', { class: 'kicker-count' }, ['RESIDENTS'])]),
    residentsCard,
    el('div', { class: 'species-manage-row' }, [
      el('p', { class: 'micro' }, ['成长、分支、成就与自创物种在独立的「物种志」里管理；这里只选择当前鱼缸的居民。']),
      (() => { const manage = el('button', { type: 'button', class: 'set-btn species-manage-btn' }, ['打开物种志']); manage.addEventListener('click', () => void bridge.openSpeciesWindow().catch(e => { saveState.textContent = String(e); })); return manage; })(),
    ]),
    el('p', { class: 'micro' }, ['单条与多条会立刻重建缸里的居民，喂食、点水和夜间作息照常。守护龙「阿曜」要先靠龙鲤跃龙门解锁；龙鲤不占混养名额。']),
  ]));
  const city = el('input', { class: 'city-input', name: 'city', type: 'text', maxlength: 48, autocomplete: 'off', placeholder: '全球城市，如 Hangzhou / 杭州 / Tokyo', value: settings.forecastCity, 'aria-label': '天气查询城市' });
  const button = el('button', { type: 'submit', class: 'forecast-button' }, ['看看窗外']);
  const result = el('p', { class: 'forecast-result', role: 'status' }, [env.hint ?? '尚未查询天气。']);
  const currentLine = el('p', { class: 'forecast-current' }, [env.hint ? `现在看的是：${env.hint}` : '还没有地点。从下面三种方式里选一个：']);
  const candidates = el('div', { class: 'forecast-candidates' });
  const describeKind = (kind: string): string => WEATHER_LABELS[kind as keyof typeof WEATHER_LABELS] ?? '未知';
  const describePlace = (place: WeatherPlace): string => place.admin1.includes('°') ? `${place.name}（${place.admin1}）` : place.name;
  const errorText = (e: unknown): string => (e instanceof Error ? e.message : String(e));
  const sourceLabel = (): string => LOCATION_LABELS[settings.locationSource] ?? LOCATION_LABELS.ip;
  const stateHead = (state: WeatherState): string => {
    const placeLabel = state.place ? describePlace(state.place) : '';
    const temp = state.temperatureC != null ? ` · ${Math.round(state.temperatureC)}°C` : '';
    return `${placeLabel}${temp} · ${describeKind(state.kind)}`;
  };
  const applyPickedState = (state: WeatherState, source: LocationSource): void => {
    const head = stateHead(state);
    settings = { ...settings, weather: state.kind === 'unknown' ? null : state.kind, locationSource: source };
    void bridge.saveSettings(settings);
    currentLine.textContent = `现在看的是：${head}（${LOCATION_LABELS[source]}）`;
    const unknownNote = state.kind === 'unknown' ? '（天气未知，水面保持平静）' : ' · 水面的天气已经换了。';
    result.textContent = `${head}${unknownNote}`;
  };
  // Fill the current-place line from the cached reading (no network on open).
  void bridge.weatherState().then(state => {
    if (!state.place) return;
    currentLine.textContent = `现在看的是：${stateHead(state)}（${sourceLabel()}）`;
  }).catch(() => {});
  const pickPlace = (place: WeatherPlace, source: LocationSource): void => {
    candidates.replaceChildren();
    result.textContent = `正在查询 ${place.name} 的天气……`;
    void bridge.weatherSetPlace(place).then(state => {
      settings = { ...settings, forecastCity: source === 'manual' ? place.name : settings.forecastCity };
      applyPickedState(state, source);
      if (source === 'ip') result.textContent += ' IP 粗定位只到城市级，如果不对请手动选择城市。';
    }).catch(e => { result.textContent = errorText(e); });
  };
  const ipButton = el('button', { type: 'button', class: 'set-btn ghost weather-ip-btn' }, ['按 IP 粗定位']);
  ipButton.addEventListener('click', () => {
    ipButton.disabled = true;
    result.textContent = '正在按 IP 粗略判断所在城市……';
    void bridge.weatherLocateIp().then(place => {
      result.textContent = `IP 大致在 ${describePlace(place)}，正在查询天气……`;
      return bridge.weatherSetPlace(place).then(state => applyPickedState(state, 'ip'));
    }).then(() => {
      result.textContent += ' IP 粗定位只到城市级，如果不对请手动选择城市。';
    }).catch(e => { result.textContent = errorText(e); }).finally(() => { ipButton.disabled = false; });
  });
  const preciseButton = el('button', { type: 'button', class: 'set-btn ghost weather-precise-btn' }, ['授权精确定位']);
  preciseButton.addEventListener('click', () => {
    preciseButton.disabled = true;
    result.textContent = '正在请求系统定位权限……';
    void requestPreciseLocation().then(({ latitude, longitude }) => {
      result.textContent = '已获得授权，正在查询当前位置的天气……';
      return bridge.weatherSetPlace(precisePlace(latitude, longitude)).then(state => applyPickedState(state, 'precise'));
    }).catch(e => { result.textContent = errorText(e); }).finally(() => { preciseButton.disabled = false; });
  });
  const form = el('form', { class: 'forecast-form' }, [city, button]);
  form.addEventListener('submit', event => {
    event.preventDefault();
    const query = city.value.trim();
    if (!query) { result.textContent = '先填写城市。'; return; }
    button.disabled = true; candidates.replaceChildren();
    result.textContent = '在听那边的天气……';
    void bridge.weatherGeocode(query).then(places => {
      if (!places.length) { result.textContent = '没有找到这个城市，换一个写法试试。'; return; }
      if (places.length === 1) { pickPlace(places[0]!, 'manual'); return; }
      result.textContent = '找到几个同名的地方，选一个：';
      for (const place of places) {
        const detail = [place.admin1, place.country].filter(Boolean).join(' · ');
        const pick = el('button', { type: 'button', class: 'set-btn ghost forecast-candidate' }, [`${place.name}${detail ? ` · ${detail}` : ''}`]);
        pick.addEventListener('click', () => pickPlace(place, 'manual'));
        candidates.append(pick);
      }
    }).catch(e => { result.textContent = errorText(e); }).finally(() => { button.disabled = false; });
  });
  addSection('weather', el('section', { class: 'set-section weather-section' }, [
    el('div', { class: 'set-kicker' }, [el('span', {}, ['窗外的天气']), el('span', { class: 'kicker-count' }, ['WEATHER'])]),
    currentLine,
    el('div', { class: 'set-card weather-location-card' }, [
      el('div', { class: 'set-line' }, [
        el('div', {}, [el('span', { class: 'set-label' }, ['IP 粗定位']), el('small', {}, ['按当前网络的 IP 判断所在城市，只到城市级；会向 ipwho.is（失败时 ipinfo.io）发送你的 IP，不申请定位权限。'])]),
        ipButton,
      ]),
      switchFor('启动时按 IP 粗定位', 'autoLocateIp', '还没有地点时自动查一次；随时可以关掉。'),
      el('div', { class: 'set-line' }, [
        el('div', {}, [el('span', { class: 'set-label' }, ['精确定位（需授权）']), el('small', {}, ['只在点按钮时向系统申请一次位置权限；拒绝不影响其他功能，也不会在后台持续定位。'])]),
        preciseButton,
      ]),
    ]),
    el('p', { class: 'micro' }, ['也可以手动填写城市（全球、中英文皆可），同名地点可以点选。出门时带上伞，回家时看看鱼。']),
    form, candidates, result,
    el('div', { class: 'set-card' }, [switchFor('自动刷新天气', 'autoWeather', '仅在前台且鱼缸可见时每 45 分钟刷新一次；隐藏即停，不重新定位。')]),
    el('p', { class: 'micro' }, ['天气数据：Open-Meteo（CC BY 4.0）。缓存本机，超过 6 小时按未知处理。']),
  ]));

  // ---- Magic conch: user-chosen endpoint, local credential store, optional model ----
  const conchBadge = el('span', { class: 'conch-state-badge', role: 'status' }, ['尚未配置']);
  const conchBase = el('input', { class: 'conch-field conch-base', type: 'text', name: 'conch-base', autocomplete: 'off', spellcheck: false, value: bridge.DEFAULT_CONCH_BASE_URL, placeholder: 'http:// 或 https:// 的兼容接口地址', 'aria-label': 'Base URL' });
  const conchSecret = el('input', { class: 'conch-field conch-secret', type: 'password', name: 'conch-key', autocomplete: 'off', spellcheck: false, placeholder: '留空沿用已保存的密钥', 'aria-label': 'API Key' });
  const conchReveal = el('button', { type: 'button', class: 'conch-reveal', 'aria-label': '临时查看密钥', 'aria-pressed': 'false' }, ['显示']);
  const conchModels = el('datalist', { id: 'conch-model-list' });
  const conchModel = el('input', { class: 'conch-field conch-model', type: 'text', name: 'conch-model', list: 'conch-model-list', autocomplete: 'off', spellcheck: false, placeholder: '留空则自动取第一个可用模型', 'aria-label': '模型' });
  const conchMaxTokens = el('input', { class: 'conch-field', type: 'number', name: 'conch-max-tokens', min: 64, max: 8192, step: 64, value: String(bridge.CONCH_DEFAULT_MAX_TOKENS), 'aria-label': '回答长度上限（max_tokens）' });
  const conchTemp = el('input', { class: 'conch-field', type: 'number', name: 'conch-temperature', min: 0, max: 2, step: 0.1, placeholder: '留空用服务默认', 'aria-label': '温度（temperature）' });
  const conchReadModels = el('button', { type: 'button', class: 'set-btn ghost' }, ['读取模型']);
  const conchSave = el('button', { type: 'button', class: 'set-btn' }, ['保存并测试']);
  const conchRemove = el('button', { type: 'button', class: 'set-btn ghost' }, ['移除连接']);
  const conchLine = el('p', { class: 'result-line conch-line', role: 'status', 'aria-live': 'polite' });
  const conchCard = el('div', { class: 'set-card conch-card' }, [
    el('div', { class: 'set-line conch-status-row' }, [
      el('div', {}, [el('span', { class: 'set-label' }, ['连接状态']), el('small', {}, ['只显示最近一次实际验证结果，启动时不悄悄联网刷新。'])]),
      conchBadge,
    ]),
    el('div', { class: 'conch-field-row' }, [
      el('div', { class: 'conch-field-copy' }, [el('span', { class: 'set-label' }, ['Base URL']), el('small', {}, ['任意 OpenAI 兼容接口的 http/https 地址，通常到 /v1 为止。'])]),
      el('div', { class: 'conch-model-wrap' }, [conchBase]),
    ]),
    el('div', { class: 'conch-field-row' }, [
      el('div', { class: 'conch-field-copy' }, [el('span', { class: 'set-label' }, ['API Key']), el('small', {}, ['默认遮蔽；留空沿用已保存的密钥，更换 Base URL 后需重新填写。'])]),
      el('div', { class: 'conch-secret-wrap' }, [conchSecret, conchReveal]),
    ]),
    el('div', { class: 'conch-field-row' }, [
      el('div', { class: 'conch-field-copy' }, [el('span', { class: 'set-label' }, ['模型']), el('small', {}, ['可读取服务返回的模型列表，也可留空自动选择。'])]),
      el('div', { class: 'conch-model-wrap' }, [conchModel, conchModels]),
    ]),
    el('div', { class: 'conch-field-row' }, [
      el('div', { class: 'conch-field-copy' }, [el('span', { class: 'set-label' }, ['回答长度']), el('small', {}, ['max_tokens，64–8192；上限太小会把回答截断。'])]),
      el('div', { class: 'conch-num-wrap' }, [conchMaxTokens]),
    ]),
    el('div', { class: 'conch-field-row' }, [
      el('div', { class: 'conch-field-copy' }, [el('span', { class: 'set-label' }, ['温度']), el('small', {}, ['temperature 0–2；留空使用服务默认值。'])]),
      el('div', { class: 'conch-num-wrap' }, [conchTemp]),
    ]),
    el('div', { class: 'set-actions conch-actions' }, [conchReadModels, conchSave, conchRemove]),
    conchLine,
    el('p', { class: 'micro' }, ['密钥只保存在本机（优先存入系统钥匙串；系统钥匙串不可用或未签名的 macOS 构建会存到权限 0600 的本地密钥文件）；你填写的文字与图片会发送到上方 Base URL，并按该服务的规则计费与处理数据。潮汐窗本身不保存对话，也不限制服务商是否留存日志；请只填写你信任的地址。']),
    el('p', { class: 'micro conch-demo-note', hidden: true }, ['浏览器预览仅为演示：不接收真实密钥，也不直连外部服务。请到桌面版配置。']),
  ]);
  const conchSection = el('section', { class: 'set-section conch-section' }, [
    el('div', { class: 'set-kicker' }, [el('span', {}, ['海螺与模型']), el('span', { class: 'kicker-count' }, ['CONCH'])]),
    conchCard,
  ]);
  addSection('conch', conchSection);

  let conchLastStatus: ConchStatus = { configured: false, baseUrl: null, model: null, maxTokens: bridge.CONCH_DEFAULT_MAX_TOKENS, temperature: null, state: 'unconfigured', note: null };
  const renderConchStatus = (next: ConchStatus): void => {
    conchLastStatus = next;
    conchBadge.dataset['state'] = next.state;
    conchBadge.textContent = next.state === 'connected' ? `已连接 · ${next.model ?? ''}` : next.state === 'needs-check' ? '需要检查' : '尚未配置';
    conchRemove.disabled = !next.configured;
    if (next.configured && next.baseUrl) conchBase.value = next.baseUrl;
    if (next.configured) conchModel.value = next.model ?? '';
    conchMaxTokens.value = String(next.maxTokens ?? bridge.CONCH_DEFAULT_MAX_TOKENS);
    conchTemp.value = next.temperature == null ? '' : String(next.temperature);
  };
  const conchFailureLine = (error: unknown): string => {
    const failure = (error && typeof error === 'object' && 'code' in error ? error : {}) as Partial<ConchFailure>;
    const wait = failure.retryAfter ? `（约 ${failure.retryAfter} 秒后）` : '';
    return `${failure.message || '这次没能连上，请稍后再试。'}${wait}`;
  };
  const clearConchSecret = (): void => {
    conchSecret.value = '';
    conchReveal.textContent = '显示';
    conchReveal.setAttribute('aria-pressed', 'false');
    conchSecret.type = 'password';
  };
  conchReveal.addEventListener('click', () => {
    const show = conchSecret.type === 'password';
    conchSecret.type = show ? 'text' : 'password';
    conchReveal.textContent = show ? '隐藏' : '显示';
    conchReveal.setAttribute('aria-pressed', String(show));
  });
  const runConch = async (button: HTMLButtonElement, busyText: string, job: () => Promise<void>, doneText: string | (() => string)): Promise<void> => {
    if (button.disabled) return;
    button.disabled = true;
    conchReadModels.disabled = true; conchSave.disabled = true; conchRemove.disabled = true;
    conchLine.textContent = busyText;
    try {
      await job();
      conchLine.textContent = typeof doneText === 'function' ? doneText() : doneText;
    } catch (error) {
      conchLine.textContent = conchFailureLine(error);
    } finally {
      conchReadModels.disabled = false; conchSave.disabled = false;
      conchRemove.disabled = !conchLastStatus.configured;
      button.disabled = false;
    }
  };
  conchReadModels.addEventListener('click', () => {
    let readCount = 0;
    void runConch(conchReadModels, '正在读取这个地址返回的可用模型……', async () => {
      const list = await bridge.fetchConchModels(conchBase.value.trim(), conchSecret.value.trim());
      readCount = list.length;
      conchModels.replaceChildren(...list.map(id => el('option', { value: id })));
      if (!conchModel.value.trim() || !list.includes(conchModel.value.trim())) {
        const preferred = list.find(id => id.includes('gpt-4.1-mini') || id.includes('gpt-4o-mini'));
        conchModel.value = preferred ?? list[0]!;
      }
    }, () => `读到了 ${readCount} 个可用模型，已自动选好；这一步不会保存密钥。`);
  });
  conchSave.addEventListener('click', () => {
    const maxTokens = Math.round(Number(conchMaxTokens.value)) || bridge.CONCH_DEFAULT_MAX_TOKENS;
    const tempRaw = conchTemp.value.trim();
    const temperature = tempRaw === '' ? null : Number(tempRaw);
    if (temperature !== null && !Number.isFinite(temperature)) {
      conchLine.textContent = '温度需要是 0–2 的数字，或留空使用服务默认。';
      return;
    }
    void runConch(conchSave, '正在用一条极短的真实请求验证……', async () => {
      const next = await bridge.saveConchConfig(conchBase.value.trim(), conchSecret.value.trim(), conchModel.value.trim(), maxTokens, temperature);
      clearConchSecret();
      renderConchStatus(next);
    }, '验证成功，海螺已经连上了。密钥输入已清空。');
  });
  conchRemove.addEventListener('click', () => void runConch(conchRemove, '正在清除本机密钥与连接设置……', async () => {
    const next = await bridge.removeConchConfig();
    clearConchSecret();
    conchModels.replaceChildren();
    conchBase.value = bridge.DEFAULT_CONCH_BASE_URL;
    conchModel.value = '';
    renderConchStatus(next);
  }, '已移除连接，海螺回到未配置态。'));
  void bridge.getConchStatus().then(renderConchStatus).catch(() => renderConchStatus(conchLastStatus));
  void bridge.onConchStatusChanged(renderConchStatus);
  const jumpToConch = (): void => {
    selectSection('conch');
    conchBase.focus({ preventScroll: true });
  };
  void bridge.onSettingsSection(section => { if (section === 'conch') window.setTimeout(jumpToConch, 60); });
  if (new URLSearchParams(location.search).get('section') === 'conch') window.setTimeout(jumpToConch, 80);
  if (!bridge.isTauri()) {
    conchCard.querySelector<HTMLElement>('.conch-demo-note')!.hidden = false;
    renderConchStatus(bridge.mockConchStatus());
  }

  // ---- System status (SQLite history + best-effort memory tidy) ----
  const metricRow = (label: string, hint: string, key: string) => {
    const value = el('strong', { class: 'metric-value', 'data-metric': key }, ['—']);
    const node = el('div', { class: 'metric-row' }, [el('div', {}, [el('span', { class: 'set-label' }, [label]), el('small', {}, [hint])]), value]);
    return { node, value };
  };
  const cpuRow = metricRow('处理器', '最近一次采样 · 占全部核心', 'cpu');
  const memRow = metricRow('内存', '已使用占比', 'memory');
  const diskRow = metricRow('磁盘可用', '可用容量占比，不是已用率', 'disk');
  const tempRow = metricRow('设备温度', 'CPU/SoC 封装或核心 · 实测；未读到时不触发暖水与沸腾', 'temperature');
  const thermalRow = metricRow('系统热状态', '操作系统公开的热压力等级；没有公开接口时保持未知', 'thermal');
  const batteryRow = metricRow('电量', '电池余量与是否接电；台式机或未知时不触发低潮', 'battery');
  const svg = (tag: string, attrs: Record<string, string>) => { const node = document.createElementNS(SVG_NS, tag); for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value); return node; };
  const chart = svg('svg', { class: 'sparkline', viewBox: '0 0 300 56', preserveAspectRatio: 'none', role: 'img', 'aria-label': '系统状态历史曲线：等待采样' });
  const diskPath = svg('path', { class: 'spark-disk', d: '' });
  const memPath = svg('path', { class: 'spark-memory', d: '' });
  const cpuPath = svg('path', { class: 'spark-cpu', d: '' });
  chart.append(diskPath, memPath, cpuPath);
  const legend = el('div', { class: 'spark-legend', 'aria-hidden': 'true' }, [
    el('span', {}, [el('i', { class: 'key-cpu' }), '处理器']),
    el('span', {}, [el('i', { class: 'key-memory' }), '内存']),
    el('span', {}, [el('i', { class: 'key-disk' }), '磁盘可用']),
  ]);
  const metricsCard = el('div', { class: 'set-card metric-card' }, [cpuRow.node, memRow.node, diskRow.node, tempRow.node, thermalRow.node, batteryRow.node, chart, legend]);
  const tidyButton = el('button', { type: 'button', class: 'set-btn' }, ['整理内存']);
  const clearMetricsButton = el('button', { type: 'button', class: 'set-btn ghost' }, ['清除采样历史']);
  const reliefLine = el('p', { class: 'result-line', role: 'status' });
  const metricsLine = el('p', { class: 'result-line', role: 'status' });
  const snapshotLine = el('p', { class: 'result-line snapshot-line', role: 'status' });
  addSection('system', el('section', { class: 'set-section system-section' }, [
    el('div', { class: 'set-kicker' }, [el('span', {}, ['系统状态']), el('span', { class: 'kicker-count' }, ['SYSTEM'])]),
    metricsCard,
    el('div', { class: 'set-actions' }, [tidyButton, clearMetricsButton]),
    reliefLine, metricsLine, snapshotLine,
    el('p', { class: 'micro' }, ['处理器（水流）与内存（水压/水色）每 5 秒采样并存入本机 SQLite（保留 24 小时）；温度/热状态每 10 秒、电量与接电每 30 秒。温度不写入历史曲线，电池、温度或磁盘未知时显示“未知”，不会当成 0 或正常。高温、低潮、低磁盘会改变鱼缸表现；电量、内存、温度不会改变龙鲤成长、居民种类、鱼食或栖位容量。整理内存不弹权限框：只释放本应用缓存并尝试系统 purge，结果按实测变化如实说明。']),
  ]));

  // ---- Clipboard history ----
  const clipStateLine = el('span', { class: 'clip-state', role: 'status' }, ['正在读取……']);
  const clipPause = el('input', { type: 'checkbox', role: 'switch', 'aria-label': '暂停记录剪贴板' });
  const clipPauseRow = el('div', { class: 'set-line clip-pause' }, [
    el('div', {}, [el('span', { class: 'set-label' }, ['暂停记录剪贴板']), el('small', {}, ['暂停后不再读取新的复制内容；已有记录保留。'])]),
    el('label', { class: 'switch' }, [clipPause, el('span')]),
  ]);
  const clipList = el('ul', { class: 'clip-list', 'aria-label': '剪贴板历史记录' });
  const clipClearButton = el('button', { type: 'button', class: 'set-btn ghost' }, ['清空历史']);
  const clipClearSystemButton = el('button', { type: 'button', class: 'set-btn ghost' }, ['清空系统剪贴板']);
  const clipLine = el('p', { class: 'result-line clip-line', role: 'status' });
  addSection('data', el('section', { class: 'set-section clipboard-section' }, [
    el('div', { class: 'set-kicker' }, [el('span', {}, ['剪切板']), clipStateLine]),
    el('div', { class: 'set-card clip-card' }, [clipPauseRow, clipList]),
    el('div', { class: 'set-actions' }, [clipClearButton, clipClearSystemButton]),
    clipLine,
    el('p', { class: 'micro' }, ['只记录纯文本：单条不超过 64 KB、最多 200 条，重复内容会置顶；密码管理器标记为隐藏/临时的内容会被跳过。历史存在本机 SQLite，可随时暂停或清空。']),
  ]));

  // ---- Local SQLite footprint ----
  const storageLine = el('p', { class: 'storage-line', role: 'status' }, ['正在读取本机数据占用……']);
  addSection('data', el('section', { class: 'set-section storage-section' }, [
    el('div', { class: 'set-kicker' }, [el('span', {}, ['本机数据']), el('span', { class: 'kicker-count' }, ['SQLITE'])]),
    el('div', { class: 'set-card storage-card' }, [storageLine, el('p', { class: 'micro storage-note' }, ['设置仍在 aquarium.json；系统采样、剪切板历史与文件中转记录保存在本机 SQLite。潮汐匣重启后会恢复引用与已存入的副本；若系统清理了应用缓存，副本会退回“仅引用”，原件始终不动。'])]),
  ]));

  const footer = el('footer', { class: 'set-footer' }, [saveState, el('span', { class: 'version' }, [el('b', {}, ['TIDE 0.2.3']), '/ 像素礁石'])]);
  root.append(el('main', { class: 'set-root' }, [titlebar, el('div', { class: 'set-shell' }, [nav, content]), footer]));
  // Reserve native titlebar drag space. Text selection remains available in the city field.
  titlebar.addEventListener('pointerdown', event => { if (event.target === titlebar || (event.target as HTMLElement).closest('.set-lockup,.set-header-note')) void bridge.windowAction('drag'); });

  // ---- Live wiring ----
  // A koi ascending in the tank unlocks the guardian dragon here too.
  void bridge.onKoiChanged(() => { void bridge.koiState().then(state => { koi = state; syncResidentPicker(); }).catch(() => {}); });
  let history: MetricPoint[] = [];
  let latestSnapshot: Snapshot | null = null;
  const renderSnapshot = (s: Snapshot): void => {
    latestSnapshot = s;
    const preview = s.platform.capabilities.includes('preview');
    const temp = knownReadings.temp(s);
    const thermal = knownReadings.thermal(s);
    const battery = knownReadings.battery(s);
    const charging = knownReadings.charging(s);
    tempRow.value.textContent = temp === null ? '未读到' : `${Math.round(temp)}°C${preview ? ' · 预览' : ' · 实测'}`;
    thermalRow.value.textContent = thermal === null ? '未知' : THERMAL_LABELS[thermal];
    batteryRow.value.textContent = battery === null ? '未知' : `${percentText(battery)}${charging === true ? ' · 接电' : charging === false ? ' · 未接电' : ' · 接电未知'}${preview ? ' · 预览' : ''}`;
    const parts = [preview ? '浏览器预览值：不读取真实硬件。' : '', charging === null && battery === null ? '未读到电池：不触发低潮或回潮。' : '', temp === null && thermal === null ? '未读到温度或系统热状态：不触发暖水与沸腾。' : ''].filter(Boolean);
    snapshotLine.textContent = parts.join(' ');
  };
  const renderMetrics = () => {
    const latest = history[history.length - 1];
    cpuRow.value.textContent = percentText(latest?.cpuPercent);
    memRow.value.textContent = percentText(latest?.memoryPercent);
    diskRow.value.textContent = percentText((latestSnapshot ? knownReadings.disk(latestSnapshot) : null) ?? latest?.diskFreePercent);
    cpuPath.setAttribute('d', sparklinePath(history.map(point => point.cpuPercent)));
    memPath.setAttribute('d', sparklinePath(history.map(point => point.memoryPercent)));
    diskPath.setAttribute('d', sparklinePath(history.map(point => point.diskFreePercent)));
    chart.setAttribute('aria-label', history.length
      ? `最近 ${history.length} 次采样曲线；当前处理器 ${percentText(latest?.cpuPercent)}，内存 ${percentText(latest?.memoryPercent)}，磁盘可用 ${percentText(latest?.diskFreePercent)}`
      : '系统状态历史曲线：还没有采样数据');
    clearMetricsButton.disabled = history.length === 0;
  };
  const refreshMetrics = async (): Promise<void> => {
    try { history = await bridge.getMetricsHistory(120); renderMetrics(); }
    catch (e) { metricsLine.textContent = `暂时读不到系统历史：${String(e)}`; }
  };
  tidyButton.addEventListener('click', () => {
    if (tidyButton.disabled) return;
    tidyButton.disabled = true; reliefLine.textContent = '正在整理内存……';
    void bridge.relieveMemory()
      .then((report: MemoryRelief) => { reliefLine.textContent = describeRelief(report); })
      .catch(e => { reliefLine.textContent = `整理内存失败：${String(e)}`; })
      .finally(() => { tidyButton.disabled = false; });
  });
  clearMetricsButton.addEventListener('click', () => {
    if (clearMetricsButton.disabled) return;
    clearMetricsButton.disabled = true;
    void bridge.clearMetricsHistory()
      .then(async count => { metricsLine.textContent = count > 0 ? `已清除 ${count} 条采样历史。` : '采样历史本来就是空的。'; await refreshMetrics(); })
      .catch(e => { metricsLine.textContent = `清除失败：${String(e)}`; })
      .finally(() => { void refreshMetrics(); });
  });

  const applyClipboardState = (state: ClipboardState): void => {
    clipPause.checked = state.paused;
    clipStateLine.textContent = !state.watching ? '此平台暂未接入监听' : state.paused ? '已暂停记录' : `记录中 · ${state.count} 条`;
  };
  const renderClipboard = (rows: ClipboardEntry[]): void => {
    clipList.replaceChildren();
    if (!rows.length) { clipList.append(el('li', { class: 'clip-empty' }, ['还没有记录。复制一段文字，它会出现在这里。'])); return; }
    for (const row of rows) {
      const label = row.preview.slice(0, 24);
      const text = el('div', { class: 'clip-text' }, [
        el('p', { title: row.preview }, [row.preview]),
        el('span', {}, [`${formatBytes(row.byteLen)} · ${clipTime(row.createdAt)}`]),
      ]);
      const copyButton = el('button', { type: 'button', class: 'clip-action', 'aria-label': `复制到剪贴板：${label}`, title: '复制回系统剪贴板' }, ['复制']);
      const deleteButton = el('button', { type: 'button', class: 'clip-action quiet', 'aria-label': `删除剪贴板记录：${label}`, title: '删除这条记录' }, ['删除']);
      copyButton.addEventListener('click', () => {
        copyButton.disabled = true;
        void bridge.copyClipboardEntry(row.id)
          .then(() => { clipLine.textContent = '已写回系统剪贴板。'; })
          .catch(e => { clipLine.textContent = `没有写回剪贴板：${String(e)}`; })
          .finally(() => { copyButton.disabled = false; });
      });
      deleteButton.addEventListener('click', () => {
        deleteButton.disabled = true;
        void bridge.deleteClipboardEntry(row.id)
          .then(() => { clipLine.textContent = '已删除这条记录。'; return refreshClipboard(); })
          .catch(e => { clipLine.textContent = `删除失败：${String(e)}`; deleteButton.disabled = false; });
      });
      clipList.append(el('li', { class: 'clip-row' }, [text, copyButton, deleteButton]));
    }
  };
  const refreshClipboard = async (): Promise<void> => {
    try {
      const [state, rows] = await Promise.all([bridge.getClipboardState(), bridge.getClipboardHistory(60)]);
      applyClipboardState(state); renderClipboard(rows);
    } catch (e) { clipLine.textContent = `暂时读不到剪切板历史：${String(e)}`; }
  };
  clipPause.addEventListener('change', () => {
    const next = clipPause.checked; clipPause.disabled = true;
    void bridge.setClipboardPaused(next)
      .then(state => { applyClipboardState(state); clipLine.textContent = next ? '已暂停记录剪贴板。' : '已继续记录剪贴板。'; })
      .catch(e => { clipPause.checked = !next; clipLine.textContent = `没有切换成功：${String(e)}`; })
      .finally(() => { clipPause.disabled = false; });
  });
  clipClearButton.addEventListener('click', () => {
    clipClearButton.disabled = true;
    void bridge.clearClipboardHistory()
      .then(count => { clipLine.textContent = count > 0 ? `已清空 ${count} 条剪贴板历史。` : '剪贴板历史本来就是空的。'; return refreshClipboard(); })
      .catch(e => { clipLine.textContent = `清空历史失败：${String(e)}`; })
      .finally(() => { clipClearButton.disabled = false; });
  });
  clipClearSystemButton.addEventListener('click', () => {
    clipClearSystemButton.disabled = true;
    void bridge.clearSystemClipboard()
      .then(() => { clipLine.textContent = '已清空系统剪贴板。'; })
      .catch(e => { clipLine.textContent = `没有清空系统剪贴板：${String(e)}`; })
      .finally(() => { clipClearSystemButton.disabled = false; });
  });
  const refreshStorage = async (): Promise<void> => {
    try {
      const stats = await bridge.getStorageStats();
      storageLine.textContent = `SQLite 占用 ${formatBytes(stats.dbBytes)} · 系统采样 ${stats.metricsRows} 条 · 剪贴板 ${stats.clipboardRows} 条 · 文件中转 ${stats.shelfRows} 项`;
    } catch (e) { storageLine.textContent = `暂时读不到本机数据统计：${String(e)}`; }
  };

  void refreshClipboard();
  void refreshMetrics();
  void refreshStorage();
  void bridge.getSnapshot().then(renderSnapshot).catch(() => {});
  const liveTimer = window.setInterval(() => { void refreshMetrics(); void refreshStorage(); void refreshClipboard(); }, 5000);
  let stopClipboard: (() => void | Promise<void>) | undefined;
  let stopSnapshot: (() => void | Promise<void>) | undefined;
  void bridge.onClipboardHistory(() => { void refreshClipboard(); }).then(stop => { stopClipboard = stop; }).catch(() => {});
  void bridge.onSnapshot(renderSnapshot).then(stop => { stopSnapshot = stop; }).catch(() => {});
  window.addEventListener('beforeunload', () => { window.clearInterval(liveTimer); void stopClipboard?.(); void stopSnapshot?.(); }, { once: true });
}

const css = `
/* ---- Settings window: deep-sea control panel, quiet Mac-desktop surfaces ---- */
.set-root { height: 100%; display: grid; grid-template-rows: 60px minmax(0, 1fr) 30px; background: var(--abyss-950); color: var(--salt-100); font-family: var(--font-ui); }
.set-titlebar { min-height: 60px; padding: 8px 16px; display: flex; align-items: center; gap: 12px; border-bottom: 1px solid var(--line-1); background: rgba(8, 21, 33, .72); user-select: none; position: relative; z-index: 2; }
.set-lockup { display: flex; align-items: center; gap: 11px; min-width: 0; }
.set-mark { display: block; width: 40px; height: 40px; flex-shrink: 0; line-height: 0; }
.set-mark .brand-mark { display: block; width: 40px; height: 40px; }
.eyebrow { font: 500 9px/1.4 var(--font-pixel); letter-spacing: 1.2px; display: block; color: var(--ocean-400); margin-bottom: 4px; white-space: nowrap; }
.set-lockup strong { font-family: var(--font-ui); font-weight: 600; font-size: 18px; letter-spacing: .02em; color: var(--salt-100); }
.set-header-note { margin-left: auto; color: var(--tide-300); font-size: 11.5px; white-space: nowrap; }
.set-x { width: 34px; height: 34px; flex-shrink: 0; padding: 0; display: grid; place-items: center; border: 1px solid var(--line-2); background: rgba(24, 54, 74, .45); color: var(--tide-300); border-radius: var(--radius-md); transition: background .14s ease, color .14s ease, border-color .14s ease; }
.set-x .icon { width: 16px; height: 16px; display: block; }
.set-x:hover { background: var(--ocean-tint); border-color: rgba(84, 185, 211, .5); color: var(--salt-100); }
.set-x:active { transform: translateY(1px); }
.set-shell { min-height: 0; display: grid; grid-template-columns: 176px minmax(0, 1fr); }
.set-nav { display: flex; flex-direction: column; gap: 4px; padding: 16px 12px; border-right: 1px solid var(--line-1); background: transparent; overflow: auto; }
.set-nav-btn { position: relative; width: 100%; padding: 10px 12px 9px 15px; display: flex; flex-direction: column; gap: 3px; align-items: flex-start; border: 1px solid transparent; background: transparent; color: var(--tide-300); border-radius: var(--radius-md); text-align: left; transition: background .16s ease, border-color .16s ease, color .16s ease; }
.set-nav-btn::before { content: ''; position: absolute; left: 3px; top: 11px; bottom: 11px; width: 3px; border-radius: 3px; background: var(--ocean-500); opacity: 0; transition: opacity .16s ease; }
.set-nav-btn strong { font: 600 13px/1.3 var(--font-ui); color: inherit; }
.set-nav-btn small { font: 500 10.5px/1.35 var(--font-ui); color: var(--tide-400); }
.set-nav-btn:hover { background: rgba(24, 54, 74, .5); color: var(--salt-100); }
.set-nav-btn[aria-current='page'] { background: rgba(84, 185, 211, .1); color: var(--salt-200); }
.set-nav-btn[aria-current='page']::before { opacity: 1; }
.set-nav-btn[aria-current='page'] strong { color: var(--salt-100); }
.set-nav-btn[aria-current='page'] small { color: var(--ocean-400); }
.set-nav-btn:focus-visible { outline: 2px solid var(--ocean-500); outline-offset: -2px; }
.set-body { min-width: 0; min-height: 0; padding: 22px 28px 34px; overflow-y: auto; overflow-x: hidden; scrollbar-width: thin; scrollbar-color: var(--tide-500) transparent; background: radial-gradient(120% 70% at 78% -10%, rgba(84, 185, 211, .07), transparent 62%); }
.set-body::-webkit-scrollbar { width: 8px; }
.set-body::-webkit-scrollbar-track { background: transparent; }
.set-body::-webkit-scrollbar-thumb { background: rgba(140, 217, 209, .18); border-radius: 8px; border: 2px solid transparent; background-clip: padding-box; }

.set-section[hidden] { display: none; }
.set-section + .set-section { margin-top: 26px; }
.set-kicker { display: flex; align-items: center; justify-content: space-between; gap: 10px; margin-bottom: 10px; color: var(--salt-100); font: 600 12.5px var(--font-ui); letter-spacing: .06em; }
.set-kicker > span:first-child { display: inline-flex; align-items: center; gap: 9px; }
.set-kicker > span:first-child::before { content: ''; width: 12px; height: 2px; border-radius: 2px; background: var(--ocean-500); }
.kicker-count { font: 500 9px/1 var(--font-pixel); color: var(--tide-400); letter-spacing: 1.4px; white-space: nowrap; }

.set-card { position: relative; background: linear-gradient(180deg, rgba(22, 45, 64, .92), rgba(16, 36, 53, .94)); border: 1px solid var(--line-1); border-radius: var(--radius-xl); padding: 2px 18px; box-shadow: var(--shadow-2), inset 0 1px 0 rgba(255, 255, 255, .035); }
.set-line, .future-line { min-height: 64px; display: flex; gap: 18px; align-items: center; justify-content: space-between; }
.set-select { background: rgba(10, 26, 40, .82); color: #dff4f2; border: 1px solid var(--line-1); border-radius: 10px; padding: 6px 10px; font: 500 12px var(--font-ui); }
.forecast-candidates { display: flex; flex-wrap: wrap; gap: 8px; margin: 4px 0 10px; }
.forecast-current { margin: 0 1px 12px; font: 500 11.5px/1.6 var(--font-ui); color: var(--tide-200, #cfe8e5); }
.weather-location-card { margin-bottom: 14px; }
.weather-location-card .set-line { gap: 12px; }
.weather-location-card .set-btn { flex: none; white-space: nowrap; }
.set-line + .set-line, .future-line + .future-line { border-top: 1px solid var(--line-1); }
.language-row { align-items: flex-start; padding: 14px 0; }
.language-row > div:first-child { min-width: 0; flex: 1; }
.language-choices { align-self: center; }
.language-choices .size-choice span { padding: 7px 11px; white-space: nowrap; }
.set-inline-action { min-height: 62px; }
.mixer-shortcut-btn { flex-shrink: 0; white-space: nowrap; }
html[data-font='latin'] .set-line, html[data-font='latin'] .set-kicker { letter-spacing: .015em; }
.set-label { display: flex; align-items: center; gap: 8px; font: 550 13.5px/1.5 var(--font-ui); color: var(--salt-100); letter-spacing: .01em; }
.set-card small, .future-line small { display: block; margin-top: 4px; font: 400 11px/1.65 var(--font-ui); color: var(--tide-300); }

.switch { display: inline-flex; flex-shrink: 0; width: 42px; height: 24px; position: relative; }
.switch input { appearance: none; margin: 0; width: 42px; height: 24px; border-radius: 999px; background: rgba(8, 21, 33, .85); border: 1px solid var(--line-2); position: absolute; inset: 0; cursor: pointer; transition: background .16s ease, border-color .16s ease, box-shadow .16s ease; }
.switch input::after { content: ''; position: absolute; left: 2px; top: 2px; width: 18px; height: 18px; border-radius: 50%; background: var(--tide-300); box-shadow: 0 1px 2px rgba(0, 0, 0, .4); transition: transform .18s cubic-bezier(.2, .8, .2, 1), background .16s ease; }
.switch input:hover { border-color: var(--line-3); }
.switch input:checked { background: var(--ocean-500); border-color: var(--ocean-500); }
.switch input:checked::after { transform: translateX(18px); background: var(--salt-100); }
.switch input:focus-visible { outline: none; box-shadow: var(--focus-ring); }
.switch input:disabled { opacity: .4; cursor: default; }

.size-choices { display: inline-flex; flex-shrink: 0; gap: 2px; padding: 2px; border: 1px solid var(--line-1); border-radius: var(--radius-md); background: rgba(8, 21, 33, .6); }
.size-choice { position: relative; display: inline-flex; }
.size-choice + .size-choice { border-left: 0; }
.size-choice input { appearance: none; margin: 0; position: absolute; inset: 0; cursor: pointer; }
.size-choice input:focus-visible { outline: none; }
.size-choice span { padding: 6px 13px; border-radius: 7px; font: 500 12px var(--font-ui); color: var(--tide-300); pointer-events: none; transition: background .14s ease, color .14s ease; }
.size-choice input:hover + span { color: var(--salt-100); }
.size-choice input:checked + span { background: var(--ocean-500); color: var(--abyss-950); font-weight: 600; }
.size-choice input:focus-visible + span { outline: 2px solid var(--ocean-500); outline-offset: 2px; }

.species-section { margin-top: 26px; }
.residents-card { background: linear-gradient(180deg, rgba(22, 45, 64, .92), rgba(16, 36, 53, .94)); border: 1px solid var(--line-1); border-radius: var(--radius-xl); padding: 0 18px 16px; box-shadow: var(--shadow-2), inset 0 1px 0 rgba(255, 255, 255, .035); }
.resident-mode-row { min-height: 66px; display: flex; align-items: center; justify-content: space-between; gap: 18px; border-bottom: 1px solid var(--line-1); }
.resident-mode-row small { display: block; margin-top: 4px; max-width: 320px; font: 400 11px/1.65 var(--font-ui); color: var(--tide-300); }
.species-group { padding: 12px 0 4px; }
.species-group + .species-group { border-top: 1px solid var(--line-1); }
.species-group-label { display: inline-flex; align-items: baseline; gap: 7px; font: 600 11.5px var(--font-ui); color: var(--reef-300); letter-spacing: .02em; }
.species-group-label em { font: 500 9px/1 var(--font-pixel); font-style: normal; color: var(--tide-400); letter-spacing: 1.2px; }
.species-note { margin: 6px 0 2px; font: 400 11px/1.65 var(--font-ui); color: var(--tide-300); }
.species-chip:has(input:disabled) { opacity: .5; cursor: not-allowed; }
.species-chips { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 10px; }
.species-chip { position: relative; display: flex; align-items: center; gap: 7px; padding: 5px 10px 5px 6px; background: rgba(8, 21, 33, .55); border: 1px solid var(--line-1); border-radius: var(--radius-md); cursor: pointer; transition: border-color .14s ease, background .14s ease, box-shadow .14s ease; }
.species-chip:hover { background: rgba(24, 54, 74, .72); border-color: var(--line-3); }
.species-chip:has(input:checked) { background: rgba(84, 185, 211, .12); border-color: rgba(84, 185, 211, .65); box-shadow: 0 0 0 1px rgba(84, 185, 211, .18); }
.species-chip:has(input:checked)::after { content: '✓'; position: absolute; right: -5px; top: -6px; width: 15px; height: 15px; display: grid; place-items: center; border-radius: 50%; background: var(--ocean-500); color: var(--abyss-950); font: 700 9px/1 var(--font-ui); }
.species-chip:has(input:focus-visible) { outline: 2px solid var(--ocean-500); outline-offset: 2px; }
.species-chip input { position: absolute; inset: 0; width: 100%; height: 100%; margin: 0; opacity: 0; cursor: pointer; }
.chip-art { display: block; flex-shrink: 0; line-height: 0; }
.chip-art canvas { display: block; image-rendering: pixelated; }
.chip-copy { display: flex; flex-direction: column; gap: 2px; line-height: 1.25; }
.chip-copy strong { font: 550 12px var(--font-ui); color: var(--salt-100); white-space: nowrap; }
.chip-copy small { display: block; margin-top: 0; font: 400 10px var(--font-ui); color: var(--tide-400); white-space: nowrap; }
.resident-preview { margin-top: 14px; padding: 11px 12px; display: flex; flex-wrap: wrap; align-items: center; gap: 14px; background: rgba(8, 21, 33, .55); border: 1px solid var(--line-1); border-radius: var(--radius-lg); }
.preview-art { display: flex; align-items: center; flex: 0 1 auto; min-width: 0; line-height: 0; }
.art-row { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; line-height: 0; }
.art-row canvas, .preview-art canvas { display: block; image-rendering: pixelated; }
.resident-preview-copy { flex: 1 1 190px; min-width: 190px; }
.preview-title { display: block; font: 600 12.5px/1.5 var(--font-ui); color: var(--salt-100); letter-spacing: .01em; overflow-wrap: anywhere; }
.preview-note { display: block; margin-top: 3px; font: 400 11px/1.6 var(--font-ui); color: var(--tide-300); }
.koi-replay-row { margin-top: 12px; padding: 12px 14px; display: flex; flex-wrap: wrap; align-items: center; gap: 12px; background: var(--pearl-tint); border: 1px solid rgba(233, 196, 122, .32); border-radius: var(--radius-lg); }
.koi-replay-row[hidden] { display: none; }
.koi-replay-copy { flex: 1 1 230px; min-width: 0; }
.koi-replay-line { margin: 4px 0 0; font: 400 11px/1.6 var(--font-ui); color: var(--tide-300); }
.koi-replay-btn { flex-shrink: 0; white-space: nowrap; }
@media (max-width: 440px) { .resident-mode-row { align-items: flex-start; flex-direction: column; padding: 10px 0; gap: 8px; } }

.future-card { background: rgba(8, 21, 33, .5); border: 1px dashed var(--line-2); border-radius: var(--radius-xl); padding: 0 18px; }
.future-line .set-label { color: var(--tide-300); }
.future-line small { color: var(--tide-400); }
.set-label em { background: var(--ocean-tint); color: var(--ocean-400); border: 1px solid rgba(84, 185, 211, .3); border-radius: 999px; font: 500 9.5px/1.3 var(--font-ui); padding: 2px 6px; letter-spacing: .04em; }
.micro { font: 400 11px/1.8 var(--font-ui); color: var(--tide-400); margin: 9px 2px 0; }

.weather-section { margin-top: 26px; }
.weather-section .micro { margin: 0 0 10px; }
.forecast-form { display: flex; gap: 8px; }
.city-input { flex: 1; min-width: 0; border: 1px solid var(--line-2); border-radius: var(--radius-sm); padding: 9px 12px; background: rgba(8, 21, 33, .75); color: var(--salt-100); font: 12.5px var(--font-ui); outline: none; transition: border-color .14s ease, box-shadow .14s ease; }
.city-input::placeholder { color: var(--tide-400); }
.city-input:focus { border-color: var(--ocean-500); box-shadow: var(--focus-ring); }
.forecast-button { background: var(--ocean-500); color: var(--abyss-950); border: 1px solid rgba(255, 255, 255, .14); border-radius: var(--radius-sm); padding: 0 16px; font: 600 12px var(--font-ui); letter-spacing: .01em; box-shadow: 0 1px 2px rgba(2, 10, 18, .4), inset 0 1px 0 rgba(255, 255, 255, .25); transition: background .14s ease, transform .1s ease; }
.forecast-button:hover:not(:disabled) { background: var(--ocean-400); }
.forecast-button:active:not(:disabled) { transform: translateY(1px); }
.forecast-result { margin: 10px 1px 0; min-height: 16px; font: 400 11px/1.65 var(--font-ui); color: var(--reef-300); }

.conch-card { padding: 0 18px 16px; }
.conch-status-row { min-height: 64px; }
.conch-state-badge { flex-shrink: 0; display: inline-flex; align-items: center; gap: 6px; padding: 5px 11px; border: 1px solid var(--line-2); border-radius: 999px; background: rgba(8, 21, 33, .6); color: var(--tide-300); font: 500 11px/1.4 var(--font-ui); letter-spacing: .01em; }
.conch-state-badge::before { content: ''; width: 6px; height: 6px; border-radius: 50%; background: var(--tide-400); }
.conch-state-badge[data-state='connected'] { border-color: rgba(140, 217, 209, .4); color: #b6ebe4; background: var(--reef-tint); }
.conch-state-badge[data-state='connected']::before { background: var(--reef-300); }
.conch-state-badge[data-state='needs-check'] { border-color: rgba(240, 138, 114, .45); color: #f7b8a9; background: var(--coral-tint); }
.conch-state-badge[data-state='needs-check']::before { background: var(--coral-400); }
.conch-field-row { padding: 13px 0; border-top: 1px solid var(--line-1); display: flex; align-items: center; justify-content: space-between; gap: 14px; }
.conch-field-copy { min-width: 0; }
.conch-field-copy small { max-width: 240px; }
.conch-secret-wrap { display: flex; flex-shrink: 0; border: 1px solid var(--line-2); border-radius: var(--radius-sm); background: rgba(8, 21, 33, .75); overflow: hidden; transition: border-color .14s ease, box-shadow .14s ease; }
.conch-secret-wrap:focus-within { border-color: var(--ocean-500); box-shadow: var(--focus-ring); }
.conch-field { min-width: 0; border: 0; outline: none; padding: 9px 10px; background: transparent; color: var(--salt-100); font: 12.5px var(--font-ui); }
.conch-field::placeholder { color: var(--tide-400); }
.conch-secret-wrap .conch-field { width: 212px; }
.conch-reveal { flex-shrink: 0; border: 0; border-left: 1px solid var(--line-1); background: transparent; color: var(--ocean-400); padding: 0 10px; font: 500 11px var(--font-ui); cursor: pointer; transition: background .14s ease, color .14s ease; }
.conch-reveal:hover { color: #c4ecf7; background: var(--ocean-tint); }
.conch-num-wrap { flex-shrink: 0; width: 140px; border: 1px solid var(--line-2); border-radius: var(--radius-sm); background: rgba(8, 21, 33, .75); transition: border-color .14s ease, box-shadow .14s ease; }
.conch-num-wrap:focus-within { border-color: var(--ocean-500); box-shadow: var(--focus-ring); }
.conch-num-wrap .conch-field { width: 100%; }
.conch-model-wrap { flex-shrink: 0; width: 212px; border: 1px solid var(--line-2); border-radius: var(--radius-sm); background: rgba(8, 21, 33, .75); transition: border-color .14s ease, box-shadow .14s ease; }
.conch-model-wrap:focus-within { border-color: var(--ocean-500); box-shadow: var(--focus-ring); }
.conch-model-wrap .conch-field { width: 100%; }
.conch-actions { margin-top: 14px; }
.conch-demo-note { border-left: 2px solid rgba(233, 196, 122, .55); padding-left: 9px; color: var(--pearl-300); }
@media (max-width: 440px) { .conch-field-row { align-items: flex-start; flex-direction: column; gap: 8px; } .conch-secret-wrap, .conch-model-wrap { width: 100%; } .conch-secret-wrap .conch-field { width: 100%; } }

.metric-card { padding: 6px 18px 16px; }
.metric-row { min-height: 50px; display: flex; align-items: center; justify-content: space-between; gap: 16px; }
.metric-row + .metric-row { border-top: 1px solid var(--line-1); }
.metric-value { flex-shrink: 0; min-width: 96px; text-align: right; font: 600 12.5px/1.3 var(--font-ui); color: var(--salt-100); font-variant-numeric: tabular-nums; }
.sparkline { display: block; width: 100%; height: 56px; margin: 8px 0 10px; background: rgba(8, 21, 33, .65); border: 1px solid var(--line-1); border-radius: var(--radius-md); }
.spark-cpu { fill: none; stroke: var(--ocean-500); stroke-width: 1.8; vector-effect: non-scaling-stroke; shape-rendering: crispEdges; stroke-linejoin: round; stroke-linecap: round; }
.spark-memory { fill: none; stroke: var(--pearl-300); stroke-width: 1.5; stroke-dasharray: 4 3; vector-effect: non-scaling-stroke; shape-rendering: crispEdges; stroke-linecap: round; }
.spark-disk { fill: none; stroke: var(--tide-400); stroke-width: 1.2; stroke-dasharray: 2 3; vector-effect: non-scaling-stroke; shape-rendering: crispEdges; opacity: .9; }
.spark-legend { display: flex; flex-wrap: wrap; gap: 14px; font: 500 11px var(--font-ui); color: var(--tide-300); }
.spark-legend span { display: inline-flex; align-items: center; gap: 6px; }
.spark-legend i { display: inline-block; width: 8px; height: 8px; border: 0; border-radius: 2px; background: var(--ocean-500); }
.spark-legend .key-memory { background: var(--pearl-300); }
.spark-legend .key-disk { background: var(--tide-400); }

.set-actions { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; margin-top: 14px; }
.set-btn { background: var(--ocean-500); color: var(--abyss-950); border: 1px solid rgba(255, 255, 255, .14); border-radius: var(--radius-sm); padding: 8px 15px; font: 600 12px var(--font-ui); letter-spacing: .01em; box-shadow: 0 1px 2px rgba(2, 10, 18, .4), inset 0 1px 0 rgba(255, 255, 255, .25); transition: background .14s ease, transform .1s ease, border-color .14s ease, color .14s ease; }
.set-btn:hover:not(:disabled) { background: var(--ocean-400); }
.set-btn:active:not(:disabled) { transform: translateY(1px); }
.set-btn.ghost { background: rgba(24, 54, 74, .55); color: var(--salt-100); border-color: var(--line-2); box-shadow: none; }
.set-btn.ghost:hover:not(:disabled) { background: rgba(24, 54, 74, .95); border-color: rgba(140, 217, 209, .38); color: var(--salt-100); }
.result-line { margin: 9px 1px 0; min-height: 17px; font: 400 11px/1.7 var(--font-ui); color: var(--reef-300); overflow-wrap: anywhere; }
.result-line:empty { display: none; }

.clip-card { padding: 0 18px 10px; }
.clip-pause { min-height: 62px; }
.clip-state { font: 500 11px var(--font-ui); color: var(--reef-300); letter-spacing: .01em; }
.clip-list { list-style: none; margin: 0; padding: 0; max-height: 188px; overflow-y: auto; scrollbar-width: thin; scrollbar-color: rgba(140, 217, 209, .25) transparent; }
.clip-row { display: flex; align-items: center; gap: 8px; padding: 10px 0; border-top: 1px solid var(--line-1); min-width: 0; }
.clip-text { flex: 1; min-width: 0; }
.clip-text p { margin: 0; font: 400 12.5px/1.55 var(--font-ui); color: var(--salt-200); overflow-wrap: anywhere; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.clip-text span { display: block; margin-top: 3px; font: 400 10.5px/1.3 var(--font-ui); color: var(--tide-400); letter-spacing: .02em; }
.clip-action { flex-shrink: 0; border: 1px solid var(--line-2); background: rgba(24, 54, 74, .5); color: var(--salt-100); border-radius: var(--radius-xs); padding: 5px 10px; font: 500 11px var(--font-ui); transition: background .14s ease, border-color .14s ease, color .14s ease; }
.clip-action:hover:not(:disabled) { background: var(--ocean-tint); border-color: rgba(84, 185, 211, .5); color: #cdeff7; }
.clip-action.quiet { border-color: transparent; background: transparent; color: var(--tide-300); }
.clip-action.quiet:hover:not(:disabled) { color: var(--coral-400); background: var(--coral-tint); border-color: rgba(240, 138, 114, .35); }
.clip-empty { padding: 14px 4px 8px; font: 400 11px/1.7 var(--font-ui); color: var(--tide-400); border-top: 1px solid var(--line-1); }

.storage-card { padding: 15px 18px; }
.storage-line { margin: 0; font: 400 12px/1.7 var(--font-ui); color: var(--salt-200); overflow-wrap: anywhere; }
.companion-line { margin: 13px 0; font: 400 12px/1.75 var(--font-ui); color: var(--salt-200); overflow-wrap: anywhere; }
.species-manage-row { margin: 14px 0 4px; padding: 12px 0; border-top: 1px solid var(--line-1); display: flex; align-items: center; gap: 12px; justify-content: space-between; }
.species-manage-row .micro { margin: 0; flex: 1; }
.species-manage-btn { flex-shrink: 0; }
.storage-note { margin: 7px 0 0; }
.set-footer { padding: 0 16px; display: flex; justify-content: space-between; align-items: center; gap: 10px; border-top: 1px solid var(--line-1); background: rgba(8, 21, 33, .72); }
.save-state { font: 400 10.5px var(--font-ui); color: var(--tide-300); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.version { font: 400 10.5px var(--font-ui); color: var(--tide-400); letter-spacing: .02em; white-space: nowrap; }
.version b { font: 500 9px/1 var(--font-pixel); letter-spacing: 1px; color: var(--ocean-400); margin-right: 6px; }

@media (max-width: 680px) {
  .set-header-note { display: none; }
  .set-x { margin-left: auto; }
  .set-shell { grid-template-columns: 124px minmax(0, 1fr); }
  .set-nav { padding: 10px 8px; }
  .set-nav-btn { padding: 8px 8px 7px 12px; }
  .set-nav-btn small { display: none; }
  .set-body { padding: 16px 16px 26px; }
  .conch-field-row { align-items: flex-start; flex-direction: column; gap: 8px; }
  .conch-secret-wrap, .conch-model-wrap { width: 100%; }
  .conch-secret-wrap .conch-field { width: 100%; }
}
`;
