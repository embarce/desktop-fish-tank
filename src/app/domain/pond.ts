import { drawBubble, drawFish, drawPellet, drawRipple, creatureDesign, fireworkColor, paintDragon, DRAGON_BODY_RADIUS, type CreatureKind, type DragonNode, type DragonPose, type Stage, type SurfacePop, LOGICAL_W, LOGICAL_H } from '../theme/art';
import { clampResidentSelection, DEFAULT_FISH_ROSTER, residentRoster, residentSelectionKey, type ResidentSelection, type ResidentSpecies } from './model';
import { CAVE_CLIP, GATE, gateAt, PILLARS, SPOT_BY_ID, SPOTS, spotAt, type PillarDef, type SpotDef, type SpotId } from './scenery';
import { koiQualified, koiStage, type KoiStage } from './ascension';
import { creatureClimate, HEAT_VENTS, HEAT_VENT_INDEXES, WATER_SURFACE_Y, type HabitatState } from './habitat';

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
/** Where each fish rests near the reef after 23:00 (same order as HOMES). */
const SLEEP_SPOTS: readonly (readonly [number, number])[] = [
  [78, 194], [112, 188], [96, 204],
  [152, 196], [196, 184],
  [64, 182], [238, 194],
  [214, 204],
  [166, 190],
];
/** The guardian dragon roams the whole tank in long lazy runs; at night it roosts coiled around a pillar. */
const DRAGON_HOME: readonly [number, number] = [156, 126];
const DRAGON_ORBIT: readonly [number, number] = [126, 65];
const DRAGON_SLEEP: readonly [number, number] = [132, 190];
/** The dragon's body is a spine of nodes resampled along the path its head has travelled. */
const DRAGON_SEGMENTS = 90;
const DRAGON_SPACING = 2.1;
const DRAGON_NECK_GAP = 4;
const DRAGON_TRAIL_MAX = DRAGON_SEGMENTS * DRAGON_SPACING + 48;
/** Wrapping a pillar: vertical travel per radian, how fast the head may turn
 *  while it rounds the column, and when the dragon goes looking for a pillar on its own. */
const COIL_PITCH = 8.1;
/** A night roost starts at the foot of the column
 *  and winds up, so the dragon sleeps with its head near the top and its tail hanging below. */
const SLEEP_PITCH = 8;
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
  sx: number; sy: number;
  startle: number; fleeX: number; fleeY: number;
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
}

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
  /** Height gained per radian of wrap: the tight daytime helix or the steeper night roost. */
  pitch: number;
  /** True while this coil is the night roost: starts at the pillar's foot and winds up. */
  roost: boolean;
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

/** Why a resident occupies a scenery spot. */
export type HideMode = 'hide' | 'visit' | 'sleep';
/** 'to' = swimming to the doorway/anchor, 'inside' = resting at the anchor, 'out' = swimming back to the doorway. */
export type HidePhase = 'to' | 'inside' | 'out';
export interface HideState {
  spot: SpotId; mode: HideMode; phase: HidePhase;
  /** Seconds left before leaving (hide/visit); unused while asleep. */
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
      kind: 'spot'; spot: SpotId; action: 'called' | 'poke' | 'leaving' | 'wait' | 'sleeping' | 'none';
      occupant?: string; blocked?: string;
    }
  | { kind: 'pillar'; pillar: string; action: 'summoned' | 'sleeping' | 'none' }
  | { kind: 'gate'; action: GateTapAction; seconds?: number };
export interface Pellet {
  id: number; x: number; y: number; rest: boolean;
  kind: 'normal' | 'golden' | 'plankton';
  /** Seconds since spawning and since landing on the reef. */
  age: number; restAge: number;
  /** Sink speed and drift phase for the lazy sway while falling. */
  vy: number; phase: number; drift: number;
}
export interface Ripple { x: number; y: number; age: number; size: number; }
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
}
/** Golden aura flecks trailing behind the guardian dragon. */
export interface Spark { x: number; y: number; age: number; life: number; drift: number; }

const TAU = Math.PI * 2;
const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

interface Slot { home: readonly [number, number]; orbit: readonly [number, number]; sleep: readonly [number, number]; }

/** A lone resident's wide central territory, so a single-fish tank still feels alive. */
const LONE_SLOT: Slot = { home: [184, 166], orbit: [84, 42], sleep: [170, 196] };
/** The koi's lane in a shared tank: centre water, clear of the reef lanes the default school uses. */
const KOI_SLOT: Slot = { home: [150, 138], orbit: [60, 40], sleep: [150, 196] };

