/**
 * Pixel scene painters. The whole aquarium renders on a fixed 320×280 logical
 * pixel grid (2× backing canvas = 640×560), with nearest-neighbour blitting.
 * Sprites are authored/assembled as RGBA pixel buffers so the same data can be
 * previewed, exported as an asset pack, and drawn to canvas without smoothing.
 */
import { clampResidentSelection, residentRoster, type ResidentSelection, type ResidentSpecies } from '../domain/model';
import type { KoiStage } from '../domain/ascension';
import { CONCH, PILLARS, type PillarDef } from '../domain/scenery';
import { HEAT_VENT_INDEXES, HEAT_VENTS, WATER_SURFACE_Y, type HabitatState, type StorageStage } from '../domain/habitat';

export const LOGICAL_W = 320;
export const LOGICAL_H = 280;
/** Backing-store multiplier for the canvas; every logical pixel is 2×2 device px. */
export const RENDER_SCALE = 2;

export type FishKind = 'clown' | 'tangblue' | 'tangyellow' | 'puffer' | 'angel' | 'koi' | 'seahorse';
/** The tank's guardian dragon, an optional resident species in the picker (at most one). */
export type DragonKind = 'dragon';
export type TurtleKind = 'turtle-green' | 'turtle-amber';
export type OctopusKind = 'octo-coral' | 'octo-violet' | 'octo-jade';
export type SwimmerKind = 'swimmer-blue' | 'swimmer-sun' | 'swimmer-rose' | 'swimmer-whale';
export type CreatureKind = FishKind | DragonKind | TurtleKind | OctopusKind | SwimmerKind;
export type Stage = 'calm' | 'busy' | 'surge' | 'asleep';
export interface FishDesign {
  glyph: CreatureKind; name: string; latin: string; depth: number; size: number; speed: number; blurb: string;
}
export const fishes: readonly FishDesign[] = [
  { glyph: 'clown', name: '栗子', latin: 'Amphiprion ocellaris', depth: .62, size: 1, speed: 1.0, blurb: '橙色的小丑鱼，总爱贴着礁石边打转，像一盏会游动的暖灯。' },
  { glyph: 'tangblue', name: '涟漪', latin: 'Paracanthurus hepatus', depth: .78, size: 1, speed: 1.14, blurb: '蓝得像一小块晴天的海，黄尾巴一摆就轻巧地拐了弯。' },
  { glyph: 'tangyellow', name: '柠月', latin: 'Zebrasoma flavescens', depth: .55, size: 1, speed: .92, blurb: '明亮的柠檬黄，喜欢在珊瑚上方慢悠悠地巡游。' },
  { glyph: 'puffer', name: '团子', latin: 'Arothron meleagris', depth: .35, size: 1, speed: .78, blurb: '圆滚滚的小河豚，喜欢贴着礁石上方慢悠悠地摆尾。' },
  { glyph: 'angel', name: '小满', latin: 'Chromis viridis', depth: .68, size: 1, speed: 1.05, blurb: '青绿色的鳍像两面小旗子，安静地滑过礁石上方。' },
];
export const DRAGON_DESIGN: FishDesign = {
  glyph: 'dragon', name: '阿曜', latin: 'Draco aureus', depth: .5, size: 1.6, speed: 1.3,
  blurb: '缸里的守护龙：一身金鳞、鹿角长须，修长的身躯游起来全身蜿蜒；兴起时会绕着玉柱盘旋而上，把半截身子藏到柱后。',
};
/** Other resident species available in the picker alongside the fish. */
export const residents: readonly FishDesign[] = [
  { glyph: 'turtle-green', name: '青沓', latin: 'Chelonia mydas', depth: .42, size: 1.3, speed: .58, blurb: '背着圆润绿甲的海龟，前鳍像船桨一样慢慢划水，脾气很好。' },
  { glyph: 'turtle-amber', name: '琥珀', latin: 'Eretmochelys imbricata', depth: .48, size: 1.3, speed: .62, blurb: '玳瑁色的小海龟，甲片像晒过太阳的蜜糖，转弯时格外从容。' },
  { glyph: 'octo-coral', name: '珊瑚', latin: 'Octopus corallinus', depth: .5, size: 1, speed: .82, blurb: '珊瑚粉的小章鱼，触腕一收一放，喜欢飘在水草和珊瑚上方。' },
  { glyph: 'octo-violet', name: '紫苏', latin: 'Octopus violaceus', depth: .58, size: 1, speed: .88, blurb: '紫罗兰色的小章鱼，眼睛又圆又亮，好奇时会朝气泡凑过去。' },
  { glyph: 'octo-jade', name: '碧玉', latin: 'Octopus viridis', depth: .52, size: 1, speed: .9, blurb: '翡翠色的小章鱼，游起来像一枚会呼吸的宝石。' },
  { glyph: 'swimmer-blue', name: '小汐', latin: 'Undaria caerulea', depth: .56, size: 1.08, speed: 1.06, blurb: '蓝发双马尾的二次元泳者，划水时发梢在水里开成一朵小小的浪花。' },
  { glyph: 'swimmer-sun', name: '阿橙', latin: 'Undaria aurantiaca', depth: .5, size: 1.08, speed: 1.14, blurb: '橙色短发配黄泳镜的泳者，蹬水有力，总爱游在队伍最前面。' },
  { glyph: 'swimmer-rose', name: '桃桃', latin: 'Undaria rosea', depth: .6, size: 1.02, speed: 1.0, blurb: '粉色丸子头的泳者，喜欢追着气泡游，发髻在水里轻轻晃。' },
  { glyph: 'swimmer-whale', name: '小鲸', latin: 'Undaria balaena', depth: .52, size: 1.16, speed: .98, blurb: '蓝发鲸尾的小女仆，白围裙上绣着一尾小鲸；游动时鲸尾一摆一摆，长发和呆毛总比尾巴慢半拍。' },
];
/** The dragon-seed koi: the only resident that can ascend. Its size grows with its stage (see `creatureDesign`). */
export const KOI_DESIGN: FishDesign = {
  glyph: 'koi', name: '阿鲤', latin: 'Cyprinus carpio', depth: .5, size: 1.0, speed: 1.0,
  blurb: '龙种鲤鱼。开着鱼缸陪它满 1 小时，它就有资格跃过龙门，化作守护龙。',
};
export const SEAHORSE_DESIGN: FishDesign = {
  glyph: 'seahorse', name: '小潮', latin: 'Hippocampus', depth: .5, size: .92, speed: .78,
  blurb: '爱贴着水草打转的小海马，与水草和珊瑚相处久了会生出潮冠一样的颜色。',
};
const KOI_STAGE_SIZE: Record<KoiStage, number> = { fry: 1.0, carp: 1.1, gold: 1.2 };
export const creatures: readonly FishDesign[] = [...fishes, DRAGON_DESIGN, KOI_DESIGN, SEAHORSE_DESIGN, ...residents];
/** Design record for a creature; the koi's size follows its growth stage. */
export function creatureDesign(kind: CreatureKind, variant?: KoiStage): FishDesign {
  if (kind === 'koi') return variant ? { ...KOI_DESIGN, size: KOI_STAGE_SIZE[variant] } : KOI_DESIGN;
  return creatures.find(d => d.glyph === kind) ?? fishes[0]!;
}

/** Human-readable species names used by the resident picker and status copy. */
export const SPECIES_LABELS: Record<ResidentSpecies, string> = {
  clown: '小丑鱼', tangblue: '蓝吊', tangyellow: '黄吊', puffer: '河豚', angel: '神仙鱼',
  'turtle-green': '绿海龟', 'turtle-amber': '玳瑁',
  'octo-coral': '珊瑚章鱼', 'octo-violet': '紫罗兰章鱼', 'octo-jade': '翡翠章鱼',
  'swimmer-blue': '小汐', 'swimmer-sun': '阿橙', 'swimmer-rose': '桃桃', 'swimmer-whale': '鲸鱼女仆',
  koi: '龙鲤',
  dragon: '守护龙',
};
/** One-line description of what a selection puts in the tank (the guardian dragon appears only when picked and unlocked). */
export function describeResidentSelection(selection: ResidentSelection, unlocked = true): string {
  const sel = clampResidentSelection(selection);
  const roster = residentRoster(sel, unlocked);
  if (sel.mode === 'single') {
    const kind = roster[0]!; const design = creatureDesign(kind); const label = SPECIES_LABELS[kind];
    return label === design.name ? `单条「${design.name}」` : `单条「${design.name}」${label}`;
  }
  if (sel.species.length === 1) {
    const kind = sel.species[0]!;
    if (kind === 'dragon') return '只有守护龙「阿曜」';
    return `${roster.length} 条${SPECIES_LABELS[kind]}`;
  }
  const counts = new Map<ResidentSpecies, number>();
  for (const kind of roster) counts.set(kind, (counts.get(kind) ?? 0) + 1);
  return `混合 ${roster.length} 条：${sel.species.map(kind => `${SPECIES_LABELS[kind]} ×${counts.get(kind) ?? 0}`).join('、')}`;
}

/* ------------------------------------------------------------------ *
 * Pixel buffer primitives
 * ------------------------------------------------------------------ */
export interface Pix { w: number; h: number; data: Uint8ClampedArray; }
type RGB = readonly [number, number, number];
const rgbCache = new Map<string, RGB>();
function rgb(hex: string): RGB {
  const hit = rgbCache.get(hex);
  if (hit) return hit;
  const n = Number.parseInt(hex.slice(1), 16);
  const value: RGB = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  rgbCache.set(hex, value);
  return value;
}
export function makePix(w: number, h: number): Pix { return { w, h, data: new Uint8ClampedArray(w * h * 4) }; }
function put(p: Pix, x: number, y: number, color: string): void {
  if (x < 0 || y < 0 || x >= p.w || y >= p.h) return;
  const c = rgb(color); const i = (y * p.w + x) * 4; const d = p.data;
  d[i] = c[0]; d[i + 1] = c[1]; d[i + 2] = c[2]; d[i + 3] = 255;
}
function putMasked(p: Pix, mask: Pix, x: number, y: number, color: string): void {
  if (mask.data[(y * mask.w + x) * 4 + 3] === 255) put(p, x, y, color);
}
function pxOpaque(p: Pix, x: number, y: number): boolean {
  if (x < 0 || y < 0 || x >= p.w || y >= p.h) return false;
  return p.data[(y * p.w + x) * 4 + 3] === 255;
}
function rect(p: Pix, x: number, y: number, w: number, h: number, color: string, mask?: Pix): void {
  for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) {
    if (!mask || (xx >= 0 && yy >= 0 && xx < mask.w && yy < mask.h && mask.data[(yy * mask.w + xx) * 4 + 3] === 255)) put(p, xx, yy, color);
  }
}
function ellipse(p: Pix, cx: number, cy: number, rx: number, ry: number, color: string, mask?: Pix, dither = 0): void {
  if (rx <= 0 || ry <= 0) return;
  for (let y = Math.floor(cy - ry); y <= Math.ceil(cy + ry); y++) {
    const dy = (y + .5 - cy) / ry; if (Math.abs(dy) > 1) continue;
    const span = rx * Math.sqrt(1 - dy * dy);
    for (let x = Math.floor(cx - span); x <= Math.ceil(cx + span); x++) {
      const dx = (x + .5 - cx) / rx; if (dx * dx + dy * dy > 1) continue;
      if (dither && ((x + y) & 1) !== dither && ((x - y) & 1) !== dither) continue;
      if (mask) putMasked(p, mask, x, y, color); else put(p, x, y, color);
    }
  }
}
type Point = readonly [number, number];
function poly(p: Pix, pts: readonly Point[], color: string, mask?: Pix): void {
  let minY = Infinity, maxY = -Infinity;
  for (const [, y] of pts) { if (y < minY) minY = y; if (y > maxY) maxY = y; }
  for (let y = Math.floor(minY); y <= Math.ceil(maxY); y++) {
    const yc = y + .5; const xs: number[] = [];
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i]!, b = pts[(i + 1) % pts.length]!;
      if ((a[1] <= yc && b[1] > yc) || (b[1] <= yc && a[1] > yc)) xs.push(a[0] + (yc - a[1]) / (b[1] - a[1]) * (b[0] - a[0]));
    }
    xs.sort((m, n) => m - n);
    for (let i = 0; i + 1 < xs.length; i += 2) {
      const x0 = Math.ceil(xs[i]! - .5), x1 = Math.floor(xs[i + 1]! - .5);
      for (let x = x0; x <= x1; x++) { if (mask) putMasked(p, mask, x, y, color); else put(p, x, y, color); }
    }
  }
}
function line(p: Pix, x0: number, y0: number, x1: number, y1: number, color: string, thick = 1, mask?: Pix): void {
  x0 = Math.round(x0); y0 = Math.round(y0); x1 = Math.round(x1); y1 = Math.round(y1);
  const dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0), sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
  let err = dx + dy; const lo = -Math.floor((thick - 1) / 2), hi = Math.ceil((thick - 1) / 2);
  for (let guard = 0; guard < 2000; guard++) {
    for (let oy = lo; oy <= hi; oy++) for (let ox = lo; ox <= hi; ox++) {
      if (ox * ox + oy * oy <= (thick * thick) / 2 + .5) { if (mask) putMasked(p, mask, x0 + ox, y0 + oy, color); else put(p, x0 + ox, y0 + oy, color); }
    }
    if (x0 === x1 && y0 === y1) break;
    const e2 = 2 * err;
    if (e2 >= dy) { err += dy; x0 += sx; }
    if (e2 <= dx) { err += dx; y0 += sy; }
  }
}
/** Adds a 1px outer outline around currently opaque pixels. */
function outline(p: Pix, color: string): void {
  const marks: number[] = [];
  for (let y = 0; y < p.h; y++) for (let x = 0; x < p.w; x++) {
    if (pxOpaque(p, x, y)) continue;
    if (pxOpaque(p, x - 1, y) || pxOpaque(p, x + 1, y) || pxOpaque(p, x, y - 1) || pxOpaque(p, x, y + 1)) marks.push(x, y);
  }
  for (let i = 0; i < marks.length; i += 2) put(p, marks[i]!, marks[i + 1]!, color);
}
function blit(dst: Pix, src: Pix, ox = 0, oy = 0): void {
  for (let y = 0; y < src.h; y++) for (let x = 0; x < src.w; x++) {
    const i = (y * src.w + x) * 4; if (src.data[i + 3] !== 255) continue;
    const tx = x + ox, ty = y + oy; if (tx < 0 || ty < 0 || tx >= dst.w || ty >= dst.h) continue;
    const t = (ty * dst.w + tx) * 4;
    dst.data[t] = src.data[i]!; dst.data[t + 1] = src.data[i + 1]!; dst.data[t + 2] = src.data[i + 2]!; dst.data[t + 3] = 255;
  }
}

/* ------------------------------------------------------------------ *
 * Fish sprites (2 animation frames each, facing right)
 * ------------------------------------------------------------------ */
function eyeSmall(p: Pix, x: number, y: number, white = '#fff8ea'): void {
  rect(p, x, y, 3, 3, white); rect(p, x + 1, y + 1, 2, 2, '#171823'); put(p, x + 1, y + 1, '#ffffff');
}
function eyeBig(p: Pix, x: number, y: number): void {
  rect(p, x, y, 4, 4, '#fff8ea'); rect(p, x + 2, y + 1, 2, 2, '#171823'); put(p, x + 2, y + 1, '#ffffff'); put(p, x + 1, y + 3, '#e3d7c0');
}

function buildClown(frame: number): Pix {
  const p = makePix(32, 20);
  const orange = '#f5892a', light = '#ffab4a', hi = '#ffd27a', shade = '#d9641c', fin = '#e8721f';
  // tail: 0 sway up, 1 sway down, 2 neutral (glide between beats)
  if (frame === 0) {
    poly(p, [[10, 8], [3, 4], [1, 5], [5, 10], [1, 15], [3, 16], [10, 12]], fin);
    put(p, 2, 5, light); put(p, 2, 15, light); put(p, 4, 10, shade);
  } else if (frame === 1) {
    poly(p, [[10, 8], [4, 2], [2, 3], [6, 10], [3, 15], [5, 16], [10, 12]], fin);
    put(p, 3, 3, light); put(p, 4, 15, light); put(p, 5, 10, shade);
  } else {
    poly(p, [[10, 8], [3, 6], [2, 7], [5, 10], [2, 13], [3, 14], [10, 12]], fin);
    put(p, 2, 7, light); put(p, 2, 13, light); put(p, 4, 10, shade);
  }
  // dorsal & ventral fins
  poly(p, [[13, 6], [15, 2], [21, 2], [24, 6]], fin);
  rect(p, 15, 2, 6, 1, light);
  poly(p, [[13, 15], [16, 18], [21, 18], [23, 15]], fin);
  // body
  ellipse(p, 19, 10, 9.5, 6.3, orange);
  const mask = p;
  ellipse(p, 18, 7, 7.5, 2.2, light, mask);
  ellipse(p, 16, 6, 4, 1.2, hi, mask);
  ellipse(p, 19, 14, 8, 2.2, shade, mask);
  // white bands with dark borders, curved like a real clownfish
  for (const [center, pale] of [[12, '#fff3dd'], [21, '#fff3dd']] as const) {
    for (let y = 3; y <= 17; y++) {
      const curve = Math.round(((y - 10) / 6.3) ** 2 * 2.2);
      const c = center + 1 - curve;
      for (const dx of [-1, 0, 1, 2]) {
        const x = c + dx;
        if (!pxOpaque(mask, x, y)) continue;
        if (dx === -1 || dx === 2) put(p, x, y, '#2a2333');
        else put(p, x, y, y >= 12 ? '#e8c7a3' : pale);
      }
    }
  }
  // pectoral fin
  ellipse(p, 19, 12.4, 2.6, 1.6, light, mask); rect(p, 17, 13, 5, 1, shade, mask);
  // face
  eyeSmall(p, 24, 7);
  put(p, 28, 11, '#2a2333'); put(p, 27, 12, '#2a2333'); put(p, 26, 12, '#d9641c');
  outline(p, '#3d2218');
  return p;
}

function buildTangBlue(frame: number): Pix {
  const p = makePix(32, 20);
  const blue = '#2b6be6', light = '#4f97ff', hi = '#8ec4ff', shade = '#1c49ad', ink = '#0e1a4a', fin = '#1b48a8';
  // yellow tail: 0 up, 1 down, 2 neutral
  if (frame === 0) {
    poly(p, [[9, 8], [2, 4], [1, 5], [4, 10], [1, 15], [2, 16], [9, 12]], '#ffd83d');
    rect(p, 2, 5, 2, 1, '#fff08a'); rect(p, 3, 14, 2, 1, '#fff08a'); put(p, 5, 10, '#e9a91f');
  } else if (frame === 1) {
    poly(p, [[9, 8], [3, 2], [2, 3], [5, 10], [3, 15], [4, 16], [9, 12]], '#ffd83d');
    rect(p, 3, 3, 2, 1, '#fff08a'); rect(p, 3, 14, 2, 1, '#fff08a'); put(p, 5, 10, '#e9a91f');
  } else {
    poly(p, [[9, 8], [2, 6], [1, 7], [4, 10], [1, 13], [2, 14], [9, 12]], '#ffd83d');
    rect(p, 2, 7, 2, 1, '#fff08a'); rect(p, 3, 13, 2, 1, '#fff08a'); put(p, 5, 10, '#e9a91f');
  }
  // dorsal & anal fins (dark blue with black edge)
  poly(p, [[12, 6], [14, 2], [22, 2], [25, 5], [20, 5]], fin);
  rect(p, 15, 2, 6, 1, ink);
  poly(p, [[12, 14], [15, 18], [21, 18], [23, 15]], fin);
  rect(p, 16, 17, 5, 1, ink);
  // body
  ellipse(p, 18, 10, 10.2, 6.6, blue);
  const mask = p;
  ellipse(p, 17, 7, 8, 2.2, light, mask);
  ellipse(p, 14, 6, 4.5, 1.1, hi, mask);
  ellipse(p, 18, 14, 8.5, 2.3, shade, mask);
  // black "palette" swoosh
  line(p, 11, 4, 15, 8, ink, 3, mask);
  line(p, 15, 8, 14, 12, ink, 3, mask);
  line(p, 14, 12, 9, 16, ink, 3, mask);
  poly(p, [[8, 7], [11, 8], [11, 13], [8, 14]], ink, mask);
  // yellow pectoral fin
  ellipse(p, 20, 12.6, 2.6, 1.5, '#ffd83d', mask); rect(p, 18, 13, 5, 1, '#e9a91f', mask);
  // face
  eyeSmall(p, 24, 7);
  put(p, 28, 11, ink); put(p, 27, 12, '#143078');
  outline(p, '#0d1738');
  return p;
}

function buildTangYellow(frame: number): Pix {
  const p = makePix(30, 22);
  const yellow = '#ffe23a', light = '#fff275', hi = '#fffbb0', shade = '#f2b621', deep = '#d6941c', fin = '#ffd83d';
  // tail: 0 up, 1 down, 2 neutral
  if (frame === 0) {
    poly(p, [[7, 9], [1, 5], [0, 6], [3, 11], [0, 16], [1, 17], [7, 13]], yellow);
    rect(p, 1, 6, 2, 2, light); rect(p, 1, 15, 2, 1, light); put(p, 3, 11, shade);
  } else if (frame === 1) {
    poly(p, [[7, 9], [2, 3], [1, 4], [4, 11], [2, 16], [3, 17], [7, 13]], yellow);
    rect(p, 2, 4, 2, 2, light); rect(p, 2, 15, 2, 1, light); put(p, 4, 11, shade);
  } else {
    poly(p, [[7, 9], [1, 7], [0, 8], [3, 11], [0, 14], [1, 15], [7, 13]], yellow);
    rect(p, 1, 8, 2, 2, light); rect(p, 1, 14, 2, 1, light); put(p, 3, 11, shade);
  }
  // big dorsal sail & anal fin
  poly(p, [[8, 5], [9, 1], [15, 0], [20, 3], [23, 6], [20, 6]], fin);
  rect(p, 11, 0, 5, 1, hi); rect(p, 9, 1, 2, 1, light);
  poly(p, [[8, 17], [11, 21], [18, 21], [21, 17]], shade);
  rect(p, 12, 21, 5, 1, light);
  // body disc
  ellipse(p, 15, 11, 9.4, 8.2, yellow);
  const mask = p;
  ellipse(p, 14, 7, 7.2, 2.4, light, mask);
  ellipse(p, 12, 5.6, 4, 1.2, hi, mask);
  ellipse(p, 15, 17, 7, 2.2, shade, mask);
  ellipse(p, 15, 19, 6, 1.2, deep, mask);
  // subtle vertical bars
  rect(p, 11, 5, 1, 12, shade, mask); rect(p, 15, 5, 1, 12, shade, mask); rect(p, 19, 6, 1, 10, shade, mask);
  // snout
  poly(p, [[22, 11], [27, 12], [28, 13], [27, 15], [22, 16]], yellow);
  rect(p, 25, 13, 3, 1, light);
  put(p, 27, 14, '#5c3f0f'); put(p, 26, 15, deep);
  // pectoral fin
  ellipse(p, 18, 14, 2.4, 1.5, light, mask); rect(p, 16, 15, 4, 1, shade, mask);
  eyeSmall(p, 20, 9);
  outline(p, '#5c3f0f');
  return p;
}

