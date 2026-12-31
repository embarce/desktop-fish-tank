import { describe, expect, it } from 'vitest';
import { blankSnapshot, fixed, nextMode, reading, tide, viewScale } from '../src/app/domain/tide';
import { creatureFrame, LIFT_TOP_Y, PELLET_LAND_Y, Pond, SWIM } from '../src/app/domain/pond';
import { clampResidentSelection, DEFAULT_FISH_ROSTER, DEFAULT_RESIDENT_SELECTION, DEFAULT_RESIDENT_ROSTER, MAX_MIXED_SPECIES, residentRoster, residentSelectionFromTheme, RESIDENT_SPECIES, SPECIES_GROUPS, type ResidentSelection } from '../src/app/domain/model';
import { clamPixForOpen, creatureDesign, creaturePix } from '../src/app/theme/art';
import { clearDockPosition, layerControl } from '../src/app/domain/ponder';
import { PILLARS, SPOTS, SPOT_BY_ID } from '../src/app/domain/scenery';
import { BLESSINGS, koiCountdownText, koiQualified, koiStage, koiYoungText, pickBlessing } from '../src/app/domain/ascension';
import { formatClock, formatDuration, localDay, rollCompanionDay, tickCompanion } from '../src/app/domain/companion';
import { creatureClimate, createHabitatState, evolveHabitat, HardwareQuoteDirector, habitatStatus, pickHardwareQuote, type HabitatState, type HabitatTransition } from '../src/app/domain/habitat';
import type { Snapshot } from '../src/app/domain/model';
import type { NightClock } from '../src/app/domain/dayclock';

/** Day clock used by most motion tests (no night tint, full tempo). */
const DAY: NightClock = { mix: 0, tempo: 1, deep: false };
const NIGHT: NightClock = { mix: 1, tempo: 0.85, deep: false };
const DEEP: NightClock = { mix: 1, tempo: 0.7, deep: true };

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
    expect(viewScale('float', 0.5, 1)).toBe(0.5);
    expect(viewScale('float', 1, 0.5)).toBe(1);
    expect(viewScale('shelved', 0.75, 0.75)).toBe(0.75);
  });
});
describe('pond deterministic model', () => {
  it('feeds within a fixed cap and fish eat without exceeding static school', () => {
    const pond = new Pond(); pond.reset(); const fishCount = pond.fish.length;
    for (let i = 0; i < 20; i++) pond.feed();
    expect(pond.pellets.length).toBeLessThanOrEqual(14);
    // pellets fall to the reef and the school gets to them (surge/calm both allowed)
    for (let i = 0; i < 900; i++) pond.step(1 / 30, 'calm', DAY, false);
    expect(pond.pellets.filter(p => p.rest).every(p => p.y === 226)).toBe(true);
    expect(pond.pellets.length).toBeLessThan(14);
    expect(pond.fish.length).toBe(fishCount);
  });
  it('sends only a few hungry fish and lets them snatch pellets mid-water', () => {
    const p = new Pond(); p.reset(); const dt = 1 / 60;
    for (let i = 0; i < 180; i++) p.step(dt, 'calm', DAY, false);
    p.feed();
    const chasers = new Set<number>(); let maxChasers = 0, midAir = 0;
    let last = p.pellets.map(x => x.id);
    for (let i = 0; i < 60 * 12 && p.pellets.length; i++) {
      const before = new Map(p.pellets.map(x => [x.id, x.y]));
      p.step(dt, 'calm', DAY, false);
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
      for (let i = 0; i < 24; i++) p.step(dt, 'calm', DAY, false);
    }
    let rested = 0;
    for (let i = 0; i < 60 * 45; i++) { p.step(dt, 'calm', DAY, false); rested = Math.max(rested, p.pellets.length); }
    expect(rested).toBeLessThanOrEqual(14);
    expect(p.pellets).toHaveLength(0);
  });
  it('clamps a huge simulation step to the reef swim field', () => { const p = new Pond(); p.reset(); p.step(10, 'surge', DAY, false); for (const f of p.fish) { expect(f.x).toBeGreaterThanOrEqual(SWIM.xMin); expect(f.x).toBeLessThanOrEqual(SWIM.xMax); expect(f.y).toBeGreaterThanOrEqual(SWIM.yMin); expect(f.y).toBeLessThanOrEqual(SWIM.yMax); } });
  it('stays inside the pixel swim field for burst inputs and ignores duplicate taps', () => {
    const pond = new Pond(); pond.reset(); pond.tap(160, 140); pond.tap(160.4, 140.4);
    for (let i = 0; i < 700; i++) { pond.step(.7, 'surge', DAY, false); for (const fish of pond.fish) { expect(Number.isFinite(fish.x + fish.y)).toBe(true); expect(fish.x).toBeGreaterThanOrEqual(SWIM.xMin); expect(fish.x).toBeLessThanOrEqual(SWIM.xMax); expect(fish.y).toBeGreaterThanOrEqual(LIFT_TOP_Y); expect(fish.y).toBeLessThanOrEqual(SWIM.yMax); } }
    pond.step(.016, 'calm', DAY, true);
    expect(pond.fish.every(fish => fish.stage === 'calm' || fish.stage === 'busy' || fish.stage === 'surge')).toBe(true);
    expect(pond.focusNearest(160, 140).name).toBeTruthy();
  });
  it('clear water starts with no pellets and a fresh school: six fish plus the dragon-seed koi, no dragon yet', () => { const p = new Pond(); p.reset(); expect(p.pellets).toHaveLength(0); expect(p.fish).toHaveLength(7); expect(new Set(p.fish.map(f => f.kind)).size).toBe(6); expect(p.fish.filter(f => f.kind === 'koi')).toHaveLength(1); expect(p.fish.filter(f => f.kind === 'dragon')).toHaveLength(0); expect(p.bubbles).toHaveLength(0); expect(p.sparks).toHaveLength(0); });
  it('swims in smooth arcs with burst-and-coast pacing and personal space', () => {
    const p = new Pond(); p.reset(); const dt = 1 / 60;
    const prevAngle = p.fish.map(f => f.angle); const prevDir = p.fish.map(f => f.dir);
    const speeds = p.fish.map(() => [] as number[]); const flips = p.fish.map(() => 0);
    const maxSteps = p.fish.map(() => 0); let minSep = Infinity;
    for (let i = 0; i < 3600; i++) {
      p.step(dt, 'calm', DAY, false);
      p.fish.forEach((f, k) => {
        let da = f.angle - prevAngle[k]!; while (da > Math.PI) da -= Math.PI * 2; while (da < -Math.PI) da += Math.PI * 2;
        maxSteps[k] = Math.max(maxSteps[k]!, Math.abs(da)); prevAngle[k] = f.angle;
        speeds[k]!.push(f.speed);
        if (f.dir !== prevDir[k]) { flips[k]!++; prevDir[k] = f.dir; }
      });
      for (let a = 0; a < p.fish.length; a++) for (let b = a + 1; b < p.fish.length; b++) minSep = Math.min(minSep, Math.hypot(p.fish[a]!.x - p.fish[b]!.x, p.fish[a]!.y - p.fish[b]!.y));
    }
    p.fish.forEach((f, k) => {
      // calm turn rate is ~2.4 rad/s: no per-frame heading snap (old code flipped facing instantly).
      // The dragon rounds a pillar on a much tighter helix, so it may turn faster — but still smoothly.
      expect(maxSteps[k]!, f.kind).toBeLessThan(f.kind === 'dragon' ? .12 : .045);
      expect(flips[k]!, f.kind).toBeLessThanOrEqual(f.kind === 'dragon' ? 40 : 26);
      const s = speeds[k]!;
      expect(Math.max(...s) / Math.min(...s)).toBeGreaterThan(1.6);
      expect(Math.max(...s)).toBeLessThan(45);
      // Nobody stalls mid-water; the dragon alone may slow to a crawl, because it perches coiled around a pillar.
      expect(Math.min(...s), f.kind).toBeGreaterThan(f.kind === 'dragon' ? 1 : 10);
    });
    expect(minSep).toBeGreaterThan(18);
  });
  it('holds the neutral glide frame between beats and swims fast to food', () => {
    const p = new Pond(); p.reset(); const dt = 1 / 60;
    let glide = 0, beats = 0;
    for (let i = 0; i < 600; i++) p.step(dt, 'calm', DAY, false); // let the first heading settle
    for (let i = 0; i < 900; i++) { p.step(dt, 'calm', DAY, false); for (const f of p.fish) { if (f.intensity < .16) glide++; else beats++; } }
    expect(glide / (glide + beats)).toBeGreaterThan(.35);
    expect(beats / (glide + beats)).toBeGreaterThan(.35);
    p.feed(); let fastest = 0;
    for (let i = 0; i < 600 && p.pellets.length; i++) { p.step(dt, 'calm', DAY, false); fastest = Math.max(fastest, ...p.fish.map(f => f.speed)); }
    expect(fastest).toBeGreaterThan(32);
    expect(p.pellets.length).toBeLessThan(4);
  });
  it('keeps cruising through deep night with no asleep stage', () => {
    const p = new Pond(); p.reset();
    for (let i = 0; i < 1500; i++) p.step(1 / 60, 'calm', DEEP, false);
    expect(p.fish.every(f => f.stage === 'calm')).toBe(true);
    expect(p.fish.every(f => Number.isFinite(f.x + f.y) && f.speed > 0)).toBe(true);
  });
  it('swaps residents through single, single-species and mixed selections with the guardian dragon as an optional species', () => {
    const p = new Pond({ mode: 'school', species: ['clown', 'tangblue', 'tangyellow', 'puffer', 'angel', 'dragon'] }, true); p.reset();
    // The six-fish school plus the unlocked guardian dragon 阿曜.
    expect(p.fish).toHaveLength(7);
    expect(p.fish.filter(f => f.kind === 'dragon')).toHaveLength(1);
    // Leaving the dragon out builds a pure school.
    p.setResidents({ mode: 'school', species: ['turtle-green', 'turtle-amber'] });
    expect(p.fish.filter(f => f.kind === 'turtle-green')).toHaveLength(2);
    expect(p.fish.filter(f => f.kind === 'turtle-amber')).toHaveLength(2);
    expect(p.fish.filter(f => f.kind === 'dragon')).toHaveLength(0);
    expect(p.fish).toHaveLength(4);
    p.setResidents({ mode: 'single', species: ['tangblue'] });
    expect(p.fish).toHaveLength(1);
    expect(p.fish.filter(f => f.kind === 'tangblue')).toHaveLength(1);
    expect(p.fish.filter(f => f.kind === 'dragon')).toHaveLength(0);
    p.setResidents({ mode: 'school', species: ['clown'] });
    expect(p.fish.filter(f => f.kind === 'clown')).toHaveLength(4);
    expect(p.fish.filter(f => f.kind === 'dragon')).toHaveLength(0);
    expect(p.fish).toHaveLength(4);
    // The koi is appended after the school and does not count toward the mixed cap.
    p.setResidents({ mode: 'school', species: ['clown', 'koi'] });
    expect(p.fish.filter(f => f.kind === 'clown')).toHaveLength(4);
    expect(p.fish.filter(f => f.kind === 'koi')).toHaveLength(1);
    p.setResidents({ mode: 'school', species: ['koi'] });
    expect(p.fish.map(f => f.kind)).toEqual(['koi']);
    p.setResidents({ mode: 'school', species: ['tangblue', 'puffer'] });
    expect(p.fish.filter(f => f.kind === 'tangblue')).toHaveLength(3);
    expect(p.fish.filter(f => f.kind === 'puffer')).toHaveLength(3);
    expect(p.fish.filter(f => f.kind === 'dragon')).toHaveLength(0);
    expect(p.residents().roster).toEqual([...Array<string>(3).fill('tangblue'), ...Array<string>(3).fill('puffer')]);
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
    expect(p.fish.filter(f => f.kind === 'turtle-green')).toHaveLength(2);
    expect(p.fish.filter(f => f.kind === 'turtle-amber')).toHaveLength(2);
    expect(p.fish).toHaveLength(5);
    expect(p.residents().roster).toEqual(['turtle-green', 'turtle-green', 'turtle-amber', 'turtle-amber', 'dragon']);
    // Every kind of selection swims inside the pixel field and still eats / startles.
    const selections: ResidentSelection[] = [
      { mode: 'single', species: ['clown'] },
      { mode: 'single', species: ['dragon'] },
      { mode: 'single', species: ['koi'] },
      { mode: 'school', species: ['clown'] },
      { mode: 'school', species: ['dragon'] },
      { mode: 'school', species: ['clown', 'koi'] },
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
      p.reset(); // fresh water per selection, so pellets left by the previous one do not carry over
      expect(p.fish.filter(f => f.kind === 'dragon')).toHaveLength(selection.species.includes('dragon') ? 1 : 0);
      p.tap(160, 140); p.feed();
      for (let i = 0; i < 600; i++) {
        p.step(1 / 60, 'calm', DAY, false);
        for (const f of p.fish) {
          expect(Number.isFinite(f.x + f.y + f.angle + f.speed)).toBe(true);
          expect(f.x).toBeGreaterThanOrEqual(SWIM.xMin); expect(f.x).toBeLessThanOrEqual(SWIM.xMax);
          expect(f.y).toBeGreaterThanOrEqual(LIFT_TOP_Y); expect(f.y).toBeLessThanOrEqual(SWIM.yMax);
        }
      }
      expect(p.pellets.length).toBeLessThan(4);
    }
  });
  it('leaves golden dragon sparks only while the guardian dragon is in the tank', () => {
    const p = new Pond({ mode: 'single', species: ['dragon'] }, true); p.reset();
    for (let i = 0; i < 240; i++) p.step(1 / 60, 'calm', DAY, false);
    expect(p.sparks.length).toBeGreaterThan(0);
    expect(p.fish.some(f => f.kind === 'dragon')).toBe(true);
    p.setResidents({ mode: 'single', species: ['clown'] });
    expect(p.sparks).toHaveLength(0);
    expect(p.fish.some(f => f.kind === 'dragon')).toBe(false);
    for (let i = 0; i < 300; i++) p.step(1 / 60, 'calm', DAY, false);
    expect(p.sparks).toHaveLength(0);
    p.setResidents({ mode: 'single', species: ['dragon'] });
    expect(p.sparks).toHaveLength(0);
    for (let i = 0; i < 300; i++) p.step(1 / 60, 'calm', DAY, false);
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
    expect(DEFAULT_RESIDENT_ROSTER).toEqual([...DEFAULT_FISH_ROSTER, 'koi']);
    expect(residentRoster(DEFAULT_RESIDENT_SELECTION)).toEqual([...DEFAULT_RESIDENT_ROSTER]);
    expect(residentRoster({ mode: 'single', species: ['angel'] })).toEqual(['angel']);
    expect(residentRoster({ mode: 'single', species: ['dragon'] })).toEqual(['dragon']);
    expect(residentRoster({ mode: 'school', species: ['angel'] })).toHaveLength(4);
    expect(residentRoster({ mode: 'school', species: ['angel'] }).every(kind => kind === 'angel')).toBe(true);
    expect(residentRoster({ mode: 'school', species: ['dragon'] })).toEqual(['dragon']);
    const mixed = residentRoster({ mode: 'school', species: ['puffer', 'swimmer-rose'] });
    expect(mixed).toHaveLength(6);
    expect(new Set(mixed)).toEqual(new Set(['puffer', 'swimmer-rose']));
    const dragonMixed = residentRoster({ mode: 'school', species: ['puffer', 'swimmer-rose', 'dragon'] });
    expect(dragonMixed).toHaveLength(7);
    expect(dragonMixed.filter(kind => kind === 'dragon')).toHaveLength(1);
    expect(new Set(dragonMixed.filter(kind => kind !== 'dragon'))).toEqual(new Set(['puffer', 'swimmer-rose']));
    expect(residentRoster({ mode: 'school', species: ['turtle-green', 'turtle-amber'] })).toEqual(['turtle-green', 'turtle-green', 'turtle-amber', 'turtle-amber']);
    expect(residentRoster({ mode: 'school', species: ['turtle-green', 'turtle-amber', 'dragon'] })).toEqual(['turtle-green', 'turtle-green', 'turtle-amber', 'turtle-amber', 'dragon']);
    expect(residentSelectionFromTheme('turtle')).toEqual({ mode: 'school', species: ['turtle-green', 'turtle-amber', 'dragon'] });
    expect(residentSelectionFromTheme('turtle', false)).toEqual({ mode: 'school', species: ['turtle-green', 'turtle-amber'] });
    expect(residentSelectionFromTheme('dragon')).toEqual({ mode: 'school', species: ['clown', 'tangblue', 'tangyellow', 'puffer', 'angel', 'dragon'] });
    // The koi is exempt from the mixed cap and is appended after the school.
    expect(clampResidentSelection({ mode: 'school', species: ['clown', 'tangblue', 'tangyellow', 'puffer', 'angel', 'dragon', 'koi'] })).toEqual({ mode: 'school', species: ['clown', 'tangblue', 'tangyellow', 'puffer', 'angel', 'dragon', 'koi'] });
    expect(residentRoster({ mode: 'school', species: ['koi'] })).toEqual(['koi']);
    expect(residentRoster({ mode: 'school', species: ['clown', 'koi'] })).toEqual([...Array<string>(4).fill('clown'), 'koi']);
    // A locked guardian dragon is ignored.
    expect(residentRoster({ mode: 'school', species: ['clown', 'dragon'] }, false)).toEqual(Array<string>(4).fill('clown'));
    expect(residentRoster({ mode: 'single', species: ['dragon'] }, false)).toEqual([...DEFAULT_RESIDENT_ROSTER]);
  });
});

