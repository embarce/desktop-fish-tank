/**
 * The unified species, care and evolution rules. Everything in this module is pure:
 * the tank, the species window and tests all consume the same definitions and reducers.
 */
import type { CreatureKind } from '../theme/art';
import type { KoiStage } from './ascension';
import type { ResidentSelection, ResidentSpecies } from './model';

export type TraitKey = 'vitality' | 'spirit' | 'affinity';
export type CareEventKind = 'feed' | 'habitat' | 'social' | 'novelty';
export type BehaviorTemplate = 'school-fish' | 'hover-fish' | 'bottom-walker' | 'octopus' | 'serpent' | 'swimmer';
export type SpeciesOrigin = 'system' | 'custom';
export type FormStyle = 'base' | 'bright' | 'crown' | 'armor' | 'spirit' | 'coral' | 'abyss' | 'gold' | 'jade' | 'ember';
export type SizeGrade = 'small' | 'balanced' | 'sturdy' | 'giant';

export type BuiltinArt = {
  kind: 'builtin';
  baseKind: CreatureKind;
  koiStage?: KoiStage;
  style: FormStyle;
  scale?: number;
};

export type CustomArt = {
  kind: 'custom';
  width: number;
  height: number;
  /** Three aligned PNG data URLs: up-stroke, down-stroke and neutral glide. */
  frames: string[];
};

export type FormArt = BuiltinArt | CustomArt;

export interface FormDefinition {
  id: string;
  name: string;
  description: string;
  art: FormArt;
}

export type EvolutionRequirement =
  | { kind: 'ageSeconds'; value: number }
  | { kind: 'growth'; value: number }
  | { kind: 'trait'; trait: TraitKey; value: number }
  | { kind: 'level'; value: number }
  | { kind: 'bodySize'; min?: number; max?: number }
  | { kind: 'achievement'; achievementId: string };

export interface EvolutionEdge {
  id: string;
  from: string;
  to: string;
  label: string;
  requirements: EvolutionRequirement[];
  choiceGroup?: string;
  ceremony?: 'ripple' | 'dragon-gate';
  /** A special terminal effect that is resolved by the tank / native bridge. */
  special?: 'guardian-dragon';
}

export interface SpeciesDefinition {
  id: string;
  version: number;
  name: string;
  latin: string;
  caption: string;
  category: string;
  origin: SpeciesOrigin;
  template: BehaviorTemplate;
  description: string;
  rootFormId: string;
  forms: FormDefinition[];
  edges: EvolutionEdge[];
  unlockAchievementId?: string;
  accent: string;
  createdAt?: string;
}

export interface TraitState {
  vitality: number;
  spirit: number;
  affinity: number;
}

export interface CareState {
  fullness: number;
  calm: number;
  curiosity: number;
}

export interface EvolutionRecord {
  at: string;
  from: string;
  to: string;
  edgeId: string;
  branch?: string;
  special?: string;
}

export interface Creature {
  id: string;
  name: string;
  speciesId: string;
  speciesVersion: number;
  formId: string;
  appearanceFormId: string | null;
  openSeconds: number;
  growth: number;
  /** Persistent maturity across forms. Level controls the upper bound of body size. */
  level: number;
  levelProgress: number;
  /** Actual body size 0–100. It only grows toward sizeCap(level), never decays. */
  bodySize: number;
  traits: TraitState;
  care: CareState;
  /** Optional care emphasis. It only adds a small daily growth bonus and never locks a branch. */
  focus?: TraitKey | null;
  selectedEdgeId: string | null;
  inTank: boolean;
  status: 'active' | 'resting' | 'archived' | 'completed';
  acquiredAt: string;
  updatedAt: string;
  evolvedAt: string | null;
  history: EvolutionRecord[];
  careDay: string;
  dailyCare: number;
  dailyGrowth: number;
  dailyOpenSeconds: number;
  dailySizeGain: number;
}

export type AchievementMetric =
  | 'firstOpen'
  | 'feeds'
  | 'openSeconds'
  | 'openDays'
  | 'habitatUses'
  | 'evolutions'
  | 'branches'
  | 'imports'
  | 'customPublished'
  | 'formsOwned'
  | 'creatures';

export interface AchievementDefinition {
  id: string;
  group: string;
  label: string;
  description: string;
  metric: AchievementMetric;
  target: number;
  rewardSpeciesIds: string[];
  cosmetic?: string;
}

export interface CodexStats {
  totalOpenSeconds: number;
  openDays: number;
  feeds: number;
  habitatUses: number;
  evolutions: number;
  branches: number;
  imports: number;
  customPublished: number;
  lastOpenDay: string;
}

export interface CodexState {
  schemaVersion: 1;
  revision: number;
  unlockedAchievements: Record<string, string>;
  unlockedSpecies: string[];
  creatures: Creature[];
  customSpecies: SpeciesDefinition[];
  tankCustomIds: string[];
  stats: CodexStats;
  nextCreatureId: number;
  nextCustomId: number;
  legacyMigrated: boolean;
}

export const TRAIT_LABELS: Record<TraitKey, string> = {
  vitality: '活力',
  spirit: '灵性',
  affinity: '亲和',
};

export const LEVEL_MAX = 5;
export const SIZE_GRADE_LABELS: Record<SizeGrade, string> = {
  small: '小巧',
  balanced: '匀称',
  sturdy: '壮硕',
  giant: '巨型',
};

export const SIZE_GRADE_SCALE: Record<SizeGrade, number> = {
  small: 0.88,
  balanced: 1,
  sturdy: 1.12,
  giant: 1.24,
};

export const TEMPLATE_LABELS: Record<BehaviorTemplate, string> = {
  'school-fish': '群游鱼',
  'hover-fish': '悬浮生物',
  'bottom-walker': '底栖生物',
  octopus: '钻洞生物',
  serpent: '长身生物',
  swimmer: '泳者',
};

export const TEMPLATE_BASE: Record<BehaviorTemplate, CreatureKind> = {
  'school-fish': 'clown',
  'hover-fish': 'puffer',
  'bottom-walker': 'turtle-green',
  octopus: 'octo-coral',
  serpent: 'koi',
  swimmer: 'swimmer-blue',
};

const STYLE_ACCENT: Record<FormStyle, string> = {
  base: '#93e6cd', bright: '#ffe6ab', crown: '#f2ca84', armor: '#a9c8be',
  spirit: '#f07a86', coral: '#ff9ec4', abyss: '#8c67b0', gold: '#ffd966', jade: '#7fe3c4', ember: '#ff8b62',
};

function builtinForm(id: string, name: string, description: string, baseKind: CreatureKind, style: FormStyle, scale = 1, koiStage?: KoiStage): FormDefinition {
  return { id, name, description, art: { kind: 'builtin', baseKind, style, scale, koiStage } };
}

function edge(id: string, from: string, to: string, label: string, requirements: EvolutionRequirement[], extra: Partial<EvolutionEdge> = {}): EvolutionEdge {
  return { id, from, to, label, requirements, ...extra };
}

const grow = (minutes: number, growth: number, level = 2): EvolutionRequirement[] => [
  { kind: 'ageSeconds', value: minutes * 60 },
  { kind: 'growth', value: growth },
  { kind: 'level', value: level },
];

const branch = (minutes: number, trait: TraitKey, traitLevel: number, size: { min?: number; max?: number }): EvolutionRequirement[] => [
  { kind: 'ageSeconds', value: minutes * 60 },
  { kind: 'growth', value: 80 },
  { kind: 'level', value: 3 },
  { kind: 'trait', trait, value: traitLevel },
  { kind: 'bodySize', ...size },
];

