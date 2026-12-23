/** How long the tank has been open, and on how many days. Pure rules: no pond state, no storage. */
export interface CompanionState {
  /** RFC 3339 timestamp of the very first launch. */
  firstLaunchAt: string;
  /** Seconds the tank has been open (water view, window visible) across all sessions. */
  runSeconds: number;
  /** Distinct local calendar days on which the tank was open; the first day counts as 1. */
  openDays: number;
  /** Seconds the tank has been open today. */
  todaySeconds: number;
  /** Local day (`YYYY-MM-DD`) the counters were last rolled to. */
  lastOpenDay: string;
}

/** Local calendar day as `YYYY-MM-DD`. */
export function localDay(now: Date): string {
  const pad = (value: number): string => String(value).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/** Add `dt` seconds of open time (the caller decides what counts as open). */
export function tickCompanion(state: CompanionState, dt: number): CompanionState {
  if (!(dt > 0)) return state;
  return { ...state, runSeconds: state.runSeconds + dt, todaySeconds: state.todaySeconds + dt };
}

/** Roll the day counters when the local date has moved on. A clock set backwards never
 *  subtracts a day, and coming back to a day already counted never counts it twice. */
export function rollCompanionDay(state: CompanionState, day: string): CompanionState {
  if (day <= state.lastOpenDay) return state;
  return { ...state, openDays: state.openDays + 1, todaySeconds: 0, lastOpenDay: day };
}

/** Human duration, floored to whole units: 不到 1 分钟 / N 分钟 / H 小时 M 分 / D 天 H 小时. */
export function formatDuration(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  if (s < 60) return '不到 1 分钟';
  if (s < 3600) return `${Math.floor(s / 60)} 分钟`;
  if (s < 86400) { const m = Math.floor((s % 3600) / 60); return m ? `${Math.floor(s / 3600)} 小时 ${m} 分` : `${Math.floor(s / 3600)} 小时`; }
  return `${Math.floor(s / 86400)} 天 ${Math.floor((s % 86400) / 3600)} 小时`;
}

/** Ticking session clock as `H:MM:SS`. */
export function formatClock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const pad = (value: number): string => String(value).padStart(2, '0');
  return `${Math.floor(s / 3600)}:${pad(Math.floor((s % 3600) / 60))}:${pad(s % 60)}`;
}
