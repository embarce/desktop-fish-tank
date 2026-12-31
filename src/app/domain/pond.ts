import { drawBubble, drawFish, drawPellet, drawRipple, creatureDesign, fireworkColor, paintDragon, DRAGON_BODY_RADIUS, type CreatureKind, type DragonNode, type DragonPose, type Stage, type SurfacePop, LOGICAL_W, LOGICAL_H, LOFT_LOGICAL } from '../theme/art';
import { clampResidentSelection, DEFAULT_FISH_ROSTER, residentRoster, residentSelectionKey, type ResidentSelection, type ResidentSpecies } from './model';
import { CAVE_CLIP, GATE, gateAt, PILLARS, SPOT_BY_ID, SPOTS, spotAt, type PillarDef, type SpotDef, type SpotId } from './scenery';
import { koiQualified, koiStage, type KoiStage } from './ascension';
import { creatureClimate, HEAT_VENTS, HEAT_VENT_INDEXES, WATER_SURFACE_Y, type HabitatState } from './habitat';
import { DAY_CLOCK, type DayPeriod, type NightClock } from './dayclock';
import {
  BEG_BUDGET, BOLDNESS_MIN, CURIOUS, DART, ESCORT, EVAL_RADIUS, FED_CAP, GATHER, GATHER_RADIUS, GREET, LAMP_BOOST, LAMP_POOL,
  MAX_CURIOUS, MAX_CURIOUS_DEEP, NIGHT_STARTLE, PHASE_TRANSITION_SECONDS, REEF_ANCHOR, REUNION_MAX_PER_DAY, fedLevel,
  phaseParams, rapportTier, weatherParams, type PhaseParams, type PointerBand, type RapportTier, type WeatherBandKind,
  type WeatherParams,
} from './interaction';

/** All positions are logical pixels on the 320×280 pixel grid. */
export const SWIM = { xMin: 14, xMax: 306, yMin: 61, yMax: 231 } as const;
export const PELLET_LAND_Y = 226;
/** Feeding model: appetite thresholds, foraging cap and slow sinking. */
const HUNGER_SEEK = .5;          // willing to chase fresh food above this appetite
const HUNGER_SCROUNGE = .08;     // old food on the reef tempts even nearly full fish
const HUNGER_REGEN = 1 / 34;     // appetite regained per second awake
const BITE_HUNGER = .5;          // appetite spent on one pellet
const REST_PATIENCE = 4.0;       // seconds a pellet lies on the reef before it is easy pickings
const MAX_FORAGERS = 3;          // only a few fish chase any one feeding at a time
const PELLET_FALL_ACCEL = 16;
const PELLET_FALL_MAX = 23;
const PELLET_START_VY = 9;
/** Scenery occupancy: how long a startled fish hides, how far it will dash for shelter, and when the
 *  first unprompted visit happens. Ambient visits wait until the school has settled for a while so
 *  fresh tanks (and the motion tests that inspect the first minute) keep their unbroken patrol rhythm. */
const AMBIENT_FIRST_VISIT = 80;   // seconds of pond life before the first unprompted visit
const AMBIENT_GAP_MIN = 22;       // seconds between unprompted visits (plus a deterministic 0–16s spread)
const HIDE_SEEK = 84;             // max distance from a startled fish to a shelter doorway
const HIDE_TIME_MIN = 2.0;        // seconds spent tucked after a fright (plus up to 1.2s by id)
const HIDE_GRACE = 0.9;           // seconds before falling food can lure a hiding fish back out
const VISIT_TIME_MIN = 4.2;       // seconds spent resting on an invited visit
const SPOT_REACH = 4.5;           // doorway arrival radius
const ANCHOR_REACH = 3.2;         // resting anchor arrival radius

/** Slow, larger pressure bubbles emerge from cave flanks and reef seams. */
const PRESSURE_SEAMS: readonly (readonly [number, number])[] = [
  [150, 234], [178, 234], [126, 238], [202, 236], [104, 240], [228, 232],
];

const HOMES: readonly (readonly [number, number])[] = [
  [104, 132], [138, 108], [116, 166],
  [178, 112], [210, 146],
  [84, 108], [244, 122],
  [204, 172],
  [158, 144],
];
/** Half extents of each fish's home territory that wandering waypoints are picked from. */
const ORBITS: readonly (readonly [number, number])[] = [
  [58, 40], [56, 38], [52, 36],
  [60, 42], [58, 40],
  [50, 36], [44, 34],
  [42, 32],
  [56, 40],
];
/** The guardian dragon roams the whole tank in long lazy runs. */
const DRAGON_HOME: readonly [number, number] = [156, 126];
const DRAGON_ORBIT: readonly [number, number] = [126, 65];
/** The dragon's body is a spine of nodes resampled along the path its head has travelled. */
const DRAGON_SEGMENTS = 90;
const DRAGON_SPACING = 2.1;
const DRAGON_NECK_GAP = 4;
const DRAGON_TRAIL_MAX = DRAGON_SEGMENTS * DRAGON_SPACING + 48;
/** Wrapping a pillar: vertical travel per radian, how fast the head may turn
 *  while it rounds the column, and when the dragon goes looking for a pillar on its own. */
const COIL_PITCH = 8.1;
const COIL_TURN_RATE = 6.2;
const COIL_FIRST = 22;
const COIL_GAP_MIN = 68;
const COIL_GAP_SPREAD = 30;
const COIL_TIME_MIN = 17;
const COIL_TIME_SPREAD = 6;
/** A wrap is a climb and a rest, not a spin: wind up the column for a little over two turns
 *  (one body length), then sit coiled around it for a while before letting go. */
const COIL_WRAP_TURNS = 2.2;
const COIL_REST_MIN = 5;
const COIL_REST_SPREAD = 4;
/** The travelling wave: two lazy S-bends along the body, a small sway at the neck and a wide
 *  sweep at the tail tip (logical px), and its phase advance per radian of swim. */
const DRAGON_WAVE_K = .165;
/** Tightest circle the dragon's head can swim (logical px): it turns no faster than speed / this. */
const DRAGON_TURN_RADIUS = 8;
const DRAGON_WAVE_MIN = 1.5;
const DRAGON_WAVE_MAX = 6.2;
/** Visual head posture. The side-view face never rolls through vertical: it keeps an upright
 *  profile, flips left/right, and pitches at most this far up or down (radians). */
const DRAGON_HEAD_PITCH = .6;
const DRAGON_HEAD_PITCH_MAX = .85;
const DRAGON_HEAD_PITCH_RATE = 3.2;
/** Fish give the coiled dragon and its pillar a wide berth (logical px beyond the shaft). */
const PILLAR_BERTH_PAD = 18;

/** The leap through the Dragon Gate: approach, wind-up, the leap itself, and the dragon's dive back in. */
const LEAP_APPROACH_SPEED = 78, LEAP_APPROACH_MAX = 5, LEAP_RUNUP = .6, LEAP_TIME = 1.4, LAND_TIME = 2;
/** The arch of the leap, sampled once at about one-pixel steps: `at(s)` gives a point and heading `s` px along it. */
const LEAP = (() => {
  const pts = GATE.path; const out: { x: number; y: number }[] = [];
  const P = (i: number): readonly [number, number] => pts[Math.max(0, Math.min(pts.length - 1, i))]!;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = P(i - 1), p1 = P(i), p2 = P(i + 1), p3 = P(i + 2);
    for (let k = 0; k < 24; k++) {
      const t = k / 24, t2 = t * t, t3 = t2 * t;
      const f = (a: number, b: number, c: number, d: number): number => .5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
      out.push({ x: f(p0[0], p1[0], p2[0], p3[0]), y: f(p0[1], p1[1], p2[1], p3[1]) });
    }
  }
  out.push({ x: pts[pts.length - 1]![0], y: pts[pts.length - 1]![1] });
  const cum = [0];
  for (let i = 1; i < out.length; i++) cum.push(cum[i - 1]! + Math.hypot(out[i]!.x - out[i - 1]!.x, out[i]!.y - out[i - 1]!.y));
  const length = cum[cum.length - 1]!;
  let apexS = 0, best = Infinity;
  for (let i = 0; i < out.length; i++) { const d = Math.hypot(out[i]!.x - GATE.apex[0], out[i]!.y - GATE.apex[1]); if (d < best) { best = d; apexS = cum[i]!; } }
  const at = (s: number): { x: number; y: number; angle: number } => {
    const target = clamp(s, 0, length);
    let lo = 0, hi = cum.length - 1;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (cum[mid]! <= target) lo = mid; else hi = mid; }
    const a = out[lo]!, b = out[hi]!; const span = cum[hi]! - cum[lo]!; const f = span > 1e-6 ? (target - cum[lo]!) / span : 0;
    return { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f, angle: Math.atan2(b.y - a.y, b.x - a.x) };
  };
  return { at, length, apexS };
})();

export interface Fish {
  id: number; kind: CreatureKind; x: number; y: number;
  /** Runtime sprite and labels supplied by the species layer; absent for legacy residents. */
  spriteId?: string | null; displayName?: string; displayLatin?: string; displayBlurb?: string;
  /** Heading in radians; +x is right, +y is down. */
  angle: number; speed: number; size: number;
  /** Tail beat phase (cycles) and how strongly the tail is beating right now. */
  beat: number; intensity: number;
  stage: Stage; dir: 1 | -1; turnHold: number;
  hx: number; hy: number; rx: number; ry: number;
  startle: number; fleeX: number; fleeY: number;
  /** Emotion state (curiosity, greetings, night light-gathering, feeding); undefined means 'none'. */
  mood?: FishMood;
  /** Live mood performance; absent when cruising freely. */
  moodState?: MoodState;
  /** Absolute lifeTime before which a quick dart can startle this fish again. */
  dartReadyAt?: number;
  /** Absolute lifeTime before which the fish accepts another greeting. */
  greetReadyAt?: number;
  /** Absolute lifeTime before which the fish refuses greetings (teased too often). */
  greetUntil?: number;
  /** Recent greeting timestamps (lifeTime) for the tease window. */
  greetLog?: number[];
  /** True while a quick dart (not a tap) set the startle: the bolt is gentler. */
  dartKick?: boolean;
  /** Seconds left on a gentle night nudge (no startle): the fish drifts a few pixels away. */
  nudgeTtl?: number;
  nudgeX?: number;
  nudgeY?: number;
  /** Night-glow tail: seconds left on the 20 s glow after eating a glowing plankton. */
  glowTtl?: number;
  /** Absolute lifeTime before which a familiar-and-closer tank will not send this fish to probe a resting pointer again. */
  probeReadyAt?: number;
  /** Current wandering waypoint, time budget and deterministic pick counter. */
  gx: number; gy: number; goalTime: number; goalN: number;
  burstRate: number; burstOffset: number;
  /** Appetite 0..1: rises slowly, drops sharply after eating. */
  hunger: number;
  /** Pellet id currently targeted (kept for hysteresis while foraging), 0 when grazing. */
  target: number;
  /** Scenery spot this resident is heading to, tucked inside, or leaving; null while swimming free. */
  hide: HideState | null;
  /** Only the guardian dragon carries a body: its spine, wrap state and cached pose. */
  dragon?: DragonBody;
  /** Only the dragon-seed koi carries growth progress. */
  koi?: KoiBody;
  /** Set while the koi is leaping the gate, and while the new dragon dives back in along the same arch. */
  leap?: LeapState | null;
  /** Voluntary swim up into the transparent band above the tank; null while inside the tank. */
  lift: LiftState | null;
  /** Seconds until the next attempt to swim up; staggered at birth and reset after each visit. */
  liftCooldown: number;
}

/** Cruising altitude of the guardian dragon in the transparent band (logical y, above the tank). */
const DRAGON_LIFT_ALT = -14;
/** How far ahead of its head the dragon aims while gliding through the band. */
const DRAGON_LIFT_LOOKAHEAD = 64;
/** The dragon turns for home this far from the band edges, leaving room ahead for a wide, shallow dive. */
const DRAGON_LIFT_EDGE = 150;
/** Horizontal run the dragon wants before surfacing: enough to climb into the band and come down in one arc. */
const DRAGON_LIFT_RUN = 95;
/** After coming back down the dragon waits this long before visiting a pillar, so the body settles in the water first. */
const DRAGON_COIL_SETTLE = 11;

export interface LiftState { leaving: boolean; until: number; /** Horizontal direction of a surface glide (dragon). */ dir: 1 | -1 }
/** Lowest logical y a resident may reach while swimming in the upper band. */
export const LIFT_TOP_Y = -LOFT_LOGICAL + 8;

/** The koi's own progress: seconds of open-tank time, and the growth stage they add up to. */
export interface KoiBody { seconds: number; stage: KoiStage; }
export type LeapPhase = 'approach' | 'runup' | 'leap' | 'land';
export interface LeapState { phase: LeapPhase; t: number; }
/** One pixel of a firework burst. */
export interface Firework { x: number; y: number; vx: number; vy: number; age: number; life: number; color: number; }
/** Things that happened while the pond was stepping (the tank turns them into notices, sound and settings). */
export type PondEvent =
  | { kind: 'koi-stage'; stage: KoiStage }
  | { kind: 'koi-ready' }
  | { kind: 'leap-cancelled' }
  | { kind: 'ascended' }
  | { kind: 'golden-eaten' }
  | { kind: 'golden-expired' }
  | { kind: 'plankton-eaten' };

/** A wrap in progress: the dragon's head rides a helix around one pillar's axis. */
export interface DragonCoil {
  pillar: number;
  /** Angle around the column; cos > 0 is the side facing the viewer. */
  theta: number;
  /** Height of the head on the column. */
  y: number;
  /** +1 climbing, -1 descending. */
  dir: 1 | -1;
  /** Height gained per radian of wrap. */
  pitch: number;
  time: number;
  duration: number;
  /** 'wrap' = still winding itself up the column, 'rest' = coiled around it, watching the water. */
  phase: 'wrap' | 'rest';
  /** Radians turned so far in this wrap (a full body-length wrap ends the winding). */
  turned: number;
  /** Seconds left to sit coiled before letting go. */
  rest: number;
}
export interface DragonBody {
  /** The head's recent path, oldest first, one point per logical pixel travelled. */
  trail: { x: number; y: number; z: number }[];
  /** Seconds until the dragon next wraps a pillar on its own. */
  coilIn: number;
  coil: DragonCoil | null;
  /** Wraps done so far (picks the next pillar). */
  wraps: number;
  /** 0..1 strength of the body's travelling wave; eases down while wrapped. */
  wave: number;
  /** Phase of the travelling wave; it advances with the swimming speed, so the body always pushes water backwards. */
  wavePhase: number;
  /** Head position at the previous step: wrap progress is measured against it. */
  px: number; py: number;
  /** Visual head posture: an upright side profile that only pitches and flips, never spins. */
  headPitch: number; headFace: 1 | -1;
  /** Cached pose shared by the back and front paint passes. */
  pose: DragonPose | null; poseFrame: number;
}

export interface ResidentAppearance {
  spriteId: string;
  name: string;
  latin?: string;
  blurb?: string;
  scale?: number;
}

export interface ExtraResident extends ResidentAppearance {
  id: string;
  kind: CreatureKind;
  size: number;
}

/** Emotion state of a resident. `none` (or undefined) is the ordinary cruising mood. */
export type FishMood = 'none' | 'curious' | 'escort' | 'annoyed' | 'greet' | 'gather-light' | 'lookup' | 'beg' | 'peck-rain' | 'storm-dive';

/** Where the pointer is and how it is moving (logical coordinates); never persisted. */
export interface PointerPresence {
  x: number; y: number; speed: number; inside: boolean;
  /** Continuous seconds the pointer has been resting (state === 'rest'). */
  holdSeconds: number;
  /** Distance travelled during the current escort band. */
  movedLx: number;
  state: PointerBand;
}

/** Live state of a mood performance. */
export interface MoodState {
  kind: Exclude<FishMood, 'none'>;
  phase: 'approach' | 'perch' | 'leave' | 'escort' | 'greet-in' | 'greet-flick' | 'greet-back' | 'gather' | 'lookup' | 'beg'
    | 'peck-rain' | 'storm-dive';
  /** Seconds elapsed in the current phase. */
  t: number;
  /** Seconds the current phase lasts. */
  until: number;
  side: 1 | -1;
  emitted: boolean;
  /** Unit direction from the pointer toward the perch point (or from fish toward pointer for greet). */
  ox: number;
  oy: number;
  /** Perch distance from the pointer. */
  dist: number;
  /** True while the resident is pinned in place (reduced motion): no position integration. */
  pinned?: boolean;
  /** Reunion nod: a single quiet bubble regardless of the hour. */
  reunion?: boolean;
  /** Fixed surface target for feeding performances (lookup / beg). */
  tx?: number;
  ty?: number;
  /** Shared flock id so a beg group can coordinate nibble / hop. */
  flock?: number;
  nibbled?: boolean;
  hopped?: boolean;
}

/** Result of tapping a resident's name tag to say hello. */
export type GreetOutcome = 'greeted' | 'busy' | 'annoyed' | 'spacing' | 'peering';
/** Why a resident occupies a scenery spot. */
export type HideMode = 'hide' | 'visit';
/** 'to' = swimming to the doorway/anchor, 'inside' = resting at the anchor, 'out' = swimming back to the doorway. */
export type HidePhase = 'to' | 'inside' | 'out';
export interface HideState {
  spot: SpotId; mode: HideMode; phase: HidePhase;
  /** Seconds left before leaving (hide/visit). */
  timer: number;
  /** Seconds since this occupancy began: drives the food-lure grace and peek rhythm. */
  age: number;
  /** Seconds before food can lure the occupant out. */
  grace: number;
  /** True once the fish has passed through the doorway and is heading for the anchor. */
  throughEntry: boolean;
}

/** Why a tap on the Dragon Gate did or did not start the leap. */
export type GateTapAction = 'none' | 'young' | 'hiding' | 'dragon' | 'leaping' | 'leap';
/** What a tap on the water, a scenery spot, a pillar or the gate did — the tank turns this into a short notice. */
export type TapOutcome =
  | { kind: 'water'; hid?: { name: string; spot: SpotId } }
  | {
      kind: 'spot'; spot: SpotId; action: 'called' | 'poke' | 'leaving' | 'wait' | 'none';
      occupant?: string; blocked?: string;
    }
  | { kind: 'pillar'; pillar: string; action: 'summoned' | 'none' }
  | { kind: 'gate'; action: GateTapAction; seconds?: number };
export interface Pellet {
  id: number; x: number; y: number; rest: boolean;
  kind: 'normal' | 'golden' | 'plankton';
  /** True for a plankton dropped after dark: glows on the surface and lights the tail of whoever eats it. */
  glow?: boolean;
  /** Seconds since spawning and since landing on the reef. */
  age: number; restAge: number;
  /** Sink speed and drift phase for the lazy sway while falling. */
  vy: number; phase: number; drift: number;
}
export interface Ripple { x: number; y: number; age: number; size: number; glow?: boolean; }
export type BubbleSource = 'breath' | 'current' | 'pressure' | 'heat' | 'user';
export interface Bubble {
  x: number; y: number; vx: number; vy: number;
  wobble: number; size: 1 | 2 | 3; age: number; life: number;
  source: BubbleSource;
  emitterId?: string;
  /** Burst line: 30 for ordinary bubbles, WATER_SURFACE_Y for heat bubbles. */
  popY?: number;
  /** Upward acceleration for boiling bubbles (0 for everything else). */
  acceleration?: number;
  tint?: 'pale' | 'gold' | 'coral' | 'mint';
  /** Night-glow bubble (firefly bubble from a greeting or night tap). */
  glow?: boolean;
}
/** Golden aura flecks trailing behind the guardian dragon. */
export interface Spark { x: number; y: number; age: number; life: number; drift: number; }

const TAU = Math.PI * 2;
const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

interface Slot { home: readonly [number, number]; orbit: readonly [number, number]; }

/** A lone resident's wide central territory, so a single-fish tank still feels alive. */
const LONE_SLOT: Slot = { home: [184, 166], orbit: [84, 42] };
/** The koi's lane in a shared tank: centre water, clear of the reef lanes the default school uses. */
const KOI_SLOT: Slot = { home: [150, 138], orbit: [60, 40] };

/** Home and roaming territory for each non-dragon resident of the current roster. */
function rosterSlots(roster: readonly ResidentSpecies[]): Slot[] {
  const kinds = roster.filter(kind => kind !== 'dragon' && kind !== 'koi');
  const hasKoi = roster.includes('koi');
  let slots: Slot[];
  // The default nine-fish school keeps its hand-tuned reef lanes.
  if (kinds.length === DEFAULT_FISH_ROSTER.length && kinds.every((kind, i) => kind === DEFAULT_FISH_ROSTER[i])) {
    slots = HOMES.map((home, i) => ({ home, orbit: ORBITS[i]! }));
  } else if (kinds.length === 0) {
    slots = [];
  } else if (kinds.length === 1 && !hasKoi) {
    slots = [LONE_SLOT];
  } else {
    const count = kinds.length;
    const lanes = Math.max(1, Math.ceil(count / 2));
    slots = Array.from({ length: count }, (_, i) => {
      const lane = i % lanes, row = Math.floor(i / lanes);
      const hx = clamp(86 + (lane / Math.max(1, lanes - 1)) * 148 + (row ? 12 : -10) + Math.sin(i * 1.7) * 6, 72, 248);
      const hy = clamp(112 + row * 34 + ((i * 7) % 3) * 8 + Math.sin(i * 2.3) * 8, 96, 176);
      return { home: [Math.round(hx), Math.round(hy)] as const, orbit: [50, 34] as const };
    });
  }
  // The koi is appended after the school: on its own it gets the wide territory, otherwise its own lane.
  if (hasKoi) slots.push(kinds.length ? KOI_SLOT : LONE_SLOT);
  return slots;
}
const DRAGON_SLOT: Slot = { home: DRAGON_HOME, orbit: DRAGON_ORBIT };

/**
 * Which sprite frame a resident shows for its current tail-beat phase.
 * The guardian dragon and the whale-maid swimmer draw their three frames as evenly spaced phases of
 * ONE travelling wave, so they cycle 0→1→2→0 through the beat (the whale holds the mid-stroke frame
 * while gliding or turning) instead of snapping to a stiff neutral frame; the other residents keep
 * the original up-stroke / down-stroke / neutral-glide selection.
 */
export function creatureFrame(kind: CreatureKind, beat: number, intensity: number, turnHold: number): number {
  if (kind === 'dragon') return Math.floor(beat * 3) % 3;
  if (kind === 'swimmer-whale') return turnHold > 0 || intensity < .16 ? 2 : Math.floor(beat * 3) % 3;
  const swing = Math.sin(beat * TAU);
  return turnHold > 0 || intensity < .16 || Math.abs(swing) < .34 ? 2 : swing > 0 ? 0 : 1;
}

/** How long a species likes to stay in the upper band and how often it tries to go up. */
function liftSpec(kind: CreatureKind): { play: number; cooldown: number } {
  if (kind === 'dragon') return { play: 8, cooldown: 13 };
  if (kind === 'koi') return { play: 6, cooldown: 15 };
  if (kind.startsWith('swimmer-')) return { play: 6.5, cooldown: 19 };
  if (kind.startsWith('turtle-')) return { play: 5.5, cooldown: 24 };
  if (kind.startsWith('octo-')) return { play: 5, cooldown: 27 };
  return { play: 5, cooldown: 19 };
}
/** Lower bound for a resident's y: the upper band only applies while it is lifting or coiling. */
function floorY(fish: Fish): number {
  if (fish.lift || fish.dragon?.coil) return LIFT_TOP_Y - Math.max(0, fish.size - 1) * 4;
  return SWIM.yMin;
}