export const SYSTEM_SPECIES: readonly SpeciesDefinition[] = [
  {
    id: 'clown', version: 1, name: '小丑鱼', latin: 'Amphiprion ocellaris', caption: 'CLOWNFISH', category: '鱼', origin: 'system', template: 'school-fish', accent: '#f59b62',
    description: '最先认识礁石的小家伙。群游、好奇，也最容易把喂食变成一天里的小事。', rootFormId: 'fry', unlockAchievementId: 'first-open',
    forms: [
      builtinForm('fry', '小丑鱼苗', '身形圆短，总跟着伙伴在礁石附近试探。', 'clown', 'base', .84),
      builtinForm('reef', '礁栖小丑鱼', '已经熟悉石洞与海草，听到水声会先探出头。', 'clown', 'bright', .96),
      builtinForm('anemone', '海葵伴生者', '白色环纹变成流动的潮光，成鱼会照看同群的伙伴。', 'clown', 'jade', 1.04),
    ],
    edges: [
      edge('clown-young', 'fry', 'reef', '熟悉礁石', grow(8, 20)),
      edge('clown-adult', 'reef', 'anemone', '成为伴生者', grow(18, 80, 3)),
    ],
  },
  {
    id: 'tangblue', version: 1, name: '蓝吊', latin: 'Paracanthurus hepatus', caption: 'BLUE TANG', category: '鱼', origin: 'system', template: 'school-fish', accent: '#5daee8',
    description: '喜欢贴着礁石巡游，入栖后会安静观察很久。', rootFormId: 'fry', unlockAchievementId: 'first-open',
    forms: [
      builtinForm('fry', '蓝吊幼鱼', '尾鳍还短，巡游路线贴近礁床。', 'tangblue', 'base', .82),
      builtinForm('reef', '巡礁蓝吊', '熟悉了石洞与海草的出入口，转向更从容。', 'tangblue', 'bright', .95),
      builtinForm('tide', '潮纹蓝吊', '背鳍出现薄荷色潮线，在夜里仍能看见一点微光。', 'tangblue', 'jade', 1.04),
    ],
    edges: [
      edge('tangyoung', 'fry', 'reef', '学会巡礁', grow(9, 20)),
      edge('tangtide', 'reef', 'tide', '留住潮纹', grow(20, 80, 3)),
    ],
  },
  {
    id: 'puffer', version: 1, name: '河豚', latin: 'Tetraodontidae', caption: 'PUFFER', category: '鱼', origin: 'system', template: 'hover-fish', accent: '#f2ca84',
    description: '吃得好会慢慢鼓起身体，也最容易长出两种截然不同的成年模样。', rootFormId: 'fry', unlockAchievementId: 'first-open',
    forms: [
      builtinForm('fry', '幼豚', '圆圆的一小团，遇到水面涟漪会先停住。', 'puffer', 'base', .84),
      builtinForm('spike', '刺豚', '已经学会在受惊时鼓起，也愿意追着鱼食游一小段。', 'puffer', 'bright', .98),
      builtinForm('ember', '霞光豚', '灵性路线：身体边缘带暖金色，喜欢在石洞与水面之间来回探索。', 'puffer', 'ember', 1.08),
      builtinForm('armor', '重甲豚', '活力路线：鳞片更厚，浮停时像一枚安静的小盾。', 'puffer', 'armor', 1.14),
    ],
    edges: [
      edge('puffer-adult', 'fry', 'spike', '长成刺豚', grow(10, 24)),
      edge('puffer-ember', 'spike', 'ember', '霞光路线', branch(22, 'spirit', 2, { max: 59 }), { choiceGroup: 'puffer-final' }),
      edge('puffer-armor', 'spike', 'armor', '重甲路线', branch(22, 'vitality', 2, { min: 60 }), { choiceGroup: 'puffer-final' }),
    ],
  },
  {
    id: 'angel', version: 1, name: '神仙鱼', latin: 'Pterophyllum scalare', caption: 'ANGELFISH', category: '鱼', origin: 'system', template: 'school-fish', accent: '#d9c7f0',
    description: '昼夜里鳍形会缓慢舒展，最喜欢在安静的水层里停一会儿。', rootFormId: 'fry', unlockAchievementId: 'first-open',
    forms: [
      builtinForm('fry', '幼神仙', '背鳍还没有展开，常常混在鱼群里。', 'angel', 'base', .82),
      builtinForm('tallfin', '高鳍神仙', '在清晨和夜里会把长鳍完全舒展开。', 'angel', 'bright', .96),
      builtinForm('crown', '潮冠神仙', '鳍尖聚成一顶小小的潮冠，像一片会游动的夜色。', 'angel', 'crown', 1.08),
    ],
    edges: [
      edge('angel-tall', 'fry', 'tallfin', '展开长鳍', grow(10, 22)),
      edge('angel-crown', 'tallfin', 'crown', '凝成潮冠', grow(20, 80, 3)),
    ],
  },
  {
    id: 'turtle-green', version: 1, name: '绿海龟', latin: 'Chelonia mydas', caption: 'GREEN TURTLE', category: '海龟', origin: 'system', template: 'bottom-walker', accent: '#7bd497',
    description: '只在缸里慢慢巡游。陪伴得越久，龟甲越会记住礁石与昼夜的颜色。', rootFormId: 'hatchling', unlockAchievementId: 'companion-hour',
    forms: [
      builtinForm('hatchling', '幼海龟', '顺着礁床慢慢熟悉每一条角落。', 'turtle-green', 'base', .68),
      builtinForm('cruiser', '巡海龟', '已经认得粉珊瑚和礁床，转向温和而稳定。', 'turtle-green', 'bright', .84),
      builtinForm('star', '星甲龟', '灵性路线：龟甲上浮出潮汐般的浅色星纹。', 'turtle-green', 'spirit', .96),
      builtinForm('reef', '古礁龟', '亲和路线：龟甲颜色沉下来，像一块被陪伴磨亮的礁石。', 'turtle-green', 'armor', 1.02),
    ],
    edges: [
      edge('turtle-young', 'hatchling', 'cruiser', '熟悉礁床', grow(14, 28)),
      edge('turtle-star', 'cruiser', 'star', '星甲路线', branch(30, 'spirit', 2, { max: 59 }), { choiceGroup: 'turtle-final' }),
      edge('turtle-reef', 'cruiser', 'reef', '古礁路线', branch(30, 'affinity', 2, { min: 60 }), { choiceGroup: 'turtle-final' }),
    ],
  },
  {
    id: 'octo-coral', version: 1, name: '珊瑚章鱼', latin: 'Octopus corallinus', caption: 'CORAL OCTOPUS', category: '章鱼', origin: 'system', template: 'octopus', accent: '#f08b9a',
    description: '最会使用石洞和珊瑚的生物。入栖、受惊与串门都会留下不同的颜色。', rootFormId: 'fry', unlockAchievementId: 'habitat-explorer',
    forms: [
      builtinForm('fry', '幼章鱼', '腕足还短，喜欢贴着石洞边缘伸出来试探。', 'octo-coral', 'base', .78),
      builtinForm('shifter', '变色章鱼', '已经会用不同颜色回应水声、食物和熟悉的同伴。', 'octo-coral', 'bright', .94),
      builtinForm('weaver', '珊瑚织者', '灵性路线：腕足末端像珊瑚枝一样舒展，喜欢粉珊瑚。', 'octo-coral', 'coral', 1.04),
      builtinForm('inktide', '墨潮章鱼', '活力路线：受惊时留下一圈深蓝水墨，很快又会探出来。', 'octo-coral', 'abyss', 1.06),
    ],
    edges: [
      edge('octo-shift', 'fry', 'shifter', '学会变色', grow(10, 24)),
      edge('octo-weaver', 'shifter', 'weaver', '珊瑚路线', branch(22, 'spirit', 2, { max: 59 }), { choiceGroup: 'octo-final' }),
      edge('octo-ink', 'shifter', 'inktide', '墨潮路线', branch(22, 'vitality', 2, { min: 60 }), { choiceGroup: 'octo-final' }),
    ],
  },
  {
    id: 'seahorse-line', version: 1, name: '海马', latin: 'Hippocampus', caption: 'SEAHORSE', category: '海马', origin: 'system', template: 'hover-fish', accent: '#93e6cd',
    description: '与水草和珊瑚相处久了，海马会从安静的小客变成一条会发光的潮冠海龙。', rootFormId: 'fry', unlockAchievementId: 'first-evolution',
    forms: [
      builtinForm('fry', '幼海马', '一生都贴着水草打转，吃食前会先轻轻点头。', 'seahorse' as CreatureKind, 'base', .78),
      builtinForm('coral', '珊瑚海马', '已经习惯在粉珊瑚顶端停一会儿，体色随水光改变。', 'seahorse' as CreatureKind, 'coral', .92),
      builtinForm('crown', '潮冠海龙', '灵性路线：头顶生出珊瑚色冠环，游动像一条短小的潮线。', 'seahorse' as CreatureKind, 'crown', 1.06),
      builtinForm('jade', '澜尾海龙', '亲和路线：尾鳍变成薄荷色，喜欢顺着水草慢慢来回。', 'seahorse' as CreatureKind, 'jade', 1.06),
    ],
    edges: [
      edge('seahorse-coral', 'fry', 'coral', '熟悉珊瑚', grow(12, 26)),
      edge('seahorse-crown', 'coral', 'crown', '潮冠路线', branch(26, 'spirit', 2, { max: 59 }), { choiceGroup: 'seahorse-final' }),
      edge('seahorse-jade', 'coral', 'jade', '澜尾路线', branch(26, 'affinity', 2, { min: 60 }), { choiceGroup: 'seahorse-final' }),
    ],
  },
  {
    id: 'koi', version: 1, name: '龙鲤', latin: 'Cyprinus carpio', caption: 'DRAGON SEED', category: '龙种', origin: 'system', template: 'school-fish', accent: '#ffd966',
    description: '保留现有的鱼跃龙门：开着鱼缸满一小时，轻点迎门，化作守护龙「阿曜」。', rootFormId: 'fry', unlockAchievementId: 'first-open',
    forms: [
      builtinForm('fry', '鱼苗', '橙白小鱼苗，先在水中央找自己的航道。', 'koi', 'base', 1, 'fry'),
      builtinForm('carp', '鲤鱼', '15 分钟后长出红白花鲤与短须。', 'koi', 'bright', 1.1, 'carp'),
      builtinForm('gold', '金鲤', '40 分钟后通体金鳞，额角生出小角苞；60 分钟可跃龙门。', 'koi', 'gold', 1.2, 'gold'),
    ],
    edges: [
      edge('koi-gold', 'gold', 'guardian', '鱼跃龙门', [{ kind: 'ageSeconds', value: 3600 }], { ceremony: 'dragon-gate', special: 'guardian-dragon' }),
    ],
  },
] as const;