describe('scenery spots: hiding, kelp, cave and occupancy', () => {
  const stepFor = (pond: Pond, seconds: number, tempo: 'calm' | 'busy' | 'surge' = 'calm', clock: NightClock = DAY): void => {
    const dt = 1 / 60;
    for (let i = 0; i < Math.round(seconds * 60); i++) pond.step(dt, tempo, clock, false);
  };
  const stepUntil = (pond: Pond, done: () => boolean, maxSeconds: number, clock: NightClock = DAY): boolean => {
    const dt = 1 / 60;
    for (let i = 0; i < Math.round(maxSeconds * 60); i++) {
      if (done()) return true;
      pond.step(dt, 'calm', clock, false);
    }
    return done();
  };

  it('invites a resident into a free spot, keeps one occupant per spot, and pokes it back out', () => {
    const pond = new Pond(); pond.reset();
    const call = pond.tap(164, 224); // cave mouth
    expect(call).toMatchObject({ kind: 'spot', spot: 'cave', action: 'called' });
    const called = (call as { occupant?: string }).occupant!;
    // one spot holds at most one resident: a second tap only asks the caller to wait
    expect(pond.tap(164, 224)).toMatchObject({ kind: 'spot', spot: 'cave', action: 'wait', occupant: called });
    expect(pond.fish.filter(f => f.hide?.spot === 'cave')).toHaveLength(1);
    expect(stepUntil(pond, () => pond.spotOccupant('cave')?.hide?.phase === 'inside', 10)).toBe(true);
    const occupant = pond.spotOccupant('cave')!;
    expect(occupant.hide).toMatchObject({ spot: 'cave', mode: 'visit', phase: 'inside' });
    expect([occupant.x, occupant.y]).toEqual(SPOT_BY_ID.cave.anchor);
    expect(pond.focusNearest(164, 224).name).toBe(`石洞 · ${called}`);
    expect(pond.peekAt('cave')).toBeGreaterThanOrEqual(0);
    const poke = pond.tap(164, 224);
    expect(poke).toMatchObject({ kind: 'spot', spot: 'cave', action: 'poke', occupant: called });
    expect(pond.tap(164, 224)).toMatchObject({ kind: 'spot', spot: 'cave', action: 'leaving', occupant: called });
    expect(stepUntil(pond, () => pond.fish.every(f => f.hide === null), 8)).toBe(true);
    expect(pond.spotOccupant('cave')).toBeNull();
    // once free again the spot can be called once more
    expect(pond.tap(164, 224)).toMatchObject({ kind: 'spot', spot: 'cave', action: 'called' });
  });

  it('keeps big residents out of the small spots and names who is too big', () => {
    const pond = new Pond({ mode: 'single', species: ['dragon'] }, true); pond.reset();
    expect(pond.tap(164, 224)).toMatchObject({ kind: 'spot', spot: 'cave', action: 'none', blocked: '阿曜' });
    stepFor(pond, 3);
    expect(pond.fish[0]!.hide).toBeNull();
    expect(pond.spotOccupant('cave')).toBeNull();
    pond.setResidents({ mode: 'school', species: ['turtle-green', 'turtle-amber', 'dragon'] });
    const coral = pond.tap(247, 196);
    expect(coral).toMatchObject({ kind: 'spot', spot: 'coral', action: 'none' });
    expect((coral as { blocked?: string }).blocked).toBeTruthy();
    stepFor(pond, 3);
    expect(pond.fish.every(f => f.hide === null)).toBe(true);
  });

  it('still lets residents be called into and out of spots at night, with no sleeping outcome', () => {
    const pond = new Pond(); pond.reset();
    for (const spot of SPOTS) {
      const call = pond.tap(spot.hit.x, spot.hit.y);
      expect(call).toMatchObject({ kind: 'spot', spot: spot.id, action: 'called' });
      expect(stepUntil(pond, () => pond.spotOccupant(spot.id)?.hide?.phase === 'inside', 12, NIGHT), spot.id).toBe(true);
      const occupant = pond.spotOccupant(spot.id)!;
      expect(occupant.hide).toMatchObject({ mode: 'visit', phase: 'inside' });
      expect([occupant.x, occupant.y]).toEqual(spot.anchor);
      expect(pond.fish.every(f => f.stage === 'calm')).toBe(true);
      // Tapping an occupied spot at night pokes the resident straight back out.
      expect(pond.tap(spot.hit.x, spot.hit.y)).toMatchObject({ kind: 'spot', spot: spot.id, action: 'poke' });
      expect(stepUntil(pond, () => pond.fish.every(f => f.hide === null), 12, NIGHT), spot.id).toBe(true);
      expect(pond.spotOccupant(spot.id)).toBeNull();
    }
  });

  it('lets an idle resident drift into a spot on its own once the school has settled', () => {
    const pond = new Pond(); pond.reset();
    stepFor(pond, 79);
    expect(pond.fish.every(f => f.hide === null)).toBe(true);
    expect(stepUntil(pond, () => pond.fish.some(f => f.hide?.mode === 'visit'), 14)).toBe(true);
    expect(pond.fish.filter(f => f.hide?.mode === 'visit')).toHaveLength(1);
    // after the visit ends everyone is swimming free again (no second visit for at least 20s)
    expect(stepUntil(pond, () => pond.fish.every(f => f.hide === null), 14)).toBe(true);
    stepFor(pond, 6);
    expect(pond.fish.every(f => f.hide === null)).toBe(true);
  });

  it('darts a startled little resident into a nearby shelter and lets falling food lure it out', () => {
    const pond = new Pond({ mode: 'single', species: ['clown'] }); pond.reset();
    // wait for the lone fish to wander near the bottom centre of the reef, then tap open water just above it
    let outcome: ReturnType<Pond['tap']> | null = null;
    for (let i = 0; i < 60 * 60 && !outcome; i++) {
      const fish = pond.fish[0]!;
      if (!fish.hide && fish.startle <= 0 && Math.hypot(fish.x - 164, fish.y - 205) < 28) {
        const result = pond.tap(164, 168); // open water: outside every spot's hit circle
        if (result.kind === 'water' && result.hid) outcome = result;
      }
      if (!outcome) pond.step(1 / 60, 'calm', DAY, false);
    }
    expect(outcome).not.toBeNull();
    expect(outcome!.kind === 'water' ? outcome!.hid : null).toEqual({ name: '栗子', spot: 'cave' });
    expect(stepUntil(pond, () => pond.spotOccupant('cave')?.hide?.phase === 'inside', 6)).toBe(true);
    expect(pond.spotOccupant('cave')!.hide).toMatchObject({ mode: 'hide', phase: 'inside' });
    expect(pond.spotOccupant('cave')!.x).toBe(SPOT_BY_ID.cave.anchor[0]);
    // a pinch of food lands while it hides: after the short grace it slips out and eats
    pond.feed(1);
    expect(stepUntil(pond, () => pond.fish[0]!.hide === null, 6)).toBe(true);
    stepFor(pond, 14);
    expect(pond.pellets).toHaveLength(0);
  });

  it('labels scenery on hover, rustles the kelp and still ripples open water', () => {
    const pond = new Pond(); pond.reset();
    expect(pond.focusNearest(64, 184)).toMatchObject({ name: '海草', latin: 'KELP GROVE' });
    expect(pond.focusNearest(247, 196)).toMatchObject({ name: '粉珊瑚', latin: 'PINK CORAL' });
    expect(pond.focusNearest(164, 224)).toMatchObject({ name: '石洞', latin: 'TIDE CAVE' });
    expect(pond.tap(64, 184)).toMatchObject({ kind: 'spot', spot: 'kelp', action: 'called' });
    expect(pond.rustle).toBe(1);
    stepFor(pond, 2);
    expect(pond.rustle).toBeLessThan(.2);
    const water = pond.tap(160, 120);
    expect(water.kind).toBe('water');
    expect(pond.taps).toBe(1);
  });
});