export class Pond {
  fish: Fish[] = []; pellets: Pellet[] = []; ripples: Ripple[] = []; bubbles: Bubble[] = []; sparks: Spark[] = [];
  /** Short-lived surface rings/droplets where heat bubbles reach the water line. */
  pops: SurfacePop[] = [];
  /** Pixel firework particles from an ascension. */
  fireworks: Firework[] = [];
  sway = 0; next = 1; taps = 0;
  /** Decaying 0..1 plant disturbance: a tap or a resident slipping into the kelp makes the blades rustle. */
  rustle = 0;
  private bubbleClock = 0;
  private sparkClock = 0;
  private spotBubbleClock = 0;
  private currentBubbleClock = 0;
  private pressureBubbleClock = 0;
  private clamBubbleClock = 0;
  private readonly heatVentClock = HEAT_VENTS.map(() => 0);
  private heatVentNext = HEAT_VENTS.map(() => .4);
  private lastHeatStage: string = 'normal';
  /** Environment bubbles allowed this frame (global pool). */
  private stepSpawned = 0;
  private lastReduced = false;
  private habitat: HabitatState | null = null;
  private shelterWeight = 1;
  /** Steps simulated so far: dragon poses are cached per frame and shared by both paint passes. */
  private frame = 0;
  /** Seconds of simulated pond life; gates the first unprompted scenery visit. */
  private lifeTime = 0;
  private nextVisitAt = AMBIENT_FIRST_VISIT;
  /** Night clock of the latest step (day clock before the first step). */
  private night: NightClock = DAY_CLOCK;
  /** Pointer presence (only coordinates, speed and a band; never persisted). */
  private pointer: PointerPresence = { x: 0, y: 0, speed: 0, inside: false, holdSeconds: 0, movedLx: 0, state: 'rest' };
  private pointerInsideSeconds = 0;
  private pointerBandSeconds = 0;
  private pointerLastBand: PointerBand = 'rest';
  private pointerWasDart = false;
  private nextCuriousAt = 0;
  private nextEscortAt = 0;
  private annoyedUntil = 0;
  private dartHits: number[] = [];
  private lastGreetSecond = -1;
  /** Night lamp options (set by the tank): lamp on gates gather-light; quiet mode disables night extras. */
  private nightLampOn = true;
  private quietMode = false;
  /** Seconds left on the brightest focus lamp boost after a golden pellet is eaten. */
  private lanternBoostTtl = 0;
  /** Current day period baseline and its 2.5 s transition blend. */
  private period: DayPeriod = 'day';
  private phase: PhaseParams = phaseParams('day');
  private phaseFrom: PhaseParams = phaseParams('day');
  private phaseTo: PhaseParams = phaseParams('day');
  private phaseT = 1;
  /** Reunion nods already given this session (at most REUNION_MAX_PER_DAY). */
  private reunionCount = 0;
  /** Visible seconds since any resident last ate; capped at FED_CAP (never a rule: only feeds the look-up / beg mood). */
  private fedAgeSeconds = 0;
  private nextLookAt = 75;
  private nextBegAt = 90;
  private begLog: { t: number; s: number }[] = [];
  private focusRunning = false;
  /** Weather behaviour parameters (unknown → inactive) and its timers. */
  private weather: WeatherParams = weatherParams('unknown');
  private weatherKey = '';
  private rainNext = 4;
  private stormNext = 8;
  private weatherBlendT = 0;
  /** Remaining seconds of the "swell" writing mood (higher cruise, centred drops); purely ambient. */
  private swellTtl = 0;
  /** Tank-level rapport 0..100 (fed / greeted / invited over time); only tunes closeness, never gameplay numbers. */
  private rapportValue = 0;
  private nextProbeAt = 0;
  private events: PondEvent[] = [];
  private bursts: { delay: number; x: number; y: number; color: number }[] = [];
  /** Open-tank seconds the koi has been raised for, and whether a koi has ever ascended. */
  private koiSeconds = 0;
  private unlocked = false;
  /** Once unlocked, a settings action may arm one replay without waiting for the hour again. */
  private replayReady = false;
  private selection: ResidentSelection = clampResidentSelection(undefined);
  private appearances: Record<string, ResidentAppearance> = {};
  private extras: ExtraResident[] = [];
  private pillars: readonly PillarDef[] = PILLARS;
  /** 0..1: the sunken ruin pillar grows out of the sand only while 阿曜 is coiling around it. */
  private pillarRise = 0;
  private pillarHold = 0;

  constructor(selection: ResidentSelection = clampResidentSelection(undefined), unlocked = false) {
    this.selection = clampResidentSelection(selection);
    this.unlocked = unlocked;
    this.reset();
  }

  /** Current selection and the concrete resident roster (the guardian dragon appears only when selected). */
  residents(): { selection: ResidentSelection; roster: readonly ResidentSpecies[] } {
    const selection = clampResidentSelection(this.selection);
    return { selection, roster: residentRoster(selection, this.unlocked) };
  }

  /** Swap the school when the user changes the fish selection without draining the water. */
  setResidents(selection: ResidentSelection): void {
    const next = clampResidentSelection(selection);
    if (residentSelectionKey(next) === residentSelectionKey(this.selection)) return;
    this.cancelLeap();
    this.selection = next;
    this.fish = this.buildSchool();
    if (!this.fish.some(fish => fish.koi)) this.replayReady = false;
    this.sparks = []; this.sparkClock = 0;
    this.fireworks = []; this.bursts = [];
    this.nextVisitAt = Math.max(this.nextVisitAt, this.lifeTime + 25);
  }

  /** Update the visual form of built-in species without changing the roster or its rules. */
  setAppearances(next: Record<string, ResidentAppearance>): void {
    const before = JSON.stringify(this.appearances), after = JSON.stringify(next);
    this.appearances = JSON.parse(after) as Record<string, ResidentAppearance>;
    if (before !== after) { this.cancelLeap(); this.fish = this.buildSchool(); }
  }

  /** Add custom species to the scene as residents alongside the legacy selection. */
  setExtraResidents(next: ExtraResident[]): void {
    const before = JSON.stringify(this.extras), after = JSON.stringify(next);
    this.extras = JSON.parse(after) as ExtraResident[];
    if (before !== after) { this.cancelLeap(); this.fish = this.buildSchool(); }
  }

  /** Apply pillar positions and enabled state from the active scenery scheme. */
  setPillars(next: readonly PillarDef[]): void {
    const before = JSON.stringify(this.pillars);
    this.pillars = next.map(item => ({ ...item }));
    if (before === JSON.stringify(this.pillars)) return;
    for (const fish of this.fish) if (fish.dragon) { fish.dragon.coil = null; fish.dragon.pose = null; fish.dragon.coilIn = Math.max(4, fish.dragon.coilIn); }
  }

  /** How far the sunken ruin pillar has risen out of the sand (0 = hidden, 1 = fully up). */
  pillarPresence(): number { return this.pillarRise; }
  /** Whether the dragon is currently wrapped around a pillar. */
  pillarCoiled(): boolean { return this.fish.some(fish => !!fish.dragon?.coil); }
  /** Update the pointer presence. Pass null when the pointer leaves the water, a panel opens, food is out, etc. */
  setPointer(next: PointerPresence | null): void {
    const p = this.pointer;
    if (!next || !next.inside) {
      p.inside = false; p.holdSeconds = 0; p.movedLx = 0; p.state = 'rest';
      this.pointerInsideSeconds = 0; this.pointerBandSeconds = 0; this.pointerLastBand = 'rest'; this.pointerWasDart = false;
      this.clearPointerMoods();
      return;
    }
    p.x = next.x; p.y = next.y; p.speed = next.speed; p.state = next.state; p.inside = true;
  }
  /** True while the school is keeping its distance after too many quick swipes. */
  pointerAnnoyed(): boolean { return this.lifeTime < this.annoyedUntil; }
  /** Night lamp setting: gather-light only runs when the lamp is actually lit. */
  setNightLamp(on: boolean): void {
    this.nightLampOn = on;
    if (!on) this.clearPointerMoods();
  }
  /** Quiet interaction level: keeps the lamp and pacing, drops night extras (gather-light). */
  setQuiet(quiet: boolean): void {
    this.quietMode = quiet;
    if (quiet) this.clearPointerMoods();
  }
  /** Tank-level rapport 0..100. Only changes how close residents are willing to be; no numbers or progression change. */
  setRapport(value: number): void {
    this.rapportValue = Number.isFinite(value) ? Math.min(100, Math.max(0, value)) : 0;
  }
  rapport(): number { return this.rapportValue; }
  private rapportTier(): RapportTier { return rapportTier(this.rapportValue); }
  /** Hold the night lamp at its brightest for a while (golden pellet eaten during focus). */
  lanternBoost(seconds = LAMP_BOOST): void { this.lanternBoostTtl = Math.max(this.lanternBoostTtl, seconds); }
  lanternBoostRemaining(): number { return this.lanternBoostTtl; }
  /** Current day-period label. */
  dayPeriod(): DayPeriod { return this.period; }
  /** Switch the day-period baseline at once (no transition: window hidden, reduced motion, or a ceremony). */
  setPeriod(period: DayPeriod): void {
    if (period === this.period) return;
    this.period = period;
    this.phaseFrom = this.phaseTo = this.phase = phaseParams(period);
    this.phaseT = 1;
  }
  /** Blend into the new day-period baseline over 2.5 s (only when the tank is actually watched). */
  beginPhaseTransition(period: DayPeriod): void {
    if (period === this.period) return;
    this.period = period;
    this.phaseFrom = { ...this.phase };
    this.phaseTo = phaseParams(period);
    this.phaseT = 0;
  }
  /** 0..1 progress of the running phase blend (1 when settled); used by tests. */
  phaseBlending(): number { return this.phaseT; }
  /** Visible seconds since the last eaten pellet (0..6 h). */
  fedAge(): number { return this.fedAgeSeconds; }
  /** Preview/test hook: let the next look-up and gather happen right away (used by ?fedAgeDemo only). */
  scheduleFeedingPreview(): void { this.nextLookAt = this.lifeTime; this.nextBegAt = this.lifeTime; }
  /** Restore the feeding clock from local storage. */
  setFedAge(seconds: number): void {
    const next = Math.min(FED_CAP, Math.max(0, Number.isFinite(seconds) ? seconds : 0));
    this.fedAgeSeconds = next;
    if (fedLevel(next) === 0) this.clearFeedingMoods();
  }
  /** Focus sessions never recruit new look-up / beg performances (one already on stage may finish). */
  setFocusRunning(running: boolean): void { this.focusRunning = running; }
  /** Feed the current weather to the pond. Unknown or zero intensity makes the weather inactive (neutral). */
  setWeather(kind: WeatherBandKind, intensity: number, isDay: boolean, deep: boolean): void {
    const key = `${kind}|${Math.round(intensity * 100)}|${isDay ? 1 : 0}|${deep ? 1 : 0}`;
    if (key === this.weatherKey) return;
    this.weatherKey = key;
    this.weather = weatherParams(kind, intensity, isDay, deep);
    if (!this.weather.active) { this.rainNext = 4; this.stormNext = 8; }
  }
  weatherKind(): WeatherBandKind { return this.weather.kind; }
  weatherActive(): boolean { return this.weather.active; }
  /** Six-second clearing / clouding transition (fish rise gently while it runs). */
  beginWeatherTransition(seconds = 6): void { this.weatherBlendT = Math.max(this.weatherBlendT, seconds); }
  /** Writing swell: 90 s of slightly lower, centred cruising and centred plankton drops (no gameplay change). */
  setSwell(seconds = 90): void { this.swellTtl = Math.max(this.swellTtl, seconds); }
  swellActive(): boolean { return this.swellTtl > 0; }
  weatherTransitioning(): boolean { return this.weatherBlendT > 0; }
  private weatherSpeed(): number {
    const w = this.weather;
    if (!w.active) return 1;
    if (w.kind === 'snow') return w.snowSlow;
    if (w.kind === 'fog') return 1 - .15 * Math.min(1, w.fogCreep * 2);
    return 1;
  }
  /** A quiet reunion nod after a long absence: one or two residents turn, flick twice and bubble once. */
  greetReturn(): number {
    if (this.reunionCount >= REUNION_MAX_PER_DAY) return 0;
    const candidates = this.fish.filter(fish => !fish.hide && !fish.leap && !fish.moodState && !fish.target && fish.startle <= 0)
      .sort((a, b) => {
        const pa = a.kind === 'koi' ? 2 : a.kind === 'dragon' ? -1 : this.hash01(a.id);
        const pb = b.kind === 'koi' ? 2 : b.kind === 'dragon' ? -1 : this.hash01(b.id);
        return pb - pa || a.id - b.id;
      });
    if (!candidates.length) {
      // Regulars and old friends always get an answer: coax the calmest free resident over even if it was mid-look.
      if (this.rapportTier() === 'stranger' || this.rapportTier() === 'familiar') return 0;
      const fallback = this.fish.find(f => !f.leap && !f.hide);
      if (!fallback) return 0;
      this.clearMood(fallback);
      candidates.push(fallback);
    }
    const target = this.pointer.inside ? this.pointer : { x: 160, y: 150 };
    const count = candidates.length > 1 && this.hash01(candidates[0]!.id * 7.3 + this.lifeTime) > .45 ? 2 : 1;
    let greeted = 0;
    for (const fish of candidates.slice(0, count)) {
      const d = Math.hypot(target.x - fish.x, target.y - fish.y);
      const ox = d > .5 ? (target.x - fish.x) / d : Math.cos(fish.angle);
      const oy = d > .5 ? (target.y - fish.y) / d : Math.sin(fish.angle);
      fish.mood = 'greet';
      fish.moodState = {
        kind: 'greet', phase: 'greet-in', t: 0, until: GREET.flickDelay + GREET.flickSeconds + .7,
        side: 1, emitted: false, ox, oy, dist: GREET.approachDistance, reunion: true,
      };
      greeted++;
    }
    if (greeted) this.reunionCount++;
    return greeted;
  }
  /** Say hello to one resident from its name tag (or by keyboard). */
  greet(fishId: number): GreetOutcome {
    const fish = this.fish.find(f => f.id === fishId);
    if (!fish) return 'busy';
    if (fish.moodState?.kind === 'lookup' || fish.moodState?.kind === 'beg') {
      // Peering at the surface: it only glances at you, no tail flick and no cooldown.
      this.moodBubble(fish);
      return 'peering';
    }
    if (this.lifeTime < (fish.greetUntil ?? 0)) return 'annoyed';
    if (fish.leap || fish.hide || fish.target || fish.startle > 0 || (fish.moodState && fish.moodState.kind !== 'greet') || this.ceremony()) return 'busy';
    // Every tap on the same fish counts, even while it is still cooling down: three within 12 s is teasing.
    const log = (fish.greetLog ?? []).filter(t => this.lifeTime - t <= GREET.annoyWindow);
    log.push(this.lifeTime);
    fish.greetLog = log;
    if (log.length >= GREET.annoyHits) {
      // Teased once too often: swim off and refuse greetings for a while.
      fish.greetUntil = this.lifeTime + GREET.annoyHold;
      fish.greetLog = [];
      const p = this.pointer;
      const d = Math.hypot(fish.x - p.x, fish.y - p.y);
      const baseAngle = p.inside && d > .5 ? Math.atan2(fish.y - p.y, fish.x - p.x) : fish.angle + Math.PI;
      fish.fleeX = Math.cos(baseAngle); fish.fleeY = Math.sin(baseAngle);
      if (fish.moodState?.kind === 'greet') this.clearMood(fish);
      fish.startle = .22 + .04 * (fish.id % 3);
      fish.dartKick = true;
      fish.turnHold = 0;
      return 'annoyed';
    }
    if (this.lifeTime < (fish.greetReadyAt ?? 0)) return 'spacing';
    if (Math.floor(this.lifeTime) === this.lastGreetSecond) return 'spacing';
    const closeTier = this.rapportTier();
    const cooldown = closeTier === 'regular' || closeTier === 'oldFriend' ? GREET.cooldown / 2 : GREET.cooldown;
    fish.greetReadyAt = this.lifeTime + cooldown;
    this.lastGreetSecond = Math.floor(this.lifeTime);
    const p = this.pointer;
    const d = Math.hypot(p.x - fish.x, p.y - fish.y);
    const ox = p.inside && d > .5 ? (p.x - fish.x) / d : Math.cos(fish.angle);
    const oy = p.inside && d > .5 ? (p.y - fish.y) / d : Math.sin(fish.angle);
    fish.mood = 'greet';
    fish.moodState = {
      kind: 'greet', phase: 'greet-in', t: 0, until: GREET.flickDelay + GREET.flickSeconds + .7,
      side: 1, emitted: false, ox, oy, dist: GREET.approachDistance,
    };
    return 'greeted';
  }

  /** The koi's progress and the guardian dragon's lock, as last told to the pond. */
  setKoiState(seconds: number, unlocked: boolean): void {
    const before = koiStage(this.koiSeconds), was = koiQualified(this.koiSeconds);
    const lockChanged = unlocked !== this.unlocked;
    this.koiSeconds = Math.max(0, seconds); this.unlocked = unlocked;
    if (!this.unlocked) this.replayReady = false;
    // Unlocking lets a selected guardian dragon into the tank.
    if (lockChanged && this.selection.species.includes('dragon')) { this.cancelLeap(); this.fish = this.buildSchool(); return; }
    const koi = this.fish.find(fish => fish.koi);
    if (!koi) return;
    const stage = koiStage(this.koiSeconds);
    koi.koi = { seconds: this.koiSeconds, stage };
    koi.size = creatureDesign('koi', stage).size;
    if (stage !== before) this.events.push({ kind: 'koi-stage', stage });
    if (!was && koiQualified(this.koiSeconds)) this.events.push({ kind: 'koi-ready' });
  }
  /** The koi in the tank, if any. */
  koiInfo(): KoiBody | null { return this.fish.find(fish => fish.koi)?.koi ?? null; }
  /** The gate waits for a qualified koi only when the single dragon slot is still free. */
  gateReady(): boolean {
    const koi = this.koiInfo();
    return !!koi && (koiQualified(koi.seconds) || (this.replayReady && this.unlocked)) && !this.fish.some(fish => fish.dragon);
  }
  /** Permanently unlocked koi may be armed for a replay without resetting their normal growth progress. */
  setReplayReady(ready: boolean): void { this.replayReady = ready && this.unlocked; }
  /** True while a koi is leaping or the new dragon is still diving back in (the gate stays up for the whole ceremony). */
  ceremony(): boolean { return this.fish.some(fish => fish.leap); }
  /** The gate itself only appears for the leap/landing ceremony; readiness uses a compact prompt instead. */
  gateVisible(): boolean { return this.ceremony(); }
  /** Whether a koi has ever ascended (the guardian dragon is selectable). */
  isUnlocked(): boolean { return this.unlocked; }
  /** Events since the last call: stage-ups, the koi becoming ready, a cancelled leap, an ascension. */
  drainEvents(): PondEvent[] { const out = this.events; this.events = []; return out; }
  /** Summon the gate and begin the one-click leap sequence for a ready koi. */
  beginGateLeap(): TapOutcome {
    if (!this.gateReady()) return { kind: 'gate', action: 'none' };
    return this.tapGate();
  }
  /** Call a leaping koi back before it reaches the gate (the window was hidden, the shelf opened, …). */
  cancelLeap(): boolean {
    const koi = this.fish.find(fish => fish.koi && fish.leap);
    if (!koi) return false;
    koi.leap = null; koi.startle = 0;
    this.events.push({ kind: 'leap-cancelled' });
    return true;
  }
  /** Reduced motion: the pond does not step, so a started leap is settled at once (no arc, no fireworks). */
  finishLeapNow(): void {
    const koi = this.fish.find(fish => fish.koi && fish.leap);
    if (koi) this.evolve(koi);
    const dragon = this.fish.find(fish => fish.dragon && fish.leap);
    if (!dragon) return;
    const end = LEAP.at(LEAP.length);
    dragon.x = end.x; dragon.y = end.y; dragon.angle = end.angle;
    dragon.leap = null; dragon.speed = 30;
    if (dragon.dragon) dragon.dragon.coilIn = 12;
    this.pickGoal(dragon);
  }

  reset(): void {
    this.fish = this.buildSchool();
    this.pellets = []; this.ripples = []; this.bubbles = []; this.sparks = []; this.pops = []; this.taps = 0; this.bubbleClock = 0; this.sparkClock = 0;
    this.currentBubbleClock = 0; this.pressureBubbleClock = 0; this.clamBubbleClock = 0; this.heatVentClock.fill(0); this.heatVentNext = HEAT_VENTS.map(() => .4); this.lastHeatStage = 'normal'; this.stepSpawned = 0; this.lastReduced = false;
    this.habitat = null; this.shelterWeight = 1;
    this.spotBubbleClock = 0; this.lifeTime = 0; this.nextVisitAt = AMBIENT_FIRST_VISIT;
    this.rustle = 0; this.night = DAY_CLOCK;
    this.pointer = { x: 0, y: 0, speed: 0, inside: false, holdSeconds: 0, movedLx: 0, state: 'rest' };
    this.pointerInsideSeconds = 0; this.pointerBandSeconds = 0; this.pointerLastBand = 'rest'; this.pointerWasDart = false;
    this.nextCuriousAt = 0; this.nextEscortAt = 0; this.annoyedUntil = 0; this.dartHits = []; this.lastGreetSecond = -1;
    this.lanternBoostTtl = 0;
    this.period = 'day'; this.phase = phaseParams('day'); this.phaseFrom = this.phase; this.phaseTo = this.phase; this.phaseT = 1;
    this.reunionCount = 0;
    this.fedAgeSeconds = 0; this.nextLookAt = 75; this.nextBegAt = 90; this.begLog = [];
    this.weather = weatherParams('unknown'); this.weatherKey = ''; this.rainNext = 4; this.stormNext = 8; this.weatherBlendT = 0;
    this.swellTtl = 0;
    this.rapportValue = 0; this.nextProbeAt = 0;
    this.fireworks = []; this.bursts = []; this.events = [];
    this.replayReady = false;
    this.pillarRise = 0; this.pillarHold = 0;
  }

  private buildSchool(): Fish[] {
    const roster = residentRoster(this.selection, this.unlocked);
    const slots = rosterSlots(roster);
    let slot = 0;
    // The guardian dragon 阿曜 gets its wide central territory whenever the selection includes it.
    const residents = roster.map((kind, index) => {
      if (kind === 'dragon') return this.makeCreature('dragon', index, DRAGON_SLOT);
      const fish = this.makeCreature(kind, index, slots[slot++]!);
      if (kind === 'koi') { const stage = koiStage(this.koiSeconds); fish.koi = { seconds: this.koiSeconds, stage }; fish.size = creatureDesign('koi', stage).size; }
      return fish;
    });
    for (const fish of residents) this.applyAppearance(fish, this.appearances[fish.kind]);
    this.extras.forEach((extra, index) => {
      const lane: Slot = { home: [76 + (index * 74) % 174, 145 + (index % 2) * 34], orbit: [52, 34] };
      const fish = this.makeCreature(extra.kind, residents.length + index, lane);
      fish.size = Math.max(.45, Math.min(2.2, extra.size));
      fish.spriteId = extra.spriteId; fish.displayName = extra.name; fish.displayLatin = extra.latin ?? 'Species propria'; fish.displayBlurb = extra.blurb ?? '由你在这片水域里创造的居民。';
      residents.push(fish);
    });
    return residents;
  }

  private applyAppearance(fish: Fish, appearance?: ResidentAppearance): void {
    if (!appearance) return;
    fish.spriteId = appearance.spriteId;
    fish.displayName = appearance.name;
    if (appearance.latin) fish.displayLatin = appearance.latin;
    if (appearance.blurb) fish.displayBlurb = appearance.blurb;
    if (appearance.scale) {
      fish.size = Math.max(.45, Math.min(2.2, creatureDesign(fish.kind, fish.koi?.stage).size * appearance.scale));
      // Smaller residents turn and cruise a little faster; larger residents trade pace and
      // shelter access for presence. Default legacy residents have no appearance scale and
      // therefore keep their tuned movement exactly.
      fish.speed *= Math.max(.9, Math.min(1.06, 1.24 - appearance.scale * .24));
    }
  }

