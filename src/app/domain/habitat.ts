/**
 * Habitat mapping: turns hardware readings into five calm, readable water states.
 *
 * Every threshold, hysteresis count, confirmation and timeout from
 * docs/HARDWARE_MAPPING.md lives here. Components and painters consume the
 * derived `HabitatState` and never re-implement a threshold.
 */
import type { ResidentSpecies, Snapshot, ThermalState } from './model';

export type FlowStage = 'unknown' | 'calm' | 'busy' | 'surge';
export type PressureStage = 'unknown' | 'normal' | 'tight' | 'critical';
export type HeatStage = 'unknown' | 'normal' | 'warm' | 'hot' | 'boiling';
export type TideStage = 'unknown' | 'charging' | 'normal' | 'low' | 'critical';
export type StorageStage = 'unknown' | 'healthy' | 'tight' | 'low' | 'critical';
export type HabitatMetric = 'flow' | 'pressure' | 'heat' | 'tide' | 'storage';
export type HeatSource = 'sensor' | 'thermal' | 'both' | 'none';

export interface HabitatState {
  flow: { stage: FlowStage; level: number };
  pressure: { stage: PressureStage; level: number };
  heat: { stage: HeatStage; level: number; source: HeatSource };
  tide: { stage: TideStage; level: number };
  storage: { stage: StorageStage; level: number };
  /** Per-field observation time, so a stale temperature never keeps boiling. */
  observedAt: Partial<Record<HabitatMetric, string>>;
  /** Hysteresis / confirmation memory. Internal: components only read the public fields. */
  memory?: HabitatMemory;
}

export interface PendingStage { target: string; count: number; }
export interface HabitatMemory {
  lastNow: number;
  lastFlowSampleAt: number;
  flowEma: number | null;
  pending: Partial<Record<HabitatMetric, PendingStage>>;
  /** Earliest wall-clock time the water may settle back to normal after heat. */
  heatCooldownUntil: number;
  /** Non-null while a hot/boiling episode is cooling down. */
  heatCoolingFrom: HeatStage | null;
}

export interface HabitatInput {
  snapshot: Snapshot;
  previous: HabitatState;
  /** Wall-clock milliseconds. */
  now: number;
  reducedMotion: boolean;
  /** False for pure timer ticks: updates smoothing/timeouts but does not count a new sample. */
  sample?: boolean;
}

export interface HabitatChange {
  metric: HabitatMetric;
  from: string;
  to: string;
  severity: number;
}

export interface HabitatTransition {
  state: HabitatState;
  changes: HabitatChange[];
}

/** Water-surface line where heat bubbles burst; kept below the top HUD. */
export const WATER_SURFACE_Y = 62;
/** Bottom of the reef where the heat vents sit. */
export const WATER_BOTTOM_Y = 244;
/** Fixed heat vents at the foot of the reef, clear of the three scenery hit circles. */
export const HEAT_VENTS: readonly { x: number; y: number }[] = [
  { x: 104, y: 241 },
  { x: 122, y: 243 },
  { x: 150, y: 243 },
  { x: 184, y: 242 },
  { x: 286, y: 240 },
];
/** Vents active per heat stage: warm 1, hot 3, boiling 5. */
export const HEAT_VENT_INDEXES: Record<HeatStage, readonly number[]> = {
  unknown: [], normal: [], warm: [2], hot: [0, 2, 4], boiling: [0, 1, 2, 3, 4],
};
/** Left/right steam columns never cross the centre clock or toast. */
export const STEAM_ZONES = [[24, 72], [248, 296]] as const;

export const FLOW_ENTER_CONFIRM = 2;
export const FLOW_EXIT_CONFIRM = 3;
export const PRESSURE_CONFIRM = 2;
export const PRESSURE_EXIT_CONFIRM = 3;
export const HEAT_ENTER_CONFIRM = 2;
export const HEAT_EXIT_CONFIRM = 4;
export const TIDE_CONFIRM = 2;
export const STORAGE_CONFIRM = 2;
export const HEAT_COOLDOWN_MS = 45_000;

const FLOW_TTL = 15_000;
const PRESSURE_TTL = 15_000;
const HEAT_TTL = 30_000;
const TIDE_TTL = 90_000;
const STORAGE_TTL = 15_000;

const HEAT_LEVEL: Record<HeatStage, number> = { unknown: 0, normal: 0, warm: 1 / 3, hot: 2 / 3, boiling: 1 };
const TIDE_LEVEL: Record<TideStage, number> = { unknown: 0, charging: 0, normal: 0, low: 0.5, critical: 1 };
const STORAGE_LEVEL: Record<StorageStage, number> = { unknown: 0, healthy: 0, tight: 7 / 12, low: 10 / 12, critical: 1 };

export const FLOW_SEVERITY: Record<FlowStage, number> = { unknown: -1, calm: 0, busy: 1, surge: 2 };
export const PRESSURE_SEVERITY: Record<PressureStage, number> = { unknown: -1, normal: 0, tight: 1, critical: 2 };
export const HEAT_SEVERITY: Record<HeatStage, number> = { unknown: -1, normal: 0, warm: 1, hot: 2, boiling: 3 };
export const TIDE_SEVERITY: Record<TideStage, number> = { unknown: -1, charging: 0, normal: 0, low: 1, critical: 2 };
export const STORAGE_SEVERITY: Record<StorageStage, number> = { unknown: -1, healthy: 0, tight: 1, low: 2, critical: 3 };

export const THERMAL_LABELS: Record<ThermalState, string> = {
  nominal: 'nominal · 正常',
  fair: 'fair · 微暖',
  serious: 'serious · 偏高',
  critical: 'critical · 临界',
};
export const THERMAL_TO_HEAT: Record<ThermalState, HeatStage> = {
  nominal: 'normal', fair: 'warm', serious: 'hot', critical: 'boiling',
};

export interface CreatureClimate {
  /** Final clamped pace multiplier for this resident. */
  pace: number;
  /** Downward cruise-centre bias in logical pixels. */
  depthBias: number;
  /** Higher = more willing to drift into a free scenery spot on its own. */
  shelterWeight: number;
}

/**
 * Combined behavioural coefficients. Multiple readings multiply instead of
 * replacing one another; reduced motion caps the result at 0.30. This function
 * never touches evolution timers, food amounts, shelter capacity or names.
 */
