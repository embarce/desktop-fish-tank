/**
 * Tuning table for the pond's interaction layer (pointer curiosity, greetings,
 * night sailing, time-of-day baselines, weather behaviours, feeding lookouts
 * and rapport bands).
 *
 * Everything here is pure data or pure functions: no DOM, no timers, no I/O.
 * If a feel needs adjusting on a real device, change the constants in this file
 * only; the state machines read from here.
 */
import type { WeatherKind } from './model';
import type { DayPeriod } from './dayclock';

export type WeatherBandKind = WeatherKind | 'unknown';

/* ------------------------------------------------------------------ pointer */

/** How fast the pointer is travelling across the water (logical px/s). */
export type PointerBand = 'rest' | 'wander' | 'escort' | 'dart';

/** Speed thresholds (logical px/s) for the pointer presence bands. */
export const POINTER_SPEED = {
  restBelow: 20,
  wanderBelow: 60,
  escortBelow: 150,
  dartAbove: 220,
} as const;

/**
 * rest   < 20            → curiosity when held for ≥0.4 s
 * wander 20–60           → no approach
 * escort 60–150          → a short escort once held ≥0.6 s and moved ≥50 px
 * (150–220 is still wander: passing by, no reaction)
 * dart   > 220           → brief startle within 12 px
 */
export function pointerBand(speed: number): PointerBand {
  if (Number.isNaN(speed) || speed < POINTER_SPEED.restBelow) return 'rest';
  if (speed < POINTER_SPEED.wanderBelow) return 'wander';
  if (speed < POINTER_SPEED.escortBelow) return 'escort';
  if (speed > POINTER_SPEED.dartAbove) return 'dart';
  return 'wander';
}

/** Radius around the pointer within which residents are evaluated. */
export const EVAL_RADIUS = 90;
/** Radius for the night gather-light behaviour. */
export const GATHER_RADIUS = 70;

/** Curiosity budget: how many fish may approach at once. */
export const MAX_CURIOUS = 3;
export const MAX_CURIOUS_DEEP = 2;

/** Curiosity hold rules (seconds). */
export const CURIOUS = {
  /** Pointer must rest this long before anyone approaches. */
  holdBeforeApproach: 0.4,
  /** Habitat only sits at the pointer for this long. */
  holdStart: 12,
  /** From here no more fish are recruited (habituation). */
  holdLimit: 20,
  /** Time spent perched near the pointer. */
  perchMin: 1.5,
  perchMax: 3.5,
  /** Distance from the pointer where a curious fish perches. */
  perchMinDistance: 16,
  perchMaxDistance: 24,
  /** Hold before the pointer is treated as back to a fresh presence. */
  resetAfterLeave: 2,
} as const;

/** Escort rules. */
export const ESCORT = {
  hold: 0.6,
  travel: 50,
  maxSeconds: 3,
  offset: 18,
} as const;

/** Quick-dart startle rules. */
export const DART = {
  reach: 12,
  startleMin: 0.25,
  startleMax: 0.35,
  cooldown: 2.5,
  window: 4,
  hits: 3,
  annoyHold: 8,
  annoySpacing: 30,
} as const;

/** At night the same startle is softer (multiplier at full night). */
export const NIGHT_STARTLE = 0.6;

/** Only fish bolder than this (deterministic hash of their id) approach the pointer. */
export const BOLDNESS_MIN = 0.35;

/* ----------------------------------------------------------------- greeting */

export const GREET = {
  cooldown: 6,
  annoyWindow: 12,
  annoyHits: 3,
  annoyHold: 8,
  /** Seconds after eye contact before the tail flick. */
  flickDelay: 0.3,
  flickSeconds: 0.6,
  approachDistance: 10,
  bubbles: 1,
  nightBubbles: 3,
  deepNightBubbles: 1,
} as const;

/* ------------------------------------------------------------------ reunion */

/** Seconds away before returning earns a reunion nod. */
export const REUNION_GAP = 30 * 60;
/** Most reunion nods in one session. */
export const REUNION_MAX_PER_DAY = 4;

/* --------------------------------------------------------------------- lamp */

/** Logical-pixel position of the night lamp (upper right water, clear of HUD and pillar). */
export const LAMP = { x: 250, y: 82 } as const;
/**
 * Where the lamp's light pool sits in the water. Cruising goals lean toward this point at
 * night instead of the lamp itself: the lamp hangs at the very top of the tank, and pulling
 * goals up to it crowded every fish against the top edge and under the HUD.
 */
