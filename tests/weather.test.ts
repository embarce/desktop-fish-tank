import { describe, expect, it } from 'vitest';
import { Pond } from '../src/app/domain/pond';
import type { NightClock } from '../src/app/domain/dayclock';
import { WEATHER_FRESH_SECS, weatherBand } from '../src/app/domain/weather';
import type { WeatherState } from '../src/app/domain/model';

const DAY: NightClock = { mix: 0, tempo: 1, deep: false };
const NIGHT: NightClock = { mix: 1, tempo: 0.85, deep: false };

const state = (over: Partial<WeatherState> = {}): WeatherState => ({
  kind: 'rain', intensity: 0.8, isDay: true, temperatureC: 18, place: null, fetchedAtSecs: 10_000, ...over,
});

describe('weather band: freshness and neutral unknown', () => {
  it('turns missing, never-fetched, malformed or stale readings into unknown', () => {
    expect(weatherBand(null)).toMatchObject({ kind: 'unknown', intensity: 0, fresh: false });
    expect(weatherBand(state({ fetchedAtSecs: 0 }), 10_001)).toMatchObject({ kind: 'unknown', fresh: false });
    expect(weatherBand(state({ fetchedAtSecs: Number.NaN }), 10_001)).toMatchObject({ kind: 'unknown', fresh: false });
    expect(weatherBand(state({ kind: 'tornado' as never }), 10_100)).toMatchObject({ kind: 'unknown', fresh: false });
    expect(WEATHER_FRESH_SECS).toBe(6 * 3600);
    expect(weatherBand(state(), 10_000 + WEATHER_FRESH_SECS).kind).toBe('rain');
    expect(weatherBand(state(), 10_000 + WEATHER_FRESH_SECS + 1)).toMatchObject({ kind: 'unknown', intensity: 0, fresh: false });
  });

  it('returns the fresh band with clamped intensity and keeps unknown at zero', () => {
    expect(weatherBand(state({ kind: 'snow', intensity: 1.7, isDay: false }), 10_100)).toEqual({ kind: 'snow', intensity: 1, isDay: false, fresh: true });
    expect(weatherBand(state({ kind: 'rain', intensity: Number.NaN }), 10_100).intensity).toBe(0);
    expect(weatherBand(state({ kind: 'unknown', intensity: 0.9 }), 10_100)).toMatchObject({ kind: 'unknown', intensity: 0 });
    expect(weatherBand(state(), 9_000).fresh).toBe(true); // clock skew never makes a reading stale
  });
});

