import { describe, expect, it } from 'vitest';
import { Pond, type PointerPresence } from '../src/app/domain/pond';
import type { NightClock } from '../src/app/domain/dayclock';
import { gainRapportState, RAPPORT } from '../src/app/domain/interaction';

const DAY: NightClock = { mix: 0, tempo: 1, deep: false };
const pointer = (x: number, y: number, state: PointerPresence['state'] = 'rest', speed = 0): PointerPresence =>
  ({ x, y, state, speed, inside: true, holdSeconds: 0, movedLx: 0 });

describe('rapport: local tank closeness value', () => {
  it('adds one point per kind per local day, caps at +3 a day and never drops', () => {
    let state = { value: 10, day: '2026-12-31', mask: 0 };
    for (const flag of [1, 2, 4] as const) {
      const next = gainRapportState(state, flag, '2026-12-31');
      expect(next.changed).toBe(true);
      expect(next.value).toBe(state.value + 1);
      state = { value: next.value, day: next.day, mask: next.mask };
    }
    expect(state.value).toBe(13);
    expect(state.mask).toBe(7);
    // Repeating the same kind on the same day changes nothing.
    for (const flag of [1, 2, 4] as const) {
      const again = gainRapportState(state, flag, '2026-12-31');
      expect(again).toMatchObject({ value: 13, mask: 7, changed: false });
    }
    // A new day resets only the daily mask; the value carries over.
    const nextDay = gainRapportState(state, 1, '2027-01-01');
    expect(nextDay).toMatchObject({ value: 14, day: '2027-01-01', mask: 1, changed: true });
    // Never exceeds the cap.
    const capped = gainRapportState({ value: RAPPORT.max, day: '2026-12-31', mask: 0 }, 1, '2026-12-31');
    expect(capped.value).toBe(100);
    expect(capped.changed).toBe(false);
    // Corrupt input heals to something safe.
    expect(gainRapportState({ value: Number.NaN, day: '', mask: 0 }, 2, '2026-12-31').value).toBe(1);
  });

  it('familiar tanks let one more bold fish join the curious group', () => {
    const maxCurious = (rapport: number): number => {
      const p = new Pond(); p.reset(); p.setRapport(rapport);
      p.setPointer(pointer(160, 120));
      let max = 0;
      for (let i = 0; i < 60 * 10; i++) { p.step(1 / 60, 'calm', DAY, false); max = Math.max(max, p.fish.filter(f => f.mood === 'curious').length); }
      return max;
    };
    const stranger = maxCurious(0);
    const familiar = maxCurious(30);
    expect(stranger).toBeLessThanOrEqual(3);
    expect(familiar).toBeGreaterThan(stranger);
    expect(familiar).toBeLessThanOrEqual(4);
  });

  it('familiar tanks notice a still pointer and send a fish to look after the first curiosity fades', () => {
    const lateStarter = (rapport: number): number => {
      const p = new Pond(); p.reset(); p.setRapport(rapport);
      p.setPointer(pointer(160, 120));
      let latest = 0, prev = new Set<number>();
      for (let i = 0; i < 60 * 30; i++) {
        p.step(1 / 60, 'calm', DAY, false);
        const now = new Set(p.fish.filter(f => f.mood === 'curious').map(f => f.id));
        for (const id of now) if (!prev.has(id)) latest = Math.max(latest, (i + 1) / 60);
        prev = now;
      }
      return latest;
    };
    // Strangers stop recruiting by 20 s; familiar tanks keep sending one fish to look every so often.
    expect(lateStarter(0)).toBeLessThanOrEqual(20.5);
    expect(lateStarter(30)).toBeGreaterThan(20.5);
  });

  it('regulars cool down from a greeting twice as fast', () => {
    const stranger = new Pond(); stranger.reset();
    const a = stranger.fish[1]!;
    expect(stranger.greet(a.id)).toBe('greeted');
    for (let i = 0; i < 60 * 3.2; i++) stranger.step(1 / 60, 'calm', DAY, false);
    expect(stranger.greet(a.id)).toBe('spacing');

    const regular = new Pond(); regular.reset(); regular.setRapport(45);
    const b = regular.fish[1]!;
    expect(regular.greet(b.id)).toBe('greeted');
    for (let i = 0; i < 60 * 3.2; i++) regular.step(1 / 60, 'calm', DAY, false);
    expect(regular.greet(b.id)).toBe('greeted');
  });

  it('regulars and old friends always get a reunion answer, even when everyone was busy looking', () => {
    const busy = (rapport: number): number => {
      const p = new Pond(); p.reset(); p.setRapport(rapport);
      for (const f of p.fish) {
        f.mood = 'curious';
        f.moodState = { kind: 'curious', phase: 'perch', t: 0, until: 99, side: 1, emitted: true, ox: 1, oy: 0, dist: 20 };
      }
      return p.greetReturn();
    };
    expect(busy(0)).toBe(0);
    expect(busy(30)).toBe(0); // familiar still waits for a free fish
    expect(busy(45)).toBeGreaterThanOrEqual(1);
    expect(busy(80)).toBeGreaterThanOrEqual(1);
  });

  it('old friends escort a steady sweep as a loose team of up to three', () => {
    const maxEscorts = (rapport: number): number => {
      const p = new Pond(); p.reset(); p.setRapport(rapport);
      let max = 0;
      for (let i = 0; i < 90; i++) {
        const x = 100 + i * 1.8;
        p.setPointer(pointer(x, 120, 'escort', 108));
        p.step(1 / 60, 'calm', DAY, false);
        max = Math.max(max, p.fish.filter(f => f.mood === 'escort').length);
      }
      return max;
    };
    expect(maxEscorts(0)).toBeLessThanOrEqual(1);
    expect(maxEscorts(80)).toBeGreaterThanOrEqual(2);
    expect(maxEscorts(80)).toBeLessThanOrEqual(3);
  });
});