export function creatureClimate(state: HabitatState, reducedMotion: boolean, kind?: ResidentSpecies | string): CreatureClimate {
  const flowStage = state.flow.stage, pressureStage = state.pressure.stage, heatStage = state.heat.stage, tideStage = state.tide.stage;
  const flowPace = flowStage === 'surge' ? 1.55 : flowStage === 'busy' ? 1.18 : 1;
  const pressurePace = pressureStage === 'critical' ? .90 : pressureStage === 'tight' ? .96 : 1;
  const heatPace = heatStage === 'boiling' ? .72 : heatStage === 'hot' ? .85 : heatStage === 'warm' ? .95 : 1;
  const tidePace = tideStage === 'critical' ? .82 : tideStage === 'low' ? .92 : 1;
  const isPuffer = kind === 'puffer';
  const isTurtle = kind === 'turtle-green' || kind === 'turtle-amber';
  // A long-bodied dragon should keep its measured glide even when CPU load makes
  // the rest of the tank's current surge. Faster propulsion makes its turns fold.
  const flowPaceSpecies = kind === 'dragon' ? 1 : isPuffer ? 1 + (flowPace - 1) * .6 : isTurtle ? 1 + (flowPace - 1) * .4 : flowPace;
  const pace = Math.min(1.60, Math.max(.30, flowPaceSpecies * pressurePace * heatPace * tidePace * (reducedMotion ? .30 : 1)));
  const heatDepthBase = heatStage === 'boiling' ? 10 : heatStage === 'hot' ? 5 : 0;
  const tideDepth = tideStage === 'critical' ? 8 : tideStage === 'low' ? 5 : 0;
  const pressureDepth = pressureStage === 'critical' ? 4 : 0;
  const depthBias = heatDepthBase * (isTurtle ? 1.5 : 1) + tideDepth + pressureDepth;
  const shelterWeight = 1
    + (heatStage === 'hot' ? .8 : heatStage === 'boiling' ? 1.6 : 0)
    + (pressureStage === 'tight' ? .6 : pressureStage === 'critical' ? 1.3 : 0)
    + (tideStage === 'low' ? .3 : tideStage === 'critical' ? .6 : 0);
  return { pace, depthBias, shelterWeight };
}

const clamp01 = (value: number): number => Math.min(1, Math.max(0, value));
const finitePercent = (value: unknown): number | null =>
  typeof value === 'number' && Number.isFinite(value) ? clamp01(value / 100) * 100 : null;
const isThermal = (value: unknown): value is ThermalState =>
  value === 'nominal' || value === 'fair' || value === 'serious' || value === 'critical';

function emptyMemory(now: number): HabitatMemory {
  return { lastNow: now, lastFlowSampleAt: now, flowEma: null, pending: {}, heatCooldownUntil: 0, heatCoolingFrom: null };
}

export function createHabitatState(now = 0): HabitatState {
  return {
    flow: { stage: 'unknown', level: 0 },
    pressure: { stage: 'unknown', level: 0 },
    heat: { stage: 'unknown', level: 0, source: 'none' },
    tide: { stage: 'unknown', level: 0 },
    storage: { stage: 'unknown', level: 0 },
    observedAt: {},
    memory: emptyMemory(now),
  };
}

/** Neutral, fully calm visuals (used when the user turns system mapping off). */
export function calmHabitat(state: HabitatState): HabitatState {
  return {
    ...state,
    flow: { stage: 'calm', level: 0 },
    pressure: { stage: 'normal', level: 0 },
    heat: { stage: 'normal', level: 0, source: 'none' },
    tide: { stage: 'normal', level: 0 },
    storage: { stage: 'healthy', level: 0 },
  };
}

function knownPercent(snapshot: Snapshot, key: 'cpu' | 'memory' | 'disk' | 'battery', errorKeys: readonly string[]): number | null {
  if (errorKeys.some(name => snapshot.errors.includes(name))) return null;
  const raw = key === 'cpu' ? snapshot.cpuPercent : key === 'memory' ? snapshot.memoryPercent
    : key === 'disk' ? snapshot.diskFreePercent : snapshot.batteryPercent;
  return finitePercent(raw);
}
export function knownTemp(snapshot: Snapshot): number | null {
  if (snapshot.errors.includes('temperature')) return null;
  const value = snapshot.deviceTempC;
  // A CPU/SoC reading outside this range is noise, not a believable sensor value.
  return typeof value === 'number' && Number.isFinite(value) && value >= -20 && value <= 130 ? value : null;
}
export function knownThermal(snapshot: Snapshot): ThermalState | null {
  if (snapshot.errors.includes('thermal-state')) return null;
  return isThermal(snapshot.thermalState) ? snapshot.thermalState : null;
}
function knownCharging(snapshot: Snapshot): boolean | null {
  if (snapshot.errors.includes('battery') || snapshot.errors.includes('charging')) return null;
  return typeof snapshot.charging === 'boolean' ? snapshot.charging : null;
}
export const knownReadings = { cpu: (s: Snapshot) => knownPercent(s, 'cpu', ['cpu']), memory: (s: Snapshot) => knownPercent(s, 'memory', ['memory']), disk: (s: Snapshot) => knownPercent(s, 'disk', ['disk']), battery: (s: Snapshot) => knownPercent(s, 'battery', ['battery']), charging: knownCharging, temp: knownTemp, thermal: knownThermal };

function isFresh(stamp: string | undefined, now: number, ttl: number): boolean {
  if (!stamp) return false;
  const parsed = Date.parse(stamp);
  return Number.isFinite(parsed) && now - parsed <= ttl;
}

/** Enter/exit hysteresis with consecutive-sample confirmation. */
function advanceStage<T extends string>(
  metric: HabitatMetric,
  previous: T,
  candidate: T,
  severity: Record<T, number>,
  enterNeed: number,
  exitNeed: number,
  memory: HabitatMemory,
  canEnter: (next: T) => boolean = () => true,
): T {
  if (candidate === previous) {
    delete memory.pending[metric];
    return previous;
  }
  const needed = severity[candidate] > severity[previous] ? enterNeed : exitNeed;
  const pending = memory.pending[metric];
  if (pending && pending.target === candidate) pending.count += 1;
  else memory.pending[metric] = { target: candidate, count: 1 };
  const current = memory.pending[metric]!;
  if (current.count >= needed && canEnter(candidate)) {
    delete memory.pending[metric];
    return candidate;
  }
  return previous;
}

function sensorHeatTarget(temp: number, current: HeatStage): HeatStage {
  const atLeast = (stage: HeatStage): boolean => current !== 'unknown' && HEAT_SEVERITY[current] >= HEAT_SEVERITY[stage];
  if (temp >= 90 || (atLeast('boiling') && temp >= 87)) return 'boiling';
  if (temp >= 80 || (atLeast('hot') && temp >= 77)) return 'hot';
  if (temp >= 70 || (atLeast('warm') && temp >= 67)) return 'warm';
  return 'normal';
}
function worseHeat(a: HeatStage | null, b: HeatStage | null): HeatStage | null {
  if (!a) return b;
  if (!b) return a;
  return HEAT_SEVERITY[a] >= HEAT_SEVERITY[b] ? a : b;
}