function buildPuffer(frame: number): Pix {
  const p = makePix(28, 24);
  const yellow = '#ffd540', light = '#fff08a', hi = '#fffbb8', cream = '#fff6d0', shade = '#e8a724';
  // tail + fins: 0 up, 1 down, 2 neutral
  if (frame === 0) {
    poly(p, [[6, 10], [1, 7], [0, 9], [3, 12], [0, 15], [1, 17], [6, 14]], '#f6c12c');
    rect(p, 1, 8, 2, 1, light); rect(p, 1, 16, 2, 1, light);
  } else if (frame === 1) {
    poly(p, [[6, 10], [2, 6], [1, 8], [4, 12], [2, 16], [3, 17], [6, 14]], '#f6c12c');
    rect(p, 2, 7, 2, 1, light); rect(p, 2, 16, 2, 1, light);
  } else {
    poly(p, [[6, 10], [1, 9], [0, 11], [3, 12], [0, 14], [1, 15], [6, 14]], '#f6c12c');
    rect(p, 1, 10, 2, 1, light); rect(p, 1, 14, 2, 1, light);
  }
  poly(p, [[11, 4], [13, 1], [16, 1], [17, 4]], '#f6c12c'); rect(p, 13, 1, 3, 1, hi);
  poly(p, [[11, 20], [13, 23], [16, 23], [17, 20]], '#f6c12c'); rect(p, 13, 23, 3, 1, light);
  // round body
  ellipse(p, 14, 12, 9.2, 8.8, yellow);
  const mask = p;
  ellipse(p, 13, 8, 6.5, 2.8, light, mask);
  ellipse(p, 11, 6.5, 3.5, 1.3, hi, mask);
  ellipse(p, 14, 16.5, 7, 2.6, cream, mask);
  ellipse(p, 14, 19.5, 6.5, 1.4, shade, mask);
  // spots
  const spots: Point[] = [[7, 9], [8, 9], [7, 10], [11, 6], [15, 11], [16, 11], [15, 12], [9, 14], [10, 14], [18, 7], [18, 15], [12, 12], [6, 13], [20, 12]];
  for (const [x, y] of spots) putMasked(p, mask, x, y, '#54441f');
  for (const [x, y] of [[9, 7], [14, 14], [17, 9], [11, 16]] as Point[]) putMasked(p, mask, x, y, '#b3922a');
  // tiny spikes on top
  put(p, 10, 3, '#e8a724'); put(p, 17, 3, '#e8a724'); put(p, 5, 11, '#e8a724'); put(p, 23, 11, '#e8a724');
  // pectoral fin
  ellipse(p, 16, 15, 2.6, 1.6, light, mask); rect(p, 14, 16, 5, 1, shade, mask);
  // face
  eyeBig(p, 17, 8);
  rect(p, 21, 14, 2, 1, '#5b3f18'); put(p, 22, 15, '#5b3f18'); put(p, 21, 15, '#c9861a');
  outline(p, '#3d2f14');
  return p;
}

function buildAngel(frame: number): Pix {
  const p = makePix(30, 24);
  const teal = '#36c9d3', light = '#7ef2e5', hi = '#c6fff4', deep = '#178a9e', fin = '#1f9fb5', belly = '#e3fff5';
  // tail: 0 up, 1 down, 2 neutral
  if (frame === 0) {
    poly(p, [[8, 10], [2, 7], [1, 8], [4, 12], [1, 16], [2, 17], [8, 14]], fin);
    rect(p, 2, 8, 2, 1, light); rect(p, 2, 16, 2, 1, light); put(p, 4, 12, deep);
  } else if (frame === 1) {
    poly(p, [[8, 10], [3, 6], [2, 7], [5, 12], [2, 17], [3, 18], [8, 14]], fin);
    rect(p, 3, 7, 2, 1, light); rect(p, 3, 17, 2, 1, light); put(p, 5, 12, deep);
  } else {
    poly(p, [[8, 10], [2, 8], [1, 9], [4, 12], [1, 15], [2, 16], [8, 14]], fin);
    rect(p, 2, 9, 2, 1, light); rect(p, 2, 15, 2, 1, light); put(p, 4, 12, deep);
  }
  // tall dorsal & ventral fins
  poly(p, [[9, 7], [12, 1], [18, 0], [23, 4], [25, 8], [20, 7]], fin);
  rect(p, 13, 1, 4, 1, light); rect(p, 17, 0, 2, 1, hi);
  poly(p, [[9, 16], [11, 22], [16, 23], [20, 21], [22, 16]], fin);
  rect(p, 12, 22, 4, 1, light);
  // body
  ellipse(p, 15, 12, 9.0, 7.2, teal);
  const mask = p;
  ellipse(p, 14, 8.4, 7.0, 2.5, light, mask);
  ellipse(p, 12, 6.9, 3.6, 1.2, hi, mask);
  ellipse(p, 15, 17.2, 6.4, 2.2, belly, mask);
  // two slim vertical bars
  rect(p, 11, 5, 1, 13, deep, mask);
  rect(p, 16, 6, 2, 11, deep, mask);
  // yellow freckles on the flank
  for (const [x, y] of [[13, 10], [14, 11], [20, 13], [19, 8]] as Point[]) putMasked(p, mask, x, y, '#ffe55c');
  // pectoral fin
  ellipse(p, 18, 15, 2.2, 1.4, light, mask);
  // face
  rect(p, 20, 8, 4, 4, '#fff8ea'); rect(p, 22, 9, 2, 2, '#171823'); put(p, 22, 9, '#ffffff'); put(p, 20, 11, '#e3d7c0');
  rect(p, 25, 12, 2, 1, '#0c3550'); put(p, 24, 13, '#178a9e');
  outline(p, '#0c3550');
  return p;
}

function buildSeahorse(frame: number): Pix {
  const p = makePix(16, 26);
  const orange = '#f5892a', light = '#ffc15a', hi = '#ffd98c', shade = '#d9641c';
  // curled tail
  if (frame === 0) {
    line(p, 7, 15, 6, 19, orange, 2); line(p, 6, 19, 4, 22, orange, 2); line(p, 4, 22, 2, 22, orange, 2); put(p, 2, 20, orange); put(p, 1, 21, orange);
  } else {
    line(p, 7, 15, 7, 19, orange, 2); line(p, 7, 19, 5, 22, orange, 2); line(p, 5, 22, 2, 21, orange, 2); put(p, 2, 19, orange); put(p, 1, 20, orange);
  }
  // body & neck
  ellipse(p, 7, 12, 3.4, 4.4, orange);
  line(p, 7, 8, 7, 6, orange, 2);
  // head + snout
  ellipse(p, 8, 5, 2.8, 2.6, orange);
  rect(p, 10, 5, 4, 2, orange); put(p, 13, 5, light); put(p, 13, 6, shade);
  // crown spikes
  put(p, 6, 1, orange); put(p, 7, 2, orange); put(p, 9, 1, orange); put(p, 8, 2, light);
  // belly & highlights
  ellipse(p, 8, 13, 1.4, 2.6, light); put(p, 8, 11, hi); put(p, 9, 12, hi);
  // dorsal fin
  ellipse(p, 11, 11, 1.6, 2.4, light); put(p, 11, 10, hi); put(p, 11, 13, shade);
  // eye
  put(p, 9, 4, '#fff8ea'); put(p, 10, 4, '#fff8ea'); put(p, 10, 5, '#171823');
  outline(p, '#4a2a15');
  return p;
}

/* ------------------------------------------------------------------ *
 * Dragon-seed koi (龙鲤): three growth stages of one fish, facing right.
 *   fry  20×12  an orange-and-cream fingerling
 *   carp 30×18  a red-and-white kohaku with two short barbels
 *   gold 34×22  a golden dragon-carp with long barbels and two horn buds, one step from a dragon
 * ------------------------------------------------------------------ */
function buildKoiFry(frame: number): Pix {
  const p = makePix(20, 12);
  const body = '#ffb24a', light = '#ffd08a', belly = '#fff3dc', fin = '#ff8f3d', deep = '#e2701f', ink = '#8a4313';
  // tail: 0 up, 1 down, 2 neutral
  if (frame === 0) poly(p, [[6, 5], [2, 2], [1, 3], [3, 6], [1, 9], [2, 10], [6, 7]], fin);
  else if (frame === 1) poly(p, [[6, 5], [2, 1], [1, 2], [3, 6], [2, 9], [3, 10], [6, 7]], fin);
  else poly(p, [[6, 5], [1, 4], [1, 5], [3, 6], [1, 7], [1, 8], [6, 7]], fin);
  rect(p, 8, 2, 4, 1, fin);
  ellipse(p, 11, 6, 6.4, 3.4, body);
  const mask = p;
  ellipse(p, 11, 4.4, 4.8, 1.3, light, mask);
  ellipse(p, 11, 8.2, 5.2, 1.2, belly, mask);
  rect(p, 13, 4, 2, 2, '#fff8ea'); rect(p, 14, 5, 1, 1, '#171823');
  put(p, 17, 7, deep);
  outline(p, ink);
  return p;
}
function buildKoiCarp(frame: number): Pix {
  const p = makePix(30, 18);
  const white = '#fff6ea', shade = '#ecd9c4', red = '#e8442e', redD = '#b92d1f', fin = '#ffd9cc', ink = '#7a2a1a';
  // tail: 0 up, 1 down, 2 neutral
  if (frame === 0) { poly(p, [[8, 7], [2, 2], [1, 3], [4, 9], [1, 14], [2, 15], [8, 11]], fin); put(p, 3, 5, red); put(p, 3, 12, red); }
  else if (frame === 1) { poly(p, [[8, 7], [2, 3], [1, 4], [4, 9], [1, 15], [2, 16], [8, 11]], fin); put(p, 3, 6, red); put(p, 3, 13, red); }
  else { poly(p, [[8, 7], [1, 5], [1, 6], [4, 9], [1, 12], [1, 13], [8, 11]], fin); put(p, 2, 7, red); put(p, 2, 11, red); }
  // dorsal fin
  poly(p, [[11, 4], [13, 1], [19, 1], [22, 4]], fin);
  rect(p, 14, 1, 4, 1, red);
  // body
  ellipse(p, 16, 9, 10.2, 5.4, white);
  const mask = p;
  ellipse(p, 16, 13.2, 8.6, 1.8, shade, mask);
  // kohaku patches: one over the head, one across the back, a small one near the tail
  ellipse(p, 22.5, 6.4, 3.3, 2.5, red, mask);
  ellipse(p, 13.5, 6, 3.8, 2.3, red, mask);
  rect(p, 8, 8, 2, 2, red, mask);
  ellipse(p, 18, 12, 2.4, 1.5, fin, mask);
  // eye, mouth and two short barbels
  rect(p, 22, 7, 2, 2, '#fff8ea'); rect(p, 23, 7, 1, 2, '#171823');
  put(p, 26, 10, redD); put(p, 26, 12, redD); put(p, 27, 13, redD);
  outline(p, ink);
  return p;
}
function buildKoiGold(frame: number): Pix {
  const p = makePix(34, 22);
  const gold = '#f6b93b', hi = '#ffd966', shine = '#fff4b8', amber = '#e08a22', deep = '#a85c14', red = '#e8442e', ivory = '#fffdf2', ink = DR_INK;
  // tail: 0 up, 1 down, 2 neutral
  if (frame === 0) poly(p, [[9, 9], [3, 3], [1, 4], [2, 8], [5, 11], [2, 15], [1, 18], [3, 19], [9, 14]], gold);
  else if (frame === 1) poly(p, [[9, 9], [3, 2], [1, 3], [3, 8], [5, 11], [3, 16], [2, 19], [4, 20], [9, 14]], gold);
  else poly(p, [[9, 9], [2, 6], [1, 7], [3, 9], [5, 11], [3, 13], [1, 15], [2, 16], [9, 14]], gold);
  // dorsal: a row of red flame tongues
  poly(p, [[12, 5], [14, 2], [16, 4], [18, 1], [20, 4], [23, 2], [25, 6]], red);
  // body
  ellipse(p, 19, 11, 12.2, 6.8, gold);
  const mask = p;
  ellipse(p, 18, 6.4, 9.2, 2.2, hi, mask);
  ellipse(p, 16, 5.4, 5, 1, shine, mask);
  ellipse(p, 19, 16.2, 10, 2.2, amber, mask);
  // vermilion over the crown and across the back: the markings that keep it apart from the yellow tangs
  ellipse(p, 24.5, 6.4, 3.4, 1.9, red, mask);
  ellipse(p, 14.5, 6.6, 4.2, 2, red, mask);
  // scales
  for (const [x, y] of [[12, 10], [15, 11], [18, 10], [21, 11], [14, 13], [17, 13]] as Point[]) put(p, x, y, amber);
  ellipse(p, 21, 14.5, 2.6, 1.6, hi, mask); rect(p, 19, 16, 5, 1, amber, mask);
  // horn buds: what a carp grows just before it becomes a dragon
  rect(p, 24, 2, 1, 3, ivory); rect(p, 27, 3, 1, 3, ivory);
  // eye, mouth and long barbels
  ellipse(p, 26, 9, 2.2, 2.2, ivory); ellipse(p, 26.7, 9.3, 1.2, 1.5, '#2a1608'); put(p, 26, 8, '#ffffff');
  put(p, 31, 12, deep);
  for (const [x, y] of [[32, 13], [32, 14], [31, 15], [30, 16], [30, 13], [29, 14], [29, 15], [28, 16]] as Point[]) put(p, x, y, red);
  outline(p, ink);
  return p;
}
export function buildKoi(stage: KoiStage, frame: number): Pix {
  return stage === 'fry' ? buildKoiFry(frame) : stage === 'gold' ? buildKoiGold(frame) : buildKoiCarp(frame);
}

/* ------------------------------------------------------------------ *
 * Guardian dragon & themed residents.
 * The residents below are sprite sheets: every creature faces right and
 * shares the 3-frame beat logic (0 up-stroke, 1 down-stroke, 2 neutral
 * glide). The dragon is the exception — it is painted from a live spine.
 * ------------------------------------------------------------------ */
/** Filled round pixel dab for serpentine bodies and tapered limbs. */
function dab(p: Pix, x: number, y: number, r: number, color: string): void {
  if (r <= .35) { put(p, Math.floor(x), Math.floor(y), color); return; }
  ellipse(p, x, y, r, r, color);
}

/* ------------------------------------------------------------------ *
 * Guardian dragon 阿曜 — a long golden Chinese dragon, painted procedurally.
 *
 * The dragon is not a sprite sheet. The pond hands the painter a spine (neck
 * → tail tip) and the painter rasterises the whole animal around it, so the
 * same body can swim in S-curves, wrap a pillar and slip behind it. Pixels
 * land in one of two layers — `back` (drawn before the pillars) and `front`
 * (drawn after them) — which is what makes a wrap read as a wrap.
 * ------------------------------------------------------------------ */
/** Radius of the dragon's body where it meets the head (logical px). */
export const DRAGON_BODY_RADIUS = 5.2;
/** Body radius `t` of the way from the neck (0) to the tail tip (1). */
function dragonRadius(t: number): number {
  return t < .05 ? DRAGON_BODY_RADIUS : DRAGON_BODY_RADIUS - 3.9 * Math.pow((t - .05) / .95, 1.25);
}
export interface DragonNode { x: number; y: number; z: number; }
export interface DragonPose {
  /** Spine from the neck (0) to the tail tip (1), already undulated. */
  nodes: readonly DragonNode[];
  /** Head heading in radians (+x right, +y down). */
  angle: number;
  /** Depth of the head: ≥ 0 in front of the pillars, < 0 behind them. */
  headZ: number;
  /** Animation clock in seconds: sways the mane, whiskers, legs and tail flame. */
  time: number;
  /** Axis of the pillar the dragon is wrapped around (its belly faces it), else null. */
  pillarX: number | null;
  /** True while the head faces right; the head mirrors instead of turning upside down. */
  facing?: boolean;
}
// Layered golds: bronze outline, amber shade, gold body, bright back, ivory belly and highlights.
const DR_INK = '#4a280d', DR_DEEP = '#a85c14', DR_AMBER = '#e08a22', DR_GOLD = '#f6b93b', DR_HI = '#ffd966',
  DR_SHINE = '#fff4b8', DR_PALE = '#fff7d6', DR_FLAME = '#ff9a3c', DR_IVORY = '#fffdf2', DR_EYE = '#2a1608';

/** Axis-aligned ellipse test is not enough for a body that turns: rasterise a rotated one. */
function ellipseRot(p: Pix, cx: number, cy: number, rx: number, ry: number, rot: number, color: string): void {
  if (rx <= 0 || ry <= 0) return;
  const c = Math.cos(rot), s = Math.sin(rot); const reach = Math.max(rx, ry);
  for (let y = Math.floor(cy - reach); y <= Math.ceil(cy + reach); y++) for (let x = Math.floor(cx - reach); x <= Math.ceil(cx + reach); x++) {
    const dx = x + .5 - cx, dy = y + .5 - cy;
    const lx = dx * c + dy * s, ly = dy * c - dx * s;
    if ((lx * lx) / (rx * rx) + (ly * ly) / (ry * ry) <= 1) put(p, x, y, color);
  }
}
/** A flame-shaped tuft pointing along (dx, dy); `ink` draws the slightly fatter outline pass. */
function tuft(p: Pix, x: number, y: number, dx: number, dy: number, len: number, spread: number, sway: number, color: string, ink: boolean): void {
  const px = -dy, py = dx; const grow = ink ? 1 : 0;
  const mx = x + dx * len * .55, my = y + dy * len * .55;
  poly(p, [
    [x + px * (spread + grow), y + py * (spread + grow)],
    [mx + px * (spread * 1.9 + sway * .6 + grow), my + py * (spread * 1.9 + sway * .6 + grow)],
    [x + dx * (len + grow * 1.5) + px * sway, y + dy * (len + grow * 1.5) + py * sway],
    [mx - px * (spread * 1.9 - sway * .6 + grow), my - py * (spread * 1.9 - sway * .6 + grow)],
    [x - px * (spread + grow), y - py * (spread + grow)],
  ], ink ? DR_INK : color);
}

interface BodyFrame { x: number; y: number; z: number; tx: number; ty: number; nx: number; ny: number; ux: number; uy: number; r: number; }
/** Per-node geometry: heading, raw normal and the belly-side normal the shading follows. */
function bodyFrames(pose: DragonPose): BodyFrame[] {
  const nodes = pose.nodes; const n = nodes.length;
  return nodes.map((node, i) => {
    const a = nodes[Math.max(0, i - 1)]!, b = nodes[Math.min(n - 1, i + 1)]!;
    let tx = b.x - a.x, ty = b.y - a.y; const tl = Math.hypot(tx, ty) || 1; tx /= tl; ty /= tl;
    const nx = -ty, ny = tx;
    // The belly faces down in open water and turns toward the pillar while wrapped around it.
    const toward = pose.pillarX === null ? 0 : 1.6 * (pose.pillarX - node.x);
    const side = nx * toward + ny >= 0 ? 1 : -1;
    return { x: node.x, y: node.y, z: node.z, tx, ty, nx, ny, ux: nx * side, uy: ny * side, r: dragonRadius(n > 1 ? i / (n - 1) : 0) };
  });
}

const HEAD_BOX = 80;
/* The head is hand-pixeled facing +x with the neck at (0, 0), as two sprite layers: `mane`
 * (streaming locks and beard, warped by the current) and `face` (antlers, skull, muzzle, jaw).
 * Both are kept at 2× and sampled per destination pixel, so the head turns to any heading without
 * its 1px ink outline tearing; each layer is outlined after sampling. */
