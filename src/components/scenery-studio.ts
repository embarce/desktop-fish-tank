import * as bridge from '../app/domain/bridge';
import { el } from '../app/lib/dom';
import { LOGICAL_H, LOGICAL_W, RENDER_SCALE, paintConch, paintPillars, paintReefBase, paintReefMotion } from '../app/theme/art';
import { paintSceneryObjects, paintSceneryProps, paintSceneryTheme, registerSceneryAssets } from '../app/theme/scenery-design-art';
import { readSpriteFile } from '../app/theme/species-forge';
import {
  DEFAULT_PILLAR_HEIGHTS, MAX_SCENERY_PROPS, SCENERY_OBJECT_LABELS, SCENERY_PROP_LABELS, SCENERY_THEME_LABELS, SCENERY_THEMES,
  activeScenery, addSceneryProp, clampSceneryObject, clampSceneryProp, createSceneryDesign, defaultSceneryObjects, duplicateSceneryDesign,
  importSceneryPackage, sceneryConch, sceneryPackage, sceneryPillars, updateSceneryDesign, validateSceneryDesign,
  type SceneryAsset, type SceneryBuiltinPropKind, type SceneryDesign, type SceneryObject, type SceneryObjectKind, type SceneryTheme, type SceneryWorkspace,
} from '../app/domain/scenery-design';

export interface SceneryStudio {
  renderMain(): HTMLElement;
  renderDetail(): HTMLElement;
  destroy(): void;
}

interface Options { onStatus(text: string): void; onChanged(): void }

function button(label: string, action: () => void | Promise<void>, cls = '', disabled = false): HTMLButtonElement {
  const node = el('button', { type: 'button', class: `sp-btn ${cls}`, disabled }); node.textContent = label;
  node.addEventListener('click', () => { node.disabled = true; void Promise.resolve(action()).finally(() => { if (node.isConnected) node.disabled = false; }); });
  return node;
}