describe('whale-maid swimmer 小鲸', () => {
  it('is a selectable swimmer with three distinct, palette-bounded phases of one stroke', () => {
    expect(RESIDENT_SPECIES).toContain('swimmer-whale');
    expect(SPECIES_GROUPS.find(group => group.category === 'swimmer')!.species).toContain('swimmer-whale');
    const design = creatureDesign('swimmer-whale');
    expect(design.name).toBe('小鲸');
    expect(design.size).toBeGreaterThan(1.1);
    const frames = [0, 1, 2].map(frame => creaturePix('swimmer-whale', frame));
    const colors = new Set<string>();
    for (const frame of frames) {
      expect(frame.w).toBe(48); expect(frame.h).toBe(36);
      for (let i = 0; i < frame.data.length; i += 4) if (frame.data[i + 3] === 255) colors.add(`${frame.data[i]},${frame.data[i + 1]},${frame.data[i + 2]}`);
    }
    expect(colors.size).toBeLessThanOrEqual(24);
    expect(frames[0]!.data).not.toEqual(frames[1]!.data);
    expect(frames[1]!.data).not.toEqual(frames[2]!.data);
    expect(frames[2]!.data).not.toEqual(frames[0]!.data);
    // One travelling wave: every frame keeps a similar silhouette mass (no missing or doubled pose).
    const masses = frames.map(frame => { let opaque = 0; for (let i = 3; i < frame.data.length; i += 4) if (frame.data[i] === 255) opaque++; return opaque; });
    for (const mass of masses) expect(Math.abs(mass - masses[0]!) / masses[0]!).toBeLessThan(.12);
    // Cyclic 0→1→2→0 playback through the beat; gliding/turning holds the mid-stroke frame.
    expect([0.05, 0.4, 0.7, 0.95].map(beat => creatureFrame('swimmer-whale', beat, .8, 0))).toEqual([0, 1, 2, 2]);
    expect(creatureFrame('swimmer-whale', .4, .05, 0)).toBe(2);
    expect(creatureFrame('swimmer-whale', .4, .8, .1)).toBe(2);
    // The dragon keeps its own continuous cycle, untouched.
    expect([0.05, 0.4, 0.7].map(beat => creatureFrame('dragon', beat, .05, .1))).toEqual([0, 1, 2]);
  });
  it('swims, startles, eats and joins single, single-species and mixed schools', () => {
    const pond = new Pond({ mode: 'single', species: ['swimmer-whale'] }); pond.reset();
    expect(pond.fish).toHaveLength(1); expect(pond.fish[0]!.kind).toBe('swimmer-whale');
    pond.setResidents({ mode: 'school', species: ['swimmer-whale'] });
    expect(pond.fish).toHaveLength(4);
    expect(pond.fish.every(f => f.kind === 'swimmer-whale')).toBe(true);
    pond.setResidents({ mode: 'school', species: ['swimmer-blue', 'swimmer-whale'] });
    expect(pond.fish).toHaveLength(6);
    expect(pond.fish.filter(f => f.kind === 'swimmer-whale')).toHaveLength(3);
    expect(pond.fish.filter(f => f.kind === 'swimmer-blue')).toHaveLength(3);
    pond.tap(160, 140); pond.feed();
    for (let i = 0; i < 600; i++) {
      pond.step(1 / 60, 'calm', DAY, false);
      for (const f of pond.fish) {
        expect(Number.isFinite(f.x + f.y + f.angle + f.speed)).toBe(true);
        expect(f.x).toBeGreaterThanOrEqual(SWIM.xMin); expect(f.x).toBeLessThanOrEqual(SWIM.xMax);
        expect(f.y).toBeGreaterThanOrEqual(SWIM.yMin); expect(f.y).toBeLessThanOrEqual(SWIM.yMax);
      }
    }
    expect(pond.pellets.length).toBeLessThan(4);
  });
});

describe('upper activity band', () => {
  it('lets fish swim up above the tank and later return to the water', () => {
    const pond = new Pond(); pond.reset();
    let wentUp = false, cameBack = false;
    for (let i = 0; i < 60 * 45; i++) {
      pond.step(1 / 60, 'calm', DAY, false);
      const fish = pond.fish.find(f => f.lift);
      if (fish && fish.y < -4) wentUp = true;
      if (!wentUp) continue;
      if (pond.fish.some(f => !f.lift)) cameBack = true;
    }
    expect(wentUp).toBe(true);
    expect(cameBack).toBe(true);
  });
  it('lets the guardian dragon rise into the band with its whole body following', () => {
    const pond = new Pond({ mode: 'single', species: ['dragon'] }, true); pond.reset();
    let wentUp = false;
    for (let i = 0; i < 60 * 30; i++) { pond.step(1 / 60, 'calm', DAY, false); if (pond.fish[0]!.y < -4) wentUp = true; }
    expect(wentUp).toBe(true);
    expect(pond.fish[0]!.y).toBeGreaterThanOrEqual(LIFT_TOP_Y - 1);
  });
});

describe('guardian dragon in the upper activity band', () => {
  it('surfaces in one smooth arc and dives back without folding its body', () => {
    const pond = new Pond({ mode: 'single', species: ['dragon'] }, true); pond.reset();
    const dragon = pond.fish[0]!;
    let lifted = false, returned = false, minY = Infinity, bend = 0, frames = 0;
    for (let i = 0; i < 60 * 45; i++) {
      pond.step(1 / 60, 'calm', DAY, false);
      if (dragon.lift) lifted = true;
      if (dragon.lift && dragon.y < 0) {
        frames++;
        minY = Math.min(minY, dragon.y);
        const nodes = pond.dragonSpine()!;
        for (let k = 1; k + 1 < nodes.length; k++) {
          const a = nodes[k - 1]!, b = nodes[k]!, c = nodes[k + 1]!;
          const a1 = Math.atan2(b.y - a.y, b.x - a.x), a2 = Math.atan2(c.y - b.y, c.x - b.x);
          let d = Math.abs(a2 - a1); if (d > Math.PI) d = 2 * Math.PI - d;
          bend = Math.max(bend, d * 180 / Math.PI);
        }
      }
      if (lifted && !dragon.lift && dragon.y >= SWIM.yMin) returned = true;
    }
    expect(lifted).toBe(true);
    expect(frames).toBeGreaterThan(60);            // stays out in the band long enough to read as a glide
    expect(minY).toBeLessThan(-10);                // head and shoulders really rise above the waterline
    expect(bend).toBeLessThan(16);                 // spine curves stay gentle: no kinks or loops
    expect(returned).toBe(true);
    expect(dragon.y).toBeGreaterThanOrEqual(LIFT_TOP_Y - 1);
  });
  it('finishes every pillar wrap in the water, never starting one while the tail is still in the band', () => {
    const pond = new Pond({ mode: 'single', species: ['dragon'] }, true); pond.reset();
    const dragon = pond.fish[0]!; const body = dragon.dragon!;
    let prevCoil = false, wraps = 0, turns = 0, restSeen = false;
    for (let i = 0; i < 60 * 150; i++) {
      pond.step(1 / 60, 'calm', DAY, false);
      if (body.coil && !prevCoil) {
        wraps++;
        turns = 0; restSeen = false;
        // The whole spine is below the waterline when the wrap begins; otherwise the body would be dragged straight out of the band.
        expect(Math.min(...body.trail.map(p => p.y))).toBeGreaterThanOrEqual(2);
        expect(dragon.lift).toBeNull();
      }
      if (body.coil) {
        turns = Math.max(turns, body.coil.turned / (2 * Math.PI));
        if (body.coil.phase === 'rest') restSeen = true;
      } else if (prevCoil) {
        // A wrap is never cut short by the clock: it completes its full turns and settles into a rest first.
        expect(turns).toBeGreaterThanOrEqual(2.1);
        expect(restSeen).toBe(true);
      }
      prevCoil = !!body.coil;
    }
    expect(wraps).toBeGreaterThanOrEqual(1);
  });
});