export const LAMP_POOL = { x: 246, y: 128 } as const;

/* -------------------------------------------------------------- time of day */

export interface PhaseParams {
  /** Vertical cruise bias in logical px; negative lifts residents toward the surface. */
  heightBias: number;
  /** 0..1 extra attraction toward the reef side when picking a cruise waypoint. */
  reefWeight: number;
  /** 0..1 attraction toward the night lamp when picking a cruise waypoint. */
  lightWeight: number;
}

const PHASE_PARAMS: Record<DayPeriod, PhaseParams> = {
  dawn: { heightBias: -14, reefWeight: 0, lightWeight: 0 },
  day: { heightBias: 0, reefWeight: 0, lightWeight: 0 },
  dusk: { heightBias: 0, reefWeight: 0.35, lightWeight: 0 },
  evening: { heightBias: 0, reefWeight: 0, lightWeight: 0.2 },
  night: { heightBias: 0, reefWeight: 0, lightWeight: 0.25 },
  deepNight: { heightBias: 0, reefWeight: 0, lightWeight: 0.15 },
};

export function phaseParams(period: DayPeriod): PhaseParams {
  return PHASE_PARAMS[period];
}

/** Dusk waypoints are pulled toward this point on the reef side (logical px). */
export const REEF_ANCHOR = { x: 164, y: 188 } as const;
/** Seconds a phase transition blends between the old and new baseline. */
export const PHASE_TRANSITION_SECONDS = 2.5;

/* ------------------------------------------------------------------ weather */

export interface WeatherParams {
  kind: WeatherBandKind;
  /** False for `unknown` (never triggers any resident behaviour). */
  active: boolean;
  /** Effective 0..1 strength after clamping and the deep-night half. */
  amplitude: number;
  /** Upward cruise bias in logical px (clear weather lifts fish a little). */
  lift: number;
  /** Rain: seconds between surface pecks. */
  rainPeckInterval: readonly [number, number];
  /** Rain: how many fish may peck per event. */
  rainPeckFish: number;
  /** Fog: 0..1 how strongly cruisers hug the reef. */
  fogCreep: number;
  /** Snow: downward bias in px and cruise speed multiplier. */
  snowSink: number;
  snowSlow: number;
  /** Wind: lateral drift in px/s. */
  windDrift: number;
  /** Storm: dive depth in px. */
  stormDive: number;
}

const WEATHER_DEEP_SCALE = 0.5;

/**
 * Behaviour parameters for a fresh weather reading. `unknown` (or zero
 * intensity) yields an inactive, all-zero table so stale data can never drive
 * the school. Deep night halves the amplitude.
 */
export function weatherParams(kind: WeatherBandKind, intensity = 1, isDay = true, deep = false): WeatherParams {
  const base: WeatherParams = {
    kind, active: false, amplitude: 0, lift: 0,
    rainPeckInterval: [6, 10], rainPeckFish: 0, fogCreep: 0,
    snowSink: 0, snowSlow: 0, windDrift: 0, stormDive: 0,
  };
  if (kind === 'unknown') return base;
  const strength = Math.min(1, Math.max(0, Number.isFinite(intensity) ? intensity : 0));
  if (strength <= 0) return { ...base, active: false };
  const amplitude = Math.round(strength * (deep ? WEATHER_DEEP_SCALE : 1) * 1000) / 1000;
  const out: WeatherParams = { ...base, active: true, amplitude };
  switch (kind) {
    case 'clear':
      out.lift = -6 * amplitude * (isDay ? 1 : 0.6);
      break;
    case 'cloudy':
      break;
    case 'rain':
      out.rainPeckFish = deep ? 1 : 2;
      out.rainPeckInterval = [6, 10];
      break;
    case 'fog':
      out.fogCreep = 0.5 * amplitude;
      break;
    case 'snow':
      out.snowSink = 8 * amplitude;
      out.snowSlow = 1 - 0.15 * amplitude;
      break;
    case 'wind':
      out.windDrift = 14 * amplitude;
      break;
    case 'storm':
      out.stormDive = 26 * amplitude;
      break;
  }
  return out;
}

/* ------------------------------------------------------------------ rapport */