/** Home, roaming territory and bedtime spot for each non-dragon resident of the current roster. */
function rosterSlots(roster: readonly ResidentSpecies[]): Slot[] {
  const kinds = roster.filter(kind => kind !== 'dragon' && kind !== 'koi');
  const hasKoi = roster.includes('koi');
  let slots: Slot[];
  // The default nine-fish school keeps its hand-tuned reef lanes.
  if (kinds.length === DEFAULT_FISH_ROSTER.length && kinds.every((kind, i) => kind === DEFAULT_FISH_ROSTER[i])) {
    slots = HOMES.map((home, i) => ({ home, orbit: ORBITS[i]!, sleep: SLEEP_SPOTS[i]! }));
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
      const sx = clamp(76 + ((i * 53 + 17) % 164), 72, 246);
      const sy = 186 + ((i * 29) % 14);
      return { home: [Math.round(hx), Math.round(hy)] as const, orbit: [50, 34] as const, sleep: [Math.round(sx), Math.round(sy)] as const };
    });
  }
  // The koi is appended after the school: on its own it gets the wide territory, otherwise its own lane.
  if (hasKoi) slots.push(kinds.length ? KOI_SLOT : LONE_SLOT);
  return slots;
}
const DRAGON_SLOT: Slot = { home: DRAGON_HOME, orbit: DRAGON_ORBIT, sleep: DRAGON_SLEEP };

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
  /** True while residents are actually settled for the night (asleep and motion is allowed). */
  private resting = false;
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
    this.rustle = 0; this.resting = false;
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
      const lane: Slot = { home: [76 + (index * 74) % 174, 145 + (index % 2) * 34], orbit: [52, 34], sleep: [86 + index * 48, 198] };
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
    const [hx, hy] = slot.home; const [rx, ry] = slot.orbit; const [sx, sy] = slot.sleep;
    const big = design.size > 1.2;
    const angle = kind === 'dragon' ? (index % 2 === 0 ? -.1 : Math.PI + .1) : index % 2 === 0 ? (index % 4 === 0 ? -.16 : .14) : Math.PI + (index % 4 === 3 ? .15 : -.13);
    const fish: Fish = {
      id: this.next++, kind, x: hx, y: hy, angle, speed: (18 + design.speed * 7) * (big ? .92 : .8), size: design.size,
      beat: index * .67, intensity: .5, stage: 'calm', dir: Math.cos(angle) >= 0 ? 1 : -1, turnHold: 0,
      hx, hy, rx, ry, sx, sy, startle: 0, fleeX: 0, fleeY: 0,
      gx: hx, gy: hy, goalTime: 0, goalN: index * 3 + 1,
      burstRate: .26 + (index % 5) * .017, burstOffset: (index * .381 + .13) % 1,
      hunger: .46 + ((index * 3 + 2) % 7) * .085, target: 0, hide: null,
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
    return { trail, coilIn: COIL_FIRST, coil: null, wraps: 0, wave: 1, wavePhase: 0, px: fish.x, py: fish.y, pose: null, poseFrame: -1 };
  }

  /** Send the dragon to wrap itself around a pillar. Daytime visits alternate
   *  between a full climb and a full descent; a roost always climbs from the foot. */
  private startCoil(fish: Fish, pillar: number, roost = false): void {
    const body = fish.dragon; if (!body) return;
    const def = this.pillars[pillar]; if (!def) return;
    const reach = def.halfWidth + DRAGON_BODY_RADIUS + .5;
    const foot = Math.min(def.bottom - 14, SWIM.yMax - 6);
    const ascending = body.wraps % 2 === 0;
    body.coil = {
      pillar,
      theta: Math.asin(clamp((fish.x - def.x) / reach, -1, 1)),
      // Start at the matching end so every visit travels the useful height of
      // the pillar. dir=1 moves toward smaller screen-y values (up the shaft).
      y: roost || ascending ? foot : def.top + 16,
      dir: roost || ascending ? 1 : -1,
      pitch: roost ? SLEEP_PITCH : COIL_PITCH,
      roost,
      time: 0,
      duration: COIL_TIME_MIN + ((fish.id * 7 + body.wraps * 3) % COIL_TIME_SPREAD),
      phase: 'wrap',
      turned: 0,
      rest: COIL_REST_MIN + ((fish.id * 3 + body.wraps * 5) % COIL_REST_SPREAD),
    };
    body.wraps++;
  }

  /** The pillar the dragon roosts on for the night: the one nearest to where it is drifting. */
  private sleepPillar(fish: Fish): number {
    let best = 0, bestD = Infinity;
    if (!this.pillars.length) return -1;
    for (let i = 0; i < this.pillars.length; i++) {
      const pillar = this.pillars[i]!;
      const d = Math.hypot(fish.x - pillar.x, (fish.y - (pillar.top + pillar.bottom) / 2) * .3);
      if (d < bestD) { bestD = d; best = i; }
    }
    return best;
  }

  private pillarAtLayout(x: number, y: number): PillarDef | null {
    for (const pillar of this.pillars) {
      if (Math.abs(x - pillar.x) <= pillar.halfWidth + 5 && y >= pillar.top - 2 && y <= pillar.bottom) return pillar;
    }
    return null;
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
    let cx = fish.x, cy = fish.y, cz = body.coil ? Math.cos(body.coil.theta) : 1;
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
    // The head follows the neck: it yaws with the first bend of the wave instead of pointing
    // rigidly along the swim heading, which is what makes a snake read as alive. Perched on a
    // pillar it also looks around the tank, slowly, like a cat on a branch.
    const n0 = nodes[0]!, n4 = nodes[Math.min(last, 4)]!;
    let yaw = Math.atan2(n0.y - n4.y, n0.x - n4.x) - fish.angle;
    while (yaw > Math.PI) yaw -= TAU; while (yaw < -Math.PI) yaw += TAU;
    const perched = body.coil?.phase === 'rest' ? Math.sin(this.sway * .9) * .3 : 0;
    const headZ = body.coil ? Math.cos(body.coil.theta) : 1;
    body.pose = { nodes, angle: fish.angle + clamp(yaw, -.34, .34) + perched, headZ, time: this.sway, pillarX: body.coil ? this.pillars[body.coil.pillar]?.x ?? null : null, facing: fish.dir === 1 };
    body.poseFrame = this.frame;
    return body.pose;
  }

  /** The guardian dragon's spine this frame, or null when it is not in the tank (previews and tests). */
  dragonSpine(): readonly DragonNode[] | null {
    const dragon = this.fish.find(fish => fish.dragon);
    return dragon ? this.dragonPose(dragon).nodes : null;
  }

  /** Pick a fresh far-away waypoint inside this fish's home territory (deterministic, no RNG).
   *  Several candidates are sampled and the farthest wins, so swims are long lazy arcs
   *  across the territory instead of tiny hops that would flip facing every couple of seconds.
   *  A long-bodied swimmer also prefers what lies ahead of it: doubling back would fold the
   *  whole animal into a tight C, which is exactly what a snake never does. */
  private pickGoal(fish: Fish): void {
    let bestX = fish.gx, bestY = fish.gy, bestScore = -Infinity;
    const yLo = SWIM.yMin + 16, yHi = SWIM.yMax - 24;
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
      const score = dragon ? dist * (.25 + .75 * Math.max(0, ahead)) : dist;
      if (score > bestScore) { bestScore = score; bestX = gx; bestY = gy; }
    }
    fish.gx = bestX; fish.gy = bestY;
    fish.goalTime = 6.0 + (((fish.id * 7 + fish.goalN * 3) % 4) * .7);
  }

  feed(count = 4): void {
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
    if (this.pellets.some(p => p.kind === 'golden')) return false;
    const id = this.next++;
    this.pellets.push({
      id, kind: 'golden', x: 160, y: 58, rest: false, age: 0, restAge: 0,
      vy: PELLET_START_VY * .55, phase: id * 1.37, drift: Math.sin(id * 2.1) * 2,
    });
    this.ripples.push({ x: 160, y: 62, age: 0, size: 18 });
    return true;
  }

  /** Tiny cyan plankton dropped after an aggregate typing milestone. */
  feedPlankton(): boolean {
    if (this.pellets.some(p => p.kind === 'plankton')) return false;
    const id = this.next++;
    this.pellets.push({ id, kind: 'plankton', x: 116 + (id * 37 % 88), y: 58, rest: false, age: 0, restAge: 0, vy: PELLET_START_VY * .28, phase: id * 1.37, drift: Math.sin(id * 2.1) * 6 });
    this.ripples.push({ x: 160, y: 62, age: 0, size: 8 });
    return true;
  }

  /** Match hungry fish to food: only a handful of keen fish get a target, falling pellets are
   *  preferred, and each fish keeps its target while it is still the best bid (hysteresis). */
  private claimFood(asleep: boolean): Map<number, Pellet> {
    const claims = new Map<number, Pellet>();
    if (asleep || this.pellets.length === 0) {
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
    if (food.kind === 'golden') {
      this.ripples.push({ x: food.x, y: food.y, age: 0, size: 16 });
      for (let i = 0; i < 10; i++) this.sparks.push({ x: food.x + (i % 5) - 2, y: food.y + Math.floor(i / 5) - 1, age: 0, life: .55 + (i % 3) * .12, drift: (i % 2 ? 1 : -1) * (4 + i) });
      this.events.push({ kind: 'golden-eaten' });
    } else if (food.kind === 'plankton') {
      this.events.push({ kind: 'plankton-eaten' });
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

  /** Start a resident on its way to a spot: 'hide' (startled), 'visit' (invited) or 'sleep' (bedtime). */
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

  focusNearest(x: number, y: number): { name: string; latin: string; blurb: string; koi?: KoiBody | null; gate?: boolean } {
    const spot = spotAt(x, y);
    if (spot) {
      const occupant = this.spotOccupant(spot.id);
      if (!occupant) return { name: spot.label, latin: spot.latin, blurb: spot.blurb };
      const design = creatureDesign(occupant.kind);
      const occupantName = occupant.displayName ?? design.name;
      const sleeping = occupant.hide?.mode === 'sleep';
      return {
        name: `${spot.label} · ${occupantName}${sleeping ? '（睡着）' : ''}`,
        latin: spot.latin,
        blurb: `${occupantName}${sleeping ? '正睡在' : '正待在'}${spot.label}里。${occupant.displayBlurb ?? spot.blurb}`,
      };
    }
    const pillar = this.pillarAtLayout(x, y);
    if (pillar) return { name: pillar.label, latin: pillar.latin, blurb: pillar.blurb };
    const koi = this.koiInfo();
    if (koi && this.gateVisible() && gateAt(x, y)) return { name: GATE.label, latin: GATE.latin, blurb: GATE.blurb, koi, gate: true };
    let best = this.fish[0]!; let distance = Infinity;
    for (const fish of this.fish) { const d = Math.hypot(fish.x - x, fish.y - y); if (d < distance) { distance = d; best = fish; } }
    const design = creatureDesign(best.kind, best.koi?.stage);
    const found = { ...design, name: best.displayName ?? design.name, latin: best.displayLatin ?? design.latin, blurb: best.displayBlurb ?? design.blurb };
    return best.koi ? { ...found, koi: best.koi } : found;
  }

  /** Tap the water (ripple, bubbles, startle; nearby fish may dart into a free shelter), a scenery spot, a pillar or the gate. */
  tap(x: number, y: number): TapOutcome {
    const spot = spotAt(x, y);
    if (spot) return this.tapSpot(spot);
    if (this.gateVisible() && gateAt(x, y)) return this.beginGateLeap();
    const pillar = this.pillarAtLayout(x, y);
    if (pillar) return this.tapPillar(pillar, y);
    this.ripples.push({ x, y, age: 0, size: 15 });
    this.taps++;
    for (let i = 0; i < 3; i++) this.addBubble(x + (i - 1) * 5, y + (i % 2) * 3);
    if (Math.hypot(x - SPOT_BY_ID.kelp.hit.x, y - SPOT_BY_ID.kelp.hit.y) < 42) this.rustle = Math.max(this.rustle, .8);
    let hid: { name: string; spot: SpotId } | undefined;
    for (const fish of this.fish) {
      if (fish.leap) continue;
      const reach = 56 + (fish.size - 1) * 16;
      const dx = fish.x - x, dy = fish.y - y; const d = Math.hypot(dx, dy);
      if (d < reach) {
        // A frightened little resident near a free shelter darts into it instead of just fleeing.
        if (!this.resting && !fish.hide) {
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
        fish.startle = .65 + (fish.id % 3) * .12;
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
    if (koi.startle > 0 || (hide && hide.mode !== 'sleep')) return { kind: 'gate', action: 'hiding' };
    // Waking a sleeping koi is allowed: night owls get their leap.
    koi.hide = null; koi.target = 0; koi.startle = 0;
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
      if (hide.mode === 'sleep' || this.resting) return { kind: 'spot', spot: spot.id, action: 'sleeping', occupant: name };
      hide.phase = 'out'; hide.throughEntry = false; hide.timer = 0;
      return { kind: 'spot', spot: spot.id, action: 'poke', occupant: name };
    }
    if (this.resting) return { kind: 'spot', spot: spot.id, action: 'none' };
    const candidates = this.fish.filter(fish => !fish.hide && !fish.leap && fish.startle <= 0 && fish.size <= spot.maxSize);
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
    if (this.resting || dragon.hide) return { kind: 'pillar', pillar: pillar.id, action: 'sleeping' };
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

  /** Settle the nearest eligible residents into free scenery spots for the night. */
  private assignSleepers(): void {
    for (const spot of SPOTS) {
      if (this.claimantOf(spot.id)) continue;
      let best: Fish | null = null, bestD = Infinity;
      for (const fish of this.fish) {
        if (fish.hide || fish.leap || fish.size > spot.maxSize) continue;
        const d = Math.hypot(fish.x - spot.entry[0], fish.y - spot.entry[1]);
        if (d < bestD) { bestD = d; best = fish; }
      }
      if (best) this.assignSpot(best, spot, 'sleep', 0, 0);
    }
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
        if (fish.hide || fish.leap || fish.startle > 0 || fish.target !== 0 || fish.size > spot.maxSize) continue;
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

  step(dt: number, tempo: 'calm' | 'busy' | 'surge', asleep: boolean, reducedMotion: boolean, habitat?: HabitatState): void {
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
    this.sway += safeDt;
    this.lifeTime += safeDt;
    this.rustle = Math.max(0, this.rustle - safeDt * .85);
    const sleeping = asleep && !reducedMotion;
    this.resting = sleeping;
    if (sleeping) this.assignSleepers();
    else this.maybeAmbientVisit();

    // Only a few hungry fish react to a feeding; falling pellets can be caught mid-water.
    const claims = this.claimFood(asleep);

    for (const fish of this.fish) {
      const design = creatureDesign(fish.kind);
      const isTurtle = fish.kind === 'turtle-green' || fish.kind === 'turtle-amber';
      const climate = creatureClimate(h, reducedMotion, fish.kind);
      const pace = climate.pace;
      const depthBias = climate.depthBias;
      fish.stage = asleep ? 'asleep' : (flowStage === 'unknown' ? 'calm' : flowStage);
      fish.startle = Math.max(0, fish.startle - safeDt);
      fish.turnHold = Math.max(0, fish.turnHold - safeDt);
      fish.hunger = Math.min(1, fish.hunger + safeDt * HUNGER_REGEN * (asleep ? .25 : 1));

      // A resident mid-leap follows its own arch; food, bedtime and taps do not pull it away.
      if (fish.leap) { this.stepLeap(fish, safeDt); continue; }

      /* ---- scenery occupancy: bedtime transitions, timers and the pinned rest at an anchor ---- */
      if (fish.hide) {
        const hide = fish.hide;
        hide.age += safeDt;
        if (hide.mode === 'sleep' && !sleeping) {
          if (hide.phase === 'inside') { hide.phase = 'out'; hide.throughEntry = false; }
          else if (hide.phase === 'to') { fish.hide = null; }
        } else if (hide.mode !== 'sleep' && sleeping && hide.phase !== 'out') {
          hide.mode = 'sleep';
        }
        const current = fish.hide;
        if (current && current.phase === 'inside') {
          const spot = SPOT_BY_ID[current.spot];
          fish.x = spot.anchor[0]; fish.y = spot.anchor[1];
          fish.speed = 0; fish.intensity = 0; fish.target = 0;
          if (current.mode !== 'sleep') {
            current.timer -= safeDt;
            const lured = !sleeping && this.pellets.length > 0 && current.age > current.grace && fish.hunger > .25;
            if (current.timer <= 0 || lured) { current.phase = 'out'; current.throughEntry = false; }
          }
          continue;
        }
      }

      const wakeCruise = (18 + design.speed * 7) * pace;
      const cruise = wakeCruise * (sleeping ? .42 : 1);
      const food = claims.get(fish.id);
      const chasing = !!food && !asleep && fish.startle <= 0;

      /* ---- the dragon's own rhythm: wrap a pillar now and then, let go for food or fright; at bedtime it coils up on a pillar for the night ---- */
      const body = fish.dragon;
      // Track the head for the trailing spine and the wrap approach.
      if (body) { body.px = fish.x; body.py = fish.y; }
      if (body) {
        const coil = body.coil;
        if (coil) {
          // Night roost: the coil holds until morning. A wrap still in progress finishes winding
          // into its rest phase; a resting coil simply stays put, breathing slowly.
          if (sleeping) {
            // A daytime coil never sleeps where it stands: climb down to the foot and wind up again.
            if (!coil.roost) { this.endCoil(fish); this.startCoil(fish, this.sleepPillar(fish), true); }
          } else if (chasing || fish.startle > 0 || fish.hide) {
            this.endCoil(fish);
          } else {
            coil.time += safeDt;
            if (coil.phase === 'rest') coil.rest -= safeDt;
            if (coil.time > coil.duration || (coil.phase === 'rest' && coil.rest <= 0)) this.endCoil(fish);
          }
        } else if (sleeping) {
          // Bedtime: go to the foot of the nearest pillar and wind upward to sleep around it.
          this.startCoil(fish, this.sleepPillar(fish), true);
        } else if (!chasing && fish.startle <= 0 && !fish.hide) {
          // Flow shortens the wait between wraps (busy 15%, surge 25%); heat prefers the cool jade pillars.
          const coilSpeed = (flowStage === 'surge' ? 1.25 : flowStage === 'busy' ? 1.15 : 1) * (heatStage === 'hot' || heatStage === 'boiling' ? 1.2 : 1);
          body.coilIn -= safeDt * coilSpeed;
          if (body.coilIn <= 0 && this.pillars.length) this.startCoil(fish, body.wraps % this.pillars.length);
        }
        // Wrapped around a column the body holds still, breathing; coiled on it, it sways lazily.
        // Coming off the pillar the wave fades back in slowly: the tail is still lying on the
        // helix for a couple of seconds, and a full-width wave there would whip it round the
        // column far faster than the head is moving.
        const waveTarget = !body.coil ? 1 : body.coil.phase === 'wrap' ? .12 : sleeping ? .18 : .34;
        body.wave += (waveTarget - body.wave) * Math.min(1, safeDt * (waveTarget > body.wave ? .5 : 2.6));
        // The wave is what moves the animal: it advances with the real swimming speed (and keeps a
        // slow idle ripple while resting), so the body always slides along its own wave at the
        // ~1.3× ratio a real eel or snake uses.
        body.wavePhase += safeDt * (.6 + fish.speed * .107) * (body.coil?.phase === 'rest' ? (sleeping ? .32 : .5) : 1);
      }

      /* ---- desired steering direction (dx, dy) ---- */
      let dx = 0, dy = 0;
      // The dragon is a long body on a long leash: it turns wide and late, so its spine never
      // folds into a tight C the way a small fish's can.
      // A long body turns wide and late, so its spine never folds into a tight C. It only hurries
      // its turn when there is food in the water to get to.
      let turnRate = (fish.kind === 'dragon' && this.pellets.length === 0 ? 1.55 : 2.1 + design.speed * .32) * flowTurn;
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
        turnRate = 7.0; targetSpeed = wakeCruise * (fish.size > 1.2 ? 1.7 : 2.0); burstPulse = .95; effortExtra = 1;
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
          targetSpeed = sleeping ? wakeCruise * .85 : cruise;
        } else if (coil.phase === 'wrap') {
          // Advance by the distance the dragon intends to swim, then steer toward a short
          // lookahead on that helix. Projecting screen movement back onto the tangent made a
          // tight feedback loop: any missed turn reduced progress and could send the head around
          // the same ring repeatedly. A bounded step keeps the climb smooth at variable frame rates.
          const adv = Math.min(.12, (cruise * .62 * safeDt) / Math.hypot(reach, pitch));
          coil.theta += adv; coil.turned += adv;
          const yLo = def.top + 16, yHi = Math.min(def.bottom - 14, SWIM.yMax - 6);
          coil.y = clamp(coil.y - coil.dir * pitch * adv, yLo, yHi);
          // A roost only climbs: if it reaches the capital it keeps circling until it settles.
          if (!coil.roost) { if (coil.y <= yLo) coil.dir = -1; else if (coil.y >= yHi) coil.dir = 1; }
          dx = aimX - fish.x;
          dy = aimY - fish.y;
          turnRate = COIL_TURN_RATE; targetSpeed = (sleeping ? wakeCruise : cruise) * .62; burstPulse = .45; effortExtra = .35;
          // Finish on the intended turn count; waiting for a preferred screen-facing angle
          // after that threshold caused an extra orbit on some approaches.
          if (coil.turned >= COIL_WRAP_TURNS * TAU) coil.phase = 'rest';
        } else {
          // Coiled on the column: hold still and watch the water (the pose turns the head
          // slowly from side to side). The heading stays on the helix tangent, so letting go is
          // a smooth curve off the pillar; pivoting in place here would leave a corner in the
          // trail that the tail would have to snap through later.
          dx = Math.cos(fish.angle); dy = Math.sin(fish.angle);
          turnRate = 0; targetSpeed = 0; burstPulse = 0; effortExtra = 0;
        }
      } else {
        // Patrol: swim sweeping arcs from one far-away waypoint to the next.
        // Steering toward a goal well ahead keeps paths long and turns infrequent,
        // unlike homing on a nearby point which would spin a tight circle.
        let tx: number, ty: number;
        if (sleeping) {
          tx = fish.sx + Math.sin(this.sway * .21 + fish.id * 1.9) * 13;
          ty = fish.sy + Math.sin(this.sway * .30 + fish.id * 2.7) * 5;
          turnRate = 1.1;
        } else {
          fish.goalTime -= safeDt;
          if (fish.goalTime <= 0 || Math.hypot(fish.gx - fish.x, fish.gy - fish.y) < 20) this.pickGoal(fish);
          tx = fish.gx; ty = fish.gy;
          if (depthBias > 0) ty = clamp(ty + depthBias, SWIM.yMin + 6, SWIM.yMax - 2);
          // Turtles drift toward the jade pillars' shade when the water is warm.
          if (isTurtle && (heatStage === 'hot' || heatStage === 'boiling')) {
            const first = this.pillars[0], last = this.pillars[this.pillars.length - 1];
            const shadeX = first && last ? (Math.abs(first.x - tx) <= Math.abs(last.x - tx) ? first.x : last.x) : tx;
            tx += (shadeX - tx) * .35;
          }
        }
        let vx0 = tx - fish.x, vy0 = ty - fish.y; let d = Math.hypot(vx0, vy0);
        if (d < .001) { vx0 = Math.cos(fish.angle); vy0 = Math.sin(fish.angle); d = 1; }
        const ux = vx0 / d, uy = vy0 / d;
        // lazy S-curve drift so straight runs never look ruler-straight;
        // the dragon takes a much broader, slower arc than the twitchy fish
        const wobble = sleeping ? 0 : fish.kind === 'dragon'
          ? Math.sin(this.sway * .34 + fish.id * 1.7) * .13
          : Math.sin(this.sway * .62 + fish.id * 1.7) * .20 + Math.sin(this.sway * 1.27 + fish.id * .6) * .10;
        dx = ux - uy * wobble; dy = uy + ux * wobble;

        // loose same-species schooling (never while resting); the dragon roams alone
        if (!sleeping) {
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
          targetSpeed = cruise * (sleeping ? .6 + .12 * swell : .62 + .92 * swell);
        } else {
          // burst-and-coast envelope: a few strong tail beats, then a long quiet glide
          const cycle = (((this.sway * fish.burstRate + fish.burstOffset) % 1) + 1) % 1;
          burstPulse = cycle < .36 ? Math.pow(Math.sin(Math.PI * cycle / .36), 1.35) : 0;
          targetSpeed = cruise * (sleeping ? .58 + .28 * burstPulse : .62 + .92 * burstPulse);
        }
      }

      /* ---- personal space: scales with sprite size so the dragon keeps a wider berth ----
       * A dragon wrapped around a pillar holds its course: the small fry give way to it. */
      const spaceWeight = fish.hide ? .35 : body?.coil ? .1 : 1;
      for (const other of this.fish) {
        if (other === fish) continue;
        const ox = fish.x - other.x, oy = fish.y - other.y; const od = Math.hypot(ox, oy);
        const reach = 15 * (fish.size + other.size);
        if (od > .01 && od < reach) { const push = ((reach - od) / reach) * 2.0 * spaceWeight; dx += ox / od * push; dy += oy / od * push; }
      }
      /* ---- soft walls: turn away early so the arc feels voluntary (not while slipping into a spot,
       * and never while the dragon is holding a column) ---- */
      if (!fish.hide && !body?.coil) {
        const wall = chasing ? .34 : 1;
        const leftWall = 52 + (fish.size - 1) * 16, rightWall = SWIM.xMax - 38 - (fish.size - 1) * 18;
        const topWall = SWIM.yMin + 30 + (fish.size - 1) * 6 + depthBias * .8, bottomWall = SWIM.yMax - 16 - (fish.size - 1) * 6;
        if (fish.x < leftWall) dx += ((leftWall - fish.x) / 38) * 1.9 * wall;
        if (fish.x > rightWall) dx -= ((fish.x - rightWall) / 38) * 1.9 * wall;
        if (fish.y < topWall) dy += ((topWall - fish.y) / 30) * 1.9;
        if (fish.y > bottomWall) dy -= ((fish.y - bottomWall) / 16) * 1.7 * (chasing ? .3 : 1);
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

      /* ---- speed eases in, coasts down gently ---- */
      const accel = targetSpeed > fish.speed ? 3.6 : 1.75;
      fish.speed += (targetSpeed - fish.speed) * Math.min(1, safeDt * accel);
      fish.speed = clamp(fish.speed, 2.5, Math.max(cruise * 1.5, targetSpeed * 1.22 + 3));

      fish.x += Math.cos(fish.angle) * fish.speed * safeDt;
      fish.y += Math.sin(fish.angle) * fish.speed * safeDt;

      // hard safety bounds: clamp position only; the soft walls already rotate the heading
      // smoothly, so never snap-flip the angle here (that would look like a teleport-turn).
      fish.x = clamp(fish.x, SWIM.xMin, SWIM.xMax);
      fish.y = clamp(fish.y, SWIM.yMin, SWIM.yMax);
      if (!Number.isFinite(fish.x + fish.y + fish.angle + fish.speed)) {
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
        if (sleeping) intensity *= .55;
        const cadence = reducedMotion ? .8 : (1.05 + burstPulse * .55 + steerEffort * .3 + effortExtra * .4) * (sleeping ? .5 : 1);
        fish.beat = (fish.beat + safeDt * cadence) % 1;
      } else {
        // fish: swing fast while bursting/turning, hold neutral on a glide
        intensity = Math.max(burstPulse, effortExtra, steerEffort * .55);
        if (sleeping) intensity *= .5;
        if (fish.speed < cruise * .45) intensity = Math.max(intensity, .45);
        const cadence = reducedMotion ? 1.4 : (1.75 + burstPulse * 2.3 + steerEffort * .8 + effortExtra * 1.2) * (sleeping ? .48 : 1);
        if (intensity > .16) fish.beat = (fish.beat + safeDt * cadence) % 1;
      }
      fish.intensity = intensity;

      /* ---- eating: snap at a claimed pellet, or opportunistically at anything drifting past a hungry mouth ---- */
      if (!asleep && fish.startle <= 0 && !fish.hide && this.pellets.length) {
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
        const aPinned = a.hide?.phase === 'inside' || !!a.leap || a.dragon?.coil?.phase === 'rest', bPinned = b.hide?.phase === 'inside' || !!b.leap || b.dragon?.coil?.phase === 'rest';
        if (aPinned && bPinned) continue;
        const push = (minD - d) * (aPinned || bPinned ? 1 : .5);
        if (!aPinned) { a.x -= ox / d * push; a.y -= oy / d * push; }
        if (!bPinned) { b.x += ox / d * push; b.y += oy / d * push; }
      }
    }
    for (const fish of this.fish) {
      if (fish.hide?.phase === 'inside' || fish.leap) continue;
      fish.x = clamp(fish.x, SWIM.xMin, SWIM.xMax); fish.y = clamp(fish.y, SWIM.yMin, SWIM.yMax);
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
    const baseSpark = sleeping || reducedMotion ? 1.1 : flowStage === 'surge' ? .26 : .44;
    const sparkEvery = baseSpark / (flowAura * heatAura);
    if (dragon && !reducedMotion && this.sparkClock >= sparkEvery) {
      this.sparkClock = 0;
      const nodes = this.dragonPose(dragon).nodes;
      const node = nodes[Math.floor(Math.random() * nodes.length)]!;
      this.sparks.push({
        x: clamp(node.x + (Math.random() - .5) * 8, 6, LOGICAL_W - 6),
        y: clamp(node.y + (Math.random() - .5) * 6 - 2, 34, LOGICAL_H - 12),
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
    const breathInterval = (sleeping || reducedMotion ? 2.6 : flowStage === 'surge' ? .38 : flowStage === 'busy' ? .70 : 1.35) * tideBreath;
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
    const spotInterval = (sleeping || reducedMotion ? 2.8 : 1.6)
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
    for (const p of this.pellets) drawPellet(ctx, p.x, p.y, p.kind);
    for (const r of this.ripples) {
      const k = r.age / .85; const radius = 3 + r.size * (1 - (1 - k) * (1 - k));
      drawRipple(ctx, r.x, r.y, radius, Math.max(0, (1 - k) * .7));
    }
    for (const b of this.bubbles) {
      const fade = Math.min(1, (b.life - b.age) * 2.2);
      const alpha = b.source === 'heat' ? .82 * fade : b.source === 'pressure' ? .62 * fade : b.source === 'current' ? .68 * fade : .75 * fade;
      drawBubble(ctx, b.x, b.y, b.size, alpha, b.tint ?? 'pale');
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