const HEAD_W = 46, HEAD_H = 36, HEAD_OX = 20, HEAD_OY = 20;
const DR_MOUTH = '#8a3413';
interface HeadLayer { w: number; h: number; data: Uint8ClampedArray }
/** A small authoring surface in head-local pixels (x forward, y toward the belly). */
function headCanvas() {
  const p = makePix(HEAD_W, HEAD_H);
  const at = ([x, y]: Point): Point => [x + HEAD_OX, y + HEAD_OY];
  return {
    p,
    poly(pts: readonly Point[], color: string): void { poly(p, pts.map(at), color); },
    dot(x: number, y: number, color: string): void { put(p, Math.round(x) + HEAD_OX, Math.round(y) + HEAD_OY, color); },
    line(x0: number, y0: number, x1: number, y1: number, color: string, thick = 1): void { line(p, x0 + HEAD_OX, y0 + HEAD_OY, x1 + HEAD_OX, y1 + HEAD_OY, color, thick); },
    /** One inclusive pixel run on a row. */
    row(y: number, x0: number, x1: number, color: string): void { for (let x = x0; x <= x1; x++) put(p, x + HEAD_OX, y + HEAD_OY, color); },
  };
}
/** A tapered flame lock from a root along a direction: `spread` is the half-width at the root. */
function lockPts(x: number, y: number, dx: number, dy: number, len: number, spread: number): Point[] {
  const px = -dy, py = dx; const mx = x + dx * len * .45, my = y + dy * len * .45;
  return [
    [x + px * spread, y + py * spread],
    [mx + px * spread * 1.6, my + py * spread * 1.6],
    [x + dx * len, y + dy * len],
    [mx - px * spread * 1.6, my - py * spread * 1.6],
    [x - px * spread, y - py * spread],
  ];
}
function buildHeadMane(): Pix {
  const c = headCanvas();
  const lock = (x: number, y: number, dx: number, dy: number, len: number, spread: number, edge: string, core: string): void => {
    const l = Math.hypot(dx, dy) || 1; dx /= l; dy /= l;
    c.poly(lockPts(x, y, dx, dy, len, spread), edge);
    c.poly(lockPts(x + dx * 2, y + dy * 2, dx, dy, len * .55, spread * .4), core);
  };
  // streaming mane: a fan of five flame locks behind the skull, light cores over darker edges
  lock(1, -6, -.55, -.83, 13, 2.0, DR_FLAME, DR_HI);
  lock(0, -4, -.86, -.5, 15, 2.2, DR_GOLD, DR_HI);
  lock(-1, -1, -1, -.05, 16, 2.3, DR_FLAME, DR_HI);
  lock(0, 2, -.86, .5, 15, 2.2, DR_GOLD, DR_HI);
  lock(2, 4, -.5, .87, 11, 2.0, DR_AMBER, DR_GOLD);
  // beard: two tufts sweeping back under the chin
  lock(15, 5, -.6, .8, 7.5, 1.6, DR_GOLD, DR_HI);
  lock(10, 5, -.85, .53, 6.5, 1.5, DR_AMBER, DR_GOLD);
  return c.p;
}
function buildHeadFace(): Pix {
  const c = headCanvas();
  // antlers (鹿角): the far one in shade, the near one bright; a beam with two tines each
  c.line(10, -7, 13, -16, DR_AMBER, 2); c.line(12, -11, 16, -13, DR_AMBER, 2);
  c.line(4, -7, 3, -18, DR_HI, 2); c.line(5, -12, 8, -15, DR_HI, 2); c.line(3, -14, 0, -17, DR_HI, 1);
  // gold silhouette, row by row: skull, brow, snout with a raised nose, cheek and lower jaw
  c.row(-8, 3, 7, DR_GOLD); c.row(-7, 1, 9, DR_GOLD); c.row(-6, 0, 11, DR_GOLD); c.row(-5, -1, 12, DR_GOLD);
  c.row(-4, -2, 13, DR_GOLD); c.row(-3, -2, 23, DR_GOLD); c.row(-2, -2, 23, DR_GOLD); c.row(-1, -2, 24, DR_GOLD);
  c.row(0, -2, 24, DR_GOLD); c.row(1, -2, 23, DR_GOLD); c.row(2, -1, 8, DR_GOLD); c.row(3, 0, 21, DR_GOLD);
  c.row(4, 1, 19, DR_GOLD); c.row(5, 2, 14, DR_GOLD);
  c.row(-5, 20, 22, DR_GOLD); c.row(-4, 20, 23, DR_GOLD);
  // open mouth: dark gape between the lips, a fang and a tooth
  c.row(2, 9, 21, DR_MOUTH);
  c.dot(21, 2, DR_IVORY); c.dot(20, 2, DR_IVORY); c.dot(15, 2, DR_PALE);
  // light on the skull, the snout ridge and the nose; shade under the lip, the jaw and the throat
  c.row(-8, 3, 7, DR_HI); c.row(-7, 2, 8, DR_HI); c.row(-6, 1, 5, DR_HI);
  c.dot(4, -8, DR_SHINE); c.dot(5, -8, DR_SHINE); c.dot(4, -7, DR_SHINE);
  c.row(-3, 13, 19, DR_HI); c.row(-3, 14, 16, DR_SHINE); c.row(-5, 21, 22, DR_HI);
  c.row(1, 10, 22, DR_AMBER); c.row(4, 5, 18, DR_AMBER); c.row(5, 3, 13, DR_AMBER);
  c.dot(22, -3, DR_DEEP);
  // eye: dark and slanted forward under a heavy brow, with a glint
  c.row(-5, 6, 10, DR_DEEP); c.row(-4, 10, 12, DR_DEEP);
  c.row(-4, 7, 9, DR_EYE); c.row(-3, 8, 10, DR_EYE); c.row(-2, 9, 10, DR_EYE);
  c.dot(8, -3, '#ffffff');
  // cheek frill sweeping back from the jaw hinge
  c.poly([[5, 0], [8, 3], [-3, 8]], DR_FLAME);
  c.poly([[5, 1.5], [7, 3], [-.5, 6.5]], DR_HI);
  c.line(5, 0, -3, 8, DR_DEEP, 1);
  return c.p;
}
/** 2× copy of a 1× sprite layer, for sampling at arbitrary headings. */
function packHead(p: Pix): HeadLayer {
  const w = p.w * 2, h = p.h * 2, data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const si = (Math.floor(y / 2) * p.w + Math.floor(x / 2)) * 4, di = (y * w + x) * 4;
    data[di] = p.data[si]!; data[di + 1] = p.data[si + 1]!; data[di + 2] = p.data[si + 2]!; data[di + 3] = p.data[si + 3]!;
  }
  return { w, h, data };
}
let headLayers: { mane: HeadLayer; face: HeadLayer } | null = null;
/** Reads one head-local point out of a layer; writes RGBA into `out` and reports whether it hit. */
function sampleHead(layer: HeadLayer, lx: number, ly: number, out: number[]): boolean {
  const sx = Math.floor((lx + HEAD_OX) * 2), sy = Math.floor((ly + HEAD_OY) * 2);
  if (sx < 0 || sy < 0 || sx >= layer.w || sy >= layer.h) return false;
  const i = (sy * layer.w + sx) * 4; if (layer.data[i + 3] !== 255) return false;
  out[0] = layer.data[i]!; out[1] = layer.data[i + 1]!; out[2] = layer.data[i + 2]!;
  return true;
}
/** The head: a compact dragon face under branching antlers, with a streaming mane, beard and the
 *  two long whiskers (龙须). Authored facing +x; only the dorsal side mirrors when the dragon turns
 *  around (`roll` = -1 flips the frame across its own axis), so the antlers stay on top whichever
 *  way it swims. */
function drawDragonHead(p: Pix, x: number, y: number, angle: number, time: number, facing = Math.cos(angle) >= 0): void {
  const tmp = makePix(HEAD_BOX, HEAD_BOX);
  headLayers ??= { mane: packHead(buildHeadMane()), face: packHead(buildHeadFace()) };
  const layers = headLayers;
  const half = HEAD_BOX / 2, c = Math.cos(angle), s = Math.sin(angle), roll = facing ? 1 : -1;
  const flow = Math.sin(time * 2.6) * 1.5, flow2 = Math.sin(time * 2.6 + 1.1) * 1.3;
  const rgba = [0, 0, 0];
  const reach = 30;
  const face = makePix(HEAD_BOX, HEAD_BOX), rest = makePix(HEAD_BOX, HEAD_BOX);
  for (let py = half - reach; py < half + reach; py++) for (let px = half - reach; px < half + reach; px++) {
    const dx = px + .5 - half, dy = py + .5 - half;
    const lx = dx * c + dy * s, ly = (dy * c - dx * s) * roll;
    const i = (py * HEAD_BOX + px) * 4;
    if (sampleHead(layers.face, lx, ly, rgba)) {
      face.data[i] = rgba[0]!; face.data[i + 1] = rgba[1]!; face.data[i + 2] = rgba[2]!; face.data[i + 3] = 255;
      continue;
    }
    // The current bends the mane: tips trail further than roots, each lock with its own phase,
    // and the beard swings under the jaw.
    const back = Math.min(1, Math.max(0, (1 - lx) / 14)), tail = back * back;
    const wave = Math.sin(time * 2.6 + ly * .45) * 1.6 * tail;
    const beard = ly > 4 ? Math.min(1, (ly - 4) / 5) ** 2 * flow2 * .9 : 0;
    if (!sampleHead(layers.mane, lx - wave - beard, ly - wave * .35, rgba)) continue;
    rest.data[i] = rgba[0]!; rest.data[i + 1] = rgba[1]!; rest.data[i + 2] = rgba[2]!; rest.data[i + 3] = 255;
  }
  // Each layer is outlined on its own, so the skull stays readable against the mane behind it.
  outline(rest, DR_INK);
  outline(face, DR_INK);
  blit(tmp, rest);
  blit(tmp, face);

  // Two clean whiskers (龙须), painted after the outline pass so they stay 1px hair rather than
  // becoming a cage of thick outlined tubes in front of the face.
  const at = (lx: number, ly: number): Point => [half + lx * c - ly * s * roll, half + lx * s + ly * c * roll];
  const whisker = (p0: Point, p1: Point, p2: Point, p3: Point, sway: number, color: string): void => {
    for (let k = 0; k <= 28; k++) {
      const t = k / 28, u = 1 - t;
      const [wx, wy] = at(
        u * u * u * p0[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t * t * t * p3[0],
        u * u * u * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t * t * t * (p3[1] + sway),
      );
      put(tmp, Math.round(wx), Math.round(wy) + 1, DR_INK);
      put(tmp, Math.round(wx), Math.round(wy), color);
    }
  };
  whisker([24, -2], [28.5, -3.5], [31.5, -3], [33.5, -6.5], flow * .5, DR_SHINE);
  whisker([23, 1], [27, 2.5], [28.5, 6.5], [25.5, 9.5], flow2 * .5, DR_HI);

  blit(p, tmp, Math.round(x - HEAD_BOX / 2), Math.round(y - HEAD_BOX / 2));
}

/** Rasterise the dragon into `out`, keeping only the nodes that belong to `layer`. */
function rasterDragon(pose: DragonPose, layer: 'back' | 'front', out: Pix): void {
  const frames = bodyFrames(pose); const n = frames.length;
  if (n < 2) return;
  const mine = (z: number): boolean => (layer === 'back' ? z < 0 : z >= 0);
  const idx: number[] = [];
  for (let i = n - 1; i >= 0; i--) if (mine(frames[i]!.z)) idx.push(i);
  if (!idx.length && !mine(pose.headZ)) return;

  // tail flame, flowing away from the last node
  const tail = frames[n - 1]!;
  if (mine(tail.z)) {
    const dx = -tail.tx, dy = -tail.ty; const sway = Math.sin(pose.time * 3.1) * 1.3;
    const side = (k: number): [number, number] => [tail.x + dy * k, tail.y - dx * k];
    for (const pass of [true, false]) {
      const [cx, cy] = side(1.8), [fx, fy] = side(-1.8);
      tuft(out, tail.x, tail.y, dx, dy, pass ? 13 : 12, pass ? 3.4 : 2.4, sway, DR_GOLD, pass);
      tuft(out, cx, cy, dx, dy, pass ? 10 : 9, pass ? 2.8 : 1.8, sway * .7, DR_HI, pass);
      tuft(out, fx, fy, dx, dy, pass ? 10 : 9, pass ? 2.8 : 1.8, -sway * .7, DR_FLAME, pass);
    }
  }

  // four clawed legs: a near and a far leg at the shoulder and at the hip
  for (const [at, phase] of [[Math.round(n * .2), 0], [Math.round(n * .56), 1.7]] as const) {
    const f = frames[at]!;
    if (!mine(f.z)) continue;
    for (const side of [1, -1]) {
      const reach = side === 1 ? 1 : .82;
      const swing = Math.sin(pose.time * 2.4 + phase + (side === 1 ? 0 : 1.4)) * .35;
      let lx = f.nx * side - f.tx * .45, ly = f.ny * side - f.ty * .45;
      const ll = Math.hypot(lx, ly) || 1; lx /= ll; ly /= ll;
      const c = Math.cos(swing), s = Math.sin(swing);
      const rx = lx * c - ly * s, ry = lx * s + ly * c;
      const rootX = f.x + f.nx * side * f.r * .5, rootY = f.y + f.ny * side * f.r * .5;
      const kneeX = rootX + rx * 5.6 * reach, kneeY = rootY + ry * 5.6 * reach;
      let fx = rx * .6 + f.tx * .7, fy = ry * .6 + f.ty * .7; const fl = Math.hypot(fx, fy) || 1; fx /= fl; fy /= fl;
      const footX = kneeX + fx * 3.4 * reach, footY = kneeY + fy * 3.4 * reach;
      const toes = [-.85, 0, .85].map(k => [fx * Math.cos(k) - fy * Math.sin(k), fx * Math.sin(k) + fy * Math.cos(k)] as const);
      // ink first, then fill, so the toes do not erase each other
      line(out, rootX, rootY, kneeX, kneeY, DR_INK, 5);
      line(out, kneeX, kneeY, footX, footY, DR_INK, 4);
      for (const [cx, cy] of toes) line(out, footX, footY, footX + cx * 3.6 * reach, footY + cy * 3.6 * reach, DR_INK, 3);
      line(out, rootX, rootY, kneeX, kneeY, side === 1 ? DR_GOLD : DR_AMBER, 3);
      line(out, kneeX, kneeY, footX, footY, side === 1 ? DR_HI : DR_GOLD, 2);
      for (const [cx, cy] of toes) line(out, footX, footY, footX + cx * 3.3 * reach, footY + cy * 3.3 * reach, DR_IVORY, 1);
    }
  }

  // a mane of flame along the back
  for (let i = 2; i < n - 5; i += 3) {
    const f = frames[i]!;
    if (!mine(f.z)) continue;
    let dx = -f.ux - f.tx * .55, dy = -f.uy - f.ty * .55;
    const dl = Math.hypot(dx, dy) || 1; dx /= dl; dy /= dl;
    const sway = Math.sin(pose.time * 2.8 + i * .5) * .9;
    const len = f.r > 2.2 ? 5.4 : 3.8;
    const rootX = f.x - f.ux * (f.r - .9), rootY = f.y - f.uy * (f.r - .9);
    const color = i % 6 === 2 ? DR_FLAME : DR_HI;
    tuft(out, rootX, rootY, dx, dy, len, 1.2, sway, color, true);
    tuft(out, rootX, rootY, dx, dy, len, 1.2, sway, color, false);
  }

  // serpentine body: bronze silhouette, then gold with a shaded belly, pale belly band and bright back
  for (const i of idx) { const f = frames[i]!; dab(out, f.x, f.y, f.r + 1, DR_INK); }
  for (const i of idx) {
    const f = frames[i]!; const r = f.r;
    dab(out, f.x, f.y, r, DR_GOLD);
    if (r < 1.7) continue;
    const rot = Math.atan2(f.ty, f.tx);
    ellipseRot(out, f.x + f.ux * r * .42, f.y + f.uy * r * .42, r * .9, r * .52, rot, DR_AMBER);
    ellipseRot(out, f.x + f.ux * r * .76, f.y + f.uy * r * .76, r * .95, r * .3, rot, DR_PALE);
    ellipseRot(out, f.x - f.ux * r * .5, f.y - f.uy * r * .5, r * .9, r * .34, rot, DR_HI);
    if (i % 2 === 0) put(out, Math.round(f.x - f.ux * r * .72), Math.round(f.y - f.uy * r * .72), DR_SHINE);
    if (i % 3 === 0) {
      put(out, Math.round(f.x + f.tx * .9), Math.round(f.y + f.ty * .9), DR_AMBER);
      put(out, Math.round(f.x - f.tx * .9 - f.ux * r * .22), Math.round(f.y - f.ty * .9 - f.uy * r * .22), DR_AMBER);
    } else if (i % 3 === 1) {
      put(out, Math.round(f.x + f.ux * r * .1), Math.round(f.y + f.uy * r * .1), DR_DEEP);
    }
    if (i % 4 === 0) {
      put(out, Math.round(f.x + f.ux * r * .82), Math.round(f.y + f.uy * r * .82), DR_DEEP);
      put(out, Math.round(f.x + f.ux * r * .56 + f.tx * .6), Math.round(f.y + f.uy * r * .56 + f.ty * .6), DR_DEEP);
    }
  }

  if (mine(pose.headZ)) drawDragonHead(out, frames[0]!.x, frames[0]!.y, pose.angle, pose.time, pose.facing ?? Math.cos(pose.angle) >= 0);
}

interface Box { x0: number; y0: number; x1: number; y1: number }
/** The half of the dragon that is behind a column sits in shade, so the wrap reads as depth
 *  instead of two identical gold ribbons crossing each other. */
function shadeBehind(pix: Pix, box: Box): void {
  for (let y = box.y0; y < box.y1; y++) {
    for (let x = box.x0; x < box.x1; x++) {
      const i = (y * pix.w + x) * 4;
      if (!pix.data[i + 3]) continue;
      pix.data[i] = pix.data[i]! * .84; pix.data[i + 1] = pix.data[i + 1]! * .86; pix.data[i + 2] = pix.data[i + 2]! * .93;
    }
  }
}

function dragonBounds(pose: DragonPose): Box {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const node of pose.nodes) { x0 = Math.min(x0, node.x); y0 = Math.min(y0, node.y); x1 = Math.max(x1, node.x); y1 = Math.max(y1, node.y); }
  return {
    // 44px of padding covers the head (horns, whiskers) and the tail flame beyond the spine nodes.
    x0: Math.max(0, Math.floor(x0 - 44)), y0: Math.max(0, Math.floor(y0 - 44)),
    x1: Math.min(LOGICAL_W, Math.ceil(x1 + 44)), y1: Math.min(LOGICAL_H, Math.ceil(y1 + 44)),
  };
}
interface DragonLayer { pix: Pix | null; image: ImageData | null; canvas: HTMLCanvasElement | null; ctx: CanvasRenderingContext2D | null; box: Box | null }
const dragonLayers: Record<'back' | 'front', DragonLayer> = {
  back: { pix: null, image: null, canvas: null, ctx: null, box: null },
  front: { pix: null, image: null, canvas: null, ctx: null, box: null },
};
function dragonLayer(key: 'back' | 'front'): DragonLayer {
  const layer = dragonLayers[key];
  if (!layer.pix) {
    const canvas = document.createElement('canvas'); canvas.width = LOGICAL_W; canvas.height = LOGICAL_H;
    const ctx = canvas.getContext('2d')!; const image = ctx.createImageData(LOGICAL_W, LOGICAL_H);
    layer.canvas = canvas; layer.ctx = ctx; layer.image = image;
    layer.pix = { w: LOGICAL_W, h: LOGICAL_H, data: image.data };
  }
  return layer;
}

/** Paint one depth layer of the dragon (call `back` before the pillars and `front` after them). */
export function paintDragon(ctx: CanvasRenderingContext2D, pose: DragonPose, layer: 'back' | 'front'): void {
  const target = dragonLayer(layer); const pix = target.pix!; const last = target.box;
  if (last) for (let y = last.y0; y < last.y1; y++) pix.data.fill(0, (y * LOGICAL_W + last.x0) * 4, (y * LOGICAL_W + last.x1) * 4);
  rasterDragon(pose, layer, pix);
  const box = dragonBounds(pose); target.box = box;
  if (layer === 'back') shadeBehind(pix, box);
  const w = Math.max(0, box.x1 - box.x0), h = Math.max(0, box.y1 - box.y0);
  if (!w || !h) return;
  target.ctx!.putImageData(target.image!, 0, 0, box.x0, box.y0, w, h);
  ctx.drawImage(target.canvas!, box.x0, box.y0, w, h, box.x0, box.y0, w, h);
}

/** Rasterise one dragon layer into a fresh buffer (previews and tests; paintDragon is the live path). */
export function dragonLayerPix(pose: DragonPose, layer: 'back' | 'front'): Pix {
  const pix = makePix(LOGICAL_W, LOGICAL_H);
  rasterDragon(pose, layer, pix);
  if (layer === 'back') shadeBehind(pix, dragonBounds(pose));
  return pix;
}

/* Picker / asset-pack portrait: the same procedural dragon posed on one S-curve in three wave
 * phases. It is rasterised on a scratch canvas and cropped to the union of the three phases,
 * so no frame ever loses its horns, whiskers or tail flame to the frame edge. */
let dragonPortraitBox: { x: number; y: number; w: number; h: number } | null = null;
function dragonPortraitScratch(frame: number): Pix {
  const p = makePix(240, 120);
  const phase = frame * (Math.PI * 2 / 3);
  const nodes: DragonNode[] = [];
  for (let i = 0; i < 40; i++) {
    const t = i / 39;
    nodes.push({ x: 140 - t * 78, y: 60 + Math.sin(t * 7 - phase) * 7 * (.2 + .8 * t), z: 1 });
  }
  const head = nodes[0]!, neck = nodes[1]!;
  rasterDragon({ nodes, angle: Math.atan2(head.y - neck.y, head.x - neck.x), headZ: 1, time: frame * .9, pillarX: null }, 'front', p);
  return p;
}
function buildDragon(frame: number): Pix {
  if (!dragonPortraitBox) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const f of [0, 1, 2]) {
      const pix = dragonPortraitScratch(f);
      for (let y = 0; y < pix.h; y++) for (let x = 0; x < pix.w; x++) {
        if (!pix.data[(y * pix.w + x) * 4 + 3]) continue;
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      }
    }
    dragonPortraitBox = { x: Math.max(0, x0 - 1), y: Math.max(0, y0 - 1), w: x1 - x0 + 3, h: y1 - y0 + 3 };
  }
  const box = dragonPortraitBox; const src = dragonPortraitScratch(frame);
  const out = makePix(box.w, box.h);
  for (let y = 0; y < box.h; y++) for (let x = 0; x < box.w; x++) {
    const si = ((box.y + y) * src.w + box.x + x) * 4, di = (y * box.w + x) * 4;
    out.data[di] = src.data[si]!; out.data[di + 1] = src.data[si + 1]!; out.data[di + 2] = src.data[si + 2]!; out.data[di + 3] = src.data[si + 3]!;
  }
  return out;
}