export type RapportTier = 'stranger' | 'familiar' | 'regular' | 'oldFriend';

export const RAPPORT = {
  max: 100,
  dailyGain: 3,
  /** Thresholds for the four behaviour temperatures. */
  friendlyAt: 20,
  regularAt: 45,
  oldFriendAt: 75,
} as const;

/** Bit flags of the three daily rapport gains: feed / greet / invite a resident into a spot. */
export type RapportFlag = 1 | 2 | 4;

/** Tank-level gain: one point per kind per local day, at most +3 a day, never decreases or decays. */
export function gainRapportState(current: { value: number; day: string; mask: number }, flag: RapportFlag, day: string, cap: number = RAPPORT.max): { value: number; day: string; mask: number; changed: boolean } {
  const sameDay = current.day === day;
  const mask = sameDay ? current.mask & 7 : 0;
  if (mask & flag) return { value: current.value, day: current.day, mask: current.mask, changed: false };
  const base = Number.isFinite(current.value) ? Math.min(cap, Math.max(0, Math.round(current.value))) : 0;
  const value = Math.min(cap, base + 1);
  return { value, day, mask: mask | flag, changed: value !== base };
}

export function rapportTier(value: number): RapportTier {
  const v = Number.isFinite(value) ? Math.min(RAPPORT.max, Math.max(0, value)) : 0;
  if (v < RAPPORT.friendlyAt) return 'stranger';
  if (v < RAPPORT.regularAt) return 'familiar';
  if (v < RAPPORT.oldFriendAt) return 'regular';
  return 'oldFriend';
}

/* ------------------------------------------------------------------ feeding */

/** Visible seconds since the last eaten food before residents look up / gather. */
export const FED_LOOKUP = 20 * 60;
export const FED_QUESTION = 45 * 60;
export const FED_BEG = 100 * 60;
export const FED_CAP = 6 * 3600;

export type FedLevel = 0 | 1 | 2 | 3;

export function fedLevel(seconds: number): FedLevel {
  const s = Number.isFinite(seconds) ? Math.max(0, seconds) : 0;
  if (s >= FED_BEG) return 3;
  if (s >= FED_QUESTION) return 2;
  if (s >= FED_LOOKUP) return 1;
  return 0;
}

/** Budget for the look-up / gather performances. All times in seconds. */
export const BEG_BUDGET = {
  /** Minimum gap between look-ups. */
  lookupEvery: 180,
  /** Minimum gap between gathers by day. */
  begEvery: 300,
  /** Minimum gap between gathers in deep night. */
  begEveryDeep: 600,
  /** Most fish in one performance by fed level. */
  maxFish: { 1: 0, 2: 3, 3: 4 } as Record<FedLevel, number>,
  /** A single gather lasts at most this long. */
  maxBegSeconds: 5,
  /** Total performance time allowed per ten visible minutes. */
  maxBegSecondsPer10Min: 15,
} as const;

/** Night focus lamp boost (seconds the lamp stays at its brightest after a golden pellet is eaten). */
export const LAMP_BOOST = 60;

/** Night gather-light (趋光) tuning. */
export const GATHER = {
  /** Habituation: no new gatherers after this many continuous seconds in the water. */
  fadeAfter: 12,
  /** Longest a gathered fish orbits the light. */
  orbitMin: 1.6,
  orbitSpread: 1.8,
  leave: 1.4,
  bubbleChance: 0.3,
  /** A night dart scatters gathered fish gently for this long (px of drift, no startle). */
  nudgeSeconds: 0.5,
} as const;

/** Focus lamp tiers: 1.33× / 1.67× / 2× of the night base, and the brightest boost after the golden pellet. */
export function lampForFocus(baseLevel: number, focusRatio: number | null, boostTtl: number): number {
  const base = Math.min(1, Math.max(0, Number.isFinite(baseLevel) ? baseLevel : 0));
  if (base <= 0) return 0;
  const boost = boostTtl > 0 ? 2 : 0;
  if (focusRatio === null || !Number.isFinite(focusRatio)) return Math.max(base, boost);
  const ratio = Math.min(1, Math.max(0, focusRatio));
  const tier = ratio < 1 / 3 ? 1.33 : ratio < 2 / 3 ? 1.67 : 2;
  return Math.max(Math.min(2, base * tier), boost);
}
