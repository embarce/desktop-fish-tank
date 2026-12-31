/** Local scenery schemes. Core reef interactions stay fixed; schemes style the water and add decor props. */

export type SceneryTheme = 'reef' | 'kelp' | 'dusk' | 'jade';
export type SceneryBuiltinPropKind = 'shell' | 'starfish' | 'pebble' | 'grass' | 'coral-chip';
export type SceneryPropKind = SceneryBuiltinPropKind | 'custom';
export type SceneryLayer = 'back' | 'front';
export type SceneryObjectKind = 'conch' | 'pillar-west' | 'pillar-east' | 'shipwreck';

export interface SceneryProp {
  id: string;
  kind: SceneryPropKind;
  x: number;
  y: number;
  layer: SceneryLayer;
  scale: 1 | 2 | 3;
  flip: boolean;
  /** Required for `kind === 'custom'`; references a local asset stored in the same design. */
  assetId?: string;
}

export interface SceneryAsset {
  id: string;
  name: string;
  width: number;
  height: number;
  /** Three aligned local PNG frames, matching the species sprite contract. */
  frames: string[];
}

/** Movable functional or large scenery. Ecological island spots remain fixed in `scenery.ts`. */
export interface SceneryObject {
  id: string;
  kind: SceneryObjectKind;
  enabled: boolean;
  /** Conch = sprite top-left; pillars = column top; shipwreck = hull centre. */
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
  objects: SceneryObject[];
  customAssets: SceneryAsset[];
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

export const SCENERY_PROP_LABELS: Record<SceneryBuiltinPropKind, string> = {
  shell: '贝壳', starfish: '海星', pebble: '卵石', grass: '短草', 'coral-chip': '珊瑚枝',
};

export const SCENERY_OBJECT_LABELS: Record<SceneryObjectKind, string> = {
  conch: '神奇海螺', 'pillar-west': '遗迹残柱', 'pillar-east': '东侧盘龙柱', shipwreck: '沉船',
};

export const DEFAULT_PILLAR_HEIGHTS: Record<'pillar-west' | 'pillar-east', number> = { 'pillar-west': 140, 'pillar-east': 146 };

export const SCENERY_THEMES: Record<SceneryTheme, { water: string; overlay: string; accent: string; paper: string }> = {
  reef: { water: '#0a3947', overlay: '#f7efd900', accent: '#f2ca84', paper: '#143842' },
  kelp: { water: '#0c4140', overlay: '#4f9f6b16', accent: '#a8d77a', paper: '#123b36' },
  dusk: { water: '#182a4a', overlay: '#8c67b01b', accent: '#d6b4e6', paper: '#202d4f' },
  jade: { water: '#17494c', overlay: '#93e6cd14', accent: '#93e6cd', paper: '#153f42' },
};

function nowIso(now: Date): string { return now.toISOString(); }
function prop(id: string, kind: SceneryBuiltinPropKind, x: number, y: number, layer: SceneryLayer = 'back', scale: 1 | 2 | 3 = 1, flip = false): SceneryProp {
  return { id, kind, x, y, layer, scale, flip };
}

function sceneryObject(kind: SceneryObjectKind, x: number, y: number, enabled = true, layer: SceneryLayer = kind === 'shipwreck' ? 'back' : 'front'): SceneryObject {
  return { id: kind, kind, enabled, x, y, layer, scale: 1, flip: false };
}

export function defaultSceneryObjects(): SceneryObject[] {
  return [
    sceneryObject('shipwreck', 236, 205, false, 'back'),
    sceneryObject('conch', 276, 246, true, 'front'),
    sceneryObject('pillar-west', 206, 104, true, 'back'),
  ];
}

export function defaultSceneryWorkspace(now = new Date()): SceneryWorkspace {
  const stamp = nowIso(now);
  const designs: SceneryDesign[] = [
    {
      id: 'scenery-classic', version: 1, name: '默认礁景', description: '保留原来的礁石岛构图，不加多余装饰。', theme: 'reef', props: [], objects: defaultSceneryObjects(), customAssets: [], createdAt: stamp, updatedAt: stamp,
    },
    {
      id: 'scenery-kelp', version: 1, name: '海藻庭院', description: '短草、卵石和贝壳沿礁床两侧展开，适合群游鱼。', theme: 'kelp',
      props: [prop('kelp-1', 'grass', 44, 216, 'front'), prop('kelp-2', 'grass', 90, 232, 'back'), prop('kelp-3', 'pebble', 122, 246), prop('kelp-4', 'shell', 212, 246), prop('kelp-5', 'starfish', 278, 235, 'front')], objects: defaultSceneryObjects(), customAssets: [], createdAt: stamp, updatedAt: stamp,
    },
    {
      id: 'scenery-dusk', version: 1, name: '暮色珊瑚', description: '紫调水体配以错落的珊瑚枝和海星。', theme: 'dusk',
      props: [prop('dusk-1', 'coral-chip', 32, 226), prop('dusk-2', 'coral-chip', 286, 216, 'back', 2, true), prop('dusk-4', 'starfish', 118, 244, 'front'), prop('dusk-5', 'pebble', 74, 246)], objects: defaultSceneryObjects(), customAssets: [], createdAt: stamp, updatedAt: stamp,
    },
    {
      id: 'scenery-jade', version: 1, name: '青玉浅滩', description: '更清亮的浅水色，海星和贝壳分成前后两层。', theme: 'jade',
      props: [prop('jade-1', 'shell', 38, 238, 'front'), prop('jade-2', 'starfish', 76, 247), prop('jade-3', 'grass', 116, 224), prop('jade-4', 'pebble', 226, 247), prop('jade-5', 'coral-chip', 282, 222, 'back', 1, true)], objects: defaultSceneryObjects(), customAssets: [], createdAt: stamp, updatedAt: stamp,
    },
    {
      id: 'scenery-wreck', version: 1, name: '沉船秘境', description: '礁床后方停着一艘长满海藻的小沉船，海螺和遗迹残柱仍可自由调整。', theme: 'kelp',
      props: [prop('wreck-1', 'grass', 58, 224, 'front'), prop('wreck-2', 'shell', 92, 247, 'front'), prop('wreck-4', 'coral-chip', 288, 226, 'back', 1, true)],
      objects: defaultSceneryObjects().map(item => item.kind === 'shipwreck' ? { ...item, enabled: true, x: 236, y: 205 } : item), customAssets: [], createdAt: stamp, updatedAt: stamp,
    },
  ];
  return { formatVersion: 1, revision: 1, activeId: 'scenery-classic', designs };
}

export function clampSceneryProp(source: SceneryProp): SceneryProp {
  return {
    ...source,
    x: Math.round(Math.max(SCENERY_BOUNDS.xMin, Math.min(SCENERY_BOUNDS.xMax, source.x))),
    y: Math.round(Math.max(SCENERY_BOUNDS.yMin, Math.min(SCENERY_BOUNDS.yMax, source.y))),
    scale: source.scale === 3 ? 3 : source.scale === 2 ? 2 : 1,
    flip: Boolean(source.flip),
    layer: source.layer === 'front' ? 'front' : 'back',
  };
}

export function clampSceneryObject(source: SceneryObject): SceneryObject {
  const kind = source.kind;
  const bounds = kind === 'pillar-west' || kind === 'pillar-east'
    ? { xMin: 28, xMax: 292, yMin: 52, yMax: 128 }
    : kind === 'shipwreck'
      ? { xMin: 56, xMax: 264, yMin: 145, yMax: 246 }
      : { xMin: 12, xMax: 300, yMin: 82, yMax: 254 };
  return {
    ...source,
    enabled: Boolean(source.enabled),
    x: Math.round(Math.max(bounds.xMin, Math.min(bounds.xMax, source.x))),
    y: Math.round(Math.max(bounds.yMin, Math.min(bounds.yMax, source.y))),
    scale: kind === 'shipwreck' && source.scale === 2 ? 2 : 1,
    flip: kind === 'shipwreck' ? Boolean(source.flip) : false,
    layer: kind === 'shipwreck' ? (source.layer === 'front' ? 'front' : 'back') : kind === 'conch' ? 'front' : 'back',
  };
}

export function activeScenery(workspace: SceneryWorkspace): SceneryDesign {
  const design = workspace.designs.find(item => item.id === workspace.activeId) ?? workspace.designs[0] ?? defaultSceneryWorkspace().designs[0]!;
  // Existing saved designs may still contain the retired lantern prop.
  return { ...design, props: design.props.filter(item => (item.kind as string) !== 'lantern') };
}

export function sceneryConch(design: SceneryDesign): SceneryObject | undefined {
  return design.objects.find(item => item.kind === 'conch' && item.enabled);
}

/** Convert the enabled ruin pillar into the same shape Pond already consumes.
 *  Older schemes may still carry a legacy `pillar-east`; it is intentionally ignored so only one
 *  pillar ever rises out of the sand. */
export function sceneryPillars(design: SceneryDesign): Array<{ id: string; label: string; latin: string; blurb: string; x: number; top: number; bottom: number; halfWidth: number }> {
  return design.objects.filter(item => item.enabled && item.kind === 'pillar-west').map(item => ({
    id: item.kind, label: '盘龙柱', latin: 'DRAGON PILLAR', x: item.x, top: item.y, bottom: item.y + DEFAULT_PILLAR_HEIGHTS['pillar-west'], halfWidth: 6,
    blurb: '沙里埋着一截风化的遗迹石柱。守护龙来盘柱时它会破沙升起，龙走后又沉回沙床。',
  }));
}

export function createSceneryDesign(workspace: SceneryWorkspace, preset: SceneryDesign | null, name: string, now = new Date()): { workspace: SceneryWorkspace; design: SceneryDesign } {
  const stamp = nowIso(now);
  let index = 1, id = `scenery-${Date.now().toString(36)}`;
  while (workspace.designs.some(item => item.id === id)) id = `scenery-${Date.now().toString(36)}-${index++}`;
  const cleanName = name.trim().slice(0, 24) || '未命名造景';
  const design: SceneryDesign = preset
    ? { ...JSON.parse(JSON.stringify(preset)) as SceneryDesign, id, version: 1, name: cleanName, createdAt: stamp, updatedAt: stamp, props: (preset.props ?? []).map((item, i) => clampSceneryProp({ ...item, id: `${id}-prop-${i + 1}` })), objects: (preset.objects ?? defaultSceneryObjects()).map(item => clampSceneryObject({ ...item, id: `${id}-${item.kind}` })), customAssets: (preset.customAssets ?? []).map(item => ({ ...item, id: `${id}-${item.id}` })) }
    : { id, version: 1, name: cleanName, description: '从固定礁石构图开始，用自己的装饰完成方案。', theme: 'reef', props: [], objects: defaultSceneryObjects(), customAssets: [], createdAt: stamp, updatedAt: stamp };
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

export function addSceneryProp(design: SceneryDesign, kind: SceneryBuiltinPropKind): { design: SceneryDesign; prop?: SceneryProp } {
  if (design.props.length >= MAX_SCENERY_PROPS) return { design };
  const ordinal = design.props.filter(item => item.kind === kind).length;
  const base: Record<SceneryBuiltinPropKind, readonly [number, number]> = {
    shell: [70, 240], starfish: [100, 220], pebble: [135, 248], grass: [52, 224], 'coral-chip': [284, 224],
  };
  const [bx, by] = base[kind];
  const created = clampSceneryProp({ id: `${design.id}-${kind}-${Date.now().toString(36)}-${ordinal}`, kind, x: bx + (ordinal % 5) * 10, y: by - (ordinal % 4) * 8, layer: kind === 'starfish' ? 'front' : 'back', scale: 1, flip: false });
  return { design: { ...design, props: [...design.props, created] }, prop: created };
}

export function validateSceneryDesign(design: SceneryDesign): string[] {
  const errors: string[] = [];
  if (!design.name.trim()) errors.push('造景方案需要名字');
  if (!(design.theme in SCENERY_THEME_LABELS)) errors.push('未知的造景主题');
  if (design.props.length > MAX_SCENERY_PROPS) errors.push(`最多放置 ${MAX_SCENERY_PROPS} 个装饰`);
  if ((design.customAssets?.length ?? 0) > 12) errors.push('每个方案最多保存 12 个自定义素材');
  const assetIds = new Set<string>();
  for (const asset of design.customAssets ?? []) {
    if (!asset.id || assetIds.has(asset.id)) errors.push('自定义素材 ID 重复或为空');
    assetIds.add(asset.id);
    if (!asset.name?.trim()) errors.push('自定义素材需要名字');
    if (!Number.isFinite(asset.width) || !Number.isFinite(asset.height) || asset.width < 8 || asset.width > 96 || asset.height < 8 || asset.height > 96) errors.push(`素材「${asset.name ?? '未命名'}」尺寸必须在 8–96 像素之间`);
    if (!Array.isArray(asset.frames) || asset.frames.length !== 3 || asset.frames.some(frame => !frame.startsWith('data:image/png;base64,') || frame.length > 220_000)) errors.push(`素材「${asset.name ?? '未命名'}」必须包含三张受限的本机 PNG 帧`);
  }
  const ids = new Set<string>();
  for (const item of design.props) {
    if (!item.id || ids.has(item.id)) errors.push('装饰 ID 重复');
    ids.add(item.id);
    const builtin = item.kind !== 'custom';
    if (builtin && !(item.kind in SCENERY_PROP_LABELS)) errors.push('包含不支持的装饰类型');
    if (!builtin && (!item.assetId || !assetIds.has(item.assetId))) errors.push('自定义装饰引用了不存在的素材');
    const label = item.kind === 'custom' ? design.customAssets.find(asset => asset.id === item.assetId)?.name ?? '自定义装饰' : SCENERY_PROP_LABELS[item.kind];
    if (!Number.isFinite(item.x) || !Number.isFinite(item.y) || item.x < SCENERY_BOUNDS.xMin || item.x > SCENERY_BOUNDS.xMax || item.y < SCENERY_BOUNDS.yMin || item.y > SCENERY_BOUNDS.yMax) errors.push(`「${label}」超出可摆放区域`);
    if (![1, 2, 3].includes(item.scale)) errors.push('装饰缩放只支持 1×、2× 或 3×');
  }
  const objectIds = new Set<string>();
  for (const item of design.objects) {
    if (!item.id || objectIds.has(item.id)) errors.push('造景对象 ID 重复');
    objectIds.add(item.id);
    if (!(item.kind in SCENERY_OBJECT_LABELS)) errors.push('包含不支持的功能造景');
    if (!Number.isFinite(item.x) || !Number.isFinite(item.y)) errors.push('功能造景位置无效');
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
    props: candidate.props.map((item, index) => clampSceneryProp({ ...(item as SceneryProp), id: typeof (item as SceneryProp).id === 'string' ? (item as SceneryProp).id : `import-${index}` })),
    objects: Array.isArray(candidate.objects) ? candidate.objects.map(item => clampSceneryObject(item as SceneryObject)) : defaultSceneryObjects(),
    customAssets: Array.isArray(candidate.customAssets) ? candidate.customAssets.filter((item): item is SceneryAsset => Boolean(item && typeof item === 'object')).map(item => ({ id: String(item.id || `asset-${Math.random().toString(36).slice(2)}`), name: String(item.name || '导入素材').slice(0, 24), width: Number(item.width), height: Number(item.height), frames: Array.isArray(item.frames) ? item.frames.slice(0, 3).map(String) : [] })) : [], createdAt: stamp, updatedAt: stamp,
  };
  const errors = validateSceneryDesign(design);
  if (errors.length) return { workspace, errors };
  return { workspace: { ...workspace, activeId: id, designs: [...workspace.designs, design] }, design, errors: [] };
}

export function normalizeSceneryWorkspace(raw: unknown): SceneryWorkspace {
  if (!raw || typeof raw !== 'object') return defaultSceneryWorkspace();
  const value = raw as Partial<SceneryWorkspace>;
  const designs = Array.isArray(value.designs) ? value.designs.filter(item => item && typeof item.id === 'string' && Array.isArray(item.props)).map(item => ({
    ...item,
    props: item.props.map(clampSceneryProp),
    // Upgrade the original built-in shell for existing installations too.
    objects: (Array.isArray(item.objects) ? item.objects.map(clampSceneryObject) : defaultSceneryObjects()).map(object =>
      object.kind === 'conch' && object.x === 94 && object.y === 204 ? { ...object, x: 276, y: 246 } : object),
    customAssets: Array.isArray(item.customAssets) ? item.customAssets : [],
  })) : [];
  if (!designs.length) return defaultSceneryWorkspace();
  const activeId = designs.some(item => item.id === value.activeId) ? value.activeId ?? designs[0]!.id : designs[0]!.id;
  return { formatVersion: 1, revision: Number.isFinite(value.revision) ? Number(value.revision) : 1, activeId, designs };
}