export async function createSceneryStudio(options: Options): Promise<SceneryStudio> {
  let workspace: SceneryWorkspace = await bridge.loadSceneryWorkspace();
  let selectedId = workspace.activeId ?? workspace.designs[0]?.id ?? '';
  let selectedPropId: string | null = null;
  let selectedObjectId: string | null = null;
  let dragging: 'prop' | 'object' | null = null;
  let activeCanvas: HTMLCanvasElement | null = null;

  const selected = (): SceneryDesign => activeScenery({ ...workspace, activeId: selectedId });
  const applyDesign = (next: SceneryDesign): void => { workspace = updateSceneryDesign(workspace, next); };
  const propLabel = (design: SceneryDesign, prop: SceneryDesign['props'][number]): string => prop.kind === 'custom' ? design.customAssets?.find(asset => asset.id === prop.assetId)?.name ?? '自定义装饰' : SCENERY_PROP_LABELS[prop.kind];
  const addCustomInstance = (asset: SceneryAsset): void => {
    const design = selected(); if (design.props.length >= MAX_SCENERY_PROPS) { options.onStatus(`最多放置 ${MAX_SCENERY_PROPS} 个装饰。`); return; }
    const ordinal = design.props.filter(item => item.assetId === asset.id).length;
    const created = clampSceneryProp({ id: `${design.id}-${asset.id}-${Date.now().toString(36)}-${ordinal}`, kind: 'custom', assetId: asset.id, x: 150 + (ordinal % 4) * 12, y: 196 - (ordinal % 3) * 10, layer: 'front', scale: 1, flip: false });
    applyDesign({ ...design, props: [...design.props, created] }); selectedPropId = created.id; selectedObjectId = null;
    options.onStatus(`已放置「${asset.name}」；可拖动或继续放大、翻转、切换层级。`); options.onChanged();
  };

  const paint = (canvas: HTMLCanvasElement, design: SceneryDesign): void => {
    activeCanvas = canvas;
    const ctx = canvas.getContext('2d')!;
    ctx.setTransform(RENDER_SCALE, 0, 0, RENDER_SCALE, 0, 0); ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, LOGICAL_W, LOGICAL_H);
    ctx.fillStyle = SCENERY_THEMES[design.theme].water; ctx.fillRect(0, 0, LOGICAL_W, LOGICAL_H);
    paintReefBase(ctx);
    paintSceneryTheme(ctx, design);
    paintSceneryProps(ctx, design, 0, 'back');
    paintSceneryObjects(ctx, design, 0, 'back');
    paintReefMotion(ctx, 0);
    paintPillars(ctx, sceneryPillars(design));
    const conch = sceneryConch(design);
    if (conch) paintConch(ctx, { frame: 0, glow: 'off', x: conch.x, y: conch.y });
    paintSceneryObjects(ctx, design, 0, 'front');
    paintSceneryProps(ctx, design, 0, 'front');
    const chosen = design.props.find(item => item.id === selectedPropId);
    if (chosen) {
      ctx.strokeStyle = '#ffe6ab'; ctx.lineWidth = 1;
      const halfW = 8 * chosen.scale, halfH = 12 * chosen.scale;
      ctx.strokeRect(chosen.x - halfW, chosen.y - halfH, halfW * 2, halfH * 2);
    }
    const object = design.objects.find(item => item.id === selectedObjectId);
    if (object) {
      const b = objectBounds(object); ctx.strokeStyle = '#54b9d3'; ctx.lineWidth = 1; ctx.strokeRect(b.x, b.y, b.w, b.h);
    }
  };
  const redraw = (): void => { if (activeCanvas) paint(activeCanvas, selected()); };
  const updateProp = (id: string, patch: Partial<SceneryDesign['props'][number]>): void => {
    const design = selected();
    applyDesign({ ...design, props: design.props.map(item => item.id === id ? clampSceneryProp({ ...item, ...patch }) : item) });
  };
  const objectBounds = (item: SceneryObject): { x: number; y: number; w: number; h: number } => {
    if (item.kind === 'conch') return { x: item.x - 2, y: item.y - 2, w: 24, h: 20 };
    if (item.kind === 'shipwreck') return { x: item.x - 42 * item.scale, y: item.y - 48 * item.scale, w: 84 * item.scale, h: 64 * item.scale };
    const height = DEFAULT_PILLAR_HEIGHTS[item.kind as 'pillar-west' | 'pillar-east'] ?? 140;
    return { x: item.x - 12, y: item.y - 6, w: 24, h: height + 12 };
  };
  const updateObject = (id: string, patch: Partial<SceneryObject>): void => {
    const design = selected(); applyDesign({ ...design, objects: design.objects.map(item => item.id === id ? clampSceneryObject({ ...item, ...patch }) : item) });
  };

  const saveAndApply = async (): Promise<void> => {
    const design = selected();
    const errors = validateSceneryDesign(design);
    if (errors.length) { options.onStatus(errors.join('；')); options.onChanged(); return; }
    try {
      workspace = await bridge.saveSceneryWorkspace({ ...workspace, activeId: design.id });
      options.onStatus(`「${design.name}」已保存并应用到鱼缸。`); options.onChanged();
    } catch (error) { options.onStatus(`没有保存成功：${String(error)}`); options.onChanged(); }
  };

  const newDesign = (duplicate: boolean): void => {
    const result = duplicate ? duplicateSceneryDesign(workspace, selected()) : createSceneryDesign(workspace, null, '新的造景');
    workspace = result.workspace; selectedId = result.design.id; selectedPropId = null;
    options.onStatus(duplicate ? '已复制当前方案；修改后点“保存并应用”。' : '已新建空白方案；核心石洞、水草和珊瑚保持固定。'); options.onChanged();
  };

  const exportDesign = (): void => {
    const design = selected();
    const blob = new Blob([sceneryPackage(design)], { type: 'application/json' });
    const url = URL.createObjectURL(blob), anchor = document.createElement('a'); anchor.href = url; anchor.download = `${design.id}-v${design.version}.tidescenery`; anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000); options.onStatus('已准备本机造景包下载；文件只包含装饰和主题，不包含用户路径。');
  };

  const attachCanvas = (canvas: HTMLCanvasElement, design: SceneryDesign): void => {
    paint(canvas, design);
    void registerSceneryAssets(design).then(() => { if (activeCanvas === canvas) redraw(); }).catch(() => {});
    const point = (event: PointerEvent): { x: number; y: number } => { const r = canvas.getBoundingClientRect(); return { x: (event.clientX - r.left) / r.width * LOGICAL_W, y: (event.clientY - r.top) / r.height * LOGICAL_H }; };
    const hitProp = (x: number, y: number): string | null => {
      let best: string | null = null, distance = Infinity;
      for (const item of design.props) { const d = Math.hypot(item.x - x, item.y - y); if (d < 13 * item.scale && d < distance) { best = item.id; distance = d; } }
      return best;
    };
    const hitObject = (x: number, y: number): string | null => {
      for (const item of [...design.objects].reverse()) {
        const b = objectBounds(item); if (x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) return item.id;
      }
      return null;
    };
    canvas.addEventListener('pointerdown', event => {
      const pointAt = point(event); const foundObject = hitObject(pointAt.x, pointAt.y), foundProp = foundObject ? null : hitProp(pointAt.x, pointAt.y);
      selectedObjectId = foundObject; selectedPropId = foundProp;
      if (foundObject || foundProp) { dragging = foundObject ? 'object' : 'prop'; canvas.setPointerCapture(event.pointerId); }
      redraw(); if (!foundObject && !foundProp) options.onChanged();
    });
    canvas.addEventListener('pointermove', event => {
      if (!dragging) return; const p = point(event);
      if (dragging === 'object' && selectedObjectId) updateObject(selectedObjectId, { x: p.x, y: p.y });
      else if (dragging === 'prop' && selectedPropId) updateProp(selectedPropId, { x: p.x, y: p.y });
      redraw();
    });
    const finish = (): void => { if (!dragging) return; dragging = null; options.onChanged(); };
    canvas.addEventListener('pointerup', finish); canvas.addEventListener('pointercancel', finish);
    canvas.addEventListener('keydown', event => {
      if ((!selectedPropId && !selectedObjectId) || !['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) return;
      event.preventDefault(); const dx = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0, dy = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
      const step = event.shiftKey ? 8 : 2;
      if (selectedObjectId) { const object = selected().objects.find(item => item.id === selectedObjectId); if (!object) return; updateObject(object.id, { x: object.x + dx * step, y: object.y + dy * step }); redraw(); options.onChanged(); return; }
      const prop = selected().props.find(item => item.id === selectedPropId); if (!prop) return;
      updateProp(prop.id, { x: prop.x + dx * step, y: prop.y + dy * step }); redraw(); options.onChanged();
    });
  };

  const renderMain = (): HTMLElement => {
    const main = el('section', { class: 'sp-content sc-content' });
    const fileInput = el('input', { type: 'file', accept: '.tidescenery,application/json', hidden: true });
    const assetInput = el('input', { type: 'file', accept: 'image/png,image/webp,image/jpeg', hidden: true });
    fileInput.addEventListener('change', () => {
      const file = fileInput.files?.[0]; if (!file) return;
      void file.text().then(text => JSON.parse(text) as unknown).then(raw => {
        const imported = importSceneryPackage(workspace, raw); workspace = imported.workspace;
        if (imported.design) { selectedId = imported.design.id; selectedPropId = null; options.onStatus(`已导入「${imported.design.name}」；点“保存并应用”后才会进入鱼缸。`); }
        else options.onStatus(imported.errors.join('；'));
        options.onChanged();
      }).catch(error => { options.onStatus(`导入失败：${String(error)}`); options.onChanged(); });
    });
    assetInput.addEventListener('change', () => {
      const file = assetInput.files?.[0]; if (!file) return;
      options.onStatus('正在本机抠图、量化并生成装饰三帧……');
      void readSpriteFile(file, 48).then(sprite => {
        const asset: SceneryAsset = { id: `asset-${Date.now().toString(36)}`, name: (file.name.replace(/\.[^.]+$/, '') || '自定义装饰').slice(0, 24), width: sprite.width, height: sprite.height, frames: sprite.frames };
        applyDesign({ ...selected(), customAssets: [...(selected().customAssets ?? []), asset] });
        addCustomInstance(asset); options.onStatus(sprite.note);
      }).catch(error => { options.onStatus(String(error)); options.onChanged(); });
    });
    const head = el('div', { class: 'sc-head' }, [
      el('div', {}, [el('h2', {}, ['造景方案']), el('p', {}, ['装饰只改变水体色调和前景/后景点缀；交互用的石洞、海草和粉珊瑚保持固定。'])]),
      el('div', { class: 'sp-action-row' }, [button('新建空白', () => newDesign(false), 'ghost'), button('复制当前', () => newDesign(true), 'ghost'), button('导入装饰素材', () => assetInput.click()), button('导入 .tidescenery', () => fileInput.click(), 'ghost'), button('导出', exportDesign, 'ghost')]),
    ]);
    main.append(head, fileInput, assetInput);

    const list = el('div', { class: 'sc-list' });
    for (const design of workspace.designs) {
      const card = el('button', { type: 'button', class: 'sc-card', 'aria-pressed': design.id === selectedId }, [
        el('i', { class: 'sc-theme-dot', style: `background:${SCENERY_THEMES[design.theme].accent}` }),
        el('span', {}, [el('strong', {}, [design.name]), el('small', {}, [`${SCENERY_THEME_LABELS[design.theme]} · ${design.props.length} 个装饰${design.id === workspace.activeId ? ' · 已应用' : ''}`])]),
      ]);
      card.addEventListener('click', () => { selectedId = design.id; selectedPropId = null; selectedObjectId = null; options.onChanged(); }); list.append(card);
    }
    main.append(list);

    const design = selected();
    const name = el('input', { type: 'text', class: 'sp-input', value: design.name, maxlength: 24, 'aria-label': '造景方案名' });
    const description = el('input', { type: 'text', class: 'sp-input', value: design.description, maxlength: 160, 'aria-label': '造景方案说明', placeholder: '这套方案适合怎样的水域' });
    const theme = el('select', { class: 'sp-filter', 'aria-label': '水体主题' }, Object.entries(SCENERY_THEME_LABELS).map(([value, label]) => el('option', { value, selected: design.theme === value }, [label])));
    name.addEventListener('change', () => { applyDesign({ ...selected(), name: name.value.trim() || '未命名造景' }); options.onChanged(); });
    description.addEventListener('change', () => { applyDesign({ ...selected(), description: description.value.trim() }); options.onChanged(); });
    theme.addEventListener('change', () => { applyDesign({ ...selected(), theme: theme.value as SceneryTheme }); options.onChanged(); });
    main.append(el('div', { class: 'sc-meta' }, [el('label', {}, [el('span', {}, ['方案名']), name]), el('label', {}, [el('span', {}, ['主题']), theme]), el('label', { class: 'wide' }, [el('span', {}, ['说明']), description])]));

    const tools = el('div', { class: 'sc-tools' });
    for (const kind of Object.keys(SCENERY_PROP_LABELS) as SceneryBuiltinPropKind[]) {
      const add = button(`+ ${SCENERY_PROP_LABELS[kind]}`, () => {
        const result = addSceneryProp(selected(), kind); if (!result.prop) { options.onStatus(`最多放置 ${MAX_SCENERY_PROPS} 个装饰。`); return; }
        applyDesign(result.design); selectedPropId = result.prop.id; selectedObjectId = null; options.onStatus(`已添加${SCENERY_PROP_LABELS[kind]}；可直接拖动，也可在右侧精确调整。`); options.onChanged();
      }, 'ghost', design.props.length >= MAX_SCENERY_PROPS);
      tools.append(add);
    }
    main.append(tools);
    const assets = design.customAssets ?? [];
    if (assets.length) {
      const library = el('div', { class: 'sc-asset-library' }, [el('strong', {}, ['自定义素材'])]);
      for (const asset of assets) {
        const add = button('+ 放置', () => addCustomInstance(asset), 'ghost', design.props.length >= MAX_SCENERY_PROPS);
        const chip = el('div', { class: 'sc-asset-chip' }, [el('img', { src: asset.frames[2] ?? asset.frames[0] ?? '', alt: '', width: 32, height: 32 }), el('span', {}, [asset.name, el('small', {}, [`${asset.width}×${asset.height} · 3 帧`])]), add]);
        library.append(chip);
      }
      main.append(library);
    }
    const objectTools = el('div', { class: 'sc-object-tools' });
    for (const kind of ['conch', 'pillar-west', 'shipwreck'] as SceneryObjectKind[]) {
      const existing = design.objects.find(item => item.kind === kind);
      const label = SCENERY_OBJECT_LABELS[kind];
      objectTools.append(button(existing?.enabled ? `管理 · ${label}` : `启用 · ${label}`, () => {
        let object = existing;
        if (!object) {
          object = defaultSceneryObjects().find(item => item.kind === kind)!;
          applyDesign({ ...selected(), objects: [...selected().objects, object] });
        } else if (!object.enabled) updateObject(object.id, { enabled: true });
        selectedObjectId = object.id; selectedPropId = null; options.onStatus(`${label}已选中，可直接拖动或调整属性。`); options.onChanged();
      }, existing?.enabled ? 'ghost' : ''));
    }
    main.append(el('div', { class: 'sc-object-bar' }, [el('strong', {}, ['功能与大型造景']), objectTools]));

    const canvas = el('canvas', { width: LOGICAL_W * RENDER_SCALE, height: LOGICAL_H * RENDER_SCALE, class: 'sc-preview-canvas', tabindex: 0, 'aria-label': '造景方案预览，可拖动装饰，方向键微调' });
    attachCanvas(canvas, design);
    main.append(el('div', { class: 'sc-preview-frame' }, [canvas, el('span', { class: 'sc-preview-hint' }, ['拖动装饰 · 方向键微调 · Shift 加速']) ]));
    main.append(el('div', { class: 'sp-action-row sc-save-row' }, [button('保存并应用', saveAndApply, 'primary')]));
    return main;
  };

  const renderDetail = (): HTMLElement => {
    const design = selected(); const errors = validateSceneryDesign(design);
    const detail = el('aside', { class: 'sp-detail sc-detail', 'aria-label': '造景属性与检查' });
    detail.append(el('h2', {}, ['方案属性']), el('p', { class: 'sc-detail-copy' }, [design.description || '还没有填写说明。']));
    const check = el('div', { class: `sp-check ${errors.length ? 'bad' : 'good'}` }, [el('strong', {}, [errors.length ? `${errors.length} 项需要处理` : '可以保存并应用'])]);
    detail.append(check, el('div', { class: 'sc-summary' }, [el('span', {}, ['水体主题']), el('b', {}, [SCENERY_THEME_LABELS[design.theme]]), el('span', {}, ['装饰数量']), el('b', {}, [`${design.props.length} / ${MAX_SCENERY_PROPS}`]), el('span', {}, ['当前状态']), el('b', {}, [design.id === workspace.activeId ? '正在鱼缸使用' : '尚未应用'])]));
    if (workspace.designs.length > 1) detail.append(el('div', { class: 'sp-action-row' }, [button('删除这个方案', () => {
      const remaining = workspace.designs.filter(item => item.id !== design.id);
      workspace = { ...workspace, designs: remaining, activeId: workspace.activeId === design.id ? remaining[0]!.id : workspace.activeId };
      selectedId = remaining[0]!.id; selectedPropId = null; selectedObjectId = null; options.onStatus('方案已从列表移除；保存后才会从数据库删除。'); options.onChanged();
    }, 'ghost')]));
    const objectList = el('div', { class: 'sc-object-list' }, [el('h3', {}, ['功能与大型造景'])]);
    for (const object of design.objects) {
      const row = el('button', { type: 'button', class: 'sc-object-row', 'aria-pressed': selectedObjectId === object.id }, [
        el('span', {}, [SCENERY_OBJECT_LABELS[object.kind], el('small', {}, [object.enabled ? `${object.x}, ${object.y}` : '已取消'])]),
        el('b', {}, [object.enabled ? '显示中' : '已隐藏']),
      ]);
      row.addEventListener('click', () => { selectedObjectId = object.id; selectedPropId = null; options.onChanged(); }); objectList.append(row);
    }
    detail.append(objectList);
    for (const error of errors) detail.append(el('p', { class: 'sp-error' }, [error]));
    const object = design.objects.find(item => item.id === selectedObjectId);
    const prop = design.props.find(item => item.id === selectedPropId);
    if (object) {
      const x = el('input', { type: 'number', class: 'sp-input', value: String(object.x), 'aria-label': '造景对象横坐标' });
      const y = el('input', { type: 'number', class: 'sp-input', value: String(object.y), 'aria-label': '造景对象纵坐标' });
      x.addEventListener('change', () => { updateObject(object.id, { x: Number(x.value) }); options.onChanged(); });
      y.addEventListener('change', () => { updateObject(object.id, { y: Number(y.value) }); options.onChanged(); });
      const actions = el('div', { class: 'sp-action-row' });
      actions.append(button(object.enabled ? '取消这个造景' : '恢复显示', () => { updateObject(object.id, { enabled: !object.enabled }); options.onStatus(object.enabled ? `${SCENERY_OBJECT_LABELS[object.kind]}已取消；保存并应用后会从鱼缸移除。` : `${SCENERY_OBJECT_LABELS[object.kind]}已恢复。`); options.onChanged(); }, object.enabled ? 'ghost' : 'primary'));
      if (object.kind === 'shipwreck') {
        actions.append(button(object.layer === 'front' ? '位于前景' : '位于后景', () => { updateObject(object.id, { layer: object.layer === 'front' ? 'back' : 'front' }); options.onChanged(); }, 'ghost'));
        actions.append(button(object.scale === 1 ? '放大到 2×' : '缩小到 1×', () => { updateObject(object.id, { scale: object.scale === 1 ? 2 : 1 }); options.onChanged(); }, 'ghost'));
        actions.append(button(object.flip ? '已翻转' : '翻转', () => { updateObject(object.id, { flip: !object.flip }); options.onChanged(); }, 'ghost'));
      }
      detail.append(el('div', { class: 'sc-prop-card sc-object-card' }, [el('h3', {}, [`选中 · ${SCENERY_OBJECT_LABELS[object.kind]}`]), el('div', { class: 'sc-position' }, [el('label', {}, ['X ', x]), el('label', {}, ['Y ', y])]), actions,
        el('p', { class: 'sc-note' }, [object.kind === 'conch' ? '海螺会同时控制绘制、悬停提示和点击聊天入口；取消后不会留下透明热区。' : object.kind === 'shipwreck' ? '沉船只影响观感，不占栖位。' : '遗迹柱平时只露沙中残基，阿曜盘柱时破沙升起；坐标同步给 Pond，取消后不会选择该柱。'])]));
    } else if (prop) {
      const x = el('input', { type: 'number', class: 'sp-input', min: 10, max: 310, value: String(prop.x), 'aria-label': '装饰横坐标' });
      const y = el('input', { type: 'number', class: 'sp-input', min: 78, max: 262, value: String(prop.y), 'aria-label': '装饰纵坐标' });
      x.addEventListener('change', () => { updateProp(prop.id, { x: Number(x.value) }); options.onChanged(); });
      y.addEventListener('change', () => { updateProp(prop.id, { y: Number(y.value) }); options.onChanged(); });
      const actions = el('div', { class: 'sp-action-row' });
      actions.append(button(prop.layer === 'front' ? '位于前景' : '位于后景', () => { updateProp(prop.id, { layer: prop.layer === 'front' ? 'back' : 'front' }); options.onChanged(); }, 'ghost'));
      const nextScale = prop.scale === 1 ? 2 : prop.scale === 2 ? 3 : 1;
      actions.append(button(`放大到 ${nextScale}×`, () => { updateProp(prop.id, { scale: nextScale }); options.onChanged(); }, 'ghost'));
      actions.append(button(prop.flip ? '已翻转' : '翻转', () => { updateProp(prop.id, { flip: !prop.flip }); options.onChanged(); }, 'ghost'));
      actions.append(button('删除装饰', () => { applyDesign({ ...selected(), props: selected().props.filter(item => item.id !== prop.id) }); selectedPropId = null; options.onStatus('装饰已移除。'); options.onChanged(); }, 'ghost'));
      detail.append(el('div', { class: 'sc-prop-card' }, [el('h3', {}, [`选中 · ${propLabel(design, prop)}`]), el('div', { class: 'sc-position' }, [el('label', {}, ['X ', x]), el('label', {}, ['Y ', y])]), actions, prop.kind === 'custom' ? el('p', { class: 'sc-note' }, ['素材与三帧保存在本机方案中；同一素材可放置多次，每次独立调整位置和大小。']) : el('p', { class: 'sc-note' }, [`当前 ${prop.scale}× · ${prop.layer === 'front' ? '前景' : '后景'}${prop.flip ? ' · 已翻转' : ''}`])]));
    } else {
      detail.append(el('div', { class: 'sc-help' }, [el('strong', {}, ['怎样设计']), el('p', {}, ['1. 选一个方案，或新建/复制。']), el('p', {}, ['2. 从上方添加装饰，在预览里拖动；选中后可在右侧调整层级、大小和翻转。']), el('p', {}, ['3. 水体主题影响整体色调，所有装饰都限制在可摆放区域内。']), el('p', {}, ['4. “保存并应用”会写入本机数据库并立即更新鱼缸。'])]));
    }
    detail.append(el('div', { class: 'sc-fixed-note' }, [el('strong', {}, ['固定生态地形']), el('p', {}, ['石洞、左侧海草和右侧粉珊瑚与礁石画面、裁切动画和寻路绑定，继续固定。海螺、遗迹残柱和沉船可以移动或取消；顶部龙门属于化龙仪式，始终固定。'])]));
    return detail;
  };

  const unlisten = await bridge.onSceneryChanged(() => { void bridge.loadSceneryWorkspace().then(next => { workspace = next; selectedId = next.activeId ?? selectedId; options.onChanged(); }).catch(() => {}); });
  return { renderMain, renderDetail, destroy: () => { void unlisten(); activeCanvas = null; } };
}

export const sceneryStudioCss = `
/* ---- Scenery studio: same deep-sea surfaces as the rest of the codex ---- */
.sc-head { display:flex; justify-content:space-between; align-items:flex-start; gap:12px; margin-bottom:12px; } .sc-head h2 { margin:0; font:600 17px var(--font-ui); } .sc-head p { margin:5px 0 0; color:var(--tide-300); font-size:11px; line-height:1.6; max-width:52ch; }
.sc-list { display:grid; grid-template-columns:repeat(auto-fit,minmax(158px,1fr)); gap:7px; margin-bottom:10px; }
.sc-card { appearance:none; border:1px solid var(--line-1); border-radius:var(--radius-md); background:rgba(16,36,53,.6); color:var(--salt-100); display:flex; align-items:center; gap:9px; padding:8px 10px; text-align:left; transition:border-color .14s ease, background .14s ease; }
.sc-card:hover { border-color:var(--line-3); background:rgba(24,54,74,.65); }
.sc-card[aria-pressed='true'] { border-color:rgba(84,185,211,.6); background:var(--ocean-tint); }
.sc-theme-dot { width:18px; height:28px; border:1px solid var(--line-2); border-radius:5px; flex-shrink:0; }
.sc-card span { display:grid; gap:2px; min-width:0; } .sc-card strong { font:550 11.5px var(--font-ui); } .sc-card small { color:var(--tide-300); font-size:9.5px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.sc-meta { display:grid; grid-template-columns:minmax(0,1fr) 120px; gap:7px; margin-bottom:9px; } .sc-meta label { display:grid; gap:4px; min-width:0; font-size:10px; color:var(--tide-300); } .sc-meta label.wide { grid-column:1 / -1; } .sc-meta .sp-input,.sc-meta .sp-filter { width:100%; min-width:0; }
.sc-tools { display:flex; flex-wrap:wrap; gap:6px; margin-bottom:9px; }
.sc-object-bar { display:flex; align-items:center; flex-wrap:wrap; gap:7px; margin:0 0 9px; padding:8px 10px; border:1px solid var(--line-1); border-radius:var(--radius-md); background:rgba(8,21,33,.5); } .sc-object-bar > strong { color:var(--tide-400); font-size:10px; font-weight:600; letter-spacing:.04em; } .sc-object-tools { display:flex; flex-wrap:wrap; gap:6px; }
.sc-asset-library { display:flex; flex-wrap:wrap; align-items:stretch; gap:7px; margin:0 0 9px; padding:9px 10px; border:1px solid var(--line-1); border-radius:var(--radius-md); background:rgba(8,21,33,.5); } .sc-asset-library > strong { width:100%; color:var(--tide-400); font-size:10px; font-weight:600; letter-spacing:.04em; }
.sc-asset-chip { display:flex; align-items:center; gap:7px; border:1px solid var(--line-1); border-radius:var(--radius-sm); background:rgba(16,36,53,.65); padding:5px 7px; } .sc-asset-chip img { width:40px; height:40px; object-fit:contain; image-rendering:pixelated; background:rgba(8,21,33,.75); border:1px solid var(--line-1); border-radius:6px; } .sc-asset-chip > span { display:grid; gap:2px; font-size:10.5px; } .sc-asset-chip small { color:var(--tide-400); font-size:9px; }
.sc-preview-frame { position:relative; border:1px solid var(--line-2); border-radius:var(--radius-md); overflow:hidden; background:var(--abyss-950); max-width:640px; box-shadow:var(--shadow-1); } .sc-preview-canvas { display:block; width:100%; height:auto; aspect-ratio:8 / 7; image-rendering:pixelated; cursor:grab; touch-action:none; } .sc-preview-canvas:active { cursor:grabbing; } .sc-preview-hint { position:absolute; left:8px; bottom:8px; padding:4px 8px; border-radius:999px; background:rgba(8,21,33,.78); border:1px solid var(--line-1); color:var(--tide-300); font-size:9.5px; pointer-events:none; }
.sc-save-row { justify-content:flex-end; } .sc-detail h2 { margin:0 0 6px; font:600 17px var(--font-ui); } .sc-detail-copy { color:var(--tide-300); font-size:11px; line-height:1.6; margin:0 0 10px; } .sc-summary { display:grid; grid-template-columns:1fr auto; gap:5px 8px; font-size:10.5px; color:var(--tide-300); margin:8px 0 12px; } .sc-summary b { color:var(--pearl-300); font-weight:600; font-variant-numeric:tabular-nums; }
.sc-prop-card { border:1px solid var(--line-1); border-radius:var(--radius-md); background:rgba(16,36,53,.6); padding:10px; margin:10px 0; } .sc-prop-card h3 { margin:0 0 8px; font:600 12px var(--font-ui); color:var(--salt-100); }
.sc-position { display:grid; grid-template-columns:1fr 1fr; gap:7px; } .sc-position label { display:flex; align-items:center; gap:5px; font-size:10px; color:var(--tide-300); } .sc-position input { width:100%; min-width:0; }
.sc-help,.sc-fixed-note { border:1px solid var(--line-1); border-radius:var(--radius-md); padding:9px 10px; margin-top:10px; background:rgba(8,21,33,.45); } .sc-help strong,.sc-fixed-note strong { color:var(--reef-300); font-size:10.5px; } .sc-help p,.sc-fixed-note p { margin:5px 0 0; color:var(--tide-300); font-size:10px; line-height:1.6; }
.sc-object-list { display:grid; gap:5px; margin:8px 0 10px; } .sc-object-list h3 { margin:0 0 2px; font:600 12px var(--font-ui); color:var(--salt-100); }
.sc-object-row { appearance:none; border:1px solid var(--line-1); border-radius:var(--radius-sm); background:rgba(16,36,53,.6); color:var(--salt-100); display:flex; justify-content:space-between; align-items:center; gap:6px; padding:7px 9px; text-align:left; transition:border-color .14s ease, background .14s ease; } .sc-object-row:hover { border-color:var(--line-3); } .sc-object-row[aria-pressed='true'] { border-color:rgba(84,185,211,.6); background:var(--ocean-tint); } .sc-object-row span { display:grid; gap:2px; font-size:10.5px; } .sc-object-row small { color:var(--tide-300); font:9px var(--font-pixel); } .sc-object-row b { color:var(--pearl-300); font-size:9px; }
.sc-note { margin:7px 0 0; color:var(--tide-300); font-size:10px; line-height:1.55; }
@media (max-width:760px) { .sc-head { flex-direction:column; } .sc-meta { grid-template-columns:1fr 1fr; } }
`;