export const ACHIEVEMENTS: readonly AchievementDefinition[] = [
  { id: 'first-open', group: '初次相遇', label: '第一次打开鱼缸', description: '让一片小水域亮起来。', metric: 'firstOpen', target: 1, rewardSpeciesIds: ['clown', 'tangblue', 'puffer', 'angel', 'koi'], cosmetic: '基础调色板' },
  { id: 'first-feed', group: '初次相遇', label: '第一顿鱼食', description: '在水面撒下一小撮鱼食。', metric: 'feeds', target: 1, rewardSpeciesIds: [], cosmetic: '潮苔绿' },
  { id: 'companion-hour', group: '安静陪伴', label: '陪伴一小时', description: '累计开缸 1 小时；离线不补算，也不惩罚。', metric: 'openSeconds', target: 3600, rewardSpeciesIds: ['turtle-green'], cosmetic: '礁床纪念章' },
  { id: 'companion-days', group: '安静陪伴', label: '七个自然日', description: '累计在 7 个自然日里打开过鱼缸，不要求连续。', metric: 'openDays', target: 7, rewardSpeciesIds: [], cosmetic: '星砂边框' },
  { id: 'habitat-explorer', group: '水域生活', label: '熟悉三个角落', description: '邀请或观察居民使用栖位共 3 次。', metric: 'habitatUses', target: 3, rewardSpeciesIds: ['octo-coral'], cosmetic: '珊瑚纪念章' },
  { id: 'first-evolution', group: '第一次蜕变', label: '完成一次进化', description: '在条件满足后，由你确认一次进化。', metric: 'evolutions', target: 1, rewardSpeciesIds: ['seahorse-line'], cosmetic: '进化仪式变体' },
  { id: 'first-branch', group: '第一次蜕变', label: '选定一条路线', description: '完成一次分支进化；另一条路线仍可凝形体验。', metric: 'branches', target: 1, rewardSpeciesIds: [], cosmetic: '双路图鉴章' },
  { id: 'first-import', group: '我的造物', label: '带来一张新面孔', description: '在本机导入一张图片作为创作起点。', metric: 'imports', target: 1, rewardSpeciesIds: [], cosmetic: '工坊纸纹' },
  { id: 'first-species', group: '我的造物', label: '发布自己的物种', description: '完成并发布一个自定义物种。', metric: 'customPublished', target: 1, rewardSpeciesIds: [], cosmetic: '工坊铭牌' },
  { id: 'form-collector', group: '物种志', label: '见过五种模样', description: '在水域里拥有过 5 个不同形态。', metric: 'formsOwned', target: 5, rewardSpeciesIds: [], cosmetic: '图鉴藏书签' },
  { id: 'small-water', group: '物种志', label: '三个人作伴', description: '我的水域里有 3 个个体，无论是否在缸。', metric: 'creatures', target: 3, rewardSpeciesIds: [], cosmetic: '小水域称号' },
];

export const ACHIEVEMENT_BY_ID: Record<string, AchievementDefinition> = Object.fromEntries(ACHIEVEMENTS.map(item => [item.id, item]));

export function emptyState(day = localDay(new Date())): CodexState {
  return {
    schemaVersion: 1, revision: 0, unlockedAchievements: {}, unlockedSpecies: [], creatures: [], customSpecies: [],
    tankCustomIds: [], stats: { totalOpenSeconds: 0, openDays: 0, feeds: 0, habitatUses: 0, evolutions: 0, branches: 0, imports: 0, customPublished: 0, lastOpenDay: day },
    nextCreatureId: 1, nextCustomId: 1, legacyMigrated: false,
  };
}

