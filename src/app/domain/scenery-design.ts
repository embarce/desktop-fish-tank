/** Local scenery schemes. Core reef interactions stay fixed; schemes style the water and add decor props. */

export type SceneryTheme = 'reef' | 'kelp' | 'dusk' | 'jade';
export type SceneryPropKind = 'shell' | 'starfish' | 'pebble' | 'grass' | 'coral-chip' | 'lantern';
export type SceneryLayer = 'back' | 'front';

export interface SceneryProp {
  id: string;
  kind: SceneryPropKind;
  x: number;
  y: number;
  layer: SceneryLayer;
  scale: 1 | 2;
  flip: boolean;
}

export interface SceneryDesign {
  id: string;
  version: number;
  name: string;
  description: string;
  theme: SceneryTheme;
  props: SceneryProp[];
  createdAt: string;
  updatedAt: string;
}

export interface SceneryWorkspace {
  formatVersion: 1;
  revision: number;
  activeId: string | null;
  designs: SceneryDesign[];
}

export const SCENERY_BOUNDS = { xMin: 10, xMax: 310, yMin: 78, yMax: 262 } as const;
export const MAX_SCENERY_PROPS = 24;

export const SCENERY_THEME_LABELS: Record<SceneryTheme, string> = {
  reef: '礁石本色',
  kelp: '海藻青',
  dusk: '暮色紫',
  jade: '青玉浅滩',
};

export const SCENERY_PROP_LABELS: Record<SceneryPropKind, string> = {
  shell: '贝壳', starfish: '海星', pebble: '卵石', grass: '短草', 'coral-chip': '珊瑚枝', lantern: '潮灯',
};

export const SCENERY_THEMES: Record<SceneryTheme, { water: string; overlay: string; accent: string; paper: string }> = {
  reef: { water: '#0a3947', overlay: '#f7efd900', accent: '#f2ca84', paper: '#143842' },
  kelp: { water: '#0c4140', overlay: '#4f9f6b16', accent: '#a8d77a', paper: '#123b36' },
  dusk: { water: '#182a4a', overlay: '#8c67b01b', accent: '#d6b4e6', paper: '#202d4f' },
  jade: { water: '#17494c', overlay: '#93e6cd14', accent: '#93e6cd', paper: '#153f42' },
};

function nowIso(now: Date): string { return now.toISOString(); }
function prop(id: string, kind: SceneryPropKind, x: number, y: number, layer: SceneryLayer = 'back', scale: 1 | 2 = 1, flip = false): SceneryProp {
  return { id, kind, x, y, layer, scale, flip };
}

export function defaultSceneryWorkspace(now = new Date()): SceneryWorkspace {
  const stamp = nowIso(now);
  const designs: SceneryDesign[] = [
    {
      id: 'scenery-classic', version: 1, name: '默认礁景', description: '保留原来的礁石岛构图，不加多余装饰。', theme: 'reef', props: [], createdAt: stamp, updatedAt: stamp,
    },
    {
      id: 'scenery-kelp', version: 1, name: '海藻庭院', description: '短草、卵石和贝壳沿礁床两侧展开，适合群游鱼。', theme: 'kelp',
      props: [prop('kelp-1', 'grass', 44, 216, 'front'), prop('kelp-2', 'grass', 90, 232, 'back'), prop('kelp-3', 'pebble', 122, 246), prop('kelp-4', 'shell', 212, 246), prop('kelp-5', 'starfish', 278, 235, 'front'), prop('kelp-6', 'lantern', 270, 132, 'front')], createdAt: stamp, updatedAt: stamp,
    },
    {
      id: 'scenery-dusk', version: 1, name: '暮色珊瑚', description: '紫调水体配以珊瑚枝和一盏暖灯。', theme: 'dusk',
      props: [prop('dusk-1', 'coral-chip', 32, 226), prop('dusk-2', 'coral-chip', 286, 216, 'back', 2, true), prop('dusk-3', 'lantern', 222, 128, 'front'), prop('dusk-4', 'starfish', 118, 244, 'front'), prop('dusk-5', 'pebble', 74, 246)], createdAt: stamp, updatedAt: stamp,
    },
    {
      id: 'scenery-jade', version: 1, name: '青玉浅滩', description: '更清亮的浅水色，海星和贝壳分成前后两层。', theme: 'jade',
      props: [prop('jade-1', 'shell', 38, 238, 'front'), prop('jade-2', 'starfish', 76, 247), prop('jade-3', 'grass', 116, 224), prop('jade-4', 'pebble', 226, 247), prop('jade-5', 'coral-chip', 282, 222, 'back', 1, true)], createdAt: stamp, updatedAt: stamp,
    },
  ];
  return { formatVersion: 1, revision: 1, activeId: 'scenery-classic', designs };
}