function buildTurtle(frame: number, amber: boolean): Pix {
  const p = makePix(34, 24);
  const shell = amber ? '#b06f2e' : '#3f8f5a', shellL = amber ? '#d99a48' : '#69b96f', shellHi = amber ? '#f5cf86' : '#a9de8c';
  const shellD = amber ? '#7c4a1d' : '#2a6744', rim = amber ? '#f0d39a' : '#d9c07e', belly = amber ? '#f6e3b4' : '#f1e4b0';
  const skin = amber ? '#c9995a' : '#7fae5e', skinL = amber ? '#e8c081' : '#b6d98a', skinD = amber ? '#966c37' : '#527d42';
  const ink = amber ? '#3b2413' : '#1d382b', eyeW = '#fff8ea', eyeK = '#171823';

  // far-side flippers & tail
  ellipse(p, 25.6, 17.2, 3.2, 1.4, skinD);
  ellipse(p, 9, 17.4, 2.8, 1.3, skinD);
  poly(p, [[5, 12.8], [2.2, 12.0], [4.6, 14.6]], skin);

  // rear near flipper (opposite phase to the front stroke)
  const rdy = frame === 0 ? 1.4 : frame === 1 ? -1.2 : 0;
  poly(p, [[9.6, 14.2], [5.8, 15.0 + rdy], [3.0, 18.2 + rdy * .7], [6.4, 19.2], [10.8, 16.8]], skin);
  line(p, 7.6, 16.0 + rdy * .5, 4.8, 18.2 + rdy * .5, skinL, 1);
  put(p, 6, 18, skinD);

  // shell dome
  ellipse(p, 15.2, 12.2, 10.4, 7.4, shellD);
  ellipse(p, 15.2, 11.8, 9.8, 6.8, shell);
  ellipse(p, 14.2, 9.6, 7.2, 4.0, shellL);
  ellipse(p, 13.2, 8.0, 3.8, 1.5, shellHi);
  // hexagonal scute plates (seams in the dark shell tone)
  const plate = (cx: number, cy: number, rx: number, ry: number): void => {
    const hex = (sx: number, sy: number): Point[] => [[cx - rx * sx, cy - ry * .55 * sy], [cx - rx * .45 * sx, cy - ry * sy], [cx + rx * .45 * sx, cy - ry * sy], [cx + rx * sx, cy - ry * .55 * sy], [cx + rx * .8 * sx, cy + ry * .6 * sy], [cx, cy + ry * sy], [cx - rx * .8 * sx, cy + ry * .6 * sy]];
    poly(p, hex(1.18, 1.18), shellD);
    poly(p, hex(1, 1), shellL);
    line(p, cx - rx * .5, cy - ry * .5, cx - rx * .1, cy - ry * .7, shellHi, 1);
  };
  plate(15.4, 8.6, 2.9, 2.1);
  plate(9.6, 10.4, 2.3, 1.8);
  plate(21.2, 10.2, 2.5, 1.9);
  plate(15.4, 12.6, 2.6, 1.5);
  // rim + belly
  ellipse(p, 15.2, 15.4, 10.2, 2.9, rim);
  ellipse(p, 15.2, 17.2, 8.4, 1.3, belly);
  for (const [x, y] of [[7.4, 15.6], [11.6, 16.6], [15.4, 16.9], [19.2, 16.6], [23.2, 15.6]] as Point[]) put(p, x, y, shellD);

  // neck & head
  ellipse(p, 25.4, 11.2, 3.6, 2.4, skin);
  put(p, 24.6, 12.0, skinD); put(p, 25.6, 12.6, skinD);
  ellipse(p, 29.6, 10.4, 3.9, 3.2, skin);
  ellipse(p, 32.2, 11.4, 1.7, 1.3, skin);
  ellipse(p, 28.6, 8.6, 2.5, 1.0, skinL);
  // beak tip + eye + smile
  put(p, 33, 11.2, rim); put(p, 33, 12.2, rim);
  ellipse(p, 30.6, 10.2, 2.0, 2.1, eyeW);
  ellipse(p, 31.2, 10.6, 1.25, 1.55, eyeK);
  put(p, 30.4, 9.4, '#ffffff');
  line(p, 32.8, 12.6, 31.4, 13.2, ink, 1);
  put(p, 30.2, 12.6, '#ffb3a6');

  // near front flipper: big paddle (0 raised / 1 down / 2 neutral)
  if (frame === 0) {
    poly(p, [[23.2, 14.8], [27.2, 10.6], [31.8, 9.6], [32.0, 12.6], [27.8, 16.8], [23.8, 16.8]], skin);
    line(p, 25.0, 14.8, 29.6, 11.4, skinL, 1);
    line(p, 24.0, 16.0, 28.6, 15.6, skinD, 1);
  } else if (frame === 1) {
    poly(p, [[23.4, 15.0], [29.2, 14.8], [32.8, 18.2], [31.0, 21.0], [27.2, 20.2], [24.2, 17.6]], skin);
    line(p, 25.8, 16.4, 30.0, 18.4, skinL, 1);
    line(p, 24.6, 16.0, 29.4, 15.6, skinD, 1);
  } else {
    poly(p, [[23.2, 15.0], [28.8, 13.2], [32.6, 14.8], [31.6, 17.4], [27.6, 18.0], [24.0, 17.0]], skin);
    line(p, 26.0, 15.4, 30.6, 15.0, skinL, 1);
    line(p, 24.2, 16.0, 28.2, 14.4, skinD, 1);
  }
  outline(p, ink);
  return p;
}

function buildOctopus(frame: number, pal: 'coral' | 'violet' | 'jade'): Pix {
  const p = makePix(28, 24);
  const sets = {
    coral: { main: '#f0657a', light: '#ff9fae', hi: '#ffd3da', dark: '#c23f5c', deep: '#8e2b47', ink: '#4a1626', sucker: '#ffe6c8' },
    violet: { main: '#9a74de', light: '#c3a5ff', hi: '#e6d6ff', dark: '#7350b8', deep: '#4f3389', ink: '#291a4d', sucker: '#ffe6c8' },
    jade: { main: '#3fc0a6', light: '#8ef0d6', hi: '#d2fff2', dark: '#268f80', deep: '#1a6660', ink: '#123a3c', sucker: '#fff0cf' },
  } as const;
  const c = sets[pal];
  const cx = 14, bob = frame === 0 ? -.6 : frame === 1 ? .5 : 0;
  const k = frame === 0 ? -1 : frame === 1 ? 1 : 0;
  const stroke = (pts: readonly Point[], color: string, thick: number): void => {
    for (let i = 0; i + 1 < pts.length; i++) line(p, pts[i]![0], pts[i]![1], pts[i + 1]![0], pts[i + 1]![1], color, thick);
  };
  // back tentacles
  const backL: Point[] = [[9.2, 15.0], [5.8 + k * .5, 17.0], [3.8 + k * .9, 19.2], [4.4 + k * 1.5, 21.2 - k * .9]];
  const backR: Point[] = [[18.8, 15.0], [22.2 - k * .5, 17.0], [24.2 - k * .9, 19.2], [23.6 - k * 1.5, 21.2 + k * .9]];
  for (const pts of [backL, backR]) { stroke(pts, c.ink, 4); stroke(pts, c.dark, 2); }
  put(p, 4, 19 + k, c.sucker); put(p, 24, 19 - k, c.sucker);
  // front tentacles
  const frontL: Point[] = [[11.2, 15.4], [7.6 + k * .4, 17.8], [7.4 + k * .9, 20.2], [9.6 + k * 1.1, 21.8]];
  const frontR: Point[] = [[16.8, 15.4], [20.4 - k * .4, 17.8], [20.6 - k * .9, 20.2], [18.4 - k * 1.1, 21.8]];
  const midT: Point[] = [[14.0, 15.6], [13.2 - k * .6, 18.4], [14.6 - k * .8, 20.6], [14.0 - k * 1.2, 22.0]];
  for (const pts of [frontL, frontR, midT]) { stroke(pts, c.ink, 4); stroke(pts, c.main, 2); }
  for (const [x, y] of [[7, 19], [20, 19], [15, 20], [9, 21], [18, 21]] as Point[]) put(p, x + k, y, c.sucker);

  // mantle (with little ear fins) drawn over the tentacle roots
  ellipse(p, cx - 6.6, 7.2 + bob, 2.5, 1.7, c.dark);
  ellipse(p, cx + 6.6, 7.2 + bob, 2.5, 1.7, c.dark);
  ellipse(p, cx, 10.4 + bob, 8.6, 7.8, c.dark);
  ellipse(p, cx, 9.8 + bob, 8.2, 7.3, c.main);
  ellipse(p, cx - 1.6, 6.4 + bob, 5.4, 3.0, c.light);
  ellipse(p, cx - 2.8, 5.2 + bob, 2.8, 1.3, c.hi);
  ellipse(p, cx - 6.8, 7.4 + bob, 1.2, .8, c.main);
  ellipse(p, cx + 6.4, 7.4 + bob, 1.2, .8, c.main);
  // face: big round eyes, blush, tiny mouth
  for (const ex of [cx - 3.5, cx + 3.5]) {
    ellipse(p, ex, 11.0 + bob, 2.3, 2.7, '#fff8ea');
    ellipse(p, ex + .3, 11.4 + bob, 1.3, 1.7, '#23233c');
    put(p, Math.round(ex - .4), Math.round(10.4 + bob), '#ffffff');
    put(p, Math.round(ex - .2), Math.round(12.2 + bob), '#7d8bd6');
  }
  put(p, cx - 6, Math.round(13.6 + bob), c.light); put(p, cx - 5, Math.round(13.6 + bob), c.light);
  put(p, cx + 5, Math.round(13.6 + bob), c.light); put(p, cx + 6, Math.round(13.6 + bob), c.light);
  put(p, cx - 1, Math.round(14.4 + bob), c.deep); put(p, cx, Math.round(14.8 + bob), c.deep); put(p, cx + 1, Math.round(14.4 + bob), c.deep);
  outline(p, c.ink);
  return p;
}

function buildSwimmer(frame: number, variant: 'blue' | 'sun' | 'rose'): Pix {
  const p = makePix(30, 22);
  const skin = '#ffe0c2', skinL = '#fff0dc', skinD = '#efb58f', ink = '#3a2433';
  const pals = {
    blue: { hair: '#3f78e0', hairL: '#7fb0ff', hairD: '#274a9e', suit: '#25b6a6', suitL: '#6fe3d0', suitD: '#16857c', iris: '#27356b', accent: '#ffd83d' },
    sun: { hair: '#f08a2e', hairL: '#ffbe6b', hairD: '#b85a16', suit: '#27407a', suitL: '#4b68b0', suitD: '#182a55', iris: '#7a3c12', accent: '#bdf3ff' },
    rose: { hair: '#f06aa0', hairL: '#ffa3c7', hairD: '#b83f72', suit: '#ffd94a', suitL: '#fff0a0', suitD: '#d9a41f', iris: '#7a2148', accent: '#ffffff' },
  } as const;
  const c = pals[variant];
  const kick = frame === 0 ? -1.6 : frame === 1 ? 1.4 : 0;
  const flow = frame === 0 ? -1.0 : frame === 1 ? .9 : 0;

  // ---- trailing hair behind the head ----
  if (variant === 'blue') {
    const up: Point[] = [[20.6, 7.4], [17.2, 5.0 + flow * .5], [13.2, 6.2 + flow], [9.2, 4.6 + flow * 1.4]];
    const dn: Point[] = [[20.2, 9.2], [16.4, 10.4 - flow * .4], [12.4, 9.2 + flow * .8], [8.4, 10.6 + flow * 1.2]];
    for (const tail of [up, dn]) {
      for (let i = 0; i + 1 < tail.length; i++) line(p, tail[i]![0], tail[i]![1], tail[i + 1]![0], tail[i + 1]![1], ink, 4);
      for (let i = 0; i + 1 < tail.length; i++) line(p, tail[i]![0], tail[i]![1], tail[i + 1]![0], tail[i + 1]![1], c.hair, 2);
    }
    line(p, 18.8, 6.2 + flow * .5, 13.4, 6.2 + flow, c.hairL, 1);
    line(p, 18.6, 9.6 - flow * .3, 12.6, 9.4 + flow * .5, c.hairL, 1);
    // ribbon bow
    rect(p, 19, 7, 2, 2, c.accent); put(p, 18, 6, c.accent); put(p, 18, 9, c.accent); put(p, 20, 7, '#fff3b0');
  } else if (variant === 'sun') {
    poly(p, [[21.4, 7.6], [17.2, 4.6 + flow * .4], [19.2, 7.8]], c.hair);
    poly(p, [[20.8, 9.0], [16.4, 8.2 + flow * .4], [19.4, 10.0]], c.hairD);
    poly(p, [[21.8, 6.6], [19.4, 3.4 + flow * .4], [22.8, 6.2]], c.hairL);
    put(p, 18.6, 6.6 + flow * .3, c.hairL);
  } else {
    ellipse(p, 20.2, 5.2 + flow * .3, 2.7, 2.4, c.hairD);
    ellipse(p, 20.2, 5.0 + flow * .3, 2.3, 2.0, c.hair);
    ellipse(p, 19.4, 4.2 + flow * .3, 1.1, .8, c.hairL);
    const tail: Point[] = [[19.2, 8.4], [15.6, 9.2 + flow * .5], [12.2, 8.4 + flow]];
    for (let i = 0; i + 1 < tail.length; i++) line(p, tail[i]![0], tail[i]![1], tail[i + 1]![0], tail[i + 1]![1], ink, 4);
    for (let i = 0; i + 1 < tail.length; i++) line(p, tail[i]![0], tail[i]![1], tail[i + 1]![0], tail[i + 1]![1], c.hair, 2);
    line(p, 17.6, 8.4, 14.0, 8.6 + flow * .4, c.hairL, 1);
    put(p, 19, 8, c.accent); put(p, 19, 9, c.accent);
  }

  // far arm reaching forward on the glide frame
  if (frame === 2) {
    line(p, 21.6, 12.2, 25.6, 13.8, ink, 4); line(p, 21.6, 12.2, 25.6, 13.8, skinD, 2);
    line(p, 25.6, 13.8, 28.6, 14.2, ink, 4); line(p, 25.6, 13.8, 28.6, 14.2, skinD, 2);
  }

  // legs: small flutter kick
  const legPts = (y0: number, dy: number): Point[] => [[12.4, y0], [8.6, y0 + dy * .5], [5.0, y0 + dy]];
  const legs: { pts: Point[]; fill: string; foot: string }[] = [
    { pts: legPts(13.0, kick * .72 + .2), fill: skinD, foot: skin }, // far leg, set a shade darker for depth
    { pts: legPts(11.6, kick), fill: skin, foot: skinL },
  ];
  for (const leg of legs) {
    for (let i = 0; i + 1 < leg.pts.length; i++) line(p, leg.pts[i]![0], leg.pts[i]![1], leg.pts[i + 1]![0], leg.pts[i + 1]![1], ink, 4);
    for (let i = 0; i + 1 < leg.pts.length; i++) line(p, leg.pts[i]![0], leg.pts[i]![1], leg.pts[i + 1]![0], leg.pts[i + 1]![1], leg.fill, 2);
    const tip = leg.pts[leg.pts.length - 1]!;
    ellipse(p, tip[0] - .6, tip[1] + .1, 1.5, 1.1, leg.foot);
  }

  // torso skin + swimsuit
  line(p, 19.6, 10.8, 12.4, 12.2, ink, 6);
  line(p, 19.6, 10.8, 12.4, 12.2, skin, 4);
  if (variant === 'sun') {
    poly(p, [[13.8, 9.8], [10.4, 11.4], [10.0, 14.2], [14.2, 14.4], [15.4, 12.0]], c.suit);
    line(p, 11.0, 12.2, 14.2, 11.8, c.suitL, 1);
    line(p, 11.2, 13.6, 14.2, 13.6, c.suitD, 1);
  } else {
    poly(p, [[18.4, 9.4], [13.0, 10.6], [11.2, 12.6], [13.2, 14.0], [18.8, 13.8], [20.2, 11.8]], c.suit);
    line(p, 17.8, 10.6, 13.0, 11.7, c.suitL, 1);
    line(p, 13.4, 13.4, 18.2, 13.2, c.suitD, 1);
    if (variant === 'blue') { put(p, 14, 12, '#ffffff'); put(p, 17, 12, '#ffffff'); }
  }

  // neck + head skin
  ellipse(p, 22.2, 11.0, 2.2, 2.4, skin);
  ellipse(p, 24.8, 9.6, 4.1, 4.0, skin);
  ellipse(p, 27.6, 11.0, 1.7, 1.5, skinD);
  ellipse(p, 27.8, 10.8, 1.4, 1.2, skinL);
  // hair cap over top/back of head
  ellipse(p, 23.8, 6.8, 4.4, 3.0, c.hair);
  ellipse(p, 22.6, 5.8, 2.6, 1.2, c.hairL);
  if (variant === 'sun') {
    line(p, 21.2, 6.4, 27.4, 6.6, '#f2fbff', 1);
    ellipse(p, 27.0, 5.9, 1.4, .9, c.accent);
    put(p, 26.7, 5.6, '#ffffff');
    poly(p, [[24.8, 6.8], [26.6, 8.0], [24.8, 7.6]], c.hair);
  } else {
    // fringe over the forehead
    poly(p, [[26.4, 5.4], [28.8, 7.0], [27.2, 7.8], [25.6, 6.6]], c.hair);
    poly(p, [[24.0, 5.6], [26.0, 7.2], [24.2, 7.6]], c.hairL);
    poly(p, [[21.4, 7.0], [22.6, 9.8], [21.0, 9.6]], c.hairD);
    if (variant === 'blue') { put(p, 22.6, 5.4, c.hairL); put(p, 25.4, 5.2, c.hairL); }
    if (variant === 'rose') { put(p, 24.2, 5.0, c.hairL); put(p, 26.2, 5.4, c.hairL); }
  }
  // face: big anime eye, brow, blush, small mouth
  line(p, 25.0, 7.8, 27.8, 8.0, c.hairD, 1);
  ellipse(p, 26.2, 9.8, 1.8, 2.0, '#fff8ea');
  ellipse(p, 26.7, 10.0, 1.15, 1.6, c.iris);
  ellipse(p, 26.7, 10.5, .55, .7, '#1a2038');
  put(p, 25.8, 9.0, '#ffffff'); put(p, 27.2, 10.8, '#ffffff');
  put(p, 24.4, 11.6, '#ff9cae'); put(p, 25.2, 11.7, '#ff9cae');
  put(p, 28.4, 11.8, '#c4566a'); put(p, 28.2, 12.4, '#ff9cae');

  // near arm (in front of torso)
  const arm = (pts: readonly Point[]): void => {
    for (let i = 0; i + 1 < pts.length; i++) line(p, pts[i]![0], pts[i]![1], pts[i + 1]![0], pts[i + 1]![1], ink, 4);
    for (let i = 0; i + 1 < pts.length; i++) line(p, pts[i]![0], pts[i]![1], pts[i + 1]![0], pts[i + 1]![1], skin, 2);
    const hand = pts[pts.length - 1]!;
    ellipse(p, hand[0], hand[1], 1.6, 1.3, skinL);
  };
  if (frame === 0) arm([[19.8, 11.2], [22.4, 14.2], [19.6, 16.2]]);
  else if (frame === 1) arm([[19.6, 11.4], [17.6, 14.8], [14.2, 15.6]]);
  else arm([[19.8, 11.2], [23.8, 13.2], [27.0, 14.0]]);

  // tiny kick splashes
  if (frame === 0) { put(p, 3, 14, '#d9f4ff'); put(p, 2, 9, '#d9f4ff'); }
  else if (frame === 1) { put(p, 2, 17, '#d9f4ff'); put(p, 4, 17, '#d9f4ff'); }
  outline(p, ink);
  return p;
}

/**
 * Whale-maid swimmer 小鲸 — the tank's chibi whale maid, 48×36, facing right.
 * The three frames are evenly spaced phases of ONE travelling wave (0→1→2→0):
 * the whale tail sweeps, the long hair, ahoge and skirt frills follow a beat later,
 * the legs flutter and the arm paddles, so pond.ts plays them cyclically as a
 * continuous stroke rather than three unrelated up/down/neutral poses.
 */