function smooth(current: number, target: number, dt: number, tau: number): number {
  if (!(dt > 0)) return current;
  const alpha = 1 - Math.exp(-dt / tau);
  return current + (target - current) * alpha;
}

/**
 * Derive the next habitat state. Passing the previous state keeps confirmation
 * memory, EMA, timers and observation times. `now` is wall-clock ms.
 */
export function evolveHabitat(input: HabitatInput): HabitatTransition {
  const { snapshot, previous, now, sample = true } = input;
  const memory: HabitatMemory = previous.memory ? { ...previous.memory, pending: { ...previous.memory.pending } } : emptyMemory(now);
  const dt = Math.max(0, Math.min(30_000, now - memory.lastNow));
  memory.lastNow = now;
  const nextObserved: Partial<Record<HabitatMetric, string>> = { ...previous.observedAt };
  const stage: Record<HabitatMetric, string> = {
    flow: previous.flow.stage, pressure: previous.pressure.stage, heat: previous.heat.stage,
    tide: previous.tide.stage, storage: previous.storage.stage,
  };

  /* ---- CPU → flow ---- */
  const cpu = sample ? knownPercent(snapshot, 'cpu', ['cpu']) : null;
  let flowTarget = previous.flow.level;
  if (cpu !== null) {
    nextObserved.flow = new Date(now).toISOString();
    const sampleGap = Math.max(1000, now - memory.lastFlowSampleAt);
    memory.lastFlowSampleAt = now;
    memory.flowEma = memory.flowEma === null ? cpu : memory.flowEma + (cpu - memory.flowEma) * (1 - Math.exp(-sampleGap / 15_000));
    const ema = memory.flowEma;
    const current = previous.flow.stage;
    const candidate: FlowStage = ema >= 85 || (current === 'surge' && ema >= 80) ? 'surge'
      : ema >= 65 || ((current === 'busy' || current === 'surge') && ema >= 60) ? 'busy' : 'calm';
    stage.flow = advanceStage('flow', current, candidate, FLOW_SEVERITY, FLOW_ENTER_CONFIRM, FLOW_EXIT_CONFIRM, memory);
    flowTarget = clamp01(ema / 100);
  } else if (!isFresh(nextObserved.flow, now, FLOW_TTL)) {
    stage.flow = 'unknown'; delete memory.pending.flow; memory.flowEma = null; flowTarget = 0;
  }
  if (stage.flow === 'unknown') flowTarget = 0;

  /* ---- memory → pressure ---- */
  const memoryPercent = sample ? knownPercent(snapshot, 'memory', ['memory']) : null;
  let pressureTarget = previous.pressure.level;
  if (memoryPercent !== null) {
    nextObserved.pressure = new Date(now).toISOString();
    const current = previous.pressure.stage;
    const candidate: PressureStage = memoryPercent >= 90 || ((current === 'critical' || current === 'tight') && memoryPercent >= 86) ? 'critical'
      : memoryPercent >= 75 || ((current === 'tight' || current === 'critical') && memoryPercent >= 70) ? 'tight' : 'normal';
    stage.pressure = advanceStage('pressure', current, candidate, PRESSURE_SEVERITY, PRESSURE_CONFIRM, PRESSURE_EXIT_CONFIRM, memory);
    pressureTarget = clamp01(memoryPercent / 100);
  } else if (!isFresh(nextObserved.pressure, now, PRESSURE_TTL)) {
    stage.pressure = 'unknown'; delete memory.pending.pressure; pressureTarget = 0;
  }
  if (stage.pressure === 'unknown') pressureTarget = 0;

  /* ---- temperature + OS thermal state → heat ---- */
  const temperature = sample ? knownTemp(snapshot) : null;
  const thermal = sample ? knownThermal(snapshot) : null;
  let heatTarget: HeatStage | null = null;
  let heatSource: HeatSource = previous.heat.source;
  if (temperature !== null || thermal !== null) {
    nextObserved.heat = new Date(now).toISOString();
    const sensorStage = temperature !== null ? sensorHeatTarget(temperature, previous.heat.stage) : null;
    const thermalStage = thermal !== null ? THERMAL_TO_HEAT[thermal] : null;
    heatTarget = worseHeat(sensorStage, thermalStage);
    heatSource = temperature !== null && thermal !== null ? 'both' : temperature !== null ? 'sensor' : 'thermal';
  } else if (!isFresh(nextObserved.heat, now, HEAT_TTL)) {
    stage.heat = 'unknown'; delete memory.pending.heat; heatSource = 'none'; memory.heatCoolingFrom = null; memory.heatCooldownUntil = 0;
  }
  if (heatTarget) {
    const current = previous.heat.stage;
    const wasHot = current === 'hot' || current === 'boiling';
    // Warming back up from `warm` starts a new hot/boiling episode; forget any leftover window
    // from the previous episode so its next cooldown is a full 45 seconds again.
    if (current === 'warm' && HEAT_SEVERITY[heatTarget] > HEAT_SEVERITY.warm) {
      memory.heatCoolingFrom = null;
      memory.heatCooldownUntil = 0;
    }
    // The cooldown starts once, when a hot/boiling episode first sees lower readings.
    if (wasHot && HEAT_SEVERITY[heatTarget] < HEAT_SEVERITY[current]) {
      if (memory.heatCoolingFrom === null) {
        memory.heatCoolingFrom = current;
        memory.heatCooldownUntil = now + HEAT_COOLDOWN_MS;
      }
    }
    const canSettle = (candidate: HeatStage): boolean => candidate !== 'normal' || memory.heatCooldownUntil <= now;
    stage.heat = advanceStage('heat', current, heatTarget, HEAT_SEVERITY, HEAT_ENTER_CONFIRM, HEAT_EXIT_CONFIRM, memory, canSettle);
    if (stage.heat === 'normal' || stage.heat === 'unknown') {
      memory.heatCoolingFrom = null; memory.heatCooldownUntil = 0;
    } else if (wasHot && HEAT_SEVERITY[heatTarget] >= HEAT_SEVERITY[current]) {
      // Readings recovered before the stage changed: cancel the cooling window.
      memory.heatCoolingFrom = null;
      memory.heatCooldownUntil = 0;
    }
  }
  const heatLevelTarget = stage.heat === 'unknown' ? 0 : HEAT_LEVEL[stage.heat as HeatStage];

  /* ---- battery + charging → tide ---- */
  const battery = sample ? knownPercent(snapshot, 'battery', ['battery']) : null;
  const charging = sample ? knownCharging(snapshot) : null;
  let tideTargetLevel = previous.tide.level;
  if (charging === true) {
    nextObserved.tide = new Date(now).toISOString();
    stage.tide = 'charging';
    delete memory.pending.tide;
  } else if (charging === false && battery !== null) {
    nextObserved.tide = new Date(now).toISOString();
    const current = previous.tide.stage;
    const candidate: TideStage = battery <= 10 || (current === 'critical' && battery <= 14) ? 'critical'
      : battery <= 20 || ((current === 'low' || current === 'critical') && battery <= 24) ? 'low' : 'normal';
    if (current === 'charging' && candidate === 'normal') {
      stage.tide = 'normal'; delete memory.pending.tide;
    } else {
      stage.tide = advanceStage('tide', current, candidate, TIDE_SEVERITY, TIDE_CONFIRM, TIDE_CONFIRM, memory);
    }
  } else if (!isFresh(nextObserved.tide, now, TIDE_TTL)) {
    stage.tide = 'unknown'; delete memory.pending.tide;
  }
  tideTargetLevel = stage.tide === 'unknown' ? 0 : TIDE_LEVEL[stage.tide as TideStage];

  /* ---- disk free → storage ---- */
  const disk = sample ? knownPercent(snapshot, 'disk', ['disk']) : null;
  if (disk !== null) {
    nextObserved.storage = new Date(now).toISOString();
    const current = previous.storage.stage;
    const candidate: StorageStage = disk < 5 || (current === 'critical' && disk < 7) ? 'critical'
      : disk < 10 || ((current === 'low' || current === 'critical') && disk < 12) ? 'low'
      : disk < 20 || ((current === 'tight' || current === 'low' || current === 'critical') && disk < 22) ? 'tight' : 'healthy';
    stage.storage = advanceStage('storage', current, candidate, STORAGE_SEVERITY, STORAGE_CONFIRM, STORAGE_CONFIRM, memory);
  } else if (!isFresh(nextObserved.storage, now, STORAGE_TTL)) {
    stage.storage = 'unknown'; delete memory.pending.storage;
  }

  const flowStage = stage.flow as FlowStage;
  const pressureStage = stage.pressure as PressureStage;
  const heatStage = stage.heat as HeatStage;
  const tideStage = stage.tide as TideStage;
  const storageStage = stage.storage as StorageStage;
  const state: HabitatState = {
    flow: { stage: flowStage, level: smooth(previous.flow.level, flowTarget, dt, 4) },
    pressure: { stage: pressureStage, level: smooth(previous.pressure.level, pressureTarget, dt, 6) },
    heat: { stage: heatStage, level: smooth(previous.heat.level, heatLevelTarget, dt, 5), source: heatStage === 'unknown' ? 'none' : heatSource },
    tide: { stage: tideStage, level: smooth(previous.tide.level, tideTargetLevel, dt, 6) },
    storage: { stage: storageStage, level: smooth(previous.storage.level, STORAGE_LEVEL[storageStage], dt, 6) },
    observedAt: nextObserved,
    memory,
  };

  const changes: HabitatChange[] = [];
  const push = (metric: HabitatMetric, from: string, to: string, severity: number) => {
    if (from !== to) changes.push({ metric, from, to, severity });
  };
  push('flow', previous.flow.stage, state.flow.stage, FLOW_SEVERITY[state.flow.stage]);
  push('pressure', previous.pressure.stage, state.pressure.stage, PRESSURE_SEVERITY[state.pressure.stage]);
  push('heat', previous.heat.stage, state.heat.stage, HEAT_SEVERITY[state.heat.stage]);
  push('tide', previous.tide.stage, state.tide.stage, TIDE_SEVERITY[state.tide.stage]);
  push('storage', previous.storage.stage, state.storage.stage, STORAGE_SEVERITY[state.storage.stage]);
  return { state, changes };
}