describe('guardian dragon in the upper activity band', () => {
  it('surfaces in one smooth arc and dives back without folding its body', () => {
    const pond = new Pond({ mode: 'single', species: ['dragon'] }, true); pond.reset();
    const dragon = pond.fish[0]!;
    let lifted = false, returned = false, minY = Infinity, bend = 0, frames = 0;
    for (let i = 0; i < 60 * 45; i++) {
      pond.step(1 / 60, 'calm', DAY, false);
      if (dragon.lift) lifted = true;
      if (dragon.lift && dragon.y < 0) {
        frames++;
        minY = Math.min(minY, dragon.y);
        const nodes = pond.dragonSpine()!;
        for (let k = 1; k + 1 < nodes.length; k++) {
          const a = nodes[k - 1]!, b = nodes[k]!, c = nodes[k + 1]!;
          const a1 = Math.atan2(b.y - a.y, b.x - a.x), a2 = Math.atan2(c.y - b.y, c.x - b.x);
          let d = Math.abs(a2 - a1); if (d > Math.PI) d = 2 * Math.PI - d;
          bend = Math.max(bend, d * 180 / Math.PI);
        }
      }
      if (lifted && !dragon.lift && dragon.y >= SWIM.yMin) returned = true;
    }
    expect(lifted).toBe(true);
    expect(frames).toBeGreaterThan(60);            // stays out in the band long enough to read as a glide
    expect(minY).toBeLessThan(-10);                // head and shoulders really rise above the waterline
    expect(bend).toBeLessThan(16);                 // spine curves stay gentle: no kinks or loops
    expect(returned).toBe(true);
    expect(dragon.y).toBeGreaterThanOrEqual(LIFT_TOP_Y - 1);
  });
  it('finishes every pillar wrap in the water, never starting one while the tail is still in the band', () => {
    const pond = new Pond({ mode: 'single', species: ['dragon'] }, true); pond.reset();
    const dragon = pond.fish[0]!; const body = dragon.dragon!;
    let prevCoil = false, wraps = 0, turns = 0, restSeen = false;
    for (let i = 0; i < 60 * 150; i++) {
      pond.step(1 / 60, 'calm', DAY, false);
      if (body.coil && !prevCoil) {
        wraps++;
        turns = 0; restSeen = false;
        // The whole spine is below the waterline when the wrap begins; otherwise the body would be dragged straight out of the band.
        expect(Math.min(...body.trail.map(p => p.y))).toBeGreaterThanOrEqual(2);
        expect(dragon.lift).toBeNull();
      }
      if (body.coil) {
        turns = Math.max(turns, body.coil.turned / (2 * Math.PI));
        if (body.coil.phase === 'rest') restSeen = true;
      } else if (prevCoil) {
        // A wrap is never cut short by the clock: it completes its full turns and settles into a rest first.
        expect(turns).toBeGreaterThanOrEqual(2.1);
        expect(restSeen).toBe(true);
      }
      prevCoil = !!body.coil;
    }
    expect(wraps).toBeGreaterThanOrEqual(1);
  });
});