function buildWhaleSwimmer(frame: number): Pix {
  const W = 48, H = 36;
  const p = makePix(W, H);
  const phase = frame * (Math.PI * 2 / 3);
  const ink = '#1b2144';
  const hair = '#3f5fae', hairL = '#6f95e0', hairD = '#2a3f82', hairTip = '#66c4f2';
  const skin = '#ffe3cf', skinL = '#fff3e6', skinD = '#efb8a0';
  const eyeW = '#f8fbff', iris = '#3f86e0', irisD = '#1f3f8c', pupil = '#121a36';
  const blush = '#ff9fb2', mouth = '#d96a78';
  const white = '#fbfbff', whiteShade = '#c9d2ea';
  const dress = '#2a315e', dressL = '#3d487c', dressD = '#1b2044', gold = '#e0b96c';
  const bow = '#5fa8e8', bowL = '#9bd6ff', finPale = '#b9c8ea';

  /** Travelling wave: parts further back trail the phase by a larger lag. */
  const wave = (lag: number, amp: number): number => Math.sin(phase - lag) * amp;
  /** Tapered hair ribbon: ink casing, hair core, highlight, and a thin cyan tip on the last segment. */
  const strand = (pts: readonly Point[], thick: number, fill: string, hi: string): void => {
    for (let i = 0; i + 1 < pts.length; i++) line(p, pts[i]![0], pts[i]![1], pts[i + 1]![0], pts[i + 1]![1], ink, thick + 2.2);
    for (let i = 0; i + 1 < pts.length; i++) line(p, pts[i]![0], pts[i]![1], pts[i + 1]![0], pts[i + 1]![1], fill, thick);
    for (let i = 0; i + 1 < pts.length - 1; i++) line(p, pts[i]![0], pts[i]![1] - 1, pts[i + 1]![0], pts[i + 1]![1] - 1, hi, 1);
    const a = pts[pts.length - 2]!, b = pts[pts.length - 1]!;
    const dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy) || 1;
    const tip = 3.2;
    line(p, b[0] - dx / len * tip, b[1] - dy / len * tip, b[0], b[1], hairTip, Math.max(1.6, thick - 1.5));
  };

  // ---- whale tail: glossy navy tail sweeping low below the legs into a two-lobed fluke ----
  const sw = Math.sin(phase - .4);
  const t1: Point = [15.6, 30.0 + sw * .4];
  const t2: Point = [10.8, 30.2 + sw * 1.2];
  const t3: Point = [7.6, 28.4 + sw * 2.0];
  const upper: Point = [3.2, 24.6 + sw * 2.2];
  const notch: Point = [5.4, 29.0 + sw * 2.1];
  const lower: Point = [4.2, 31.6 + sw * 1.8];
  poly(p, [t3, [2.4, 24.2 + sw * 2.2], [4.6, 29.0 + sw * 2.1], [3.2, 32.4 + sw * 1.8]], ink);
  poly(p, [t3, upper, notch], dressL);
  poly(p, [t3, notch, lower], dressL);
  poly(p, [notch, lower, [4.8, 30.0 + sw * 1.9], [5.8, 28.6 + sw * 2.05]], finPale);
  line(p, 20.4, 27.6, t1[0], t1[1], ink, 7.4); line(p, t1[0], t1[1], t2[0], t2[1], ink, 6.4); line(p, t2[0], t2[1], t3[0], t3[1], ink, 5.4);
  line(p, 20.4, 27.6, t1[0], t1[1], dressL, 5.0); line(p, t1[0], t1[1], t2[0], t2[1], dressL, 4.2); line(p, t2[0], t2[1], t3[0], t3[1], dressL, 3.4);
  line(p, 19.0, 26.2, 15.2, 28.2 + sw * .4, finPale, 1);
  line(p, 13.6, 28.6 + sw * .8, 10.8, 28.8 + sw * 1.3, finPale, 1);

  // ---- long wavy hair streaming behind the head (roots hidden by the head/body) ----
  ellipse(p, 31.8, 14.8, 4.2, 6.2, hairD);
  strand([[31.2, 9.8], [26.4, 7.4 + wave(.4, 1.0)], [21.4, 9.0 + wave(.9, 1.4)], [16.4, 7.2 + wave(1.4, 1.8)], [11.8, 8.8 + wave(1.9, 2.2)]], 3.8, hair, hairL);
  strand([[31.0, 14.4], [26.2, 14.0 + wave(.6, .9)], [21.6, 15.6 + wave(1.1, 1.3)], [17.4, 14.8 + wave(1.6, 1.5)]], 2.6, hairD, hair);
  strand([[31.4, 18.6], [26.6, 20.6 + wave(.5, .8)], [21.6, 19.6 + wave(1.0, 1.2)], [16.6, 21.6 + wave(1.5, 1.6)], [12.2, 20.0 + wave(2.0, 2.0)]], 3.8, hair, hairL);

  // ---- whale-fin ear behind the head (pale scalloped underside, sways with the stroke) ----
  const earSway = Math.sin(phase - .3) * .8;
  poly(p, [[32.6, 9.2], [26.8, 5.8 + earSway], [21.8, 7.4 + earSway], [24.2, 10.4 + earSway], [30.4, 12.8]], ink);
  poly(p, [[31.6, 9.6], [27.0, 7.0 + earSway], [23.4, 8.1 + earSway], [25.0, 9.9 + earSway], [30.2, 12.0]], dress);
  poly(p, [[26.2, 9.9 + earSway], [30.2, 11.6], [29.2, 12.4], [25.2, 10.9 + earSway]], finPale);

  // ---- legs: alternating flutter kick trailing behind the skirt, above the tail ----
  const kick = Math.sin(phase + Math.PI / 2);
  const farKneeY = 25.2 - kick * .8, farFootY = 25.6 - kick * 1.1;
  line(p, 17.6, 24.6, 13.2, farKneeY, ink, 4.2); line(p, 13.2, farKneeY, 10.6, farFootY, ink, 4.0);
  line(p, 17.6, 24.6, 13.2, farKneeY, skinD, 2.4); line(p, 13.2, farKneeY, 10.6, farFootY, skinD, 2.2);
  ellipse(p, 9.2, farFootY + .4, 2.2, 1.3, dressD);
  const nearKneeY = 25.6 + kick * .9, nearFootY = 26.0 + kick * 1.2;
  line(p, 17.2, 25.2, 12.8, nearKneeY, ink, 4.4); line(p, 12.8, nearKneeY, 10.2, nearFootY, ink, 4.2);
  line(p, 17.2, 25.2, 12.8, nearKneeY, skin, 2.6); line(p, 12.8, nearKneeY, 10.2, nearFootY, skin, 2.4);
  rect(p, 9, Math.round(nearFootY) - 1, 2, 2, white);
  ellipse(p, 8.0, nearFootY + .5, 2.4, 1.4, dress);
  put(p, 7, Math.round(nearFootY + .2), dressL);

  // ---- neck + maid dress: navy bodice, skirt flaring back, white frilled hem, gold trim, apron ----
  ellipse(p, 33.6, 21.0, 2.0, 1.6, skinD);
  poly(p, [[32.6, 19.4], [28.6, 19.0], [22.0, 20.4], [16.2, 23.0], [13.8, 25.8], [15.6, 28.2], [21.6, 27.6], [27.8, 25.8], [33.2, 22.6]], dress);
  line(p, 30.2, 20.2, 23.0, 21.6, dressL, 1);
  line(p, 17.2, 24.8, 24.0, 25.4, dressD, 1);
  for (const [hx, hy, hr] of [[14.8, 26.2, 1.2], [16.8, 27.5, 1.25], [19.2, 28.0, 1.2], [21.4, 27.8, 1.1]] as const) {
    ellipse(p, hx, hy, hr, hr * .8, white);
    put(p, Math.round(hx), Math.round(hy + 1), whiteShade);
  }
  line(p, 15.6, 24.6, 22.8, 25.6, gold, 1); put(p, 17.2, 23.8, gold);
  poly(p, [[24.6, 21.0], [31.2, 20.2], [31.8, 24.4], [25.6, 25.6], [23.4, 23.2]], white);
  line(p, 23.8, 23.0, 25.6, 25.2, whiteShade, 1); line(p, 25.6, 25.2, 31.6, 23.8, whiteShade, 1);
  // tiny whale emblem on the apron: navy body + tail, pale spout
  put(p, 26, 23, dress); put(p, 27, 23, dress); put(p, 28, 23, dress);
  put(p, 25, 22, dress); put(p, 25, 24, dress); put(p, 26, 22, dress); put(p, 26, 24, dress);
  put(p, 27, 22, bowL); put(p, 28, 22, bowL);
  // chest bow with a bright gem
  put(p, 31, 20, ink); put(p, 33, 20, ink); put(p, 31, 21, ink); put(p, 33, 21, ink); put(p, 32, 20, bowL); put(p, 32, 21, dressL);

  // ---- chibi head: big skin oval, two sparkling eyes, blush and an open smile ----
  ellipse(p, 38.0, 14.6, 7.2, 7.2, skin);
  ellipse(p, 42.4, 18.0, 1.5, 1.2, skinL);
  // far eye
  ellipse(p, 35.9, 15.8, 1.8, 2.2, eyeW); ellipse(p, 36.2, 16.1, 1.2, 1.75, iris); ellipse(p, 36.2, 16.8, .85, .85, irisD); ellipse(p, 36.3, 16.2, .6, .95, pupil);
  put(p, 35, 14, eyeW); put(p, 36, 17, eyeW);
  // near eye
  ellipse(p, 41.4, 15.6, 2.2, 2.6, eyeW); ellipse(p, 41.8, 15.9, 1.45, 2.0, iris); ellipse(p, 41.8, 16.7, 1.0, 1.0, irisD); ellipse(p, 41.9, 16.1, .7, 1.05, pupil);
  put(p, 41, 14, eyeW); put(p, 42, 17, eyeW); put(p, 40, 13, eyeW);
  // blush + open smiling mouth
  put(p, 33, 18, blush); put(p, 34, 18, blush); put(p, 44, 18, blush); put(p, 45, 17, blush);
  ellipse(p, 38.6, 19.9, 1.7, 1.35, ink); ellipse(p, 38.6, 19.9, 1.25, 1.0, mouth); put(p, 38, 20, blush);

  // ---- hair cap with jagged fringe over the forehead, side locks ----
  poly(p, [[30.4, 13.4], [31.0, 9.4], [33.8, 5.8], [37.8, 4.2], [41.8, 4.4], [45.0, 6.4], [46.8, 9.8], [46.6, 12.6], [45.4, 12.0], [44.4, 12.6], [43.2, 11.0], [41.8, 12.4], [40.4, 10.8], [38.8, 12.2], [37.2, 10.6], [35.6, 12.4], [34.0, 10.8], [32.4, 12.8], [31.2, 12.0]], hair);
  ellipse(p, 36.6, 6.8, 3.4, 1.0, hairL);
  put(p, 38, 5, hairL); put(p, 39, 5, hairL); put(p, 40, 6, hairL); put(p, 35, 8, hairL); put(p, 34, 8, hairL);
  put(p, 43, 8, hairL); put(p, 44, 9, hairL); put(p, 42, 9, hairL); put(p, 37, 10, hairL);
  poly(p, [[31.2, 11.6], [33.4, 11.8], [33.0, 15.6], [32.2, 19.2], [30.8, 21.4], [30.2, 17.6], [30.4, 13.6]], hairD);
  line(p, 31.8, 12.6, 31.6, 16.6, hairL, 1);
  ellipse(p, 30.8, 21.0, .8, 1.0, hairTip);
  poly(p, [[45.6, 10.6], [47.0, 11.6], [46.6, 15.0], [45.8, 13.2]], hairD);
  put(p, 46, 12, hairL);

  // ---- ahoge bouncing on top of the head ----
  const ahoge: Point[] = [[34.8, 5.6], [33.2, 3.0 + wave(.2, .3)], [29.4, 2.2 + wave(.4, .5)], [25.6, 3.4 + wave(.6, .8)]];
  for (let i = 0; i + 1 < ahoge.length; i++) line(p, ahoge[i]![0], ahoge[i]![1], ahoge[i + 1]![0], ahoge[i + 1]![1], ink, 3.0);
  for (let i = 0; i + 1 < ahoge.length; i++) line(p, ahoge[i]![0], ahoge[i]![1], ahoge[i + 1]![0], ahoge[i + 1]![1], hair, 1.7);
  line(p, ahoge[3]![0] - 1.6, ahoge[3]![1] + .5, ahoge[3]![0], ahoge[3]![1], hairTip, 1.3);

  // ---- white frilled maid headdress arcing over the hair ----
  const arcPt = (deg: number, rx: number, ry: number): Point => { const a = deg * Math.PI / 180; return [37.0 + Math.cos(a) * rx, 11.6 + Math.sin(a) * ry]; };
  for (let i = 0; i < 7; i++) { const [fx, fy] = arcPt(201 + i * 22.5, 8.5, 7.9); ellipse(p, fx, fy, 2.2, 2.0, ink); }
  for (let i = 0; i < 7; i++) { const [fx, fy] = arcPt(201 + i * 22.5, 8.5, 7.9); ellipse(p, fx, fy, 1.8, 1.6, white); put(p, Math.round(fx), Math.round(fy + 1.1), whiteShade); put(p, Math.round(fx - .8), Math.round(fy + .6), whiteShade); }
  for (let i = 0; i < 14; i++) { const [x0, y0] = arcPt(203 + i * 10, 7.3, 6.7); const [x1, y1] = arcPt(213 + i * 10, 7.3, 6.7); line(p, x0, y0, x1, y1, white, 2.2); }
  for (let i = 0; i < 14; i++) { const [x0, y0] = arcPt(203 + i * 10, 6.2, 5.7); const [x1, y1] = arcPt(213 + i * 10, 6.2, 5.7); line(p, x0, y0, x1, y1, hairD, 1); }

  // ---- blue ribbon bow pinned at the fin root, left of the headdress ----
  poly(p, [[26.2, 8.8], [21.2, 6.0], [21.8, 9.4]], ink);
  poly(p, [[26.2, 9.2], [21.4, 12.2], [22.0, 9.4]], ink);
  poly(p, [[26.0, 8.8], [22.2, 6.8], [22.6, 9.2]], bow);
  poly(p, [[26.0, 9.2], [22.4, 11.6], [22.8, 9.4]], bow);
  ellipse(p, 26.2, 9.1, 1.6, 1.5, ink); ellipse(p, 26.2, 9.1, 1.1, 1.0, bowL);

  // ---- near arm with white puff sleeve and paddling hand (in front of the apron) ----
  const paddle = Math.sin(phase + 1.4);
  const handX = 36.0 + Math.cos(phase + 1.4) * 1.0, handY = 26.6 + paddle * 1.3;
  line(p, 33.0, 24.4, 34.4, 25.2, ink, 4.6); line(p, 34.4, 25.2, handX, handY, ink, 4.0);
  ellipse(p, 32.0, 24.0, 2.8, 2.6, ink); ellipse(p, 32.0, 24.0, 2.1, 1.9, white); put(p, 31, 24, whiteShade); put(p, 32, 25, whiteShade);
  line(p, 34.4, 25.2, handX, handY, skin, 2.2);
  ellipse(p, handX + .4, handY, 1.6, 1.3, skinL);

  outline(p, ink);
  return p;
}

const fishBuilders: Record<CreatureKind, (frame: number) => Pix> = {
  clown: buildClown, tangblue: buildTangBlue, tangyellow: buildTangYellow, puffer: buildPuffer, angel: buildAngel,
  koi: frame => buildKoi('carp', frame), seahorse: buildSeahorse,
  dragon: buildDragon,
  'turtle-green': frame => buildTurtle(frame, false), 'turtle-amber': frame => buildTurtle(frame, true),
  'octo-coral': frame => buildOctopus(frame, 'coral'), 'octo-violet': frame => buildOctopus(frame, 'violet'), 'octo-jade': frame => buildOctopus(frame, 'jade'),
  'swimmer-blue': frame => buildSwimmer(frame, 'blue'), 'swimmer-sun': frame => buildSwimmer(frame, 'sun'), 'swimmer-rose': frame => buildSwimmer(frame, 'rose'),
  'swimmer-whale': buildWhaleSwimmer,
};
const fishCache = new Map<string, Pix>();
/** Every creature sheet has 3 frames: 0 up-stroke, 1 down-stroke, 2 neutral glide. */
export const FISH_FRAMES = 3;
/** Sprite for a creature frame; the koi's `variant` picks its growth stage (carp when omitted). */
export function creaturePix(kind: CreatureKind, frame: number, variant?: KoiStage): Pix {
  const f = ((Math.round(frame) % FISH_FRAMES) + FISH_FRAMES) % FISH_FRAMES;
  const stage = kind === 'koi' ? variant ?? 'carp' : null;
  const key = stage ? `${kind}:${stage}:${f}` : `${kind}:${f}`;
  let hit = fishCache.get(key);
  if (!hit) { hit = stage ? buildKoi(stage, f) : fishBuilders[kind](f); fishCache.set(key, hit); }
  return hit;
}
export function fishPix(kind: FishKind, frame: number, variant?: KoiStage): Pix { return creaturePix(kind, frame, variant); }
const seahorseCache: Pix[] = [buildSeahorse(0), buildSeahorse(1)];
export function seahorsePix(frame: number): Pix { return seahorseCache[frame & 1]!; }

/* ------------------------------------------------------------------ *
 * Canvas sprite cache
 * ------------------------------------------------------------------ */
const canvasCache = new Map<string, HTMLCanvasElement>();
function pixCanvas(key: string, make: () => Pix): HTMLCanvasElement {
  let hit = canvasCache.get(key);
  if (hit) return hit;
  const pix = make();
  const c = document.createElement('canvas'); c.width = pix.w; c.height = pix.h;
  const cx = c.getContext('2d')!; const image = cx.createImageData(pix.w, pix.h);
  image.data.set(pix.data); cx.putImageData(image, 0, 0);
  canvasCache.set(key, c); return c;
}
function spriteCanvas(kind: CreatureKind | 'seahorse', frame: number, variant?: KoiStage): HTMLCanvasElement {
  const f = kind === 'seahorse' ? frame & 1 : ((Math.round(frame) % FISH_FRAMES) + FISH_FRAMES) % FISH_FRAMES;
  const stage = kind === 'koi' ? variant ?? 'carp' : null;
  return pixCanvas(stage ? `sprite:${kind}:${stage}:${f}` : `sprite:${kind}:${f}`, () => (kind === 'seahorse' ? seahorsePix(f) : creaturePix(kind, f, variant)));
}

/** Runtime sprites registered by the species layer (evolved built-ins and custom PNG frames). */
const runtimeSprites = new Map<string, HTMLCanvasElement[]>();
export function registerRuntimeSprite(key: string, frames: HTMLCanvasElement[]): void {
  if (frames.length) runtimeSprites.set(key, frames);
}
export function clearRuntimeSprites(prefix?: string): void {
  if (!prefix) { runtimeSprites.clear(); return; }
  for (const key of runtimeSprites.keys()) if (key.startsWith(prefix)) runtimeSprites.delete(key);
}
export function hasRuntimeSprite(key: string): boolean { return runtimeSprites.has(key); }

/** Draw one creature frame centred at logical (cx, cy). `facing` false mirrors it. */
export function drawFish(ctx: CanvasRenderingContext2D, kind: CreatureKind, cx: number, cy: number, facing: boolean, frame: number, variant?: KoiStage, spriteKey?: string | null): void {
  const runtime = spriteKey ? runtimeSprites.get(spriteKey) : undefined;
  const sprite = runtime?.[((Math.round(frame) % runtime.length) + runtime.length) % runtime.length] ?? spriteCanvas(kind, frame, variant);
  const x = Math.round(cx - sprite.width / 2), y = Math.round(cy - sprite.height / 2);
  if (facing) ctx.drawImage(sprite, x, y);
  else { ctx.save(); ctx.translate(x + sprite.width, y); ctx.scale(-1, 1); ctx.drawImage(sprite, 0, 0); ctx.restore(); }
}

/* ------------------------------------------------------------------ *
 * Reef island (static part, 320×280 logical)
 * ------------------------------------------------------------------ */
const SAND_L = '#fbeac3', SAND = '#f5d9a5', SAND_M = '#e9c287', SAND_D = '#d3a06c', SAND_DD = '#b07c56';
const BLUE_HI = '#b9d2ef', BLUE_L = '#93b3dd', BLUE = '#7193c5', BLUE_M = '#5676aa', BLUE_D = '#3f5c8b', BLUE_DD = '#2c4168';
const BROWN_HI = '#dcb99b', BROWN_L = '#c9a184', BROWN = '#ad7f66', BROWN_M = '#91634f', BROWN_D = '#734c3f', BROWN_DD = '#523630';
const PINK_HI = '#f9c3c6', PINK_L = '#f0a1ab', PINK = '#e17f93', PINK_D = '#ba5a76';
const PURPLE_HI = '#efd9f6', PURPLE_L = '#d6b4e6', PURPLE = '#b48fd2', PURPLE_D = '#8c67b0', PURPLE_DD = '#66478c';
const GREEN_HI = '#c3e68c', GREEN_L = '#9bd46c', GREEN = '#6fb457', GREEN_D = '#468a4e';

/** Small deterministic "random" scatter helper. */
function scatter(seed: number, n: number, loop: (i: number, x: number, y: number) => void, x0: number, x1: number, y0: number, y1: number): void {
  let s = seed >>> 0;
  for (let i = 0; i < n; i++) {
    s = (s * 1664525 + 1013904223) >>> 0; const x = x0 + (s % (x1 - x0));
    s = (s * 1664525 + 1013904223) >>> 0; const y = y0 + (s % (y1 - y0));
    loop(i, x, y);
  }
}

function drawSand(p: Pix): void {
  // silhouette + stepped dither bands: dark rim → mid → base → light
  ellipse(p, 160, 251, 139, 23, SAND_DD);
  ellipse(p, 160, 250, 138, 21, SAND_D, undefined, 0);
  ellipse(p, 160, 248, 136, 21, SAND_M, undefined, 1);
  ellipse(p, 159, 246, 134, 19, SAND_M);
  ellipse(p, 159, 244, 133, 19, SAND, undefined, 0);
  ellipse(p, 157, 241, 128, 16, SAND);
  ellipse(p, 157, 239, 126, 14, SAND_L, undefined, 1);
  ellipse(p, 154, 236, 108, 10, SAND_L);
  ellipse(p, 148, 233, 78, 6, '#fdf1d3');
  // a small sandy tongue on the left & right for an organic silhouette
  ellipse(p, 56, 244, 38, 13, SAND);
  ellipse(p, 54, 241, 35, 10, SAND_L);
  ellipse(p, 262, 246, 36, 11, SAND);
  ellipse(p, 260, 244, 33, 8, SAND_L);
  // speckles
  scatter(7, 46, (i, x, y) => { if (!pxOpaque(p, x, y)) return; const y0 = 232 + (i % 3) * 8; put(p, x, Math.max(y0, Math.min(268, y)), i % 4 === 0 ? SAND_L : i % 4 === 1 ? SAND_M : i % 4 === 2 ? SAND_D : '#f7e2b6'); }, 40, 282, 228, 270);
}

function drawBrownRock(p: Pix): void {
  // rock ridge with a warm archway, sitting behind the blue stack
  const rock = makePix(LOGICAL_W, LOGICAL_H);
  poly(rock, [[96, 228], [102, 208], [118, 193], [138, 183], [160, 177], [192, 177], [212, 183], [226, 195], [233, 210], [236, 228], [214, 232], [140, 232]], BROWN_M);
  ellipse(rock, 166, 191, 52, 12, BROWN_L);
  ellipse(rock, 160, 184, 36, 6, BROWN_HI);
  ellipse(rock, 160, 185, 22, 3, '#ecd2b8');
  ellipse(rock, 214, 212, 18, 14, BROWN_D);
  // strata lines and cracks
  rect(rock, 118, 204, 34, 2, BROWN_D); rect(rock, 196, 199, 30, 2, BROWN_M);
  rect(rock, 150, 188, 24, 1, BROWN);
  put(rock, 134, 198, BROWN_D); put(rock, 133, 199, BROWN_D); put(rock, 206, 192, BROWN_D);
  // arch opening: rim + dark cave, open toward the sand
  ellipse(rock, 164, 222, 15, 16, BROWN_L);
  ellipse(rock, 164, 223, 13, 14, BROWN_HI);
  ellipse(rock, 164, 226, 10, 14, BROWN_DD);
  rect(rock, 153, 228, 22, 2, '#3a2824');
  rect(rock, 150, 234, 28, 8, SAND_M);
  ellipse(rock, 164, 236, 12, 5, SAND);
  rect(rock, 157, 238, 14, 2, SAND_L);
  outline(rock, '#4f342d');
  blit(p, rock);
}

function rockBlock(p: Pix, pts: readonly Point[], topY: number, topH: number, lightX: number, lightW: number): void {
  const g = makePix(LOGICAL_W, LOGICAL_H);
  poly(g, pts, BLUE);
  const xs = pts.map(pt => pt[0]); const x0 = Math.min(...xs), x1 = Math.max(...xs);
  const baseY = Math.max(...pts.map(pt => pt[1]));
  // all shading is clipped to the block silhouette already in `g`
  for (let y = topY; y < topY + topH; y++) {
    const row = y === topY ? '#fbeed2' : y === topY + topH - 1 ? '#d9bd93' : '#f3ddb4';
    rect(g, x0, y, x1 - x0 + 1, 1, row, g);
  }
  // lit left column, shaded right flank and base
  rect(g, lightX, topY + topH, lightW, baseY - topY - topH, BLUE_L, g);
  rect(g, x1 - 9, topY + topH, 9, baseY - topY - topH, BLUE_M, g);
  rect(g, x1 - 4, topY + topH, 4, baseY - topY - topH, BLUE_D, g);
  rect(g, x0, baseY - 6, x1 - x0 + 1, 6, BLUE_M, g);
  rect(g, x0, baseY - 2, x1 - x0 + 1, 2, BLUE_D, g);
  // subtle chip highlights along the lit edge
  put(g, lightX, topY + topH, BLUE_HI); put(g, lightX + 1, topY + topH + 1, BLUE_HI); put(g, lightX + 2, topY + topH + 2, BLUE_HI);
  put(g, x0 + 4, topY + topH + 3, BLUE_HI);
  outline(g, BLUE_DD);
  blit(p, g);
}

