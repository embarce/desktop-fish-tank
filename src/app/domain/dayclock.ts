/**
 * Local day clock for the night-sail interaction layer.
 *
 * Pure functions only: no DOM, no timers, no `Date.now()` reads inside. The tank
 * reads `timeStateAt(new Date())` once per frame and passes the resulting
 * `NightClock` into `Pond.step`.
 *
 * Segments (local minutes):
 *   deepNight 02:00–06:00 | dawn 06:00–10:00 | day 10:00–17:00
 *   dusk      17:00–21:00 | evening 21:00–23:00 | night 23:00–02:00
 *
 * There is no sleep state anywhere: the night only dims the water, lights the
 * lamp and slows the tempo.
 */

export type DayPeriod = 'dawn' | 'day' | 'dusk' | 'evening' | 'night' | 'deepNight';

export type PhaseTransition = 'dawn' | 'day' | 'dusk' | 'night';

export interface TimeState {
  /** Minutes since local midnight, fractional (0–1440). */
  minuteOfDay: number;
  period: DayPeriod;
  /** 0..1 darkness overlay: 21:00→23:00 rises, holds to 04:45, 04:45→06:00 falls. */
  nightMix: number;
  /** 0..1 night lamp level: 21:00→23:00 rises, dips to 0.7 across 02:00→02:30, 04:45→06:00 fades out. */
  nightLight: number;
  /** Cruise speed multiplier (0.7 deep night … 1.05 early morning). */
  tempo: number;
  /** Set while within ±2 minutes of a scene boundary (06/10/17/21); otherwise null. */
  transitionAt: PhaseTransition | null;
}

/** Compact clock passed into `Pond.step`. */
export interface NightClock {
  mix: number;
  tempo: number;
  deep: boolean;
}

export const DAY_CLOCK: NightClock = Object.freeze({ mix: 0, tempo: 1, deep: false });

/** Phase boundaries in minutes; 23:00 and 02:00 only change light and tempo, they are not scene transitions. */
export const DAY_CLOCK_MARKS = {
  deepStart: 120,
  dawn: 360,
  day: 600,
  dusk: 1020,
  evening: 1260,
  night: 1380,
  lightsOut: 285, // 04:45
} as const;

const smoothstep = (t: number): number => {
  const c = Math.min(1, Math.max(0, t));
  return c * c * (3 - 2 * c);
};

/** Smooth 0→1 ramp between minutes a and b (clamped outside). */
const ramp = (minute: number, a: number, b: number): number => smoothstep((minute - a) / (b - a));

const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

function periodOf(minute: number): DayPeriod {
  if (minute < 120) return 'night';
  if (minute < 360) return 'deepNight';
  if (minute < 600) return 'dawn';
  if (minute < 1020) return 'day';
  if (minute < 1260) return 'dusk';
  if (minute < 1380) return 'evening';
  return 'night';
}

function nightMixOf(minute: number): number {
  if (minute < 285) return 1;                          // 00:00–04:45
  if (minute < 360) return 1 - ramp(minute, 285, 360); // 04:45–06:00
  if (minute < 1260) return 0;                         // 06:00–21:00
  if (minute < 1380) return ramp(minute, 1260, 1380);  // 21:00–23:00
  return 1;                                            // 23:00–24:00
}

function nightLightOf(minute: number): number {
  if (minute < 120) return 1;                                    // 00:00–02:00
  if (minute < 150) return 1 - 0.3 * ramp(minute, 120, 150);     // 02:00–02:30 dips to 0.7
  if (minute < 285) return 0.7;                                  // 02:30–04:45
  if (minute < 360) return 0.7 * (1 - ramp(minute, 285, 360));   // 04:45–06:00 fades with nightMix
  if (minute < 1260) return 0;                                   // 06:00–21:00 lamp off
  if (minute < 1380) return ramp(minute, 1260, 1380);            // 21:00–23:00 warms up
  return 1;                                                      // 23:00–24:00 full glow
}

function tempoOf(minute: number): number {
  if (minute < 120) return 0.85;                          // night 23:00–02:00
  if (minute < 150) return lerp(0.85, 0.7, ramp(minute, 120, 150));   // 02:00–02:30 settle to deep
  if (minute < 330) return 0.7;                           // 02:30–05:30 deep core
  if (minute < 360) return lerp(0.7, 1.0, ramp(minute, 330, 360));    // 05:30–06:00 wake up gently
  if (minute < 480) return lerp(1.0, 1.05, ramp(minute, 360, 480));   // 06:00–08:00 morning lift
  if (minute < 600) return 1.05;                          // 08:00–10:00 hold
  if (minute < 660) return lerp(1.05, 1.0, ramp(minute, 600, 660));   // 10:00–11:00 back to day
  if (minute < 1020) return 1.0;                          // 11:00–17:00 day
  if (minute < 1260) return lerp(1.0, 0.9, ramp(minute, 1020, 1260)); // 17:00–21:00 dusk slows
  if (minute < 1380) return lerp(0.9, 0.85, ramp(minute, 1260, 1380));// 21:00–23:00 into night
  return 0.85;                                            // 23:00–24:00
}

const TRANSITIONS: readonly (readonly [number, PhaseTransition])[] = [
  [360, 'dawn'], [600, 'day'], [1020, 'dusk'], [1260, 'night'],
];
const TRANSITION_WINDOW = 2; // minutes on either side of the mark

function transitionAtOf(minute: number): PhaseTransition | null {
  for (const [mark, label] of TRANSITIONS) {
    if (Math.abs(minute - mark) <= TRANSITION_WINDOW) return label;
  }
  return null;
}

/** The date's local minute of day, 0..1440 (fractional seconds kept). */
export function minuteOfDay(now: Date): number {
  return now.getHours() * 60 + now.getMinutes() + now.getSeconds() / 60;
}

/** Full time state for an instant. Pure: reads only the passed Date. */
export function timeStateAt(now: Date): TimeState {
  const minute = minuteOfDay(now);
  return {
    minuteOfDay: minute,
    period: periodOf(minute),
    nightMix: nightMixOf(minute),
    nightLight: nightLightOf(minute),
    tempo: tempoOf(minute),
    transitionAt: transitionAtOf(minute),
  };
}

/** Compact clock for `Pond.step`. Deep night is 02:00–06:00. */
export function nightClockOf(state: TimeState): NightClock {
  return { mix: state.nightMix, tempo: state.tempo, deep: state.period === 'deepNight' };
}