  private makeCreature(kind: CreatureKind, index: number, slot: Slot): Fish {
    const design = creatureDesign(kind);
    const [hx, hy] = slot.home; const [rx, ry] = slot.orbit;
    const big = design.size > 1.2;
    const angle = kind === 'dragon' ? (index % 2 === 0 ? -.1 : Math.PI + .1) : index % 2 === 0 ? (index % 4 === 0 ? -.16 : .14) : Math.PI + (index % 4 === 3 ? .15 : -.13);
    const fish: Fish = {
      id: this.next++, kind, x: hx, y: hy, angle, speed: (18 + design.speed * 7) * (big ? .92 : .8), size: design.size,
      beat: index * .67, intensity: .5, stage: 'calm', dir: Math.cos(angle) >= 0 ? 1 : -1, turnHold: 0,
      hx, hy, rx, ry, startle: 0, fleeX: 0, fleeY: 0, mood: 'none',
      gx: hx, gy: hy, goalTime: 0, goalN: index * 3 + 1,
      burstRate: .26 + (index % 5) * .017, burstOffset: (index * .381 + .13) % 1,
      hunger: .46 + ((index * 3 + 2) % 7) * .085, target: 0, hide: null,
      lift: null, liftCooldown: liftSpec(kind).cooldown * (.2 + (((index * 7 + 3) % 13) / 13) * .9),
    };
    if (kind === 'dragon') fish.dragon = this.makeDragonBody(fish);
    this.pickGoal(fish);
    return fish;
  }

  /** A fresh body for the dragon, already trailing behind the head in a lazy S. */
  private makeDragonBody(fish: Fish): DragonBody {
    const trail: DragonBody['trail'] = [];
    const dx = -Math.cos(fish.angle), dy = -Math.sin(fish.angle);
    for (let i = DRAGON_TRAIL_MAX - 1; i >= 0; i--) {
      const wob = Math.sin(i * .09) * 5 * Math.min(1, i / 40);
      trail.push({
        x: clamp(fish.x + dx * i - dy * wob, SWIM.xMin, SWIM.xMax),
        y: clamp(fish.y + dy * i + dx * wob, SWIM.yMin, SWIM.yMax),
        z: 1,
      });
    }
    const face: 1 | -1 = Math.cos(fish.angle) >= 0 ? 1 : -1;
    const pitch = clamp(Math.atan2(-Math.sin(fish.angle), Math.abs(Math.cos(fish.angle)) + .18), -DRAGON_HEAD_PITCH_MAX, DRAGON_HEAD_PITCH_MAX);
    return { trail, coilIn: COIL_FIRST, coil: null, wraps: 0, wave: 1, wavePhase: 0, px: fish.x, py: fish.y, headPitch: pitch, headFace: face, pose: null, poseFrame: -1 };
  }

  /** Send the dragon to wrap itself around a pillar. Visits alternate
   *  between a full climb and a full descent. */
  private startCoil(fish: Fish, pillar: number): void {
    const body = fish.dragon; if (!body) return;
    const def = this.pillars[pillar]; if (!def) return;
    fish.lift = null;
    const reach = def.halfWidth + DRAGON_BODY_RADIUS + .5;
    const foot = Math.min(def.bottom - 14, SWIM.yMax - 6);
    const ascending = body.wraps % 2 === 0;
    body.coil = {
      pillar,
      theta: Math.asin(clamp((fish.x - def.x) / reach, -1, 1)),
      // Start at the matching end so every visit travels the useful height of
      // the pillar. dir=1 moves toward smaller screen-y values (up the shaft).
      y: ascending ? foot : def.top + 16,
      dir: ascending ? 1 : -1,
      pitch: COIL_PITCH,
      time: 0,
      duration: COIL_TIME_MIN + ((fish.id * 7 + body.wraps * 3) % COIL_TIME_SPREAD),
      phase: 'wrap',
      turned: 0,
      rest: COIL_REST_MIN + ((fish.id * 3 + body.wraps * 5) % COIL_REST_SPREAD),
    };
    body.wraps++;
  }

  /** Top edge of the pillar part currently above the sand: the low ruin base while it is
   *  buried, growing up to the capital as 阿曜 pulls the shaft out (mirrors paintPillars). */
  private pillarVisibleTop(pillar: PillarDef): number {
    const r = clamp(this.pillarRise, 0, 1);
    if (r <= .01) return pillar.bottom - 4;
    const spriteH = pillar.bottom - pillar.top + 6;
    const visible = Math.max(1, Math.round(spriteH * r));
    return pillar.bottom + 3 - visible;
  }

  /** Hit area follows what is actually drawn, so open water above a buried ruin stays water. */
  private pillarAtLayout(x: number, y: number): PillarDef | null {
    for (const pillar of this.pillars) {
      if (Math.abs(x - pillar.x) > pillar.halfWidth + 5) continue;
      const top = Math.max(pillar.top - 2, this.pillarVisibleTop(pillar) - 2);
      if (y >= top && y <= pillar.bottom + 2) return pillar;
    }
    return null;
  }

  /** Distance from a resident to the vertical berth capsule around a pillar occupied by a coiling dragon. */
  private pillarBerth(def: PillarDef, size: number, x: number, y: number): { ox: number; oy: number; d: number; clear: number } {
    const py = clamp(y, def.top - 12, def.bottom + 4);
    const ox = x - def.x, oy = y - py;
    return { ox, oy, d: Math.hypot(ox, oy), clear: def.halfWidth + DRAGON_BODY_RADIUS + PILLAR_BERTH_PAD + Math.max(0, size - 1) * 8 };
  }

  /** Let go of the column and swim off on a fresh waypoint; the body unwinds by itself. */
  private endCoil(fish: Fish): void {
    const body = fish.dragon; if (!body?.coil) return;
    body.coil = null;
    body.coilIn = COIL_GAP_MIN + ((fish.id * 5 + body.wraps * 11) % COIL_GAP_SPREAD);
    this.pickGoal(fish);
  }

  /** The dragon's spine for this frame: its head path resampled at even spacing, plus the travelling wave. */
  private dragonPose(fish: Fish): DragonPose {
    const body = fish.dragon!;
    if (body.pose && body.poseFrame === this.frame) return body.pose;
    const pts = body.trail; const nodes: DragonNode[] = [];
    const attached = !!body.coil && body.coil.turned > 0;
    let cx = fish.x, cy = fish.y, cz = attached ? Math.cos(body.coil!.theta) : 1;
    let k = pts.length - 1, acc = 0, next = 0;
    const need = (i: number): number => DRAGON_NECK_GAP + i * DRAGON_SPACING;
    while (next < DRAGON_SEGMENTS && k >= 0) {
      const q = pts[k]!; const seg = Math.hypot(q.x - cx, q.y - cy);
      while (next < DRAGON_SEGMENTS && need(next) <= acc + seg) {
        const f = seg > 1e-6 ? (need(next) - acc) / seg : 0;
        nodes.push({ x: cx + (q.x - cx) * f, y: cy + (q.y - cy) * f, z: f < .5 ? cz : q.z });
        next++;
      }
      acc += seg; cx = q.x; cy = q.y; cz = q.z; k--;
    }
    while (next < DRAGON_SEGMENTS) { nodes.push({ x: cx, y: cy, z: cz }); next++; }
    // Shoves from other fish, and the 1px steps the trail is recorded in, would travel down the
    // body as small kinks and jerk the tail about. Three passes of 1-2-1 smoothing iron out
    // anything shorter than a few pixels; the swimming wave (wavelength ~76px) is untouched.
    const smx = nodes.map(n => n.x), smy = nodes.map(n => n.y);
    for (let pass = 0; pass < 3; pass++) {
      const px = smx.slice(), py = smy.slice();
      for (let i = 1; i < nodes.length - 1; i++) {
        smx[i] = (px[i - 1]! + 2 * px[i]! + px[i + 1]!) * .25;
        smy[i] = (py[i - 1]! + 2 * py[i]! + py[i + 1]!) * .25;
      }
    }
    for (let i = 0; i < nodes.length; i++) { nodes[i]!.x = smx[i]!; nodes[i]!.y = smy[i]!; }
    // A snake does not swing its tail: a wave leaves the neck and grows as it runs to the tail tip,
    // and it is the wave — not the head — that pushes the animal forward. The pond advances
    // `wavePhase` with the swimming speed, so the body always slides along its own wave.
    //
    // The normals are taken from the straight spine BEFORE any offset is applied. Reading them
    // off the already-bent nodes would feed each offset into its neighbour's tangent — with a
    // 7px wave on a 2px spine that feeds back into a spinning tail tip turning several times a
    // second, which no animal can do.
    const last = nodes.length - 1;
    const nx: number[] = [], ny: number[] = [];
    for (let i = 0; i < nodes.length; i++) {
      const a = nodes[Math.max(0, i - 1)]!, b = nodes[Math.min(last, i + 1)]!;
      const tx = b.x - a.x, ty = b.y - a.y; const tl = Math.hypot(tx, ty) || 1;
      nx.push(-ty / tl); ny.push(tx / tl);
    }
    for (let i = 0; i < nodes.length; i++) {
      const grow = i / last;
      const off = (DRAGON_WAVE_MIN + DRAGON_WAVE_MAX * grow) * body.wave * Math.sin(body.wavePhase - i * DRAGON_WAVE_K);
      const node = nodes[i]!;
      node.x += nx[i]! * off; node.y += ny[i]! * off;
    }
    // The head follows the neck: it nods with the first bend of the wave instead of pointing
    // rigidly along the swim heading, which is what makes a snake read as alive. Perched on a
    // pillar it also looks around the tank with a slow nod, like a cat on a branch.
    //
    // The pose itself comes from the visual posture (headPitch + headFace) rather than the raw
    // 3D swimming heading: around a pillar the screen tangent sweeps a full circle, which would
    // roll the upright side-view head through vertical and flip its antlers. Pitch is capped and
    // the face mirrors left/right instead, so the head stays a readable profile throughout the wrap.
    const n0 = nodes[0]!, n4 = nodes[Math.min(last, 4)]!;
    let yaw = Math.atan2(n0.y - n4.y, n0.x - n4.x) - fish.angle;
    while (yaw > Math.PI) yaw -= TAU; while (yaw < -Math.PI) yaw += TAU;
    const perched = body.coil?.phase === 'rest' ? Math.sin(this.sway * .9) * .22 : 0;
    const pitch = clamp(body.headPitch + clamp(yaw, -.28, .28) + perched, -DRAGON_HEAD_PITCH_MAX, DRAGON_HEAD_PITCH_MAX);
    const face = body.headFace;
    const headZ = attached ? Math.cos(body.coil!.theta) : 1;
    body.pose = {
      nodes,
      angle: face === 1 ? -pitch : Math.PI + pitch,
      headZ, time: this.sway,
      pillarX: body.coil ? this.pillars[body.coil.pillar]?.x ?? null : null,
      facing: face === 1,
    };
    body.poseFrame = this.frame;
    return body.pose;
  }

  /** The guardian dragon's spine this frame, or null when it is not in the tank (previews and tests). */
  dragonSpine(): readonly DragonNode[] | null {
    const dragon = this.fish.find(fish => fish.dragon);
    return dragon ? this.dragonPose(dragon).nodes : null;
  }

  /** Begin a voluntary excursion into the transparent band above the tank. */
  private startLift(fish: Fish): void {
    if (fish.hide || fish.leap || fish.dragon?.coil) { fish.liftCooldown = 3; return; }
    const spec = liftSpec(fish.kind);
    const design = creatureDesign(fish.kind);
    const rideSpeed = Math.max(11, (18 + design.speed * 7) * .62);
    const travel = Math.max(3.2, (Math.max(0, fish.y + 18)) / rideSpeed);
    fish.lift = { leaving: false, until: this.lifeTime + travel + spec.play, dir: fish.x > LOGICAL_W / 2 ? -1 : 1 };
    this.pickGoal(fish);
  }

  /** True once every point of the dragon's spine has sunk back below the waterline; a pillar wrap
   *  started while the tail still hangs in the band would drag the body out as a straight line. */
  private dragonBodyInWater(body: DragonBody): boolean {
    for (const point of body.trail) if (point.y < 2) return false;
    return true;
  }

  /** Pick a fresh far-away waypoint inside this fish's home territory (deterministic, no RNG).
   *  Several candidates are sampled and the farthest wins, so swims are long lazy arcs
   *  across the territory instead of tiny hops that would flip facing every couple of seconds.
   *  A long-bodied swimmer also prefers what lies ahead of it: doubling back would fold the
   *  whole animal into a tight C, which is exactly what a snake never does. */
  private pickGoal(fish: Fish): void {
    if (fish.lift?.leaving) {
      if (fish.kind === 'dragon') {
        // Dive well ahead in the direction it was gliding, landing inside the tank's open water:
        // a wide diagonal re-entry, never a plumb line and never scraping along a side wall.
        fish.gx = clamp(fish.x + fish.lift.dir * 96, 78, LOGICAL_W - 78);
        fish.gy = SWIM.yMin + 16;
        fish.goalTime = 12;
        return;
      }
      // Return through the nearest part of the waterline. A far-side patrol goal
      // can keep a large swimmer in the loft past its exit timer.
      fish.gx = clamp(fish.x + Math.cos(fish.angle) * 48, 40, LOGICAL_W - 40);
      fish.gy = SWIM.yMin + 34;
      fish.goalTime = 8;
      return;
    }
    if (fish.lift && !fish.lift.leaving) {
      // The dragon steers its own one-way glide across the band (see step), not point-to-point hops.
      if (fish.kind === 'dragon') { fish.goalTime = 4; return; }
      // While playing above the tank, wander from one airy waypoint to another across the band.
      fish.goalN++;
      const h1 = Math.sin(fish.id * 12.9898 + fish.goalN * 78.233 + 1.7) * 43758.5453;
      const h2 = Math.sin(fish.id * 39.346 + fish.goalN * 11.135 + 4.2) * 23421.631;
      const r1 = h1 - Math.floor(h1), r2 = h2 - Math.floor(h2);
      const pad = Math.max(0, fish.size - 1) * 8;
      const yTop = -LOFT_LOGICAL + 12 + pad;
      const yBottom = -8 - pad * .3;
      fish.gx = 40 + r1 * (LOGICAL_W - 80);
      fish.gy = yTop + r2 * Math.max(2, yBottom - yTop);
      fish.goalTime = 5.5;
      return;
    }
    let bestX = fish.gx, bestY = fish.gy, bestScore = -Infinity;
    // Dawn lifts the whole cruise band (goals and the upper soft wall), not just the goal shift.
    const lift = Math.min(0, this.phase.heightBias);
    const yLo = clamp(SWIM.yMin + 16 + lift, SWIM.yMin + 6, SWIM.yMax - 24), yHi = SWIM.yMax - 24;
    const dragon = fish.kind === 'dragon';
    const hx0 = Math.cos(fish.angle), hy0 = Math.sin(fish.angle);
    for (let attempt = 0; attempt < (dragon ? 5 : 3); attempt++) {
      fish.goalN++;
      const h1 = Math.sin(fish.id * 12.9898 + fish.goalN * 78.233 + 1.7) * 43758.5453;
      const h2 = Math.sin(fish.id * 39.346 + fish.goalN * 11.135 + 4.2) * 23421.631;
      const r1 = h1 - Math.floor(h1), r2 = h2 - Math.floor(h2);
      const gx = clamp(fish.hx + (r1 * 2 - 1) * fish.rx, 36, 284);
      const gy = clamp(fish.hy + (r2 * 2 - 1) * fish.ry, yLo, yHi);
      const vx = gx - fish.x, vy = gy - fish.y; const dist = Math.hypot(vx, vy);
      const ahead = dist > 1 ? (vx * hx0 + vy * hy0) / dist : 0;
      // A long dragon avoids doubling back on itself: a goal behind it only wins when nothing ahead is worth swimming to.
      const score = dragon ? dist * (ahead > 0 ? .5 + .5 * ahead : .1) : dist;
      if (score > bestScore) { bestScore = score; bestX = gx; bestY = gy; }
    }
    // Day-period baseline: dawn lifts the cruise, dusk leans toward the reef side (plus the night lamp pull after dark).
    const phase = this.phase;
    if (phase.reefWeight > 0) {
      bestX += (REEF_ANCHOR.x - bestX) * phase.reefWeight * .45;
      bestY += (REEF_ANCHOR.y - bestY) * phase.reefWeight * .55;
    }
    if (phase.heightBias !== 0) bestY = clamp(bestY + phase.heightBias, yLo, yHi);
    // Weather baseline: clear lifts, fog hugs the reef, snow sinks toward the warm lamp, wind pushes downwind.
    const weather = this.weather;
    if (weather.active) {
      if (weather.lift !== 0) bestY = clamp(bestY + weather.lift, yLo, yHi);
      if (weather.fogCreep > 0) {
        bestX += (REEF_ANCHOR.x - bestX) * weather.fogCreep * .35;
        bestY += (REEF_ANCHOR.y - bestY) * weather.fogCreep * .45;
      }
      if (weather.snowSink > 0) {
        bestY = clamp(bestY + weather.snowSink, yLo, yHi);
        bestX += (LAMP_POOL.x - bestX) * .12; bestY += (LAMP_POOL.y - bestY) * .1;
      }
      if (weather.windDrift !== 0) bestX = clamp(bestX + weather.windDrift, 36, 284);
    }
    // While weather is clearing or rolling in, the school drifts up a few pixels over the six seconds.
    if (this.weatherBlendT > 0) bestY = clamp(bestY - (this.weatherBlendT / 6) * 8, yLo, yHi);
    // A writing swell lets the school cruise a little lower and calmer.
    if (this.swellTtl > 0) bestY = clamp(bestY + 8, yLo, yHi);
    // At night the lamp's light pool gently draws cruising goals toward the upper-right water
    // below the lamp (never overrides food, hiding or the pointer; never pulls fish to the top edge).
    if (this.night.mix >= .5) {
      bestX += (LAMP_POOL.x - bestX) * .15;
      bestY += (LAMP_POOL.y - bestY) * .15;
    }
    fish.gx = bestX; fish.gy = bestY;
    fish.goalTime = 6.0 + (((fish.id * 7 + fish.goalN * 3) % 4) * .7);
  }

  feed(count = 4): void {
    this.clearPointerMoods(); this.clearFeedingMoods();
    const room = Math.max(0, 14 - this.pellets.length);
    const n = Math.min(count, room);
    for (let i = 0; i < n; i++) {
      const id = this.next++;
      // A small pinch: each pellet sinks slowly with its own lazy sway and a slightly different pace,
      // so fish can pick them off mid-water before any reach the reef.
      const x = clamp(160 + (i - (count - 1) / 2) * 12 + ((id * 7) % 5) - 2, 48, 272);
      this.pellets.push({
        id, kind: 'normal', x, y: 61 + i * 2.5, rest: false, age: 0, restAge: 0,
        vy: PELLET_START_VY + (id % 3), phase: id * 1.37, drift: Math.sin(id * 2.1) * 4,
      });
    }
    if (n > 0) this.ripples.push({ x: 160, y: 62, age: 0, size: 12 });
  }

  /** One special glowing pellet for a completed Tide Focus session. */
  feedGolden(): boolean {
    this.clearPointerMoods(); this.clearFeedingMoods();
    if (this.pellets.some(p => p.kind === 'golden')) return false;
    const id = this.next++;
    this.pellets.push({
      id, kind: 'golden', x: 160, y: 58, rest: false, age: 0, restAge: 0,
      vy: PELLET_START_VY * .55, phase: id * 1.37, drift: Math.sin(id * 2.1) * 2,
    });
    this.ripples.push({ x: 160, y: 62, age: 0, size: 18 });
    return true;
  }

  /** Tiny cyan plankton dropped after an aggregate copy milestone. */
  feedPlankton(count = 1): boolean {
    this.clearPointerMoods(); this.clearFeedingMoods();
    if (this.pellets.some(p => p.kind === 'plankton')) return false;
    const glow = this.night.mix >= .5;
    const n = Math.min(3, Math.max(1, Math.floor(count)));
    for (let i = 0; i < n; i++) {
      const id = this.next++;
      let x = 116 + (id * 37 % 88) + (i - (n - 1) / 2) * 14;
      if (this.swellTtl > 0) x = 160 + (x - 160) * .35; // swell drop lands centred
      this.pellets.push({ id, kind: 'plankton', glow, x: clamp(x, 40, 280), y: 58, rest: false, age: 0, restAge: 0, vy: PELLET_START_VY * .28, phase: id * 1.37, drift: Math.sin(id * 2.1) * 6 });
    }
    this.ripples.push({ x: 160, y: 62, age: 0, size: 8, glow });
    return true;
  }

  /** Match hungry fish to food: only a handful of keen fish get a target, falling pellets are
   *  preferred, and each fish keeps its target while it is still the best bid (hysteresis). */
  private claimFood(): Map<number, Pellet> {
    const claims = new Map<number, Pellet>();
    if (this.pellets.length === 0) {
      for (const fish of this.fish) fish.target = 0;
      return claims;
    }
    const bids: { fish: Fish; food: Pellet; score: number }[] = [];
    for (const fish of this.fish) {
      if (fish.startle > 0 || fish.hide || fish.leap) continue;
      for (const food of this.pellets) {
        const golden = food.kind === 'golden', plankton = food.kind === 'plankton';
        const scrounging = food.rest && food.restAge > REST_PATIENCE;
        const need = golden ? .04 : plankton ? .08 : scrounging ? HUNGER_SCROUNGE : HUNGER_SEEK;
        if (fish.hunger <= need) continue;
        const d = Math.hypot(food.x - fish.x, food.y - fish.y);
        const notice = golden ? 230 : plankton ? 175 : 118 + fish.hunger * 68 + (fish.size - 1) * 32 + (scrounging ? 46 : 0);
        if (d > notice) continue;
        // falling pellets draw first; a pellet that has waited on the reef becomes steadily easier
        const restPenalty = food.rest ? Math.max(0, 48 - Math.max(0, food.restAge - 1.2) * 10) : 0;
        const loyalty = fish.target === food.id ? -26 : 0;
        bids.push({ fish, food, score: d + restPenalty + loyalty - fish.hunger * 34 });
      }
    }
    // The guardian dragon is gracious: it yields to the small fry when they are
    // genuinely competing for the same pellets, but happily clears the tank on
    // its own (single dragon, or leftovers nobody else wants) without hesitating.
    const contested = new Set(bids.filter(b => b.fish.kind !== 'dragon').map(b => b.food.id));
    for (const bid of bids) if (bid.fish.kind === 'dragon' && contested.has(bid.food.id)) bid.score += 22;
    bids.sort((a, b) => a.score - b.score || a.fish.id - b.fish.id || a.food.id - b.food.id);
    const taken = new Set<number>();
    const hasGolden = this.pellets.some(food => food.kind === 'golden');
    const limit = Math.min(hasGolden ? 4 : MAX_FORAGERS, this.pellets.length);
    for (const bid of bids) {
      if (claims.size >= limit) break;
      if (claims.has(bid.fish.id) || taken.has(bid.food.id)) continue;
      claims.set(bid.fish.id, bid.food);
      taken.add(bid.food.id);
    }
    for (const fish of this.fish) fish.target = claims.get(fish.id)?.id ?? 0;
    return claims;
  }