function drawBlueRock(p: Pix): void {
  // back tall pillar
  rockBlock(p, [[66, 226], [68, 176], [74, 163], [104, 160], [112, 170], [114, 226]], 160, 8, 70, 7);
  // low front slab
  rockBlock(p, [[38, 249], [40, 216], [54, 203], [96, 206], [106, 217], [108, 249], [92, 253], [52, 252]], 203, 9, 45, 9);
  // side step between them
  rockBlock(p, [[92, 235], [98, 214], [118, 212], [132, 220], [132, 236], [112, 241]], 212, 7, 100, 7);
  // cracks
  for (const [x, y] of [[80, 178], [81, 179], [82, 180], [83, 181], [62, 220], [63, 221], [64, 222], [102, 228], [103, 229]] as Point[]) put(p, x, y, BLUE_D);
  // dark seams between stacks
  rect(p, 66, 212, 2, 12, BLUE_DD); rect(p, 92, 236, 2, 10, BLUE_DD);
}

function branchCoral(p: Pix, ox: number, oy: number, s: number, hue: 'pink' | 'pale'): void {
  const c = hue === 'pink' ? { hi: PINK_HI, l: PINK_L, b: PINK, d: PINK_D, o: '#8e425c' } : { hi: '#ffe1de', l: '#f8c2c4', b: '#eb9dab', d: '#c5728c', o: '#8d4b62' };
  const g = makePix(LOGICAL_W, LOGICAL_H);
  const seg = (x0: number, y0: number, x1: number, y1: number, color: string, thick: number): void => {
    line(g, ox + x0 * s, oy + y0 * s, ox + x1 * s, oy + y1 * s, color, Math.max(1, Math.round(thick * s)));
  };
  // trunk & branches (thick lines)
  seg(0, 0, 0, -26, c.b, 5);
  seg(0, -9, -13, -20, c.b, 4); seg(-13, -20, -17, -32, c.b, 4);
  seg(0, -13, 12, -24, c.b, 4); seg(12, -24, 15, -37, c.b, 4);
  seg(0, -25, -3, -38, c.b, 4);
  seg(12, -24, 21, -27, c.b, 3); seg(-13, -20, -21, -23, c.b, 3);
  // highlights on upper-left edges
  seg(-1, -4, -1, -24, c.l, 1);
  seg(-14, -21, -17, -30, c.l, 1);
  seg(11, -25, 14, -35, c.l, 1);
  seg(0, -28, -2, -36, c.l, 1);
  for (const [x, y] of [[-3, -38], [15, -37], [-17, -32], [-21, -23], [21, -27], [0, -26]] as Point[]) { rect(g, Math.round(ox + x * s) - 1, Math.round(oy + y * s) - 1, 2, 2, c.hi); }
  outline(g, c.o);
  blit(p, g);
}

function drawPinkCorals(p: Pix): void {
  // small sprigs behind the blue pillar
  branchCoral(p, 60, 190, .55, 'pale');
  branchCoral(p, 188, 202, .62, 'pale');
  // main coral on the right
  branchCoral(p, 247, 234, 1.05, 'pink');
  branchCoral(p, 272, 236, .55, 'pink');
}

function drawPurpleTubes(p: Pix): void {
  const g = makePix(LOGICAL_W, LOGICAL_H);
  const tubes: readonly [number, number, number][] = [[96, 238, 20], [105, 242, 26], [114, 240, 17], [121, 244, 13]];
  for (const [x, baseY, h] of tubes) {
    rect(g, x, baseY - h, 7, h, PURPLE);
    rect(g, x, baseY - h, 2, h, PURPLE_L);
    rect(g, x + 5, baseY - h, 2, h, PURPLE_D);
    rect(g, x, baseY - h, 7, 2, PURPLE_HI);
    rect(g, x + 1, baseY - h, 5, 2, PURPLE_DD);
    rect(g, x + 2, baseY - h, 2, 1, PURPLE_D);
    rect(g, x + 1, baseY - 2, 5, 2, PURPLE_D);
  }
  ellipse(g, 108, 246, 16, 4, PURPLE_D);
  outline(g, '#4f3672');
  blit(p, g);
}

function drawStarfish(p: Pix): void {
  const cx = 177, cy = 255, outer = 8, inner = 3.4;
  const pts: Point[] = [];
  for (let i = 0; i < 10; i++) { const r = i % 2 === 0 ? outer : inner; const a = -Math.PI / 2 + i * Math.PI / 5; pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r * .92]); }
  const g = makePix(LOGICAL_W, LOGICAL_H);
  poly(g, pts, '#e79488');
  line(g, cx - 1, cy - 4, cx - 1, cy - 6, '#f6b7a4', 1); line(g, cx - 4, cy + 1, cx - 6, cy + 2, '#f6b7a4', 1);
  rect(g, cx - 1, cy, 2, 2, '#f6b7a4'); put(g, cx + 3, cy + 1, '#c9736d'); put(g, cx - 1, cy + 4, '#c9736d'); put(g, cx + 1, cy - 3, '#c9736d');
  outline(g, '#9c5457');
  blit(p, g);
}

function drawStones(p: Pix): void {
  const stones: readonly [number, number, number, number, string, string][] = [
    [50, 256, 11, 5, BLUE, BLUE_L], [63, 260, 7, 3, BLUE_M, BLUE], [232, 261, 9, 4, BLUE_M, BLUE_L],
    [128, 261, 7, 3, BLUE, BLUE_L], [282, 248, 6, 3, BLUE_M, BLUE_L], [150, 265, 5, 2, BLUE, BLUE_L],
  ];
  const g = makePix(LOGICAL_W, LOGICAL_H);
  for (const [x, y, rx, ry, body, light] of stones) {
    ellipse(g, x, y, rx, ry, body); ellipse(g, x - rx * .2, y - ry * .4, rx * .6, ry * .45, light);
    ellipse(g, x + rx * .2, y + ry * .45, rx * .75, ry * .45, BLUE_D);
  }
  outline(g, '#243654');
  blit(p, g);
}

function drawShellBits(p: Pix): void {
  const bits: readonly [number, number][] = [[86, 258], [118, 250], [146, 249], [204, 248], [214, 262], [268, 252], [74, 246], [196, 262]];
  for (const [x, y] of bits) { put(p, x, y, '#fff3d6'); put(p, x + 1, y, '#f6c9c0'); put(p, x, y + 1, '#e0b38a'); }
}

function buildReefPix(): Pix {
  const p = makePix(LOGICAL_W, LOGICAL_H);
  drawSand(p);
  drawBrownRock(p);
  drawBlueRock(p);
  drawPinkCorals(p);
  drawPurpleTubes(p);
  drawStones(p);
  drawStarfish(p);
  drawShellBits(p);
  return p;
}
export function reefPix(): Pix { return buildReefPix(); }
export function clamPix(frame: number, storage: StorageStage = 'healthy'): Pix { return buildClam(frame & 1, storage); }
/** Clam pose for an explicit openness: 0 closed, 0.5 half, 1 open. Exposed for sprite tests. */
export function clamPixForOpen(open: number, storage: StorageStage = 'healthy'): Pix { return buildClam(open, storage); }

/* ------------------------------------------------------------------ *
 * Clam (animated) & seahorse sprites
 * ------------------------------------------------------------------ */
function storageGloss(stage: StorageStage): number {
  return stage === 'critical' ? 0.25 : stage === 'low' ? 0.4 : stage === 'tight' ? 0.6 : 1;
}

function buildClam(open: number, storage: StorageStage = 'healthy'): Pix {
  const p = makePix(64, 48);
  const gloss = storageGloss(storage);
  // coordinates local; placed at logical (210, 220)
  const cx = 32, baseY = 36;
  // lower bowl with a dark under-shadow and pale rim
  ellipse(p, cx, baseY + 3, 24, 6, PURPLE_DD);
  ellipse(p, cx, baseY + 1, 24, 7, PURPLE_D);
  ellipse(p, cx, baseY, 23, 7, '#c698cf');
  ellipse(p, cx, baseY - 1, 21, 5, '#e3bfe6');
  // scalloped rim
  for (let i = 0; i <= 6; i++) { const x = cx - 21 + i * 7; ellipse(p, x, baseY - 5, 4.2, 2.8, i % 2 === 0 ? '#e7c6ea' : '#f5e2f4'); put(p, Math.round(x) - 1, baseY - 7, '#fff6fd'); }
  // dark mouth interior so the pearl pops
  ellipse(p, cx, baseY - 5, 18, 5, '#8a5fa6');
  ellipse(p, cx, baseY - 4, 15, 4, '#684687');
  // Upper lid: closed / half / open lift it by 0 / 1 / 2 px. Rounding the raw 0.5 offset used to
  // collapse "half-closed" onto the closed sprite, so the three states are mapped explicitly.
  const lift = open >= 0.75 ? 2 : open >= 0.25 ? 1 : 0;
  const lidY = baseY - 9 - lift;
  ellipse(p, cx, lidY, 23, 8.4, '#d8b0e0');
  ellipse(p, cx, lidY - 1, 21.5, 6.6, '#f0d8f1');
  ellipse(p, cx, lidY - 2, 16, 4.4, '#faf0fa');
  for (let i = -3; i <= 3; i++) {
    const ex = cx + i * 6.2, ey = lidY - 7 + Math.abs(i) * 1.1;
    line(p, cx + i * 2.2, lidY - 2, ex, ey, i % 2 === 0 ? '#d3a8dc' : '#e3c0e8', 1);
    rect(p, Math.round(ex) - 1, Math.round(ey) - 1, 2, 2, i % 2 === 0 ? '#fff8fe' : '#f4e2f6');
  }
  // pearl: warm rim, cream body, specular block that dims with reef storage
  ellipse(p, cx, baseY - 11, 6.2, 6.2, '#b9946a');
  ellipse(p, cx, baseY - 11.4, 5.4, 5.4, gloss >= 0.55 ? '#f3e0b6' : gloss >= 0.35 ? '#d9c8a5' : '#b5a589');
  ellipse(p, cx - .5, baseY - 12.2, 4.2, 4.0, gloss >= 0.55 ? '#fffaf0' : gloss >= 0.35 ? '#e6d8bb' : '#c4b497');
  if (gloss >= 0.5) rect(p, cx - 3, baseY - 16, 2, 2, gloss >= 0.8 ? '#ffffff' : '#e9e1d0');
  else put(p, cx - 3, baseY - 16, gloss >= 0.35 ? '#c9bda6' : '#978b78');
  put(p, cx + 2, baseY - 8, gloss >= 0.5 ? '#e6cf9f' : '#a8977a');
  outline(p, '#57407a');
  return p;
}

const clamPixCache = new Map<string, Pix>();
function clamFrame(open: number, storage: StorageStage): Pix {
  const key = `${storage}:${open}`;
  let pix = clamPixCache.get(key);
  if (!pix) { pix = buildClam(open, storage); clamPixCache.set(key, pix); }
  return pix;
}

/* ------------------------------------------------------------------ *
 * Magic conch — original 20×16 golden shell, two slow breathing frames
 * ------------------------------------------------------------------ */
/** Mouth pixel inside the 20×16 sprite, where a restrained gold glint appears. */
export const CONCH_MOUTH = { x: 15, y: 9 } as const;

function buildConch(open: number): Pix {
  const p = makePix(20, 16);
  const ink = '#5b3a22', deep = '#a86b2f', shade = '#d2923f', body = '#e9b457', hi = '#f6d080', pale = '#ffe7ad';
  const lip = open ? '#f2c36c' : '#e2a851';
  // contact shadow on the sand, stepped rather than blurred
  rect(p, 3, 13, 14, 1, '#c99968');
  rect(p, 5, 14, 10, 1, '#d8ab79');
  // spiral shell: a pointed left tip widening into a rounded golden whorl
  ellipse(p, 10, 9, 8, 6, ink);
  ellipse(p, 10, 8.6, 7.2, 5.3, body);
  ellipse(p, 8.8, 7.2, 5.2, 3.4, hi);
  ellipse(p, 7.5, 6.5, 2.8, 1.6, pale);
  // shaded underside and spiral ridges, matching the reef's hard pixel language
  for (let x = 4; x <= 12; x++) {
    put(p, x, 12 + (x > 7 ? 1 : 0), shade);
    put(p, x, 13 + (x > 7 ? 1 : 0), deep);
  }
  for (const [x0, y0, x1, y1] of [[5, 6, 6, 11], [8, 4, 9, 12], [11, 4, 12, 12]] as const) {
    line(p, x0, y0, x1, y1, deep, 1);
    put(p, x0 - 1, y0 + 1, hi);
  }
  // pointed spire on the left
  line(p, 2, 10, 5, 7, ink, 2);
  line(p, 2, 10, 5, 9, shade, 1);
  put(p, 1, 10, ink);
  // aperture on the right: dark hollow framed by a thick pale lip
  const top = open ? 6 : 7, bottom = open ? 12 : 11;
  rect(p, 14, top, 4, bottom - top + 1, ink);
  rect(p, 15, top + 1, 2, bottom - top - 1, '#6b3c24');
  rect(p, 14, top, 1, bottom - top + 1, lip);
  rect(p, 17, top, 1, bottom - top + 1, pale);
  put(p, 16, top, pale); put(p, 16, bottom, shade);
  put(p, 18, top + 1, ink); put(p, 18, bottom - 1, ink);
  outline(p, ink);
  return p;
}

const conchPixCache = [buildConch(0), buildConch(1)];
export function conchPix(frame: number): Pix { return conchPixCache[frame & 1]!; }

export interface ConchPaintOptions {
  /** 0 = closed, 1 = gently open. Reduced motion holds a single frame. */
  frame?: number;
  /** `off` = unconfigured, `blink` = configured connection, `steady` = answering. */
  glow?: 'off' | 'blink' | 'steady';
  /** Only used when glow is `blink`; true for the brief lit beat. */
  lit?: boolean;
  /** Top-left sprite origin. Defaults to the classic reef placement. */
  x?: number;
  y?: number;
}

/** Paint the conch on the foreground sand, after the reef and moving plants. */
export function paintConch(ctx: CanvasRenderingContext2D, opts: ConchPaintOptions = {}): void {
  const frame = opts.frame ?? 0;
  const glow = opts.glow ?? 'off';
  const originX = opts.x ?? CONCH.sprite.x, originY = opts.y ?? CONCH.sprite.y;
  drawSprite(ctx, pixCanvas(`conch:${frame}`, () => conchPix(frame)), originX, originY);
  if (glow === 'off') return;
  const x = originX + CONCH_MOUTH.x, y = originY + CONCH_MOUTH.y;
  if (glow === 'steady') {
    ctx.fillStyle = '#fff2c4';
    ctx.fillRect(x, y, 2, 2);
  } else if (opts.lit) {
    ctx.fillStyle = '#ffe6ab';
    ctx.fillRect(x, y, 1, 1);
  }
}

/* ------------------------------------------------------------------ *
 * Reef compositing to canvas
 * ------------------------------------------------------------------ */
function drawSprite(ctx: CanvasRenderingContext2D, sprite: HTMLCanvasElement, x: number, y: number): void {
  ctx.drawImage(sprite, Math.round(x), Math.round(y));
}

/** Soft stepped contact shadow under the floating diorama. */
function paintIslandShadow(ctx: CanvasRenderingContext2D): void {
  const layers: readonly [number, number, number][] = [[58, 32, 0.07], [48, 24, 0.09], [36, 16, 0.1]];
  for (const [rx, ry, alpha] of layers) {
    ctx.fillStyle = `rgba(26,32,54,${alpha})`;
    for (let y = -ry; y < ry; y += 2) {
      const span = rx * Math.sqrt(Math.max(0, 1 - ((y + 1) / ry) ** 2));
      ctx.fillRect(Math.round(160 - span), 263 + y, Math.round(span * 2), 2);
    }
  }
}

const reefCanvasKey = 'reef';
function reefCanvas(): HTMLCanvasElement { return pixCanvas(reefCanvasKey, buildReefPix); }

/** Static reef, shadow and sand. Drawn before fish. */
export function paintReefBase(ctx: CanvasRenderingContext2D): void {
  // faint pixel shadow strip hugging the lower edge of the island
  for (let y = 262; y < 276; y += 2) {
    const dx = 134 * Math.sqrt(Math.max(0, 1 - ((y - 266) / 15) ** 2));
    ctx.fillStyle = 'rgba(26,30,52,.10)';
    ctx.fillRect(Math.round(160 - dx), y, Math.round(dx * 2), 2);
  }
  paintIslandShadow(ctx);
  drawSprite(ctx, reefCanvas(), 0, 0);
}

/* ------------------------------------------------------------------ *
 * Water overlays: surface glints, flow lines, memory haze, warmth
 * ------------------------------------------------------------------ */
export interface SurfacePop { x: number; y: number; age: number; life: number; size: number; seed: number; }
export interface WaterPaintOptions {
  reduced?: boolean;
  night?: number;
  /** Surface pop rings produced when heat bubbles reach WATER_SURFACE_Y. */
  pops?: readonly SurfacePop[];
}

/** Fixed sand pixels for the reef-storage glints (logical coordinates). */
const SAND_GLINTS: readonly (readonly [number, number, number])[] = [
  [34, 240, 0.3], [85, 252, 3.1], [151, 254, 0.9], [281, 243, 1.2], [106, 245, 4.4],
  [58, 248, 1.7], [124, 252, 5.6], [178, 253, 2.5], [190, 255, 3.8],
  [268, 252, 5.0], [296, 250, 2.9], [304, 238, 4.7],
];
/** Surface refraction dashes: x base, row offset, phase. */
const SURFACE_GLINTS: readonly (readonly [number, number, number])[] = [
  [18, 0, .2], [46, 5, 1.1], [74, 2, 2.4], [101, 8, 3.3], [128, 1, 4.1],
  [154, 6, 5.2], [181, 3, .8], [207, 9, 1.9], [234, 0, 2.8], [260, 5, 3.9],
  [286, 2, 4.9], [30, 11, 5.8], [112, 13, .5], [196, 12, 1.5], [272, 11, 2.1], [64, 15, 3.6],
];

function fogBandCount(stage: HabitatState['pressure']['stage']): number {
  return stage === 'critical' ? 4 : stage === 'tight' ? 2 : 0;
}

/** Memory haze: low-alpha 2px dashes that only tint already-painted pixels. */
function paintFogBands(ctx: CanvasRenderingContext2D, t: number, pressure: HabitatState['pressure'], first: number, count: number, reduced: boolean): void {
  if (count <= 0) return;
  const alpha = pressure.stage === 'critical' ? 0.032 : 0.026;
  ctx.save();
  ctx.globalCompositeOperation = 'source-atop';
  for (let offset = 0; offset < count; offset++) {
    const band = first + offset;
    const y = 92 + band * 38 + Math.round(Math.sin(t * .21 + band * 1.4) * 4);
    const speed = (3 + band) * (reduced ? .4 : 1);
    const shift = (t * speed) % 10;
    ctx.fillStyle = `rgba(196,218,201,${alpha})`;
    for (let x = -12 + shift; x < LOGICAL_W + 12; x += 10) {
      ctx.fillRect(Math.round(x), y, band % 2 === 0 ? 5 : 4, 2);
      if (band % 3 === 0) ctx.fillRect(Math.round(x) + 6, y + 2, 3, 1);
    }
  }
  ctx.restore();
}

/**
 * Water behind the residents: surface refraction, CPU current lines, the rear
 * memory haze, heat vent hints and sand glints. Draw after paintReefBase().
 */
export function paintWaterBack(ctx: CanvasRenderingContext2D, t: number, habitat: HabitatState, opts: WaterPaintOptions = {}): void {
  const reduced = opts.reduced ?? false;
  const night = Math.max(0, Math.min(1, opts.night ?? 0));
  const { flow, pressure, heat, tide, storage } = habitat;
  const qt8 = Math.floor(t * 8) / 8;
  const qt12 = Math.floor(t * 12) / 12;

  // ---- Surface refraction: short horizontal dashes below the HUD line.
  // Low tide drops the band by up to 16 px; charging recovers it as tide.level eases back.
  const tideDrop = Math.round(Math.max(0, Math.min(1, tide.level)) * 16);
  const tideGlintFactor = Math.max(.35, 1 - tide.level * .55);
  const heatFast = heat.stage === 'boiling' ? 1.9 : heat.stage === 'hot' ? 1.55 : heat.stage === 'warm' ? 1.25 : 1;
  const flowFast = flow.stage === 'surge' ? 1.55 : flow.stage === 'busy' ? 1.25 : 1;
  const surfaceSpeed = (reduced ? .4 : 1) * heatFast * flowFast;
  const surfaceCount = Math.max(4, Math.round(SURFACE_GLINTS.length * tideGlintFactor * (pressure.stage === 'critical' ? .75 : 1)));
  for (let i = 0; i < surfaceCount; i++) {
    const [baseX, row, phase] = SURFACE_GLINTS[i % SURFACE_GLINTS.length]!;
    const drift = (phase * 43 + qt8 * surfaceSpeed * 11) % 72;
    const x = Math.round(12 + ((baseX + drift) % 286));
    const y = Math.round(WATER_SURFACE_Y + 6 + row + tideDrop + Math.sin(qt8 * .8 + phase) * 1.2);
    if (y > 108 || x < 8 || x > 312) continue;
    const len = heat.stage === 'boiling' ? (i % 4 === 0 ? 2 : 1)
      : heat.stage === 'hot' ? (i % 3 === 0 ? 2 : 1)
      : (i % 4 === 0 ? 3 : 2);
    const alpha = Math.min(.42, (.09 + flow.level * .06) * (1 - night * .22) * (1 - pressure.level * .2));
    ctx.fillStyle = `rgba(205,240,244,${alpha})`;
    ctx.fillRect(x, y, len, 1);
  }

  // ---- CPU current: 1–3px bright short dashes drifting right, quantised to 12 fps.
  if (flow.stage === 'busy' || flow.stage === 'surge') {
    let count = flow.stage === 'surge' ? Math.round(10 + flow.level * 6) : Math.round(4 + flow.level * 4);
    count = Math.max(1, Math.round(count * Math.max(.45, 1 - tide.level * .55)));
    if (reduced) count = Math.max(2, Math.ceil(count / 2));
    const speed = (flow.stage === 'surge' ? 34 + flow.level * 22 : 18 + flow.level * 10) * (reduced ? .4 : 1);
    for (let i = 0; i < count; i++) {
      const y = 66 + ((i * 29 + 7) % 124);
      const x = Math.round(((i * 67 + qt12 * speed) % 340) - 14);
      if (x < 8 || x > 309) continue;
      const len = flow.stage === 'surge' ? 1 + (i % 3) : 1 + (i % 2);
      const alpha = (flow.stage === 'surge' ? .18 : .12) * (1 - night * .3);
      ctx.fillStyle = `rgba(206,240,244,${alpha})`;
      ctx.fillRect(x, y, len, 1);
      if (flow.stage === 'surge' && i % 4 === 0) {
        ctx.fillStyle = `rgba(232,250,250,${alpha * .9})`;
        ctx.fillRect(x, y - 1, 1, 1);
      }
    }
  }

  // ---- Rear memory haze (the front half is drawn after the residents).
  const bands = fogBandCount(pressure.stage);
  paintFogBands(ctx, t, pressure, 0, Math.ceil(bands / 2), reduced);

  // ---- Reef storage: 12 → 5 → 2 → 0 fixed sand glints; they fade back in as storage.level eases down.
  const glintCount = Math.round(SAND_GLINTS.length * (1 - Math.max(0, Math.min(1, storage.level))));
  for (let i = 0; i < glintCount; i++) {
    const [x, y, phase] = SAND_GLINTS[i]!;
    const pulse = Math.sin(t * 1.35 + phase) * .5 + .5;
    const alpha = (.22 + pulse * .52) * (1 - night * .12);
    ctx.fillStyle = `rgba(255,226,150,${alpha})`;
    ctx.fillRect(x, y, 1, 1);
    if (pulse > .62) ctx.fillRect(x + 1, y, 1, 1);
  }
}