/* ------------------------------------------------------------------ *
 * Status plate: short labels + exact explanations
 * ------------------------------------------------------------------ */
export interface HabitatStatus {
  label: string;
  primary: HabitatMetric | null;
  severity: number;
  lines: string[];
  ariaLabel: string;
}

const fmtPercent = (value: number): string => `${Math.round(value)}%`;

/** Priority order when several dimensions want the top plate. */
function statusPriority(metric: HabitatMetric, state: HabitatState): number {
  // Charging is a calm, welcome state and is the norm on any plugged-in laptop, so it must never
  // outrank an actual warning such as "水色偏浑" or "潮水很急". It only takes the plate when
  // nothing else is asking for attention.
  if (metric === 'tide' && state.tide.stage === 'charging') return 10;
  const base: Record<HabitatMetric, number> = { heat: 50, tide: 40, storage: 36, pressure: 30, flow: 20 };
  const severity = metric === 'heat' ? HEAT_SEVERITY[state.heat.stage]
    : metric === 'tide' ? (state.tide.stage === 'critical' ? 3 : state.tide.stage === 'low' ? 2 : 0)
    : metric === 'storage' ? STORAGE_SEVERITY[state.storage.stage]
    : metric === 'pressure' ? PRESSURE_SEVERITY[state.pressure.stage]
    : FLOW_SEVERITY[state.flow.stage];
  return base[metric] + severity * 5;
}

