import { describe, expect, it } from 'vitest';
import { blankSnapshot, fixed, nextMode, reading, tide } from '../src/app/domain/tide';
import { PELLET_LAND_Y, Pond, SWIM } from '../src/app/domain/pond';
import { clampResidentSelection, DEFAULT_FISH_ROSTER, DEFAULT_RESIDENT_SELECTION, DEFAULT_RESIDENT_ROSTER, MAX_MIXED_SPECIES, residentRoster, residentSelectionFromTheme, type ResidentSelection } from '../src/app/domain/model';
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
    // pellets fall to the reef and the school gets to them (surge/calm both allowed)
    for (let i = 0; i < 900; i++) pond.step(1 / 30, 'calm', false, false);
    expect(pond.pellets.filter(p => p.rest).every(p => p.y === 226)).toBe(true);
    expect(pond.pellets.length).toBeLessThan(14);
    expect(pond.fish.length).toBe(fishCount);
  });
  it('sends only a few hungry fish and lets them snatch pellets mid-water', () => {
    const p = new Pond(); p.reset(); const dt = 1 / 60;
    for (let i = 0; i < 180; i++) p.step(dt, 'calm', false, false);
    p.feed();
    const chasers = new Set<number>(); let maxChasers = 0, midAir = 0;
    let last = p.pellets.map(x => x.id);
    for (let i = 0; i < 60 * 12 && p.pellets.length; i++) {
      const before = new Map(p.pellets.map(x => [x.id, x.y]));
      p.step(dt, 'calm', false, false);
      const active = p.fish.filter(f => f.target !== 0);
      active.forEach(f => chasers.add(f.id)); maxChasers = Math.max(maxChasers, active.length);
      const ids = p.pellets.map(x => x.id);
      for (const id of last) if (!ids.includes(id) && (before.get(id) ?? PELLET_LAND_Y) < PELLET_LAND_Y - 1) midAir++;
      last = ids;
    }
    expect(p.pellets).toHaveLength(0);
    expect(maxChasers).toBeLessThanOrEqual(3);
    expect(chasers.size).toBeLessThan(p.fish.length);
    expect(midAir).toBeGreaterThanOrEqual(2);
  });
  it('finishes repeated feedings instead of leaving pellets stuck on the reef', () => {
    const p = new Pond(); p.reset(); const dt = 1 / 60;
    for (let round = 0; round < 20; round++) {
      p.feed(); expect(p.pellets.length).toBeLessThanOrEqual(14);
      for (let i = 0; i < 24; i++) p.step(dt, 'calm', false, false);
    }
    let rested = 0;
    for (let i = 0; i < 60 * 45; i++) { p.step(dt, 'calm', false, false); rested = Math.max(rested, p.pellets.length); }
    expect(rested).toBeLessThanOrEqual(14);
    expect(p.pellets).toHaveLength(0);
  });
  it('clamps a huge simulation step to the reef swim field', () => { const p = new Pond(); p.reset(); p.step(10, 'surge', false, false); for (const f of p.fish) { expect(f.x).toBeGreaterThanOrEqual(SWIM.xMin); expect(f.x).toBeLessThanOrEqual(SWIM.xMax); expect(f.y).toBeGreaterThanOrEqual(SWIM.yMin); expect(f.y).toBeLessThanOrEqual(SWIM.yMax); } });
  it('stays inside the pixel swim field for burst inputs and ignores duplicate taps', () => {
    const pond = new Pond(); pond.reset(); pond.tap(160, 140); pond.tap(160.4, 140.4);
    for (let i = 0; i < 700; i++) { pond.step(.7, 'surge', false, false); for (const fish of pond.fish) { expect(Number.isFinite(fish.x + fish.y)).toBe(true); expect(fish.x).toBeGreaterThanOrEqual(SWIM.xMin); expect(fish.x).toBeLessThanOrEqual(SWIM.xMax); expect(fish.y).toBeGreaterThanOrEqual(SWIM.yMin); expect(fish.y).toBeLessThanOrEqual(SWIM.yMax); } }
    pond.step(.016, 'calm', true, true);
    expect(pond.fish.every(fish => fish.stage === 'asleep')).toBe(true);
    expect(pond.focusNearest(160, 140).name).toBeTruthy();
  });
  it('clear water starts with no pellets and a fresh school: nine fish plus the guardian dragon', () => { const p = new Pond(); p.reset(); expect(p.pellets).toHaveLength(0); expect(p.fish).toHaveLength(10); expect(new Set(p.fish.map(f => f.kind)).size).toBe(6); expect(p.fish.filter(f => f.kind === 'dragon')).toHaveLength(1); expect(p.bubbles).toHaveLength(0); expect(p.sparks).toHaveLength(0); });
  it('swims in smooth arcs with burst-and-coast pacing and personal space', () => {
    const p = new Pond(); p.reset(); const dt = 1 / 60;
    const prevAngle = p.fish.map(f => f.angle); const prevDir = p.fish.map(f => f.dir);
    const speeds = p.fish.map(() => [] as number[]); const flips = p.fish.map(() => 0);
    let maxStep = 0, minSep = Infinity;
    for (let i = 0; i < 3600; i++) {
      p.step(dt, 'calm', false, false);
      p.fish.forEach((f, k) => {
        let da = f.angle - prevAngle[k]!; while (da > Math.PI) da -= Math.PI * 2; while (da < -Math.PI) da += Math.PI * 2;
        maxStep = Math.max(maxStep, Math.abs(da)); prevAngle[k] = f.angle;
        speeds[k]!.push(f.speed);
        if (f.dir !== prevDir[k]) { flips[k]!++; prevDir[k] = f.dir; }
      });
      for (let a = 0; a < p.fish.length; a++) for (let b = a + 1; b < p.fish.length; b++) minSep = Math.min(minSep, Math.hypot(p.fish[a]!.x - p.fish[b]!.x, p.fish[a]!.y - p.fish[b]!.y));
    }
    // calm turn rate is ~2.4 rad/s: no per-frame heading snap (old code flipped facing instantly)
    expect(maxStep).toBeLessThan(.045);
    for (const s of speeds) { expect(Math.max(...s) / Math.min(...s)).toBeGreaterThan(1.6); expect(Math.max(...s)).toBeLessThan(45); expect(Math.min(...s)).toBeGreaterThan(10); }
    for (const n of flips) expect(n).toBeLessThanOrEqual(26);
    expect(minSep).toBeGreaterThan(18);
  });
  it('holds the neutral glide frame between beats and swims fast to food', () => {
    const p = new Pond(); p.reset(); const dt = 1 / 60;
    let glide = 0, beats = 0;
    for (let i = 0; i < 600; i++) p.step(dt, 'calm', false, false); // let the first heading settle
    for (let i = 0; i < 900; i++) { p.step(dt, 'calm', false, false); for (const f of p.fish) { if (f.intensity < .16) glide++; else beats++; } }
    expect(glide / (glide + beats)).toBeGreaterThan(.35);
    expect(beats / (glide + beats)).toBeGreaterThan(.35);
    p.feed(); let fastest = 0;
    for (let i = 0; i < 600 && p.pellets.length; i++) { p.step(dt, 'calm', false, false); fastest = Math.max(fastest, ...p.fish.map(f => f.speed)); }
    expect(fastest).toBeGreaterThan(32);
    expect(p.pellets.length).toBeLessThan(4);
  });
  it('settles near the reef and slows down after bedtime', () => {
    const p = new Pond(); p.reset();
    for (let i = 0; i < 1500; i++) p.step(1 / 60, 'calm', true, false);
    expect(p.fish.every(f => f.stage === 'asleep')).toBe(true);
    expect(p.fish.every(f => f.y > 165 && f.speed < 16)).toBe(true);
  });
  it('swaps residents through single, single-species and mixed selections with the guardian dragon as an optional species', () => {
    const p = new Pond(); p.reset();
    // Default: the nine-fish school plus guardian dragon 阿曜.
    expect(p.fish).toHaveLength(10);
    expect(p.fish.filter(f => f.kind === 'dragon')).toHaveLength(1);
    // Leaving the dragon out builds a pure school.
    p.setResidents({ mode: 'school', species: ['turtle-green', 'turtle-amber'] });
    expect(p.fish.filter(f => f.kind === 'turtle-green')).toHaveLength(3);
    expect(p.fish.filter(f => f.kind === 'turtle-amber')).toHaveLength(3);
    expect(p.fish.filter(f => f.kind === 'dragon')).toHaveLength(0);
    expect(p.fish).toHaveLength(6);
    p.setResidents({ mode: 'single', species: ['tangblue'] });
    expect(p.fish).toHaveLength(1);
    expect(p.fish.filter(f => f.kind === 'tangblue')).toHaveLength(1);
    expect(p.fish.filter(f => f.kind === 'dragon')).toHaveLength(0);
    p.setResidents({ mode: 'school', species: ['clown'] });
    expect(p.fish.filter(f => f.kind === 'clown')).toHaveLength(6);
    expect(p.fish.filter(f => f.kind === 'dragon')).toHaveLength(0);
    expect(p.fish).toHaveLength(6);
    p.setResidents({ mode: 'school', species: ['tangblue', 'puffer'] });
    expect(p.fish.filter(f => f.kind === 'tangblue')).toHaveLength(5);
    expect(p.fish.filter(f => f.kind === 'puffer')).toHaveLength(4);
    expect(p.fish.filter(f => f.kind === 'dragon')).toHaveLength(0);
    expect(p.residents().roster).toEqual([...Array<string>(5).fill('tangblue'), ...Array<string>(4).fill('puffer')]);
    // Dragon alone: single mode and a school selection with only the dragon each yield one 阿曜.
    p.setResidents({ mode: 'single', species: ['dragon'] });
    expect(p.fish).toHaveLength(1);
    expect(p.fish[0]!.kind).toBe('dragon');
    expect(p.residents().roster).toEqual(['dragon']);
    p.setResidents({ mode: 'school', species: ['dragon'] });
    expect(p.fish).toHaveLength(1);
    expect(p.fish[0]!.kind).toBe('dragon');
    // Adding the dragon to a school appends one 阿曜 after the school.
    p.setResidents({ mode: 'school', species: ['turtle-green', 'turtle-amber', 'dragon'] });
    expect(p.fish.filter(f => f.kind === 'dragon')).toHaveLength(1);
    expect(p.fish.filter(f => f.kind === 'turtle-green')).toHaveLength(3);
    expect(p.fish.filter(f => f.kind === 'turtle-amber')).toHaveLength(3);
    expect(p.fish).toHaveLength(7);
    expect(p.residents().roster).toEqual(['turtle-green', 'turtle-green', 'turtle-green', 'turtle-amber', 'turtle-amber', 'turtle-amber', 'dragon']);
    // Every kind of selection swims inside the pixel field and still eats / startles.
    const selections: ResidentSelection[] = [
      { mode: 'single', species: ['clown'] },
      { mode: 'single', species: ['dragon'] },
      { mode: 'school', species: ['clown'] },
      { mode: 'school', species: ['dragon'] },
      { mode: 'school', species: ['clown', 'puffer'] },
      { mode: 'school', species: ['clown', 'puffer', 'dragon'] },
      DEFAULT_RESIDENT_SELECTION,
      { mode: 'school', species: ['turtle-green', 'turtle-amber'] },
      { mode: 'school', species: ['turtle-green', 'turtle-amber', 'dragon'] },
      { mode: 'school', species: ['octo-coral', 'octo-violet', 'octo-jade'] },
      { mode: 'school', species: ['swimmer-blue', 'swimmer-sun', 'swimmer-rose'] },
    ];
    for (const selection of selections) {
      p.setResidents(selection);
      expect(p.fish.filter(f => f.kind === 'dragon')).toHaveLength(selection.species.includes('dragon') ? 1 : 0);
      p.tap(160, 140); p.feed();
      for (let i = 0; i < 600; i++) {
        p.step(1 / 60, 'calm', false, false);
        for (const f of p.fish) {
          expect(Number.isFinite(f.x + f.y + f.angle + f.speed)).toBe(true);
          expect(f.x).toBeGreaterThanOrEqual(SWIM.xMin); expect(f.x).toBeLessThanOrEqual(SWIM.xMax);
          expect(f.y).toBeGreaterThanOrEqual(SWIM.yMin); expect(f.y).toBeLessThanOrEqual(SWIM.yMax);
        }
      }
      expect(p.pellets.length).toBeLessThan(4);
    }
  });
  it('leaves golden dragon sparks only while the guardian dragon is in the tank', () => {
    const p = new Pond(); p.reset();
    for (let i = 0; i < 240; i++) p.step(1 / 60, 'calm', false, false);
    expect(p.sparks.length).toBeGreaterThan(0);
    expect(p.fish.some(f => f.kind === 'dragon')).toBe(true);
    p.setResidents({ mode: 'single', species: ['clown'] });
    expect(p.sparks).toHaveLength(0);
    expect(p.fish.some(f => f.kind === 'dragon')).toBe(false);
    for (let i = 0; i < 300; i++) p.step(1 / 60, 'calm', false, false);
    expect(p.sparks).toHaveLength(0);
    p.setResidents({ mode: 'single', species: ['dragon'] });
    expect(p.sparks).toHaveLength(0);
    for (let i = 0; i < 300; i++) p.step(1 / 60, 'calm', false, false);
    expect(p.sparks.length).toBeGreaterThan(0);
  });
  it('normalises resident selections and expands rosters for single, single-species and mixed schools', () => {
    expect(clampResidentSelection(undefined)).toEqual(DEFAULT_RESIDENT_SELECTION);
    expect(clampResidentSelection({ mode: 'single', species: ['puffer', 'clown'] })).toEqual({ mode: 'single', species: ['puffer'] });
    expect(clampResidentSelection({ mode: 'single', species: ['dragon', 'clown'] })).toEqual({ mode: 'single', species: ['dragon'] });
    expect(clampResidentSelection({ mode: 'school', species: ['clown', 'dragon', 'clown', 'puffer'] })).toEqual({ mode: 'school', species: ['clown', 'dragon', 'puffer'] });
    expect(clampResidentSelection({ mode: 'school', species: [] })).toEqual(DEFAULT_RESIDENT_SELECTION);
    expect(clampResidentSelection({ mode: 'school', species: ['clown', 'tangblue', 'tangyellow', 'puffer', 'angel', 'dragon', 'turtle-green', 'turtle-amber'] }).species).toHaveLength(MAX_MIXED_SPECIES);
    expect(clampResidentSelection({ mode: 'school', species: ['dragon', 'clown', 'tangblue', 'tangyellow', 'puffer', 'angel', 'turtle-green'] }).species).toEqual(['dragon', 'clown', 'tangblue', 'tangyellow', 'puffer', 'angel']);
    expect(DEFAULT_RESIDENT_ROSTER).toEqual([...DEFAULT_FISH_ROSTER, 'dragon']);
    expect(residentRoster(DEFAULT_RESIDENT_SELECTION)).toEqual([...DEFAULT_RESIDENT_ROSTER]);
    expect(residentRoster({ mode: 'single', species: ['angel'] })).toEqual(['angel']);
    expect(residentRoster({ mode: 'single', species: ['dragon'] })).toEqual(['dragon']);
    expect(residentRoster({ mode: 'school', species: ['angel'] })).toHaveLength(6);
    expect(residentRoster({ mode: 'school', species: ['angel'] }).every(kind => kind === 'angel')).toBe(true);
    expect(residentRoster({ mode: 'school', species: ['dragon'] })).toEqual(['dragon']);
    const mixed = residentRoster({ mode: 'school', species: ['puffer', 'swimmer-rose'] });
    expect(mixed).toHaveLength(9);
    expect(new Set(mixed)).toEqual(new Set(['puffer', 'swimmer-rose']));
    const dragonMixed = residentRoster({ mode: 'school', species: ['puffer', 'swimmer-rose', 'dragon'] });
    expect(dragonMixed).toHaveLength(10);
    expect(dragonMixed.filter(kind => kind === 'dragon')).toHaveLength(1);
    expect(new Set(dragonMixed.filter(kind => kind !== 'dragon'))).toEqual(new Set(['puffer', 'swimmer-rose']));
    expect(residentRoster({ mode: 'school', species: ['turtle-green', 'turtle-amber'] })).toEqual(['turtle-green', 'turtle-green', 'turtle-green', 'turtle-amber', 'turtle-amber', 'turtle-amber']);
    expect(residentRoster({ mode: 'school', species: ['turtle-green', 'turtle-amber', 'dragon'] })).toEqual(['turtle-green', 'turtle-green', 'turtle-green', 'turtle-amber', 'turtle-amber', 'turtle-amber', 'dragon']);
    expect(residentSelectionFromTheme('turtle')).toEqual({ mode: 'school', species: ['turtle-green', 'turtle-amber', 'dragon'] });
    expect(residentSelectionFromTheme('turtle', false)).toEqual({ mode: 'school', species: ['turtle-green', 'turtle-amber'] });
    expect(residentSelectionFromTheme('dragon')).toEqual(DEFAULT_RESIDENT_SELECTION);
  });
});