/**
 * Water in front of the residents: warm source-atop tint, front memory haze,
 * steam, surface refraction near boiling and bubble burst rings. Drawn after
 * the night overlay and before weather particles.
 */
export function paintWaterFront(ctx: CanvasRenderingContext2D, t: number, habitat: HabitatState, opts: WaterPaintOptions = {}): void {
  const reduced = opts.reduced ?? false;
  const night = Math.max(0, Math.min(1, opts.night ?? 0));
  const qt8 = Math.floor(t * 8) / 8;
  const { pressure, heat } = habitat;
  const level = Math.max(0, Math.min(1, heat.level));

  // ---- Low tide dims the water slightly without painting an opaque wash; source-atop keeps empty pixels transparent.
  if (habitat.tide.level > .002) {
    ctx.save();
    ctx.globalCompositeOperation = 'source-atop';
    ctx.fillStyle = `rgba(8,20,34,${Math.min(.12, habitat.tide.level * .12)})`;
    ctx.fillRect(0, 0, LOGICAL_W, LOGICAL_H);
    ctx.restore();
  }

  // ---- Warm tint: only affects already-drawn pixels, so empty desktop pixels stay transparent.
  if (level > .002) {
    let alpha: number;
    if (level <= 1 / 3) alpha = (level / (1 / 3)) * .03;
    else if (level <= 2 / 3) alpha = .03 + ((level - 1 / 3) / (1 / 3)) * .045;
    else alpha = .075 + ((level - 2 / 3) / (1 / 3)) * .04;
    if (heat.stage === 'boiling') {
      const pulse = reduced ? 0 : .5 + .5 * Math.sin(t * Math.PI * 2);
      alpha += .02 * pulse + (reduced ? .02 : 0);
    }
    alpha = Math.min(.145, alpha);
    ctx.save();
    ctx.globalCompositeOperation = 'source-atop';
    ctx.fillStyle = `rgba(255,138,76,${alpha})`;
    ctx.fillRect(0, 0, LOGICAL_W, LOGICAL_H);
    ctx.restore();
  }

  // ---- Charging tide: 12 mint-gold one-pixel motes drifting up from the lower water; no charge-speed estimate.
  if (habitat.tide.stage === 'charging') {
    const drift = reduced ? .4 : 1;
    for (let i = 0; i < 12; i++) {
      const speed = (6 + ((i * 5) % 7)) * drift;
      const u = ((qt8 * speed / 82 + i * .137) % 1 + 1) % 1;
      const x = Math.round(24 + ((i * 47 + Math.sin(u * 4 + i * 1.3) * 8) % 272 + 272) % 272);
      const y = Math.round(212 - u * 86);
      const flicker = .38 + .38 * (Math.sin(t * 2.1 + i * 1.7) * .5 + .5);
      ctx.fillStyle = i % 2 === 0 ? `rgba(176,240,208,${flicker})` : `rgba(255,226,150,${flicker})`;
      ctx.fillRect(x, y, 1, 1);
      if (u > .55) { ctx.fillStyle = `rgba(255,244,214,${flicker * .55})`; ctx.fillRect(x, y + 1, 1, 1); }
    }
  }

  // ---- Front memory haze over fish and scenery.
  const bands = fogBandCount(pressure.stage);
  paintFogBands(ctx, t, pressure, Math.ceil(bands / 2), Math.floor(bands / 2), reduced);

  // ---- Steam: side columns only, x 24–72 and x 248–296, y 24–62.
  if (heat.stage === 'hot' || heat.stage === 'boiling') {
    if (reduced) {
      // Two static 1px steam hints instead of rising movement.
      ctx.fillStyle = `rgba(255,232,206,${.32 * (night > .5 ? .8 : 1)})`;
      ctx.fillRect(48, 46, 1, 12);
      ctx.fillRect(272, 42, 1, 16);
    } else {
      const wisps = heat.stage === 'boiling' ? 4 : 2;
      for (let i = 0; i < wisps; i++) {
        const side = i % 2;
        const slot = Math.floor(i / 2);
        const zone = side === 0 ? [24, 72] : [248, 296];
        const span = zone[1]! - zone[0]!;
        const cycle = heat.stage === 'boiling' ? 2.4 : 3.6;
        const u = ((t / cycle + i * .27) % 1 + 1) % 1;
        const baseX = zone[0]! + span * (slot === 0 ? .46 : .62) + Math.sin(u * 4.2 + i * 1.7) * 5;
        for (let k = 0; k < 3; k++) {
          const yy = Math.round(60 - u * 32 - k * 3);
          if (yy < 24 || yy > WATER_SURFACE_Y) continue;
          const xx = Math.round(baseX + Math.sin((u + k * .1) * 3.1 + i) * (1 + k * .5));
          const alpha = (1 - u) * (.34 - k * .07) * (night > .5 ? .8 : 1);
          ctx.fillStyle = `rgba(255,227,196,${Math.max(0, alpha)})`;
          ctx.fillRect(xx, yy, 1, 1 + (k === 0 && heat.stage === 'boiling' ? 1 : 0));
        }
      }
    }
  }

  // ---- Surface pop rings + splash pixels from hot bubbles reaching y≈62.
  for (const pop of opts.pops ?? []) {
    const k = Math.max(0, Math.min(1, pop.age / pop.life));
    const fade = 1 - k;
    const radius = 1 + Math.round(pop.size * (.4 + k * 1.3));
    const x = Math.round(pop.x), y = Math.round(pop.y);
    ctx.fillStyle = `rgba(236,248,242,${fade * .72})`;
    if (radius <= 1) {
      ctx.fillRect(x, y, 2, 1);
    } else {
      const rx = radius + 1, ry = Math.max(1, Math.round(radius * .45));
      ctx.fillRect(x - rx, y, 1, 1); ctx.fillRect(x + rx, y, 1, 1);
      ctx.fillRect(x, y - ry, 1, 1); ctx.fillRect(x, y + ry, 1, 1);
      if (radius >= 3) { ctx.fillRect(x - Math.round(rx * .7), y - ry, 1, 1); ctx.fillRect(x + Math.round(rx * .7), y - ry, 1, 1); }
    }
    const drops = 2 + (pop.seed % 3);
    for (let d = 0; d < drops; d++) {
      const dx = ((pop.seed * 7 + d * 13) % 9) - 4;
      const dy = -1 - ((pop.seed + d * 5) % 4) - Math.round(k * 4);
      ctx.fillStyle = `rgba(255,231,204,${fade * .75})`;
      ctx.fillRect(x + dx, y + dy, 1, 1);
    }
  }
}

/* ------------------------------------------------------------------ *
 * Dragon pillars — jade columns with gold bands, standing on the sand
 * ------------------------------------------------------------------ */
const JADE_HI = '#e6f5ee', JADE = '#bfdfd1', JADE_M = '#93c0ae', JADE_D = '#5f9482', JADE_INK = '#23443b';
const BAND = '#ffd15c', BAND_D = '#c98a1e';

function buildPillar(def: PillarDef): Pix {
  const hw = def.halfWidth;
  const w = (hw + 8) * 2, h = def.bottom - def.top + 6;
  const p = makePix(w, h);
  const cx = w / 2;
  const shaftTop = 12, shaftBottom = h - 12;
  // shaft: lit left edge, fluted middle, shaded right flank
  for (let x = cx - hw; x < cx + hw; x++) {
    const k = x - (cx - hw);
    const color = k < 2 ? JADE_HI : k >= hw * 2 - 2 ? JADE_D : k % 3 === 2 ? JADE_M : JADE;
    rect(p, x, shaftTop, 1, shaftBottom - shaftTop, color);
  }
  // gold bands every few spans, overhanging the shaft by a pixel
  for (let y = shaftTop + 20; y < shaftBottom - 12; y += 26) {
    rect(p, cx - hw - 1, y, hw * 2 + 2, 2, BAND);
    rect(p, cx - hw - 1, y + 1, hw * 2 + 2, 1, BAND_D);
  }
  // carved capital: two overhanging slabs, a cloud-scroll notch and a gold collar
  rect(p, cx - hw - 5, 3, hw * 2 + 10, 4, JADE_M);
  rect(p, cx - hw - 5, 3, hw * 2 + 10, 1, JADE_HI);
  rect(p, cx - hw - 5, 6, hw * 2 + 10, 1, JADE_D);
  rect(p, cx - hw - 3, 7, hw * 2 + 6, 3, JADE);
  rect(p, cx - hw - 3, 7, hw * 2 + 6, 1, JADE_HI);
  for (const dx of [-4, 0, 4]) { put(p, cx + dx - 1, 4, JADE_D); put(p, cx + dx, 5, JADE_D); }
  rect(p, cx - hw - 1, 10, hw * 2 + 2, 2, BAND);
  rect(p, cx - hw - 1, 11, hw * 2 + 2, 1, BAND_D);
  // plinth: a step, a gold ring and a wide foot
  rect(p, cx - hw - 3, shaftBottom, hw * 2 + 6, 4, JADE_M);
  rect(p, cx - hw - 3, shaftBottom, hw * 2 + 6, 1, JADE_HI);
  rect(p, cx - hw - 1, shaftBottom + 4, hw * 2 + 2, 2, BAND);
  rect(p, cx - hw - 1, shaftBottom + 5, hw * 2 + 2, 1, BAND_D);
  rect(p, cx - hw - 6, shaftBottom + 6, hw * 2 + 12, 6, JADE_D);
  rect(p, cx - hw - 6, shaftBottom + 6, hw * 2 + 12, 1, JADE_M);
  // a little reef life creeping up the foot
  put(p, cx - hw - 5, shaftBottom + 8, PINK_L); put(p, cx - hw - 4, shaftBottom + 9, PINK); put(p, cx - hw - 6, shaftBottom + 10, PINK_L);
  put(p, cx + hw + 3, shaftBottom + 7, GREEN); put(p, cx + hw + 4, shaftBottom + 8, GREEN_L); put(p, cx + hw + 5, shaftBottom + 9, GREEN_D);
  put(p, cx - 2, shaftBottom + 10, GREEN_D); put(p, cx - 1, shaftBottom + 9, GREEN);
  outline(p, JADE_INK);
  return p;
}

/** The pillars, drawn between the dragon's back layer and its front layer. */
export function paintPillars(ctx: CanvasRenderingContext2D, pillars: readonly PillarDef[] = PILLARS): void {
  for (const pillar of pillars) {
    const sprite = pixCanvas(`pillar:${pillar.id}`, () => buildPillar(pillar));
    drawSprite(ctx, sprite, pillar.x - sprite.width / 2, pillar.top - 3);
  }
}

/** One pillar as a standalone buffer (previews and tests). */
export function pillarPix(def: PillarDef): Pix { return buildPillar(def); }

/* ------------------------------------------------------------------ *
 * Dragon Gate (龙门): a jade-and-gold paifang on a wisp of cloud, at the very top of the tank.
 * ------------------------------------------------------------------ */
/** Top-left corner of the gate sprite on the logical canvas; its columns stand at x 140–144 and 176–180. */
export const GATE_SPRITE = { x: 134, y: 0 } as const;
function buildGate(): Pix {
  const p = makePix(52, 30);
  const roof = '#2f6f6a', roofL = '#4a9a8e', roofD = '#1f4f4b', plaque = '#3a1f14', cloud = '#fff7e6', cloudD = '#cfdde8';
  // roof: a tiled ridge whose eaves curl up at both ends
  for (let x = 2; x <= 49; x++) {
    const curl = x < 7 ? Math.ceil((7 - x) / 2) : x > 44 ? Math.ceil((x - 44) / 2) : 0;
    const top = 3 - Math.min(2, curl);
    rect(p, x, top, 1, 6 - top, roof);
    put(p, x, top, roofL);
    if (x % 3 === 1) put(p, x, top + 1, roofD);
  }
  rect(p, 2, 6, 48, 1, roofD);
  // lintel: a gold band over jade over a dark gold edge
  rect(p, 5, 7, 42, 1, BAND); rect(p, 5, 8, 42, 1, JADE_M); rect(p, 5, 9, 42, 1, BAND_D);
  // plaque with two gold characters
  rect(p, 21, 5, 10, 6, BAND); rect(p, 22, 6, 8, 4, plaque);
  rect(p, 23, 7, 2, 2, BAND); rect(p, 27, 7, 2, 2, BAND);
  // columns with gold bands, on small plinths
  for (const x0 of [6, 42]) {
    for (let k = 0; k < 5; k++) rect(p, x0 + k, 10, 1, 17, k === 0 ? JADE_HI : k === 4 ? JADE_D : k === 2 ? JADE_M : JADE);
    for (const y of [14, 21]) { rect(p, x0 - 1, y, 7, 1, BAND); rect(p, x0 - 1, y + 1, 7, 1, BAND_D); }
    rect(p, x0 - 1, 27, 7, 2, JADE_D); rect(p, x0 - 1, 27, 7, 1, JADE_M);
  }
  // the cloud it floats on
  ellipse(p, 9, 28.4, 7, 1.5, cloud); ellipse(p, 43, 28.4, 7, 1.5, cloud);
  ellipse(p, 26, 29, 9, 1, cloudD);
  outline(p, JADE_INK);
  return p;
}
let gateCache: Pix | null = null;
/** The Dragon Gate as a standalone buffer (previews, tests and the asset pack). */
export function gatePix(): Pix { return gateCache ??= buildGate(); }
export interface GatePaintOptions {
  /** 0..1 how far the gate has come down from above the tank (0 hides it). */
  drop?: number;
  /** 0..1 readiness glow: the plaque and the gold band light up once the koi may leap. */
  lit?: number;
  /** Golden Morsel drop: a warm vertical glint under the gate. */
  golden?: boolean;
}
/** Paint the gate at the top of the tank. Call before the reef so it reads as the farthest layer. */
export function paintDragonGate(ctx: CanvasRenderingContext2D, t: number, opts: GatePaintOptions = {}): void {
  const drop = opts.drop ?? 1; if (drop <= 0) return;
  const y = Math.round(GATE_SPRITE.y - (1 - Math.min(1, drop)) * 30);
  drawSprite(ctx, pixCanvas('gate', gatePix), GATE_SPRITE.x, y);
  if (opts.golden) {
    const pulse = .45 + .25 * (Math.sin(t * 4) * .5 + .5);
    ctx.fillStyle = `rgba(255,226,138,${pulse})`;
    ctx.fillRect(GATE_SPRITE.x + 23, y + 12, 2, 34);
    ctx.fillRect(GATE_SPRITE.x + 21, y + 28, 6, 2);
  }
  if ((opts.lit ?? 0) <= 0) return;
  // Two-step blink with no alpha: the plaque characters and the gold band swap between two golds.
  const on = Math.floor(t * 2.4) % 2 === 0;
  ctx.fillStyle = on ? '#fff4b8' : '#ffd15c';
  ctx.fillRect(GATE_SPRITE.x + 23, y + 7, 2, 2); ctx.fillRect(GATE_SPRITE.x + 27, y + 7, 2, 2);
  ctx.fillRect(GATE_SPRITE.x + 5, y + 7, 16, 1); ctx.fillRect(GATE_SPRITE.x + 31, y + 7, 16, 1);
  if (on) for (const [dx, dy] of [[1, 2], [50, 2], [14, 11], [37, 12], [26, 13]] as Point[]) ctx.fillRect(GATE_SPRITE.x + dx, y + dy, 1, 1);
}

/* ------------------------------------------------------------------ *
 * Pixel fireworks: one palette, stepped dimming instead of alpha.
 * ------------------------------------------------------------------ */
export const FIREWORK_COLORS = ['#ffd966', '#ff5a4a', '#7fe3c4', '#ff9ec4', '#ffffff'] as const;
/** Colour of a firework particle: `color` picks the hue, `k` is the share of life left (1 → 0). */
export function fireworkColor(color: number, k: number): string {
  if (k > .82) return '#ffffff';
  if (k < .28) return '#b5651d';
  return FIREWORK_COLORS[((Math.round(color) % FIREWORK_COLORS.length) + FIREWORK_COLORS.length) % FIREWORK_COLORS.length]!;
}

/** Ambient state the scenery motion reacts to (all optional so old callers keep the calm daytime look). */
export interface ReefMotionOptions {
  tempo?: 'calm' | 'busy' | 'surge';
  /** Derived habitat state; when supplied these replace the legacy tempo energy/Look. */
  flow?: HabitatState['flow'];
  pressure?: HabitatState['pressure'];
  heat?: HabitatState['heat'];
  tide?: HabitatState['tide'];
  storage?: HabitatState['storage'];
  reduced?: boolean;
  /** 0..1 night mix: the water settles down after dark. */
  night?: number;
  /** 0..1 decaying plant disturbance after a tap or a resident slipping into the kelp. */
  rustle?: number;
  /** A resident is tucked in the kelp: blades lean in and close over it. */
  kelpHidden?: boolean;
  /** 0..1 peek pulse of the kelp hider: the blades twitch around it. */
  kelpPeek?: number;
  /** A resident is perched on the pink coral: a couple of tips catch the light. */
  coralPerched?: boolean;
  /** A resident is hidden in the cave mouth. */
  caveHidden?: boolean;
}

/** Seaweed, short grass, clam and seahorse: small stepped pixel motions. */
export function paintReefMotion(ctx: CanvasRenderingContext2D, t: number, opts: ReefMotionOptions = {}): void {
  const tempo = opts.tempo ?? 'calm';
  const reduced = opts.reduced ?? false;
  const night = Math.max(0, Math.min(1, opts.night ?? 0));
  const rustle = Math.max(0, Math.min(1, opts.rustle ?? 0));
  const kelpPeek = Math.max(0, Math.min(1, opts.kelpPeek ?? 0));
  const flowStage = opts.flow?.stage ?? tempo;
  const pressureStage = opts.pressure?.stage ?? 'normal';
  const heatStage = opts.heat?.stage ?? 'normal';
  const tideStage = opts.tide?.stage ?? 'normal';
  const storageStage = opts.storage?.stage ?? 'healthy';
  const pressureLevel = Math.max(0, Math.min(1, opts.pressure?.level ?? 0));
  const flowLevel = Math.max(0, Math.min(1, opts.flow?.level ?? (flowStage === 'surge' ? 1 : flowStage === 'busy' ? 0.6 : 0)));
  // Water energy: a busy machine stirs the tank, night calms it, reduced motion keeps it barely moving.
  const baseEnergy = flowStage === 'surge' ? 1.45 : flowStage === 'busy' ? 1.22 : 1;
  const energy = reduced ? .25 : (opts.flow ? baseEnergy : (tempo === 'surge' ? 1.5 : tempo === 'busy' ? 1.22 : 1)) * (1 - night * .25);
  const amp = energy * (1 + rustle * .9);
  const stepHz = 2.4 + rustle * 2.4;
  const swayT = Math.floor(t * stepHz) / stepHz;

  // --- tall kelp blades on the left, swaying in quantised steps ---
  const blades: readonly [number, number, number, number, number, string, string, string][] = [
    [47, 242, 70, 0.4, 4, '#2f6b48', GREEN_D, GREEN],
    [56, 243, 92, 1.9, 5, GREEN_D, GREEN, GREEN_L],
    [66, 244, 108, 3.1, 5, GREEN, GREEN_L, GREEN_HI],
    [75, 243, 84, 4.4, 4, GREEN_D, GREEN, GREEN_L],
    [83, 242, 66, 5.3, 5, GREEN, GREEN_L, GREEN_HI],
    [92, 243, 54, 2.6, 4, GREEN_D, GREEN, GREEN_L],
  ];
  for (const [bx, by, height, phase, width, dark, mid, light] of blades) {
    // Heat makes the blades droop slightly; high memory pulls them in a little.
    const droop = heatStage === 'boiling' ? 2 : heatStage === 'hot' ? 1 : 0;
    const effectiveHeight = Math.max(12, height - droop);
    for (let y = 0; y < effectiveHeight; y += 2) {
      const k = y / effectiveHeight; // 0 rooted, 1 tip
      let bend = (Math.sin(k * 3.1 + phase + swayT * 1.35) * 6.5 * k + Math.sin(swayT * .85 + phase * 1.7) * 2.4 * k) * amp * (heatStage === 'hot' ? .9 : heatStage === 'boiling' ? .8 : 1);
      if (pressureLevel > 0) bend += (64 - bx) * .075 * pressureLevel * k;
      if (opts.kelpHidden) {
        // blades around the occupant lean toward it and shiver when it peeks out
        const near = Math.max(0, 1 - Math.abs(bx - 64) / 36);
        bend += (64 - bx) * .24 * near * (.55 + .45 * k);
        bend += Math.sin(t * 8.4 + phase) * 1.5 * near * kelpPeek;
      }
      const x = Math.round(bx + bend);
      const yy = by - effectiveHeight + y;
      const w = k > .84 ? 2 : k > .5 ? width - 1 : width;
      ctx.fillStyle = dark; ctx.fillRect(x, yy, w, 2);
      ctx.fillStyle = mid; ctx.fillRect(x, yy, Math.max(1, w - 1), 1);
      if (k > .2) { ctx.fillStyle = light; ctx.fillRect(x, yy, 1, 2); }
      if (y === 0) { ctx.fillStyle = dark; ctx.fillRect(x - 1, yy, w + 1, 2); }
      if (k > .9) { ctx.fillStyle = GREEN_HI; ctx.fillRect(x, yy, 2, 2); }
    }
  }
  // --- short foreground grass tufts between the tubes and the cave, and beside the cave's right foot ---
  const tufts: readonly [number, number, number, number, number][] = [
    [131, 244, 20, 0.7, 2],
    [135, 245, 28, 2.2, 3],
    [139, 244, 18, 3.9, 2],
    [143, 245, 24, 5.1, 2],
    [187, 243, 18, 1.3, 2],
    [191, 244, 24, 3.1, 3],
    [195, 243, 16, 4.7, 2],
  ];
  for (const [bx, by, height, phase, width] of tufts) {
    for (let y = 0; y < height; y += 2) {
      const k = y / height;
      const bend = (Math.sin(k * 2.8 + phase + swayT * 1.5) * 5.2 * k + Math.sin(swayT * .9 + phase * 1.4) * 1.8 * k) * amp;
      const x = Math.round(bx + bend);
      const yy = by - height + y;
      const w = k > .84 ? 1 : k > .5 ? width - 1 : width;
      ctx.fillStyle = GREEN_D; ctx.fillRect(x, yy, w, 2);
      ctx.fillStyle = GREEN; ctx.fillRect(x, yy, Math.max(1, w - 1), 1);
      if (k > .35) { ctx.fillStyle = GREEN_L; ctx.fillRect(x, yy, 1, 2); }
      if (k > .9) { ctx.fillStyle = GREEN_HI; ctx.fillRect(x, yy, 1, 2); }
    }
  }
  // --- a perched resident makes the coral tips catch the light ---
  if (opts.coralPerched) {
    const tw = Math.floor(t * 3) % 3;
    if (pressureStage !== 'critical') {
      ctx.fillStyle = pressureStage === 'tight' ? 'rgba(255,241,214,.55)' : 'rgba(255,241,214,.78)';
      ctx.fillRect(247 + (tw - 1) * 6, 193 - (tw === 1 ? 5 : 2), 1, 1);
    }
    if (pressureStage === 'normal') {
      ctx.fillStyle = 'rgba(255,209,220,.7)';
      ctx.fillRect(259, 206 + (tw === 2 ? 1 : 0), 1, 1);
    }
  }
  // --- seahorse bobbing near the left reeds (flow speeds it, heat/low tide sink it) ---
  const seaFrame = Math.floor(t * (reduced ? 1 : 2.4 + flowLevel * 1.4)) % 2;
  const seaFlow = reduced ? .5 : 1.6 + flowLevel * 1.1;
  const bob = Math.floor(t * seaFlow) % 2;
  const pressSink = pressureStage === 'tight' ? 1 : pressureStage === 'critical' ? 2 : 0;
  const heatSink = heatStage === 'hot' ? 4 : heatStage === 'boiling' ? 8 : 0;
  const tideSink = tideStage === 'low' || tideStage === 'charging' ? 2 : tideStage === 'critical' ? 3 : 0;
  drawSprite(ctx, spriteCanvas('seahorse', seaFrame), 42, 146 + bob + pressSink + heatSink + tideSink);
  // --- clam gently breathing; pressure half-closes it, heat/boiling/night close it ---
  let clamOpen = Math.floor(t * (reduced ? .35 : 1.1 + energy * .18)) % 2;
  if (night > .5 || heatStage === 'boiling') clamOpen = 0;
  else if (heatStage === 'hot') clamOpen = clampOpen(clamOpen * 0.5);
  if (pressureStage === 'tight' || pressureStage === 'critical') clamOpen = clampOpen(Math.min(clamOpen, 0.5));
  const clamPix = clamFrame(clamOpen, storageStage);
  drawSprite(ctx, pixCanvas(`clam:${storageStage}:${clamOpen}`, () => clamPix), 210, 220);
  // Heat vents on the reef foot, drawn over the pillars: 1 warm, 3 hot, 5 boiling, 1–2px dark gold hints.
  for (const index of HEAT_VENT_INDEXES[heatStage]) {
    const vent = HEAT_VENTS[index]!;
    ctx.fillStyle = 'rgba(158,100,44,.82)';
    ctx.fillRect(vent.x - 1, vent.y, 2, 1);
    ctx.fillStyle = 'rgba(243,180,98,.5)';
    ctx.fillRect(vent.x, vent.y - 1, 1, 1);
  }
}