export function habitatStatus(state: HabitatState, snapshot: Snapshot): HabitatStatus {
  const stages: Array<{ metric: HabitatMetric; label: string; abnormal: boolean }> = [
    { metric: 'heat', label: state.heat.stage === 'warm' ? '水温微暖' : state.heat.stage === 'hot' ? '水面微沸' : state.heat.stage === 'boiling' ? '水像烧开了' : '', abnormal: state.heat.stage === 'warm' || state.heat.stage === 'hot' || state.heat.stage === 'boiling' },
    { metric: 'tide', label: state.tide.stage === 'low' || state.tide.stage === 'critical' ? '潮位偏低' : state.tide.stage === 'charging' ? '正在回潮' : '', abnormal: state.tide.stage === 'low' || state.tide.stage === 'critical' || state.tide.stage === 'charging' },
    { metric: 'storage', label: state.storage.stage === 'tight' ? '礁床偏紧' : state.storage.stage === 'low' || state.storage.stage === 'critical' ? '礁床快满了' : '', abnormal: state.storage.stage === 'tight' || state.storage.stage === 'low' || state.storage.stage === 'critical' },
    { metric: 'pressure', label: state.pressure.stage === 'tight' ? '水里有点挤' : state.pressure.stage === 'critical' ? '水色偏浑' : '', abnormal: state.pressure.stage === 'tight' || state.pressure.stage === 'critical' },
    { metric: 'flow', label: state.flow.stage === 'busy' ? '水流偏急' : state.flow.stage === 'surge' ? '潮水很急' : '', abnormal: state.flow.stage === 'busy' || state.flow.stage === 'surge' },
  ];
  const abnormal = stages.filter(entry => entry.abnormal && entry.label);
  const primaryEntry = abnormal.sort((a, b) => statusPriority(b.metric, state) - statusPriority(a.metric, state))[0] ?? null;
  const label = primaryEntry?.label ?? '潮汐平稳';
  const severity = primaryEntry
    ? primaryEntry.metric === 'heat' ? HEAT_SEVERITY[state.heat.stage]
      : primaryEntry.metric === 'tide' ? TIDE_SEVERITY[state.tide.stage]
      : primaryEntry.metric === 'storage' ? STORAGE_SEVERITY[state.storage.stage]
      : primaryEntry.metric === 'pressure' ? PRESSURE_SEVERITY[state.pressure.stage]
      : FLOW_SEVERITY[state.flow.stage]
    : 0;

  const lines: string[] = [];
  const cpu = knownReadings.cpu(snapshot);
  if (state.flow.stage === 'busy' || state.flow.stage === 'surge') lines.push(`${flowLabel(state.flow.stage)} · CPU ${cpu === null ? '未知' : fmtPercent(cpu)}`);
  const hp = state.pressure.stage;
  if (hp === 'tight' || hp === 'critical') {
    const mem = knownReadings.memory(snapshot);
    lines.push(`${hp === 'tight' ? '水里有点挤' : '水色偏浑'} · 内存 ${mem === null ? '未知' : fmtPercent(mem)}`);
  }
  const temp = knownTemp(snapshot);
  const thermal = knownThermal(snapshot);
  if (state.heat.stage === 'warm' || state.heat.stage === 'hot' || state.heat.stage === 'boiling') {
    const heatLabel = state.heat.stage === 'warm' ? '水温微暖' : state.heat.stage === 'hot' ? '水面微沸' : '水像烧开了';
    if (temp !== null) {
      const parts = [`设备温度 ${Math.round(temp)}°C（实测）`];
      if (thermal !== null) parts.push(`系统热状态 ${thermal}`);
      lines.push(`${heatLabel} · ${parts.join(' · ')}`);
    } else if (thermal !== null) {
      lines.push(`系统热状态 ${thermal} → ${heatLabel}`);
    } else {
      lines.push(`${heatLabel} · 热状态来源未知`);
    }
  } else if (temp === null && thermal === null) {
    lines.push('未读到温度，不触发沸腾');
  }
  const battery = knownReadings.battery(snapshot);
  const charging = knownCharging(snapshot);
  if (state.tide.stage === 'charging') lines.push(`正在回潮 · 已接电${battery === null ? '' : ` ${fmtPercent(battery)}`}`);
  else if (state.tide.stage === 'low' || state.tide.stage === 'critical') lines.push(`潮位偏低 · 电量 ${battery === null ? '未知' : fmtPercent(battery)}${charging === false ? '（未接电）' : ''}`);
  else if (battery === null) lines.push('电量未知，不触发潮位（台式机或未读到电池）');
  if (state.storage.stage === 'tight' || state.storage.stage === 'low' || state.storage.stage === 'critical') {
    const disk = knownReadings.disk(snapshot);
    lines.push(`${state.storage.stage === 'tight' ? '礁床偏紧' : state.storage.stage === 'low' ? '礁床空间不多了' : '磁盘可用不足 5%'} · 磁盘可用 ${disk === null ? '未知' : fmtPercent(disk)}`);
  } else if (knownReadings.disk(snapshot) === null) {
    lines.push('磁盘可用未知，礁床保持原样');
  }
  if (snapshot.platform.capabilities.includes('preview')) lines.push('浏览器预览值 · 不读取真实硬件');
  const ariaLabel = abnormal.length
    ? `${label}。${lines.slice(0, 3).join('；') || '正在读取详情'}`
    : '潮汐平稳，所有已接入维度正常或未知';
  return { label, primary: primaryEntry?.metric ?? null, severity, lines, ariaLabel };
}
function flowLabel(stage: FlowStage): string {
  return stage === 'surge' ? '潮水很急' : stage === 'busy' ? '水流偏急' : '潮汐平稳';
}
function stageForMetric(state: HabitatState, metric: HabitatMetric): string {
  return metric === 'flow' ? state.flow.stage : metric === 'pressure' ? state.pressure.stage
    : metric === 'heat' ? state.heat.stage : metric === 'tide' ? state.tide.stage : state.storage.stage;
}

/* ------------------------------------------------------------------ *
 * Hardware quotes H01–H24
 * ------------------------------------------------------------------ */
export interface QuoteEntry {
  id: string;
  text: string;
  category: 'care' | 'cheer' | 'moment';
  source: 'hardware';
  metric: HabitatMetric | 'fan';
  fromStage: string;
  toStage: string;
}