function localDay(date: Date): string {
  const pad = (value: number): string => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function speciesById(state: CodexState, id: string, version?: number): SpeciesDefinition | undefined {
  if (id === 'seahorse-line') {
    const builtin = SYSTEM_SPECIES.find(item => item.id === id);
    if (builtin) return builtin;
  }
  const builtin = SYSTEM_SPECIES.find(item => item.id === id);
  if (builtin && version === undefined) return builtin;
  const versions = state.customSpecies.filter(item => item.id === id);
  if (version !== undefined) return versions.find(item => item.version === version) ?? (builtin?.version === version ? builtin : undefined);
  if (builtin) return builtin;
  return versions.sort((a, b) => b.version - a.version)[0];
}

export function latestCustomSpecies(state: CodexState): SpeciesDefinition[] {
  const byId = new Map<string, SpeciesDefinition>();
  for (const item of state.customSpecies) {
    const current = byId.get(item.id);
    if (!current || item.version > current.version) byId.set(item.id, item);
  }
  return [...byId.values()].sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'));
}

export function allLatestSpecies(state: CodexState): SpeciesDefinition[] {
  return [...SYSTEM_SPECIES, ...latestCustomSpecies(state)];
}

export function formOf(species: SpeciesDefinition | undefined, formId: string): FormDefinition | undefined {
  return species?.forms.find(form => form.id === formId);
}

export function formIndex(species: SpeciesDefinition, formId: string): number {
  return Math.max(0, species.forms.findIndex(form => form.id === formId));
}

/** A branching form is terminal even when it sits at index 2 or 3; terminal forms can reach Lv.5. */
export function formLevelCap(species: SpeciesDefinition | undefined, formId: string): number {
  if (!species) return 2;
  const index = formIndex(species, formId);
  if (!species.edges.some(edge => edge.from === formId)) return LEVEL_MAX;
  return index === 0 ? 2 : 4;
}

/** Level 1 may grow to 36; each level opens another 16 points, so only Lv.5 reaches 100. */
export function sizeCap(level: number): number {
  return Math.min(100, 20 + Math.max(1, Math.min(LEVEL_MAX, Math.round(level))) * 16);
}

export function sizeGrade(bodySize: number): SizeGrade {
  const value = Math.max(0, bodySize);
  return value >= 85 ? 'giant' : value >= 60 ? 'sturdy' : value >= 35 ? 'balanced' : 'small';
}

export function levelThreshold(level: number): number {
  return 20 + (Math.max(1, level) - 1) * 5;
}

function levelUp(creature: Creature, species: SpeciesDefinition | undefined, growth: number): void {
  const cap = formLevelCap(species, creature.formId);
  creature.level = Math.max(1, Math.min(LEVEL_MAX, Math.round(creature.level || 1)));
  creature.levelProgress = Math.max(0, creature.levelProgress || 0) + Math.max(0, growth);
  while (creature.level < cap && creature.levelProgress >= levelThreshold(creature.level)) {
    creature.levelProgress -= levelThreshold(creature.level);
    creature.level += 1;
  }
  if (creature.level >= LEVEL_MAX) creature.levelProgress = 0;
}

function growBodySize(creature: Creature, amount: number): void {
  const used = Math.max(0, Math.min(6, creature.dailySizeGain ?? 0));
  if (!(amount > 0) || used >= 6) return;
  const allowed = Math.min(amount, 6 - used);
  const current = Math.max(0, creature.bodySize || 0), cap = sizeCap(creature.level || 1);
  const applied = Math.min(allowed, Math.max(0, cap - current));
  if (applied > 0) { creature.bodySize = Math.min(cap, current + applied); creature.dailySizeGain = used + applied; }
}

export function activeCreature(state: CodexState, speciesId: string): Creature | undefined {
  return state.creatures.find(item => item.speciesId === speciesId && item.status !== 'completed' && item.status !== 'archived');
}

export function traitLevel(points: number): number {
  return Math.min(5, Math.max(0, Math.floor(Math.max(0, points) / 3)));
}

export function careProgress(creature: Creature): CareState {
  return { fullness: Math.round(creature.care.fullness), calm: Math.round(creature.care.calm), curiosity: Math.round(creature.care.curiosity) };
}

export function requirementMet(state: CodexState, creature: Creature, requirement: EvolutionRequirement): boolean {
  switch (requirement.kind) {
    case 'ageSeconds': return creature.openSeconds >= requirement.value;
    case 'growth': return creature.growth >= requirement.value;
    case 'trait': return traitLevel(creature.traits[requirement.trait]) >= requirement.value;
    case 'level': return (creature.level || 1) >= requirement.value;
    case 'bodySize': return (requirement.min === undefined || creature.bodySize >= requirement.min) && (requirement.max === undefined || creature.bodySize <= requirement.max);
    case 'achievement': return Boolean(state.unlockedAchievements[requirement.achievementId]);
  }
}

export type RequirementProgress = { requirement: EvolutionRequirement; current: number; target: number; ratio: number; met: boolean; label: string; statusText: string };

export function describeRequirement(requirement: EvolutionRequirement): string {
  switch (requirement.kind) {
    case 'ageSeconds': return `开缸陪伴 ${Math.ceil(requirement.value / 60)} 分钟`;
    case 'growth': return `当前形态成长达到 ${requirement.value}`;
    case 'trait': return `${TRAIT_LABELS[requirement.trait]}达到 ${requirement.value} 级`;
    case 'level': return `进化等级达到 Lv.${requirement.value}`;
    case 'bodySize': {
      if (requirement.min !== undefined && requirement.max !== undefined) return `体型值在 ${requirement.min}–${requirement.max} 之间`;
      if (requirement.max !== undefined) return `体型不超过 ${requirement.max}（${SIZE_GRADE_LABELS[sizeGrade(requirement.max)]}或更小）`;
      return `体型达到 ${requirement.min ?? 0}（${SIZE_GRADE_LABELS[sizeGrade(requirement.min ?? 0)]}或更大）`;
    }
    case 'achievement': return `达成成就「${ACHIEVEMENT_BY_ID[requirement.achievementId]?.label ?? requirement.achievementId}」`;
  }
}

export function requirementProgress(state: CodexState, creature: Creature, requirement: EvolutionRequirement): RequirementProgress {
  let current = 0, target = 1, ratio = 0, met = requirementMet(state, creature, requirement), statusText = '';
  if (requirement.kind === 'ageSeconds') { current = creature.openSeconds; target = requirement.value; ratio = target > 0 ? current / target : 1; statusText = `${Math.floor(current / 60)} / ${Math.ceil(target / 60)} 分钟`; }
  else if (requirement.kind === 'growth') { current = creature.growth; target = requirement.value; ratio = target > 0 ? current / target : 1; statusText = `${Math.round(current)} / ${target}`; }
  else if (requirement.kind === 'trait') { current = traitLevel(creature.traits[requirement.trait]); target = requirement.value; ratio = target > 0 ? current / target : 1; statusText = `Lv.${current} / Lv.${target}`; }
  else if (requirement.kind === 'level') { current = creature.level || 1; target = requirement.value; ratio = target > 0 ? current / target : 1; statusText = `Lv.${current} / Lv.${target}`; }
  else if (requirement.kind === 'bodySize') {
    current = creature.bodySize;
    if (requirement.max !== undefined) { target = requirement.max; ratio = met ? 1 : Math.max(0, Math.min(1, target / Math.max(1, current))); statusText = met ? `${Math.round(current)} · ${SIZE_GRADE_LABELS[sizeGrade(current)]}` : `当前 ${Math.round(current)}，需不高于 ${target}`; }
    else { target = requirement.min ?? 0; ratio = target > 0 ? current / target : 1; statusText = `${Math.round(current)} / ${target} · ${SIZE_GRADE_LABELS[sizeGrade(current)]}`; }
  } else { current = state.unlockedAchievements[requirement.achievementId] ? 1 : 0; target = 1; ratio = current; statusText = current ? '已满足' : '尚未达成'; }
  return { requirement, current, target, ratio: Math.max(0, Math.min(1, ratio)), met, label: describeRequirement(requirement), statusText: met && requirement.kind !== 'bodySize' ? '已满足' : statusText };
}

export function availableEdges(state: CodexState, creature: Creature): EvolutionEdge[] {
  const species = speciesById(state, creature.speciesId, creature.speciesVersion);
  return species?.edges.filter(item => item.from === creature.formId) ?? [];
}

export interface EdgeEligibility {
  edge: EvolutionEdge;
  met: boolean;
  ready: boolean;
  selected: boolean;
  progress: RequirementProgress[];
  targetName: string;
}

export function edgeEligibility(state: CodexState, creature: Creature, edge: EvolutionEdge): EdgeEligibility {
  const species = speciesById(state, creature.speciesId, creature.speciesVersion);
  const progress = edge.requirements.map(requirement => requirementProgress(state, creature, requirement));
  const met = progress.every(item => item.met);
  const selected = creature.selectedEdgeId === edge.id;
  const specialNeedsTank = edge.special === 'guardian-dragon';
  return { edge, met, ready: met && (selected || !edge.choiceGroup) && !specialNeedsTank, selected, progress, targetName: formOf(species, edge.to)?.name ?? edge.to };
}

export function selectEdge(state: CodexState, creatureId: string, edgeId: string | null): CodexState {
  const next = cloneState(state);
  const creature = next.creatures.find(item => item.id === creatureId);
  if (!creature) return state;
  const edges = availableEdges(next, creature);
  if (edgeId && !edges.some(item => item.id === edgeId)) return state;
  creature.selectedEdgeId = edgeId;
  creature.updatedAt = new Date().toISOString();
  return bump(next);
}

export function metricValue(state: CodexState, metric: AchievementMetric): number {
  switch (metric) {
    case 'firstOpen': return state.creatures.length ? 1 : 0;
    case 'feeds': return state.stats.feeds;
    case 'openSeconds': return state.stats.totalOpenSeconds;
    case 'openDays': return state.stats.openDays;
    case 'habitatUses': return state.stats.habitatUses;
    case 'evolutions': return state.stats.evolutions;
    case 'branches': return state.stats.branches;
    case 'imports': return state.stats.imports;
    case 'customPublished': return state.stats.customPublished;
    case 'creatures': return state.creatures.filter(item => item.status !== 'completed').length;
    case 'formsOwned': return new Set(state.creatures.flatMap(item => [item.formId, ...(item.appearanceFormId ? [item.appearanceFormId] : []), ...item.history.map(record => record.to)])).size;
  }
}

export function achievementProgress(state: CodexState, achievement: AchievementDefinition): { current: number; target: number; ratio: number; unlocked: boolean } {
  const current = metricValue(state, achievement.metric);
  const unlocked = Boolean(state.unlockedAchievements[achievement.id]);
  return { current, target: achievement.target, ratio: unlocked ? 1 : Math.max(0, Math.min(1, current / Math.max(1, achievement.target))), unlocked };
}

export function reconcileAchievements(state: CodexState, now = new Date().toISOString()): { state: CodexState; unlocked: AchievementDefinition[] } {
  const next = cloneState(state);
  const unlocked: AchievementDefinition[] = [];
  for (const achievement of ACHIEVEMENTS) {
    if (next.unlockedAchievements[achievement.id]) continue;
    if (metricValue(next, achievement.metric) < achievement.target) continue;
    next.unlockedAchievements[achievement.id] = now;
    for (const speciesId of achievement.rewardSpeciesIds) if (!next.unlockedSpecies.includes(speciesId)) next.unlockedSpecies.push(speciesId);
    unlocked.push(achievement);
  }
  if (unlocked.length) next.revision += 1;
  return { state: next, unlocked };
}

function cloneState(state: CodexState): CodexState {
  return JSON.parse(JSON.stringify(state)) as CodexState;
}

function bump(state: CodexState): CodexState {
  state.revision += 1;
  return state;
}

function createCreature(state: CodexState, species: SpeciesDefinition, name: string, now: string, inTank: boolean): Creature {
  return {
    id: `creature-${state.nextCreatureId++}`,
    name, speciesId: species.id, speciesVersion: species.version, formId: species.rootFormId, appearanceFormId: null,
    openSeconds: 0, growth: 0, level: 1, levelProgress: 0, bodySize: 24,
    traits: { vitality: 0, spirit: 0, affinity: 0 }, care: { fullness: 64, calm: 62, curiosity: 64 }, focus: null,
    selectedEdgeId: null, inTank, status: inTank ? 'active' : 'resting', acquiredAt: now, updatedAt: now, evolvedAt: null, history: [],
    careDay: '', dailyCare: 0, dailyGrowth: 0, dailyOpenSeconds: 0, dailySizeGain: 0,
  };
}

/** Backfill save files created before level and body size existed. It never lowers an explicit value. */
export function normalizeCodexState(input: CodexState): CodexState {
  const next = cloneState(input);
  for (const creature of next.creatures) {
    const species = speciesById(next, creature.speciesId, creature.speciesVersion);
    const capLevel = formLevelCap(species, creature.formId);
    const inferredLevel = 1 + Math.min(LEVEL_MAX - 1, Math.max(0, creature.history?.length ?? 0) * 2 + Math.floor(Math.max(0, creature.growth ?? 0) / 40));
    creature.level = Math.max(1, Math.min(capLevel, Math.round(creature.level ?? inferredLevel)));
    creature.levelProgress = Math.max(0, Math.min(levelThreshold(creature.level) - 1, creature.levelProgress ?? ((creature.growth ?? 0) * .4) % levelThreshold(creature.level)));
    const inferredSize = 24 + Math.max(0, creature.growth ?? 0) * .25 + Math.max(0, creature.history?.length ?? 0) * 8;
    creature.bodySize = Math.max(0, Math.min(sizeCap(creature.level), creature.bodySize ?? inferredSize));
    creature.dailySizeGain = Math.max(0, Math.min(6, creature.dailySizeGain ?? 0));
  }
  return next;
}

export function condenseCreature(state: CodexState, speciesId: string, name?: string, now = new Date().toISOString()): { state: CodexState; creature?: Creature } {
  if (!state.unlockedSpecies.includes(speciesId)) return { state };
  const species = speciesById(state, speciesId);
  if (!species) return { state };
  const next = cloneState(state);
  const creature = createCreature(next, species, (name ?? species.name).trim().slice(0, 24) || species.name, now, false);
  next.creatures.push(creature);
  return { state: bump(reconcileAchievements(next, now).state), creature };
}

export function renameCreature(state: CodexState, creatureId: string, name: string): CodexState {
  const next = cloneState(state);
  const creature = next.creatures.find(item => item.id === creatureId);
  if (!creature) return state;
  const clean = name.trim().slice(0, 24);
  if (!clean) return state;
  creature.name = clean;
  creature.updatedAt = new Date().toISOString();
  return bump(next);
}

export function setCreatureInTank(state: CodexState, creatureId: string, inTank: boolean): CodexState {
  const next = cloneState(state);
  const creature = next.creatures.find(item => item.id === creatureId);
  if (!creature || creature.status === 'completed' || creature.status === 'archived') return state;
  creature.inTank = inTank;
  creature.status = inTank ? 'active' : 'resting';
  creature.updatedAt = new Date().toISOString();
  return bump(next);
}

export function setCreatureArchived(state: CodexState, creatureId: string, archived: boolean): CodexState {
  const next = cloneState(state);
  const creature = next.creatures.find(item => item.id === creatureId);
  if (!creature || creature.status === 'completed') return state;
  creature.status = archived ? 'archived' : creature.inTank ? 'active' : 'resting';
  if (archived) creature.inTank = false;
  creature.updatedAt = new Date().toISOString();
  return bump(next);
}

export function setAppearanceForm(state: CodexState, creatureId: string, formId: string | null): CodexState {
  const next = cloneState(state);
  const creature = next.creatures.find(item => item.id === creatureId);
  if (!creature) return state;
  const owned = new Set([creature.formId, ...creature.history.map(record => record.from), ...creature.history.map(record => record.to)]);
  if (formId !== null && !owned.has(formId)) return state;
  creature.appearanceFormId = formId;
  creature.updatedAt = new Date().toISOString();
  return bump(next);
}

export function setGrowthFocus(state: CodexState, creatureId: string, focus: TraitKey | null): CodexState {
  const next = cloneState(state);
  const creature = next.creatures.find(item => item.id === creatureId);
  if (!creature) return state;
  creature.focus = focus;
  creature.updatedAt = new Date().toISOString();
  return bump(next);
}

/** Move one creature explicitly onto a newer immutable version of its custom species. */
export function migrateCreatureVersion(state: CodexState, creatureId: string, version: number, now = new Date().toISOString()): CodexState {
  const next = cloneState(state);
  const creature = next.creatures.find(item => item.id === creatureId);
  if (!creature) return state;
  const target = speciesById(next, creature.speciesId, version);
  if (!target || !target.forms.some(form => form.id === creature.formId)) return state;
  creature.speciesVersion = version;
  if (creature.appearanceFormId && !target.forms.some(form => form.id === creature.appearanceFormId)) creature.appearanceFormId = null;
  creature.updatedAt = now;
  return bump(next);
}

function scrubDay(state: CodexState, day: string): void {
  if (state.stats.lastOpenDay === day) return;
  if (!state.stats.lastOpenDay) { state.stats.lastOpenDay = day; }
  else if (day > state.stats.lastOpenDay) { state.stats.lastOpenDay = day; state.stats.openDays += 1; }
  for (const creature of state.creatures) {
    if (creature.careDay !== day) { creature.careDay = day; creature.dailyCare = 0; creature.dailyGrowth = 0; creature.dailyOpenSeconds = 0; creature.dailySizeGain = 0; }
  }
}

function syncKoiStage(creature: Creature): void {
  if (creature.speciesId !== 'koi' || creature.status === 'completed') return;
  creature.formId = creature.openSeconds >= 2400 ? 'gold' : creature.openSeconds >= 900 ? 'carp' : 'fry';
}

export interface CareOutcome {
  state: CodexState;
  changed: boolean;
  reason: 'ok' | 'capped' | 'no-resident';
  newlyUnlocked: AchievementDefinition[];
}

export function recordCare(state: CodexState, kind: CareEventKind, now = new Date(), options: { openDays?: number } = {}): CareOutcome {
  const day = localDay(now);
  const next = cloneState(state);
  scrubDay(next, day);
  if (typeof options.openDays === 'number' && options.openDays > next.stats.openDays) next.stats.openDays = Math.max(0, Math.floor(options.openDays));
  if (kind === 'feed') next.stats.feeds += 1;
  if (kind === 'habitat') next.stats.habitatUses += 1;
  const residents = next.creatures.filter(item => item.inTank && item.status === 'active');
  if (!residents.length) return { state, changed: false, reason: 'no-resident', newlyUnlocked: [] };
  const stamp = now.toISOString();
  let anyChanged = false;
  for (const creature of residents) {
    const species = speciesById(next, creature.speciesId, creature.speciesVersion);
    if (creature.careDay !== day) { creature.careDay = day; creature.dailyCare = 0; creature.dailyGrowth = 0; creature.dailyOpenSeconds = 0; creature.dailySizeGain = 0; }
    if (creature.dailyCare >= 6) continue;
    creature.dailyCare += 1;
    anyChanged = true;
    creature.updatedAt = stamp;
    if (kind === 'feed') {
      creature.care.fullness = Math.min(100, creature.care.fullness + 18);
      creature.traits.vitality += 1;
    } else if (kind === 'habitat') {
      creature.care.calm = Math.min(100, creature.care.calm + 16);
      creature.traits.spirit += 1;
    } else if (kind === 'social') {
      creature.care.calm = Math.min(100, creature.care.calm + 14);
      creature.traits.affinity += 1;
    } else {
      creature.care.curiosity = Math.min(100, creature.care.curiosity + 18);
      creature.traits.spirit += 1;
    }
    if (creature.dailyGrowth < 20) {
      const careTrait: TraitKey = kind === 'feed' ? 'vitality' : kind === 'social' ? 'affinity' : 'spirit';
      const gain = Math.min(creature.focus === careTrait ? 5 : 4, 20 - creature.dailyGrowth);
      const actual = Math.min(gain, Math.max(0, 100 - creature.growth));
      creature.growth = Math.min(100, creature.growth + gain);
      creature.dailyGrowth += gain;
      levelUp(creature, species, actual);
    }
    growBodySize(creature, kind === 'feed' ? 2 : kind === 'novelty' ? 1.4 : kind === 'habitat' ? 1.2 : 1);
  }
  const result = reconcileAchievements(next, stamp);
  if (!anyChanged) return { state: bump(result.state), changed: false, reason: 'capped', newlyUnlocked: result.unlocked };
  return { state: bump(result.state), changed: true, reason: 'ok', newlyUnlocked: result.unlocked };
}

export function advanceOpenTime(state: CodexState, seconds: number, now = new Date(), openDays = 0, koiSeconds?: number): { state: CodexState; newlyUnlocked: AchievementDefinition[] } {
  const add = Math.max(0, Math.floor(seconds));
  const day = localDay(now);
  const next = cloneState(state);
  scrubDay(next, day);
  if (openDays > next.stats.openDays) next.stats.openDays = Math.floor(openDays);
  if (add <= 0) return { state, newlyUnlocked: [] };
  next.stats.totalOpenSeconds += add;
  const stamp = now.toISOString();
  for (const creature of next.creatures) {
    if (!creature.inTank || creature.status !== 'active') continue;
    const species = speciesById(next, creature.speciesId, creature.speciesVersion);
    if (creature.careDay !== day) { creature.careDay = day; creature.dailyCare = 0; creature.dailyGrowth = 0; creature.dailyOpenSeconds = 0; creature.dailySizeGain = 0; }
    creature.openSeconds += add;
    if (creature.speciesId === 'koi') creature.openSeconds = Math.max(creature.openSeconds, Math.max(0, Math.floor(koiSeconds ?? 0)));
    if (creature.speciesId === 'koi') syncKoiStage(creature);
    const billable = Math.min(add, Math.max(0, 3600 - creature.dailyOpenSeconds));
    creature.dailyOpenSeconds += billable;
    const growth = billable / 60;
    const actual = Math.min(growth, Math.max(0, 100 - creature.growth));
    creature.growth = Math.min(100, creature.growth + growth);
    levelUp(creature, species, actual);
    growBodySize(creature, billable / 1800);
    creature.care.fullness = Math.max(24, creature.care.fullness - billable / 420);
    creature.care.calm = Math.max(30, creature.care.calm - billable / 720);
    creature.care.curiosity = Math.max(28, creature.care.curiosity - billable / 600);
    creature.updatedAt = stamp;
  }
  const result = reconcileAchievements(next, stamp);
  return { state: bump(result.state), newlyUnlocked: result.unlocked };
}

export interface EvolutionOutcome {
  state: CodexState;
  evolved: boolean;
  reason: 'ok' | 'not-found' | 'not-ready' | 'special';
  creature?: Creature;
  edge?: EvolutionEdge;
  newlyUnlocked: AchievementDefinition[];
}

export interface QueuedEvolution {
  creatureId: string;
  creatureName: string;
  edgeId: string;
  fromName: string;
  toName: string;
}

/** Ready residents in tank/roster order. Used by the sequential mixed-school evolution queue. */
export function readyEvolutions(state: CodexState): QueuedEvolution[] {
  const queue: QueuedEvolution[] = [];
  for (const creature of state.creatures) {
    if (!creature.inTank || creature.status !== 'active') continue;
    const species = speciesById(state, creature.speciesId, creature.speciesVersion);
    const from = formOf(species, creature.appearanceFormId ?? creature.formId);
    for (const edge of availableEdges(state, creature)) {
      if (edge.special === 'guardian-dragon') continue;
      const eligibility = edgeEligibility(state, creature, edge);
      if (!eligibility.ready) continue;
      queue.push({ creatureId: creature.id, creatureName: creature.name, edgeId: edge.id, fromName: from?.name ?? creature.formId, toName: eligibility.targetName });
      break;
    }
  }
  return queue;
}

export function evolveCreature(state: CodexState, creatureId: string, edgeId?: string, now = new Date().toISOString()): EvolutionOutcome {
  const next = cloneState(state);
  const creature = next.creatures.find(item => item.id === creatureId);
  if (!creature) return { state, evolved: false, reason: 'not-found', newlyUnlocked: [] };
  const candidates = availableEdges(next, creature).map(item => edgeEligibility(next, creature, item));
  const picked = edgeId ? candidates.find(item => item.edge.id === edgeId) : candidates.find(item => item.selected || (!item.edge.choiceGroup && item.met));
  if (!picked || !picked.met || (picked.edge.choiceGroup && !picked.selected)) return { state, evolved: false, reason: 'not-ready', newlyUnlocked: [] };
  if (picked.edge.special === 'guardian-dragon') return { state, evolved: false, reason: 'special', edge: picked.edge, newlyUnlocked: [] };
  const from = creature.formId;
  creature.history.push({ at: now, from, to: picked.edge.to, edgeId: picked.edge.id, branch: picked.edge.choiceGroup });
  creature.formId = picked.edge.to;
  creature.appearanceFormId = null;
  creature.growth = 0;
  creature.dailyGrowth = 0;
  creature.dailyOpenSeconds = 0;
  creature.selectedEdgeId = null;
  creature.evolvedAt = now;
  creature.updatedAt = now;
  next.stats.evolutions += 1;
  if (picked.edge.choiceGroup) next.stats.branches += 1;
  const result = reconcileAchievements(next, now);
  return { state: bump(result.state), evolved: true, reason: 'ok', creature, edge: picked.edge, newlyUnlocked: result.unlocked };
}

/** Finish the special koi edge after the existing Dragon Gate ceremony commits in the tank. */
export function completeKoiAscension(state: CodexState, now = new Date().toISOString()): { state: CodexState; creature?: Creature; newlyUnlocked: AchievementDefinition[] } {
  const next = cloneState(state);
  const creature = next.creatures.find(item => item.speciesId === 'koi' && item.inTank && item.status === 'active')
    ?? next.creatures.find(item => item.speciesId === 'koi' && item.status !== 'completed');
  if (!creature) return { state, newlyUnlocked: [] };
  const from = creature.formId;
  creature.history.push({ at: now, from, to: 'guardian', edgeId: 'koi-gold', special: 'guardian-dragon' });
  creature.status = 'completed'; creature.inTank = false; creature.evolvedAt = now; creature.updatedAt = now; creature.selectedEdgeId = null;
  next.stats.evolutions += 1;
  const result = reconcileAchievements(next, now);
  return { state: bump(result.state), creature, newlyUnlocked: result.unlocked };
}

export function markFirstLaunch(state: CodexState, now = new Date().toISOString(), openDays = 1): { state: CodexState; newlyUnlocked: AchievementDefinition[] } {
  const next = cloneState(state);
  if (!next.creatures.length) {
    const defaults: ResidentSpecies[] = ['clown', 'tangblue', 'puffer', 'angel', 'koi'];
    for (const speciesId of defaults) {
      const species = SYSTEM_SPECIES.find(item => item.id === speciesId);
      if (species) next.creatures.push(createCreature(next, species, species.name, now, true));
    }
  }
  if (!next.stats.openDays) { next.stats.openDays = Math.max(1, Math.floor(openDays)); next.stats.lastOpenDay = localDay(new Date(now)); }
  const result = reconcileAchievements(next, now);
  return { state: bump(result.state), newlyUnlocked: result.unlocked };
}

export interface LegacySeed {
  selection: ResidentSelection;
  koiSeconds?: number;
  dragonUnlocked?: boolean;
  openDays?: number;
  totalOpenSeconds?: number;
  now?: string;
}

/** Migrate v0.2 settings and koi progress without asking existing players to re-earn species. */
export function migrateLegacy(seed: LegacySeed): CodexState {
  const now = seed.now ?? new Date().toISOString();
  const day = localDay(new Date(now));
  let state = emptyState(day);
  state.legacyMigrated = true;
  state.stats.openDays = Math.max(1, Math.floor(seed.openDays ?? 1));
  state.stats.totalOpenSeconds = Math.max(0, Math.floor(seed.totalOpenSeconds ?? 0));
  state.stats.lastOpenDay = day;
  state.unlockedSpecies = SYSTEM_SPECIES.map(item => item.id);
  state.unlockedAchievements['first-open'] = now;
  const seen = new Set<string>();
  for (const kind of seed.selection.species) {
    const speciesId = kind === 'koi' ? 'koi' : kind;
    if (seen.has(speciesId)) continue;
    seen.add(speciesId);
    const species = SYSTEM_SPECIES.find(item => item.id === speciesId);
    if (!species) continue;
    const creature = createCreature(state, species, species.name, now, true);
    if (species.id === 'koi') {
      creature.openSeconds = Math.max(0, Math.floor(seed.koiSeconds ?? 0));
      syncKoiStage(creature);
    }
    state.creatures.push(creature);
  }
  if (seed.dragonUnlocked) {
    state.stats.evolutions = Math.max(1, state.stats.evolutions);
    const selectedForReplay = seed.selection.species.includes('koi');
    let koi = state.creatures.find(item => item.speciesId === 'koi');
    if (!koi) {
      const species = SYSTEM_SPECIES.find(item => item.id === 'koi')!;
      koi = createCreature(state, species, species.name, now, false);
      state.creatures.push(koi);
    }
    if (!seed.koiSeconds && !selectedForReplay) {
      koi.status = 'completed'; koi.inTank = false; koi.history.push({ at: now, from: 'gold', to: 'guardian', edgeId: 'koi-gold', special: 'guardian-dragon' });
    }
  }
  return bump(reconcileAchievements(state, now).state);
}

/* ------------------------------------------------------------------ *
 * Custom species validation and authoring helpers
 * ------------------------------------------------------------------ */

export interface CustomDraft {
  id?: string;
  name: string;
  latin: string;
  description: string;
  template: BehaviorTemplate;
  accent: string;
  rootFormId: string;
  forms: FormDefinition[];
  edges: EvolutionEdge[];
}

export function validateCustomSpecies(species: SpeciesDefinition): string[] {
  const errors: string[] = [];
  if (SYSTEM_SPECIES.some(item => item.id === species.id)) errors.push('自定义物种不能占用系统物种 ID');
  if (!species.name.trim()) errors.push('物种需要一个名字');
  if (!species.rootFormId || !species.forms.some(form => form.id === species.rootFormId)) errors.push('必须指定一个存在的起点形态');
  if (species.forms.length < 2) errors.push('至少需要起点和一个成长形态');
  if (species.forms.length > 5) errors.push('第一版最多支持 5 个形态');
  if (species.edges.length < 1) errors.push('至少需要一条进化路线');
  const ids = new Set<string>();
  for (const form of species.forms) {
    if (!form.id || ids.has(form.id)) errors.push(`形态 ID 重复或为空：${form.id || '未命名'}`);
    ids.add(form.id);
    if (!form.name.trim()) errors.push('每个形态都需要名字');
    if (form.art.kind === 'custom') {
      if (form.art.width < 8 || form.art.width > 64 || form.art.height < 8 || form.art.height > 64) errors.push(`「${form.name}」尺寸必须在 8–64 像素之间`);
      if (form.art.frames.length !== 3) errors.push(`「${form.name}」必须提供三帧`);
      if (form.art.frames.some(frame => !frame.startsWith('data:image/png;base64,'))) errors.push(`「${form.name}」只接受本机生成的 PNG 帧`);
      if (form.art.frames.some(frame => frame.length > 220_000)) errors.push(`「${form.name}」的单帧资源过大`);
    }
  }
  const adjacency = new Map<string, string[]>();
  for (const edge of species.edges) {
    if (!ids.has(edge.from) || !ids.has(edge.to)) errors.push(`路线「${edge.label}」连接了不存在的形态`);
    if (edge.from === edge.to) errors.push(`路线「${edge.label}」不能让形态回到自身`);
    const list = adjacency.get(edge.from) ?? []; list.push(edge.to); adjacency.set(edge.from, list);
    for (const requirement of edge.requirements) {
      if (requirement.kind === 'level' && (!Number.isFinite(requirement.value) || requirement.value < 1 || requirement.value > LEVEL_MAX)) errors.push(`路线「${edge.label}」的等级条件必须在 1–${LEVEL_MAX} 之间`);
      if (requirement.kind === 'bodySize') {
        if (requirement.min !== undefined && (!Number.isFinite(requirement.min) || requirement.min < 0 || requirement.min > 100)) errors.push(`路线「${edge.label}」的体型下限必须在 0–100 之间`);
        if (requirement.max !== undefined && (!Number.isFinite(requirement.max) || requirement.max < 0 || requirement.max > 100)) errors.push(`路线「${edge.label}」的体型上限必须在 0–100 之间`);
        if (requirement.min !== undefined && requirement.max !== undefined && requirement.min > requirement.max) errors.push(`路线「${edge.label}」的体型下限不能高于上限`);
        if (requirement.min === undefined && requirement.max === undefined) errors.push(`路线「${edge.label}」的体型条件至少需要下限或上限之一`);
      }
    }
  }
  const reached = new Set<string>(); const stack = [species.rootFormId];
  while (stack.length) { const id = stack.pop()!; if (reached.has(id)) continue; reached.add(id); stack.push(...(adjacency.get(id) ?? [])); }
  for (const form of species.forms) if (!reached.has(form.id)) errors.push(`「${form.name}」无法从起点到达`);
  const visiting = new Set<string>(); const visited = new Set<string>();
  const cycle = (id: string): boolean => {
    if (visiting.has(id)) return true; if (visited.has(id)) return false;
    visiting.add(id); for (const next of adjacency.get(id) ?? []) if (cycle(next)) return true;
    visiting.delete(id); visited.add(id); return false;
  };
  if (cycle(species.rootFormId)) errors.push('路线里出现了环，第一版不允许回到之前的形态');
  if (!species.forms.some(form => !(adjacency.get(form.id)?.length))) errors.push('路线至少需要一个不再继续进化的终态');
  const branchSources = [...adjacency.values()].filter(targets => new Set(targets).size > 1).length;
  if (branchSources > 1) errors.push('第一版只支持一个分支节点');
  return errors;
}

export function createCustomSpecies(draft: CustomDraft, existing: SpeciesDefinition[], now = new Date().toISOString()): SpeciesDefinition {
  const same = existing.filter(item => item.id === draft.id);
  const id = draft.id ?? `custom-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  const version = same.reduce((max, item) => Math.max(max, item.version), 0) + 1;
  return {
    id, version, name: draft.name.trim(), latin: draft.latin.trim() || 'Species propria', caption: 'CUSTOM SPECIES', category: '我的物种', origin: 'custom',
    template: draft.template, description: draft.description.trim() || '由你在这片水域里创造的物种。', rootFormId: draft.rootFormId,
    forms: draft.forms.map(form => JSON.parse(JSON.stringify(form)) as FormDefinition), edges: draft.edges.map(item => JSON.parse(JSON.stringify(item)) as EvolutionEdge),
    accent: draft.accent, createdAt: now,
  };
}

export function publishCustomSpecies(state: CodexState, draft: CustomDraft, now = new Date().toISOString()): { state: CodexState; species?: SpeciesDefinition; errors: string[] } {
  const id = draft.id ?? `custom-${state.nextCustomId}`;
  const definition = createCustomSpecies({ ...draft, id }, state.customSpecies, now);
  const errors = validateCustomSpecies(definition);
  if (errors.length) return { state, errors };
  const next = cloneState(state);
  if (!draft.id) next.nextCustomId += 1;
  next.customSpecies.push(definition);
  if (!next.unlockedSpecies.includes(definition.id)) next.unlockedSpecies.push(definition.id);
  next.stats.customPublished += 1;
  return { state: bump(reconcileAchievements(next, now).state), species: definition, errors: [] };
}

export function importCustomSpecies(state: CodexState, raw: unknown, now = new Date().toISOString()): { state: CodexState; species?: SpeciesDefinition; errors: string[] } {
  if (!raw || typeof raw !== 'object') return { state, errors: ['文件不是有效的物种包'] };
  const envelope = raw as { format?: unknown; formatVersion?: unknown; species?: unknown };
  if (envelope.species !== undefined && (envelope.format !== 'tidespecies' || envelope.formatVersion !== 1)) return { state, errors: ['物种包格式或版本不受支持'] };
  const value = (envelope.species ?? raw) as Partial<SpeciesDefinition>;
  if (value.origin !== 'custom' || typeof value.id !== 'string' || !Array.isArray(value.forms) || !Array.isArray(value.edges)) return { state, errors: ['物种包缺少必要字段'] };
  const definition = createCustomSpecies({ ...value, id: value.id, name: value.name ?? '', latin: value.latin ?? '', description: value.description ?? '', template: value.template ?? 'school-fish', accent: value.accent ?? '#93e6cd', rootFormId: value.rootFormId ?? '', forms: value.forms, edges: value.edges }, state.customSpecies, now);
  const errors = validateCustomSpecies(definition);
  if (errors.length) return { state, errors };
  const next = cloneState(state);
  next.customSpecies.push(definition);
  if (!next.unlockedSpecies.includes(definition.id)) next.unlockedSpecies.push(definition.id);
  return { state: bump(next), species: definition, errors: [] };
}

export function customPackage(species: SpeciesDefinition): string {
  return JSON.stringify({ format: 'tidespecies', formatVersion: 1, exportedAt: new Date().toISOString(), species }, null, 2);
}

/** Build a compact one-form custom species draft from an imported or generated sprite. */
export function initialCustomDraft(name: string, frames: string[], template: BehaviorTemplate, width = 32, height = 32, accent = STYLE_ACCENT.spirit): CustomDraft {
  return {
    name, latin: '', description: '', template, accent, rootFormId: 'origin',
    forms: [{ id: 'origin', name: '初生形态', description: '由本机图片或起稿器生成的起点。', art: { kind: 'custom', width, height, frames } }], edges: [],
  };
}

export interface CompiledResidentVisual {
  speciesId: string;
  creatureId?: string;
  name: string;
  formId: string;
  appearanceFormId: string | null;
  spriteKey: string;
  baseKind: CreatureKind;
  style: FormStyle;
  scale: number;
  bodyScale: number;
  sizeGrade: SizeGrade;
  koiStage?: KoiStage;
  template: BehaviorTemplate;
  customFrames?: string[];
  customWidth?: number;
  customHeight?: number;
}

export function compiledVisual(state: CodexState, speciesId: string): CompiledResidentVisual | undefined {
  const creature = activeCreature(state, speciesId);
  const species = speciesById(state, speciesId, creature?.speciesVersion);
  if (!species) return undefined;
  const formId = creature?.appearanceFormId ?? creature?.formId ?? species.rootFormId;
  const form = formOf(species, formId) ?? species.forms[0];
  if (!form) return undefined;
  const grade = sizeGrade(creature?.bodySize ?? 24);
  const gradeScale = SIZE_GRADE_SCALE[grade];
  if (form.art.kind === 'custom') {
    const baseScale = Math.max(form.art.width, form.art.height) / 32;
    return { speciesId, creatureId: creature?.id, name: creature?.name ?? species.name, formId, appearanceFormId: creature?.appearanceFormId ?? null, spriteKey: `${species.id}@${species.version}:${form.id}:${grade}`, baseKind: TEMPLATE_BASE[species.template], style: 'base', scale: gradeScale, bodyScale: baseScale * gradeScale, sizeGrade: grade, template: species.template, customFrames: form.art.frames, customWidth: form.art.width, customHeight: form.art.height };
  }
  const finalScale = (form.art.scale ?? 1) * gradeScale;
  return {
    speciesId, creatureId: creature?.id, name: creature?.name ?? species.name, formId, appearanceFormId: creature?.appearanceFormId ?? null,
    spriteKey: `builtin:${form.art.baseKind}:${form.art.style}:${form.art.koiStage ?? ''}:${finalScale.toFixed(3)}:${grade}`,
    baseKind: form.art.baseKind, style: form.art.style, scale: finalScale, bodyScale: finalScale, sizeGrade: grade, koiStage: form.art.koiStage, template: species.template,
  };
}