  private swallow(fish: Fish, food: Pellet): void {
    this.pellets = this.pellets.filter(p => p !== food);
    this.ripples.push({ x: food.x, y: food.y, age: 0, size: 6 });
    this.addBubble(food.x + 2, food.y - 5, Math.random() < .3 ? 2 : 1, 'breath');
    fish.hunger = Math.max(0, fish.hunger - BITE_HUNGER);
    fish.target = 0;
    fish.speed *= .55;
    // Any single eaten pellet clears the feeding clock and the look-up / beg mood; a little thank-you flick follows.
    this.fedAgeSeconds = 0;
    this.clearFeedingMoods();
    fish.intensity = Math.max(fish.intensity, .9);
    this.moodBubble(fish);
    if (food.kind === 'golden') {
      this.ripples.push({ x: food.x, y: food.y, age: 0, size: 16 });
      for (let i = 0; i < 10; i++) this.sparks.push({ x: food.x + (i % 5) - 2, y: food.y + Math.floor(i / 5) - 1, age: 0, life: .55 + (i % 3) * .12, drift: (i % 2 ? 1 : -1) * (4 + i) });
      this.events.push({ kind: 'golden-eaten' });
    } else if (food.kind === 'plankton') {
      this.events.push({ kind: 'plankton-eaten' });
      if (food.glow) {
        // Glowing plankton lights the tail for 20 s; at most three glowing tails at once (oldest gives way).
        let glowing = 0, oldest: Fish | null = null, oldestTtl = Infinity;
        for (const other of this.fish) {
          if (other === fish || (other.glowTtl ?? 0) <= 0) continue;
          glowing++;
          if (other.glowTtl! < oldestTtl) { oldestTtl = other.glowTtl!; oldest = other; }
        }
        if (glowing >= 3 && oldest) oldest.glowTtl = 0;
        fish.glowTtl = 20;
      }
    }
  }

  /** The resident currently claiming a spot (including one still swimming in or out). */
  private claimantOf(spotId: SpotId): Fish | null {
    for (const fish of this.fish) if (fish.hide?.spot === spotId) return fish;
    return null;
  }

  /** The resident actually resting in a spot (excludes one on its way out). */
  spotOccupant(spotId: SpotId): Fish | null {
    for (const fish of this.fish) {
      const hide = fish.hide;
      if (hide && hide.spot === spotId && hide.phase !== 'out') return fish;
    }
    return null;
  }

  /** 0..1 peek pulse for the resident tucked in a spot: it leans toward the doorway every few seconds. */
  peekAt(spotId: SpotId): number {
    const fish = this.spotOccupant(spotId);
    return fish ? this.peekPulse(fish) : 0;
  }

  private peekPulse(fish: Fish): number {
    const hide = fish.hide;
    if (!hide || hide.phase !== 'inside') return 0;
    const cycle = (((this.sway * .42 + fish.id * .37) % 1) + 1) % 1;
    return cycle < .32 ? Math.sin((cycle / .32) * Math.PI) : 0;
  }

  /** Logical-pixel offset applied to a tucked resident while it peeks toward the doorway. */
  private peekOffset(fish: Fish, spot: SpotDef): { x: number; y: number } {
    const pulse = this.peekPulse(fish);
    if (pulse <= 0) return { x: 0, y: 0 };
    const dx = spot.entry[0] - spot.anchor[0], dy = spot.entry[1] - spot.anchor[1];
    const d = Math.hypot(dx, dy) || 1;
    const reach = spot.kind === 'perch' ? 1.6 : 2.6;
    return { x: (dx / d) * reach * pulse, y: (dy / d) * reach * pulse };
  }

  /** True when a resident in this spot is drawn behind the scenery (cave mouth or kelp blades). */
  private tucked(fish: Fish, spot: SpotDef): boolean {
    const hide = fish.hide;
    if (!hide || !spot.tucks) return false;
    if (hide.phase === 'inside') return true;
    return Math.hypot(fish.x - spot.anchor[0], fish.y - spot.anchor[1]) < 16;
  }

  private bubblesAt(x: number, y: number, count = 2): void {
    for (let i = 0; i < count; i++) this.addBubble(x + (i - (count - 1) / 2) * 4, y - i * 2, i === 0 && count > 1 ? 2 : 1);
  }

  /** Start a resident on its way to a spot: 'hide' (startled) or 'visit' (invited). */
  private assignSpot(fish: Fish, spot: SpotDef, mode: HideMode, timer: number, grace: number): void {
    fish.hide = { spot: spot.id, mode, phase: 'to', timer, age: 0, grace, throughEntry: false };
    fish.target = 0; fish.startle = 0;
    if (spot.id === 'kelp') this.rustle = Math.max(this.rustle, .75);
  }

  /** A free spot where this fish could shelter right now, preferring the closest doorway. */
  private freeShelter(fish: Fish, reach: number): SpotDef | null {
    let best: SpotDef | null = null, bestD = Infinity;
    for (const spot of SPOTS) {
      if (!spot.tucks || fish.size > spot.maxSize || this.claimantOf(spot.id)) continue;
      const d = Math.hypot(fish.x - spot.entry[0], fish.y - spot.entry[1]);
      if (d <= reach && d < bestD) { bestD = d; best = spot; }
    }
    return best;
  }

  focusNearest(x: number, y: number): { name: string; latin: string; blurb: string; koi?: KoiBody | null; gate?: boolean; fishId?: number; mood?: 'lookup' | 'beg' } {
    const spot = spotAt(x, y);
    if (spot) {
      const occupant = this.spotOccupant(spot.id);
      if (!occupant) return { name: spot.label, latin: spot.latin, blurb: spot.blurb };
      const design = creatureDesign(occupant.kind);
      const occupantName = occupant.displayName ?? design.name;
      return {
        name: `${spot.label} · ${occupantName}`,
        latin: spot.latin,
        blurb: `${occupantName}正待在${spot.label}里。${occupant.displayBlurb ?? spot.blurb}`,
      };
    }
    const pillar = this.pillarAtLayout(x, y);
    if (pillar) return { name: pillar.label, latin: pillar.latin, blurb: pillar.blurb };
    const koi = this.koiInfo();
    if (koi && this.gateVisible() && gateAt(x, y)) return { name: GATE.label, latin: GATE.latin, blurb: GATE.blurb, koi, gate: true };
    let best = this.fish[0]!; let distance = Infinity;
    for (const fish of this.fish) { const d = Math.hypot(fish.x - x, fish.y - y); if (d < distance) { distance = d; best = fish; } }
    const design = creatureDesign(best.kind, best.koi?.stage);
    const found = { ...design, name: best.displayName ?? design.name, latin: best.displayLatin ?? design.latin, blurb: best.displayBlurb ?? design.blurb, fishId: best.id };
    const mood = best.mood === 'lookup' || best.mood === 'beg' ? { mood: best.mood } : {};
    return best.koi ? { ...found, ...mood, koi: best.koi } : { ...found, ...mood };
  }

  /** Tap the water (ripple, bubbles, startle; nearby fish may dart into a free shelter), a scenery spot, a pillar or the gate. */
  tap(x: number, y: number): TapOutcome {
    const spot = spotAt(x, y);
    if (spot) return this.tapSpot(spot);
    if (this.gateVisible() && gateAt(x, y)) return this.beginGateLeap();
    const pillar = this.pillarAtLayout(x, y);
    if (pillar) return this.tapPillar(pillar, y);
    const nightGlow = this.night.mix >= .5;
    this.ripples.push({ x, y, age: 0, size: 15, glow: nightGlow || undefined });
    this.taps++;
    // Tapping the water takes priority over pointer play: nearby curiosity is dropped and the hold restarts.
    this.pointer.holdSeconds = 0; this.pointerBandSeconds = 0; this.nextCuriousAt = this.lifeTime + 1.2;
    for (let i = 0; i < 3; i++) {
      if (nightGlow) this.addBubble(x + (i - 1) * 5, y + (i % 2) * 3, 1, 'user', { glow: true, tint: 'mint' });
      else this.addBubble(x + (i - 1) * 5, y + (i % 2) * 3);
    }
    if (Math.hypot(x - SPOT_BY_ID.kelp.hit.x, y - SPOT_BY_ID.kelp.hit.y) < 42) this.rustle = Math.max(this.rustle, .8);
    let hid: { name: string; spot: SpotId } | undefined;
    for (const fish of this.fish) {
      if (fish.leap) continue;
      const reach = 56 + (fish.size - 1) * 16;
      const dx = fish.x - x, dy = fish.y - y; const d = Math.hypot(dx, dy);
      if (d < reach) {
        const nearby = fish.moodState;
        if (nearby && (nearby.kind === 'curious' || nearby.kind === 'escort' || nearby.kind === 'greet' || nearby.kind === 'lookup' || nearby.kind === 'beg')) this.clearMood(fish);
        // A frightened little resident near a free shelter darts into it instead of just fleeing.
        if (!fish.hide) {
          const shelter = this.freeShelter(fish, HIDE_SEEK);
          if (shelter) {
            this.assignSpot(fish, shelter, 'hide', HIDE_TIME_MIN + (fish.id % 4) * .4, HIDE_GRACE);
            if (!hid) hid = { name: fish.displayName ?? creatureDesign(fish.kind).name, spot: shelter.id };
            continue;
          }
        }
        // startle away from the tap; back off with a little sideways arc
        const nx = d > .5 ? dx / d : Math.cos(fish.angle), ny = d > .5 ? dy / d : Math.sin(fish.angle);
        const side = fish.id % 2 === 0 ? 1 : -1; const arc = .35 * side;
        fish.fleeX = nx * Math.cos(arc) - ny * Math.sin(arc);
        fish.fleeY = nx * Math.sin(arc) + ny * Math.cos(arc);
        fish.startle = (.65 + (fish.id % 3) * .12) * this.nightFactor();
        fish.turnHold = 0;
      }
    }
    return hid ? { kind: 'water', hid } : { kind: 'water' };
  }

  /** Tap the Dragon Gate: the koi leaps if it has been raised long enough and nothing is in the way. */
  private tapGate(): TapOutcome {
    this.ripples.push({ x: 160, y: 20, age: 0, size: 9 });
    const koi = this.fish.find(fish => fish.koi);
    if (!koi?.koi) return { kind: 'gate', action: 'none' };
    if (this.fish.some(fish => fish.dragon)) return { kind: 'gate', action: 'dragon' };
    if (!koiQualified(koi.koi.seconds) && !(this.replayReady && this.unlocked)) return { kind: 'gate', action: 'young', seconds: koi.koi.seconds };
    if (koi.leap) return { kind: 'gate', action: 'leaping' };
    const hide = koi.hide;
    if (koi.startle > 0 || hide) return { kind: 'gate', action: 'hiding' };
    koi.hide = null; koi.target = 0; koi.startle = 0; koi.lift = null;
    koi.leap = { phase: 'approach', t: 0 };
    return { kind: 'gate', action: 'leap' };
  }

  /** Tap a scenery spot: poke an occupant out, or invite the nearest eligible resident to occupy it. */
  private tapSpot(spot: SpotDef): TapOutcome {
    this.ripples.push({ x: spot.hit.x, y: spot.hit.y, age: 0, size: 11 });
    this.bubblesAt(spot.entry[0], spot.entry[1] - 2, 3);
    if (spot.id === 'kelp') this.rustle = 1;
    const claim = this.claimantOf(spot.id);
    if (claim && claim.hide) {
      const name = claim.displayName ?? creatureDesign(claim.kind).name;
      const hide = claim.hide;
      if (hide.phase === 'out') return { kind: 'spot', spot: spot.id, action: 'leaving', occupant: name };
      if (hide.phase === 'to') return { kind: 'spot', spot: spot.id, action: 'wait', occupant: name };
      hide.phase = 'out'; hide.throughEntry = false; hide.timer = 0;
      return { kind: 'spot', spot: spot.id, action: 'poke', occupant: name };
    }
    const candidates = this.fish.filter(fish => !fish.hide && !fish.leap && !fish.lift && fish.startle <= 0 && fish.size <= spot.maxSize);
    if (!candidates.length) {
      let nearest: Fish | null = null, bestD = Infinity;
      for (const fish of this.fish) {
        const d = Math.hypot(fish.x - spot.entry[0], fish.y - spot.entry[1]);
        if (d < bestD) { bestD = d; nearest = fish; }
      }
      return { kind: 'spot', spot: spot.id, action: 'none', blocked: nearest ? (nearest.displayName ?? creatureDesign(nearest.kind).name) : undefined };
    }
    candidates.sort((a, b) => {
      const da = Math.hypot(a.x - spot.entry[0], a.y - spot.entry[1]) + (a.target ? 40 : 0);
      const db = Math.hypot(b.x - spot.entry[0], b.y - spot.entry[1]) + (b.target ? 40 : 0);
      return da - db || a.id - b.id;
    });
    const fish = candidates[0]!;
    this.assignSpot(fish, spot, 'visit', VISIT_TIME_MIN + (fish.id % 3) * .8, HIDE_GRACE + .3);
    return { kind: 'spot', spot: spot.id, action: 'called', occupant: fish.displayName ?? creatureDesign(fish.kind).name };
  }

  /** Tap a pillar: the guardian dragon comes over and wraps itself around that column. */
  private tapPillar(pillar: PillarDef, y: number): TapOutcome {
    const at = clamp(y, pillar.top + 4, pillar.bottom - 6);
    this.ripples.push({ x: pillar.x, y: at, age: 0, size: 11 });
    this.bubblesAt(pillar.x, at, 3);
    const dragon = this.fish.find(f => f.dragon);
    if (!dragon) return { kind: 'pillar', pillar: pillar.id, action: 'none' };
    if (dragon.hide) return { kind: 'pillar', pillar: pillar.id, action: 'none' };
    dragon.startle = 0; dragon.target = 0;
    this.startCoil(dragon, this.pillars.indexOf(pillar));
    return { kind: 'pillar', pillar: pillar.id, action: 'summoned' };
  }

  /** Count bubbles from one source, used by the per-source budgets. */
  private bubbleCount(source: BubbleSource): number {
    let count = 0;
    for (const bubble of this.bubbles) if (bubble.source === source) count++;
    return count;
  }
  private bubbleEmitterCount(source: BubbleSource, emitterId: string): number {
    let count = 0;
    for (const bubble of this.bubbles) if (bubble.source === source && bubble.emitterId === emitterId) count++;
    return count;
  }

  /** Evict the oldest environment bubble; user bubbles are never evicted. */
  private evictOldestEnv(): boolean {
    let index = -1, oldest = -1;
    for (let i = 0; i < this.bubbles.length; i++) {
      const bubble = this.bubbles[i]!;
      if (bubble.source !== 'user' && bubble.age > oldest) { oldest = bubble.age; index = i; }
    }
    if (index < 0) return false;
    this.bubbles.splice(index, 1);
    return true;
  }

  /**
   * BubbleDirector gate. Environment bubbles respect the softer target (56,
   * reduced 24) and the per-frame spawn budget; user bubbles can temporarily
   * push the pool past the target up to the hard cap (64, reduced 24).
   */
  private spawnBubble(bubble: Omit<Bubble, 'age'>): boolean {
    const reduced = this.lastReduced;
    const hardCap = reduced ? 24 : 64;
    const envTarget = reduced ? 24 : 56;
    const user = bubble.source === 'user';
    if (!user && this.stepSpawned >= 4) return false;
    if (this.bubbles.length >= hardCap) {
      if (!this.evictOldestEnv()) return false;
    } else if (!user && this.bubbles.length >= envTarget) {
      if (!this.evictOldestEnv()) return false;
    }
    this.bubbles.push({ ...bubble, age: 0 });
    if (!user) this.stepSpawned++;
    return true;
  }

  private addBubble(x: number, y: number, size: number = Math.random() < .3 ? 2 : 1, source: BubbleSource = 'user', extra: Partial<Bubble> = {}): void {
    const rounded = size >= 3 ? 3 : size >= 2 ? 2 : 1;
    this.spawnBubble({
      x, y, vx: 0, vy: 13 + Math.random() * 10, wobble: Math.random() * TAU,
      size: rounded, life: source === 'heat' ? 2.8 : 1.6 + Math.random() * 1.2,
      source, tint: source === 'user' || source === 'breath' ? 'pale' : undefined,
      ...extra,
    });
  }

  /** A ring + a few splash pixels on the water line; drawn by paintWaterFront. */
  private popBubble(x: number, size: number): void {
    if (this.pops.length > 40) this.pops.shift();
    this.pops.push({ x, y: WATER_SURFACE_Y, age: 0, life: .3 + Math.random() * .2, size, seed: Math.floor(Math.random() * 997) });
  }

  /** Every so often, one idle resident drifts over to a free spot for a short rest. */
  private maybeAmbientVisit(): void {
    if (this.lifeTime < this.nextVisitAt) return;
    const spot = SPOTS.find(s => !this.claimantOf(s.id));
    if (spot) {
      const heat = this.habitat?.heat.stage ?? 'normal';
      const pressure = this.habitat?.pressure.stage ?? 'normal';
      const octoBias = 1 + (heat === 'hot' ? .6 : heat === 'boiling' ? 1.2 : 0) + (pressure === 'tight' ? .6 : pressure === 'critical' ? 1.5 : 0);
      let best: Fish | null = null, bestD = Infinity;
      for (const fish of this.fish) {
        if (fish.hide || fish.leap || fish.lift || fish.startle > 0 || fish.target !== 0 || fish.size > spot.maxSize) continue;
        const distance = Math.hypot(fish.x - spot.entry[0], fish.y - spot.entry[1]);
        // Under pressure/heat an octopus is more willing to seek shelter; distance still matters.
        const d = fish.kind.startsWith('octo-') ? distance / octoBias : distance;
        if (d < bestD) { bestD = d; best = fish; }
      }
      if (best) this.assignSpot(best, spot, 'visit', VISIT_TIME_MIN + (best.id % 3) * .8, HIDE_GRACE + .3);
    }
    const spread = (Math.floor(this.nextVisitAt * 7 + 3) % 17);
    // shelterWeight only shortens the gap between voluntary visits; user invitations are untouched.
    this.nextVisitAt = this.lifeTime + Math.max(8, (AMBIENT_GAP_MIN + spread) / this.shelterWeight);
  }

  /** 1 by day, NIGHT_STARTLE at full night: the same fright is softer after dark. */
  private nightFactor(): number {
    return 1 - (1 - NIGHT_STARTLE) * this.night.mix;
  }

  /** Deterministic 0..1 hash of a fish id (boldness, perch side, timings); never stored. */
  private hash01(seed: number): number {
    const h = Math.sin(seed * 12.9898 + 4.1) * 43758.5453;
    return h - Math.floor(h);
  }

  /** Turn a resident toward the pointer smoothly. */
  private facePointer(fish: Fish, rate: number, dt: number): void {
    const p = this.pointer;
    let delta = Math.atan2(p.y - fish.y, p.x - fish.x) - fish.angle;
    while (delta > Math.PI) delta -= TAU;
    while (delta < -Math.PI) delta += TAU;
    fish.angle += clamp(delta * Math.min(1, dt * 5), -rate * dt, rate * dt);
  }

  /** End a mood performance and let the resident return to its ordinary cruise. */
  private clearMood(fish: Fish): void {
    fish.moodState = undefined;
    if (fish.mood !== 'annoyed') fish.mood = 'none';
  }

  /** Drop every pointer-driven mood (tap, feed, pointer leave, annoyance). */
  private clearPointerMoods(): void {
    for (const fish of this.fish) {
      const m = fish.moodState;
      if (m && (m.kind === 'curious' || m.kind === 'escort' || m.kind === 'greet' || m.kind === 'gather-light')) this.clearMood(fish);
    }
  }