describe('Dock clearance and layers', () => {
  it('clears the visible Dock without moving when it is on the side', () => {
    const dock = { x: 0, y: 722, width: 1512, height: 60 };
    const tank = { x: 812, y: 416, width: 640, height: 560 };
    expect(clearDockPosition(tank, dock)).toEqual({ ...tank, y: 154 });
    expect(clearDockPosition({ ...tank, y: 114 }, dock)).toBeNull();
    expect(clearDockPosition(tank, { x: 0, y: 0, width: 1512, height: 982 })).toEqual({ ...tank, x: 0 });
  });
  it('distinguishes the Dock layer and does not claim support for unknown state', () => {
    expect(layerControl(true, false)).toMatchObject({ pressed: true, action: 'normal' });
    expect(layerControl(false, true)).toMatchObject({ pressed: true, action: 'normal' });
    expect(layerControl(false, false)).toMatchObject({ pressed: false, action: 'float' });
  });
});

import { clipTime, describeRelief, formatBytes, percentText, sparklinePath } from '../src/app/domain/status';
describe('system status and clipboard presentation', () => {
  it('formats bytes and unknown readings without inventing zeros', () => {
    expect(formatBytes(0)).toBe('0 B');
    expect(formatBytes(1536)).toBe('1.5 KB');
    expect(formatBytes(5 * 1024 ** 3)).toBe('5.0 GB');
    expect(formatBytes(null)).toBe('—');
    expect(formatBytes(-4)).toBe('—');
    expect(percentText(null)).toBe('—');
    expect(percentText(Number.NaN)).toBe('—');
    expect(percentText(0)).toBe('0%');
    expect(percentText(132)).toBe('100%');
  });
  it('breaks the sparkline on missing samples and draws nothing with fewer than two points', () => {
    expect(sparklinePath([])).toBe('');
    expect(sparklinePath([40])).toBe('');
    expect(sparklinePath([50, null])).toBe('');
    const path = sparklinePath([0, 100, null, 50, 25], 400, 104);
    expect(path.match(/M/g)).toHaveLength(2);
    expect(path).toBe('M0.0 102.0 L100.0 2.0 M300.0 52.0 L400.0 77.0');
  });
  it('describes only what memory relief measured', () => {
    const base = { beforeAvailableBytes: 10, afterAvailableBytes: 30, releasedBytes: 20, processReleasedBytes: 5 };
    expect(describeRelief({ ...base, purge: 'completed' })).toContain('系统缓存整理完成');
    expect(describeRelief({ ...base, purge: 'permission-denied' })).toContain('需要管理员权限');
    expect(describeRelief({ ...base, purge: 'permission-denied' })).toContain('本应用释放 5 B');
    expect(describeRelief({ ...base, releasedBytes: 0, processReleasedBytes: 0, purge: 'unavailable' })).toBe('当前平台不支持系统级整理；实测可用内存没有明显增加。');
    expect(describeRelief({ ...base, releasedBytes: null, purge: 'timed-out' })).not.toContain('实测');
  });
  it('keeps unreadable timestamps unknown', () => {
    expect(clipTime('not-a-date')).toBe('—');
    expect(clipTime('2026-12-21T11:42:00Z')).toMatch(/^\d{2}:\d{2}$/);
  });
});