export const HARDWARE_QUOTES: Record<string, Omit<QuoteEntry, 'metric' | 'fromStage' | 'toStage'>> = {
  H01: { id: 'H01', text: '水温和顺，居民游得很自在。', category: 'moment', source: 'hardware' },
  H02: { id: 'H02', text: '水面开始冒小泡了，电脑在悄悄用力。', category: 'moment', source: 'hardware' },
  H03: { id: 'H03', text: '水温上来了，让鱼和你都慢一点。', category: 'care', source: 'hardware' },
  H04: { id: 'H04', text: '水已经咕嘟咕嘟了，先放一放重活吧。', category: 'care', source: 'hardware' },
  H05: { id: 'H05', text: '水里像烧开了一样，电脑正在努力散热。', category: 'care', source: 'hardware' },
  H06: { id: 'H06', text: '温度降下来了，水面又恢复了平静。', category: 'moment', source: 'hardware' },
  H07: { id: 'H07', text: '鱼都往阴凉处躲了，电脑也一样想歇一会儿。', category: 'care', source: 'hardware' },
  H08: { id: 'H08', text: '水流轻快，今天适合顺手做点小事。', category: 'cheer', source: 'hardware' },
  H09: { id: 'H09', text: '水流快起来了，鱼也跟着忙了一圈。', category: 'moment', source: 'hardware' },
  H10: { id: 'H10', text: '潮水有点急，大家先靠礁石稳一稳。', category: 'care', source: 'hardware' },
  H11: { id: 'H11', text: '浪头过去了，鱼缸又慢慢安静下来。', category: 'moment', source: 'hardware' },
  H12: { id: 'H12', text: '水里的空间有点挤，鱼群靠得更近了些。', category: 'moment', source: 'hardware' },
  H13: { id: 'H13', text: '水渐渐浑了，打开的程序也许可以放走几个。', category: 'care', source: 'hardware' },
  H14: { id: 'H14', text: '水又清亮起来了，游起来轻松多了。', category: 'cheer', source: 'hardware' },
  H15: { id: 'H15', text: '水又热又急，先停一停，让电脑喘口气。', category: 'care', source: 'hardware' },
  H16: { id: 'H16', text: '潮位有点低了，省着用一会儿，等电源来接它。', category: 'care', source: 'hardware' },
  H17: { id: 'H17', text: '电量不多了，记得让电脑也靠岸歇一歇。', category: 'care', source: 'hardware' },
  H18: { id: 'H18', text: '电源接上了，潮水正一点点涨回来。', category: 'moment', source: 'hardware' },
  H19: { id: 'H19', text: '电量更充足了，水面也亮了一些。', category: 'cheer', source: 'hardware' },
  H20: { id: 'H20', text: '礁床快放满了，抽空清理一点用不上的东西吧。', category: 'care', source: 'hardware' },
  H21: { id: 'H21', text: '留给潮汐匣的空间不多，先整理一下也不错。', category: 'care', source: 'hardware' },
  H22: { id: 'H22', text: '礁床又空出来了，水面也显得更宽敞。', category: 'cheer', source: 'hardware' },
  H23: { id: 'H23', text: '微风掠过水面，风扇正在认真帮忙。', category: 'moment', source: 'hardware' },
  H24: { id: 'H24', text: '风浪都缓下来了，鱼缸继续慢慢生活。', category: 'moment', source: 'hardware' },
};

export function hardwareQuote(id: string, metric: QuoteEntry['metric'], fromStage: string, toStage: string): QuoteEntry {
  const base = HARDWARE_QUOTES[id];
  if (!base) throw new Error(`unknown hardware quote ${id}`);
  return { ...base, metric, fromStage, toStage };
}

export interface QuoteContext {
  now: number;
  snapshot: Snapshot;
  state: HabitatState;
  /** metric → last quoted time (ms), for the 20-minute per-dimension cooldown. */
  lastByMetric?: Partial<Record<QuoteEntry['metric'], number>>;
  lastQuoteIdAt?: Partial<Record<string, number>>;
  lastRecoveryAt?: number;
  lastStorageTightAt?: number;
  lastStorageLowAt?: number;
  lastH10OrH03At?: number;
  h04ShownAt?: number;
  h15ShownAt?: number;
}

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const RECOVERY_IDS = new Set(['H01', 'H06', 'H08', 'H11', 'H14', 'H22', 'H24']);
const isRecoveryId = (id: string): boolean => RECOVERY_IDS.has(id);

interface Candidate { entry: QuoteEntry; priority: number; }

function changeOf(transition: HabitatTransition, metric: HabitatMetric): HabitatChange | undefined {
  return transition.changes.find(change => change.metric === metric);
}
function entry(id: string, metric: QuoteEntry['metric'], from: string, to: string, priority: number): Candidate {
  return { entry: hardwareQuote(id, metric, from, to), priority };
}

/** Immediate stage-change candidates. Sustained timers are added by the director. */
function immediateCandidates(transition: HabitatTransition, ctx: QuoteContext): Candidate[] {
  const out: Candidate[] = [];
  const flow = changeOf(transition, 'flow');
  if (flow) {
    if (flow.to === 'calm' && (flow.from === 'busy' || flow.from === 'surge')) {
      out.push(entry(flow.from === 'surge' ? 'H11' : 'H08', 'flow', flow.from, flow.to, 40));
    } else if (flow.to === 'busy' && (flow.from === 'calm' || flow.from === 'unknown')) {
      out.push(entry('H09', 'flow', flow.from, flow.to, 55));
    } else if (flow.to === 'surge') {
      out.push(entry('H10', 'flow', flow.from, flow.to, 70));
    }
  }
  const pressure = changeOf(transition, 'pressure');
  if (pressure) {
    if (pressure.to === 'normal' && (pressure.from === 'tight' || pressure.from === 'critical')) {
      out.push(entry('H14', 'pressure', pressure.from, pressure.to, 42));
    } else if (pressure.to === 'tight' && (pressure.from === 'normal' || pressure.from === 'unknown')) {
      out.push(entry('H12', 'pressure', pressure.from, pressure.to, 52));
    }
  }
  const heat = changeOf(transition, 'heat');
  if (heat) {
    const fromSev = HEAT_SEVERITY[heat.from as HeatStage] ?? -1;
    if (heat.to === 'normal' && fromSev > 0) {
      out.push(entry(fromSev >= HEAT_SEVERITY.hot ? 'H06' : 'H01', 'heat', heat.from, heat.to, 80));
    } else if (heat.to === 'warm' && fromSev < HEAT_SEVERITY.warm) {
      out.push(entry('H02', 'heat', heat.from, heat.to, 74));
    } else if (heat.to === 'hot' && fromSev < HEAT_SEVERITY.hot) {
      out.push(entry('H03', 'heat', heat.from, heat.to, 86));
    } else if (heat.to === 'boiling' && fromSev < HEAT_SEVERITY.boiling) {
      const critical = knownThermal(ctx.snapshot) === 'critical';
      out.push(entry(critical ? 'H05' : 'H04', 'heat', heat.from, heat.to, 100));
    }
  }
  const tide = changeOf(transition, 'tide');
  if (tide) {
    if (tide.to === 'charging' && (tide.from === 'low' || tide.from === 'critical')) {
      out.push(entry('H18', 'tide', tide.from, tide.to, 78));
    } else if (tide.to === 'critical') {
      out.push(entry('H17', 'tide', tide.from, tide.to, 96));
    } else if (tide.to === 'low' && (tide.from === 'normal' || tide.from === 'unknown')) {
      out.push(entry('H16', 'tide', tide.from, tide.to, 76));
    }
  }
  const storage = changeOf(transition, 'storage');
  if (storage) {
    if (storage.to === 'healthy' && (storage.from === 'low' || storage.from === 'critical')) {
      out.push(entry('H22', 'storage', storage.from, storage.to, 44));
    } else if (storage.to === 'tight' && (storage.from === 'healthy' || storage.from === 'unknown')) {
      out.push(entry('H20', 'storage', storage.from, storage.to, 57));
    } else if (storage.to === 'low' || (storage.to === 'critical' && storage.from !== 'low')) {
      out.push(entry('H21', 'storage', storage.from, storage.to, 63));
    }
  }
  return out;
}