  /** Advance one mood line. Returns false when the resident is pinned in place (reduced motion). */
  private stepMood(fish: Fish, mood: MoodState, dt: number, reducedMotion: boolean): boolean {
    if (fish.startle > 0 && mood.kind !== 'gather-light') { this.clearMood(fish); return true; }
    const p = this.pointer;
    if ((mood.kind === 'curious' || mood.kind === 'escort' || mood.kind === 'gather-light') && !p.inside) { this.clearMood(fish); return true; }
    mood.t += dt;
    if (mood.kind === 'greet') {
      if (reducedMotion) {
        this.facePointer(fish, 4, dt);
        fish.speed = 0; fish.intensity = Math.max(fish.intensity, .5); fish.beat = (fish.beat + dt * 1.2) % 1;
        mood.pinned = true;
        if (!mood.emitted && mood.t >= .25) { mood.emitted = true; this.greetBubble(fish); }
        if (mood.t >= 1.5) this.clearMood(fish);
        return false;
      }
      if (mood.phase === 'greet-in') {
        if (mood.t >= GREET.flickDelay) { mood.phase = 'greet-flick'; mood.t = 0; }
      } else if (mood.phase === 'greet-flick') {
        if (mood.t >= GREET.flickSeconds) { mood.phase = 'greet-back'; mood.t = 0; this.pickGoal(fish); }
      } else if (mood.t >= .7) {
        this.greetBubble(fish);
        this.clearMood(fish);
      }
      return true;
    }
    if (mood.kind === 'peck-rain') {
      if (reducedMotion) {
        this.faceUp(fish, dt);
        fish.speed = 0; fish.intensity = Math.max(.16, fish.intensity * .8); mood.pinned = true;
        if (!mood.emitted && mood.t >= .3) { mood.emitted = true; this.moodBubble(fish); }
        if (mood.t >= 1.5) this.clearMood(fish);
        return false;
      }
      if (mood.phase === 'approach') {
        const tx = mood.tx ?? 160, ty = mood.ty ?? 64;
        if (Math.hypot(tx - fish.x, ty - fish.y) < 5 || mood.t >= 2.4) { mood.phase = 'perch'; mood.t = 0; mood.until = .8; }
      } else if (mood.phase === 'perch') {
        if (!mood.emitted && mood.t >= .15) {
          mood.emitted = true;
          const glow = this.night.mix >= .5;
          this.ripples.push({ x: fish.x, y: 62, age: 0, size: 4, glow: glow || undefined });
          this.addBubble(fish.x, 60, 1, 'user', glow ? { glow: true, tint: 'mint' } : {});
        }
        if (mood.t >= mood.until) { mood.phase = 'leave'; mood.t = 0; mood.until = .8; this.pickGoal(fish); }
      } else if (mood.t >= mood.until) this.clearMood(fish);
      return true;
    }
    if (mood.kind === 'storm-dive') {
      if (reducedMotion) {
        fish.speed = 0; fish.intensity = Math.max(.28, fish.intensity * .8); mood.pinned = true;
        if (mood.t >= 2) this.clearMood(fish);
        return false;
      }
      if (mood.t >= mood.until) this.clearMood(fish);
      return true;
    }
    if (mood.kind === 'lookup') {
      if (reducedMotion) {
        this.faceUp(fish, dt);
        fish.speed = 0; fish.intensity = Math.max(.16, fish.intensity * .8);
        mood.pinned = true;
        if (!mood.emitted && mood.t >= .3) { mood.emitted = true; this.lookBubble(fish); }
        if (mood.t >= mood.until) this.clearMood(fish);
        return false;
      }
      if (mood.phase === 'approach') {
        const tx = mood.tx ?? 160, ty = mood.ty ?? 64;
        if (Math.hypot(tx - fish.x, ty - fish.y) < 4.5 || mood.t >= 6) {
          mood.phase = 'perch'; mood.t = 0; mood.until = 1.5 + this.hash01(fish.id * 5.1) * 1.0;
        }
      } else if (mood.phase === 'perch') {
        if (!mood.emitted && mood.t >= .2) { mood.emitted = true; this.lookBubble(fish); }
        if (mood.t >= mood.until) { mood.phase = 'leave'; mood.t = 0; mood.until = 1.2; this.pickGoal(fish); }
      } else if (mood.t >= mood.until) this.clearMood(fish);
      return true;
    }
    if (mood.kind === 'beg') {
      const level = fedLevel(this.fedAgeSeconds);
      if (reducedMotion) {
        this.faceUp(fish, dt);
        fish.speed = 0; fish.intensity = Math.max(.16, fish.intensity * .8);
        mood.pinned = true;
        if (!mood.emitted && mood.t >= .3) { mood.emitted = true; this.lookBubble(fish); }
        if (mood.t >= mood.until) this.clearMood(fish);
        return false;
      }
      if (mood.phase === 'approach') {
        const tx = mood.tx ?? 160, ty = mood.ty ?? 68;
        if (Math.hypot(tx - fish.x, ty - fish.y) < 5 || mood.t >= 1.2) {
          mood.phase = 'perch'; mood.t = 0; mood.until = 2.4 + this.hash01(fish.id * 5.1) * .6;
        }
      } else if (mood.phase === 'perch') {
        if (!mood.nibbled && mood.t >= 1.0) {
          mood.nibbled = true;
          const members = this.begFlockMembers(fish);
          let nibbler = members[0]!;
          for (const other of members) if (Math.hypot(other.x - 160, other.y - 62) < Math.hypot(nibbler.x - 160, nibbler.y - 62)) nibbler = other;
          if (nibbler === fish) {
            const glow = this.night.mix >= .5;
            this.ripples.push({ x: fish.x + Math.cos(fish.angle) * 6, y: 62, age: 0, size: 5, glow: glow || undefined });
            this.addBubble(fish.x, 60, 1, 'user', glow ? { glow: true, tint: 'mint' } : {});
          }
        }
        if (level >= 3 && !this.night.deep && !mood.hopped && mood.t >= 1.7) {
          mood.hopped = true;
          const members = this.begFlockMembers(fish);
          let hopper = members[0]!;
          for (const other of members) if (other.id < hopper.id) hopper = other;
          if (hopper === fish) {
            this.popBubble(fish.x, 2);
            this.ripples.push({ x: fish.x, y: 62, age: 0, size: 7, glow: this.night.mix >= .5 || undefined });
          }
        }
        if (mood.t >= mood.until) { mood.phase = 'leave'; mood.t = 0; mood.until = .7; this.pickGoal(fish); }
      } else if (mood.t >= mood.until) this.clearMood(fish);
      return true;
    }
    if (mood.kind === 'gather-light') {
      if (reducedMotion) {
        this.facePointer(fish, 3, dt);
        fish.speed = 0; fish.intensity = Math.max(.16, fish.intensity * .8);
        mood.pinned = true;
        if (!mood.emitted && mood.t >= .3) { mood.emitted = true; if (this.hash01(fish.id * 3.1) < GATHER.bubbleChance) this.moodBubble(fish); }
        if (mood.t >= mood.until) this.clearMood(fish);
        return false;
      }
      if (mood.phase === 'gather') {
        const tx = p.x + mood.ox * mood.dist, ty = p.y + mood.oy * mood.dist;
        if (Math.hypot(tx - fish.x, ty - fish.y) < 4 || mood.t >= 3.2) {
          mood.phase = 'perch'; mood.t = 0;
          mood.until = GATHER.orbitMin + this.hash01(fish.id * 5.9) * GATHER.orbitSpread;
        }
      } else if (mood.phase === 'perch') {
        if (!mood.emitted && mood.t > .25) {
          mood.emitted = true;
          if (this.hash01(fish.id * 3.1) < GATHER.bubbleChance) this.moodBubble(fish);
        }
        if (mood.t >= mood.until) {
          mood.phase = 'leave'; mood.t = 0; mood.until = GATHER.leave;
          const d = Math.hypot(fish.x - p.x, fish.y - p.y);
          mood.ox = d > .5 ? (fish.x - p.x) / d : Math.cos(fish.angle);
          mood.oy = d > .5 ? (fish.y - p.y) / d : Math.sin(fish.angle);
        }
      } else if (mood.t >= mood.until) this.clearMood(fish);
      return true;
    }
    if (mood.kind === 'curious') {
      if (reducedMotion) {
        this.facePointer(fish, 4, dt);
        fish.speed = 0; fish.intensity = Math.max(.18, fish.intensity * .8);
        mood.pinned = true;
        if (!mood.emitted && mood.t >= .25) { mood.emitted = true; if (this.hash01(fish.id * 3.1) > .5) this.moodBubble(fish); }
        if (mood.t >= mood.until) this.clearMood(fish);
        return false;
      }
      if (mood.phase === 'approach') {
        const tx = p.x + mood.ox * mood.dist, ty = p.y + mood.oy * mood.dist;
        if (Math.hypot(tx - fish.x, ty - fish.y) < 4.5 || mood.t >= 3.4) {
          mood.phase = 'perch'; mood.t = 0;
          mood.until = CURIOUS.perchMin + this.hash01(fish.id * 5.9) * (CURIOUS.perchMax - CURIOUS.perchMin);
        }
      } else if (mood.phase === 'perch') {
        if (!mood.emitted && mood.t > .15) {
          mood.emitted = true;
          if (this.hash01(fish.id * 3.1) > .5) this.moodBubble(fish);
        }
        if (mood.t >= mood.until) {
          mood.phase = 'leave'; mood.t = 0; mood.until = 1.2;
          const d = Math.hypot(fish.x - p.x, fish.y - p.y);
          mood.ox = d > .5 ? (fish.x - p.x) / d : Math.cos(fish.angle);
          mood.oy = d > .5 ? (fish.y - p.y) / d : Math.sin(fish.angle);
        }
      } else if (mood.t >= mood.until) this.clearMood(fish);
      return true;
    }
    if (mood.kind === 'escort') {
      if (mood.t >= ESCORT.maxSeconds || (p.state !== 'escort' && this.pointerBandSeconds > .6)) this.clearMood(fish);
      return true;
    }
    return true;
  }

  /** One small bubble from the resident's mouth (user bubbles never get evicted by the environment pool). */
  private moodBubble(fish: Fish): void {
    this.addBubble(fish.x + Math.cos(fish.angle) * 9, fish.y + Math.sin(fish.angle) * 6 - 2, 1, 'user');
  }

  private greetBubble(fish: Fish): void {
    const night = this.night.mix >= .5;
    const reunion = fish.moodState?.reunion === true;
    const count = reunion ? 1 : night ? (this.night.deep ? 1 : GREET.nightBubbles) : GREET.bubbles;
    for (let i = 0; i < count; i++) {
      const bx = fish.x + Math.cos(fish.angle) * 9 + (i - (count - 1) / 2) * 3;
      const by = fish.y + Math.sin(fish.angle) * 6 - 2 - (i % 2) * 2;
      if (night) this.addBubble(bx, by, i === 0 ? 2 : 1, 'user', { glow: true, tint: 'mint' });
      else this.addBubble(bx, by, 1, 'user');
    }
  }

  /** A quick swipe past nearby fish gives a brief soft startle; three in four seconds annoy the school. */
  private dartAtPointer(): void {
    if (this.pellets.length > 0 || this.ceremony()) return;
    const p = this.pointer;
    if (this.night.mix >= .5) {
      // After dark a quick swipe only scatters the gathered fish a few pixels: no startle, no shelter dash, no annoyance.
      for (const fish of this.fish) {
        if (fish.hide || fish.leap) continue;
        const d = Math.hypot(fish.x - p.x, fish.y - p.y);
        if (d > GATHER_RADIUS) continue;
        const ox = d > .5 ? (fish.x - p.x) / d : Math.cos(fish.angle);
        const oy = d > .5 ? (fish.y - p.y) / d : Math.sin(fish.angle);
        fish.nudgeX = ox; fish.nudgeY = oy; fish.nudgeTtl = GATHER.nudgeSeconds;
        if (fish.moodState && (fish.moodState.kind === 'gather-light' || fish.moodState.kind === 'curious')) this.clearMood(fish);
      }
      return;
    }
    let near = false;
    for (const fish of this.fish) {
      if (fish.hide || fish.leap || fish.moodState?.kind === 'greet') continue;
      const dx = fish.x - p.x, dy = fish.y - p.y; const d = Math.hypot(dx, dy);
      if (d > DART.reach + (fish.size - 1) * 4) continue;
      near = true;
      if (this.lifeTime < (fish.dartReadyAt ?? 0)) continue;
      const nx = d > .5 ? dx / d : Math.cos(fish.angle), ny = d > .5 ? dy / d : Math.sin(fish.angle);
      const side = fish.id % 2 === 0 ? 1 : -1; const arc = .35 * side;
      fish.fleeX = nx * Math.cos(arc) - ny * Math.sin(arc);
      fish.fleeY = nx * Math.sin(arc) + ny * Math.cos(arc);
      const h = this.hash01(fish.id * 1.7 + Math.floor(this.lifeTime));
      fish.startle = (DART.startleMin + (DART.startleMax - DART.startleMin) * h) * this.nightFactor();
      fish.dartReadyAt = this.lifeTime + DART.cooldown;
      fish.dartKick = true;
      fish.turnHold = 0;
    }
    if (!near) return;
    this.dartHits.push(this.lifeTime);
    const cutoff = this.lifeTime - DART.window;
    while (this.dartHits.length && this.dartHits[0]! < cutoff) this.dartHits.shift();
    if (this.dartHits.length >= DART.hits) {
      this.annoyedUntil = this.lifeTime + DART.annoyHold;
      this.dartHits = [];
      this.clearPointerMoods();
    }
  }

  /** Familiar-or-closer tank: a bold free fish drifts over to inspect a pointer that has been still for 6 s. */
  private maybeProbe(reducedMotion: boolean): void {
    const tier = this.rapportTier();
    if (tier === 'stranger') return;
    const p = this.pointer;
    if (p.state !== 'rest' || p.holdSeconds < 6) return;
    if (this.lifeTime < this.nextProbeAt) return;
    // Pick the closest bold free fish that is not on its own 60 s probe cooldown.
    let fish: Fish | null = null, bestD = Infinity;
    for (const f of this.fish) {
      if (f.moodState || f.hide || f.leap || f.target || f.startle > 0) continue;
      if (f.kind === 'dragon' || f.kind === 'koi') continue;
      if (this.hash01(f.id) <= BOLDNESS_MIN) continue;
      if (this.lifeTime < (f.probeReadyAt ?? 0)) continue;
      const d = Math.hypot(f.x - p.x, f.y - p.y);
      if (d <= EVAL_RADIUS && d < bestD) { bestD = d; fish = f; }
    }
    if (!fish) return;
    const side: 1 | -1 = this.hash01(fish.id * 2.3) > .5 ? 1 : -1;
    const ang = Math.atan2(fish.y - p.y, fish.x - p.x) + side * .3;
    fish.mood = 'curious';
    fish.moodState = {
      kind: 'curious', phase: reducedMotion ? 'perch' : 'approach', t: 0, until: reducedMotion ? 2.4 : 4, side,
      emitted: false, ox: Math.cos(ang), oy: Math.sin(ang), dist: 22, pinned: reducedMotion ? true : undefined,
    };
    fish.probeReadyAt = this.lifeTime + 60;
    this.nextProbeAt = this.lifeTime + 6;
  }

  /** Per-step pointer handling: presence timers, darts, and recruiting curious / escort fish. */
  private updatePointer(dt: number, reducedMotion: boolean): void {
    const p = this.pointer;
    if (!p.inside) {
      this.pointerInsideSeconds = 0; this.pointerBandSeconds = 0; p.holdSeconds = 0; p.movedLx = 0;
      this.pointerLastBand = p.state = 'rest'; this.pointerWasDart = false;
      return;
    }
    this.pointerInsideSeconds += dt;
    if (p.state === this.pointerLastBand) this.pointerBandSeconds += dt;
    else { this.pointerLastBand = p.state; this.pointerBandSeconds = 0; }
    if (p.state === 'rest') { p.holdSeconds += dt; p.movedLx = 0; } else p.holdSeconds = 0;
    if (p.state === 'escort') p.movedLx += p.speed * dt; else p.movedLx = 0;

    if (this.ceremony() || this.pellets.length > 0) { this.clearPointerMoods(); return; }
    if (this.lifeTime < this.annoyedUntil) return;

    if (p.state === 'dart') {
      if (!this.pointerWasDart && !reducedMotion && dt > 0) { this.pointerWasDart = true; this.dartAtPointer(); }
    } else this.pointerWasDart = false;

    const nightGather = this.night.mix >= .5 && this.nightLampOn && !this.quietMode;
    if (nightGather) {
      // Night gather-light fades after 12 s so the light never turns into a magnet.
      if (this.pointerInsideSeconds >= GATHER.fadeAfter) return;
    } else {
      // Familiar tanks notice a pointer that rests still: a bold fish drifts over to look (60 s per fish).
      this.maybeProbe(reducedMotion);
      // Habituation: after 12 s the appetite fades (halving every 2 s); from 20 s nobody new approaches.
      if (this.pointerInsideSeconds >= CURIOUS.holdLimit) return;
      if (this.pointerInsideSeconds >= CURIOUS.holdStart) {
        const level = Math.pow(.5, Math.floor((this.pointerInsideSeconds - CURIOUS.holdStart) / 2));
        if (this.hash01(Math.floor(this.lifeTime * 2) + 9.1) >= level) return;
      }
    }

    // Getting familiar lets one extra bold fish join the curious / gathered group.
    const maxExtra = this.rapportTier() !== 'stranger' ? 1 : 0;
    const max = (this.night.deep ? MAX_CURIOUS_DEEP : MAX_CURIOUS) + maxExtra;
    let busy = 0;
    for (const fish of this.fish) if (fish.moodState) busy++;

    // Escort: one bold fish keeps pace alongside a steady sweep; old friends swim as a loose team of up to three.
    if (!reducedMotion && p.state === 'escort' && p.movedLx >= ESCORT.travel && this.pointerBandSeconds >= ESCORT.hold
      && busy === 0 && this.lifeTime >= this.nextEscortAt) {
      const formation = this.rapportTier() === 'oldFriend';
      const limit = formation ? 3 : 1;
      let recruited = 0;
      for (const fish of this.fish) {
        if (recruited >= limit) break;
        if (fish.moodState || fish.hide || fish.leap || fish.target || fish.startle > 0) continue;
        if (fish.kind === 'dragon' || fish.kind === 'koi') continue;
        if (this.hash01(fish.id) <= BOLDNESS_MIN) continue;
        if (Math.hypot(fish.x - p.x, fish.y - p.y) > EVAL_RADIUS) continue;
        const side: 1 | -1 = this.hash01(fish.id * 2.3) > .5 ? 1 : -1;
        fish.mood = 'escort';
        fish.moodState = {
          kind: 'escort', phase: 'escort', t: 0, until: formation ? 4 : ESCORT.maxSeconds, side, emitted: false, ox: 0, oy: 0,
          dist: ESCORT.offset,
        };
        recruited++;
      }
      if (recruited) this.nextEscortAt = this.lifeTime + (formation ? 60 : 6);
      return;
    }

    if (p.state !== 'rest' || p.holdSeconds < CURIOUS.holdBeforeApproach) return;
    if (this.lifeTime < this.nextCuriousAt || busy >= max) return;
    if (nightGather) { this.recruitGather(reducedMotion, max); return; }
    const first = this.closestFreeFish(p.x, p.y, EVAL_RADIUS);
    if (!first) { this.nextCuriousAt = this.lifeTime + .8; return; }
    const want = busy + 1 < max && this.hash01(first.id * 6.1 + Math.floor(this.lifeTime)) > .45 ? 2 : 1;
    let recruited = 0;
    for (const fish of this.fish) {
      if (recruited >= want) break;
      if (fish.moodState || fish.hide || fish.leap || fish.target || fish.startle > 0) continue;
      if (fish.kind === 'dragon' || fish.kind === 'koi') continue;
      if (this.hash01(fish.id) <= BOLDNESS_MIN) continue;
      const d = Math.hypot(fish.x - p.x, fish.y - p.y);
      if (d > EVAL_RADIUS) continue;
      const side: 1 | -1 = this.hash01(fish.id * 2.3) > .5 ? 1 : -1;
      const ang = Math.atan2(fish.y - p.y, fish.x - p.x) + side * .45;
      const dist = CURIOUS.perchMinDistance + (CURIOUS.perchMaxDistance - CURIOUS.perchMinDistance) * this.hash01(fish.id * 4.7);
      fish.mood = 'curious';
      fish.moodState = {
        kind: 'curious', phase: reducedMotion ? 'perch' : 'approach', t: 0,
        until: reducedMotion ? 1.4 + this.hash01(fish.id * 5.9) * 1.4 : 3.4,
        side, emitted: false, ox: Math.cos(ang), oy: Math.sin(ang), dist, pinned: reducedMotion ? true : undefined,
      };
      recruited++;
    }
    if (recruited > 0) this.nextCuriousAt = this.lifeTime + 2.4 + this.hash01(first.id * 3.3) * 1.6;
    else this.nextCuriousAt = this.lifeTime + 1.0;
  }

  /** Night gather-light: bold fish within 70 px drift over to the glowing pointer and circle it slowly. */
  private recruitGather(reducedMotion: boolean, max: number): void {
    const p = this.pointer;
    let busy = 0;
    for (const fish of this.fish) if (fish.moodState) busy++;
    if (busy >= max) return;
    const first = this.closestFreeFish(p.x, p.y, GATHER_RADIUS);
    if (!first) { this.nextCuriousAt = this.lifeTime + .8; return; }
    const want = busy + 1 < max && this.hash01(first.id * 6.1 + Math.floor(this.lifeTime)) > .45 ? 2 : 1;
    let recruited = 0;
    for (const fish of this.fish) {
      if (recruited >= want) break;
      if (fish.moodState || fish.hide || fish.leap || fish.target || fish.startle > 0) continue;
      if (fish.kind === 'dragon' || fish.kind === 'koi') continue;
      if (this.hash01(fish.id) <= BOLDNESS_MIN) continue;
      if (Math.hypot(fish.x - p.x, fish.y - p.y) > GATHER_RADIUS) continue;
      const side: 1 | -1 = this.hash01(fish.id * 2.3) > .5 ? 1 : -1;
      const ang = Math.atan2(fish.y - p.y, fish.x - p.x) + side * .25;
      const dist = 14 + this.hash01(fish.id * 4.7) * 6;
      fish.mood = 'gather-light';
      fish.moodState = {
        kind: 'gather-light', phase: reducedMotion ? 'perch' : 'gather', t: 0,
        until: GATHER.orbitMin + this.hash01(fish.id * 5.9) * GATHER.orbitSpread,
        side, emitted: false, ox: Math.cos(ang), oy: Math.sin(ang), dist, pinned: reducedMotion ? true : undefined,
      };
      recruited++;
    }
    if (recruited) this.nextCuriousAt = this.lifeTime + 2.8 + this.hash01(first.id * 3.3) * 1.8;
    else this.nextCuriousAt = this.lifeTime + 1.0;
  }

  /** Drop every look-up / beg performance (food arrived, a tap startled them, or the feeding clock reset). */
  private clearFeedingMoods(): void {
    for (const fish of this.fish) {
      const m = fish.moodState;
      if (m && (m.kind === 'lookup' || m.kind === 'beg')) this.clearMood(fish);
    }
  }

  private pickFeedingFish(maxCount: number): Fish[] {
    const candidates = this.fish.filter(f => !f.moodState && !f.hide && !f.leap && !f.target && f.startle <= 0 && f.kind !== 'dragon')
      .sort((a, b) => {
        const ba = this.hash01(a.id), bb = this.hash01(b.id);
        return bb - ba || a.id - b.id;
      });
    return candidates.slice(0, Math.max(0, maxCount));
  }

  private begFlockMembers(fish: Fish): Fish[] {
    const flock = fish.moodState?.flock;
    if (flock === undefined) return [fish];
    return this.fish.filter(f => f.moodState?.kind === 'beg' && f.moodState.flock === flock);
  }

  /** Turn a resident gently toward the surface line. */
  private faceUp(fish: Fish, dt: number): void {
    let delta = -Math.PI / 2 - fish.angle;
    while (delta > Math.PI) delta -= TAU;
    while (delta < -Math.PI) delta += TAU;
    fish.angle += clamp(delta * Math.min(1, dt * 5), -3 * dt, 3 * dt);
  }

  private lookBubble(fish: Fish): void {
    const night = this.night.mix >= .5;
    this.addBubble(fish.x + Math.cos(fish.angle) * 7, fish.y - 3, 1, 'user', night ? { glow: true, tint: 'mint' } : {});
  }

  /** Long-unfed residents look up now and then, and gather at the surface to ask. Never changes any rule. */
  private updateFeeding(reducedMotion: boolean, deep: boolean): void {
    const level = fedLevel(this.fedAgeSeconds);
    if (level < 1) return;
    if (this.focusRunning || this.ceremony() || this.pellets.length > 0) return;
    if (this.fish.some(f => f.moodState?.kind === 'peck-rain' || f.moodState?.kind === 'storm-dive')) return;

    // Level 1+: one resident drifts to the surface centre, looks up for 1.5–2.5 s and bubbles once.
    if (this.lifeTime >= this.nextLookAt) {
      const busy = this.fish.some(f => f.moodState?.kind === 'lookup' || f.moodState?.kind === 'beg');
      if (!busy) {
        const fish = this.pickFeedingFish(1)[0];
        if (fish) {
          const x = 160 + (this.hash01(fish.id * 3.7) - .5) * 12;
          const y = 64 + (this.hash01(fish.id * 5.3) - .5) * 6;
          fish.mood = 'lookup';
          fish.moodState = {
            kind: 'lookup', phase: reducedMotion ? 'perch' : 'approach', t: 0,
            until: reducedMotion ? 1.6 : 6, side: 1, emitted: false, ox: 0, oy: -1, dist: 0,
            tx: clamp(x, 40, 280), ty: clamp(y, 62, 84), pinned: reducedMotion ? true : undefined,
          };
        }
        this.nextLookAt = this.lifeTime + BEG_BUDGET.lookupEvery + this.hash01(this.lifeTime * 1.3) * 90;
      }
    }

    // Level 2+: 2–4 residents gather at the surface for 3–5 s; level 3 adds one tiny hop.
    if (level >= 2 && !this.quietMode && this.lifeTime >= this.nextBegAt) {
      const activeBeg = this.fish.some(f => f.moodState?.kind === 'beg');
      if (!activeBeg) {
        const cutoff = this.lifeTime - 600;
        while (this.begLog.length && this.begLog[0]!.t < cutoff) this.begLog.shift();
        let spent = 0; for (const entry of this.begLog) spent += entry.s;
        if (spent + BEG_BUDGET.maxBegSeconds <= BEG_BUDGET.maxBegSecondsPer10Min) {
          const fish = this.pickFeedingFish(BEG_BUDGET.maxFish[level]);
          if (fish.length >= 2) {
            const n = fish.length;
            fish.forEach((f, i) => {
              const spread = (i - (n - 1) / 2) * 11;
              const x = clamp(160 + spread + (this.hash01(f.id * 2.9) - .5) * 6, 40, 280);
              const y = 68 + (i % 2) * 4 + (this.hash01(f.id * 4.1) - .5) * 4;
              f.mood = 'beg';
              f.moodState = {
                kind: 'beg', phase: reducedMotion ? 'perch' : 'approach', t: 0,
                until: reducedMotion ? 4 : 1.2, side: 1, emitted: false, ox: 0, oy: -1,
                dist: spread, tx: x, ty: clamp(y, 62, 86), flock: this.lifeTime, pinned: reducedMotion ? true : undefined,
              };
            });
            this.begLog.push({ t: this.lifeTime, s: BEG_BUDGET.maxBegSeconds });
            this.nextBegAt = this.lifeTime + (deep ? BEG_BUDGET.begEveryDeep : BEG_BUDGET.begEvery)
              + this.hash01(this.lifeTime * 2.1) * 90;
          } else {
            this.nextBegAt = this.lifeTime + 20;
          }
        } else {
          this.nextBegAt = this.lifeTime + 60;
        }
      }
    }
  }

