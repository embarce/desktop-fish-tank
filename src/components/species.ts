import * as bridge from '../app/domain/bridge';
import { el, ICON } from '../app/lib/dom';
import { emblemSvg } from '../app/theme/logo';
import {
  ACHIEVEMENTS, ACHIEVEMENT_BY_ID, TEMPLATE_LABELS, TRAIT_LABELS,
  achievementProgress, activeCreature, allLatestSpecies, availableEdges,
  condenseCreature, customPackage, edgeEligibility, evolveCreature, formOf, importCustomSpecies,
  initialCustomDraft, latestCustomSpecies, LEVEL_MAX, levelThreshold, migrateCreatureVersion, publishCustomSpecies, renameCreature,
  readyEvolutions, selectEdge, setAppearanceForm, setCreatureArchived, setCreatureInTank, setGrowthFocus, speciesById, traitLevel,
  sizeCap, sizeGrade, SIZE_GRADE_LABELS, type BehaviorTemplate, type CodexState, type Creature, type CustomDraft, type EvolutionEdge,
  type FormDefinition, type SpeciesDefinition,
} from '../app/domain/species';
import { previewFormCanvas } from '../app/theme/species-art';
import { createSceneryStudio, sceneryStudioCss, type SceneryStudio } from './scenery-studio';
import {
  FORGE_PALETTE, addPixelOutline, blankFrames, drawPixel, generatedFrames, readSpriteFile,
} from '../app/theme/species-forge';
import { RESIDENT_SPECIES, type ResidentSelection, type ResidentSpecies } from '../app/domain/model';
import type { ConchStatus } from '../app/domain/model';

type Tab = 'codex' | 'waters' | 'forge' | 'scenery';

function formatAge(seconds: number): string {
  const minutes = Math.floor(seconds / 60);
  if (minutes < 1) return '不到 1 分钟';
  if (minutes < 60) return `${minutes} 分钟`;
  return `${Math.floor(minutes / 60)} 小时 ${minutes % 60} 分`;
}

function progressBar(value: number, max: number, label: string): HTMLElement {
  const ratio = Math.max(0, Math.min(1, max > 0 ? value / max : 1));
  const track = el('span', { class: 'sp-bar', role: 'progressbar', 'aria-label': label, 'aria-valuemin': 0, 'aria-valuemax': max, 'aria-valuenow': Math.min(max, Math.round(value)) }, [el('i')]);
  (track.firstElementChild as HTMLElement).style.width = `${Math.round(ratio * 100)}%`;
  return track;
}

function actionButton(label: string, handler: () => void | Promise<void>, cls = '', disabled = false): HTMLButtonElement {
  const node = el('button', { type: 'button', class: `sp-btn ${cls}`, disabled });
  node.textContent = label; node.addEventListener('click', () => { node.disabled = true; void Promise.resolve(handler()).finally(() => { if (node.isConnected) node.disabled = false; }); });
  return node;
}

async function paintPreview(holder: HTMLElement, form: FormDefinition, scale = 3): Promise<void> {
  holder.textContent = '…';
  try { const canvas = await previewFormCanvas(form, 2, scale); if (holder.isConnected) holder.replaceChildren(canvas); }
  catch { if (holder.isConnected) holder.textContent = '影'; }
}

async function canvasFromDataUrl(src: string): Promise<HTMLCanvasElement> {
  return new Promise((resolve, reject) => {
    const image = new Image(); image.onload = () => { const canvas = document.createElement('canvas'); canvas.width = image.width; canvas.height = image.height; canvas.getContext('2d')!.drawImage(image, 0, 0); resolve(canvas); };
    image.onerror = () => reject(new Error('形态帧无法载入')); image.src = src;
  });
}

function cloneDraft(species: SpeciesDefinition): CustomDraft {
  return {
    id: species.id, name: species.name, latin: species.latin, description: species.description,
    template: species.template, accent: species.accent, rootFormId: species.rootFormId,
    forms: JSON.parse(JSON.stringify(species.forms)) as FormDefinition[],
    edges: JSON.parse(JSON.stringify(species.edges)) as EvolutionEdge[],
  };
}

function editableDraft(name: string, frames: string[], template: BehaviorTemplate, accent: string, latin = '', description = ''): CustomDraft {
  const root = initialCustomDraft(name, frames, template, 32, 32, accent);
  root.latin = latin; root.description = description;
  root.forms.push({ id: 'adult', name: '成长形态', description: '从起点继续长大后的样子。', art: { kind: 'custom', width: 32, height: 32, frames: [...frames] } });
  root.edges = [{ id: 'origin-adult', from: 'origin', to: 'adult', label: '第一次成长', requirements: [{ kind: 'ageSeconds', value: 900 }, { kind: 'growth', value: 40 }, { kind: 'level', value: 2 }] }];
  return root;
}

