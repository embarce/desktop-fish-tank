import { describe, expect, it } from 'vitest';
import { DAY_CLOCK, DAY_CLOCK_MARKS, nightClockOf, timeStateAt, type DayPeriod } from '../src/app/domain/dayclock';

const at = (minute: number, second = 0): Date => new Date(2026, 11, 31, Math.floor(minute / 60), minute % 60, second);

describe('dayclock: six-segment local day', () => {
  it('covers the whole day with the intended periods', () => {
    const expected: [number, DayPeriod][] = [
      [0, 'night'], [119, 'night'], [120, 'deepNight'], [359, 'deepNight'],
      [360, 'dawn'], [599, 'dawn'], [600, 'day'], [1019, 'day'],
      [1020, 'dusk'], [1259, 'dusk'], [1260, 'evening'], [1379, 'evening'],
      [1380, 'night'], [1439, 'night'],
    ];
    for (const [minute, period] of expected) expect(timeStateAt(at(minute)).period, `minute ${minute}`).toBe(period);
  });

  it.each([
    // minute, period, nightMix, nightLight, tempo, transitionAt
    [0, 'night', 1, 1, 0.85, null],
    [119, 'night', 1, 1, 0.85, null],
    [120, 'deepNight', 1, 1, 0.85, null],
    [135, 'deepNight', 1, 0.85, 0.775, null],
    [150, 'deepNight', 1, 0.7, 0.7, null],
    [284, 'deepNight', 1, 0.7, 0.7, null],
    [285, 'deepNight', 1, 0.7, 0.7, null],
    [330, 'deepNight', 0.352, 0.2464, 0.7, null],
    [345, 'deepNight', 0.104, 0.0728, 0.85, null],
    [360, 'dawn', 0, 0, 1.0, 'dawn'],
    [480, 'dawn', 0, 0, 1.05, null],
    [600, 'day', 0, 0, 1.05, 'day'],
    [660, 'day', 0, 0, 1.0, null],
    [1020, 'dusk', 0, 0, 1.0, 'dusk'],
    [1260, 'evening', 0, 0, 0.9, 'night'],
    [1320, 'evening', 0.5, 0.5, 0.875, null],
    [1380, 'night', 1, 1, 0.85, null],
    [1439, 'night', 1, 1, 0.85, null],
  ] as const)('minute %i → %s', (minute, period, mix, light, tempo, transition) => {
    const state = timeStateAt(at(minute));
    expect(state.period).toBe(period);
    expect(state.nightMix).toBeCloseTo(mix, 4);
    expect(state.nightLight).toBeCloseTo(light, 4);
    expect(state.tempo).toBeCloseTo(tempo, 4);
    expect(state.transitionAt).toBe(transition);
  });

  it('keeps continuous curves across every boundary minute', () => {
    let previous = timeStateAt(at(0));
    for (let minute = 1; minute < 1440; minute++) {
      const next = timeStateAt(at(minute));
      // Tempo never jumps by more than a tiny step per minute.
      expect(Math.abs(next.tempo - previous.tempo), `tempo at ${minute}`).toBeLessThan(0.02);
      // Night light never jumps either (the steepest ramp is 0.3 over 30 minutes).
      expect(Math.abs(next.nightLight - previous.nightLight), `light at ${minute}`).toBeLessThan(0.02);
      previous = next;
    }
  });

  it('nightMix rises monotonically 21:00→23:00 and falls monotonically 04:45→06:00', () => {
    for (let m = DAY_CLOCK_MARKS.evening + 1; m <= DAY_CLOCK_MARKS.night; m++) {
      expect(timeStateAt(at(m)).nightMix, `rise ${m}`).toBeGreaterThanOrEqual(timeStateAt(at(m - 1)).nightMix);
    }
    for (let m = DAY_CLOCK_MARKS.lightsOut + 1; m <= DAY_CLOCK_MARKS.dawn; m++) {
      expect(timeStateAt(at(m)).nightMix, `fall ${m}`).toBeLessThanOrEqual(timeStateAt(at(m - 1)).nightMix);
    }
    // Full darkness holds between 23:00 and 04:45.
    for (const m of [1380, 1439, 0, 120, 284, 285]) expect(timeStateAt(at(m)).nightMix).toBe(1);
  });

  it('keeps nightLight inside [0,1] and tempo inside [0.7, 1.05] all day', () => {
    for (let m = 0; m < 1440; m++) {
      const s = timeStateAt(at(m));
      expect(s.nightLight, `light ${m}`).toBeGreaterThanOrEqual(0);
      expect(s.nightLight, `light ${m}`).toBeLessThanOrEqual(1);
      expect(s.tempo, `tempo ${m}`).toBeGreaterThanOrEqual(0.7);
      expect(s.tempo, `tempo ${m}`).toBeLessThanOrEqual(1.05);
      expect(s.nightMix, `mix ${m}`).toBeGreaterThanOrEqual(0);
      expect(s.nightMix, `mix ${m}`).toBeLessThanOrEqual(1);
    }
  });

  it('sets transitionAt only inside ±2 minutes of 06:00, 10:00, 17:00 and 21:00', () => {
    const marks: [number, string][] = [[360, 'dawn'], [600, 'day'], [1020, 'dusk'], [1260, 'night']];
    for (const [mark, label] of marks) {
      expect(timeStateAt(at(mark - 2)).transitionAt).toBe(label);
      expect(timeStateAt(at(mark)).transitionAt).toBe(label);
      expect(timeStateAt(at(mark + 2)).transitionAt).toBe(label);
      expect(timeStateAt(at(mark - 3)).transitionAt).toBeNull();
      expect(timeStateAt(at(mark + 3)).transitionAt).toBeNull();
    }
    // 23:00 and 02:00 only change lamp/tempo, never a scene transition.
    for (const m of [1378, 1379, 1380, 1381, 1382, 118, 119, 120, 121, 122]) expect(timeStateAt(at(m)).transitionAt).toBeNull();
  });

  it('keeps fractional seconds in minuteOfDay and treats them as part of the same minute', () => {
    const s = timeStateAt(at(360, 30));
    expect(s.minuteOfDay).toBeCloseTo(360.5, 5);
    expect(s.period).toBe('dawn');
    expect(s.transitionAt).toBe('dawn');
  });

  it('nightClockOf maps the state for Pond.step, with deep night only 02:00–06:00', () => {
    expect(nightClockOf(timeStateAt(at(0)))).toEqual({ mix: 1, tempo: 0.85, deep: false });
    expect(nightClockOf(timeStateAt(at(120)))).toEqual({ mix: 1, tempo: 0.85, deep: true });
    expect(nightClockOf(timeStateAt(at(330)))).toMatchObject({ deep: true, tempo: 0.7 });
    expect(nightClockOf(timeStateAt(at(345)))).toMatchObject({ deep: true, tempo: 0.85 });
    expect(nightClockOf(timeStateAt(at(360)))).toEqual({ mix: 0, tempo: 1, deep: false });
    expect(nightClockOf(timeStateAt(at(720)))).toEqual({ mix: 0, tempo: 1, deep: false });
    expect(DAY_CLOCK).toEqual({ mix: 0, tempo: 1, deep: false });
  });

  it('is pure: repeated calls with the same Date give identical results', () => {
    const a = at(1320);
    expect(timeStateAt(a)).toEqual(timeStateAt(a));
    expect(timeStateAt(a)).not.toBe(timeStateAt(a));
  });
});