function quoteAllowed(quote: QuoteEntry, ctx: QuoteContext): boolean {
  // Recovery/charging pairs are intentionally allowed to follow their entry quote.
  const skipMetricCooldown = quote.id === 'H24' || quote.id === 'H15' || quote.id === 'H18' || quote.id === 'H19';
  if (!skipMetricCooldown) {
    const lastMetric = ctx.lastByMetric?.[quote.metric];
    if (lastMetric !== undefined && ctx.now - lastMetric < 20 * MINUTE) return false;
  }
  if (isRecoveryId(quote.id)) {
    if (ctx.lastRecoveryAt !== undefined && ctx.now - ctx.lastRecoveryAt < 10 * MINUTE) return false;
  }
  if (quote.id === 'H20') {
    if (ctx.lastStorageTightAt !== undefined && ctx.now - ctx.lastStorageTightAt < 12 * HOUR) return false;
    if (ctx.lastStorageLowAt !== undefined && ctx.now - ctx.lastStorageLowAt < 12 * HOUR) return false;
  }
  if (quote.id === 'H21') {
    if (ctx.lastStorageLowAt !== undefined && ctx.now - ctx.lastStorageLowAt < 12 * HOUR) return false;
    if (ctx.lastStorageTightAt !== undefined && ctx.now - ctx.lastStorageTightAt < 12 * HOUR) return false;
  }
  if (quote.id === 'H05' && ctx.h04ShownAt !== undefined && ctx.now - ctx.h04ShownAt < 10 * MINUTE) return false;
  if (quote.id === 'H07' && ctx.h15ShownAt !== undefined && ctx.now - ctx.h15ShownAt < 30 * MINUTE) return false;
  if (quote.id === 'H15' && ctx.lastH10OrH03At !== undefined && ctx.now - ctx.lastH10OrH03At < 10 * MINUTE) return false;
  return true;
}

/**
 * Pure-ish selector for the highest-priority eligible quote from immediate
 * stage changes. Sustained timers are layered on by `HardwareQuoteDirector`.
 */
export function pickHardwareQuote(transition: HabitatTransition, ctx: QuoteContext): QuoteEntry | null {
  const candidates = immediateCandidates(transition, ctx);
  let best: Candidate | null = null;
  for (const candidate of candidates) {
    if (!quoteAllowed(candidate.entry, ctx)) continue;
    if (!best || candidate.priority > best.priority) best = candidate;
  }
  return best?.entry ?? null;
}

export interface HardwareNotice {
  quote: QuoteEntry | null;
  /** One precise fact for a stage that just turned critical, if any. */
  precise: string | null;
}

/**
 * Stateful quote director used by the tank: adds sustained triggers (H05, H07,
 * H13, H15, H23), cross-50% charging (H19), recovery fallback (H24), and the
 * 10-second startup / cooldown rules. Never queues a quote that was skipped.
 */
export class HardwareQuoteDirector {
  private startedAt: number;
  private lastByMetric: Partial<Record<QuoteEntry['metric'], number>> = {};
  private lastQuoteIdAt: Partial<Record<string, number>> = {};
  private lastRecoveryAt: number | undefined;
  private lastStorageTightAt: number | undefined;
  private lastStorageLowAt: number | undefined;
  private lastH10OrH03At: number | undefined;
  private h04ShownAt: number | undefined;
  private h15ShownAt: number | undefined;
  private sustained = { heatBoiling: 0, heatHot: 0, combo: 0, pressureCritical: 0, fanHigh: 0 };
  private episode = {
    h04: false, h05: false, h07: false, h13: false, h15: false, h23: false,
    chargingFromLow: false, chargePast50: false,
  };
  private preciseSent = { heat: false, pressure: false, tide: false, storage: false };
  private pendingStartupChanges: HabitatChange[] = [];
  private lastNow: number;

  constructor(startedAt: number) { this.startedAt = startedAt; this.lastNow = startedAt; }

  reset(startedAt: number): void {
    this.startedAt = startedAt; this.lastNow = startedAt;
    this.lastByMetric = {}; this.lastQuoteIdAt = {}; this.lastRecoveryAt = undefined;
    this.lastStorageTightAt = undefined; this.lastStorageLowAt = undefined;
    this.lastH10OrH03At = undefined; this.h04ShownAt = undefined; this.h15ShownAt = undefined;
    this.sustained = { heatBoiling: 0, heatHot: 0, combo: 0, pressureCritical: 0, fanHigh: 0 };
    this.episode = { h04: false, h05: false, h07: false, h13: false, h15: false, h23: false, chargingFromLow: false, chargePast50: false };
    this.preciseSent = { heat: false, pressure: false, tide: false, storage: false };
    this.pendingStartupChanges = [];
  }