describe('guardian dragon 阿曜: long body, pillars and coiling', () => {
  const dt = 1 / 60;
  it('swims like a water snake: the wave runs head to tail and no part of the body outruns the head', () => {
    // A tail that spins several times a second is what a badly fed wave looks like: the wave
    // must travel along the body, not fold the body back on itself. Every spine node should
    // move at roughly the pace of the head, whether cruising or coiled round a pillar.
    for (const coilIn of [1e9, 0.1]) {
      const pond = new Pond({ mode: 'single', species: ['dragon'] }, true); pond.reset();
      const dragon = pond.fish[0]!; dragon.dragon!.coilIn = coilIn;
      for (let i = 0; i < 120; i++) pond.step(dt, 'calm', DAY, false);
      let prev = pond.dragonSpine()!.map(n => ({ x: n.x, y: n.y }));
      let worst = 0, headStep = 0;
      for (let i = 0; i < 60 * 30; i++) {
        pond.step(dt, 'calm', DAY, false);
        const nodes = pond.dragonSpine()!;
        nodes.forEach((n, k) => {
          const step = Math.hypot(n.x - prev[k]!.x, n.y - prev[k]!.y);
          if (k === 0) headStep = Math.max(headStep, step); else worst = Math.max(worst, step);
        });
        prev = nodes.map(n => ({ x: n.x, y: n.y }));
      }
      // (a travelling wave makes the tail swing a little wider than the head; the spin bug was 6–10×.
      // A fast U-turn after surfacing swings the tail further still, but stays far below the spin bug.)
      expect(worst, `coilIn=${coilIn}`).toBeLessThan(headStep * 3.5);
    }
  });
  it('answers a tapped pillar by wrapping it, with part of the body hidden behind the column', () => {
    const pond = new Pond({ mode: 'single', species: ['dragon'] }, true); pond.reset();
    const dragon = pond.fish[0]!; const body = dragon.dragon!;
    const pillar = PILLARS[0]!;
    expect(pond.dragonSpine()).toHaveLength(90);
    // Only the low base is drawn while the ruin sleeps in the sand, so open water above it is not the pillar.
    expect(pond.focusNearest(pillar.x, 150).name).not.toBe(pillar.label);
    expect(pond.focusNearest(pillar.x, pillar.bottom - 2)).toMatchObject({ name: pillar.label, latin: pillar.latin });
    expect(pond.tap(pillar.x, pillar.bottom - 2)).toMatchObject({ kind: 'pillar', pillar: pillar.id, action: 'summoned' });
    expect(body.coil).toMatchObject({ pillar: 0 });
    const theta0 = body.coil!.theta;
    let behind = 0, front = 0, turns = 0, closest = Infinity;
    for (let i = 0; i < 60 * 14; i++) {
      pond.step(dt, 'calm', DAY, false);
      if (!body.coil) break;
      turns = Math.max(turns, (body.coil.theta - theta0) / (Math.PI * 2));
      const nodes = pond.dragonSpine()!;
      behind = Math.max(behind, nodes.filter(n => n.z < 0).length);
      front = Math.max(front, nodes.filter(n => n.z >= 0).length);
      if (i > 240) closest = Math.min(closest, Math.abs(dragon.x - pillar.x));
    }
    expect(turns).toBeGreaterThan(1.5);              // it really circles the column…
    expect(behind).toBeGreaterThan(8);               // …with part of the body behind it
    expect(front).toBeGreaterThan(8);                // …and part in front of it
    expect(closest).toBeLessThan(pillar.halfWidth + 8);
  });
  it('keeps the ruin pillar buried until 阿曜 coils, then raises and sinks it with the dragon', () => {
    expect(PILLARS).toHaveLength(1);
    const pond = new Pond({ mode: 'single', species: ['dragon'] }, true); pond.reset();
    const pillar = PILLARS[0]!;
    expect(pond.pillarPresence()).toBe(0);
    expect(pond.focusNearest(pillar.x, 150).name).not.toBe(pillar.label);
    expect(pond.tap(pillar.x, pillar.bottom - 2)).toMatchObject({ kind: 'pillar', pillar: pillar.id, action: 'summoned' });
    for (let i = 0; i < 60 * 2.2; i++) pond.step(dt, 'calm', DAY, false);
    expect(pond.pillarPresence()).toBeGreaterThan(.95);
    // Once the shaft is out, the full column answers hover and taps.
    expect(pond.focusNearest(pillar.x, 150)).toMatchObject({ name: pillar.label, latin: pillar.latin });
    // Once the dragon lets go, the column lingers briefly and then sinks back into the sand.
    pond.fish[0]!.dragon!.coil = null;
    pond.fish[0]!.dragon!.coilIn = 999;
    for (let i = 0; i < 60 * 4; i++) pond.step(dt, 'calm', DAY, false);
    expect(pond.pillarPresence()).toBe(0);
    expect(pond.focusNearest(pillar.x, 150).name).not.toBe(pillar.label);
    // Reduced motion snaps to the visible state without an animation.
    expect(pond.tap(pillar.x, pillar.bottom - 2)).toMatchObject({ kind: 'pillar', action: 'summoned' });
    pond.step(dt, 'calm', DAY, true);
    expect(pond.pillarPresence()).toBe(1);
    expect(pond.focusNearest(pillar.x, 150)).toMatchObject({ name: pillar.label, latin: pillar.latin });
  });
  it('goes looking for a pillar on its own, lets go again, and only a dragon in the tank answers', () => {
    const pond = new Pond({ mode: 'single', species: ['dragon'] }, true); pond.reset();
    const body = pond.fish[0]!.dragon!;
    body.coilIn = .05;
    let coiled = false, released = false;
    for (let i = 0; i < 60 * 40; i++) {
      pond.step(dt, 'calm', DAY, false);
      if (body.coil) coiled = true; else if (coiled) released = true;
    }
    expect(coiled).toBe(true); expect(released).toBe(true);
    expect(body.wraps).toBeGreaterThanOrEqual(1);
    // a school without the guardian dragon: the pillar only ripples; open water above the buried shaft is plain water
    pond.setResidents({ mode: 'single', species: ['clown'] });
    expect(pond.dragonSpine()).toBeNull();
    for (let i = 0; i < 60 * 4; i++) pond.step(dt, 'calm', DAY, false);
    expect(pond.pillarPresence()).toBe(0);
    expect(pond.tap(PILLARS[0]!.x, 150).kind).toBe('water');
    expect(pond.tap(PILLARS[0]!.x, PILLARS[0]!.bottom - 2)).toMatchObject({ kind: 'pillar', pillar: PILLARS[0]!.id, action: 'none' });
    // Night has no all-night roost: the dragon stays free-swimming and a pillar tap always summons it.
    const night = new Pond({ mode: 'single', species: ['dragon'] }, true); night.reset();
    for (let i = 0; i < 180; i++) night.step(dt, 'calm', NIGHT, false);
    expect(night.fish[0]!.dragon!.coil).toBeNull();
    expect(night.tap(PILLARS[0]!.x, PILLARS[0]!.bottom - 2)).toMatchObject({ kind: 'pillar', pillar: PILLARS[0]!.id, action: 'summoned' });
    expect(night.fish[0]!.dragon!.coil).not.toBeNull();
    expect(night.fish[0]!.dragon!.coil?.phase).toBe('wrap');
  });
  it('mixed with a school: fish give the coiling dragon room, never stall the wrap, and its head stays an upright profile', () => {
    const pond = new Pond({ mode: 'school', species: ['clown', 'tangblue', 'tangyellow', 'puffer', 'angel', 'dragon'] }, true); pond.reset();
    const dragon = pond.fish.find(f => f.dragon)!; const body = dragon.dragon!; const pillar = PILLARS[0]!;
    for (let i = 0; i < 120; i++) pond.step(dt, 'calm', DAY, false);
    expect(pond.tap(pillar.x, pillar.bottom - 2)).toMatchObject({ kind: 'pillar', pillar: pillar.id, action: 'summoned' });
    let attachFrames = 0, maxStall = 0, stall = 0, wrapped = false, restSeen = false, prevTurned = 0;
    for (let i = 0; i < 60 * 34 && body.coil; i++) {
      pond.step(dt, 'calm', DAY, false);
      const coil = body.coil; if (!coil) break;
      const berthClear = pillar.halfWidth + 5.2 + 18;
      if (coil.turned > 0) {
        attachFrames++;
        // No resident (not tucked into a scenery spot) may enter the coiled dragon's pillar berth.
        for (const f of pond.fish) {
          if (f.dragon || f.hide || f.leap) continue;
          const py = Math.max(pillar.top - 12, Math.min(pillar.bottom + 4, f.y));
          expect(Math.hypot(f.x - pillar.x, f.y - py)).toBeGreaterThanOrEqual(berthClear + (f.size - 1) * 8 - .01);
        }
        pond.dragonSpine(); // materialise this frame's pose
        const pose = body.pose!;
        // Upright side profile: pitch stays gentle relative to left/right facing, never rolling
        // through vertical the way the raw 3D helix tangent used to.
        const rel = pose.facing ? -pose.angle : pose.angle - Math.PI;
        expect(Math.abs(rel)).toBeLessThan(1.4);
        if (coil.phase === 'rest') {
          restSeen = true;
          // It settles on the viewer-facing side with the head clearly in front of the column.
          expect(Math.cos(coil.theta)).toBeGreaterThan(.34);
          expect(pose.headZ).toBeGreaterThan(.3);
          expect(pose.facing).toBe(true);
        }
      }
      if (coil.phase === 'wrap' && coil.turned > 0 && coil.turned <= prevTurned) { stall++; maxStall = Math.max(maxStall, stall); }
      else stall = 0;
      if (coil.turned >= 2.2 * 2 * Math.PI) wrapped = true;
      prevTurned = coil.turned;
    }
    expect(attachFrames).toBeGreaterThan(300);
    expect(maxStall).toBeLessThan(20);       // fish no longer shove or block the helix
    expect(wrapped).toBe(true);
    expect(restSeen).toBe(true);
    expect(body.wraps).toBeGreaterThanOrEqual(1);
  });
  it('wraps and lets go by its daytime rhythm at night, with no permanent roost', () => {
    const pond = new Pond({ mode: 'single', species: ['dragon'] }, true); pond.reset();
    const body = pond.fish[0]!.dragon!;
    let coiled = false, released = false, rested = false;
    for (let i = 0; i < 60 * 110; i++) {
      pond.step(dt, 'calm', NIGHT, false);
      if (body.coil) { coiled = true; if (body.coil.phase === 'rest') rested = true; }
      else if (coiled) released = true;
    }
    expect(coiled).toBe(true);
    expect(rested).toBe(true);
    expect(released).toBe(true);
    expect(body.wraps).toBeGreaterThanOrEqual(1);
    // Any time of night a pillar tap still summons it at once.
    expect(pond.tap(PILLARS[0]!.x, PILLARS[0]!.bottom - 2)).toMatchObject({ kind: 'pillar', action: 'summoned' });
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

describe('dragon-seed koi: growth, the gate and the unlock', () => {
  it('grows by open-tank time: fry, carp, golden koi, then qualified at exactly one hour', () => {
    expect(koiStage(0)).toBe('fry'); expect(koiStage(15 * 60 - 1)).toBe('fry');
    expect(koiStage(15 * 60)).toBe('carp'); expect(koiStage(40 * 60 - 1)).toBe('carp');
    expect(koiStage(40 * 60)).toBe('gold'); expect(koiStage(60 * 60 - 1)).toBe('gold');
    expect(koiQualified(60 * 60 - 1)).toBe(false); expect(koiQualified(60 * 60)).toBe(true);
    expect(koiCountdownText(23 * 60)).toBe('再养 37 分钟可跃龙门');
    expect(koiCountdownText(60 * 60)).toBe('可跃龙门');
    expect(koiYoungText(0)).toContain('刚入缸'); expect(koiYoungText(23 * 60)).toContain('23 分钟');
    expect(new Set(BLESSINGS).size).toBe(BLESSINGS.length);
    expect(pickBlessing(3)).toBe(BLESSINGS[3]);
  });
  it('reports each growth step once and refuses the gate until the hour is up', () => {
    const pond = new Pond(); pond.reset();
    pond.setKoiState(16 * 60, false);
    expect(pond.drainEvents()).toEqual([{ kind: 'koi-stage', stage: 'carp' }]);
    expect(pond.koiInfo()).toEqual({ seconds: 960, stage: 'carp' });
    expect(pond.fish.find(f => f.koi)!.size).toBeCloseTo(creatureDesign('koi', 'carp').size);
    expect(pond.gateVisible()).toBe(false);
    expect(pond.tap(160, 16)).toMatchObject({ kind: 'water' });
    pond.setKoiState(60 * 60, false);
    expect(pond.drainEvents()).toEqual([{ kind: 'koi-stage', stage: 'gold' }, { kind: 'koi-ready' }]);
    expect(pond.gateVisible()).toBe(false);
    expect(pond.tap(160, 16)).toMatchObject({ kind: 'water' });
    expect(pond.beginGateLeap()).toMatchObject({ kind: 'gate', action: 'leap' });
    expect(pond.gateVisible()).toBe(true);
    expect(pond.tap(160, 16)).toMatchObject({ kind: 'gate', action: 'leaping' });
  });
  it('leaps the gate and becomes the guardian dragon, which stays unlocked', () => {
    const pond = new Pond(); pond.reset();
    pond.setKoiState(60 * 60, false); pond.drainEvents();
    expect(pond.beginGateLeap()).toMatchObject({ kind: 'gate', action: 'leap' });
    let ascended = false, landed = false, gateHeld = false, maxFireworks = 0;
    for (let i = 0; i < 60 * 12 && !landed; i++) {
      pond.step(1 / 60, 'calm', DAY, false);
      if (pond.drainEvents().some(e => e.kind === 'ascended')) ascended = true;
      if (ascended && pond.ceremony()) gateHeld = true;
      maxFireworks = Math.max(maxFireworks, pond.fireworks.length);
      if (ascended && !pond.fish.some(f => f.leap)) landed = true;
    }
    expect(ascended).toBe(true); expect(landed).toBe(true);
    expect(gateHeld).toBe(true); expect(pond.gateVisible()).toBe(false);
    expect(pond.fish.filter(f => f.kind === 'koi')).toHaveLength(0);
    expect(pond.fish.filter(f => f.kind === 'dragon')).toHaveLength(1);
    expect(pond.residents().selection.species).toContain('dragon');
    expect(pond.residents().selection.species).not.toContain('koi');
    expect(pond.isUnlocked()).toBe(true);
    expect(maxFireworks).toBeGreaterThan(0);
    // a second koi cannot leap while the dragon holds the one slot
    pond.setResidents({ mode: 'school', species: ['clown', 'koi', 'dragon'] });
    pond.setKoiState(60 * 60, true);
    expect(pond.gateVisible()).toBe(false);
    expect(pond.tap(160, 16)).toMatchObject({ kind: 'water' });
  });
  it('calls a leaping koi back before the gate and keeps its progress', () => {
    const pond = new Pond(); pond.reset();
    pond.setKoiState(60 * 60, false); pond.drainEvents();
    expect(pond.beginGateLeap()).toMatchObject({ kind: 'gate', action: 'leap' });
    for (let i = 0; i < 30; i++) pond.step(1 / 60, 'calm', DAY, false);
    expect(pond.cancelLeap()).toBe(true);
    expect(pond.drainEvents()).toEqual([{ kind: 'leap-cancelled' }]);
    expect(pond.fish.some(f => f.koi)).toBe(true);
    expect(pond.koiInfo()!.seconds).toBe(3600);
    // reduced motion settles a started leap at once
    expect(pond.beginGateLeap()).toMatchObject({ kind: 'gate', action: 'leap' }); pond.finishLeapNow();
    expect(pond.drainEvents()).toEqual([{ kind: 'ascended' }]);
    expect(pond.fish.some(f => f.dragon)).toBe(true);
    expect(pond.fish.some(f => f.leap)).toBe(false);
  });
  it('lets an unlocked keeper arm a replay without removing normal koi growth', () => {
    const pond = new Pond(); pond.reset();
    pond.setKoiState(0, true); pond.drainEvents();
    expect(pond.gateReady()).toBe(false);
    pond.setReplayReady(true);
    expect(pond.gateReady()).toBe(true);
    expect(pond.beginGateLeap()).toMatchObject({ kind: 'gate', action: 'leap' });
    expect(pond.tap(160, 16)).toMatchObject({ kind: 'gate', action: 'leaping' });
    expect(pond.cancelLeap()).toBe(true);
    expect(pond.gateReady()).toBe(true);
    expect(pond.beginGateLeap()).toMatchObject({ kind: 'gate', action: 'leap' });
    pond.finishLeapNow();
    expect(pond.koiInfo()).toBeNull();
    // The normal raising loop is still available for a newly selected koi.
    pond.setResidents({ mode: 'school', species: ['koi'] });
    pond.setKoiState(15 * 60, true); pond.drainEvents();
    expect(pond.koiInfo()).toEqual({ seconds: 900, stage: 'carp' });
    expect(pond.gateReady()).toBe(false);
    pond.setReplayReady(true);
    expect(pond.gateReady()).toBe(true);
  });
  it('lets the koi leap at night and keeps the default lanes for the six fish', () => {
    const pond = new Pond(); pond.reset();
    const lanes = pond.fish.filter(f => f.kind !== 'koi').map(f => [f.hx, f.hy]);
    expect(lanes).toEqual([[104, 132], [138, 108], [116, 166], [178, 112], [210, 146], [84, 108]]);
    pond.setKoiState(60 * 60, false); pond.drainEvents();
    for (let i = 0; i < 60 * 30; i++) pond.step(1 / 60, 'calm', NIGHT, false);
    expect(pond.beginGateLeap()).toMatchObject({ kind: 'gate', action: 'leap' });
  });

  describe('night sail: no sleep, low stimulation but full response', () => {
    it('eats a pinch within seconds at night and never sets an asleep stage', () => {
      const p = new Pond(); p.reset();
      for (let i = 0; i < 120; i++) p.step(1 / 60, 'calm', NIGHT, false);
      p.feed(4);
      let sawAsleep = false;
      for (let i = 0; i < 60 * 14 && p.pellets.length; i++) {
        p.step(1 / 60, 'calm', NIGHT, false);
        if (p.fish.some(f => (f.stage as string) === 'asleep')) sawAsleep = true;
      }
      expect(p.pellets).toHaveLength(0);
      expect(sawAsleep).toBe(false);
      expect(p.fish.every(f => f.stage === 'calm')).toBe(true);
    });

    it('softens a water tap at full night to about 0.6× the daytime startle', () => {
      const day = new Pond(); day.reset();
      const night = new Pond(); night.reset();
      day.step(1 / 60, 'calm', DAY, false); night.step(1 / 60, 'calm', NIGHT, false);
      day.tap(160, 140); night.tap(160, 140);
      const maxDay = Math.max(...day.fish.map(f => f.startle));
      const maxNight = Math.max(...night.fish.map(f => f.startle));
      expect(maxDay).toBeGreaterThan(0);
      expect(maxNight).toBeGreaterThan(0);
      expect(maxNight / maxDay).toBeCloseTo(0.6, 2);
    });

    it('calls and pokes residents at night without a sleeping outcome', () => {
      const p = new Pond(); p.reset();
      expect(p.tap(164, 224)).toMatchObject({ kind: 'spot', spot: 'cave', action: 'called' });
      let inside = false;
      for (let i = 0; i < 60 * 12; i++) {
        if (p.spotOccupant('cave')?.hide?.phase === 'inside') { inside = true; break; }
        p.step(1 / 60, 'calm', NIGHT, false);
      }
      expect(inside).toBe(true);
      expect(p.tap(164, 224)).toMatchObject({ kind: 'spot', spot: 'cave', action: 'poke' });
    });

    it('summons the dragon at night and reports none when there is no dragon', () => {
      const withDragon = new Pond({ mode: 'single', species: ['dragon'] }, true); withDragon.reset();
      expect(withDragon.tap(PILLARS[0]!.x, PILLARS[0]!.bottom - 2)).toMatchObject({ kind: 'pillar', pillar: PILLARS[0]!.id, action: 'summoned' });
      const plain = new Pond(); plain.reset();
      expect(plain.tap(PILLARS[0]!.x, PILLARS[0]!.bottom - 2)).toMatchObject({ kind: 'pillar', pillar: PILLARS[0]!.id, action: 'none' });
    });

    it('cruises near 0.7× the daytime speed at deep-night tempo', () => {
      const average = (clock: NightClock): number => {
        const p = new Pond(); p.reset();
        for (let i = 0; i < 600; i++) p.step(1 / 60, 'calm', clock, false);
        let sum = 0, n = 0;
        for (let i = 0; i < 60 * 30; i++) {
          p.step(1 / 60, 'calm', clock, false);
          for (const f of p.fish) { sum += f.speed; n++; }
        }
        return sum / n;
      };
      const ratio = average(DEEP) / average(DAY);
      expect(ratio).toBeGreaterThan(0.65);
      expect(ratio).toBeLessThan(0.75);
    });

    it('behaves the same under reduced motion at night: cruising and eating stay normal', () => {
      const p = new Pond(); p.reset();
      for (let i = 0; i < 120; i++) p.step(1 / 60, 'calm', NIGHT, true);
      expect(p.fish.every(f => f.stage === 'calm' && f.speed > 0)).toBe(true);
      p.feed(3);
      for (let i = 0; i < 60 * 16 && p.pellets.length; i++) p.step(1 / 60, 'calm', NIGHT, true);
      expect(p.pellets).toHaveLength(0);
    });

    it('lets a qualified koi tap the gate into a leap at night', () => {
      const p = new Pond(); p.reset();
      p.setKoiState(60 * 60, false);
      for (let i = 0; i < 120; i++) p.step(1 / 60, 'calm', NIGHT, false);
      p.drainEvents();
      expect(p.beginGateLeap()).toMatchObject({ kind: 'gate', action: 'leap' });
    });
  });
});

describe('companion counters', () => {
  it('counts open time and rolls the day once, never backwards', () => {
    const start = { firstLaunchAt: '2026-12-11T08:00:00Z', runSeconds: 10, openDays: 3, todaySeconds: 10, lastOpenDay: '2026-12-23' };
    expect(tickCompanion(start, 5)).toMatchObject({ runSeconds: 15, todaySeconds: 15 });
    expect(tickCompanion(start, -5)).toBe(start);
    expect(rollCompanionDay(start, '2026-12-23')).toBe(start);
    expect(rollCompanionDay(start, '2026-12-24')).toMatchObject({ openDays: 4, todaySeconds: 0, lastOpenDay: '2026-12-24' });
    expect(rollCompanionDay(start, '2026-12-22')).toBe(start);
    expect(localDay(new Date(2026, 11, 23, 9, 5))).toBe('2026-12-23');
  });
  it('formats durations in four steps', () => {
    expect(formatDuration(30)).toBe('不到 1 分钟');
    expect(formatDuration(23 * 60)).toBe('23 分钟');
    expect(formatDuration(3600 + 15 * 60)).toBe('1 小时 15 分');
    expect(formatDuration(3 * 86400 + 5 * 3600)).toBe('3 天 5 小时');
    expect(formatClock(3725)).toBe('1:02:05');
  });
});

describe('habitat mapping: five dimensions, hysteresis and unknown readings', () => {
  const base = (): Snapshot => ({ ...blankSnapshot(), cpuPercent: 20, memoryPercent: 40, diskFreePercent: 50, batteryPercent: 80, charging: false, sampledAt: '1970-01-01T00:00:00.000Z' });
  function run(samples: Array<{ at: number; snap: Partial<Snapshot> }>, start = createHabitatState(0)): HabitatTransition {
    let state = start;
    let last: HabitatTransition = { state, changes: [] };
    for (const sample of samples) {
      last = evolveHabitat({ snapshot: { ...base(), ...sample.snap }, previous: state, now: sample.at, reducedMotion: false });
      state = last.state;
    }
    return last;
  }
  it('confirms flow over two samples, keeps busy inside the exit band, and leaves only after three calm confirmations', () => {
    let state = createHabitatState(0);
    let tr = evolveHabitat({ snapshot: { ...base(), cpuPercent: 70 }, previous: state, now: 0, reducedMotion: false });
    expect(tr.state.flow.stage).toBe('unknown');
    tr = evolveHabitat({ snapshot: { ...base(), cpuPercent: 70 }, previous: tr.state, now: 5_000, reducedMotion: false });
    expect(tr.state.flow.stage).toBe('busy');
    state = tr.state;
    // 62% is under the busy entry (65) but inside the exit band (>60): stays busy.
    for (let i = 1; i <= 3; i++) state = evolveHabitat({ snapshot: { ...base(), cpuPercent: 62 }, previous: state, now: 5_000 + i * 5_000, reducedMotion: false }).state;
    expect(state.flow.stage).toBe('busy');
    // 55% needs three consecutive samples below 60 after the EMA settles.
    let calmedAt = 0;
    for (let i = 1; i <= 12; i++) {
      const next = evolveHabitat({ snapshot: { ...base(), cpuPercent: 55 }, previous: state, now: 20_000 + i * 5_000, reducedMotion: false });
      state = next.state;
      if (next.changes.some(c => c.metric === 'flow' && c.to === 'calm')) { calmedAt = 20_000 + i * 5_000; break; }
    }
    expect(calmedAt).toBeGreaterThanOrEqual(45_000);
    expect(state.flow.stage).toBe('calm');
  });

  it('an isolated CPU spike never becomes surge and surge exits below 80 after three confirmations', () => {
    let tr = run([{ at: 0, snap: { cpuPercent: 95 } }]);
    expect(tr.state.flow.stage).toBe('unknown');
    tr = run([{ at: 5_000, snap: { cpuPercent: 20 } }], tr.state);
    expect(tr.state.flow.stage).not.toBe('surge');
    // Hold 92% long enough to confirm surge, then stay at 82% (above exit 80) and keep surge.
    let state = createHabitatState(0);
    for (let i = 0; i < 3; i++) state = evolveHabitat({ snapshot: { ...base(), cpuPercent: 92 }, previous: state, now: i * 5_000, reducedMotion: false }).state;
    expect(state.flow.stage).toBe('surge');
    for (let i = 1; i <= 3; i++) state = evolveHabitat({ snapshot: { ...base(), cpuPercent: 82 }, previous: state, now: 15_000 + i * 5_000, reducedMotion: false }).state;
    expect(state.flow.stage).toBe('surge');
    for (let i = 1; i <= 8; i++) state = evolveHabitat({ snapshot: { ...base(), cpuPercent: 70 }, previous: state, now: 30_000 + i * 5_000, reducedMotion: false }).state;
    expect(state.flow.stage).toBe('busy');
  });

  it('maps memory to pressure and requires confirmation plus hysteresis at every boundary', () => {
    let tr = run([{ at: 0, snap: { memoryPercent: 78 } }]);
    tr = run([{ at: 5_000, snap: { memoryPercent: 78 } }], tr.state);
    expect(tr.state.pressure.stage).toBe('tight');
    for (let i = 1; i <= 3; i++) tr = run([{ at: 5_000 + i * 5_000, snap: { memoryPercent: 72 } }], tr.state);
    expect(tr.state.pressure.stage).toBe('tight');
    for (let i = 1; i <= 3; i++) tr = run([{ at: 20_000 + i * 5_000, snap: { memoryPercent: 68 } }], tr.state);
    expect(tr.state.pressure.stage).toBe('normal');
    for (let i = 0; i < 2; i++) tr = run([{ at: 40_000 + i * 5_000, snap: { memoryPercent: 92 } }], tr.state);
    expect(tr.state.pressure.stage).toBe('critical');
  });

  it('only warms the water from real temperature or OS thermal state, never from CPU', () => {
    // High CPU has no effect on heat.
    let tr = run([{ at: 0, snap: { cpuPercent: 99 } }, { at: 5_000, snap: { cpuPercent: 99 } }]);
    expect(tr.state.heat.stage).toBe('unknown');
    // No reading stays unknown rather than "normal" or boiling.
    tr = run([{ at: 10_000, snap: { deviceTempC: null, thermalState: null } }], tr.state);
    expect(tr.state.heat.stage).toBe('unknown');
    // 72°C needs two confirmations before warm.
    let state = createHabitatState(0);
    state = evolveHabitat({ snapshot: { ...base(), deviceTempC: 72 }, previous: state, now: 0, reducedMotion: false }).state;
    expect(state.heat.stage).toBe('unknown');
    state = evolveHabitat({ snapshot: { ...base(), deviceTempC: 72 }, previous: state, now: 5_000, reducedMotion: false }).state;
    expect(state.heat).toMatchObject({ stage: 'warm', source: 'sensor' });
    // System thermal state alone can make it hot.
    state = createHabitatState(0);
    state = evolveHabitat({ snapshot: { ...base(), thermalState: 'serious' }, previous: state, now: 0, reducedMotion: false }).state;
    state = evolveHabitat({ snapshot: { ...base(), thermalState: 'serious' }, previous: state, now: 5_000, reducedMotion: false }).state;
    expect(state.heat).toMatchObject({ stage: 'hot', source: 'thermal' });
  });

  it('takes the more severe of sensor and thermal state; a cooler thermal grade cannot cancel a 90°C reading', () => {
    let state = createHabitatState(0);
    for (let i = 0; i < 2; i++) state = evolveHabitat({ snapshot: { ...base(), deviceTempC: 91, thermalState: 'nominal' }, previous: state, now: i * 5_000, reducedMotion: false }).state;
    expect(state.heat).toMatchObject({ stage: 'boiling', source: 'both' });
    // Thermal drops to nominal (already), sensor falls to 88: still boiling inside the 87°C exit threshold.
    for (let i = 1; i <= 3; i++) state = evolveHabitat({ snapshot: { ...base(), deviceTempC: 88, thermalState: 'nominal' }, previous: state, now: 5_000 + i * 5_000, reducedMotion: false }).state;
    expect(state.heat.stage).toBe('boiling');
    // Sensor falls below 87 while thermal remains serious: combined target is hot, needs four exits.
    for (let i = 1; i <= 4; i++) state = evolveHabitat({ snapshot: { ...base(), deviceTempC: 84, thermalState: 'serious' }, previous: state, now: 25_000 + i * 5_000, reducedMotion: false }).state;
    expect(state.heat.stage).toBe('hot');
    // Sensor still 90 keeps boiling even when thermal state drops to nominal.
    for (let i = 0; i < 2; i++) state = evolveHabitat({ snapshot: { ...base(), deviceTempC: 90, thermalState: 'nominal' }, previous: state, now: 50_000 + i * 5_000, reducedMotion: false }).state;
    expect(state.heat.stage).toBe('boiling');
  });

  it('needs four exits and a 45-second cooldown before heat settles back to normal', () => {
    let state = createHabitatState(0);
    for (let i = 0; i < 2; i++) state = evolveHabitat({ snapshot: { ...base(), deviceTempC: 95 }, previous: state, now: i * 5_000, reducedMotion: false }).state;
    expect(state.heat.stage).toBe('boiling');
    let normalAt = 0;
    for (let t = 15_000; t <= 90_000; t += 5_000) {
      const next = evolveHabitat({ snapshot: { ...base(), deviceTempC: 60 }, previous: state, now: t, reducedMotion: false });
      state = next.state;
      if (next.changes.some(c => c.metric === 'heat' && c.to === 'normal')) { normalAt = t; break; }
    }
    expect(normalAt).toBeGreaterThanOrEqual(60_000);
    expect(state.heat.stage).toBe('normal');
  });

  it('starts a fresh 45-second cooldown after cooling only to warm and heating back up', () => {
    let state = createHabitatState(0);
    let t = 0;
    const step = (temp: number) => { const next = evolveHabitat({ snapshot: { ...base(), deviceTempC: temp }, previous: state, now: t, reducedMotion: false }); state = next.state; return next; };
    for (let i = 0; i < 2; i++, t += 5_000) step(95);       // boiling at 5 s
    expect(state.heat.stage).toBe('boiling');
    for (let i = 0; i < 4; i++, t += 5_000) step(72);       // cools to warm, never settled to normal
    expect(state.heat.stage).toBe('warm');
    for (let i = 0; i < 2; i++, t += 5_000) step(95);       // a new hot episode
    expect(state.heat.stage).toBe('boiling');
    const cooledAt = t;
    let normalAt = 0;
    for (let i = 0; i < 24 && !normalAt; i++, t += 5_000) {
      if (step(60).changes.some(c => c.metric === 'heat' && c.to === 'normal')) normalAt = t;
    }
    expect(normalAt).toBeGreaterThanOrEqual(cooledAt + 45_000);
    expect(state.heat.stage).toBe('normal');
  });

  it('keeps battery, disk and unknown values honest: low tide needs a battery, low storage only changes the reef', () => {
    // Desktop / no battery: unknown, never low.
    let tr = run([{ at: 0, snap: { batteryPercent: null, charging: null } }, { at: 30_000, snap: { batteryPercent: null, charging: null } }]);
    expect(tr.state.tide.stage).toBe('unknown');
    // Battery 18% needs two samples to enter low; 22% (inside <=24 exit band) stays low; 25% recovers.
    let state = createHabitatState(0);
    for (let i = 0; i < 2; i++) state = evolveHabitat({ snapshot: { ...base(), batteryPercent: 18, charging: false }, previous: state, now: i * 30_000, reducedMotion: false }).state;
    expect(state.tide.stage).toBe('low');
    for (let i = 1; i <= 2; i++) state = evolveHabitat({ snapshot: { ...base(), batteryPercent: 22, charging: false }, previous: state, now: 60_000 + i * 30_000, reducedMotion: false }).state;
    expect(state.tide.stage).toBe('low');
    for (let i = 1; i <= 2; i++) state = evolveHabitat({ snapshot: { ...base(), batteryPercent: 25, charging: false }, previous: state, now: 120_000 + i * 30_000, reducedMotion: false }).state;
    expect(state.tide.stage).toBe('normal');
    // Plugging in enters charging immediately without waiting for two samples.
    state = evolveHabitat({ snapshot: { ...base(), batteryPercent: 18, charging: false }, previous: createHabitatState(0), now: 0, reducedMotion: false }).state;
    const plugged = evolveHabitat({ snapshot: { ...base(), batteryPercent: 18, charging: true }, previous: state, now: 30_000, reducedMotion: false });
    expect(plugged.state.tide.stage).toBe('charging');
    // Disk: 15% tight, 21% stays tight, 22% healthy; null disk stays unknown and never looks critical.
    let diskState = createHabitatState(0);
    for (let i = 0; i < 2; i++) diskState = evolveHabitat({ snapshot: { ...base(), diskFreePercent: 15 }, previous: diskState, now: i * 5_000, reducedMotion: false }).state;
    expect(diskState.storage.stage).toBe('tight');
    for (let i = 1; i <= 2; i++) diskState = evolveHabitat({ snapshot: { ...base(), diskFreePercent: 21 }, previous: diskState, now: 10_000 + i * 5_000, reducedMotion: false }).state;
    expect(diskState.storage.stage).toBe('tight');
    for (let i = 1; i <= 2; i++) diskState = evolveHabitat({ snapshot: { ...base(), diskFreePercent: 22 }, previous: diskState, now: 20_000 + i * 5_000, reducedMotion: false }).state;
    expect(diskState.storage.stage).toBe('healthy');
    const unknownDisk = evolveHabitat({ snapshot: { ...base(), diskFreePercent: null, errors: ['disk'] }, previous: createHabitatState(0), now: 0, reducedMotion: false });
    expect(unknownDisk.state.storage.stage).toBe('unknown');
  });

  it('drops to unknown after a stale field and requires fresh confirmations when it returns', () => {
    let state = createHabitatState(0);
    for (let i = 0; i < 2; i++) state = evolveHabitat({ snapshot: { ...base(), cpuPercent: 70 }, previous: state, now: i * 5_000, reducedMotion: false }).state;
    expect(state.flow.stage).toBe('busy');
    // Single failed sample keeps the previous reading/stage.
    state = evolveHabitat({ snapshot: { ...base(), cpuPercent: null, errors: ['cpu'] }, previous: state, now: 10_000, reducedMotion: false }).state;
    expect(state.flow.stage).toBe('busy');
    // More than 3 sampling periods without a fresh value → unknown.
    state = evolveHabitat({ snapshot: { ...base(), cpuPercent: null, errors: ['cpu'] }, previous: state, now: 25_000, reducedMotion: false }).state;
    expect(state.flow.stage).toBe('unknown');
    const returned = evolveHabitat({ snapshot: { ...base(), cpuPercent: 70 }, previous: state, now: 30_000, reducedMotion: false });
    expect(returned.state.flow.stage).toBe('unknown');
    const confirmed = evolveHabitat({ snapshot: { ...base(), cpuPercent: 70 }, previous: returned.state, now: 35_000, reducedMotion: false });
    expect(confirmed.state.flow.stage).toBe('busy');
    expect(confirmed.changes.some(c => c.to === 'calm')).toBe(false);
  });

  it('describes the primary state with exact sources and never invents degrees', () => {
    const state = createHabitatState(0);
    const noSensor = evolveHabitat({ snapshot: { ...base(), thermalState: 'serious', deviceTempC: null }, previous: state, now: 0, reducedMotion: false });
    const status = habitatStatus({ ...noSensor.state, heat: { stage: 'hot', level: .7, source: 'thermal' }, flow: { stage: 'surge', level: .9 } }, { ...base(), thermalState: 'serious', deviceTempC: null });
    expect(status.label).toBe('水面微沸');
    expect(status.lines.join('\n')).toContain('系统热状态 serious');
    expect(status.lines.join('\n')).not.toContain('°C');
    expect(status.lines.join('\n')).toContain('CPU 20%');
    const unknown = habitatStatus(createHabitatState(0), { ...base(), batteryPercent: null, charging: null });
    expect(unknown.lines.join('\n')).toContain('未读到温度，不触发沸腾');
    expect(unknown.lines.join('\n')).toContain('电量未知');
  });

  it('keeps charging below real warnings on the state plate', () => {
    const charging = createHabitatState(0);
    charging.tide = { stage: 'charging', level: 0 };
    charging.pressure = { stage: 'critical', level: .9 };
    charging.flow = { stage: 'surge', level: 1 };
    const pluggedIn = { ...base(), memoryPercent: 93, cpuPercent: 92, charging: true };
    const stressed = habitatStatus(charging, pluggedIn);
    expect(stressed.primary).toBe('pressure');
    expect(stressed.label).toBe('水色偏浑');
    expect(stressed.lines.join('\n')).toContain('正在回潮 · 已接电');
    // With every other dimension calm, charging still gets its own gentle label.
    const calm = habitatStatus({ ...charging, pressure: { stage: 'normal', level: 0 }, flow: { stage: 'calm', level: 0 } }, pluggedIn);
    expect(calm.primary).toBe('tide');
    expect(calm.label).toBe('正在回潮');
  });

  it('draws closed, half-open and open clam as three distinct sprites', () => {
    const pixels = (open: number) => Array.from(clamPixForOpen(open).data);
    expect(pixels(0.5)).not.toEqual(pixels(0));
    expect(pixels(0.5)).not.toEqual(pixels(1));
    expect(pixels(1)).not.toEqual(pixels(0));
  });

  it('combines flow, pressure, heat and tide multiplicatively for pace, depth and shelter weight', () => {
    const state = createHabitatState(0);
    state.flow = { stage: 'surge', level: 1 };
    state.heat = { stage: 'boiling', level: 1, source: 'sensor' };
    expect(creatureClimate(state, false).pace).toBeCloseTo(1.55 * .72, 5);
    expect(creatureClimate(state, false).depthBias).toBe(10);
    // Reduced motion multiplies by 0.30 and still respects the 0.30 floor.
    expect(creatureClimate(state, true).pace).toBeCloseTo(1.55 * .72 * .30, 5);
    // Pufferfish only take 60% of the flow push; turtles 40% and get 1.5× the heat depth.
    expect(creatureClimate(state, false, 'puffer').pace).toBeCloseTo((1 + .55 * .6) * .72, 5);
    expect(creatureClimate(state, false, 'turtle-green').pace).toBeCloseTo((1 + .55 * .4) * .72, 5);
    expect(creatureClimate(state, false, 'turtle-green').depthBias).toBe(15);
    // Memory critical + heat hot.
    const memoryHot = createHabitatState(0);
    memoryHot.pressure = { stage: 'critical', level: .9 };
    memoryHot.heat = { stage: 'hot', level: .7, source: 'thermal' };
    expect(creatureClimate(memoryHot, false).pace).toBeCloseTo(.90 * .85, 5);
    expect(creatureClimate(memoryHot, false).depthBias).toBe(9);
    expect(creatureClimate(memoryHot, false).shelterWeight).toBeCloseTo(3.1, 5);
    // Battery critical + CPU surge.
    const tideSurge = createHabitatState(0);
    tideSurge.flow = { stage: 'surge', level: 1 };
    tideSurge.tide = { stage: 'critical', level: 1 };
    expect(creatureClimate(tideSurge, false).pace).toBeCloseTo(1.55 * .82, 5);
    expect(creatureClimate(tideSurge, false).depthBias).toBe(8);
    expect(creatureClimate(tideSurge, false).shelterWeight).toBeCloseTo(1.6, 5);
  });
});

describe('hardware quotes H01–H24', () => {
  const snap = (changes: Partial<Snapshot> = {}): Snapshot => ({ ...blankSnapshot(), cpuPercent: 20, memoryPercent: 40, diskFreePercent: 50, batteryPercent: 80, charging: false, ...changes });
  const transition = (metric: 'flow' | 'pressure' | 'heat' | 'tide' | 'storage', from: string, to: string): HabitatTransition => {
    const state = createHabitatState(0);
    if (metric === 'flow') state.flow.stage = to as HabitatState['flow']['stage'];
    if (metric === 'pressure') state.pressure.stage = to as HabitatState['pressure']['stage'];
    if (metric === 'heat') state.heat = { stage: to as HabitatState['heat']['stage'], level: .8, source: 'sensor' };
    if (metric === 'tide') state.tide.stage = to as HabitatState['tide']['stage'];
    if (metric === 'storage') state.storage.stage = to as HabitatState['storage']['stage'];
    return { state, changes: [{ metric, from, to, severity: 1 }] };
  };

  it('picks the highest priority transition and respects the per-dimension cooldown', () => {
    const both: HabitatTransition = {
      state: { ...transition('heat', 'hot', 'boiling').state, flow: { stage: 'surge', level: 1 } },
      changes: [{ metric: 'flow', from: 'busy', to: 'surge', severity: 2 }, { metric: 'heat', from: 'hot', to: 'boiling', severity: 3 }],
    };
    const ctx = { now: 600_000, snapshot: snap({ deviceTempC: 94 }), state: both.state };
    expect(pickHardwareQuote(both, ctx)?.id).toBe('H04');
    expect(pickHardwareQuote(both, { ...ctx, lastByMetric: { heat: 590_000 } })).toMatchObject({ id: 'H10' });
    expect(pickHardwareQuote(both, { ...ctx, lastByMetric: { heat: 590_000, flow: 590_000 } })).toBeNull();
    expect(pickHardwareQuote(transition('heat', 'normal', 'warm'), ctx)?.id).toBe('H02');
    expect(pickHardwareQuote(transition('tide', 'normal', 'low'), { ...ctx, snapshot: snap({ batteryPercent: 18 }) })?.id).toBe('H16');
    expect(pickHardwareQuote(transition('storage', 'healthy', 'tight'), ctx)?.id).toBe('H20');
  });

  it('uses H05 immediately for thermal critical and H13 only after 15 seconds of pressure critical', () => {
    const pressure = transition('pressure', 'tight', 'critical');
    const pressureState: HabitatTransition = { state: { ...createHabitatState(0), pressure: { stage: 'critical', level: .9 } }, changes: [] };
    void pressure;
    const director = new HardwareQuoteDirector(0);
    const first = director.observe(pressureState, snap(), 10_000);
    expect(first.quote).toBeNull();
    expect(first.precise).toContain('内存 40%');
    const second = director.observe(pressureState, snap(), 15_000);
    expect(second.quote?.id).toBe('H13');
    const heatCritical = { state: { ...createHabitatState(0), heat: { stage: 'boiling' as const, level: 1, source: 'thermal' as const } }, changes: [{ metric: 'heat' as const, from: 'hot', to: 'boiling', severity: 3 }] };
    const hotDirector = new HardwareQuoteDirector(0);
    expect(hotDirector.observe(heatCritical, snap({ thermalState: 'critical' }), 10_000).quote?.id).toBe('H05');
  });

  it('waits 10 seconds after startup, then emits one deferred first transition', () => {
    const director = new HardwareQuoteDirector(0);
    const heat = transition('heat', 'normal', 'warm');
    const first = director.observe(heat, snap({ deviceTempC: 72 }), 5_000);
    expect(first.quote).toBeNull();
    const second = director.observe({ state: heat.state, changes: [] }, snap({ deviceTempC: 72 }), 10_000);
    expect(second.quote?.id).toBe('H02');
  });

  it('fires H18 on plug-in from low and H19 once when charge crosses 50%', () => {
    const director = new HardwareQuoteDirector(0);
    const plugged: HabitatTransition = { state: { ...createHabitatState(0), tide: { stage: 'charging', level: 0 } }, changes: [{ metric: 'tide', from: 'low', to: 'charging', severity: 0 }] };
    expect(director.observe(plugged, snap({ batteryPercent: 15, charging: true }), 10_000).quote?.id).toBe('H18');
    const crossing: HabitatTransition = { state: plugged.state, changes: [] };
    expect(director.observe(crossing, snap({ batteryPercent: 55, charging: true }), 15_000).quote?.id).toBe('H19');
    expect(director.observe(crossing, snap({ batteryPercent: 70, charging: true }), 20_000).quote).toBeNull();
  });

  it('emits H15 only when surge and heat have stayed together for 30 seconds', () => {
    const director = new HardwareQuoteDirector(0);
    const state: HabitatTransition = {
      state: { ...createHabitatState(0), flow: { stage: 'surge', level: 1 }, heat: { stage: 'boiling', level: 1, source: 'sensor' } },
      changes: [],
    };
    const ids: Array<string | undefined> = [];
    for (const t of [10_000, 15_000, 20_000, 25_000, 30_000, 35_000, 40_000]) ids.push(director.observe(state, snap({ deviceTempC: 92 }), t).quote?.id);
    expect(ids).toContain('H15');
  });
});

describe('habitat bubbles, budget caps and evolution independence', () => {
  const hot = (stage: HabitatState['heat']['stage'] = 'boiling'): HabitatState => ({
    ...createHabitatState(0),
    flow: { stage: 'surge', level: 1 }, pressure: { stage: 'critical', level: .9 },
    heat: { stage, level: stage === 'boiling' ? 1 : .7, source: 'sensor' }, tide: { stage: 'normal', level: 0 }, storage: { stage: 'healthy', level: 0 },
  });
  it('keeps the global pool under the hard cap while heat, pressure, feeding and clicks overlap', () => {
    const pond = new Pond(); pond.reset();
    for (let i = 0; i < 60 * 4; i++) pond.step(1 / 60, 'surge', DAY, false, hot());
    expect(pond.bubbles.length).toBeLessThanOrEqual(56);
    expect(pond.bubbles.filter(b => b.source === 'heat').length).toBeLessThanOrEqual(40);
    expect(pond.bubbles.filter(b => b.source === 'heat').length).toBeGreaterThan(8);
    // User gestures add bubbles without evicting other user bubbles and never exceed 64.
    for (let i = 0; i < 40; i++) { pond.tap(120 + i, 130); pond.feed(); }
    expect(pond.bubbles.length).toBeLessThanOrEqual(64);
    const user = pond.bubbles.filter(b => b.source === 'user');
    expect(user.length).toBeGreaterThan(0);
    pond.step(1 / 60, 'surge', DAY, false, hot());
    expect(pond.bubbles.filter(b => b.source === 'user').length).toBeGreaterThanOrEqual(user.length - 1);
    expect(pond.bubbles.length).toBeLessThanOrEqual(64);
  });
  it('caps bubbles at 24 under reduced motion while still showing a boiling water state', () => {
    const pond = new Pond(); pond.reset();
    pond.step(1 / 60, 'surge', DAY, true, hot());
    for (let i = 0; i < 300; i++) pond.step(1 / 60, 'surge', DAY, true, hot());
    expect(pond.bubbles.length).toBeLessThanOrEqual(24);
    expect(pond.bubbles.some(b => b.source === 'heat')).toBe(true);
  });
  it('surfaces heat bubbles into pop rings and never lets fish stop feeding or koi timers change', () => {
    const pond = new Pond(); pond.reset();
    pond.setKoiState(1234, false);
    let pops = 0;
    for (let i = 0; i < 60 * 5; i++) { pond.step(1 / 60, 'surge', DAY, false, hot()); pops = Math.max(pops, pond.pops.length); }
    expect(pops).toBeGreaterThan(0);
    expect(pond.koiInfo()?.seconds).toBe(1234);
    pond.feed();
    for (let i = 0; i < 60 * 3; i++) pond.step(1 / 60, 'surge', DAY, false, hot());
    expect(pond.pellets.length).toBeLessThan(1);
  });
});