function clampOpen(value: number): number {
  return value >= 0.75 ? 1 : value >= 0.25 ? 0.5 : 0;
}

/* ------------------------------------------------------------------ *
 * Pixel bitmap fonts + clock
 * ------------------------------------------------------------------ */
const FONT_BIG: Record<string, readonly string[]> = {
  '0': ['.###.', '#...#', '#..##', '#.#.#', '##..#', '#...#', '.###.'],
  '1': ['..#..', '.##..', '..#..', '..#..', '..#..', '..#..', '.###.'],
  '2': ['.###.', '#...#', '....#', '...#.', '..#..', '.#...', '#####'],
  '3': ['.###.', '#...#', '....#', '..##.', '....#', '#...#', '.###.'],
  '4': ['...#.', '..##.', '.#.#.', '#..#.', '#####', '...#.', '...#.'],
  '5': ['#####', '#....', '####.', '....#', '....#', '#...#', '.###.'],
  '6': ['..##.', '.#...', '#....', '####.', '#...#', '#...#', '.###.'],
  '7': ['#####', '....#', '...#.', '..#..', '.#...', '.#...', '.#...'],
  '8': ['.###.', '#...#', '#...#', '.###.', '#...#', '#...#', '.###.'],
  '9': ['.###.', '#...#', '#...#', '.####', '....#', '...#.', '.##..'],
  ':': ['..', '##', '##', '..', '..', '##', '##'],
};
const FONT_MINI: Record<string, readonly string[]> = {
  '0': ['###', '#.#', '#.#', '#.#', '###'], '1': ['.#.', '##.', '.#.', '.#.', '###'],
  '2': ['###', '..#', '###', '#..', '###'], '3': ['###', '..#', '###', '..#', '###'],
  '4': ['#.#', '#.#', '###', '..#', '..#'], '5': ['###', '#..', '###', '..#', '###'],
  '6': ['###', '#..', '###', '#.#', '###'], '7': ['###', '..#', '..#', '..#', '..#'],
  '8': ['###', '#.#', '###', '#.#', '###'], '9': ['###', '#.#', '###', '..#', '###'],
  '-': ['...', '...', '###', '...', '...'],
};
/** Fine 7×9 single-stroke digits: at 2× they read as delicate 2px pixels instead of chunky 4px blocks. */
const FONT_FINE: Record<string, readonly string[]> = {
  '0': ['.#####.', '#.....#', '#.....#', '#.....#', '#.....#', '#.....#', '#.....#', '#.....#', '.#####.'],
  '1': ['...#...', '..##...', '.#.#...', '...#...', '...#...', '...#...', '...#...', '...#...', '.#####.'],
  '2': ['.#####.', '#.....#', '......#', '......#', '.....#.', '....#..', '...#...', '..#....', '#######'],
  '3': ['.#####.', '#.....#', '......#', '......#', '..####.', '......#', '......#', '#.....#', '.#####.'],
  '4': ['.....#.', '....##.', '...#.#.', '..#..#.', '.#...#.', '#######', '.....#.', '.....#.', '.....#.'],
  '5': ['#######', '#......', '#......', '######.', '......#', '......#', '......#', '#.....#', '.#####.'],
  '6': ['..####.', '.#.....', '#......', '######.', '#.....#', '#.....#', '#.....#', '#.....#', '.#####.'],
  '7': ['#######', '......#', '.....#.', '....#..', '...#...', '..#....', '..#....', '..#....', '..#....'],
  '8': ['.#####.', '#.....#', '#.....#', '#.....#', '.#####.', '#.....#', '#.....#', '#.....#', '.#####.'],
  '9': ['.#####.', '#.....#', '#.....#', '#.....#', '.######', '......#', '......#', '.....#.', '.###...'],
  ':': ['..', '..', '.#', '.#', '..', '.#', '.#', '..', '..'],
};

function fontWidth(text: string, font: Record<string, readonly string[]>, scale: number, gap: number): number {
  let w = 0; for (const ch of text) { const glyph = font[ch] ?? font['0'] ?? FONT_BIG['0']!; w += glyph[0]!.length * scale + gap; }
  return w - gap;
}
function drawBitmapText(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, font: Record<string, readonly string[]>, scale: number, gap: number, color: string, shadow: string, shadowOff = 1): void {
  let cursor = x;
  for (const ch of text) {
    const glyph = font[ch] ?? font['0']!;
    const gw = glyph[0]!.length;
    for (let gy = 0; gy < glyph.length; gy++) {
      const row = glyph[gy]!;
      for (let gx = 0; gx < gw; gx++) {
        if (row[gx] !== '#') continue;
        ctx.fillStyle = shadow;
        ctx.fillRect(cursor + gx * scale + shadowOff, y + gy * scale + shadowOff, scale, scale);
      }
    }
    cursor += gw * scale + gap;
  }
  cursor = x;
  for (const ch of text) {
    const glyph = font[ch] ?? font['0']!;
    const gw = glyph[0]!.length;
    for (let gy = 0; gy < glyph.length; gy++) {
      const row = glyph[gy]!;
      for (let gx = 0; gx < gw; gx++) {
        if (row[gx] !== '#') continue;
        ctx.fillStyle = color;
        ctx.fillRect(cursor + gx * scale, y + gy * scale, scale, scale);
      }
    }
    cursor += gw * scale + gap;
  }
}

function pad2(n: number): string { return n < 10 ? `0${n}` : String(n); }

/** Optional translucent pale-blue water + gentle pixel current, drawn behind the reef. */
export function paintWater(ctx: CanvasRenderingContext2D, t: number, night: number, reduced: boolean): void {
  const dim = 1 - night * .35;
  // Banded pale-blue wash in 4px pixel steps: subtle over the wallpaper, never opaque.
  for (let y = 0; y < LOGICAL_H; y += 4) {
    const k = y / LOGICAL_H;
    const alpha = (0.11 + k * 0.07) * dim;
    ctx.fillStyle = `rgba(126, 202, 226, ${alpha.toFixed(3)})`;
    ctx.fillRect(0, y, LOGICAL_W, 4);
  }
  // Broken waterline near the top.
  ctx.fillStyle = `rgba(210, 244, 252, ${(0.18 * dim).toFixed(3)})`;
  for (let x = 0; x < LOGICAL_W; x += 8) {
    const wave = Math.round(Math.sin(x * .08 + (reduced ? 0 : t * .8)));
    if ((x / 8 + Math.floor(t * .5)) % 3 !== 0) ctx.fillRect(x, 4 + wave, 5, 1);
  }
  // Slow drifting current ribbons.
  const bands: readonly [number, number, number, number][] = [
    [78, 0.45, 34, 0], [112, 0.7, 42, 1.7], [148, 0.55, 38, 3.1],
    [186, 0.8, 46, 4.5], [222, 0.5, 30, 2.3],
  ];
  for (const [y, drift, len, phase] of bands) {
    const offset = reduced ? phase * 40 : (t * (9 + drift * 8) + phase * 40) % (LOGICAL_W + len + 40);
    const x = Math.round(offset - len - 20);
    ctx.fillStyle = `rgba(196, 236, 248, ${(0.13 * dim).toFixed(3)})`;
    ctx.fillRect(x, y, len, 1);
    ctx.fillStyle = `rgba(232, 250, 255, ${(0.10 * dim).toFixed(3)})`;
    ctx.fillRect(x + 6, y + 2, Math.round(len * .55), 1);
  }
  // Tiny rising specks hinting at underwater movement.
  if (!reduced) {
    for (let i = 0; i < 10; i++) {
      const x = Math.round((i * 37 + Math.sin(t * .4 + i) * 6 + LOGICAL_W) % LOGICAL_W);
      const y = Math.round(LOGICAL_H - ((t * (7 + (i % 3) * 2) + i * 29) % (LOGICAL_H - 40)) - 20);
      ctx.fillStyle = `rgba(218, 246, 255, ${(0.14 * dim).toFixed(3)})`;
      ctx.fillRect(x, y, 1, 1);
    }
  }
}

/** Top-centre fine pixel clock + date on a compact dark plate (~30% smaller than v0.2.0). */
export function paintClock(ctx: CanvasRenderingContext2D, now: Date, night: number): void {
  const time = `${pad2(now.getHours())}:${pad2(now.getMinutes())}:${pad2(now.getSeconds())}`;
  const date = `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`;
  const tScale = 2, tGap = 2;
  const tW = fontWidth(time, FONT_FINE, tScale, tGap);
  const dScale = 2, dGap = 1;
  const dW = fontWidth(date, FONT_MINI, dScale, dGap);
  const bw = Math.max(tW, dW) + 14, bh = 9 * tScale + 5 * dScale + 11;
  const bx = Math.round((LOGICAL_W - bw) / 2), by = 8;
  // 1px pixel frame + stepped shadow, matching the HUD plates.
  ctx.fillStyle = 'rgba(2, 13, 17, .62)'; ctx.fillRect(bx + 2, by + 2, bw, bh);
  ctx.fillStyle = night > .5 ? 'rgba(14, 20, 48, .92)' : 'rgba(6, 25, 31, .90)'; ctx.fillRect(bx, by, bw, bh);
  ctx.fillStyle = '#4b919a';
  ctx.fillRect(bx, by, bw, 1); ctx.fillRect(bx, by + bh - 1, bw, 1);
  ctx.fillRect(bx, by, 1, bh); ctx.fillRect(bx + bw - 1, by, 1, bh);
  drawBitmapText(ctx, time, Math.round((LOGICAL_W - tW) / 2), by + 5, FONT_FINE, tScale, tGap,
    night > .5 ? '#f5b8d0' : '#ffda9e', night > .5 ? '#241a44' : '#4a2138', 1);
  drawBitmapText(ctx, date, Math.round((LOGICAL_W - dW) / 2), by + 5 + 9 * tScale + 3, FONT_MINI, dScale, dGap,
    night > .5 ? '#8fd0d0' : '#a2e5c8', night > .5 ? '#0e2b40' : '#15423c', 1);
}

/* ------------------------------------------------------------------ *
 * Weather particles & night lights
 * ------------------------------------------------------------------ */
export function paintWeather(ctx: CanvasRenderingContext2D, kind: string, t: number, night: number): void {
  if (!kind || kind === 'clear') return;
  if (kind === 'rain' || kind === 'storm') {
    const count = kind === 'storm' ? 72 : 44, speed = kind === 'storm' ? 250 : 175;
    ctx.fillStyle = night > .5 ? 'rgba(150,196,230,.45)' : 'rgba(190,232,244,.55)';
    for (let i = 0; i < count; i++) {
      const x = Math.round(((i * 53 + t * speed * .34) % 360) - 20);
      const y = Math.round(((i * 97 + t * (speed + (i % 3) * 35)) % 330) - 25);
      ctx.fillRect(x, y, 1, i % 4 === 0 ? 3 : 4); ctx.fillRect(x - 1, y + 2, 1, 2);
    }
    if (kind === 'storm' && (t % 4.6) < .09) {
      ctx.save(); ctx.globalCompositeOperation = 'source-atop';
      ctx.fillStyle = 'rgba(224,244,255,.30)'; ctx.fillRect(0, 0, LOGICAL_W, LOGICAL_H); ctx.restore();
    }
  } else if (kind === 'snow') {
    ctx.fillStyle = 'rgba(244,250,255,.88)';
    for (let i = 0; i < 38; i++) {
      const x = Math.round(((i * 71 + Math.sin(t * .8 + i) * 14 + t * 8) % 350) - 15);
      const y = Math.round(((i * 43 + t * (26 + (i % 4) * 9)) % 310) - 15);
      const s = i % 5 === 0 ? 2 : 1;
      ctx.fillRect(x, y, s, s);
    }
  } else if (kind === 'fog') {
    for (let b = 0; b < 4; b++) {
      ctx.fillStyle = `rgba(214,238,235,${night > .5 ? .06 : .09})`;
      const y = 86 + b * 46 + Math.round(Math.sin(t * .3 + b) * 4);
      for (let x = -30 + ((b * 40 + t * (5 + b * 2)) % 40); x < LOGICAL_W; x += 2) ctx.fillRect(x, y, 2, 3);
      ctx.fillStyle = 'rgba(232,248,244,.08)';
      for (let x = 20 + b * 30; x < LOGICAL_W - 20; x += 6) ctx.fillRect(Math.round(x + Math.sin(t * .5 + b + x * .05) * 6), y + 1, 3, 1);
    }
  } else if (kind === 'wind') {
    ctx.fillStyle = night > .5 ? 'rgba(190,214,232,.28)' : 'rgba(226,244,236,.42)';
    for (let i = 0; i < 18; i++) {
      const x = Math.round(((i * 83 + t * (110 + (i % 3) * 40)) % 380) - 30);
      const y = Math.round((i * 47 + Math.sin(t * 1.1 + i) * 10) % 210 + 30);
      ctx.fillRect(x, y, 4 + (i % 3) * 2, 1); ctx.fillRect(x - 2, y + 1, 3, 1);
    }
  }
}

/** Warm firefly-like pixels that only appear at night; low tide dims and thins them. */
export function paintNightLights(ctx: CanvasRenderingContext2D, t: number, night: number, tideLevel = 0): void {
  if (night < .2) return;
  const spots: readonly [number, number, number][] = [[62, 132, 0.2], [96, 108, 1.7], [214, 118, 3.1], [246, 156, 4.4], [286, 206, 2.2], [132, 168, 5.2], [36, 196, .9]];
  const tide = Math.max(0, Math.min(1, tideLevel));
  const count = Math.max(2, Math.round(spots.length * (1 - tide * .5)));
  const brightness = (1 - tide * .4) * night;
  for (let i = 0; i < count; i++) {
    const [x, y, phase] = spots[i]!;
    const pulse = Math.sin(t * 1.6 + phase) * .5 + .5;
    if (pulse < .35) continue;
    ctx.fillStyle = `rgba(255,224,140,${(0.35 + pulse * .5) * brightness})`;
    ctx.fillRect(x, y, 2, 2);
    ctx.fillStyle = `rgba(255,214,120,${0.22 * brightness})`;
    ctx.fillRect(x - 1, y, 1, 2); ctx.fillRect(x + 2, y, 1, 2); ctx.fillRect(x, y - 1, 2, 1); ctx.fillRect(x, y + 2, 2, 1);
  }
}

/* ------------------------------------------------------------------ *
 * Misc helpers used by the tank/pond painters
 * ------------------------------------------------------------------ */
export function drawPellet(ctx: CanvasRenderingContext2D, x: number, y: number, kind: 'normal' | 'golden' | 'plankton' = 'normal'): void {
  if (kind === 'golden') {
    const px = Math.round(x - 3), py = Math.round(y - 3);
    ctx.fillStyle = 'rgba(255,226,138,.20)';
    ctx.fillRect(px - 2, py + 1, 10, 6); ctx.fillRect(px + 1, py - 2, 4, 10);
    ctx.fillStyle = '#fff0ad'; ctx.fillRect(px + 1, py, 5, 6); ctx.fillRect(px, py + 1, 7, 4);
    ctx.fillStyle = '#f2ca84'; ctx.fillRect(px + 1, py + 1, 5, 4); ctx.fillRect(px + 2, py, 3, 6);
    ctx.fillStyle = '#fffbe2'; ctx.fillRect(px + 2, py + 1, 2, 2);
    return;
  }
  if (kind === 'plankton') {
    const px = Math.round(x - 2), py = Math.round(y - 2);
    ctx.fillStyle = 'rgba(147,230,205,.22)'; ctx.fillRect(px, py + 1, 5, 3);
    ctx.fillStyle = '#93e6cd'; ctx.fillRect(px + 1, py, 3, 4); ctx.fillRect(px, py + 1, 5, 2);
    ctx.fillStyle = '#e8fff7'; ctx.fillRect(px + 2, py + 1, 1, 1);
    return;
  }
  const px = Math.round(x - 2), py = Math.round(y - 2);
  ctx.fillStyle = '#6b3d18'; ctx.fillRect(px + 1, py, 3, 4); ctx.fillRect(px, py + 1, 5, 2);
  ctx.fillStyle = '#e8a24a'; ctx.fillRect(px + 1, py + 1, 3, 2);
  ctx.fillStyle = '#ffd27a'; ctx.fillRect(px + 1, py + 1, 2, 1);
}
export function drawBubble(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, alpha: number, tint: 'pale' | 'gold' | 'coral' | 'mint' = 'pale'): void {
  const [cr, cg, cb] = tint === 'gold' ? [255, 226, 150] : tint === 'coral' ? [255, 177, 138] : tint === 'mint' ? [176, 240, 210] : [214, 244, 255];
  ctx.fillStyle = `rgba(${cr},${cg},${cb},${alpha})`;
  const ix = Math.round(x), iy = Math.round(y);
  if (r >= 2) {
    if (r >= 3) {
      ctx.fillRect(ix - 1, iy - 3, 3, 1); ctx.fillRect(ix - 1, iy + 2, 3, 1);
      ctx.fillRect(ix - 3, iy - 1, 1, 3); ctx.fillRect(ix + 2, iy - 1, 1, 3);
      ctx.fillRect(ix - 2, iy - 2, 1, 1); ctx.fillRect(ix + 1, iy - 2, 1, 1);
      ctx.fillRect(ix - 2, iy + 1, 1, 1); ctx.fillRect(ix + 1, iy + 1, 1, 1);
      ctx.fillStyle = `rgba(255,255,255,${alpha * .85})`; ctx.fillRect(ix - 2, iy - 2, 1, 1);
    } else {
      ctx.fillRect(ix - 1, iy - 2, 2, 1); ctx.fillRect(ix - 1, iy + 1, 2, 1);
      ctx.fillRect(ix - 2, iy - 1, 1, 2); ctx.fillRect(ix + 1, iy - 1, 1, 2);
      ctx.fillStyle = `rgba(255,255,255,${alpha * .85})`; ctx.fillRect(ix - 1, iy - 1, 1, 1);
    }
  } else {
    ctx.fillRect(ix, iy, 1, 1);
  }
}
export function drawRipple(ctx: CanvasRenderingContext2D, x: number, y: number, radius: number, alpha: number): void {
  if (radius < 2) { ctx.fillStyle = `rgba(226,248,244,${alpha})`; ctx.fillRect(Math.round(x), Math.round(y), 2, 2); return; }
  ctx.fillStyle = `rgba(226,248,244,${alpha})`;
  const cx = Math.round(x), cy = Math.round(y), rx = Math.round(radius), ry = Math.max(1, Math.round(radius * .38));
  for (let i = 0; i < 24; i++) {
    const a = i / 24 * Math.PI * 2; const px = Math.round(cx + Math.cos(a) * rx), py = Math.round(cy + Math.sin(a) * ry);
    ctx.fillRect(px, py, 1, 1);
  }
}