export async function mountSpecies(root: HTMLElement): Promise<void> {
  document.documentElement.dataset['view'] = 'species';
  root.innerHTML = `<style>${css}${sceneryStudioCss}</style>`;
  let state: CodexState = await bridge.loadCodex();
  let conchStatus: ConchStatus = await bridge.getConchStatus().catch(() => ({ configured: false, baseUrl: null, model: null, maxTokens: 2048, temperature: null, state: 'unconfigured', note: null }));
  let tab: Tab = 'codex';
  let filter = 'all';
  let query = '';
  let selectedSpeciesId = 'clown';
  let selectedCreatureId: string | null = null;
  let statusText = '';
  let draft: CustomDraft | null = null;
  let draftFormIndex = 0;
  let editorFrame = 2;
  let editorTool: 'pencil' | 'eraser' | 'fill' = 'pencil';
  let editorColor: string = FORGE_PALETTE[3];
  let mirror = false;
  let editorUndo: string[] = [];
  let importInput: HTMLInputElement;
  let packageInput: HTMLInputElement;
  let sceneryStudio: SceneryStudio | null = null;

  const close = el('button', { type: 'button', class: 'sp-close', 'aria-label': '关闭物种志', title: '关闭物种志' });
  close.innerHTML = ICON('close'); close.addEventListener('click', () => void bridge.windowAction('close'));
  const brand = el('span', { class: 'sp-mark', 'aria-hidden': 'true' }); brand.innerHTML = emblemSvg(40);
  const header = el('header', { class: 'sp-header' }, [
    brand,
    el('div', { class: 'sp-title' }, [el('span', { class: 'sp-kicker' }, ['LANTERN TIDE  /  TIDE CODEX']), el('h1', {}, ['物种志'])]),
    el('div', { class: 'sp-header-note' }, ['图鉴、养成与自己的物种']),
    close,
  ]);
  const body = el('div', { class: 'sp-body' });
  root.append(el('main', { class: 'sp-root' }, [header, body]));

  const refresh = async (): Promise<void> => { state = await bridge.loadCodex(); render(); };
  const setStatus = (text: string): void => { statusText = text; const node = root.querySelector<HTMLElement>('.sp-status'); if (node) node.textContent = text; };
  const mutate = async <T>(reducer: (current: CodexState) => { state: CodexState; result: T; changed?: boolean }): Promise<T> => {
    const result = await bridge.mutateCodex(reducer);
    await refresh();
    return result;
  };
  const announce = (ids: string[]): void => {
    if (!ids.length) return;
    const labels = ids.map(id => ACHIEVEMENT_BY_ID[id]?.label).filter(Boolean);
    if (labels.length) setStatus(`${statusText ? `${statusText} ` : ''}成就达成：${labels.join('、')}`);
  };
  const isLegacySpecies = (speciesId: string): speciesId is ResidentSpecies => (RESIDENT_SPECIES as readonly string[]).includes(speciesId);

  const selectSpecies = (speciesId: string): void => {
    selectedSpeciesId = speciesId;
    const own = state.creatures.filter(creature => creature.speciesId === speciesId && creature.status !== 'completed');
    selectedCreatureId = own.find(creature => creature.inTank)?.id ?? own[0]?.id ?? null;
    render();
  };

  const renderNav = (): HTMLElement => {
    const nav = el('aside', { class: 'sp-nav', 'aria-label': '物种志分区' });
    const tabs: readonly (readonly [Tab, string, string])[] = [['codex', '物种图鉴', String(allLatestSpecies(state).length)], ['waters', '我的水域', String(state.creatures.filter(item => item.status !== 'completed').length)], ['forge', '创作工坊', String(latestCustomSpecies(state).length)], ['scenery', '造景方案', '']];
    const list = el('div', { class: 'sp-tabs' });
    for (const [id, label, count] of tabs) {
      const node = el('button', { type: 'button', class: 'sp-tab', 'aria-current': tab === id ? 'page' : undefined }, [el('span', {}, [label]), el('b', {}, [count])]);
      node.addEventListener('click', () => { tab = id; render(); }); list.append(node);
    }
    nav.append(list, el('div', { class: 'sp-summary' }, [
      el('span', {}, ['已解锁物种']), el('strong', {}, [`${state.unlockedSpecies.length} / ${allLatestSpecies(state).length}`]),
      el('span', {}, ['成就']), el('strong', {}, [`${Object.keys(state.unlockedAchievements).length} / ${ACHIEVEMENTS.length}`]),
    ]));
    const next = ACHIEVEMENTS.find(item => !state.unlockedAchievements[item.id]);
    if (next) {
      const progress = achievementProgress(state, next);
      nav.append(el('div', { class: 'sp-next-goal' }, [el('small', {}, ['下一项成就']), el('b', {}, [next.label]), progressBar(progress.current, progress.target, next.label), el('span', {}, [`${Math.min(progress.current, progress.target)} / ${progress.target}`])]));
    }
    return nav;
  };

  const speciesDescription = (species: SpeciesDefinition): string => {
    const creature = state.creatures.find(item => item.speciesId === species.id && item.status !== 'completed');
    return creature ? `${creature.name} · ${formOf(species, creature.appearanceFormId ?? creature.formId)?.name ?? ''}` : species.description;
  };

  const speciesCard = (species: SpeciesDefinition): HTMLElement => {
    const unlocked = state.unlockedSpecies.includes(species.id);
    const creature = state.creatures.find(item => item.speciesId === species.id && item.status !== 'completed');
    const form = formOf(species, creature?.appearanceFormId ?? creature?.formId ?? species.rootFormId) ?? species.forms[0]!;
    const art = el('span', { class: 'sp-card-art', 'aria-hidden': 'true' });
    void paintPreview(art, form, 2);
    const card = el('button', { type: 'button', class: `sp-card ${unlocked ? '' : 'locked'}`, 'aria-pressed': selectedSpeciesId === species.id, 'aria-label': `${species.name}${unlocked ? '' : '，尚未解锁'}` }, [
      art,
      el('span', { class: 'sp-card-copy' }, [el('em', {}, [species.origin === 'custom' ? `自创 · v${species.version}` : species.caption]), el('strong', {}, [species.name]), el('small', {}, [unlocked ? speciesDescription(species) : '成就解锁'])]),
    ]);
    card.addEventListener('click', () => selectSpecies(species.id));
    return card;
  };

  const renderCodexMain = (): HTMLElement => {
    const main = el('section', { class: 'sp-content' });
    const search = el('input', { type: 'search', class: 'sp-search', placeholder: '搜索物种或形态', value: query, 'aria-label': '搜索物种' });
    search.addEventListener('input', () => { query = search.value.trim(); render(); setTimeout(() => root.querySelector<HTMLInputElement>('.sp-search')?.focus(), 0); });
    const select = el('select', { class: 'sp-filter', 'aria-label': '筛选物种' }, [
      el('option', { value: 'all' }, ['全部']), el('option', { value: 'unlocked' }, ['已解锁']), el('option', { value: 'locked' }, ['待解锁']), el('option', { value: 'custom' }, ['自创']),
    ]); select.value = filter; select.addEventListener('change', () => { filter = select.value; render(); });
    main.append(el('div', { class: 'sp-toolbar' }, [search, select]));
    const lower = query.toLocaleLowerCase('zh-CN');
    const species = allLatestSpecies(state).filter(item => {
      if (filter === 'unlocked' && !state.unlockedSpecies.includes(item.id)) return false;
      if (filter === 'locked' && state.unlockedSpecies.includes(item.id)) return false;
      if (filter === 'custom' && item.origin !== 'custom') return false;
      return !lower || [item.name, item.latin, item.caption, ...item.forms.map(form => form.name)].some(text => text.toLocaleLowerCase('zh-CN').includes(lower));
    });
    const grid = el('div', { class: 'sp-card-grid' }); for (const item of species) grid.append(speciesCard(item));
    if (!species.length) grid.append(el('p', { class: 'sp-empty' }, ['没有符合条件的物种。']));
    main.append(grid);
    const achievements = el('div', { class: 'sp-achievements' }, [el('div', { class: 'sp-section-title' }, [el('div', {}, [el('h3', {}, ['成就与解锁']), el('p', {}, ['累计与自然日成就永久有效；没有连续签到和限时活动。'])])])]);
    const achievementGrid = el('div', { class: 'sp-achievement-grid' });
    for (const item of ACHIEVEMENTS) {
      const progress = achievementProgress(state, item);
      achievementGrid.append(el('div', { class: `sp-achievement ${progress.unlocked ? 'unlocked' : ''}` }, [
        el('div', {}, [el('em', {}, [item.group]), el('strong', {}, [item.label])]),
        el('p', {}, [item.description]), progressBar(progress.current, progress.target, item.label),
        el('small', {}, [progress.unlocked ? `已解锁 · ${item.cosmetic ?? '纪念'}` : `${Math.min(progress.current, progress.target)} / ${progress.target}`]),
      ]));
    }
    achievements.append(achievementGrid); main.append(achievements);
    return main;
  };

  const renderWatersMain = (): HTMLElement => {
    const main = el('section', { class: 'sp-content' });
    const groups: readonly (readonly [string, (creature: Creature) => boolean])[] = [
      ['正在鱼缸', creature => creature.inTank && creature.status === 'active'],
      ['待机', creature => !creature.inTank && (creature.status === 'resting' || creature.status === 'active')],
      ['已归档', creature => creature.status === 'archived'],
      ['已完成', creature => creature.status === 'completed'],
    ];
    const queue = readyEvolutions(state);
    main.append(el('div', { class: 'sp-section-title' }, [el('div', {}, [el('h2', {}, ['我的水域']), el('p', {}, ['离缸会冻结成长；回来时从原来的位置继续。'])]), queue.length >= 2 ? actionButton(`连续进化 ${queue.length} 位`, evolveAllReady, 'primary') : el('span')]));
    for (const [label, test] of groups) {
      const rows = state.creatures.filter(test); if (!rows.length) continue;
      const list = el('div', { class: 'sp-creature-list' });
      for (const creature of rows) {
        const species = speciesById(state, creature.speciesId, creature.speciesVersion);
        const form = formOf(species, creature.appearanceFormId ?? creature.formId);
        const item = el('button', { type: 'button', class: 'sp-creature-row', 'aria-pressed': selectedCreatureId === creature.id }, [
          el('div', {}, [el('strong', {}, [creature.name]), el('small', {}, [`${species?.name ?? '未知物种'} · ${form?.name ?? creature.formId}`])]),
          el('div', { class: 'sp-row-meta' }, [el('span', {}, [`Lv.${creature.level} · ${SIZE_GRADE_LABELS[sizeGrade(creature.bodySize)]} · ${formatAge(creature.openSeconds)}`]), el('b', {}, [creature.status === 'completed' ? '化龙完成' : `${Math.round(creature.growth)} / 100`])]),
        ]);
        item.addEventListener('click', () => { selectedSpeciesId = creature.speciesId; selectedCreatureId = creature.id; render(); }); list.append(item);
      }
      main.append(el('div', { class: 'sp-group' }, [el('h3', {}, [`${label} · ${rows.length}`]), list]));
    }
    if (!state.creatures.length) main.append(el('p', { class: 'sp-empty' }, ['水域还空着。去图鉴凝形一位居民吧。']));
    return main;
  };

  const selectionForSpecies = (speciesId: string): Creature | undefined => {
    return state.creatures.find(item => item.id === selectedCreatureId && item.speciesId === speciesId) ?? activeCreature(state, speciesId);
  };

  const condense = async (species: SpeciesDefinition): Promise<void> => {
    const result = await mutate(current => { const next = condenseCreature(current, species.id); return { state: next.state, result: next, changed: Boolean(next.creature) }; });
    if (result.creature) { selectedCreatureId = result.creature.id; setStatus(`「${result.creature.name}」已经在我的水域里；选择“入缸”后开始陪伴成长。`); render(); }
  };

  const wait = (ms: number): Promise<void> => new Promise(resolve => window.setTimeout(resolve, ms));
  const evolve = async (creature: Creature, edge: EvolutionEdge, order = 1, total = 1, batch = false): Promise<boolean> => {
    const species = speciesById(state, creature.speciesId, creature.speciesVersion);
    const fromName = formOf(species, creature.appearanceFormId ?? creature.formId)?.name ?? creature.formId;
    const toName = formOf(species, edge.to)?.name ?? edge.to;
    setStatus(`第 ${order} / ${total} 位 · 闪电正在劈中 ${creature.name}……`);
    await bridge.broadcastEvolutionCinematic({ id: `evo-${Date.now()}-${order}`, name: creature.name, fromName, toName, index: order, total });
    await wait(620);
    const result = await mutate(current => { const next = evolveCreature(current, creature.id, edge.id); return { state: next.state, result: next, changed: next.evolved }; });
    if (!result.evolved) {
      setStatus(result.reason === 'special' ? '龙鲤要在鱼缸里轻点迎门，完成鱼跃龙门。' : '还没有满足全部条件，或尚未选定这条分支。');
      render(); return false;
    }
    setStatus(`${creature.name} 承受闪电，进化为${toName}${total > 1 ? `（${order}/${total}）` : ''}；旧形态已加入外观回响。`);
    announce(result.newlyUnlocked.map(item => item.id)); render();
    if (batch) await wait(760);
    return true;
  };

  const evolveAllReady = async (): Promise<void> => {
    const queue = readyEvolutions(state);
    if (!queue.length) { setStatus('当前没有满足条件的在缸个体。分支路线需要先手动选定。'); render(); return; }
    let completed = 0;
    for (let index = 0; index < queue.length; index++) {
      const item = queue[index]!;
      const creature = state.creatures.find(entry => entry.id === item.creatureId);
      if (!creature) continue;
      const edge = availableEdges(state, creature).find(entry => entry.id === item.edgeId);
      if (!edge) continue;
      const ok = await evolve(creature, edge, index + 1, queue.length, true);
      if (ok) completed += 1;
    }
    setStatus(`连续进化完成：${completed} / ${queue.length} 位按名册顺序完成蜕变。`); render();
  };

  const toggleTank = async (creature: Creature, species: SpeciesDefinition): Promise<void> => {
    const nextInTank = !creature.inTank;
    if (isLegacySpecies(species.id)) {
      const settings = await bridge.readSettings();
      const current = settings.tankResidents;
      let selection: ResidentSelection;
      if (nextInTank) {
        if (current.mode === 'single') selection = { mode: 'single', species: [species.id] };
        else if (current.species.includes(species.id)) selection = current;
        else if (current.species.filter(kind => kind !== 'koi').length >= 6 && species.id !== 'koi') { setStatus('混养已经有 6 种；先在我的水域里请一位离缸，再加入这位居民。'); return; }
        else selection = { mode: 'school', species: [...current.species, species.id] };
      } else {
        if (current.species.length <= 1) { setStatus('鱼缸里至少要留一位基础居民；可以把新居民加进来后再换下这一位。'); return; }
        selection = { ...current, species: current.species.filter(kind => kind !== species.id) };
      }
      await bridge.saveSettings({ ...settings, tankResidents: selection });
    }
    await mutate(current => {
      let next = setCreatureInTank(current, creature.id, nextInTank);
      if (!isLegacySpecies(species.id)) next = { ...next, tankCustomIds: nextInTank ? [...new Set([...next.tankCustomIds, species.id])] : next.tankCustomIds.filter(id => id !== species.id) };
      return { state: next, result: null, changed: next !== current };
    });
    setStatus(nextInTank ? `${creature.name} 已经入缸，成长计时开始。` : `${creature.name} 已离缸，成长原样冻结。`); render();
  };

  const evolutionPanel = (creature: Creature): HTMLElement => {
    const wrap = el('div', { class: 'sp-evolution' });
    const edges = availableEdges(state, creature);
    if (!edges.length) {
      wrap.append(el('p', { class: 'sp-muted' }, [creature.status === 'completed' ? '这条路线已经完成；演化记录会一直留在图鉴。' : '当前形态已经是这条物种线的终态。']));
      return wrap;
    }
    for (const edge of edges) {
      const eligible = edgeEligibility(state, creature, edge);
      const requirements = el('div', { class: 'sp-requirements' });
      for (const item of eligible.progress) requirements.append(el('div', { class: 'sp-req' }, [el('span', {}, [item.label]), progressBar(item.current, item.target, item.label), el('small', {}, [item.statusText])]));
      const actions = el('div', { class: 'sp-action-row' });
      if (edge.choiceGroup) {
        const choose = actionButton(eligible.selected ? '已选这条路线' : '选择这条路线', async () => { const next = selectEdge(state, creature.id, edge.id); await mutate(() => ({ state: next, result: null, changed: next !== state })); setStatus(`已选择「${eligible.targetName}」路线。`); render(); }, eligible.selected ? 'ghost' : 'primary', eligible.selected);
        actions.append(choose);
      }
      if (edge.special === 'guardian-dragon') actions.append(el('span', { class: 'sp-note' }, ['打开鱼缸，轻点顶部的「鱼跃龙门」迎门。']));
      else actions.append(actionButton(eligible.ready ? '准备进化' : eligible.met && edge.choiceGroup ? '先选择这条路线' : '还差一些条件', async () => { await evolve(creature, edge); }, 'primary', !eligible.ready));
      wrap.append(el('section', { class: `sp-edge ${eligible.selected ? 'selected' : ''}` }, [el('div', { class: 'sp-edge-head' }, [el('strong', {}, [edge.label]), el('span', {}, [`→ ${eligible.targetName}`])]), requirements, actions]));
    }
    return wrap;
  };

  const creaturePanel = (creature: Creature, species: SpeciesDefinition): HTMLElement => {
    const currentForm = formOf(species, creature.appearanceFormId ?? creature.formId) ?? species.forms[0]!;
    const wrap = el('section', { class: 'sp-creature-panel' });
    const name = el('input', { type: 'text', class: 'sp-input', value: creature.name, maxlength: 24, 'aria-label': '个体名字' });
    const rename = actionButton('改名', async () => { const next = renameCreature(state, creature.id, name.value); await mutate(() => ({ state: next, result: null, changed: next !== state })); setStatus('名字已经记下。'); render(); }, 'ghost');
    wrap.append(el('div', { class: 'sp-name-row' }, [name, rename]));
    wrap.append(el('div', { class: 'sp-stat-grid' }, [
      el('div', {}, [el('small', {}, ['当前形态']), el('strong', {}, [currentForm.name])]),
      el('div', {}, [el('small', {}, ['进化等级']), el('strong', {}, [`Lv.${creature.level} / ${LEVEL_MAX}`])]),
      el('div', {}, [el('small', {}, ['当前成长']), el('strong', {}, [`${Math.round(creature.growth)} / 100`])]),
      el('div', {}, [el('small', {}, ['实际体型']), el('strong', {}, [`${SIZE_GRADE_LABELS[sizeGrade(creature.bodySize)]} · ${Math.round(creature.bodySize)} / ${sizeCap(creature.level)}`])]),
      el('div', {}, [el('small', {}, ['潮龄']), el('strong', {}, [formatAge(creature.openSeconds)])]),
      el('div', {}, [el('small', {}, ['陪伴状态']), el('strong', {}, [creature.inTank ? '正在鱼缸' : creature.status === 'archived' ? '已归档' : '待机冻结'])]),
    ]));
    wrap.append(el('div', { class: 'sp-growth-meters' }, [
      el('div', {}, [el('span', {}, [creature.level >= 5 ? '等级已满' : '下一等级进度']), progressBar(creature.level >= 5 ? levelThreshold(5) : creature.levelProgress, levelThreshold(Math.min(5, creature.level)), `${creature.name}进化等级进度`), el('small', {}, [creature.level >= 5 ? '已满级' : `${Math.round(creature.levelProgress)} / ${levelThreshold(creature.level)}`])]),
      el('div', {}, [el('span', {}, ['实际体型']), progressBar(creature.bodySize, sizeCap(creature.level), `${creature.name}实际体型`), el('small', {}, [`${Math.round(creature.bodySize)} / ${sizeCap(creature.level)}`])]),
      el('p', {}, ['等级只提高体型上限；喂食、入栖、陪伴和开缸时间在每日上限内推动实际体型。体型会改变速度、碰撞范围与部分栖位资格。']),
    ]));
    wrap.append(progressBar(creature.growth, 100, `${creature.name}当前形态成长`));
    wrap.append(el('div', { class: 'sp-trait-row' }, Object.entries(TRAIT_LABELS).map(([key, label]) => el('div', { class: 'sp-trait' }, [el('span', {}, [label]), el('strong', {}, [`Lv.${traitLevel(creature.traits[key as keyof typeof TRAIT_LABELS])}`]), progressBar(creature.traits[key as keyof typeof TRAIT_LABELS] % 3, 3, label)]))));
    wrap.append(el('div', { class: 'sp-care-row' }, [
      el('span', {}, [`饱足 ${Math.round(creature.care.fullness)}`]), el('span', {}, [`安宁 ${Math.round(creature.care.calm)}`]), el('span', {}, [`好奇 ${Math.round(creature.care.curiosity)}`]),
    ]));
    const focusRow = el('div', { class: 'sp-focus-row' }, [el('span', {}, ['培养重点 · 只给对应照料少量加成'])]);
    for (const trait of ['vitality', 'spirit', 'affinity'] as const) focusRow.append(actionButton(creature.focus === trait ? `正在培养 · ${TRAIT_LABELS[trait]}` : TRAIT_LABELS[trait], async () => { const next = setGrowthFocus(state, creature.id, creature.focus === trait ? null : trait); await mutate(() => ({ state: next, result: null, changed: next !== state })); setStatus(creature.focus === trait ? '已经取消培养重点；已有成长和特质不变。' : `培养重点改为「${TRAIT_LABELS[trait]}」；分支条件仍由你自己选择。`); render(); }, creature.focus === trait ? 'primary' : 'ghost'));
    wrap.append(focusRow);
    const actions = el('div', { class: 'sp-action-row' });
    if (creature.status !== 'completed') {
      actions.append(actionButton(creature.inTank ? '请它离缸' : '加入鱼缸', () => toggleTank(creature, species), 'primary'));
      actions.append(actionButton(creature.status === 'archived' ? '恢复' : '归档', async () => { const next = setCreatureArchived(state, creature.id, creature.status !== 'archived'); await mutate(() => ({ state: next, result: null, changed: next !== state })); setStatus(creature.status === 'archived' ? '已经恢复到待机列表。' : '已经归档；成长和历史都保留。'); render(); }, 'ghost'));
    }
    wrap.append(actions);
    const ownedForms = [creature.formId, ...creature.history.map(record => record.from), ...creature.history.map(record => record.to)];
    if (creature.history.length) {
      const appearance = el('div', { class: 'sp-appearance' }, [el('strong', {}, ['旧形回响']), el('div', { class: 'sp-pill-row' })]);
      const row = appearance.lastElementChild as HTMLElement;
      for (const formId of [...new Set(ownedForms)]) {
        const form = formOf(species, formId); if (!form) continue;
        const active = (creature.appearanceFormId ?? creature.formId) === formId;
        row.append(actionButton(active ? `正在用 · ${form.name}` : form.name, async () => { const next = setAppearanceForm(state, creature.id, formId === creature.formId ? null : formId); await mutate(() => ({ state: next, result: null, changed: next !== state })); setStatus('外观回响已切换；行为与成长仍按当前形态计算。'); render(); }, active ? 'ghost' : '', active));
      }
      wrap.append(appearance);
    }
    const latest = latestCustomSpecies(state).find(item => item.id === species.id);
    if (species.origin === 'custom' && latest && creature.speciesVersion < latest.version && latest.forms.some(form => form.id === creature.formId)) {
      wrap.append(actionButton(`迁移到最新版本 v${latest.version}`, async () => { const next = migrateCreatureVersion(state, creature.id, latest.version); await mutate(() => ({ state: next, result: null, changed: next !== state })); setStatus('个体已迁到所选版本；旧形态仍保留在历史中。'); render(); }, 'primary'));
    }
    wrap.append(evolutionPanel(creature));
    return wrap;
  };

  const renderSpeciesDetail = (): HTMLElement => {
    if (tab === 'forge') return renderForgeRail();
    const species = speciesById(state, selectedSpeciesId) ?? allLatestSpecies(state)[0];
    const detail = el('aside', { class: 'sp-detail', 'aria-label': '选中物种详情' });
    if (!species) return detail;
    const unlocked = state.unlockedSpecies.includes(species.id);
    const creature = tab === 'waters' ? selectionForSpecies(species.id) : selectionForSpecies(species.id);
    const heading = el('div', { class: 'sp-detail-head' }, [el('div', {}, [el('em', {}, [species.origin === 'custom' ? `自创 · v${species.version}` : species.caption]), el('h2', {}, [species.name]), el('small', {}, [species.latin])]), el('span', { class: `sp-badge ${unlocked ? 'on' : ''}` }, [unlocked ? '已解锁' : '待解锁'])]);
    detail.append(heading, el('p', { class: 'sp-description' }, [species.description]));
    const forms = el('div', { class: 'sp-form-strip' });
    for (const form of species.forms) {
      const art = el('span', { class: 'sp-form-art', 'aria-hidden': 'true' }); void paintPreview(art, form, 2);
      forms.append(el('div', { class: `sp-form ${creature?.formId === form.id ? 'current' : ''}` }, [art, el('strong', {}, [form.name]), el('small', {}, [form.description])]));
    }
    detail.append(el('h3', {}, [species.origin === 'custom' ? '形态与路线' : '成长形态']), forms);
    if (!unlocked) {
      const achievement = species.unlockAchievementId ? ACHIEVEMENT_BY_ID[species.unlockAchievementId] : undefined;
      if (achievement) {
        const progress = achievementProgress(state, achievement);
        detail.append(el('div', { class: 'sp-lock-card' }, [el('strong', {}, ['成就解锁']), el('span', {}, [achievement.label]), el('p', {}, [achievement.description]), progressBar(progress.current, progress.target, achievement.label), el('small', {}, [`${Math.min(progress.current, progress.target)} / ${progress.target}`])]));
      }
      return detail;
    }
    if (creature) detail.append(creaturePanel(creature, species));
    else {
      detail.append(el('div', { class: 'sp-empty-card' }, [el('strong', {}, ['这个物种已经解锁，还没有个体']), el('p', {}, ['凝形不消耗货币，也不抽随机外观；获得后先进入我的水域。']), actionButton('凝形一只', () => condense(species), 'primary')]));
    }
    if (species.origin === 'custom') {
      const row = el('div', { class: 'sp-action-row' });
      row.append(actionButton('创作新版本', () => { draft = cloneDraft(species); draftFormIndex = 0; editorFrame = 2; editorUndo = []; tab = 'forge'; render(); }, 'ghost'));
      row.append(actionButton('导出物种包', () => downloadSpecies(species), 'ghost'));
      row.append(actionButton('复制物种包', () => bridge.copyText(customPackage(species)).then(() => setStatus('物种包 JSON 已复制到剪贴板。')).catch(error => setStatus(String(error))), 'ghost'));
      detail.append(row);
    }
    return detail;
  };

  const downloadSpecies = (species: SpeciesDefinition): void => {
    const blob = new Blob([customPackage(species)], { type: 'application/json' });
    const url = URL.createObjectURL(blob); const anchor = document.createElement('a'); anchor.href = url; anchor.download = `${species.id}-v${species.version}.tidespecies`; anchor.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
    setStatus('已准备本机物种包下载；不会上传到任何服务。');
  };

  const renderForgeRail = (): HTMLElement => {
    const aside = el('aside', { class: 'sp-detail forge-rail' });
    aside.append(el('h2', {}, ['发布前检查']), el('p', {}, ['物种只保存在本机。图片只在当前设备处理，不会自动上传。']));
    if (draft) {
      const errors = validateDraft(draft);
      aside.append(el('div', { class: `sp-check ${errors.length ? 'bad' : 'good'}` }, [el('strong', {}, [errors.length ? `${errors.length} 项还需要处理` : '可以发布'])]));
      for (const error of errors) aside.append(el('p', { class: 'sp-error' }, [error]));
      aside.append(actionButton('发布当前版本', publishDraft, 'primary'));
      aside.append(el('small', {}, [`${draft.forms.length} 个形态 · ${draft.edges.length} 条路线`]));
    } else {
      aside.append(el('p', { class: 'sp-muted' }, ['从中间选择一个起点：导入图片、规则起稿，或打开空白画布。']));
    }
    return aside;
  };

  let editorCanvas: HTMLCanvasElement | null = null;
  const persistEditor = (): void => {
    if (!draft || !editorCanvas) return;
    const form = draft.forms[draftFormIndex]; if (!form || form.art.kind !== 'custom') return;
    form.art.frames[editorFrame] = editorCanvas.toDataURL('image/png');
  };

  const floodFill = (canvas: HTMLCanvasElement, x: number, y: number, color: string): void => {
    const ctx = canvas.getContext('2d')!; const image = ctx.getImageData(0, 0, canvas.width, canvas.height); const target = ctx.getImageData(x, y, 1, 1).data;
    const key = `${target[0]},${target[1]},${target[2]},${target[3]}`;
    const rgb = /^#[0-9a-f]{6}$/i.test(color) ? [parseInt(color.slice(1, 3), 16), parseInt(color.slice(3, 5), 16), parseInt(color.slice(5, 7), 16), 255] : [147, 230, 205, 255];
    if (key === rgb.join(',')) return;
    const stack: [number, number][] = [[x, y]];
    while (stack.length) {
      const [cx, cy] = stack.pop()!; if (cx < 0 || cy < 0 || cx >= image.width || cy >= image.height) continue;
      const i = (cy * image.width + cx) * 4; if (`${image.data[i]},${image.data[i + 1]},${image.data[i + 2]},${image.data[i + 3]}` !== key) continue;
      image.data[i] = rgb[0]!; image.data[i + 1] = rgb[1]!; image.data[i + 2] = rgb[2]!; image.data[i + 3] = rgb[3]!;
      stack.push([cx + 1, cy], [cx - 1, cy], [cx, cy + 1], [cx, cy - 1]);
    }
    ctx.putImageData(image, 0, 0);
  };

  const setupEditor = (canvas: HTMLCanvasElement, form: FormDefinition): void => {
    if (form.art.kind !== 'custom') return; editorCanvas = canvas;
    void canvasFromDataUrl(form.art.frames[editorFrame] ?? form.art.frames[0]!).then(source => { const ctx = canvas.getContext('2d')!; ctx.imageSmoothingEnabled = false; ctx.clearRect(0, 0, canvas.width, canvas.height); ctx.drawImage(source, 0, 0); });
    let drawing = false;
    const point = (event: PointerEvent): [number, number] => { const r = canvas.getBoundingClientRect(); return [Math.floor((event.clientX - r.left) / r.width * canvas.width), Math.floor((event.clientY - r.top) / r.height * canvas.height)]; };
    const apply = (event: PointerEvent): void => { const [x, y] = point(event); const ctx = canvas.getContext('2d')!; if (editorTool === 'fill') { floodFill(canvas, x, y, editorColor); drawing = false; persistEditor(); return; } drawPixel(ctx, x, y, editorColor, editorTool === 'eraser'); if (mirror) drawPixel(ctx, canvas.width - 1 - x, y, editorColor, editorTool === 'eraser'); };
    canvas.addEventListener('pointerdown', event => { if (form.art.kind !== 'custom') return; editorUndo.push(form.art.frames[editorFrame]!); if (editorUndo.length > 20) editorUndo.shift(); drawing = true; canvas.setPointerCapture(event.pointerId); apply(event); });
    canvas.addEventListener('pointermove', event => { if (drawing) apply(event); });
    const finish = (): void => { if (!drawing) return; drawing = false; persistEditor(); };
    canvas.addEventListener('pointerup', finish); canvas.addEventListener('pointercancel', finish);
  };

  const validateDraft = (candidate: CustomDraft): string[] => {
    try {
      // Use the same publication validator without mutating state.
      const preview = publishCustomSpecies({ ...state, unlockedSpecies: [...state.unlockedSpecies], customSpecies: [], stats: { ...state.stats }, unlockedAchievements: { ...state.unlockedAchievements } }, candidate);
      return preview.errors;
    } catch (error) { return [String(error)]; }
  };

  const publishDraft = async (): Promise<void> => {
    if (!draft) return;
    const proposed = { ...draft };
    const result = await mutate(current => {
      const published = publishCustomSpecies(current, proposed, new Date().toISOString());
      return { state: published.state, result: published, changed: Boolean(published.species) };
    });
    if (result.errors.length) { setStatus(result.errors.join('；')); render(); return; }
    if (result.species) {
      selectedSpeciesId = result.species.id; selectedCreatureId = null; draft = null; editorCanvas = null; tab = 'codex'; setStatus(`「${result.species.name}」v${result.species.version} 已发布，可以凝形入缸。`); render();
    }
  };

  const addDraftForm = (branch: boolean): void => {
    if (!draft) return;
    const parentIndex = draftFormIndex, parent = draft.forms[parentIndex]; if (!parent || parent.art.kind !== 'custom') return;
    if (draft.forms.length >= 5) { setStatus('第一版最多支持 5 个形态。'); render(); return; }
    const id = `form-${Date.now().toString(36)}`;
    draft.forms.push({ id, name: branch ? '新分支' : '下一形态', description: '继续编辑这个形态的精灵与条件。', art: { kind: 'custom', width: parent.art.width, height: parent.art.height, frames: [...parent.art.frames] } });
    const edge: EvolutionEdge = { id: `${parent.id}-${id}`, from: parent.id, to: id, label: branch ? '选择这条分支' : '继续成长', requirements: branch ? [{ kind: 'ageSeconds', value: 1800 }, { kind: 'growth', value: 60 }, { kind: 'level', value: 3 }, { kind: 'trait', trait: 'spirit', value: 1 }] : [{ kind: 'ageSeconds', value: 900 }, { kind: 'growth', value: 40 }, { kind: 'level', value: draftFormIndex === 0 ? 2 : 3 }] };
    if (branch) edge.choiceGroup = `branch-${parent.id}`;
    draft.edges.push(edge); draftFormIndex = draft.forms.length - 1; editorFrame = 2; editorUndo = []; render();
  };

  const deleteDraftForm = (): void => {
    if (!draft || draft.forms.length <= 2 || draft.forms[draftFormIndex]?.id === draft.rootFormId) { setStatus('至少保留起点和另一个形态；起点不能删除。'); render(); return; }
    const removed = draft.forms[draftFormIndex]!.id; draft.forms.splice(draftFormIndex, 1); draft.edges = draft.edges.filter(edge => edge.from !== removed && edge.to !== removed); draftFormIndex = Math.max(0, draftFormIndex - 1); render();
  };

  const renderForgeMain = (): HTMLElement => {
    const main = el('section', { class: 'sp-content sp-forge' });
    importInput = el('input', { type: 'file', accept: 'image/png,image/webp,image/jpeg', hidden: true });
    packageInput = el('input', { type: 'file', accept: '.tidespecies,application/json', hidden: true });
    importInput.addEventListener('change', () => {
      const file = importInput.files?.[0]; if (!file) return;
      setStatus('正在本机抠图、量化和生成三帧……');
      void readSpriteFile(file).then(sprite => { draft = editableDraft(file.name.replace(/\.[^.]+$/, '') || '我的物种', sprite.frames, 'school-fish', '#93e6cd'); draftFormIndex = 0; editorFrame = 2; editorUndo = []; void mutate(current => ({ state: { ...current, stats: { ...current.stats, imports: current.stats.imports + 1 } }, result: null, changed: true })); setStatus(sprite.note); render(); }).catch(error => { setStatus(String(error)); render(); });
    });
    packageInput.addEventListener('change', () => {
      const file = packageInput.files?.[0]; if (!file) return;
      void file.text().then(text => JSON.parse(text) as unknown).then(raw => mutate(current => { const imported = importCustomSpecies(current, raw); return { state: imported.state, result: imported, changed: Boolean(imported.species) }; })).then(result => { if (result.errors.length) setStatus(result.errors.join('；')); else if (result.species) { selectedSpeciesId = result.species.id; setStatus(`已导入「${result.species.name}」；它只进入本机图鉴。`); } render(); }).catch(error => { setStatus(`导入失败：${String(error)}`); render(); });
    });
    if (!draft) {
      const start = el('div', { class: 'sp-start' }, [
        el('div', { class: 'sp-intro-copy' }, [el('h2', {}, ['把你的想法放进水里']), el('p', {}, ['先在本机做出起点，再补一条成长路线。所有图片和草稿只留在这台电脑；外部图像模型不会在后台被调用。'])]),
      ]);
      const startGrid = el('div', { class: 'sp-start-grid' });
      start.append(startGrid); main.append(start);
      const importCard = el('div', { class: 'sp-start-card' }, [el('strong', {}, ['导入图片']), el('span', {}, ['PNG / WebP / JPEG · 本机抠图、16 色量化与三帧起伏']), actionButton('选择本地图片', () => importInput.click(), 'ghost')]);
      const seed = el('input', { type: 'number', class: 'sp-input', min: 1, max: 999999, value: String(Math.floor(Date.now() % 999999) + 1), 'aria-label': '起稿种子' });
      const template = el('select', { class: 'sp-filter', 'aria-label': '本机起稿模板' }, Object.entries(TEMPLATE_LABELS).map(([value, label]) => el('option', { value }, [label]))); template.value = 'hover-fish';
      const accent = el('select', { class: 'sp-filter', 'aria-label': '起稿主色' }, FORGE_PALETTE.map(color => el('option', { value: color }, [color]))); accent.value = '#93e6cd';
      const generateCard = el('div', { class: 'sp-start-card' }, [el('strong', {}, ['规则起稿器']), el('span', {}, ['原创部件和受限调色板，不联网、同一组参数可复现']), el('div', { class: 'sp-mini-form' }, [seed, template, accent]), actionButton('生成起点', () => { const frames = generatedFrames(Number(seed.value) || 1, template.value as BehaviorTemplate, accent.value); draft = editableDraft('潮灯兽', frames, template.value as BehaviorTemplate, accent.value); draftFormIndex = 0; editorFrame = 2; editorUndo = []; setStatus('已在本机生成三帧起点，可以继续画。'); render(); }, 'primary')]);
      const blankCard = el('div', { class: 'sp-start-card' }, [el('strong', {}, ['打开空白画布']), el('span', {}, ['32×32、16 色、三帧；适合从零画一个简洁轮廓']), actionButton('新建空白物种', () => { draft = editableDraft('我的潮兽', blankFrames(), 'hover-fish', '#93e6cd'); draftFormIndex = 0; editorFrame = 2; editorUndo = []; render(); }, 'ghost')]);
      const externalCard = el('div', { class: 'sp-start-card external' }, [el('strong', {}, ['外部模型灵感 · 可选']), el('span', {}, ['只在你点下按钮时，把下方提示词发往已配置的海螺服务地址；图像模型单独填写，不会自动调用。'])]);
      if (!conchStatus.configured || !conchStatus.baseUrl) {
        externalCard.append(el('small', { class: 'sp-note' }, ['还没有配置服务地址与凭据。']), actionButton('去设置海螺服务', () => bridge.openSettingsSection('conch'), 'ghost'));
      } else {
        externalCard.append(el('small', { class: 'sp-endpoint' }, [`目标：${conchStatus.baseUrl}`]));
        const imageModel = el('input', { type: 'text', class: 'sp-input', placeholder: '图像模型 ID，例如 gpt-image-1', 'aria-label': '外部图像模型 ID' });
        const prompt = el('textarea', { class: 'sp-input', rows: 2, maxlength: 1000, placeholder: '描述轮廓、颜色和姿态；图片只作为草稿起点', 'aria-label': '外部模型起稿提示词' });
        const consent = el('input', { type: 'checkbox' }); const consentLabel = el('label', { class: 'sp-consent' }, [consent, '确认这次把提示词发送到上方地址']);
        externalCard.append(imageModel, prompt, consentLabel, actionButton('生成概念候选', async () => {
          if (!consent.checked) { setStatus('先勾选确认，外部模型不会在后台自动请求。'); return; }
          if (!prompt.value.trim() || !imageModel.value.trim()) { setStatus('请填写提示词和图像模型 ID。'); return; }
          setStatus('正在请求图像模型；这一步会产生服务方费用……');
          try {
            const images = await bridge.generateSpeciesConcept(prompt.value.trim(), imageModel.value.trim());
            const response = await fetch(images[0]!); const blob = await response.blob();
            const sprite = await readSpriteFile(new File([blob], 'concept.png', { type: blob.type.split(';')[0] || 'image/png' }));
            draft = editableDraft('我的潮兽', sprite.frames, 'hover-fish', '#93e6cd', '', `由外部图像模型候选在本机像素化后作为草稿起点。本次返回 ${images.length} 张候选。`);
            draftFormIndex = 0; editorFrame = 2; editorUndo = []; setStatus(`已采用第 1 张候选并完成本机像素化；本次共返回 ${images.length} 张。`); render();
          } catch (error) { setStatus(`外部起稿没有完成：${String(error)}`); render(); }
        }, 'primary'));
      }
      startGrid.append(importCard, generateCard, blankCard, externalCard);
      const library = latestCustomSpecies(state);
      if (library.length) {
        const list = el('div', { class: 'sp-custom-library' });
        for (const item of library) list.append(el('div', { class: 'sp-library-row' }, [el('div', {}, [el('strong', {}, [item.name]), el('small', {}, [`v${item.version} · ${item.forms.length} 个形态`])]), el('div', { class: 'sp-action-row' }, [actionButton('编辑新版本', () => { draft = cloneDraft(item); draftFormIndex = 0; render(); }, 'ghost'), actionButton('导出', () => downloadSpecies(item), 'ghost')])]));
        main.append(el('div', { class: 'sp-section-title' }, [el('div', {}, [el('h3', {}, ['我的物种']), el('p', {}, ['修改会生成不可变的新版本；已有个体先留在旧版本。'])])]), list);
      }
      main.append(importInput, packageInput, el('div', { class: 'sp-action-row' }, [actionButton('导入 .tidespecies', () => packageInput.click(), 'ghost')]));
      return main;
    }

    const form = draft.forms[draftFormIndex]!;
    if (form.art.kind !== 'custom') { setStatus('编辑模式只接受本机 PNG 帧。'); return main; }
    const meta = el('div', { class: 'sp-meta-grid' }, [
      el('label', {}, [el('span', {}, ['物种名']), el('input', { type: 'text', class: 'sp-input', value: draft.name, maxlength: 24, 'aria-label': '物种名' })]),
      el('label', {}, [el('span', {}, ['生活模板']), el('select', { class: 'sp-filter', 'aria-label': '生活模板' }, Object.entries(TEMPLATE_LABELS).map(([value, label]) => el('option', { value, selected: draft!.template === value }, [label])))]),
      el('label', {}, [el('span', {}, ['主色']), el('input', { type: 'color', class: 'sp-color', value: draft.accent, 'aria-label': '主色' })]),
      el('label', {}, [el('span', {}, ['说明']), el('input', { type: 'text', class: 'sp-input', value: draft.description, maxlength: 160, placeholder: '它从哪里来，喜欢做什么', 'aria-label': '物种说明' })]),
    ]);
    const inputs = meta.querySelectorAll('input,select'); const nameInput = inputs[0] as HTMLInputElement, templateSelect = inputs[1] as HTMLSelectElement, colorInput = inputs[2] as HTMLInputElement, descInput = inputs[3] as HTMLInputElement;
    nameInput.addEventListener('change', () => { draft!.name = nameInput.value; }); templateSelect.addEventListener('change', () => { draft!.template = templateSelect.value as BehaviorTemplate; }); colorInput.addEventListener('input', () => { draft!.accent = colorInput.value; }); descInput.addEventListener('change', () => { draft!.description = descInput.value; });
    main.append(meta);

    const routeBar = el('div', { class: 'sp-route-bar' });
    draft.forms.forEach((item, index) => { const button = el('button', { type: 'button', class: 'sp-route-form', 'aria-pressed': index === draftFormIndex }, [el('span', {}, [index === 0 ? '起点 · ' : '', item.name])]); button.addEventListener('click', () => { draftFormIndex = index; editorFrame = 2; editorUndo = []; render(); }); routeBar.append(button); });
    routeBar.append(actionButton('+ 下一形态', () => addDraftForm(false), 'ghost'), actionButton('+ 分支', () => addDraftForm(true), 'ghost'));
    main.append(routeBar);

    const studio = el('div', { class: 'sp-studio' });
    const editorWrap = el('div', { class: 'sp-editor-wrap' });
    const canvas = el('canvas', { width: 32, height: 32, class: 'sp-editor-canvas', 'aria-label': '像素绘制画布，32 乘 32' });
    setupEditor(canvas, form);
    const palette = el('div', { class: 'sp-palette' }); for (const swatch of FORGE_PALETTE) { const node = el('button', { type: 'button', class: 'sp-swatch', style: `background:${swatch}`, 'aria-label': `颜色 ${swatch}`, 'aria-pressed': editorColor === swatch }); node.addEventListener('click', () => { editorColor = swatch; render(); }); palette.append(node); }
    const tools = el('div', { class: 'sp-tool-row' });
    for (const [id, label] of [['pencil', '铅笔'], ['eraser', '橡皮'], ['fill', '填充']] as const) tools.append(actionButton(label, () => { editorTool = id; render(); }, editorTool === id ? 'primary' : 'ghost'));
    const mirrorButton = actionButton(mirror ? '镜像已开' : '左右镜像', () => { mirror = !mirror; render(); }, mirror ? 'primary' : 'ghost');
    tools.append(mirrorButton);
    const frameTabs = el('div', { class: 'sp-frame-tabs' });
    ['上摆', '下摆', '中性'].forEach((label, index) => frameTabs.append(actionButton(`${label} ${index + 1}`, () => { persistEditor(); editorFrame = index; editorUndo = []; render(); }, editorFrame === index ? 'primary' : 'ghost')));
    const editActions = el('div', { class: 'sp-action-row' });
    editActions.append(
      actionButton('撤销', () => { const previous = editorUndo.pop(); if (!previous || form.art.kind !== 'custom') return; form.art.frames[editorFrame] = previous; render(); }, 'ghost', !editorUndo.length),
      actionButton('加外轮廓', () => { addPixelOutline(canvas.getContext('2d')!); persistEditor(); render(); }, 'ghost'),
      actionButton('复制到三帧', () => { const src = canvas.toDataURL('image/png'); if (form.art.kind === 'custom') form.art.frames.fill(src); persistEditor(); render(); }, 'ghost'),
    );
    editorWrap.append(el('div', { class: 'sp-canvas-frame' }, [canvas]), tools, palette, frameTabs, editActions,
      actionButton('删除这个形态', deleteDraftForm, 'ghost', draftFormIndex === 0));
    studio.append(editorWrap);

    const formFields = el('div', { class: 'sp-form-fields' }, [
      el('label', {}, [el('span', {}, ['形态名']), el('input', { type: 'text', class: 'sp-input', value: form.name, 'aria-label': '形态名' })]),
      el('label', {}, [el('span', {}, ['形态说明']), el('textarea', { class: 'sp-input', rows: 2, 'aria-label': '形态说明' }, [form.description])]),
    ]);
    const formName = formFields.querySelector('input')!, formDesc = formFields.querySelector('textarea')!;
    formName.addEventListener('change', () => { form.name = (formName as HTMLInputElement).value.trim() || '未命名形态'; });
    formDesc.addEventListener('change', () => { form.description = (formDesc as HTMLTextAreaElement).value.trim(); });
    studio.append(formFields);
    main.append(studio);

    if (draftFormIndex > 0) {
      const edge = draft.edges.find(item => item.to === form.id);
      if (edge) {
        const growthReq = edge.requirements.find(item => item.kind === 'growth'), ageReq = edge.requirements.find(item => item.kind === 'ageSeconds'), traitReq = edge.requirements.find(item => item.kind === 'trait'), levelReq = edge.requirements.find(item => item.kind === 'level'), sizeReq = edge.requirements.find(item => item.kind === 'bodySize');
        const growth = el('input', { type: 'number', class: 'sp-input', min: 1, max: 100, value: String(growthReq?.kind === 'growth' ? growthReq.value : 40), 'aria-label': '成长条件' });
        const age = el('input', { type: 'number', class: 'sp-input', min: 1, max: 1440, value: String(ageReq?.kind === 'ageSeconds' ? ageReq.value / 60 : 15), 'aria-label': '陪伴分钟条件' });
        const level = el('select', { class: 'sp-filter', 'aria-label': '进化等级条件' }, [el('option', { value: '' }, ['不限等级']), ...Array.from({ length: 5 }, (_, index) => index + 1).map(value => el('option', { value: String(value), selected: levelReq?.kind === 'level' && levelReq.value === value }, [`Lv.${value}`]))]);
        const sizeMin = el('input', { type: 'number', class: 'sp-input', min: 0, max: 100, placeholder: '不限', value: sizeReq?.kind === 'bodySize' && sizeReq.min !== undefined ? String(sizeReq.min) : '', 'aria-label': '体型值下限' });
        const sizeMax = el('input', { type: 'number', class: 'sp-input', min: 0, max: 100, placeholder: '不限', value: sizeReq?.kind === 'bodySize' && sizeReq.max !== undefined ? String(sizeReq.max) : '', 'aria-label': '体型值上限' });
        const trait = el('select', { class: 'sp-filter', 'aria-label': '特质条件' }, [el('option', { value: '' }, ['不需要特质']), ...Object.entries(TRAIT_LABELS).map(([value, label]) => el('option', { value, selected: traitReq?.kind === 'trait' && traitReq.trait === value }, [label]))]);
        const traitValue = el('select', { class: 'sp-filter', 'aria-label': '特质等级条件' }, [el('option', { value: '1', selected: traitReq?.kind !== 'trait' || traitReq.value === 1 }, ['1 级']), el('option', { value: '2', selected: traitReq?.kind === 'trait' && traitReq.value === 2 }, ['2 级'])]);
        const syncEdge = (): void => {
          edge.requirements = [{ kind: 'growth', value: Math.max(1, Number(growth.value) || 40) }, { kind: 'ageSeconds', value: Math.max(1, Number(age.value) || 15) * 60 }];
          if (level.value) edge.requirements.push({ kind: 'level', value: Number(level.value) });
          if (trait.value) edge.requirements.push({ kind: 'trait', trait: trait.value as 'vitality' | 'spirit' | 'affinity', value: Number(traitValue.value) || 1 });
          const min = sizeMin.value.trim() === '' ? undefined : Math.max(0, Math.min(100, Number(sizeMin.value)));
          const max = sizeMax.value.trim() === '' ? undefined : Math.max(0, Math.min(100, Number(sizeMax.value)));
          if (min !== undefined || max !== undefined) edge.requirements.push({ kind: 'bodySize', min, max });
        };
        growth.addEventListener('change', syncEdge); age.addEventListener('change', syncEdge); level.addEventListener('change', syncEdge); trait.addEventListener('change', syncEdge); traitValue.addEventListener('change', syncEdge); sizeMin.addEventListener('change', syncEdge); sizeMax.addEventListener('change', syncEdge);
        main.append(el('div', { class: 'sp-condition-row' }, [el('strong', {}, ['进入这个形态需要']), el('label', {}, ['成长 ', growth]), el('label', {}, ['陪伴分钟 ', age]), el('label', {}, ['等级 ', level]), el('label', {}, ['体型下限 ', sizeMin]), el('label', {}, ['体型上限 ', sizeMax]), el('label', {}, ['特质 ', trait]), traitValue, edge.choiceGroup ? el('span', { class: 'sp-note' }, ['这是一条分支路线；玩家必须明确选择。']) : el('span', { class: 'sp-note' }, ['线性路线，条件满足后由玩家确认。'])]));
      }
    }
    main.append(importInput, packageInput, el('div', { class: 'sp-action-row' }, [actionButton('换一张本机图片重做起点', () => importInput.click(), 'ghost'), actionButton('取消草稿', () => { draft = null; render(); }, 'ghost')]));
    return main;
  };

  const render = (): void => {
    const sameTab = body.dataset['tab'] === tab;
    const mainScroll = sameTab ? body.querySelector<HTMLElement>('.sp-content')?.scrollTop ?? 0 : 0;
    const detailScroll = sameTab ? body.querySelector<HTMLElement>('.sp-detail')?.scrollTop ?? 0 : 0;
    const navScroll = sameTab ? body.querySelector<HTMLElement>('.sp-nav')?.scrollTop ?? 0 : 0;
    body.dataset['tab'] = tab;
    const nav = renderNav();
    let main: HTMLElement, detail: HTMLElement;
    if (tab === 'codex') { main = renderCodexMain(); detail = renderSpeciesDetail(); }
    else if (tab === 'waters') { main = renderWatersMain(); detail = renderSpeciesDetail(); }
    else if (tab === 'forge') { main = renderForgeMain(); detail = renderForgeRail(); }
    else { main = sceneryStudio!.renderMain(); detail = sceneryStudio!.renderDetail(); }
    const status = el('div', { class: 'sp-status', role: 'status', 'aria-live': 'polite' }, [statusText || (tab === 'forge' ? '本机创作，不联网。' : tab === 'scenery' ? '造景只改变视觉与装饰，不改变核心栖位几何。' : '选择一项查看下一步。')]);
    body.replaceChildren(nav, main, detail, status);
    if (sameTab) {
      body.querySelector<HTMLElement>('.sp-content')!.scrollTop = mainScroll;
      body.querySelector<HTMLElement>('.sp-detail')!.scrollTop = detailScroll;
      body.querySelector<HTMLElement>('.sp-nav')!.scrollTop = navScroll;
    }
  };

  let pendingRender = 0;
  const scheduleRender = (): void => { if (pendingRender) return; pendingRender = requestAnimationFrame(() => { pendingRender = 0; void refresh(); }); };
  window.addEventListener('lantern-codex-changed', scheduleRender);
  const unlisten = await bridge.onCodexChanged(scheduleRender);
  sceneryStudio = await createSceneryStudio({ onStatus: setStatus, onChanged: () => render() });
  window.addEventListener('beforeunload', () => { if (pendingRender) cancelAnimationFrame(pendingRender); window.removeEventListener('lantern-codex-changed', scheduleRender); sceneryStudio?.destroy(); void unlisten(); }, { once: true });
  render();
}

