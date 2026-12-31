import { describe, expect, it } from 'vitest';
import { Pond } from '../src/app/domain/pond';
import type { DayPeriod, NightClock } from '../src/app/domain/dayclock';
import { PHASE_TRANSITION_SECONDS, REEF_ANCHOR, REUNION_MAX_PER_DAY } from '../src/app/domain/interaction';

const DAY: NightClock = { mix: 0, tempo: 1, deep: false };

function stats(period: DayPeriod, seconds = 600): { avgY: number; reefShare: number } {
  const p = new Pond(); p.reset(); p.setPeriod(period);
  for (let i = 0; i < 60 * 45; i++) p.step(1 / 60, 'calm', DAY, false);
  let sumY = 0, n = 0, near = 0;
  const frames = Math.round(seconds * 60);
  for (let i = 0; i < frames; i++) {
    p.step(1 / 60, 'calm', DAY, false);
    for (const f of p.fish) {
      // Cruising in the water only: loft excursions above the surface are counted separately.
      if (f.lift || f.y < 61 || f.hide || f.leap) continue;
      sumY += f.y; n++;
      const reef = Math.hypot(f.x - REEF_ANCHOR.x, f.y - REEF_ANCHOR.y);
      const gate = Math.hypot(f.x - 160, f.y - 16);
      if (reef < 80 || gate < 80) near++;
    }
  }
  return { avgY: sumY / n, reefShare: near / n };
}

describe('day-period baselines', () => {
  it('dawn lifts the average cruise height by at least 8 px compared with day', () => {
    const dawn = stats('dawn');
    const day = stats('day');
    expect(day.avgY - dawn.avgY).toBeGreaterThanOrEqual(8);
  });

  it('dusk spends more time near the reef and the gate than daytime', () => {
    const dusk = stats('dusk', 300);
    const day = stats('day', 300);
    expect(dusk.reefShare).toBeGreaterThan(day.reefShare + 0.05);
  });

  it('never changes appetite, eating or evolution numbers (goals only)', () => {
    // Same deterministic start, different phase: hunger regeneration stays identical while cruising.
    const a = new Pond(); a.reset(); a.setPeriod('dusk');
    const b = new Pond(); b.reset(); b.setPeriod('day');
    for (let i = 0; i < 60 * 20; i++) { a.step(1 / 60, 'calm', DAY, false); b.step(1 / 60, 'calm', DAY, false); }
    for (let i = 0; i < a.fish.length; i++) expect(a.fish[i]!.hunger).toBeCloseTo(b.fish[i]!.hunger, 5);
  });
});

describe('phase transitions', () => {
  it('blends over 2.5 s and settles at the new baseline', () => {
    const p = new Pond(); p.reset();
    expect(p.dayPeriod()).toBe('day');
    p.beginPhaseTransition('dusk');
    expect(p.dayPeriod()).toBe('dusk');
    expect(p.phaseBlending()).toBe(0);
    for (let i = 0; i < 30; i++) p.step(1 / 60, 'calm', DAY, false);
    expect(p.phaseBlending()).toBeGreaterThan(.15);
    expect(p.phaseBlending()).toBeLessThan(.25);
    for (let i = 0; i < 60 * 3; i++) p.step(1 / 60, 'calm', DAY, false);
    expect(p.phaseBlending()).toBe(1);
    expect(PHASE_TRANSITION_SECONDS).toBe(2.5);
  });

  it('switches immediately when hidden, on setPeriod, and under reduced motion', () => {
    const p = new Pond(); p.reset();
    p.setPeriod('dawn');
    expect(p.dayPeriod()).toBe('dawn');
    expect(p.phaseBlending()).toBe(1);
    p.beginPhaseTransition('dusk');
    p.step(1 / 60, 'calm', DAY, true);
    expect(p.phaseBlending()).toBe(1);
  });
});

describe('reunion nod after a long absence', () => {
  it('greets one or two residents, prefers the koi, and stays within the daily cap', () => {
    const p = new Pond(); p.reset();
    const first = p.greetReturn();
    expect(first).toBeGreaterThanOrEqual(1);
    expect(first).toBeLessThanOrEqual(2);
    const greeted = p.fish.filter(f => f.mood === 'greet');
    expect(greeted).toHaveLength(first);
    expect(greeted.every(f => f.moodState?.reunion === true)).toBe(true);
    expect(greeted.some(f => f.kind === 'koi')).toBe(true);
    let calls = 1;
    for (let i = 0; i < 60 * 3; i++) p.step(1 / 60, 'calm', DAY, false);
    for (let round = 0; round < 6; round++) {
      const n = p.greetReturn();
      if (n > 0) calls++;
      for (let i = 0; i < 60 * 3; i++) p.step(1 / 60, 'calm', DAY, false);
    }
    expect(calls).toBeLessThanOrEqual(REUNION_MAX_PER_DAY);
    expect(REUNION_MAX_PER_DAY).toBe(4);
    expect(p.greetReturn()).toBe(0);
  });

  it('gives exactly one bubble even at night, glowing', () => {
    const p = new Pond(); p.reset();
    const night: NightClock = { mix: 1, tempo: 0.85, deep: false };
    p.step(1 / 60, 'calm', night, false);
    expect(p.greetReturn()).toBeGreaterThanOrEqual(1);
    let maxGlow = 0;
    for (let i = 0; i < 120; i++) {
      p.step(1 / 60, 'calm', night, false);
      maxGlow = Math.max(maxGlow, p.bubbles.filter(b => b.glow && b.source === 'user').length);
    }
    expect(maxGlow).toBeGreaterThanOrEqual(1);
    expect(maxGlow).toBeLessThanOrEqual(2);
  });
});