export function clampSceneryProp(source: SceneryProp): SceneryProp {
  return {
    ...source,
    x: Math.round(Math.max(SCENERY_BOUNDS.xMin, Math.min(SCENERY_BOUNDS.xMax, source.x))),
    y: Math.round(Math.max(SCENERY_BOUNDS.yMin, Math.min(SCENERY_BOUNDS.yMax, source.y))),
    scale: source.scale === 2 ? 2 : 1,
    flip: Boolean(source.flip),
    layer: source.layer === 'front' ? 'front' : 'back',
  };
}

export function activeScenery(workspace: SceneryWorkspace): SceneryDesign {
  return workspace.designs.find(design => design.id === workspace.activeId) ?? workspace.designs[0] ?? defaultSceneryWorkspace().designs[0]!;
}

export function createSceneryDesign(workspace: SceneryWorkspace, preset: SceneryDesign | null, name: string, now = new Date()): { workspace: SceneryWorkspace; design: SceneryDesign } {
  const stamp = nowIso(now);
  let index = 1, id = `scenery-${Date.now().toString(36)}`;
  while (workspace.designs.some(item => item.id === id)) id = `scenery-${Date.now().toString(36)}-${index++}`;
  const cleanName = name.trim().slice(0, 24) || '未命名造景';
  const design: SceneryDesign = preset
    ? { ...JSON.parse(JSON.stringify(preset)) as SceneryDesign, id, version: 1, name: cleanName, createdAt: stamp, updatedAt: stamp, props: (preset.props ?? []).map((item, i) => clampSceneryProp({ ...item, id: `${id}-prop-${i + 1}` })) }
    : { id, version: 1, name: cleanName, description: '从固定礁石构图开始，用自己的装饰完成方案。', theme: 'reef', props: [], createdAt: stamp, updatedAt: stamp };
  return { workspace: { ...workspace, activeId: id, designs: [...workspace.designs, design] }, design };
}

export function updateSceneryDesign(workspace: SceneryWorkspace, design: SceneryDesign, now = new Date()): SceneryWorkspace {
  return { ...workspace, designs: workspace.designs.map(item => item.id === design.id ? { ...design, updatedAt: nowIso(now) } : item) };
}

export function saveSceneryAsVersion(workspace: SceneryWorkspace, design: SceneryDesign, now = new Date()): SceneryWorkspace {
  const updated = { ...design, version: design.version + 1, updatedAt: nowIso(now) };
  return updateSceneryDesign(workspace, updated, now);
}

export function duplicateSceneryDesign(workspace: SceneryWorkspace, design: SceneryDesign, now = new Date()): { workspace: SceneryWorkspace; design: SceneryDesign } {
  return createSceneryDesign(workspace, design, `${design.name} · 副本`, now);
}

export function addSceneryProp(design: SceneryDesign, kind: SceneryPropKind): { design: SceneryDesign; prop?: SceneryProp } {
  if (design.props.length >= MAX_SCENERY_PROPS) return { design };
  const ordinal = design.props.filter(item => item.kind === kind).length;
  const base: Record<SceneryPropKind, readonly [number, number]> = {
    shell: [70, 240], starfish: [100, 220], pebble: [135, 248], grass: [52, 224], 'coral-chip': [284, 224], lantern: [252, 136],
  };
  const [bx, by] = base[kind];
  const created = clampSceneryProp({ id: `${design.id}-${kind}-${Date.now().toString(36)}-${ordinal}`, kind, x: bx + (ordinal % 5) * 10, y: by - (ordinal % 4) * 8, layer: kind === 'lantern' || kind === 'starfish' ? 'front' : 'back', scale: 1, flip: false });
  return { design: { ...design, props: [...design.props, created] }, prop: created };
}

