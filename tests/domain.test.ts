import { describe, expect, it } from 'vitest';
import { blankSnapshot, fixed, nextMode, reading, tide } from '../src/app/domain/tide';
import { Pond } from '../src/app/domain/pond';
import { clearDockPosition, layerControl } from '../src/app/domain/ponder';

function sample(changes: Partial<ReturnType<typeof blankSnapshot>> = {}) { return { ...blankSnapshot(), cpuPercent: 20, memoryPercent: 40, ...changes }; }
describe('tide mapping', () => {
  it('distinguishes no reading from zero pressure', () => {
    expect(reading(sample({ cpuPercent: null }), 'cpu')).toBeNull();
    expect(reading(sample({ cpuPercent: 0 }), 'cpu')).toBe(0);
    expect(tide(sample({ cpuPercent: null, errors: ['cpu'] }))).toMatchObject({ stress: 'calm', cpu: 0 });
  });
  it.each([[65, 74, 'busy'], [20, 75, 'busy'], [85, 20, 'surge'], [20, 90, 'surge'], [64.99, 74.99, 'calm']])('maps %d CPU, %d memory to %s', (cpu, memory, stress) => {
    expect(tide(sample({ cpuPercent: cpu, memoryPercent: memory })).stress).toBe(stress);
  });
  it('clamps numeric noise and ignores NaN and infinity', () => {
    expect(reading(sample({ cpuPercent: Number.NaN }), 'cpu')).toBeNull();
    expect(reading(sample({ cpuPercent: Infinity }), 'cpu')).toBeNull();
    expect(reading(sample({ cpuPercent: -12, diskFreePercent: 132 }), 'cpu')).toBe(0);
    expect(reading(sample({ diskFreePercent: 132 }), 'disk')).toBe(100);
  });
  it('formats bytes and preserves unknown size', () => {
    expect(fixed(12)).toBe('12 B');
    expect(fixed(2048)).toBe('2.0 KB');
    expect(fixed(-1)).toBe('—');
    expect(nextMode(nextMode('float'))).toBe('float');
  });
});
describe('pond deterministic model', () => {
  it('feeds within a fixed cap and fish eat without exceeding static school', () => {
    const pond = new Pond(); pond.reset(); const fishCount = pond.fish.length;
    for (let i = 0; i < 20; i++) pond.feed();
    expect(pond.pellets.length).toBeLessThanOrEqual(14);
    for (let i = 0; i < 400; i++) pond.step(1 / 30, 'busy', false, false);
    expect(pond.pellets.length).toBeLessThan(14);
    expect(pond.fish.length).toBe(fishCount);
  });
  it('returns to the inner radius after a large simulation step', () => { const p = new Pond(); p.reset(); p.step(10, 'surge', false, false); expect(Math.max(...p.fish.map(f => Math.abs(f.x - .5)))).toBeLessThan(.45); });
  it('stays within the bowl for burst inputs and ignores pointer impulse to zero distance', () => {
    const pond = new Pond(); pond.reset(); pond.tap(.5, .5); pond.tap(.501, .501);
    for (let i = 0; i < 700; i++) { pond.step(.7, 'surge', false, false); for (const fish of pond.fish) { expect(Number.isFinite(fish.x + fish.y)).toBe(true); expect(fish.x).toBeGreaterThan(.20); expect(fish.x).toBeLessThan(.80); expect(fish.y).toBeGreaterThanOrEqual(.27); expect(fish.y).toBeLessThanOrEqual(.733); } }
    pond.step(.016, 'calm', true, true);
    expect(pond.fish.every(fish => fish.stage === 'asleep')).toBe(true);
    expect(pond.focusNearest(.49,.5).name).toBeTruthy();
  });
  it('clear water starts with no pellets', () => { const p = new Pond(); p.reset(); expect(p.pellets).toHaveLength(0); expect(p.fish).toHaveLength(9); });
});

describe('Dock clearance and layers', () => {
  it('clears the visible Dock without moving when it is on the side', () => {
    const dock = { x: 0, y: 722, width: 1512, height: 60 };
    const tank = { x: 812, y: 416, width: 646, height: 553 };
    expect(clearDockPosition(tank, dock)).toEqual({ ...tank, y: 161 });
    expect(clearDockPosition({ ...tank, y: 114 }, dock)).toBeNull();
    expect(clearDockPosition(tank, { x: 0, y: 0, width: 1512, height: 982 })).toEqual({ ...tank, x: 0 });
  });
  it('distinguishes the Dock layer and does not claim support for unknown state', () => {
    expect(layerControl(true, false)).toMatchObject({ pressed: true, action: 'normal' });
    expect(layerControl(false, true)).toMatchObject({ pressed: true, action: 'normal' });
    expect(layerControl(false, false)).toMatchObject({ pressed: false, action: 'float' });
  });
});