  /** Rain pecks and storm dives: short environmental beats that never override feeding, taps or a leap. */
  private updateWeather(dt: number): void {
    const w = this.weather;
    if (!w.active) return;
    if (this.ceremony() || this.focusRunning) return;
    if (this.fish.some(f => { const k = f.moodState?.kind; return k === 'lookup' || k === 'beg'; })) return;
    if (w.kind === 'rain') {
      this.rainNext -= dt;
      if (this.rainNext > 0) return;
      this.rainNext = w.rainPeckInterval[0] + this.hash01(this.lifeTime * 3.1) * (w.rainPeckInterval[1] - w.rainPeckInterval[0]);
      if (this.fish.some(f => f.moodState?.kind === 'peck-rain')) return;
      const fish = this.pickFeedingFish(w.rainPeckFish);
      fish.forEach((f, i) => {
        const x = clamp(70 + this.hash01(f.id * 3.3 + Math.floor(this.lifeTime)) * 180 + i * 12, 44, 276);
        f.mood = 'peck-rain';
        f.moodState = { kind: 'peck-rain', phase: 'approach', t: 0, until: 2.4, side: 1, emitted: false, ox: 0, oy: -1, dist: 0, tx: x, ty: 64 };
      });
    } else if (w.kind === 'storm') {
      this.stormNext -= dt;
      if (this.stormNext > 0) return;
      this.stormNext = 20;
      if (this.fish.some(f => f.moodState?.kind === 'storm-dive')) return;
      const fish = this.pickFeedingFish(this.night.deep ? 2 : 3);
      fish.forEach(f => {
        f.mood = 'storm-dive';
        f.moodState = {
          kind: 'storm-dive', phase: 'approach', t: 0, until: 4, side: 1, emitted: false, ox: 0, oy: 1, dist: 0,
          tx: clamp(f.x + (this.hash01(f.id * 2.1) - .5) * 30, 40, 280),
          ty: clamp(f.y + w.stormDive * 1.6, SWIM.yMin + 40, SWIM.yMax - 22),
        };
      });
    }
  }

  /** Closest free, bold enough resident within `reach` of a point (not hiding, eating, leaping or performing). */
  private closestFreeFish(x: number, y: number, reach: number): Fish | null {
    let best: Fish | null = null, bestD = Infinity;
    for (const fish of this.fish) {
      if (fish.moodState || fish.hide || fish.leap || fish.target || fish.startle > 0) continue;
      if (fish.kind === 'dragon' || fish.kind === 'koi') continue;
      if (this.hash01(fish.id) <= BOLDNESS_MIN) continue;
      const d = Math.hypot(fish.x - x, fish.y - y);
      if (d <= reach && d < bestD) { bestD = d; best = fish; }
    }
    return best;
  }