export function validateSceneryDesign(design: SceneryDesign): string[] {
  const errors: string[] = [];
  if (!design.name.trim()) errors.push('造景方案需要名字');
  if (!(design.theme in SCENERY_THEME_LABELS)) errors.push('未知的造景主题');
  if (design.props.length > MAX_SCENERY_PROPS) errors.push(`最多放置 ${MAX_SCENERY_PROPS} 个装饰`);
  const ids = new Set<string>();
  for (const item of design.props) {
    if (!item.id || ids.has(item.id)) errors.push('装饰 ID 重复');
    ids.add(item.id);
    if (!(item.kind in SCENERY_PROP_LABELS)) errors.push('包含不支持的装饰类型');
    if (!Number.isFinite(item.x) || !Number.isFinite(item.y) || item.x < SCENERY_BOUNDS.xMin || item.x > SCENERY_BOUNDS.xMax || item.y < SCENERY_BOUNDS.yMin || item.y > SCENERY_BOUNDS.yMax) errors.push(`「${SCENERY_PROP_LABELS[item.kind] ?? item.kind}」超出可摆放区域`);
    if (item.scale !== 1 && item.scale !== 2) errors.push('装饰缩放只支持 1× 或 2×');
  }
  return errors;
}

export function sceneryPackage(design: SceneryDesign): string {
  return JSON.stringify({ format: 'tidescenery', formatVersion: 1, exportedAt: new Date().toISOString(), design }, null, 2);
}

export function importSceneryPackage(workspace: SceneryWorkspace, raw: unknown, now = new Date()): { workspace: SceneryWorkspace; design?: SceneryDesign; errors: string[] } {
  if (!raw || typeof raw !== 'object') return { workspace, errors: ['文件不是有效的造景包'] };
  const wrapper = raw as { format?: unknown; formatVersion?: unknown; design?: unknown };
  if (wrapper.design !== undefined && (wrapper.format !== 'tidescenery' || wrapper.formatVersion !== 1)) return { workspace, errors: ['造景包格式或版本不受支持'] };
  const candidate = (wrapper.design ?? raw) as Partial<SceneryDesign>;
  if (!candidate || typeof candidate !== 'object' || !Array.isArray(candidate.props) || typeof candidate.name !== 'string') return { workspace, errors: ['造景包缺少名字、主题或装饰列表'] };
  let id = typeof candidate.id === 'string' && candidate.id ? candidate.id : `scenery-${Date.now().toString(36)}`;
  while (workspace.designs.some(item => item.id === id)) id = `${id}-${Math.floor(Math.random() * 999)}`;
  const stamp = nowIso(now);
  const design: SceneryDesign = {
    id, version: 1, name: candidate.name.trim().slice(0, 24) || '导入的造景', description: typeof candidate.description === 'string' ? candidate.description.trim().slice(0, 160) : '',
    theme: (candidate.theme && candidate.theme in SCENERY_THEME_LABELS ? candidate.theme : 'reef') as SceneryTheme,
    props: candidate.props.map((item, index) => clampSceneryProp({ ...(item as SceneryProp), id: typeof (item as SceneryProp).id === 'string' ? (item as SceneryProp).id : `import-${index}` })), createdAt: stamp, updatedAt: stamp,
  };
  const errors = validateSceneryDesign(design);
  if (errors.length) return { workspace, errors };
  return { workspace: { ...workspace, activeId: id, designs: [...workspace.designs, design] }, design, errors: [] };
}

export function normalizeSceneryWorkspace(raw: unknown): SceneryWorkspace {
  if (!raw || typeof raw !== 'object') return defaultSceneryWorkspace();
  const value = raw as Partial<SceneryWorkspace>;
  const designs = Array.isArray(value.designs) ? value.designs.filter(item => item && typeof item.id === 'string' && Array.isArray(item.props)).map(item => ({ ...item, props: item.props.map(clampSceneryProp) })) : [];
  if (!designs.length) return defaultSceneryWorkspace();
  const activeId = designs.some(item => item.id === value.activeId) ? value.activeId ?? designs[0]!.id : designs[0]!.id;
  return { formatVersion: 1, revision: Number.isFinite(value.revision) ? Number(value.revision) : 1, activeId, designs };
}
