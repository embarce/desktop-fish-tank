/**
 * Scenery spots — the fixed places on the reef that residents can occupy.
 *
 * One source of truth for the pond (occupancy), the pixel painters (hiding
 * clips, plant closing) and the tank UI (hover names, tap copy). All numbers
 * are logical pixels on the 320×280 canvas, measured against art.ts's reef:
 *
 *   cave  — the brown arch opening, centred on the dark mouth at (164, 226)
 *   kelp  — the six tall blades rooted around x 47–92, tips reaching y≈134
 *   coral — the top of the pink branch coral at (247, 194)
 *
 * A spot holds at most one resident. `maxSize` keeps the big folk out:
 * the guardian dragon (1.6) and turtles (1.3) never fit; fish (1.0),
 * octopuses (1.0) and swimmers (1.08) do.
 */
export type SpotId = 'cave' | 'kelp' | 'coral';
export type SpotKind = 'cave' | 'kelp' | 'perch';

export interface SpotDef {
  id: SpotId;
  kind: SpotKind;
  label: string;
  latin: string;
  blurb: string;
  /** Where the occupant rests while inside (logical px, sprite centre). */
  anchor: readonly [number, number];
  /** Doorway: residents swim here first on the way in and pass here on the way out. */
  entry: readonly [number, number];
  /** Pointer hit circle (hover label / tap interaction). */
  hit: { x: number; y: number; r: number };
  /** Largest `creatureDesign(kind).size` that fits through the doorway. */
  maxSize: number;
  /** True when an occupant is drawn tucked behind the scenery (cave mouth / kelp blades). */
  tucks: boolean;
}

export const SPOTS: readonly SpotDef[] = [
  {
    id: 'cave', kind: 'cave', label: '石洞', latin: 'TIDE CAVE',
    blurb: '凉凉的拱形石洞，只容得下小巧的居民。轻点洞口，会叫来一位居民进去躲一会儿；再点一下，它就从洞里游出来。',
    anchor: [164, 221], entry: [164, 230], hit: { x: 164, y: 224, r: 18 }, maxSize: 1.25, tucks: true,
  },
  {
    id: 'kelp', kind: 'kelp', label: '海草', latin: 'KELP GROVE',
    blurb: '六株海草随水轻摆，叶子里藏得住一位居民。轻点草丛会沙沙作响，藏在里面的居民会探出头来；再点一下，它就会游出来。',
    anchor: [64, 190], entry: [88, 201], hit: { x: 66, y: 188, r: 23 }, maxSize: 1.15, tucks: true,
  },
  {
    id: 'coral', kind: 'perch', label: '粉珊瑚', latin: 'PINK CORAL',
    blurb: '珊瑚顶端是缸里最舒服的小座位。轻点珊瑚，会叫来一位居民歇歇脚；再点一下，它就摆摆尾游下来。',
    anchor: [247, 186], entry: [247, 205], hit: { x: 247, y: 196, r: 20 }, maxSize: 1.15, tucks: false,
  },
];

export const SPOT_BY_ID: Record<SpotId, SpotDef> = Object.fromEntries(
  SPOTS.map(spot => [spot.id, spot]),
) as Record<SpotId, SpotDef>;

/** Ellipse of the dark arch mouth that clips a fish hiding in the cave (art.ts drawBrownRock). */
export const CAVE_CLIP = { x: 164, y: 226, rx: 10.8, ry: 14.2 } as const;

/** Find the spot whose hit circle contains a logical point, if any. */
export function spotAt(x: number, y: number): SpotDef | null {
  for (const spot of SPOTS) {
    if (Math.hypot(x - spot.hit.x, y - spot.hit.y) <= spot.hit.r) return spot;
  }
  return null;
}

/**
 * Jade pillars rising out of the sand in front of the reef. They are pure
 * scenery for the fish (who swim in front of them) but the guardian dragon
 * wraps itself around them: the pond steers the dragon along a helix around
 * a pillar's axis and the painter hides the far side of the wrap behind it.
 */
export interface PillarDef {
  id: string;
  label: string;
  latin: string;
  blurb: string;
  /** Axis x, plus the top of the capital and the foot of the plinth (logical px). */
  x: number; top: number; bottom: number;
  /** Half width of the shaft; the capital and plinth overhang by a few pixels. */
  halfWidth: number;
}

export const PILLARS: readonly PillarDef[] = [
  {
    id: 'pillar-west', label: '盘龙柱', latin: 'DRAGON PILLAR', x: 136, top: 72, bottom: 246, halfWidth: 6,
    blurb: '一根从沙里立起来的玉柱，柱身箍着金环。轻点柱子，守护龙会游过来绕着它盘旋而上。',
  },
  {
    id: 'pillar-east', label: '盘龙柱', latin: 'DRAGON PILLAR', x: 206, top: 98, bottom: 244, halfWidth: 6,
    blurb: '矮一些的玉柱，柱头雕着云纹。守护龙盘累了会换到另一根柱子上歇歇。',
  },
];

/** The pillar whose shaft contains a logical point, if any. */
export function pillarAt(x: number, y: number): PillarDef | null {
  for (const pillar of PILLARS) {
    if (Math.abs(x - pillar.x) <= pillar.halfWidth + 5 && y >= pillar.top - 2 && y <= pillar.bottom) return pillar;
  }
  return null;
}