  step(dt: number, tempo: 'calm' | 'busy' | 'surge', night: NightClock = DAY_CLOCK, reducedMotion = false, habitat?: HabitatState): void {
    const safeDt = clamp(dt, 0, .09);
    this.stepSpawned = 0;
    this.lastReduced = reducedMotion;
    const h = habitat ?? legacyHabitat(tempo);
    this.habitat = h;
    const flowStage = h.flow.stage;
    const pressureStage = h.pressure.stage;
    const heatStage = h.heat.stage;
    const tideStage = h.tide.stage;
    const storageStage = h.storage.stage;
    const flowTurn = flowStage === 'surge' ? 1.28 : flowStage === 'busy' ? 1.12 : 1;
    this.shelterWeight = creatureClimate(h, reducedMotion).shelterWeight;
    this.frame++;
    this.night = night;
    this.sway += safeDt;
    this.lifeTime += safeDt;
    this.rustle = Math.max(0, this.rustle - safeDt * .85);
    this.lanternBoostTtl = Math.max(0, this.lanternBoostTtl - safeDt);
    // Only `step` advances the feeding clock, so a hidden window or closed app never counts as "unfed".
    this.fedAgeSeconds = Math.min(FED_CAP, this.fedAgeSeconds + safeDt);
    if (this.weatherBlendT > 0) this.weatherBlendT = Math.max(0, this.weatherBlendT - safeDt);
    if (this.swellTtl > 0) this.swellTtl = Math.max(0, this.swellTtl - safeDt);
    if (this.phaseT < 1) {
      this.phaseT = reducedMotion ? 1 : Math.min(1, this.phaseT + safeDt / PHASE_TRANSITION_SECONDS);
      const t = this.phaseT * this.phaseT * (3 - 2 * this.phaseT);
      this.phase = {
        heightBias: this.phaseFrom.heightBias + (this.phaseTo.heightBias - this.phaseFrom.heightBias) * t,
        reefWeight: this.phaseFrom.reefWeight + (this.phaseTo.reefWeight - this.phaseFrom.reefWeight) * t,
        lightWeight: this.phaseFrom.lightWeight + (this.phaseTo.lightWeight - this.phaseFrom.lightWeight) * t,
      };
    }
    this.updatePointer(safeDt, reducedMotion);
    this.updateFeeding(reducedMotion, night.deep);
    this.updateWeather(safeDt);
    this.maybeAmbientVisit();

    // Only a few hungry fish react to a feeding; falling pellets can be caught mid-water.
    const claims = this.claimFood();

    for (const fish of this.fish) {
      const design = creatureDesign(fish.kind);
      const isTurtle = fish.kind === 'turtle-green' || fish.kind === 'turtle-amber';
      const climate = creatureClimate(h, reducedMotion, fish.kind);
      const pace = climate.pace;
      const depthBias = climate.depthBias;
      fish.stage = flowStage === 'unknown' ? 'calm' : flowStage;
      fish.startle = Math.max(0, fish.startle - safeDt);
      if (fish.startle <= 0) fish.dartKick = false;
      if (fish.nudgeTtl && fish.nudgeTtl > 0) fish.nudgeTtl = Math.max(0, fish.nudgeTtl - safeDt);
      if (fish.glowTtl && fish.glowTtl > 0) fish.glowTtl = Math.max(0, fish.glowTtl - safeDt);
      fish.turnHold = Math.max(0, fish.turnHold - safeDt);
      fish.hunger = Math.min(1, fish.hunger + safeDt * HUNGER_REGEN);

      // A resident mid-leap follows its own arch; food and taps do not pull it away.
      if (fish.leap) { this.stepLeap(fish, safeDt); continue; }

      /* ---- scenery occupancy: timers and the pinned rest at an anchor ---- */
      if (fish.hide) {
        const hide = fish.hide;
        hide.age += safeDt;
        if (hide.phase === 'inside') {
          const spot = SPOT_BY_ID[hide.spot];
          fish.x = spot.anchor[0]; fish.y = spot.anchor[1];
          fish.speed = 0; fish.intensity = 0; fish.target = 0;
          hide.timer -= safeDt;
          const lured = this.pellets.length > 0 && hide.age > hide.grace && fish.hunger > .25;
          if (hide.timer <= 0 || lured) { hide.phase = 'out'; hide.throughEntry = false; }
          continue;
        }
      }

      /* ---- pointer moods: greeting, curiosity, escort; annoyance sets the mood tag only ---- */
      if (this.lifeTime < this.annoyedUntil) { if (!fish.moodState && fish.mood !== 'annoyed') fish.mood = 'annoyed'; }
      else if (fish.mood === 'annoyed') fish.mood = 'none';
      if (fish.moodState && !this.stepMood(fish, fish.moodState, safeDt, reducedMotion)) continue;

      const wakeCruise = (18 + design.speed * 7) * pace;
      const cruise = wakeCruise * night.tempo * this.weatherSpeed();
      const food = claims.get(fish.id);
      const chasing = !!food && fish.startle <= 0;

      /* ---- upper band: residents may swim up above the tank for a short excursion ---- */
      const lift = liftSpec(fish.kind);
      // Night sail is low-stimulation: no voluntary loft excursions above the water after dark
      // (evening/night), and anyone already up there slips back into the tank.
      const nightQuiet = night.mix >= .5;
      if (fish.lift) {
        if (!fish.lift.leaving && (reducedMotion || fish.hide || chasing || nightQuiet)) {
          fish.lift.leaving = true; fish.lift.until = this.lifeTime + 12; this.pickGoal(fish);
        } else if (!fish.lift.leaving && this.lifeTime >= fish.lift.until) {
          fish.lift.leaving = true; fish.lift.until = this.lifeTime + 12; this.pickGoal(fish);
        }
        if (fish.lift && fish.lift.leaving && fish.y >= SWIM.yMin + 3) {
          fish.lift = null;
          fish.liftCooldown = lift.cooldown * (.8 + (((fish.id * 11 + 5) % 9) / 9) * .55);
          // Back in the water the dragon settles before it wraps a pillar, so no wrap starts with the tail in the air.
          if (fish.dragon) fish.dragon.coilIn = Math.max(fish.dragon.coilIn, DRAGON_COIL_SETTLE);
          this.pickGoal(fish);
        }
      } else if (!reducedMotion && !nightQuiet && !fish.hide && !chasing && fish.startle <= 0 && !fish.dragon?.coil) {
        // A dragon with a pillar visit due shortly coils first; it only rises again afterwards.
        const dragon = fish.dragon;
        if (!dragon || dragon.coilIn >= 9) {
          fish.liftCooldown = Math.max(0, fish.liftCooldown - safeDt);
          if (fish.liftCooldown <= 0) {
            // The dragon surfaces with a one-way glide, so it waits until it is on a side of the tank
            // with a long enough run ahead of it instead of trying to turn around inside the band.
            const run = fish.x <= LOGICAL_W / 2 ? (LOGICAL_W - DRAGON_LIFT_EDGE) - fish.x : fish.x - DRAGON_LIFT_EDGE;
            if (!dragon || run >= DRAGON_LIFT_RUN) this.startLift(fish);
            else fish.liftCooldown = .8;
          }
        }
      }

      /* ---- the dragon's own rhythm: wrap a pillar now and then, let go for food or fright ---- */
      const body = fish.dragon;
      // Track the head for the trailing spine and the wrap approach.
      if (body) { body.px = fish.x; body.py = fish.y; }
      if (body) {
        const coil = body.coil;
        if (coil) {
          if (chasing || fish.startle > 0 || fish.hide) {
            this.endCoil(fish);
          } else {
            coil.time += safeDt;
            if (coil.phase === 'rest') coil.rest -= safeDt;
            // A wrap always finishes its turns and then rests: the old budget ran from the start
            // of the approach, so a long swim to the pillar could let go before the tail wrapped.
            if ((coil.phase === 'rest' && coil.rest <= 0) || coil.time > coil.duration + 24) this.endCoil(fish);
          }
        } else if (!chasing && fish.startle <= 0 && !fish.hide && !fish.lift) {
          // Flow shortens the wait between wraps (busy 15%, surge 25%); heat prefers the cool jade pillars.
          const flowCoilSpeed = fish.kind === 'dragon' ? 1 : flowStage === 'surge' ? 1.25 : flowStage === 'busy' ? 1.15 : 1;
          const coilSpeed = flowCoilSpeed * (heatStage === 'hot' || heatStage === 'boiling' ? 1.2 : 1);
          body.coilIn -= safeDt * coilSpeed;
          if (body.coilIn <= 0 && this.pillars.length && this.dragonBodyInWater(body)) this.startCoil(fish, body.wraps % this.pillars.length);
        }
        // Wrapped around a column the body holds still, breathing; coiled on it, it sways lazily.
        // Coming off the pillar the wave fades back in slowly: the tail is still lying on the
        // helix for a couple of seconds, and a full-width wave there would whip it round the
        // column far faster than the head is moving.
        const waveTarget = !body.coil ? 1 : body.coil.phase === 'wrap' ? .12 : .34;
        body.wave += (waveTarget - body.wave) * Math.min(1, safeDt * (waveTarget > body.wave ? .5 : 2.6));
        // The wave is what moves the animal: it advances with the real swimming speed (and keeps a
        // slow idle ripple while resting), so the body always slides along its own wave at the
        // ~1.3× ratio a real eel or snake uses.
        body.wavePhase += safeDt * (.6 + fish.speed * .107) * (body.coil?.phase === 'rest' ? .5 : 1);

        // Visual head posture. On the column the head keeps an upright side profile: it pitches
        // along the climb (up while ascending, down while descending), flips to face the side it
        // is passing only when it travels behind the column, and settles level while resting.
        // In open water it tracks the swim heading with the same clamped pitch + facing.
        let wantPitch: number;
        const coilNow = body.coil;
        if (coilNow && coilNow.turned > 0) {
          body.headFace = Math.cos(coilNow.theta) >= 0 ? 1 : -1;
          wantPitch = coilNow.phase === 'rest' ? .08 : coilNow.dir === 1 ? DRAGON_HEAD_PITCH : -DRAGON_HEAD_PITCH;
        } else {
          const c = Math.cos(fish.angle), s = Math.sin(fish.angle);
          if (c > .18) body.headFace = 1; else if (c < -.18) body.headFace = -1;
          wantPitch = clamp(Math.atan2(-s, Math.abs(c) + .18), -DRAGON_HEAD_PITCH_MAX, DRAGON_HEAD_PITCH_MAX);
        }
        const pitchStep = DRAGON_HEAD_PITCH_RATE * safeDt;
        body.headPitch += clamp(wantPitch - body.headPitch, -pitchStep, pitchStep);
      }

      /* ---- desired steering direction (dx, dy) ---- */
      let dx = 0, dy = 0;
      // The dragon is a long body on a long leash: it turns wide and late, so its spine never
      // folds into a tight C the way a small fish's can.
      // A long body turns wide and late, so its spine never folds into a tight C. It only hurries
      // its turn when there is food in the water to get to.
      let turnRate = (fish.kind === 'dragon' && this.pellets.length === 0 ? 1.15 : 2.1 + design.speed * .32) * (fish.kind === 'dragon' ? 1 : flowTurn);
      let targetSpeed = cruise;
      let burstPulse = 0;
      let effortExtra = 0;

      // Residents on their way into or out of a scenery spot follow the doorway then the anchor.
      let transit = false;
      const hide = fish.hide;
      const spot = hide ? SPOT_BY_ID[hide.spot] : null;
      if (hide && spot) {
        if (hide.phase === 'out' && Math.hypot(fish.x - spot.entry[0], fish.y - spot.entry[1]) < SPOT_REACH) {
          fish.hide = null; fish.startle = 0; fish.speed = cruise * .8;
          this.pickGoal(fish);
        } else {
          if (hide.phase === 'to') {
            if (!hide.throughEntry && Math.hypot(fish.x - spot.entry[0], fish.y - spot.entry[1]) < SPOT_REACH) {
              hide.throughEntry = true;
              if (spot.id === 'kelp') this.rustle = Math.max(this.rustle, .55);
            }
            if (hide.throughEntry && Math.hypot(fish.x - spot.anchor[0], fish.y - spot.anchor[1]) < ANCHOR_REACH) {
              fish.x = spot.anchor[0]; fish.y = spot.anchor[1]; hide.phase = 'inside';
              fish.speed = 0; fish.intensity = 0; fish.target = 0; fish.beat = 0;
              continue;
            }
          }
          transit = true;
        }
      }

      if (transit && hide && spot) {
        const goingToEntry = hide.phase === 'out' || !hide.throughEntry;
        const tx = goingToEntry ? spot.entry[0] : spot.anchor[0];
        const ty = goingToEntry ? spot.entry[1] : spot.anchor[1];
        const fx = tx - fish.x, fy = ty - fish.y; const fd = Math.hypot(fx, fy) || 1;
        dx = fx / fd; dy = fy / fd;
        turnRate = 6.4; burstPulse = .55; effortExtra = .35;
        targetSpeed = cruise * (hide.phase === 'out' ? 1.15 : fd < 18 ? .62 : 1.35);
      } else if (fish.startle > 0) {
        // dart away along a slight arc; big calm creatures startle a bit less frantically
        const wob = Math.sin(this.sway * 8.5 + fish.id * 1.3) * .22;
        dx = fish.fleeX * Math.cos(wob) - fish.fleeY * Math.sin(wob);
        dy = fish.fleeX * Math.sin(wob) + fish.fleeY * Math.cos(wob);
        turnRate = 7.0; targetSpeed = wakeCruise * (fish.size > 1.2 ? 1.7 : 2.0) * this.nightFactor() * (fish.dartKick ? .5 : 1); burstPulse = .95; effortExtra = 1;
      } else if (chasing && food) {
        const fx = food.x - fish.x, fy = food.y - fish.y; const fd = Math.hypot(fx, fy) || 1;
        dx = fx / fd; dy = fy / fd;
        turnRate = 5.0; burstPulse = .8; effortExtra = 1;
        targetSpeed = cruise * (fd < 24 ? .5 + .55 * (fd / 24) : 1.5);
      } else if (body?.coil) {
        // Wrapping a pillar: ride the helix around its axis. The head follows the curve's
        // tangent plus a pull back onto it, and the wrap only advances by however far the
        // head really moved, so the body that trails behind lays itself around the column.
        const coil = body.coil; const def = this.pillars[coil.pillar]; if (!def) { this.endCoil(fish); continue; }
        const reach = def.halfWidth + DRAGON_BODY_RADIUS + .5;
        const pitch = coil.pitch;
        // Aim a little further round the column than the head already is, so there is always
        // somewhere to go — on the way in and while winding alike.
        const lead = .38;
        const aimX = def.x + reach * Math.sin(coil.theta + lead);
        const aimY = coil.y - coil.dir * pitch * lead;
        if (coil.phase === 'wrap' && Math.hypot(aimX - fish.x, aimY - fish.y) > 16) {
          // Still crossing the tank: go straight there at full speed. Only once the head is on
          // the column does the slow, deliberate wind begin.
          dx = aimX - fish.x; dy = aimY - fish.y;
          targetSpeed = cruise;
        } else if (coil.phase === 'wrap') {
          // Advance by the distance the dragon intends to swim, then steer toward a short
          // lookahead on that helix. Projecting screen movement back onto the tangent made a
          // tight feedback loop: any missed turn reduced progress and could send the head around
          // the same ring repeatedly. A bounded step keeps the climb smooth at variable frame rates.
          const adv = Math.min(.12, (cruise * .62 * safeDt) / Math.hypot(reach, pitch));
          coil.theta += adv; coil.turned += adv;
          const yLo = def.top + 16, yHi = Math.min(def.bottom - 14, SWIM.yMax - 6);
          coil.y = clamp(coil.y - coil.dir * pitch * adv, yLo, yHi);
          if (coil.y <= yLo) coil.dir = -1; else if (coil.y >= yHi) coil.dir = 1;
          dx = aimX - fish.x;
          dy = aimY - fish.y;
          turnRate = COIL_TURN_RATE; targetSpeed = cruise * .62; burstPulse = .45; effortExtra = .35;
          // Finish on the intended turn count, then keep winding only until the head comes back
          // to the viewer-facing side of the column (cos > 0.35): resting behind the pillar hides
          // the head for the whole rest, and resting at the silhouette leaves it edge-on.
          if (coil.turned >= COIL_WRAP_TURNS * TAU && Math.cos(coil.theta) > .35) coil.phase = 'rest';
        } else {
          // Coiled on the column: hold still and watch the water (the pose turns the head
          // slowly from side to side). The heading stays on the helix tangent, so letting go is
          // a smooth curve off the pillar; pivoting in place here would leave a corner in the
          // trail that the tail would have to snap through later.
          dx = Math.cos(fish.angle); dy = Math.sin(fish.angle);
          turnRate = 0; targetSpeed = 0; burstPulse = 0; effortExtra = 0;
        }
      } else if (fish.moodState && fish.moodState.kind === 'peck-rain') {
        const m = fish.moodState;
        if (m.phase === 'leave') {
          const fx = fish.gx - fish.x, fy = fish.gy - fish.y; const fd = Math.hypot(fx, fy) || 1;
          dx = fx / fd; dy = fy / fd; turnRate = 3.0; targetSpeed = cruise;
        } else {
          const tx = m.tx ?? 160, ty = m.ty ?? 64;
          const fx = tx - fish.x, fy = ty - fish.y; const fd = Math.hypot(fx, fy) || 1;
          dx = fx / fd; dy = fy / fd;
          if (m.phase === 'perch') { turnRate = 3.0; targetSpeed = 5; }
          else { turnRate = 3.6; targetSpeed = cruise * 1.15; }
        }
      } else if (fish.moodState && fish.moodState.kind === 'storm-dive') {
        const m = fish.moodState;
        const tx = m.tx ?? fish.x, ty = m.ty ?? fish.y + 20;
        const fx = tx - fish.x, fy = ty - fish.y; const fd = Math.hypot(fx, fy) || 1;
        dx = fx / fd; dy = fy / fd; turnRate = 4.4; targetSpeed = cruise * 1.35;
      } else if (fish.moodState && (fish.moodState.kind === 'lookup' || fish.moodState.kind === 'beg')) {
        const m = fish.moodState; const p = this.pointer;
        if (m.phase === 'leave') {
          const fx = fish.gx - fish.x, fy = fish.gy - fish.y; const fd = Math.hypot(fx, fy) || 1;
          dx = fx / fd; dy = fy / fd; turnRate = 3.0; targetSpeed = cruise;
        } else if (m.phase === 'perch') {
          let tx = m.tx ?? 160, ty = m.ty ?? 68;
          // Begging at the surface: the team turns toward a pointer hovering near the waterline.
          if (m.kind === 'beg' && !m.nibbled && m.t < 4 && p.inside && p.y < 95) {
            tx = clamp(p.x + (m.dist || 0), 30, LOGICAL_W - 30);
            ty = clamp(p.y + 8, 62, 92);
          }
          const fx = tx - fish.x, fy = ty - fish.y; const fd = Math.hypot(fx, fy) || 1;
          dx = fx / fd; dy = fy / fd; turnRate = 3.0; targetSpeed = 6;
        } else {
          const tx = m.tx ?? 160, ty = m.ty ?? 68;
          const fx = tx - fish.x, fy = ty - fish.y; const fd = Math.hypot(fx, fy) || 1;
          dx = fx / fd; dy = fy / fd; turnRate = 3.6; targetSpeed = cruise * 1.22;
        }
      } else if ((fish.nudgeTtl ?? 0) > 0 && fish.nudgeX != null && fish.nudgeY != null) {
        dx = fish.nudgeX; dy = fish.nudgeY; turnRate = 5; targetSpeed = cruise * .95;
      } else if (fish.moodState && fish.moodState.kind === 'gather-light') {
        const m = fish.moodState; const p = this.pointer;
        if (m.phase === 'leave') {
          dx = m.ox; dy = m.oy; turnRate = 2.4; targetSpeed = cruise * .9;
        } else {
          const tx = clamp(p.x + m.ox * m.dist, 20, LOGICAL_W - 20);
          const ty = clamp(p.y + m.oy * m.dist, SWIM.yMin + 4, SWIM.yMax - 6);
          const fx = tx - fish.x, fy = ty - fish.y; const fd = Math.hypot(fx, fy) || 1;
          dx = fx / fd; dy = fy / fd; turnRate = 2.8; targetSpeed = m.phase === 'perch' ? 5 : cruise * .82;
        }
      } else if (fish.moodState && fish.moodState.kind === 'greet') {
        const m = fish.moodState;
        if (m.phase === 'greet-back') {
          const fx = fish.gx - fish.x, fy = fish.gy - fish.y; const fd = Math.hypot(fx, fy) || 1;
          dx = fx / fd; dy = fy / fd; turnRate = 3.2; targetSpeed = cruise;
        } else {
          dx = m.ox; dy = m.oy; turnRate = 4.6;
          targetSpeed = cruise * (m.phase === 'greet-flick' ? .4 : .72);
          if (m.phase === 'greet-flick') { burstPulse = .9; effortExtra = .8; }
        }
      } else if (fish.moodState && fish.moodState.kind === 'curious') {
        const m = fish.moodState; const p = this.pointer;
        if (m.phase === 'leave') {
          dx = m.ox; dy = m.oy; turnRate = 3.0; targetSpeed = cruise * 1.1;
        } else {
          const tx = clamp(p.x + m.ox * m.dist, 20, LOGICAL_W - 20);
          const ty = clamp(p.y + m.oy * m.dist, SWIM.yMin + 4, SWIM.yMax - 6);
          const fx = tx - fish.x, fy = ty - fish.y; const fd = Math.hypot(fx, fy) || 1;
          dx = fx / fd; dy = fy / fd;
          if (m.phase === 'perch') { turnRate = 3.0; targetSpeed = 7; }
          else { turnRate = 3.6; targetSpeed = cruise * 1.15; }
        }
      } else if (fish.moodState && fish.moodState.kind === 'escort') {
        const m = fish.moodState; const p = this.pointer;
        const ang = Math.atan2(fish.y - p.y, fish.x - p.x) + m.side * .9;
        const tx = clamp(p.x + Math.cos(ang) * ESCORT.offset, 20, LOGICAL_W - 20);
        const ty = clamp(p.y + Math.sin(ang) * ESCORT.offset, SWIM.yMin + 4, SWIM.yMax - 6);
        const fx = tx - fish.x, fy = ty - fish.y; const fd = Math.hypot(fx, fy) || 1;
        dx = fx / fd; dy = fy / fd; turnRate = 3.8; targetSpeed = cruise * (fd < 8 ? .7 : 1.25);
      } else {
        // Patrol: swim sweeping arcs from one far-away waypoint to the next.
        // Steering toward a goal well ahead keeps paths long and turns infrequent,
        // unlike homing on a nearby point which would spin a tight circle.
        let tx: number, ty: number;
        fish.goalTime -= safeDt;
        if (body && fish.lift) {
          // The long dragon cannot loop inside the shallow band without folding itself: it rises
          // steeply on one side, levels out into a glide across the band, then dives back in a wide
          // diagonal on the far side. One smooth arch, so the spine never kinks or corkscrews.
          if (fish.lift.leaving) {
            // Keep the dive on a steady diagonal until the head is back in the tank. A fixed target
            // point turns into a vertical drop as soon as the head passes over it, and a vertical
            // dive drags the long body down like a plumb line. The carrot moves with the head.
            fish.gx = clamp(fish.x + fish.lift.dir * 110, 30, LOGICAL_W - 30);
            fish.gy = fish.y + 118;
            fish.goalTime = 4;
          } else {
            const dir = fish.lift.dir;
            const edge = dir > 0 ? LOGICAL_W - DRAGON_LIFT_EDGE : DRAGON_LIFT_EDGE;
            const altitude = DRAGON_LIFT_ALT + Math.sin(this.sway * .5 + fish.id * 1.3) * 2.2 - (fish.size - 1) * 4;
            // Only turn for home once it has actually risen into the band; on the way up it keeps climbing.
            const pastEdge = (dir > 0 ? fish.x >= edge : fish.x <= edge) && fish.y < 4;
            if (pastEdge || this.lifeTime >= fish.lift.until) {
              fish.lift.leaving = true; fish.lift.until = this.lifeTime + 12; this.pickGoal(fish);
            } else if (fish.y > -2) {
              // Climbing out: rear up steeply so the body clears the water within a short arc.
              fish.gx = clamp(fish.x + dir * 22, 40, LOGICAL_W - 40);
              fish.gy = altitude - 8;
              fish.goalTime = 4;
            } else {
              // Gliding: aim well ahead at the cruising altitude; the height term settles the head onto it.
              fish.gx = clamp(fish.x + dir * DRAGON_LIFT_LOOKAHEAD, 40, LOGICAL_W - 40);
              fish.gy = altitude + clamp((altitude - fish.y) * .6, -6, 6);
              fish.goalTime = 4;
            }
          }
          tx = fish.gx; ty = fish.gy;
        } else {
          if (fish.goalTime <= 0 || Math.hypot(fish.gx - fish.x, fish.gy - fish.y) < 20) this.pickGoal(fish);
          tx = fish.gx; ty = fish.gy;
        }
        if (depthBias > 0 && !fish.lift) ty = clamp(ty + depthBias, SWIM.yMin + 6, SWIM.yMax - 2);
        // Turtles drift toward the jade pillars' shade when the water is warm.
        if (isTurtle && !fish.lift && (heatStage === 'hot' || heatStage === 'boiling')) {
          const first = this.pillars[0], last = this.pillars[this.pillars.length - 1];
          const shadeX = first && last ? (Math.abs(first.x - tx) <= Math.abs(last.x - tx) ? first.x : last.x) : tx;
          tx += (shadeX - tx) * .35;
        }
        let vx0 = tx - fish.x, vy0 = ty - fish.y; let d = Math.hypot(vx0, vy0);
        if (d < .001) { vx0 = Math.cos(fish.angle); vy0 = Math.sin(fish.angle); d = 1; }
        const ux = vx0 / d, uy = vy0 / d;
        // lazy S-curve drift so straight runs never look ruler-straight;
        // the dragon takes a much broader, slower arc than the twitchy fish
        const wobble = fish.kind === 'dragon'
          ? Math.sin(this.sway * .34 + fish.id * 1.7) * .13
          : Math.sin(this.sway * .62 + fish.id * 1.7) * .20 + Math.sin(this.sway * 1.27 + fish.id * .6) * .10;
        dx = ux - uy * wobble; dy = uy + ux * wobble;

        // loose same-species schooling; the dragon roams alone
        {
          let ax = 0, ay = 0, cx = 0, cy = 0, n = 0;
          for (const other of this.fish) {
            if (other === fish || other.kind !== fish.kind) continue;
            const od = Math.hypot(other.x - fish.x, other.y - fish.y);
            if (od < 72) { ax += Math.cos(other.angle); ay += Math.sin(other.angle); cx += other.x - fish.x; cy += other.y - fish.y; n++; }
          }
          if (n) { const w = .26 / n; dx += ax * w + (cx / 72) * .28; dy += ay * w + (cy / 72) * .28; }
        }

        if (fish.kind === 'dragon') {
          // The dragon glides at an even, majestic pace on a long slow swell —
          // no fishy burst-and-coast. The gentle variation still keeps its
          // speed ratio healthy for the swarm's motion budget.
          const swell = .5 + .5 * Math.sin(this.sway * .9 + fish.id * 1.3);
          burstPulse = .18 + swell * .22;
          targetSpeed = cruise * (.62 + .92 * swell);
        } else {
          // burst-and-coast envelope: a few strong tail beats, then a long quiet glide
          const cycle = (((this.sway * fish.burstRate + fish.burstOffset) % 1) + 1) % 1;
          burstPulse = cycle < .36 ? Math.pow(Math.sin(Math.PI * cycle / .36), 1.35) : 0;
          targetSpeed = cruise * (.62 + .92 * burstPulse);
        }
      }

      /* ---- personal space: scales with sprite size so the dragon keeps a wider berth ----
       * A dragon on its way to or wrapped around a pillar holds its course and is never nudged
       * off the helix: the small fry give way to it instead. */
      const spaceWeight = fish.hide ? .35 : body?.coil ? 0 : 1;
      for (const other of this.fish) {
        if (other === fish) continue;
        const ox = fish.x - other.x, oy = fish.y - other.y; const od = Math.hypot(ox, oy);
        const reach = 15 * (fish.size + other.size);
        if (od > .01 && od < reach) { const push = ((reach - od) / reach) * 2.0 * spaceWeight; dx += ox / od * push; dy += oy / od * push; }
      }
      // A dragon that is coiling owns the water around its pillar. The other residents steer
      // around the shaft (a vertical capsule with a wide berth) instead of crossing the coil;
      // together with the pinned dragon below, this keeps fish from shoving or blocking the wrap.
      if (!fish.hide && !body?.coil) {
        for (const other of this.fish) {
          const coil = other === fish ? null : other.dragon?.coil;
          if (!coil) continue;
          const def = this.pillars[coil.pillar]; if (!def) continue;
          const berth = this.pillarBerth(def, fish.size, fish.x, fish.y);
          if (berth.d < berth.clear) {
            const k = ((berth.clear - berth.d) / berth.clear) * 4.5;
            if (berth.d > .01) { dx += berth.ox / berth.d * k; dy += berth.oy / berth.d * k; }
            else dx += fish.x >= def.x ? k : -k;
          }
        }
      }
      /* ---- soft walls: turn away early so the arc feels voluntary (not while slipping into a spot,
       * and never while the dragon is holding a column) ---- */
      if (!fish.hide && !body?.coil) {
        const wall = chasing ? .34 : 1;
        const leftWall = 52 + (fish.size - 1) * 16, rightWall = SWIM.xMax - 38 - (fish.size - 1) * 18;
        // A lifting dragon follows its own scripted arch; side-wall pushes would bend its glide off course.
        const dragonLift = fish.kind === 'dragon' ? fish.lift : null;
        if (!dragonLift) {
          if (fish.x < leftWall) dx += ((leftWall - fish.x) / 38) * 1.9 * wall;
          if (fish.x > rightWall) dx -= ((fish.x - rightWall) / 38) * 1.9 * wall;
        }
        if (dragonLift) {
          // The dragon's steering vector is a unit heading, so a heavy wall push would bend its aim
          // straight up or down. Its glide/dive goal already owns the altitude; only guard the ceiling.
          if (!dragonLift.leaving && fish.y < DRAGON_LIFT_ALT - 6) dy += ((DRAGON_LIFT_ALT - 6 - fish.y) / 16) * .8;
        } else if (fish.lift && !fish.lift.leaving) {
          // In the open band: soft ceiling so nobody leaves the window, and a gentle floor to stay up.
          const ceiling = -LOFT_LOGICAL + 14 + (fish.size - 1) * 8;
          if (fish.y < ceiling) dy += ((ceiling - fish.y) / 16) * 1.9;
          if (fish.y > -6) dy -= ((fish.y + 6) / 14) * 1.4;
        } else {
          const atSurface = fish.moodState?.kind === 'lookup' || fish.moodState?.kind === 'beg' || fish.moodState?.kind === 'peck-rain';
          const topWall = atSurface ? SWIM.yMin + 2 : SWIM.yMin + 30 + (fish.size - 1) * 6 + depthBias * .8 + Math.min(0, this.phase.heightBias * 1.6);
          const bottomWall = SWIM.yMax - 16 - (fish.size - 1) * 6;
          if (fish.y < topWall) dy += ((topWall - fish.y) / 30) * 1.9;
          if (fish.y > bottomWall) dy -= ((fish.y - bottomWall) / 16) * 1.7 * (chasing ? .3 : 1);
        }
      }

      // Annoyed residents keep their distance from a pointer that teased them (no startle, no shelter dash).
      if (this.lifeTime < this.annoyedUntil && this.pointer.inside && !fish.hide && !body?.coil) {
        const p = this.pointer; const ox = fish.x - p.x, oy = fish.y - p.y; const od = Math.hypot(ox, oy);
        if (od < DART.annoySpacing) { const k = od > .01 ? 1.6 : 1; dx += (od > .01 ? ox / od : Math.cos(fish.angle)) * k; dy += (od > .01 ? oy / od : Math.sin(fish.angle)) * k; }
      }

      /* ---- smooth turn toward the desired heading ---- */
      if (Math.abs(dx) + Math.abs(dy) < 1e-5) { dx = Math.cos(fish.angle); dy = Math.sin(fish.angle); }
      const want = Math.atan2(dy, dx);
      let delta = want - fish.angle;
      while (delta > Math.PI) delta -= TAU;
      while (delta < -Math.PI) delta += TAU;
      // A long dragon cannot pivot on the spot: its heading may only swing as fast as its
      // turning circle allows (radius DRAGON_TURN_RADIUS). Without this it doubled back on
      // itself when leaving a pillar at walking pace and folded its tail into a hairpin.
      if (fish.kind === 'dragon' && !body?.coil) turnRate = Math.min(turnRate, fish.speed / DRAGON_TURN_RADIUS);
      const maxTurn = turnRate * safeDt;
      fish.angle += clamp(delta * Math.min(1, safeDt * 5.2), -maxTurn, maxTurn);
      if (fish.angle > Math.PI) fish.angle -= TAU; else if (fish.angle < -Math.PI) fish.angle += TAU;
      const steerEffort = Math.min(1, Math.abs(delta) / .8);
      // A long body slows for a sharp turn instead of whipping its tail around at full cruising speed.
      if (fish.kind === 'dragon' && !body?.coil) targetSpeed *= 1 - .45 * Math.min(1, Math.abs(delta) / 1.6);

      /* ---- speed eases in, coasts down gently ---- */
      const accel = targetSpeed > fish.speed ? 3.6 : 1.75;
      fish.speed += (targetSpeed - fish.speed) * Math.min(1, safeDt * accel);
      fish.speed = clamp(fish.speed, 2.5, Math.max(cruise * 1.5, targetSpeed * 1.22 + 3));

      fish.x += Math.cos(fish.angle) * fish.speed * safeDt;
      fish.y += Math.sin(fish.angle) * fish.speed * safeDt;

      // hard safety bounds: clamp position only; the soft walls already rotate the heading
      // smoothly, so never snap-flip the angle here (that would look like a teleport-turn).
      fish.x = clamp(fish.x, SWIM.xMin, SWIM.xMax);
      fish.y = clamp(fish.y, floorY(fish), SWIM.yMax);
      if (!Number.isFinite(fish.x + fish.y + fish.angle + fish.speed)) {
        fish.lift = null;
        fish.x = fish.hx; fish.y = fish.hy; fish.angle = fish.dir === 1 ? 0 : Math.PI; fish.speed = cruise; fish.startle = 0;
      }

      /* ---- the dragon's body: remember where the head has been, and how deep it was ---- */
      if (body && body.coil?.phase === 'rest') {
        // Perched on a pillar the head stays exactly where it settled and only turns its gaze.
        // Letting it creep while it turns would scribble a knot of trail points the body would
        // later have to crawl through, snapping the tail from one side of the knot to the other.
        fish.x = body.px; fish.y = body.py;
      } else if (body) {
        const pts = body.trail; const last = pts[pts.length - 1]!; const prev = pts[pts.length - 2] ?? last;
        const mx = fish.x - last.x, my = fish.y - last.y;
        if (mx * mx + my * my >= 1) {
          // Another fish shoving the head can push it back along its own path. Recording that
          // would fold the trail onto itself, and the body behind would have to snap through
          // the fold; a real swimmer only ever lays path down ahead of itself.
          if (mx * (last.x - prev.x) + my * (last.y - prev.y) > 0) {
            pts.push({ x: fish.x, y: fish.y, z: body.coil ? Math.cos(body.coil.theta) : 1 });
            if (pts.length > DRAGON_TRAIL_MAX) pts.splice(0, pts.length - DRAGON_TRAIL_MAX);
          }
        }
      }

      /* ---- facing hysteresis: wait until mostly horizontal before flipping ---- */
      const cx = Math.cos(fish.angle);
      const nextDir: 1 | -1 = cx > .2 ? 1 : cx < -.2 ? -1 : fish.dir;
      if (nextDir !== fish.dir) { fish.dir = nextDir; fish.turnHold = .13; }

      /* ---- tail beat ---- */
      let intensity: number;
      if (fish.kind === 'dragon') {
        // A dragon undulates continuously: the wave rolls neck→tail with a slow,
        // unhurried cadence, never freezing into a beatless glide. Bursts and
        // steering only add a little urgency; it stays graceful even while turning.
        intensity = Math.min(1, .34 + burstPulse * .34 + steerEffort * .22 + effortExtra * .2);
        const cadence = reducedMotion ? .8 : (1.05 + burstPulse * .55 + steerEffort * .3 + effortExtra * .4);
        fish.beat = (fish.beat + safeDt * cadence) % 1;
      } else {
        // fish: swing fast while bursting/turning, hold neutral on a glide
        intensity = Math.max(burstPulse, effortExtra, steerEffort * .55);
        if (fish.speed < cruise * .45) intensity = Math.max(intensity, .45);
        const cadence = reducedMotion ? 1.4 : (1.75 + burstPulse * 2.3 + steerEffort * .8 + effortExtra * 1.2);
        if (intensity > .16) fish.beat = (fish.beat + safeDt * cadence) % 1;
      }
      fish.intensity = intensity;

      /* ---- eating: snap at a claimed pellet, or opportunistically at anything drifting past a hungry mouth ---- */
      if (fish.startle <= 0 && !fish.hide && this.pellets.length) {
        const biteRadius = 8.5 + (fish.size - 1) * 4;
        let eaten: Pellet | null = null;
        if (food && this.pellets.includes(food) && Math.hypot(fish.x - food.x, fish.y - food.y) < biteRadius + 2.5) eaten = food;
        else if (!chasing && fish.hunger > .22) {
          for (const p of this.pellets) {
            if (Math.hypot(fish.x - p.x, fish.y - p.y) < biteRadius) { eaten = p; break; }
          }
        }
        if (eaten) this.swallow(fish, eaten);
      }
    }

    // Soft position relaxation: steering keeps fish apart early, this guarantees
    // two sprites never sit on the same spot when they cross or share a pellet.
    // A resident resting at a spot anchor stays pinned; the free fish yields instead.
    for (let pass = 0; pass < 2; pass++) {
      for (let i = 0; i < this.fish.length; i++) for (let j = i + 1; j < this.fish.length; j++) {
        const a = this.fish[i]!, b = this.fish[j]!;
        let ox = b.x - a.x, oy = b.y - a.y; let d = Math.hypot(ox, oy);
        const minD = 12.5 * (a.size + b.size);
        if (d >= minD) continue;
        if (d < .01) { ox = Math.cos(a.angle + 1.3); oy = Math.sin(a.angle + 1.3); d = 1; }
        // A dragon that is approaching or holding a pillar is scripted: pin the whole coil so
        // no fish can shove the head off its helix (which used to stall the wrap and fold the body).
        const aCoil = !!a.dragon?.coil, bCoil = !!b.dragon?.coil;
        const aPinned = aCoil || a.hide?.phase === 'inside' || !!a.leap || !!a.moodState?.pinned;
        const bPinned = bCoil || b.hide?.phase === 'inside' || !!b.leap || !!b.moodState?.pinned;
        if (aPinned && bPinned) continue;
        let push = (minD - d) * (aPinned || bPinned ? 1 : .5);
        // Let the free fish slide out over a few frames instead of being teleported by a deep overlap.
        if (aCoil || bCoil) push = Math.min(push, 4);
        if (!aPinned) { a.x -= ox / d * push; a.y -= oy / d * push; }
        if (!bPinned) { b.x += ox / d * push; b.y += oy / d * push; }
      }
    }
    for (const fish of this.fish) {
      if (fish.hide?.phase === 'inside' || fish.leap || fish.moodState?.pinned) continue;
      // Hard guarantee of the pillar berth: a fish that its steering could not turn away in time
      // slides out of the coiled dragon's capsule at a gentle pace instead of crossing the wrap.
      if (!fish.dragon) {
        const coil = this.fish.find(f => f !== fish && f.dragon?.coil)?.dragon?.coil;
        const def = coil ? this.pillars[coil.pillar] : null;
        if (def) {
          const berth = this.pillarBerth(def, fish.size, fish.x, fish.y);
          if (berth.d < berth.clear) {
            const step = Math.min(berth.clear - berth.d, 3);
            if (berth.d > .01) { fish.x += berth.ox / berth.d * step; fish.y += berth.oy / berth.d * step; }
            else fish.x += (fish.x >= def.x ? 1 : -1) * step;
          }
        }
      }
      fish.x = clamp(fish.x, SWIM.xMin, SWIM.xMax); fish.y = clamp(fish.y, floorY(fish), SWIM.yMax);
    }

    if (this.pellets.length > 14) this.pellets.splice(0, this.pellets.length - 14);
    const expiredGolden = this.pellets.filter(p => p.kind === 'golden' && p.age >= 30);
    if (expiredGolden.length) {
      this.pellets = this.pellets.filter(p => p.kind !== 'golden');
      this.events.push({ kind: 'golden-expired' });
      for (const p of expiredGolden) this.ripples.push({ x: p.x, y: p.y, age: 0, size: 14 });
    }
    if (this.pellets.some(p => p.kind === 'plankton' && p.age >= 12)) this.pellets = this.pellets.filter(p => !(p.kind === 'plankton' && p.age >= 12));
    for (const p of this.pellets) {
      p.age += safeDt;
      if (p.rest) { p.restAge += safeDt; continue; }
      p.vy = Math.min(PELLET_FALL_MAX, p.vy + safeDt * PELLET_FALL_ACCEL);
      p.y += p.vy * safeDt;
      // Food sinks under real physics; the CPU current only nudges it a couple of pixels.
      const currentPush = flowStage === 'surge' ? 1.8 : flowStage === 'busy' ? .9 : 0;
      p.x = clamp(p.x + (Math.sin(p.age * 2.3 + p.phase) * 7 + p.drift + currentPush) * safeDt, 20, 300);
      if (p.y >= PELLET_LAND_Y) {
        p.y = PELLET_LAND_Y; p.rest = true; p.restAge = 0; p.vy = 0;
        this.ripples.push({ x: p.x, y: p.y + 1, age: 0, size: 5 });
      }
    }
    for (const r of this.ripples) r.age += safeDt;
    this.ripples = this.ripples.filter(r => r.age < .85);

    // dragon aura: golden flecks drift up off the guardian's whole body (never while reduced motion)
    this.sparkClock += safeDt;
    const dragon = this.fish.find(f => f.dragon);
    const flowAura = flowStage === 'busy' || flowStage === 'surge' ? 1.35 : 1;
    const heatAura = heatStage === 'boiling' ? .5 : heatStage === 'hot' ? .7 : 1;
    const baseSpark = reducedMotion ? 1.1 : flowStage === 'surge' ? .26 : .44;
    const sparkEvery = baseSpark / (flowAura * heatAura);
    if (dragon && !reducedMotion && this.sparkClock >= sparkEvery) {
      this.sparkClock = 0;
      const nodes = this.dragonPose(dragon).nodes;
      const node = nodes[Math.floor(Math.random() * nodes.length)]!;
      this.sparks.push({
        x: clamp(node.x + (Math.random() - .5) * 8, 6, LOGICAL_W - 6),
        y: clamp(node.y + (Math.random() - .5) * 6 - 2, LIFT_TOP_Y + 2, LOGICAL_H - 12),
        age: 0, life: .7 + Math.random() * .5, drift: (Math.random() - .5) * 10,
      });
      if (this.sparks.length > 16) this.sparks.splice(0, this.sparks.length - 16);
    }
    for (const s of this.sparks) { s.age += safeDt; s.y -= safeDt * 7; s.x += Math.sin(s.age * 9 + s.drift) * safeDt * 5; }
    this.sparks = this.sparks.filter(s => s.age < s.life);

    this.stepFireworks(safeDt);

    /* ---- BubbleDirector: update every bubble in place, popping heat bubbles at y≈62. ---- */
    const bubbleMove = reducedMotion ? .45 : 1;
    for (let i = this.bubbles.length - 1; i >= 0; i--) {
      const b = this.bubbles[i]!;
      b.age += safeDt;
      if (b.source === 'heat') {
        b.vy = Math.min(112, b.vy + (b.acceleration ?? 0) * safeDt);
        b.y -= b.vy * safeDt * bubbleMove;
        b.x += (b.vx + Math.sin(b.age * 4.1 + b.wobble) * (b.size >= 2 ? 2.2 : 1.2)) * safeDt * bubbleMove;
        if (b.y <= (b.popY ?? WATER_SURFACE_Y)) {
          this.popBubble(b.x, b.size);
          this.bubbles.splice(i, 1);
          continue;
        }
      } else if (b.source === 'current') {
        b.x += b.vx * safeDt * bubbleMove;
        b.y += Math.sin(b.age * 3 + b.wobble) * safeDt * 2.4;
        if (b.x < 6 || b.x > LOGICAL_W - 6) { this.bubbles.splice(i, 1); continue; }
      } else if (b.source === 'pressure') {
        b.y -= b.vy * safeDt * bubbleMove;
        b.x += (Math.sin(b.age * 1.25 + b.wobble) * 1.8 + b.vx) * safeDt * bubbleMove;
      } else {
        b.y -= b.vy * safeDt * bubbleMove;
        b.x += (Math.sin(b.age * 3 + b.wobble) * 5 + b.vx) * safeDt * bubbleMove;
      }
      if (b.age >= b.life || b.y <= (b.popY ?? 30)) { this.bubbles.splice(i, 1); continue; }
      if (b.x < 4) b.x = 4; else if (b.x > LOGICAL_W - 4) b.x = LOGICAL_W - 4;
    }
    for (let i = this.pops.length - 1; i >= 0; i--) {
      const pop = this.pops[i]!;
      pop.age += safeDt;
      if (pop.age >= pop.life) this.pops.splice(i, 1);
    }

    /* ---- breath: CPU flow sets the interval; low tide and pressure/heat adjust it. ---- */
    const tideBreath = tideStage === 'critical' ? 1.6 : tideStage === 'low' ? 1.25 : 1;
    const breathInterval = (reducedMotion ? 2.6 : flowStage === 'surge' ? .38 : flowStage === 'busy' ? .70 : 1.35) * tideBreath;
    this.bubbleClock += safeDt;
    if (this.bubbleClock >= breathInterval) {
      this.bubbleClock = 0;
      if (this.bubbleCount('breath') < 8) {
        const free = this.fish.filter(fish => !fish.hide);
        const fish = free.length ? free[Math.floor(Math.random() * free.length)]! : null;
        if (fish) {
          this.spawnBubble({
            x: fish.x + Math.cos(fish.angle) * 9, y: fish.y + Math.sin(fish.angle) * 6 - 2,
            vx: 0, vy: 13 + Math.random() * 10, wobble: Math.random() * TAU,
            size: Math.random() < .22 ? 2 : 1, life: 1.6 + Math.random() * 1.2,
            source: 'breath', emitterId: `fish-${fish.id}`, tint: 'pale',
          });
        }
      }
    }
    // Occupied spots still breathe; pressure slows and enlarges the bubbles, heat speeds them slightly.
    this.spotBubbleClock += safeDt;
    const spotInterval = (reducedMotion ? 2.8 : 1.6)
      * (pressureStage === 'tight' || pressureStage === 'critical' ? 1.2 : 1)
      * (heatStage === 'hot' || heatStage === 'boiling' ? .8 : 1);
    if (this.spotBubbleClock >= spotInterval) {
      this.spotBubbleClock = 0;
      const occupied = SPOTS.filter(s => this.spotOccupant(s.id)?.hide?.phase === 'inside');
      if (occupied.length && this.bubbleCount('breath') < 8) {
        const s = occupied[Math.floor(Math.random() * occupied.length)]!;
        const pressBig = pressureStage === 'critical';
        const size = pressBig && Math.random() < .45 ? 3 : (pressureStage !== 'normal' || Math.random() < .25) ? 2 : 1;
        this.spawnBubble({
          x: s.entry[0] + (Math.random() - .5) * 6, y: s.entry[1] - 4,
          vx: 0, vy: (pressureStage === 'normal' ? 13 + Math.random() * 10 : 9 + Math.random() * 6),
          wobble: Math.random() * TAU, size, life: 2.0 + Math.random() * 1.2,
          source: 'breath', emitterId: `spot-${s.id}`, tint: 'pale',
        });
      }
    }
    // Pearl-bay vents: present around the clam until reef storage gets low; they are not affected by fish hunger.
    this.clamBubbleClock += safeDt;
    if (storageStage !== 'low' && storageStage !== 'critical' && this.bubbleEmitterCount('breath', 'clam-bay') === 0) {
      const clamInterval = storageStage === 'tight' ? 2.6 : 1.5;
      if (this.clamBubbleClock >= clamInterval) {
        this.clamBubbleClock = 0;
        if (this.bubbleCount('breath') < 8) {
          this.spawnBubble({
            x: 247 + (Math.random() - .5) * 10, y: 236,
            vx: 0, vy: 11 + Math.random() * 7, wobble: Math.random() * TAU,
            size: 1, life: 1.8 + Math.random() * .6, source: 'breath', emitterId: 'clam-bay', tint: 'mint',
          });
        }
      }
    }

    /* ---- heat vents: 1 warm / 3 hot / 5 boiling fixed emitters, grouped and accelerating to the surface. ---- */
    const nextHeatInterval = (): number => heatStage === 'boiling' ? .18 + Math.random() * .16
      : heatStage === 'hot' ? .55 + Math.random() * .4 : 3.6 + Math.random() * 1.0;
    if (this.lastHeatStage !== heatStage) {
      this.lastHeatStage = heatStage;
      this.heatVentClock.fill(0);
      this.heatVentNext = HEAT_VENTS.map(() => nextHeatInterval());
    }
    if (heatStage === 'warm' || heatStage === 'hot' || heatStage === 'boiling') {
      let heatTarget = heatStage === 'boiling' ? 34 : heatStage === 'hot' ? 14 : 2;
      if (reducedMotion) heatTarget = heatStage === 'boiling' ? Math.min(heatTarget, 20) : heatStage === 'hot' ? Math.min(heatTarget, 10) : heatTarget;
      for (const index of HEAT_VENT_INDEXES[heatStage]) {
        const vent = HEAT_VENTS[index]!;
        const clock = (this.heatVentClock[index] ?? 0) + safeDt;
        this.heatVentClock[index] = clock;
        if (clock < (this.heatVentNext[index] ?? .4)) continue;
        this.heatVentClock[index] = 0;
        this.heatVentNext[index] = nextHeatInterval();
        if (this.bubbleCount('heat') >= heatTarget) continue;
        const group = heatStage === 'boiling' ? 2 + (Math.random() < .45 ? 1 : 0)
          : heatStage === 'hot' ? 1 + (Math.random() < .5 ? 1 : 0)
          : 1 + (Math.random() < .35 ? 1 : 0);
        for (let g = 0; g < group && this.bubbleCount('heat') < heatTarget; g++) {
          const boiling = heatStage === 'boiling';
          const hot = heatStage === 'hot';
          const size = boiling ? (Math.random() < .34 ? 3 : Math.random() < .5 ? 2 : 1) : hot ? (Math.random() < .35 ? 2 : 1) : 1;
          const life = boiling ? 2.7 + Math.random() * .3 : hot ? 3.5 + Math.random() * .4 : 2.9 + Math.random() * .5;
          const vy = boiling ? 55 + Math.random() * 37 : hot ? 42 + Math.random() * 20 : 28 + Math.random() * 14;
          this.spawnBubble({
            x: vent.x + (Math.random() - .5) * 2 + (g - (group - 1) / 2) * .9,
            y: vent.y - 1,
            vx: boiling ? (Math.random() - .5) * 6 : hot ? (Math.random() - .5) * 4 : (Math.random() - .5) * 2,
            vy, wobble: Math.random() * TAU, size,
            life, source: 'heat', emitterId: `vent-${index}`, popY: WATER_SURFACE_Y,
            acceleration: boiling ? 8 + Math.random() * 10 : 0,
            tint: boiling ? (Math.random() < .55 ? 'coral' : 'gold') : 'gold',
          });
        }
      }
    }

    /* ---- memory pressure bubbles: slow, larger, from cave/reff seams; below heat priority. ---- */
    const pressureTarget = pressureStage === 'critical' ? 8 : pressureStage === 'tight' ? 4 : 0;
    if (pressureTarget > 0) {
      this.pressureBubbleClock += safeDt;
      const pressureInterval = pressureStage === 'critical' ? .82 : 1.65;
      if (this.pressureBubbleClock >= pressureInterval) {
        this.pressureBubbleClock = 0;
        if (this.bubbleCount('pressure') < pressureTarget) {
          const seam = PRESSURE_SEAMS[Math.floor(Math.random() * PRESSURE_SEAMS.length)]!;
          this.spawnBubble({
            x: seam[0] + (Math.random() - .5) * 5, y: seam[1] + (Math.random() - .5) * 3,
            vx: (Math.random() - .5) * 2, vy: 9 + Math.random() * 7, wobble: Math.random() * TAU,
            size: pressureStage === 'critical' && Math.random() < .55 ? 3 : 2,
            life: 6 + Math.random() * 3, source: 'pressure', tint: 'pale',
          });
        }
      }
    }

    /* ---- CPU flow bubbles: tiny horizontal drifters near the current lanes. ---- */
    if (flowStage === 'busy' || flowStage === 'surge') {
      this.currentBubbleClock += safeDt;
      const currentInterval = flowStage === 'surge' ? .20 : .42;
      const currentTarget = flowStage === 'surge' ? 6 : 3;
      if (this.currentBubbleClock >= currentInterval) {
        this.currentBubbleClock = 0;
        if (this.bubbleCount('current') < currentTarget) {
          const lane = Math.floor(Math.random() * 12);
          const y = 66 + ((lane * 29 + 7) % 124);
          this.spawnBubble({
            x: 10 + Math.random() * 230, y,
            vx: flowStage === 'surge' ? 18 + Math.random() * 14 : 12 + Math.random() * 12,
            vy: 0, wobble: Math.random() * TAU, size: 1, life: 1.2, source: 'current', tint: 'pale',
          });
        }
      }
    }

    /* ---- the ruin pillar rises out of the sand only while 阿曜 coils around it ---- */
    const coiled = this.fish.some(f => f.dragon?.coil);
    if (reducedMotion) {
      this.pillarRise = coiled ? 1 : 0;
      this.pillarHold = 0;
    } else if (coiled) {
      this.pillarHold = 2.0;
      this.pillarRise = Math.min(1, this.pillarRise + safeDt / 1.4);
    } else if (this.pillarHold > 0) {
      this.pillarHold = Math.max(0, this.pillarHold - safeDt);
      this.pillarRise = Math.min(1, this.pillarRise + safeDt / 1.4);
    } else {
      this.pillarRise = Math.max(0, this.pillarRise - safeDt / 1.2);
    }
  }

