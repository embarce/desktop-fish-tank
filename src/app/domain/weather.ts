import type { WeatherKind, WeatherState } from './model';

/** Cached readings older than six hours are treated as unknown. */
export const WEATHER_FRESH_SECS = 6 * 3600;

export interface WeatherBand {
  kind: WeatherKind; intensity: number; isDay: boolean; fresh: boolean;
}

export function weatherBand(state: WeatherState | null | undefined, nowSecs: number = Date.now() / 1000): WeatherBand {
  if (!state || !Number.isFinite(state.fetchedAtSecs) || state.fetchedAtSecs <= 0) {
    return { kind: 'unknown', intensity: 0, isDay: true, fresh: false };
  }
  if (nowSecs - state.fetchedAtSecs > WEATHER_FRESH_SECS) return { kind: 'unknown', intensity: 0, isDay: true, fresh: false };
  const known: readonly WeatherKind[] = ['clear', 'cloudy', 'rain', 'fog', 'snow', 'wind', 'storm', 'unknown'];
  if (!known.includes(state.kind)) return { kind: 'unknown', intensity: 0, isDay: true, fresh: false };
  const intensity = Number.isFinite(state.intensity) ? Math.min(1, Math.max(0, state.intensity)) : 0;
  return { kind: state.kind, intensity: state.kind === 'unknown' ? 0 : intensity, isDay: state.isDay !== false, fresh: true };
}

export const EMPTY_WEATHER_STATE: WeatherState = { kind: 'unknown', intensity: 0, isDay: true, temperatureC: null, place: null, fetchedAtSecs: 0 };

export const WEATHER_LABELS: Record<WeatherKind, string> = {
  clear: '晴', cloudy: '多云', rain: '雨', fog: '雾', snow: '雪', wind: '风', storm: '雷雨', unknown: '未知',
};
