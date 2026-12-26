import { clampResidentSelection, MAX_MIXED_SPECIES, residentRoster, SPECIES_GROUPS, type ClipboardEntry, type ClipboardState, type ConchFailure, type ConchStatus, type KoiState, type MemoryRelief, type MetricPoint, type ResidentSelection, type ResidentSpecies, type Settings, type Snapshot } from '../app/domain/model';
import * as bridge from '../app/domain/bridge';
import { describeResidentSelection, SPECIES_LABELS, creatureDesign, creaturePix } from '../app/theme/art';
import { emblemSvg } from '../app/theme/logo';
import { el, ICON } from '../app/lib/dom';
import { clipTime, describeRelief, formatBytes, percentText, sparklinePath } from '../app/domain/status';
import { KOI_STAGE_LABELS, koiCountdownText, koiQualified, koiStage, type KoiStage } from '../app/domain/ascension';
import { formatDuration, localDay, type CompanionState } from '../app/domain/companion';
import { knownReadings, THERMAL_LABELS } from '../app/domain/habitat';
import { getSystemLanguages, locale, localeLabel, onLocaleChange, resolveLocale, setLanguagePreference, t } from '../app/i18n';
import { applySoundPreset, SOUND_PRESETS, updateSoundChannel, type SoundMix } from '../app/domain/sound';