  /** Draw one resident sprite centred on its logical position (shared by normal and tucked layers). */
  private paintOne(ctx: CanvasRenderingContext2D, fish: Fish, ox = 0, oy = 0): void {
    const frame = creatureFrame(fish.kind, fish.beat, fish.intensity, fish.turnHold);
    drawFish(ctx, fish.kind, Math.round(fish.x + ox), Math.round(fish.y + oy), fish.dir === 1, frame, fish.koi?.stage, fish.spriteId);
    if ((fish.glowTtl ?? 0) > 0) {
      const ttl = fish.glowTtl!; const a = ttl < 5 ? ttl / 5 : 1;
      const tx = Math.round(fish.x + ox - Math.cos(fish.angle) * (10 + fish.size * 4));
      const ty = Math.round(fish.y + oy - Math.sin(fish.angle) * (8 + fish.size * 4));
      ctx.fillStyle = `rgba(147,230,205,${(.5 * a).toFixed(3)})`;
      ctx.fillRect(tx - 1, ty, 3, 2);
      ctx.fillStyle = `rgba(224,255,250,${(.85 * a).toFixed(3)})`;
      ctx.fillRect(tx, ty, 2, 2);
    }
  }

  /** One step of a resident that is leaping the gate (the koi) or diving back in along the same arch (the new dragon). */
  private stepLeap(fish: Fish, dt: number): void {
    const leap = fish.leap!; leap.t += dt;
    const face = (angle: number): void => {
      fish.angle = angle;
      const cx = Math.cos(angle);
      if (cx > .2) fish.dir = 1; else if (cx < -.2) fish.dir = -1;
    };
    if (leap.phase === 'approach') {
      const dx = GATE.start[0] - fish.x, dy = GATE.start[1] - fish.y; const d = Math.hypot(dx, dy);
      let delta = Math.atan2(dy, dx) - fish.angle;
      while (delta > Math.PI) delta -= TAU;
      while (delta < -Math.PI) delta += TAU;
      fish.angle += clamp(delta * Math.min(1, dt * 6), -8 * dt, 8 * dt);
      fish.speed = LEAP_APPROACH_SPEED; fish.intensity = 1; fish.beat = (fish.beat + dt * 5) % 1;
      fish.x = clamp(fish.x + Math.cos(fish.angle) * fish.speed * dt, SWIM.xMin, SWIM.xMax);
      fish.y = clamp(fish.y + Math.sin(fish.angle) * fish.speed * dt, SWIM.yMin, SWIM.yMax);
      face(fish.angle);
      if (d < 6 || leap.t > LEAP_APPROACH_MAX) { fish.x = GATE.start[0]; fish.y = GATE.start[1]; face(LEAP.at(0).angle); leap.phase = 'runup'; leap.t = 0; }
      return;
    }
    if (leap.phase === 'runup') {
      face(LEAP.at(0).angle);
      fish.speed = 0; fish.intensity = 1; fish.beat = (fish.beat + dt * 7) % 1;
      if (leap.t >= LEAP_RUNUP) { leap.phase = 'leap'; leap.t = 0; }
      return;
    }
    if (leap.phase === 'leap') {
      // Eases in: slow off the reef, fastest through the gate.
      const u = Math.min(1, leap.t / LEAP_TIME);
      const pt = LEAP.at(LEAP.apexS * u * u);
      fish.x = pt.x; fish.y = pt.y; face(pt.angle);
      fish.speed = (LEAP.apexS * 2 * u) / LEAP_TIME; fish.intensity = 1; fish.beat = (fish.beat + dt * 9) % 1;
      if (Math.random() < dt * 26) this.addBubble(fish.x, fish.y + 5, 1, 'user');
      if (u >= 1) this.evolve(fish);
      return;
    }
    // land: the dragon follows the rest of the arch back into the water
    const u = Math.min(1, leap.t / LAND_TIME);
    const pt = LEAP.at(LEAP.apexS + (LEAP.length - LEAP.apexS) * (1 - (1 - u) * (1 - u)));
    const body = fish.dragon!;
    const moved = Math.hypot(pt.x - fish.x, pt.y - fish.y);
    fish.x = pt.x; fish.y = pt.y; face(pt.angle);
    fish.speed = dt > 1e-4 ? moved / dt : 0; fish.intensity = .6; fish.beat = (fish.beat + dt * 2) % 1;
    if (moved >= 1) {
      body.trail.push({ x: fish.x, y: fish.y, z: 1 });
      if (body.trail.length > DRAGON_TRAIL_MAX) body.trail.splice(0, body.trail.length - DRAGON_TRAIL_MAX);
    }
    body.px = fish.x; body.py = fish.y;
    body.wavePhase += dt * 2.4;
    if (u >= 1) { fish.leap = null; fish.speed = 30; body.coilIn = 12; this.pickGoal(fish); }
  }

  /** The koi passes through the gate: it becomes the guardian dragon, whose body lies along the arch it just leapt. */
  private evolve(koi: Fish): void {
    const index = this.fish.indexOf(koi); if (index < 0) return;
    this.fish.splice(index, 1);
    const apex = LEAP.at(LEAP.apexS);
    const dragon = this.makeCreature('dragon', koi.id, DRAGON_SLOT);
    dragon.x = apex.x; dragon.y = apex.y; dragon.angle = apex.angle; dragon.dir = 1; dragon.speed = 120;
    const body = this.makeDragonBody(dragon);
    body.trail = [];
    for (let s = 0; s <= LEAP.apexS; s += 1) { const pt = LEAP.at(s); body.trail.push({ x: pt.x, y: pt.y, z: 1 }); }
    body.px = dragon.x; body.py = dragon.y; body.coilIn = 12; body.wave = 1; body.wavePhase = 0;
    dragon.dragon = body; dragon.leap = { phase: 'land', t: 0 };
    this.fish.push(dragon);
    // The koi is consumed and the dragon's lock opens: the tank persists both.
    this.koiSeconds = 0; this.unlocked = true; this.replayReady = false;
    this.selection = clampResidentSelection({ mode: this.selection.mode, species: [...this.selection.species.filter(kind => kind !== 'koi' && kind !== 'dragon'), 'dragon'] });
    this.events.push({ kind: 'ascended' });
    this.bursts = [
      { delay: 0, x: 160, y: 16, color: 0 }, { delay: .35, x: 100, y: 78, color: 1 }, { delay: .7, x: 232, y: 70, color: 2 },
      { delay: 1.05, x: 60, y: 112, color: 3 }, { delay: 1.4, x: 246, y: 118, color: 0 },
    ];
  }

  private stepFireworks(dt: number): void {
    for (const burst of this.bursts) {
      burst.delay -= dt;
      if (burst.delay > 0) continue;
      for (let k = 0; k < 28; k++) {
        const a = (k / 28) * TAU + (Math.random() - .5) * .2, v = 18 + Math.random() * 28;
        this.fireworks.push({ x: burst.x, y: burst.y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, age: 0, life: .9 + Math.random() * .5, color: burst.color });
      }
      for (let k = 0; k < 12; k++) {
        const a = (k / 12) * TAU + .2, v = (18 + Math.random() * 28) * .55;
        this.fireworks.push({ x: burst.x, y: burst.y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, age: 0, life: .7 + Math.random() * .4, color: burst.color + 1 });
      }
    }
    this.bursts = this.bursts.filter(burst => burst.delay > 0);
    for (const f of this.fireworks) { f.age += dt; f.x += f.vx * dt; f.y += f.vy * dt; f.vx *= 1 - dt * .9; f.vy = f.vy * (1 - dt * .9) + 30 * dt; }
    this.fireworks = this.fireworks.filter(f => f.age < f.life);
  }

  /** Residents tucked behind the scenery (cave mouth clipped to the arch, kelp behind its blades).
   *  Call before paintReefMotion so the seaweed covers a kelp hider, then paint() for everyone else. */
  paintTucked(ctx: CanvasRenderingContext2D): void {
    for (const fish of this.fish) {
      const hide = fish.hide;
      if (!hide) continue;
      const spot = SPOT_BY_ID[hide.spot];
      if (!this.tucked(fish, spot)) continue;
      const peek = this.peekOffset(fish, spot);
      if (spot.id === 'cave') {
        ctx.save();
        ctx.beginPath(); ctx.ellipse(CAVE_CLIP.x, CAVE_CLIP.y, CAVE_CLIP.rx, CAVE_CLIP.ry, 0, 0, TAU); ctx.clip();
        this.paintOne(ctx, fish, peek.x, peek.y);
        // shadow the mouth so the hider reads as inside the rock, not pasted on top
        ctx.fillStyle = 'rgba(24,18,48,.42)';
        ctx.fillRect(CAVE_CLIP.x - CAVE_CLIP.rx - 1, CAVE_CLIP.y - CAVE_CLIP.ry - 1, CAVE_CLIP.rx * 2 + 2, CAVE_CLIP.ry * 2 + 2);
        ctx.restore();
      } else if (spot.id === 'kelp') {
        ctx.save();
        ctx.globalAlpha = .86;
        this.paintOne(ctx, fish, peek.x, peek.y);
        ctx.restore();
      }
    }
  }

  /** The dragon's far side, drawn before the pillars so a wrap can pass behind them. */
  paintDragonBack(ctx: CanvasRenderingContext2D): void {
    const dragon = this.fish.find(f => f.dragon);
    if (dragon) paintDragon(ctx, this.dragonPose(dragon), 'back');
  }

  /** Paint residents, the dragon's near side, pellets, ripples, bubbles and dragon sparks in logical pixel coordinates. */
  paint(ctx: CanvasRenderingContext2D): void {
    const ordered = [...this.fish].filter(fish => {
      if (fish.dragon) return false;
      const hide = fish.hide;
      return !hide || !this.tucked(fish, SPOT_BY_ID[hide.spot]);
    }).sort((a, b) => a.y - b.y);
    for (const fish of ordered) this.paintOne(ctx, fish);
    const dragon = this.fish.find(f => f.dragon);
    if (dragon) paintDragon(ctx, this.dragonPose(dragon), 'front');
    const warmAura = this.habitat?.heat.stage === 'hot' || this.habitat?.heat.stage === 'boiling';
    for (const s of this.sparks) {
      const k = 1 - s.age / s.life;
      const x = Math.round(s.x), y = Math.round(s.y);
      ctx.fillStyle = warmAura ? `rgba(255,180,96,${Math.min(1, k * 1.4)})` : `rgba(255,226,138,${Math.min(1, k * 1.4)})`;
      ctx.fillRect(x, y, k > .55 ? 2 : 1, k > .55 ? 2 : 1);
      if (k > .6) {
        ctx.fillStyle = warmAura ? `rgba(255,214,150,${(k - .6) * 1.4})` : `rgba(255,246,205,${(k - .6) * 1.4})`;
        ctx.fillRect(x - 1, y + (k > .8 ? 0 : 1), 1, 1);
        ctx.fillRect(x + 2, y + (k > .8 ? 1 : 0), 1, 1);
      }
    }
    for (const f of this.fireworks) {
      const k = 1 - f.age / f.life;
      ctx.fillStyle = fireworkColor(f.color, k);
      ctx.fillRect(Math.round(f.x), Math.round(f.y), k > .55 ? 2 : 1, k > .55 ? 2 : 1);
    }
    for (const p of this.pellets) {
      if (p.glow) {
        const gx = Math.round(p.x), gy = Math.round(p.y);
        ctx.fillStyle = 'rgba(147,230,205,.16)'; ctx.fillRect(gx - 4, gy - 3, 8, 6); ctx.fillRect(gx - 2, gy - 4, 4, 8);
        ctx.fillStyle = 'rgba(191,247,255,.26)'; ctx.fillRect(gx - 2, gy - 2, 4, 4);
      }
      drawPellet(ctx, p.x, p.y, p.kind);
    }
    for (const r of this.ripples) {
      const k = r.age / .85; const radius = 3 + r.size * (1 - (1 - k) * (1 - k));
      drawRipple(ctx, r.x, r.y, radius, Math.max(0, (1 - k) * .7));
      if (r.glow) {
        const alpha = Math.max(0, (1 - k) * .55);
        ctx.fillStyle = `rgba(147,230,205,${alpha.toFixed(3)})`;
        for (let i = 0; i < 16; i++) {
          const a = i / 16 * TAU;
          ctx.fillRect(Math.round(r.x + Math.cos(a) * radius), Math.round(r.y + Math.sin(a) * radius * .38), 1, 1);
        }
      }
    }
    for (const b of this.bubbles) {
      const fade = Math.min(1, (b.life - b.age) * 2.2);
      const alpha = b.source === 'heat' ? .82 * fade : b.source === 'pressure' ? .62 * fade : b.source === 'current' ? .68 * fade : .75 * fade;
      drawBubble(ctx, b.x, b.y, b.size, alpha, b.tint ?? 'pale');
      if (b.glow) {
        ctx.fillStyle = `rgba(200,255,246,${(alpha * 1.1).toFixed(3)})`;
        ctx.fillRect(Math.round(b.x) - 1, Math.round(b.y) - 1, 2, 2);
      }
    }
  }
}

/** Exposed for tests and layout checks. */
export const POND_LOGICAL_WIDTH = LOGICAL_W;

/** Compatibility adapter for callers/tests that still pass the legacy calm/busy/surge tempo. */
function legacyHabitat(tempo: 'calm' | 'busy' | 'surge'): HabitatState {
  const level = tempo === 'surge' ? 1 : tempo === 'busy' ? .6 : .2;
  return {
    flow: { stage: tempo, level },
    pressure: { stage: 'normal', level: 0 },
    heat: { stage: 'normal', level: 0, source: 'none' },
    tide: { stage: 'normal', level: 0 },
    storage: { stage: 'healthy', level: 0 },
    observedAt: {},
  };
}