  /** Call once per snapshot. */
  observe(transition: HabitatTransition, snapshot: Snapshot, now: number): HardwareNotice {
    const dt = Math.max(0, Math.min(10_000, now - this.lastNow));
    this.lastNow = now;
    const state = transition.state;
    const startupReady = now - this.startedAt >= 10_000;
    if (!startupReady) {
      for (const change of transition.changes) if (change.to !== 'unknown') this.pendingStartupChanges.push(change);
    }
    const effectiveTransition: HabitatTransition = startupReady && this.pendingStartupChanges.length
      ? {
          state,
          changes: [
            ...this.pendingStartupChanges.filter(change => stageForMetric(state, change.metric) === change.to),
            ...transition.changes,
          ],
        }
      : transition;
    if (startupReady) this.pendingStartupChanges = [];
    const heatHigh = state.heat.stage === 'hot' || state.heat.stage === 'boiling';
    const flowSurge = state.flow.stage === 'surge';
    this.sustained.heatBoiling = state.heat.stage === 'boiling' ? this.sustained.heatBoiling + dt : 0;
    this.sustained.heatHot = heatHigh ? this.sustained.heatHot + dt : 0;
    this.sustained.combo = heatHigh && flowSurge ? this.sustained.combo + dt : 0;
    this.sustained.pressureCritical = state.pressure.stage === 'critical' ? this.sustained.pressureCritical + dt : 0;
    const fan = typeof snapshot.fanRpmPercent === 'number' && Number.isFinite(snapshot.fanRpmPercent) && !snapshot.errors.includes('fan') ? snapshot.fanRpmPercent : null;
    this.sustained.fanHigh = fan !== null && fan >= 70 ? this.sustained.fanHigh + dt : 0;

    if (state.heat.stage !== 'boiling') { this.episode.h04 = false; this.episode.h05 = false; this.preciseSent.heat = false; }
    if (!heatHigh) { this.episode.h07 = false; this.episode.h15 = false; }
    if (!heatHigh || !flowSurge) this.episode.h15 = false;
    if (state.pressure.stage !== 'critical') { this.episode.h13 = false; this.preciseSent.pressure = false; }
    if (state.tide.stage !== 'critical') this.preciseSent.tide = false;
    if (state.storage.stage !== 'critical') this.preciseSent.storage = false;
    if (this.sustained.fanHigh === 0) this.episode.h23 = false;
    if (state.tide.stage !== 'charging') { this.episode.chargingFromLow = false; this.episode.chargePast50 = false; }

    const ctx: QuoteContext = {
      now, snapshot, state,
      lastByMetric: this.lastByMetric, lastQuoteIdAt: this.lastQuoteIdAt,
      lastRecoveryAt: this.lastRecoveryAt,
      lastStorageTightAt: this.lastStorageTightAt, lastStorageLowAt: this.lastStorageLowAt,
      lastH10OrH03At: this.lastH10OrH03At, h04ShownAt: this.h04ShownAt, h15ShownAt: this.h15ShownAt,
    };
    const candidates: Candidate[] = immediateCandidates(effectiveTransition, ctx);
    const battery = knownReadings.battery(snapshot);
    if (state.tide.stage === 'charging' && battery !== null && battery >= 50 && this.episode.chargingFromLow && !this.episode.chargePast50) {
      candidates.push(entry('H19', 'tide', 'charging', 'charging', 58));
    }
    if (state.tide.stage === 'charging' && battery !== null && battery >= 50) this.episode.chargePast50 = true;
    const thermal = knownThermal(snapshot);
    if (!this.episode.h05 && (this.sustained.heatBoiling >= 15_000 || thermal === 'critical')) {
      candidates.push(entry('H05', 'heat', 'boiling', 'boiling', 92));
    }
    if (!this.episode.h07 && this.sustained.heatHot >= 30_000) {
      candidates.push(entry('H07', 'heat', state.heat.stage, state.heat.stage, 66));
    }
    if (!this.episode.h13 && this.sustained.pressureCritical >= 15_000) {
      candidates.push(entry('H13', 'pressure', 'critical', 'critical', 84));
    }
    if (!this.episode.h15 && this.sustained.combo >= 30_000) {
      candidates.push(entry('H15', 'heat', 'hot', 'boiling', 94));
    }
    if (!this.episode.h23 && this.sustained.fanHigh >= 30_000) {
      candidates.push(entry('H23', 'fan', 'high', 'high', 60));
    }

    let chosen: Candidate | null = null;
    if (startupReady) {
      for (const candidate of candidates) {
        if (!quoteAllowed(candidate.entry, ctx)) continue;
        if (!chosen || candidate.priority > chosen.priority) chosen = candidate;
      }
    }

    let precise: string | null = null;
    if (startupReady) {
      if (state.heat.stage === 'boiling' && !this.preciseSent.heat) {
        const temp = knownTemp(snapshot);
        if (temp !== null) precise = `设备温度 ${Math.round(temp)}°C（实测）`;
        else if (thermal !== null) precise = `系统热状态 ${thermal}（非实测温度）`;
        if (precise) this.preciseSent.heat = true;
      }
      if (!precise && state.pressure.stage === 'critical' && !this.preciseSent.pressure) {
        const mem = knownReadings.memory(snapshot);
        if (mem !== null) { precise = `内存 ${fmtPercent(mem)} · 水色偏浑`; this.preciseSent.pressure = true; }
      }
      if (!precise && state.tide.stage === 'critical' && !this.preciseSent.tide) {
        const pct = knownReadings.battery(snapshot);
        if (pct !== null) { precise = `电量 ${fmtPercent(pct)} · 请接电源`; this.preciseSent.tide = true; }
      }
      if (!precise && state.storage.stage === 'critical' && !this.preciseSent.storage) {
        const disk = knownReadings.disk(snapshot);
        if (disk !== null) { precise = `磁盘可用不足 5%（当前 ${fmtPercent(disk)}）`; this.preciseSent.storage = true; }
      }
    }

    if (chosen) {
      const quote = chosen.entry;
      if (quote.id !== 'H24') this.lastByMetric[quote.metric] = now;
      this.lastQuoteIdAt[quote.id] = now;
      if (isRecoveryId(quote.id)) this.lastRecoveryAt = now;
      if (quote.id === 'H20') this.lastStorageTightAt = now;
      if (quote.id === 'H21') this.lastStorageLowAt = now;
      if (quote.id === 'H10' || quote.id === 'H03') this.lastH10OrH03At = now;
      if (quote.id === 'H04') { this.h04ShownAt = now; this.episode.h04 = true; }
      if (quote.id === 'H05') this.episode.h05 = true;
      if (quote.id === 'H07') this.episode.h07 = true;
      if (quote.id === 'H13') this.episode.h13 = true;
      if (quote.id === 'H15') { this.h15ShownAt = now; this.episode.h15 = true; }
      if (quote.id === 'H18') { this.episode.chargingFromLow = true; this.episode.chargePast50 = false; }
      if (quote.id === 'H19') this.episode.chargePast50 = true;
      if (quote.id === 'H23') this.episode.h23 = true;
      return { quote, precise };
    }

    if (startupReady) {
      const criticalRecovered = effectiveTransition.changes.some(change => {
        if (change.metric === 'heat') return (change.from === 'hot' || change.from === 'boiling') && (change.to === 'normal' || change.to === 'warm');
        if (change.metric === 'pressure') return change.from === 'critical' && change.to !== 'critical' && change.to !== 'unknown';
        if (change.metric === 'flow') return change.from === 'surge' && (change.to === 'busy' || change.to === 'calm');
        if (change.metric === 'tide') return change.from === 'critical' && (change.to === 'low' || change.to === 'normal' || change.to === 'charging');
        if (change.metric === 'storage') return (change.from === 'low' || change.from === 'critical') && (change.to === 'tight' || change.to === 'healthy');
        return false;
      });
      if (criticalRecovered) {
        const h24 = hardwareQuote('H24', 'heat', 'critical', 'normal');
        if (quoteAllowed(h24, ctx)) {
          this.lastRecoveryAt = now; this.lastQuoteIdAt.H24 = now;
          return { quote: h24, precise };
        }
      }
    }
    return { quote: null, precise };
  }
}