const copy = {
  sound: ['细小的水声', '喂食时的一粒气泡，和一点轻轻的水流。', '仅在开启后播放，默认静音。'],
  reducedMotion: ['减少动态', '鱼群、水波与切换界面保持安静。', '使用较少动画，仍可手动喂食和触摸。'],
  contextHint: ['知道我在认真工作', '只借用前台应用类别，不读取窗口标题。', '常驻感知为后续功能；不会默认开启。'],
  keepAwake: ['让屏幕多亮一会儿', '赏鱼时暂缓显示器休眠。', '不会修改你的系统节能设置。'],
  autoStart: ['开机时想起这片水', '登录后在桌面右下角留一盏窗。', '由系统的登录项目管理。'],
  wear: ['窗外穿过的天气', '下雨或有风的时候，水面也换一种呼吸。', '仅作用于视觉，不同步系统位置。'],
} as const;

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
  const titlebar = el('header', { class: 'set-titlebar' });
  const mark = el('span', { class: 'set-mark', 'aria-hidden': 'true' }); mark.innerHTML = emblemSvg(48);
  titlebar.append(el('div', { class: 'set-lockup' }, [mark, el('div', {}, [el('span', { class: 'eyebrow' }, ['LANTERN TIDE  /  YOUR LITTLE TIDE']), el('strong', {}, ['日常与设置'])])]), el('span', { class: 'layers' }));
  const close = el('button', { class: 'set-x', type: 'button', 'aria-label': '保存在本次变更并关闭设置' }); close.innerHTML = ICON('close'); close.title = '关闭设置'; close.addEventListener('click', () => void bridge.windowAction('close')); titlebar.append(close);
  const content = el('div', { class: 'set-body' });
  const intro = el('section', { class: 'set-intro' }, [el('span', { class: 'intro-index' }, [el('b', {}, ['01']), ' / 呼吸之间']), el('h1', {}, ['给水里的伙伴留个位置，', el('br'), '也给自己的注意力留一点。']), el('p', {}, ['一片放在窗角的桌面水域。养一条鱼，或养一小群同种、混养的伙伴；龙鲤养满 1 小时跃过龙门，守护龙「阿曜」才会来。然后看看窗外今天的样子。'])]);
  content.append(intro);
  const saveState = el('span', { class: 'save-state', role: 'status' }, ['偏好只保存在这台电脑。']);
  const commit = (change?: () => void) => { change?.(); saveState.textContent = '已记下，下一次打开时仍在这里。'; void bridge.saveSettings(settings); };
  const switchFor = (label: string, key: keyof Settings, subtitle: string) => {
    const input = el('input', { type: 'checkbox', role: 'switch', checked: settings[key] === true, 'aria-label': label });
    input.addEventListener('change', () => commit(() => { Object.assign(settings, { [key]: input.checked }); }));
    return el('div', { class: 'set-line' }, [el('div', {}, [el('span', { class: 'set-label' }, [label]), el('small', {}, [subtitle])]), el('label', { class: 'switch' }, [input, el('span')])]);
  };
  const rowGroup = el('div', { class: 'set-card' });
  rowGroup.append(switchFor(copy.sound[0], 'sound', copy.sound[1]), switchFor(copy.reducedMotion[0], 'reducedMotion', copy.reducedMotion[1]));
  // Tide Audio: five procedural local tracks, never files or microphone input.
  const mixer = el('div', { class: 'tide-audio-mixer' });
  const presetRow = el('div', { class: 'mixer-presets', role: 'radiogroup', 'aria-label': '潮声预设' });
  const presetInputs: { id: SoundMix['preset']; input: HTMLInputElement; label: HTMLSpanElement }[] = [];
  for (const preset of SOUND_PRESETS) {
    const input = el('input', { type: 'radio', name: 'sound-preset', value: preset.id });
    const label = el('span', {}, [preset.label]);
    input.addEventListener('change', () => { if (!input.checked) return; commit(() => { settings = { ...settings, soundMix: applySoundPreset(settings.soundMix, preset.id) }; refreshMixer(); }); });
    presetInputs.push({ id: preset.id, input, label });
    presetRow.append(el('label', { class: 'mixer-preset' }, [input, label]));
  }
  const channelDefs: readonly { key: 'current' | 'rain' | 'bubbles' | 'warm' | 'piano' | 'master'; zh: string; en: string }[] = [
    { key: 'current', zh: '深海暗流', en: 'Deep current' }, { key: 'rain', zh: '水面雨滴', en: 'Rain on water' }, { key: 'bubbles', zh: '气泡咕噜', en: 'Bubble drift' },
    { key: 'warm', zh: '暖噪', en: 'Warm noise' }, { key: 'piano', zh: '稀疏琴音', en: 'Sparse keys' }, { key: 'master', zh: '总音量', en: 'Master' },
  ];
  const sliders: { key: typeof channelDefs[number]['key']; input: HTMLInputElement; output: HTMLOutputElement; def: typeof channelDefs[number] }[] = [];
  for (const def of channelDefs) {
    const input = el('input', { type: 'range', min: 0, max: 100, step: 1, value: settings.soundMix[def.key], 'aria-label': def.zh });
    const output = el('output', {}, [`${settings.soundMix[def.key]}`]);
    input.addEventListener('input', () => { settings = { ...settings, soundMix: updateSoundChannel(settings.soundMix, def.key, Number(input.value)) }; output.textContent = input.value; refreshMixer(); });
    input.addEventListener('change', () => commit());
    sliders.push({ key: def.key, input, output, def });
    mixer.append(el('label', { class: `mixer-channel mixer-${def.key}` }, [el('span', { class: 'mixer-name' }, [def.zh]), input, output]));
  }
  const warmSource = el('select', { class: 'mixer-source', 'aria-label': '暖噪材质' }, [el('option', { value: 'fire' }, ['篝火']), el('option', { value: 'tape' }, ['老式磁带'])]);
  warmSource.addEventListener('change', () => commit(() => { settings = { ...settings, soundMix: { ...settings.soundMix, warmSource: warmSource.value === 'tape' ? 'tape' : 'fire', preset: 'custom' } }; }));
  const feedbackInput = el('input', { type: 'checkbox', role: 'switch', checked: settings.soundMix.feedback, 'aria-label': '交互轻响' });
  feedbackInput.addEventListener('change', () => commit(() => { settings = { ...settings, soundMix: { ...settings.soundMix, feedback: feedbackInput.checked } }; }));
  const feedback = el('div', { class: 'set-line mixer-feedback' }, [el('div', {}, [el('span', { class: 'set-label' }, ['交互轻响']), el('small', {}, ['保留喂食与气泡等事件音；关闭后只剩环境声。'])]), el('label', { class: 'switch' }, [feedbackInput, el('span')])]);
  const refreshMixer = (): void => {
    const mix = settings.soundMix;
    for (const preset of presetInputs) { preset.input.checked = mix.preset === preset.id; preset.label.textContent = locale() === 'en' ? ({ 'fine-water': 'Fine water', 'deep-sea': 'Deep sea', 'rain-night': 'Rain night', 'writing': 'Writing', 'warm-light': 'Warm light' } as Record<string, string>)[preset.id]! : SOUND_PRESETS.find(item => item.id === preset.id)!.label; }
    for (const slider of sliders) { slider.input.value = String(mix[slider.key]); slider.input.setAttribute('aria-label', locale() === 'en' ? slider.def.en : slider.def.zh); slider.output.textContent = String(mix[slider.key]); }
    warmSource.value = mix.warmSource; feedbackInput.checked = mix.feedback;
  };
  const mixerCard = el('div', { class: 'set-card mixer-card' }, [el('div', { class: 'mixer-head' }, [el('span', { class: 'set-label' }, ['潮声混音']), el('label', { class: 'mixer-source-label' }, ['暖噪材质', warmSource]), feedback]), presetRow, mixer]);
  onLocaleChange(refreshMixer);
  refreshMixer();
  rowGroup.append(mixerCard);
  content.append(el('section', { class: 'set-section' }, [el('div', { class: 'set-kicker' }, [el('span', {}, ['水声与动作']), el('span', { class: 'kicker-count' }, ['AQUARIUM'])]), rowGroup]));
  // Size is a radio group rather than a switch: two integer-pixel presets, applied at once.
  const sizes: readonly (readonly [string, number])[] = [['桌宠', 0.5], ['标准', 1]];
  const sizeChoices = el('div', { class: 'size-choices', role: 'radiogroup', 'aria-label': '鱼缸大小' });
  for (const [label, value] of sizes) {
    const input = el('input', { type: 'radio', name: 'tank-scale', value: String(value), checked: Math.abs(settings.tankScale - value) < .01 });
    input.addEventListener('change', () => {
      if (!input.checked) return;
      commit(() => { Object.assign(settings, { tankScale: value }); });
      void bridge.setTankScale(value).catch(e => { saveState.textContent = `没能调整窗口：${String(e)}`; });
    });
    sizeChoices.append(el('label', { class: 'size-choice' }, [input, el('span', {}, [label])]));
  }
  const sizeCard = el('div', { class: 'set-card' }, [el('div', { class: 'set-line' }, [
    el('div', {}, [el('span', { class: 'set-label' }, ['放在桌角的大小']), el('small', {}, ['桌宠最省地方；标准是完整的一扇窗。'])]), sizeChoices])]);
  content.append(el('section', { class: 'set-section' }, [el('div', { class: 'set-kicker' }, [el('span', {}, ['鱼缸大小']), el('span', { class: 'kicker-count' }, ['SIZE'])]), sizeCard]));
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
    switchFor('剪贴板快捷处理', 'clipboardQuick', '开启后，新复制的报错、英文段落或长文会出现一个小气泡；只有点击后才会发给海螺。'),
    switchFor('文字浮游生物', 'typingCompanion', '需要系统辅助功能权限；只累计约 500 次普通输入动作，不读取字符、不保存键值、不联网。'),
    fishWhisperRow,
    fishModelRow,
  );
  content.append(el('section', { class: 'set-section' }, [el('div', { class: 'set-kicker' }, [el('span', {}, ['界面']), el('span', { class: 'kicker-count' }, ['INTERFACE'])]), interfaceCard]));
  // ---- Companion: how long the tank has been open, and on how many days ----
  const companionLine = el('p', { class: 'companion-line', role: 'status' }, ['正在读取陪伴记录……']);
  content.append(el('section', { class: 'set-section' }, [el('div', { class: 'set-kicker' }, [el('span', {}, ['陪伴']), el('span', { class: 'kicker-count' }, ['COMPANION'])]), el('div', { class: 'set-card' }, [companionLine, el('p', { class: 'micro' }, ['只统计鱼缸开着、看得见水面的时候。'])])]));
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
  content.append(el('section', { class: 'set-section species-section' }, [
    el('div', { class: 'set-kicker' }, [el('span', {}, ['缸里的居民']), el('span', { class: 'kicker-count' }, ['RESIDENTS'])]),
    residentsCard,
    el('div', { class: 'species-manage-row' }, [
      el('p', { class: 'micro' }, ['成长、分支、成就与自创物种在独立的「物种志」里管理；这里只选择当前鱼缸的居民。']),
      (() => { const manage = el('button', { type: 'button', class: 'set-btn species-manage-btn' }, ['打开物种志']); manage.addEventListener('click', () => void bridge.openSpeciesWindow().catch(e => { saveState.textContent = String(e); })); return manage; })(),
    ]),
    el('p', { class: 'micro' }, ['单条与多条会立刻重建缸里的居民，喂食、点水和夜间作息照常。守护龙「阿曜」要先靠龙鲤跃龙门解锁；龙鲤不占混养名额。']),
  ]));
  const future = el('div', { class: 'future-card' });
  for (const key of ['contextHint', 'keepAwake', 'autoStart'] as const) {
    const check = el('input', { type: 'checkbox', role: 'switch', checked: settings[key], disabled: true, 'aria-label': copy[key][0] + '（即将开放）' });
    future.append(el('div', { class: 'future-line' }, [el('div', {}, [el('span', { class: 'set-label' }, [copy[key][0], el('em', {}, ['待接入'])]), el('small', {}, [copy[key][1]])]), el('label', { class: 'switch' }, [check, el('span')])]));
  }
  content.append(el('section', { class: 'set-section' }, [el('div', { class: 'set-kicker' }, [el('span', {}, ['与电脑的默契']), el('span', { class: 'kicker-count' }, ['CAPABILITIES'])]), future, el('p', { class: 'micro' }, ['这些开关暂未生效，不会被悄悄打开。']) ]));
  const city = el('input', { class: 'city-input', name: 'city', type: 'text', maxlength: 48, autocomplete: 'off', placeholder: '城市，如 Hangzhou / 杭州', value: settings.forecastCity, 'aria-label': '天气查询城市' });
  const button = el('button', { type: 'submit', class: 'forecast-button' }, ['看看窗外']);
  const result = el('p', { class: 'forecast-result', role: 'status' }, [env.hint ?? '联网查询一次风雨；不保存位置。']);
  const form = el('form', { class: 'forecast-form' }, [city, button]); form.addEventListener('submit', event => { event.preventDefault(); button.disabled = true; result.textContent = '在听那边的天气……'; void bridge.getWeather(city.value.trim() || null).then(async e => { settings = { ...settings, forecastCity: city.value.trim() }; result.textContent = e.hint ? `${e.hint} · 水面的天气已经换了。` : '窗外回到此刻的天空。'; await bridge.saveSettings(settings); }).catch(e => result.textContent = String(e)).finally(() => { button.disabled = false; }); });
  content.append(el('section', { class: 'set-section weather-section' }, [el('div', { class: 'set-kicker' }, [el('span', {}, ['窗外的天气']), el('span', { class: 'kicker-count' }, ['WEATHER'])]), el('p', { class: 'micro' }, ['手动选择城市并查询。出门时带上伞，回家时看看鱼。']), form, result]));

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
    el('p', { class: 'micro' }, ['密钥只保存在本机（正式版存入系统钥匙串，开发构建存入权限 0600 的本地文件）；你填写的文字与图片会发送到上方 Base URL，并按该服务的规则计费与处理数据。潮汐窗本身不保存对话，也不限制服务商是否留存日志；请只填写你信任的地址。']),
    el('p', { class: 'micro conch-demo-note', hidden: true }, ['浏览器预览仅为演示：不接收真实密钥，也不直连外部服务。请到桌面版配置。']),
  ]);
  const conchSection = el('section', { class: 'set-section conch-section' }, [
    el('div', { class: 'set-kicker' }, [el('span', {}, ['海螺与模型']), el('span', { class: 'kicker-count' }, ['CONCH'])]),
    conchCard,
  ]);
  content.append(conchSection);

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
    conchSection.scrollIntoView({ block: 'start' });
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
  content.append(el('section', { class: 'set-section system-section' }, [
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
  content.append(el('section', { class: 'set-section clipboard-section' }, [
    el('div', { class: 'set-kicker' }, [el('span', {}, ['剪切板']), clipStateLine]),
    el('div', { class: 'set-card clip-card' }, [clipPauseRow, clipList]),
    el('div', { class: 'set-actions' }, [clipClearButton, clipClearSystemButton]),
    clipLine,
    el('p', { class: 'micro' }, ['只记录纯文本：单条不超过 64 KB、最多 200 条，重复内容会置顶；密码管理器标记为隐藏/临时的内容会被跳过。历史存在本机 SQLite，可随时暂停或清空。']),
  ]));

  // ---- Local SQLite footprint ----
  const storageLine = el('p', { class: 'storage-line', role: 'status' }, ['正在读取本机数据占用……']);
  content.append(el('section', { class: 'set-section storage-section' }, [
    el('div', { class: 'set-kicker' }, [el('span', {}, ['本机数据']), el('span', { class: 'kicker-count' }, ['SQLITE'])]),
    el('div', { class: 'set-card storage-card' }, [storageLine, el('p', { class: 'micro storage-note' }, ['设置仍在 aquarium.json；系统采样、剪切板历史与文件中转记录保存在本机 SQLite。潮汐匣重启后会恢复引用与已存入的副本；若系统清理了应用缓存，副本会退回“仅引用”，原件始终不动。'])]),
  ]));

  content.append(el('footer', { class: 'set-footer' }, [saveState, el('span', { class: 'version' }, [el('b', {}, ['TIDE 0.2.1']), '/ 像素礁石'])]));
  root.append(titlebar, content);
  // Reserve native titlebar drag space. Text selection remains available in the city field.
  titlebar.addEventListener('pointerdown', event => { if (event.target === titlebar || (event.target as HTMLElement).closest('.set-lockup,.layers')) void bridge.windowAction('drag'); });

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
/* ---- Settings window: deep-sea pixel control panel (same palette as the tank HUD) ---- */
html[data-view='settings'] body { background-image: linear-gradient(90deg, #ffffff07 1px, transparent 1px), linear-gradient(#ffffff07 1px, transparent 1px); background-size: 16px 16px; }

.set-titlebar { height: 84px; margin: 0 28px; display: flex; align-items: center; border-bottom: 2px solid var(--sea-600); box-shadow: 0 2px 0 #04161b; gap: 12px; user-select: none; position: relative; }
.set-titlebar::after { content: ''; position: absolute; left: 0; right: 0; bottom: -6px; height: 2px; background: repeating-linear-gradient(90deg, var(--sea-700) 0 4px, transparent 4px 8px); }
.set-lockup { display: flex; align-items: center; gap: 12px; }
.set-mark { display: block; width: 48px; height: 48px; flex-shrink: 0; line-height: 0; }
.set-mark .brand-mark { display: block; width: 48px; height: 48px; }
.eyebrow { font: 400 8px/1.4 var(--font-pixel); letter-spacing: 1px; display: block; color: var(--mint-300); margin-bottom: 4px; white-space: nowrap; }
.set-lockup strong { font-family: var(--font-ui); font-weight: 600; font-size: 18px; letter-spacing: 2px; color: var(--cream-100); }
.layers { margin-left: auto; display: block; width: 22px; height: 22px; opacity: .72; background: radial-gradient(circle at 50% 20%, var(--gold-300) 2px, transparent 2.5px), linear-gradient(var(--gold-300), var(--gold-300)) 50% 56% / 20px 2px no-repeat, linear-gradient(var(--gold-300), var(--gold-300)) 50% 82% / 12px 2px no-repeat; transform: rotate(180deg); }
.set-x { align-self: flex-start; margin-top: 18px; margin-left: 6px; width: 30px; height: 30px; padding: 0; display: grid; place-items: center; border: 2px solid var(--sea-600); background: var(--sea-850); color: var(--cream-200); border-radius: 0; box-shadow: 2px 2px 0 var(--sea-950); }
.set-x .icon { width: 16px; height: 16px; display: block; }
.set-x:hover { background: var(--gold-300); border-color: var(--gold-200); color: var(--sea-900); }
.set-x:active { transform: translate(1px, 1px); box-shadow: 1px 1px 0 var(--sea-950); }
.set-body { padding: 30px 30px 0; height: calc(100% - 84px); overflow: auto; scrollbar-width: thin; scrollbar-color: var(--sea-500) transparent; }
.set-body::-webkit-scrollbar { width: 8px; }
.set-body::-webkit-scrollbar-track { background: transparent; }
.set-body::-webkit-scrollbar-thumb { background: var(--sea-600); border: 2px solid var(--sea-900); }

.set-intro { position: relative; }
.intro-index { display: inline-flex; align-items: baseline; gap: 6px; color: var(--gold-300); letter-spacing: 1px; font: 10px var(--font-ui); }
.intro-index b { font: 400 9px/1 var(--font-pixel); letter-spacing: 1px; }
.set-intro h1 { font: 600 26px/1.56 var(--font-ui); letter-spacing: 1px; margin: 12px 0 6px; color: var(--cream-100); text-shadow: 2px 2px 0 var(--sea-950); }
.set-intro p { color: var(--mist-300); font: 12px/1.85 var(--font-ui); margin: 4px 0 0; }

.set-section { margin-top: 26px; }
.set-kicker { display: flex; align-items: center; justify-content: space-between; gap: 10px; border-bottom: 2px solid var(--sea-700); margin-bottom: 10px; padding-bottom: 8px; color: var(--cream-100); font: 600 13px var(--font-ui); letter-spacing: 1px; }
.set-kicker > span:first-child { display: inline-flex; align-items: center; gap: 8px; }
.set-kicker > span:first-child::before { content: ''; width: 8px; height: 8px; flex-shrink: 0; background: var(--gold-300); box-shadow: 2px 2px 0 var(--gold-700); }
.kicker-count { font: 400 8px/1 var(--font-pixel); color: var(--mint-300); letter-spacing: 1.3px; opacity: .9; white-space: nowrap; }

.set-card { position: relative; background: var(--sea-850); border: 2px solid var(--sea-700); border-radius: 0; padding: 0 16px; box-shadow: 4px 4px 0 var(--sea-950), inset 0 2px 0 #ffffff0a; }
.set-line, .future-line { min-height: 62px; display: flex; gap: 16px; align-items: center; justify-content: space-between; }
.set-line + .set-line, .future-line + .future-line { border-top: 1px solid #245561; }
.language-row { align-items: flex-start; padding: 13px 0; }
.language-row > div:first-child { min-width: 0; flex: 1; }
.language-choices { align-self: center; }
.language-choices .size-choice span { padding: 7px 10px; white-space: nowrap; }
.mixer-card { padding-bottom: 12px; }
.mixer-head { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px; padding: 11px 0 7px; }
.mixer-head > .set-label { margin-right: auto; }
.mixer-source-label { display: inline-flex; align-items: center; gap: 6px; font: 10px var(--font-ui); color: var(--mist-300); }
.mixer-source { border: 2px solid var(--sea-600); background: var(--sea-950); color: var(--cream-100); padding: 4px 6px; font: 10px var(--font-ui); border-radius: 0; }
.mixer-feedback { min-height: 42px; width: 100%; border-top: 1px solid #245561; padding: 7px 0; }
.mixer-presets { display: flex; flex-wrap: wrap; gap: 5px; padding: 0 0 9px; }
.mixer-preset { position: relative; cursor: pointer; }
.mixer-preset input { position: absolute; inset: 0; opacity: 0; margin: 0; cursor: pointer; }
.mixer-preset span { display: block; padding: 5px 8px; border: 2px solid var(--sea-600); background: var(--sea-950); color: var(--mist-300); font: 9.5px/1 var(--font-ui); white-space: nowrap; }
.mixer-preset input:checked + span { color: var(--sea-900); background: var(--gold-300); border-color: var(--gold-200); font-weight: 700; }
.mixer-preset input:focus-visible + span { outline: 2px solid var(--gold-200); outline-offset: 2px; }
.tide-audio-mixer { border-top: 1px solid #245561; padding: 5px 0 0; }
.mixer-channel { display: grid; grid-template-columns: 78px minmax(0, 1fr) 30px; gap: 8px; align-items: center; min-height: 27px; }
.mixer-name { font: 10px var(--font-ui); color: var(--cream-200); }
.mixer-channel input[type='range'] { width: 100%; accent-color: var(--gold-300); }
.mixer-channel output { text-align: right; font: 9px var(--font-pixel); color: var(--mint-300); }
html[data-font='latin'] .mixer-channel { grid-template-columns: 96px minmax(0, 1fr) 30px; }
html[data-font='latin'] .set-intro h1, html[data-font='latin'] .set-intro p, html[data-font='latin'] .set-line, html[data-font='latin'] .set-kicker { letter-spacing: .15px; }
.set-label { display: flex; align-items: center; gap: 8px; font: 550 13px/1.5 var(--font-ui); color: var(--cream-100); letter-spacing: .3px; }
.set-card small, .future-line small { display: block; margin-top: 4px; font: 10.5px/1.6 var(--font-ui); color: var(--mist-300); }

.switch { display: inline-flex; flex-shrink: 0; width: 40px; height: 22px; position: relative; }
.switch input { appearance: none; margin: 0; width: 40px; height: 22px; border-radius: 0; background: var(--sea-950); border: 2px solid var(--sea-600); position: absolute; inset: 0; cursor: pointer; transition: background .12s steps(2), border-color .12s; }
.switch input::after { content: ''; position: absolute; left: 3px; top: 3px; width: 12px; height: 12px; border-radius: 0; background: var(--mist-400); box-shadow: 1px 1px 0 #04161b; transition: transform .12s steps(3), background .12s; }
.switch input:checked { background: #1c6b5d; border-color: var(--mint-300); }
.switch input:checked::after { transform: translateX(18px); background: var(--gold-200); }
.switch input:disabled { opacity: .4; cursor: default; }

.size-choices { display: inline-flex; flex-shrink: 0; border: 2px solid var(--sea-600); background: var(--sea-950); box-shadow: 2px 2px 0 var(--sea-950); }
.size-choice { position: relative; display: inline-flex; }
.size-choice + .size-choice { border-left: 2px solid var(--sea-600); }
.size-choice input { appearance: none; margin: 0; position: absolute; inset: 0; cursor: pointer; }
.size-choice input:focus-visible { outline: none; }
.size-choice span { padding: 7px 13px; font: 12px var(--font-ui); color: var(--mist-300); pointer-events: none; }
.size-choice input:checked + span { background: var(--gold-300); color: var(--sea-900); font-weight: 600; box-shadow: inset 0 -3px 0 var(--gold-700); }
.size-choice input:focus-visible + span { outline: 2px solid var(--gold-200); outline-offset: -2px; }

.species-section { margin-top: 26px; }
.residents-card { background: var(--sea-850); border: 2px solid var(--sea-700); border-radius: 0; padding: 0 16px 14px; box-shadow: 4px 4px 0 var(--sea-950), inset 0 2px 0 #ffffff0a; }
.resident-mode-row { min-height: 64px; display: flex; align-items: center; justify-content: space-between; gap: 16px; border-bottom: 1px solid #245561; }
.resident-mode-row small { display: block; margin-top: 4px; max-width: 270px; font: 10px/1.6 var(--font-ui); color: var(--mist-300); }
.species-group { padding: 10px 0 2px; }
.species-group + .species-group { border-top: 1px solid #245561; }
.species-group-label { display: inline-flex; align-items: baseline; gap: 7px; font: 600 11px var(--font-ui); color: var(--mint-300); letter-spacing: .5px; }
.species-group-label em { font: 400 8px/1 var(--font-pixel); color: var(--gold-300); letter-spacing: 1.2px; }
.species-note { margin: 6px 0 2px; font: 10.5px/1.6 var(--font-ui); color: var(--mist-300); }
.species-chip:has(input:disabled) { opacity: .55; cursor: not-allowed; }
.species-chips { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px; }
.species-chip { position: relative; display: flex; align-items: center; gap: 6px; padding: 4px 8px 4px 5px; background: var(--sea-950); border: 2px solid var(--sea-700); border-radius: 0; cursor: pointer; transition: border-color .1s, background .1s; }
.species-chip:hover { background: var(--sea-800); border-color: var(--sea-500); }
.species-chip:has(input:checked) { background: var(--sea-800); border-color: var(--gold-300); box-shadow: 2px 2px 0 var(--gold-700); }
.species-chip:has(input:focus-visible) { outline: 2px solid var(--gold-200); outline-offset: 2px; }
.species-chip input { position: absolute; inset: 0; width: 100%; height: 100%; margin: 0; opacity: 0; cursor: pointer; }
.chip-art { display: block; flex-shrink: 0; line-height: 0; }
.chip-art canvas { display: block; image-rendering: pixelated; }
.chip-copy { display: flex; flex-direction: column; gap: 1px; line-height: 1.25; }
.chip-copy strong { font: 550 11px var(--font-ui); color: var(--cream-100); white-space: nowrap; }
.chip-copy small { display: block; font: 9px var(--font-ui); color: var(--mist-400); white-space: nowrap; }
.resident-preview { margin-top: 12px; padding: 9px 10px; display: flex; flex-wrap: wrap; align-items: center; gap: 12px; background: var(--sea-950); border: 2px solid var(--sea-700); border-radius: 0; box-shadow: inset 0 0 0 2px #04151a; }
.preview-art { display: flex; align-items: center; flex: 0 1 auto; min-width: 0; line-height: 0; }
.art-row { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; line-height: 0; }
.art-row canvas, .preview-art canvas { display: block; image-rendering: pixelated; }
.resident-preview-copy { flex: 1 1 190px; min-width: 190px; }
.preview-title { display: block; font: 600 12px/1.5 var(--font-ui); color: var(--cream-100); letter-spacing: .2px; overflow-wrap: anywhere; }
.preview-note { display: block; margin-top: 2px; font: 10px/1.6 var(--font-ui); color: var(--mist-300); }
.koi-replay-row { margin-top: 10px; padding: 10px 12px; display: flex; flex-wrap: wrap; align-items: center; gap: 12px; background: #f2ca8410; border: 2px solid #f2ca8466; box-shadow: inset 0 0 0 2px #04151a; }
.koi-replay-row[hidden] { display: none; }
.koi-replay-copy { flex: 1 1 230px; min-width: 0; }
.koi-replay-line { margin: 4px 0 0; font: 10.5px/1.6 var(--font-ui); color: var(--mist-300); }
.koi-replay-btn { flex-shrink: 0; white-space: nowrap; }
@media (max-width: 440px) { .resident-mode-row { align-items: flex-start; flex-direction: column; padding: 10px 0; gap: 8px; } }

.future-card { background: #0c2830; border: 2px dashed var(--sea-600); border-radius: 0; padding: 0 16px; }
.future-line .set-label { color: var(--mist-400); }
.future-line small { color: #6f9188; }
.set-label em { background: #234b54; color: var(--gold-300); border: 1px solid #3d737c; border-radius: 0; font: normal 9px/1.3 var(--font-ui); padding: 2px 5px; letter-spacing: .8px; }
.micro { font: 10.5px/1.8 var(--font-ui); color: var(--mist-400); margin: 9px 2px 0; }

.weather-section { margin-top: 26px; }
.weather-section .micro { margin: 0 0 10px; }
.forecast-form { display: flex; gap: 8px; }
.city-input { flex: 1; min-width: 0; border: 2px solid var(--sea-600); padding: 9px 12px; background: var(--sea-950); color: var(--cream-100); border-radius: 0; font: 12px var(--font-ui); box-shadow: inset 2px 2px 0 #04151a; }
.city-input::placeholder { color: #6f9188; }
.city-input:focus { border-color: var(--gold-300); }
.forecast-button { background: var(--gold-300); color: var(--sea-900); border: 2px solid var(--gold-200); border-radius: 0; padding: 0 16px; font: 600 12px var(--font-ui); letter-spacing: .5px; box-shadow: 3px 3px 0 var(--gold-700); }
.forecast-button:hover:not(:disabled) { background: var(--gold-200); }
.forecast-button:active:not(:disabled) { transform: translate(2px, 2px); box-shadow: 1px 1px 0 var(--gold-700); }
.forecast-result { margin: 10px 1px 0; min-height: 16px; font: 10.5px/1.65 var(--font-ui); color: var(--mint-300); }

.conch-card { padding: 0 16px 14px; }
.conch-status-row { min-height: 62px; }
.conch-state-badge { flex-shrink: 0; padding: 4px 8px; border: 1px solid var(--sea-600); background: var(--sea-950); color: var(--mist-300); font: 10px/1.4 var(--font-ui); letter-spacing: .2px; }
.conch-state-badge[data-state='connected'] { border-color: var(--mint-300); color: var(--mint-300); background: #0f3a37; }
.conch-state-badge[data-state='needs-check'] { border-color: var(--coral-400); color: var(--coral-400); background: #2a151a; }
.conch-field-row { padding: 12px 0; border-top: 1px solid #245561; display: flex; align-items: center; justify-content: space-between; gap: 14px; }
.conch-field-copy { min-width: 0; }
.conch-field-copy small { max-width: 230px; }
.conch-secret-wrap { display: flex; flex-shrink: 0; border: 2px solid var(--sea-600); background: var(--sea-950); box-shadow: inset 2px 2px 0 #04151a; }
.conch-secret-wrap:focus-within { border-color: var(--gold-300); }
.conch-field { min-width: 0; border: 0; outline: none; padding: 8px 9px; background: transparent; color: var(--cream-100); font: 11.5px var(--font-ui); }
.conch-field::placeholder { color: #6f9188; }
.conch-secret-wrap .conch-field { width: 212px; }
.conch-reveal { flex-shrink: 0; border: 0; border-left: 2px solid var(--sea-600); background: var(--sea-900); color: var(--gold-300); padding: 0 9px; font: 10px var(--font-ui); cursor: pointer; }
.conch-reveal:hover { color: var(--gold-200); background: var(--sea-800); }
.conch-num-wrap { flex-shrink: 0; width: 140px; border: 2px solid var(--sea-600); background: var(--sea-950); box-shadow: inset 2px 2px 0 #04151a; }
.conch-num-wrap:focus-within { border-color: var(--gold-300); }
.conch-num-wrap .conch-field { width: 100%; }
.conch-model-wrap { flex-shrink: 0; width: 212px; border: 2px solid var(--sea-600); background: var(--sea-950); box-shadow: inset 2px 2px 0 #04151a; }
.conch-model-wrap:focus-within { border-color: var(--gold-300); }
.conch-model-wrap .conch-field { width: 100%; }
.conch-actions { margin-top: 12px; }
.conch-demo-note { border-left: 2px solid var(--gold-300); padding-left: 8px; color: var(--gold-200); }
@media (max-width: 440px) { .conch-field-row { align-items: flex-start; flex-direction: column; gap: 8px; } .conch-secret-wrap, .conch-model-wrap { width: 100%; } .conch-secret-wrap .conch-field { width: 100%; } }

.metric-card { padding: 6px 16px 14px; }
.metric-row { min-height: 50px; display: flex; align-items: center; justify-content: space-between; gap: 16px; }
.metric-row + .metric-row { border-top: 1px solid #245561; }
.metric-value { flex-shrink: 0; min-width: 88px; text-align: right; font: 500 12px/1.25 var(--font-ui); color: var(--gold-200); font-variant-numeric: tabular-nums; }
.sparkline { display: block; width: 100%; height: 56px; margin: 6px 0 8px; background: var(--sea-950); border: 2px solid #1c4c56; border-radius: 0; box-shadow: inset 0 0 0 2px #04151a; }
.spark-cpu { fill: none; stroke: var(--mint-300); stroke-width: 1.8; vector-effect: non-scaling-stroke; shape-rendering: crispEdges; stroke-linejoin: miter; stroke-linecap: square; }
.spark-memory { fill: none; stroke: var(--gold-300); stroke-width: 1.5; stroke-dasharray: 4 3; vector-effect: non-scaling-stroke; shape-rendering: crispEdges; }
.spark-disk { fill: none; stroke: #6fa3a8; stroke-width: 1.2; stroke-dasharray: 2 3; vector-effect: non-scaling-stroke; shape-rendering: crispEdges; opacity: .9; }
.spark-legend { display: flex; flex-wrap: wrap; gap: 12px; font: 10px var(--font-ui); color: var(--mist-300); }
.spark-legend span { display: inline-flex; align-items: center; gap: 5px; }
.spark-legend i { display: inline-block; width: 8px; height: 8px; border: 0; background: var(--mint-300); }
.spark-legend .key-memory { background: var(--gold-300); }
.spark-legend .key-disk { background: #6fa3a8; }

.set-actions { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; margin-top: 12px; }
.set-btn { background: var(--gold-300); color: var(--sea-900); border: 2px solid var(--gold-200); border-radius: 0; padding: 8px 14px; font: 600 12px var(--font-ui); letter-spacing: .4px; box-shadow: 3px 3px 0 var(--gold-700); }
.set-btn:hover:not(:disabled) { background: var(--gold-200); }
.set-btn:active:not(:disabled) { transform: translate(2px, 2px); box-shadow: 1px 1px 0 var(--gold-700); }
.set-btn.ghost { background: var(--sea-850); color: var(--gold-300); border-color: var(--sea-500); box-shadow: 3px 3px 0 var(--sea-950); }
.set-btn.ghost:hover:not(:disabled) { background: var(--sea-800); border-color: var(--gold-300); }
.set-btn.ghost:active:not(:disabled) { box-shadow: 1px 1px 0 var(--sea-950); }
.result-line { margin: 9px 1px 0; min-height: 17px; font: 10.5px/1.7 var(--font-ui); color: var(--mint-300); overflow-wrap: anywhere; }
.result-line:empty { display: none; }

.clip-card { padding: 0 16px 10px; }
.clip-pause { min-height: 60px; }
.clip-state { font: 10px var(--font-ui); color: var(--mint-300); letter-spacing: .3px; }
.clip-list { list-style: none; margin: 0; padding: 0 4px 0 0; max-height: 188px; overflow-y: auto; scrollbar-width: thin; scrollbar-color: var(--sea-500) transparent; }
.clip-row { display: flex; align-items: center; gap: 8px; padding: 9px 0; border-top: 1px solid #245561; min-width: 0; }
.clip-text { flex: 1; min-width: 0; }
.clip-text p { margin: 0; font: 11.5px/1.55 var(--font-ui); color: var(--cream-200); overflow-wrap: anywhere; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.clip-text span { display: block; margin-top: 3px; font: 9.5px/1.3 var(--font-ui); color: var(--mist-400); letter-spacing: .3px; }
.clip-action { flex-shrink: 0; border: 2px solid var(--sea-600); background: var(--sea-850); color: var(--gold-300); border-radius: 0; padding: 5px 9px; font: 10.5px var(--font-ui); box-shadow: 2px 2px 0 var(--sea-950); }
.clip-action:hover:not(:disabled) { background: var(--sea-800); border-color: var(--gold-300); }
.clip-action:active:not(:disabled) { transform: translate(1px, 1px); box-shadow: 1px 1px 0 var(--sea-950); }
.clip-action.quiet { border-color: transparent; background: transparent; color: var(--mist-400); box-shadow: none; }
.clip-action.quiet:hover:not(:disabled) { color: var(--coral-400); background: #f07a861a; border-color: #f07a8655; }
.clip-empty { padding: 14px 4px 8px; font: 10.5px/1.7 var(--font-ui); color: var(--mist-400); border-top: 1px solid #245561; }

.storage-card { padding: 14px 16px; }
.storage-line { margin: 0; font: 11.5px/1.7 var(--font-ui); color: var(--cream-200); overflow-wrap: anywhere; }
.companion-line { margin: 12px 0; font: 11.5px/1.7 var(--font-ui); color: var(--cream-200); overflow-wrap: anywhere; }
.species-manage-row { margin: 12px 0 4px; padding: 10px 0; border-top: 1px solid #245561; display: flex; align-items: center; gap: 12px; justify-content: space-between; }
.species-manage-row .micro { margin: 0; flex: 1; } .species-manage-btn { flex-shrink: 0; }
.storage-note { margin: 7px 0 0; }
.set-footer { padding: 20px 0 24px; display: flex; justify-content: space-between; align-items: center; gap: 10px; border-top: 2px solid var(--sea-700); margin-top: 26px; }
.save-state { font: 10px var(--font-ui); color: var(--mist-300); }
.version { font: 10px var(--font-ui); color: var(--mist-400); letter-spacing: .4px; white-space: nowrap; }
.version b { font: 400 9px/1 var(--font-pixel); letter-spacing: 1px; color: var(--gold-300); margin-right: 5px; }
`;