const css = `
/* ---- Species codex: deep-sea catalog with calm, modern surfaces ---- */
html[data-view='species'], html[data-view='species'] body { background: var(--abyss-950); color: var(--salt-100); }
html[data-view='species'] body { font-family: var(--font-ui); }
.sp-root { height: 100%; display: grid; grid-template-rows: 64px minmax(0,1fr); background: var(--abyss-950); }
.sp-header { display:flex; align-items:center; gap:12px; padding:10px 16px; border-bottom:1px solid var(--line-1); background:rgba(8,21,33,.72); z-index:2; }
.sp-mark { width:40px; height:40px; display:block; flex-shrink:0; } .sp-mark svg { display:block; width:40px; height:40px; }
.sp-title { min-width:0; } .sp-title h1 { margin:0; font:600 19px/1.2 var(--font-ui); letter-spacing:.03em; color:var(--salt-100); }
.sp-kicker { display:block; font:500 9px/1.45 var(--font-pixel); color:var(--ocean-400); letter-spacing:1.2px; margin-bottom:3px; }
.sp-header-note { margin-left:auto; color:var(--tide-300); font-size:11.5px; white-space:nowrap; }
.sp-close { width:34px; height:34px; flex-shrink:0; border:1px solid var(--line-2); background:rgba(24,54,74,.45); color:var(--tide-300); border-radius:var(--radius-md); display:grid; place-items:center; transition:background .14s ease, color .14s ease, border-color .14s ease; }
.sp-close:hover { background:var(--ocean-tint); border-color:rgba(84,185,211,.5); color:var(--salt-100); }
.sp-close .icon { width:16px; height:16px; display:block; }
.sp-body { min-height:0; display:grid; grid-template-columns:180px minmax(0,1fr) 300px; grid-template-rows:minmax(0,1fr) 30px; }
.sp-nav { grid-row:1; border-right:1px solid var(--line-1); padding:14px 10px; background:transparent; overflow:auto; }
.sp-tabs { display:grid; gap:4px; }
.sp-tab { appearance:none; border:1px solid transparent; border-radius:var(--radius-md); background:transparent; color:var(--tide-300); min-height:40px; padding:8px 11px; display:flex; justify-content:space-between; align-items:center; font:550 13px var(--font-ui); text-align:left; transition:background .14s ease, color .14s ease, border-color .14s ease; }
.sp-tab:hover { background:rgba(24,54,74,.55); color:var(--salt-100); }
.sp-tab[aria-current='page'] { color:var(--salt-100); background:var(--ocean-tint); border-color:rgba(84,185,211,.32); box-shadow:inset 3px 0 0 var(--ocean-500); }
.sp-tab b { font:500 10px var(--font-pixel); color:var(--ocean-400); } .sp-tab b:empty { display:none; }
.sp-summary { margin:16px 4px 10px; display:grid; grid-template-columns:1fr auto; gap:5px 8px; font-size:11px; color:var(--tide-300); } .sp-summary strong { color:var(--pearl-300); font-weight:600; font-variant-numeric:tabular-nums; }
.sp-next-goal { border:1px solid var(--line-1); background:rgba(16,36,53,.6); border-radius:var(--radius-lg); padding:10px 11px; display:grid; gap:5px; margin-top:12px; }
.sp-next-goal small { color:var(--ocean-400); font-size:10.5px; } .sp-next-goal span { font:9px/1.5 var(--font-pixel); color:var(--tide-400); letter-spacing:.04em; }
.sp-content { grid-column:2; grid-row:1; min-width:0; overflow-y:auto; overflow-x:hidden; padding:18px 22px 26px; scrollbar-width:thin; scrollbar-color:rgba(140,217,209,.2) transparent; background:radial-gradient(110% 60% at 70% -10%, rgba(84,185,211,.06), transparent 60%); }
.sp-detail { grid-column:3; grid-row:1; min-width:0; overflow:auto; border-left:1px solid var(--line-1); background:rgba(10,25,38,.72); padding:16px 16px 24px; scrollbar-width:thin; }
.sp-status { grid-column:1 / 4; grid-row:2; border-top:1px solid var(--line-1); background:rgba(8,21,33,.78); padding:6px 14px; color:var(--reef-300); font-size:11px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.sp-toolbar { display:flex; gap:8px; margin-bottom:14px; } .sp-search { flex:1; min-width:0; }
.sp-input,.sp-search,.sp-filter { min-height:34px; border:1px solid var(--line-2); background:rgba(8,21,33,.75); color:var(--salt-100); padding:6px 10px; border-radius:var(--radius-sm); font:12.5px var(--font-ui); outline:none; transition:border-color .14s ease, box-shadow .14s ease; }
.sp-input::placeholder,.sp-search::placeholder { color:var(--tide-400); }
.sp-input:focus,.sp-search:focus,.sp-filter:focus { border-color:var(--ocean-500); box-shadow:var(--focus-ring); }
.sp-filter { min-width:104px; }
.sp-card-grid { display:grid; grid-template-columns:repeat(auto-fill,minmax(150px,1fr)); gap:10px; }
.sp-card { appearance:none; min-height:156px; display:flex; flex-direction:column; align-items:stretch; text-align:left; border:1px solid var(--line-1); background:linear-gradient(180deg,rgba(22,45,64,.9),rgba(16,36,53,.94)); color:var(--salt-100); padding:0; border-radius:14px; overflow:hidden; box-shadow:var(--shadow-1); transition:border-color .14s ease, transform .14s ease, background .14s ease; }
.sp-card:hover,.sp-card:focus-visible { border-color:rgba(84,185,211,.55); transform:translateY(-1px); }
.sp-card[aria-pressed='true'] { border-color:var(--ocean-500); box-shadow:0 0 0 1px rgba(84,185,211,.35), var(--shadow-2); }
.sp-card.locked { filter:saturate(.25); opacity:.72; }
.sp-card-art { height:84px; display:grid; place-items:center; background:rgba(8,21,33,.65); color:var(--tide-300); overflow:hidden; }
.sp-card-art canvas,.sp-form-art canvas,.sp-preview canvas { image-rendering:pixelated; display:block; max-width:100%; }
.sp-card-copy { padding:8px 10px 10px; display:grid; gap:3px; }
.sp-card-copy em,.sp-detail-head em { font:9px/1.3 var(--font-pixel); font-style:normal; color:var(--reef-300); letter-spacing:.6px; }
.sp-card-copy strong { font:600 13.5px var(--font-ui); } .sp-card-copy small { color:var(--tide-300); font-size:10.5px; line-height:1.45; display:-webkit-box; -webkit-line-clamp:2; -webkit-box-orient:vertical; overflow:hidden; }
.sp-section-title { display:flex; justify-content:space-between; align-items:end; margin-bottom:12px; } .sp-section-title h2,.sp-section-title h3 { margin:0; font:600 16px var(--font-ui); }
.sp-section-title p,.sp-intro-copy p,.sp-muted,.sp-description { color:var(--tide-300); font-size:11.5px; line-height:1.65; }
.sp-creature-list { display:grid; gap:6px; }
.sp-creature-row { appearance:none; width:100%; text-align:left; border:1px solid var(--line-1); background:rgba(16,36,53,.6); color:var(--salt-100); padding:10px 11px; border-radius:var(--radius-md); display:flex; justify-content:space-between; align-items:center; transition:border-color .14s ease, background .14s ease; }
.sp-creature-row:hover { border-color:var(--line-3); background:rgba(24,54,74,.6); }
.sp-creature-row[aria-pressed='true'] { border-color:rgba(84,185,211,.6); background:var(--ocean-tint); } .sp-creature-row div { display:grid; gap:3px; } .sp-creature-row small { color:var(--tide-300); }
.sp-row-meta { text-align:right; font:10px/1.5 var(--font-pixel); color:var(--pearl-300); }
.sp-group { margin-bottom:18px; } .sp-group h3 { font:600 12px var(--font-ui); color:var(--reef-300); margin:0 0 7px; letter-spacing:.04em; }
.sp-detail-head { display:flex; justify-content:space-between; gap:8px; align-items:start; } .sp-detail-head h2 { margin:3px 0 1px; font:600 21px/1.2 var(--font-ui); } .sp-detail-head small { color:var(--tide-300); font-style:italic; }
.sp-badge { border:1px solid var(--line-2); border-radius:999px; padding:3px 8px; font:500 9.5px/1.4 var(--font-ui); color:var(--tide-300); background:rgba(8,21,33,.5); }
.sp-badge.on { color:#c4ecf7; background:var(--ocean-tint); border-color:rgba(84,185,211,.45); }
.sp-description { margin:10px 0 12px; } .sp-detail h3 { font:600 11.5px var(--font-ui); color:var(--ocean-400); margin:14px 0 6px; letter-spacing:.04em; }
.sp-form-strip { display:grid; grid-template-columns:1fr 1fr; gap:7px; }
.sp-form { border:1px solid var(--line-1); background:rgba(16,36,53,.6); padding:7px; border-radius:var(--radius-md); display:grid; gap:4px; min-width:0; } .sp-form.current { border-color:var(--ocean-500); background:var(--ocean-tint); }
.sp-form-art { min-height:58px; display:grid; place-items:center; background:rgba(8,21,33,.65); border-radius:8px; } .sp-form strong { font:550 11.5px var(--font-ui); } .sp-form small { color:var(--tide-300); font-size:9.5px; line-height:1.4; }
.sp-btn { appearance:none; border:1px solid var(--line-2); background:rgba(24,54,74,.6); color:var(--salt-100); min-height:32px; padding:6px 11px; border-radius:var(--radius-sm); font:550 11.5px var(--font-ui); letter-spacing:.01em; transition:background .14s ease, border-color .14s ease, color .14s ease, transform .1s ease; }
.sp-btn:hover:not(:disabled) { background:rgba(24,54,74,.95); border-color:rgba(84,185,211,.5); color:var(--salt-100); }
.sp-btn:active:not(:disabled) { transform:translateY(1px); }
.sp-btn.primary { background:var(--ocean-500); border-color:rgba(255,255,255,.14); color:var(--abyss-950); font-weight:650; box-shadow:0 1px 2px rgba(2,10,18,.4), inset 0 1px 0 rgba(255,255,255,.25); }
.sp-btn.primary:hover:not(:disabled) { background:var(--ocean-400); color:var(--abyss-950); border-color:rgba(255,255,255,.2); }
.sp-btn.ghost { background:transparent; border-color:var(--line-2); color:var(--tide-300); } .sp-btn.ghost:hover:not(:disabled) { color:var(--salt-100); background:rgba(24,54,74,.5); border-color:var(--line-3); }
.sp-action-row { display:flex; flex-wrap:wrap; gap:6px; margin-top:10px; }
.sp-empty-card,.sp-lock-card { border:1px solid var(--line-1); border-radius:var(--radius-lg); background:rgba(16,36,53,.6); padding:12px; margin-top:10px; display:grid; gap:7px; } .sp-empty-card p,.sp-lock-card p { margin:0; color:var(--tide-300); font-size:11.5px; line-height:1.6; }
.sp-creature-panel { margin-top:12px; border-top:1px solid var(--line-1); padding-top:12px; } .sp-name-row { display:flex; gap:6px; } .sp-name-row input { flex:1; min-width:0; }
.sp-stat-grid { display:grid; grid-template-columns:1fr 1fr; gap:6px; margin:10px 0; } .sp-stat-grid div { border:1px solid var(--line-1); border-radius:var(--radius-sm); background:rgba(8,21,33,.45); padding:7px 8px; display:grid; gap:2px; } .sp-stat-grid small { color:var(--tide-400); font-size:9.5px; } .sp-stat-grid strong { font:600 12px var(--font-ui); font-variant-numeric:tabular-nums; }
.sp-growth-meters { border:1px solid var(--line-1); border-radius:var(--radius-md); background:rgba(8,21,33,.5); padding:9px 10px; margin:9px 0; display:grid; gap:8px; } .sp-growth-meters > div { display:grid; grid-template-columns:minmax(0,1fr) 96px 48px; align-items:center; gap:6px; font-size:10px; color:var(--tide-300); } .sp-growth-meters > div small { color:var(--pearl-300); text-align:right; font-variant-numeric:tabular-nums; } .sp-growth-meters p { margin:0; color:var(--tide-400); font-size:9.5px; line-height:1.55; }
.sp-bar { display:block; height:8px; border-radius:999px; background:rgba(8,21,33,.85); border:1px solid var(--line-1); overflow:hidden; } .sp-bar i { display:block; height:100%; border-radius:999px; background:linear-gradient(90deg,var(--ocean-500),var(--reef-300)); }
.sp-trait-row { display:grid; grid-template-columns:repeat(3,1fr); gap:6px; margin:9px 0; } .sp-trait { display:grid; gap:3px; font-size:9.5px; color:var(--tide-300); } .sp-trait strong { color:var(--salt-100); font-weight:600; }
.sp-care-row { display:flex; flex-wrap:wrap; gap:5px; margin:8px 0; } .sp-care-row span { border:1px solid var(--line-1); border-radius:999px; padding:2px 7px; font-size:9.5px; color:var(--tide-300); background:rgba(8,21,33,.4); }
.sp-focus-row { border:1px solid var(--line-1); border-radius:var(--radius-md); background:rgba(8,21,33,.45); padding:9px; margin:9px 0; display:grid; gap:7px; } .sp-focus-row > span { color:var(--tide-300); font-size:10px; } .sp-focus-row .sp-btn { display:inline-block; margin-right:4px; }
.sp-evolution { display:grid; gap:8px; margin-top:12px; } .sp-edge { border:1px solid var(--line-1); border-radius:var(--radius-md); background:rgba(16,36,53,.6); padding:9px 10px; } .sp-edge.selected { border-color:var(--ocean-500); background:var(--ocean-tint); } .sp-edge-head { display:flex; justify-content:space-between; gap:6px; font-size:11.5px; } .sp-edge-head span { color:var(--pearl-300); font-variant-numeric:tabular-nums; }
.sp-requirements { display:grid; gap:5px; margin:8px 0; } .sp-req { display:grid; grid-template-columns:1fr 70px auto; align-items:center; gap:6px; font-size:10px; color:var(--tide-300); } .sp-req small { color:var(--reef-300); } .sp-note { color:var(--tide-300); font-size:10px; line-height:1.5; align-self:center; }
.sp-appearance { border-top:1px dashed var(--line-2); margin-top:12px; padding-top:10px; } .sp-pill-row { display:flex; flex-wrap:wrap; gap:5px; margin-top:6px; }
.sp-start-grid { display:grid; grid-template-columns:repeat(auto-fit,minmax(190px,1fr)); gap:11px; margin:12px 0 18px; } .sp-start-card { border:1px solid var(--line-1); border-radius:14px; background:linear-gradient(180deg,rgba(22,45,64,.9),rgba(16,36,53,.94)); padding:14px; display:grid; gap:9px; text-align:left; color:var(--salt-100); min-height:184px; box-shadow:var(--shadow-1); } button.sp-start-card { appearance:none; } .sp-start-card strong { font:600 15px var(--font-ui); color:var(--salt-100); } .sp-start-card span { color:var(--tide-300); font-size:11px; line-height:1.6; }
.sp-mini-form { display:flex; flex-wrap:wrap; gap:5px; } .sp-mini-form .sp-input { width:88px; } .sp-custom-library,.sp-library-row { display:grid; gap:7px; } .sp-library-row { grid-template-columns:1fr auto; align-items:center; border:1px solid var(--line-1); border-radius:var(--radius-md); padding:9px 10px; background:rgba(16,36,53,.6); } .sp-library-row div:first-child { display:grid; gap:3px; } .sp-library-row small { color:var(--tide-300); }
.sp-start-card.external { border-style:dashed; background:rgba(8,21,33,.4); box-shadow:none; } .sp-endpoint { color:var(--reef-300) !important; overflow-wrap:anywhere; } .sp-consent { display:flex; align-items:flex-start; gap:6px; color:var(--tide-300); font-size:10px; line-height:1.55; }
.sp-meta-grid { display:grid; grid-template-columns:minmax(0,1fr) minmax(0,1fr); gap:7px; margin-bottom:8px; } .sp-meta-grid label,.sp-form-fields label { display:grid; gap:4px; min-width:0; font-size:10.5px; color:var(--tide-300); } .sp-meta-grid .sp-input,.sp-meta-grid .sp-filter,.sp-form-fields .sp-input { width:100%; min-width:0; }
.sp-color { width:100%; height:34px; border:1px solid var(--line-2); border-radius:var(--radius-sm); background:rgba(8,21,33,.75); padding:2px; }
.sp-route-bar { display:flex; flex-wrap:wrap; gap:6px; margin:10px 0; } .sp-route-form { appearance:none; border:1px solid var(--line-1); border-radius:var(--radius-sm); background:rgba(16,36,53,.6); color:var(--tide-300); padding:6px 10px; font:500 10.5px var(--font-ui); } .sp-route-form[aria-pressed='true'] { border-color:rgba(84,185,211,.55); color:#c4ecf7; background:var(--ocean-tint); }
.sp-studio { display:grid; grid-template-columns:minmax(220px,1fr) minmax(150px,.75fr); gap:12px; border:1px solid var(--line-1); border-radius:var(--radius-xl); background:linear-gradient(180deg,rgba(22,45,64,.9),rgba(16,36,53,.94)); padding:12px; box-shadow:var(--shadow-1); }
.sp-editor-wrap { display:grid; gap:8px; min-width:0; justify-items:start; }
.sp-canvas-frame { width:256px; height:256px; max-width:100%; display:grid; place-items:center; border:1px solid var(--line-2); border-radius:var(--radius-md); overflow:hidden; background:#0a1a28 repeating-conic-gradient(#10293a 0 25%,#143447 0 50%) 0 0/16px 16px; }
.sp-editor-canvas { width:256px; height:256px; max-width:100%; image-rendering:pixelated; touch-action:none; cursor:crosshair; }
.sp-tool-row,.sp-frame-tabs { display:flex; flex-wrap:wrap; gap:4px; }
.sp-palette { display:grid; grid-template-columns:repeat(8,1fr); gap:3px; } .sp-swatch { width:26px; height:26px; border:1px solid rgba(8,21,33,.9); border-radius:6px; padding:0; } .sp-swatch[aria-pressed='true'] { outline:2px solid var(--ocean-500); outline-offset:2px; }
.sp-form-fields { display:grid; gap:8px; align-content:start; } .sp-form-fields textarea { resize:vertical; min-height:62px; }
.sp-condition-row { margin-top:10px; border:1px solid var(--line-1); border-radius:var(--radius-md); background:rgba(8,21,33,.5); padding:10px; display:flex; flex-wrap:wrap; gap:8px; align-items:center; font-size:10.5px; color:var(--tide-300); } .sp-condition-row input { width:74px; }
.sp-check { border:1px solid var(--line-2); border-radius:var(--radius-sm); padding:8px 10px; margin:10px 0; font-size:11px; } .sp-check.good { border-color:rgba(140,217,209,.45); background:var(--reef-tint); color:#b6ebe4; } .sp-check.bad { border-color:rgba(240,138,114,.45); background:var(--coral-tint); color:#f7b8a9; } .sp-error { color:var(--coral-400); font-size:10.5px; line-height:1.5; margin:5px 0; }
.sp-empty { color:var(--tide-300); padding:22px; text-align:center; font-size:12px; } .forge-rail small { color:var(--tide-300); display:block; margin-top:10px; font-size:10.5px; line-height:1.55; }
.sp-achievements { margin-top:24px; border-top:1px solid var(--line-1); padding-top:16px; } .sp-achievement-grid { display:grid; grid-template-columns:repeat(auto-fit,minmax(160px,1fr)); gap:8px; } .sp-achievement { border:1px solid var(--line-1); border-radius:var(--radius-lg); background:rgba(16,36,53,.55); padding:10px; display:grid; gap:6px; opacity:.68; } .sp-achievement.unlocked { opacity:1; border-color:rgba(233,196,122,.42); background:var(--pearl-tint); } .sp-achievement div { display:grid; gap:3px; } .sp-achievement em { font:8.5px/1.4 var(--font-pixel); font-style:normal; color:var(--reef-300); letter-spacing:.5px; } .sp-achievement strong { font:600 11.5px var(--font-ui); } .sp-achievement p { margin:0; color:var(--tide-300); font-size:10px; line-height:1.55; } .sp-achievement small { color:var(--pearl-300); font-size:10px; }
@media (max-width:900px) {
  .sp-body[data-tab='forge'] { grid-template-columns:158px minmax(0,1fr); grid-template-rows:auto minmax(0,1fr) 30px; }
  .sp-body[data-tab='forge'] .sp-nav { grid-column:1; grid-row:1 / 3; }
  .sp-body[data-tab='forge'] .sp-content { grid-column:2; grid-row:2; padding:14px; }
  .sp-body[data-tab='forge'] .forge-rail { grid-column:2; grid-row:1; display:grid; grid-template-columns:minmax(0,1fr) auto; gap:5px 12px; align-items:center; border-left:0; border-bottom:1px solid var(--line-1); padding:9px 14px; overflow:visible; }
  .sp-body[data-tab='forge'] .forge-rail h2 { grid-column:1; grid-row:1; margin:0; font-size:14px; }
  .sp-body[data-tab='forge'] .forge-rail > p:first-of-type { grid-column:1; grid-row:2; margin:0; font-size:10px; line-height:1.4; }
  .sp-body[data-tab='forge'] .forge-rail .sp-check { grid-column:1; grid-row:3; margin:0; padding:5px 8px; }
  .sp-body[data-tab='forge'] .forge-rail .sp-error { grid-column:1 / -1; margin:2px 0; }
  .sp-body[data-tab='forge'] .forge-rail .sp-btn { grid-column:2; grid-row:1 / 3; min-width:120px; }
  .sp-body[data-tab='forge'] .forge-rail > small { grid-column:1; grid-row:4; margin:0; }
  .sp-body[data-tab='forge'] .sp-status { grid-column:1 / 3; grid-row:3; }
}
@media (max-width:760px) {
  .sp-header-note { display:none; }
  .sp-close { margin-left:auto; }
  .sp-body:not([data-tab='forge']) { grid-template-columns:150px minmax(0,1fr) 240px; }
}
`;