describe('pond weather behaviours', () => {
  it('stays completely neutral when weather is unknown or zero intensity', () => {
    const p = new Pond(); p.reset();
    p.setWeather('unknown', 1, true, false);
    for (let i = 0; i < 60 * 12; i++) {
      p.step(1 / 60, 'calm', DAY, false);
      expect(p.fish.some(f => f.moodState?.kind === 'peck-rain' || f.moodState?.kind === 'storm-dive')).toBe(false);
    }
    expect(p.weatherActive()).toBe(false);
    const zero = new Pond(); zero.reset();
    zero.setWeather('rain', 0, true, false);
    for (let i = 0; i < 60 * 12; i++) {
      zero.step(1 / 60, 'calm', DAY, false);
      expect(zero.fish.some(f => f.moodState?.kind === 'peck-rain')).toBe(false);
    }
  });

  it('rains: 1–2 fish peck the surface every 6–10 s, twice as mild in deep night, and still at night', () => {
    const p = new Pond(); p.reset();
    p.setWeather('rain', 1, true, false);
    let scenes = 0, active = false, maxFish = 0;
    for (let i = 0; i < 60 * 30; i++) {
      p.step(1 / 60, 'calm', DAY, false);
      const pecking = p.fish.filter(f => f.moodState?.kind === 'peck-rain');
      if (pecking.length) { active = true; maxFish = Math.max(maxFish, pecking.length); }
      else if (active) { active = false; scenes++; }
      for (const f of pecking) expect(f.hide).toBeNull();
    }
    expect(scenes).toBeGreaterThanOrEqual(2);
    expect(maxFish).toBeGreaterThanOrEqual(1);
    expect(maxFish).toBeLessThanOrEqual(2);

    const deep = new Pond(); deep.reset();
    deep.setWeather('rain', 1, false, true);
    let deepMax = 0;
    for (let i = 0; i < 60 * 20; i++) {
      deep.step(1 / 60, 'calm', DAY, false);
      deepMax = Math.max(deepMax, deep.fish.filter(f => f.moodState?.kind === 'peck-rain').length);
    }
    expect(deepMax).toBe(1);

    const night = new Pond(); night.reset();
    night.setWeather('rain', 1, false, false);
    let nightSaw = false;
    for (let i = 0; i < 60 * 12 && !nightSaw; i++) {
      night.step(1 / 60, 'calm', NIGHT, false);
      nightSaw = night.fish.some(f => f.moodState?.kind === 'peck-rain');
    }
    expect(nightSaw).toBe(true);
  });

  it('storms: a short dive within 20 s that returns to normal patrol afterwards', () => {
    const p = new Pond(); p.reset();
    p.setWeather('storm', 1, true, false);
    let scenes = 0, active = false, maxFish = 0, deepest = 0;
    for (let i = 0; i < 60 * 20; i++) {
      p.step(1 / 60, 'calm', DAY, false);
      const diving = p.fish.filter(f => f.moodState?.kind === 'storm-dive');
      if (diving.length) {
        active = true; maxFish = Math.max(maxFish, diving.length);
        for (const f of diving) deepest = Math.max(deepest, f.moodState?.ty ?? 0);
      } else if (active) { active = false; scenes++; }
    }
    expect(scenes).toBeGreaterThanOrEqual(1);
    expect(maxFish).toBeGreaterThanOrEqual(2);
    expect(maxFish).toBeLessThanOrEqual(3);
    expect(deepest).toBeGreaterThan(140);
    for (let i = 0; i < 60 * 3; i++) p.step(1 / 60, 'calm', DAY, false);
    expect(p.fish.some(f => f.moodState?.kind === 'storm-dive')).toBe(false);
  });

  it('snow slows the cruise and a clearing transition runs for six seconds', () => {
    const average = (kind: 'clear' | 'snow'): number => {
      const p = new Pond(); p.reset();
      p.setWeather(kind, 1, true, false);
      for (let i = 0; i < 60 * 20; i++) p.step(1 / 60, 'calm', DAY, false);
      let sum = 0, n = 0;
      for (let i = 0; i < 60 * 20; i++) {
        p.step(1 / 60, 'calm', DAY, false);
        for (const f of p.fish) if (!f.lift) { sum += f.speed; n++; }
      }
      return sum / Math.max(1, n);
    };
    const ratio = average('snow') / average('clear');
    expect(ratio).toBeLessThan(0.95);
    expect(ratio).toBeGreaterThan(0.7);

    const p = new Pond(); p.reset();
    expect(p.weatherTransitioning()).toBe(false);
    p.beginWeatherTransition();
    expect(p.weatherTransitioning()).toBe(true);
    for (let i = 0; i < 60 * 3; i++) p.step(1 / 60, 'calm', DAY, false);
    expect(p.weatherTransitioning()).toBe(true);
    for (let i = 0; i < 60 * 4; i++) p.step(1 / 60, 'calm', DAY, false);
    expect(p.weatherTransitioning()).toBe(false);
  });

  it('under reduced motion weather fish stay in place', () => {
    const p = new Pond(); p.reset();
    p.setWeather('rain', 1, true, false);
    for (let i = 0; i < 60 * 12; i++) p.step(1 / 60, 'calm', DAY, true);
    // Same seed, deterministic: capture one pinned peck-rain fish and verify it did not move while pinned.
    const q = new Pond(); q.reset(); q.setWeather('rain', 1, true, false);
    let checked = false;
    for (let i = 0; i < 60 * 12; i++) {
      q.step(1 / 60, 'calm', DAY, true);
      const pinned = q.fish.filter(f => f.moodState?.kind === 'peck-rain' && f.moodState.pinned);
      if (!pinned.length) continue;
      const f = pinned[0]!; const x = f.x, y = f.y;
      q.step(1 / 60, 'calm', DAY, true);
      if (f.moodState?.kind === 'peck-rain') { expect(f.x).toBe(x); expect(f.y).toBe(y); checked = true; break; }
    }
    expect(checked).toBe(true);
  });
});
