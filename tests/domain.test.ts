import { describe, expect, it } from 'vitest';
import { blankSnapshot, fixed, nextMode, reading, tide, viewScale } from '../src/app/domain/tide';
import { creatureFrame, PELLET_LAND_Y, Pond, SWIM } from '../src/app/domain/pond';
import { clampResidentSelection, DEFAULT_FISH_ROSTER, DEFAULT_RESIDENT_SELECTION, DEFAULT_RESIDENT_ROSTER, MAX_MIXED_SPECIES, residentRoster, residentSelectionFromTheme, RESIDENT_SPECIES, SPECIES_GROUPS, type ResidentSelection } from '../src/app/domain/model';
import { creatureDesign, creaturePix } from '../src/app/theme/art';
import { clearDockPosition, layerControl } from '../src/app/domain/ponder';
import { PILLARS, SPOTS, SPOT_BY_ID } from '../src/app/domain/scenery';
import { BLESSINGS, koiCountdownText, koiQualified, koiStage, koiYoungText, pickBlessing } from '../src/app/domain/ascension';
import { formatClock, formatDuration, localDay, rollCompanionDay, tickCompanion } from '../src/app/domain/companion';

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
    expect(viewScale('shelved', 1, 0.5)).toBe(0.5);
    expect(viewScale('float', 1, 0.5)).toBe(1);
    expect(viewScale('float', 0.5, 0.5)).toBe(0.5);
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
  it('clear water starts with no pellets and a fresh school: nine fish plus the dragon-seed koi, no dragon yet', () => { const p = new Pond(); p.reset(); expect(p.pellets).toHaveLength(0); expect(p.fish).toHaveLength(10); expect(new Set(p.fish.map(f => f.kind)).size).toBe(6); expect(p.fish.filter(f => f.kind === 'koi')).toHaveLength(1); expect(p.fish.filter(f => f.kind === 'dragon')).toHaveLength(0); expect(p.bubbles).toHaveLength(0); expect(p.sparks).toHaveLength(0); });
  it('swims in smooth arcs with burst-and-coast pacing and personal space', () => {
    const p = new Pond(); p.reset(); const dt = 1 / 60;
    const prevAngle = p.fish.map(f => f.angle); const prevDir = p.fish.map(f => f.dir);
    const speeds = p.fish.map(() => [] as number[]); const flips = p.fish.map(() => 0);
    const maxSteps = p.fish.map(() => 0); let minSep = Infinity;
    for (let i = 0; i < 3600; i++) {
      p.step(dt, 'calm', false, false);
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
    const p = new Pond({ mode: 'school', species: ['clown', 'tangblue', 'tangyellow', 'puffer', 'angel', 'dragon'] }, true); p.reset();
    // The nine-fish school plus the unlocked guardian dragon 阿曜.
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
    // The koi is appended after the school and does not count toward the mixed cap.
    p.setResidents({ mode: 'school', species: ['clown', 'koi'] });
    expect(p.fish.filter(f => f.kind === 'clown')).toHaveLength(6);
    expect(p.fish.filter(f => f.kind === 'koi')).toHaveLength(1);
    p.setResidents({ mode: 'school', species: ['koi'] });
    expect(p.fish.map(f => f.kind)).toEqual(['koi']);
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
    const p = new Pond({ mode: 'single', species: ['dragon'] }, true); p.reset();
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
    expect(DEFAULT_RESIDENT_ROSTER).toEqual([...DEFAULT_FISH_ROSTER, 'koi']);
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
    expect(residentSelectionFromTheme('dragon')).toEqual({ mode: 'school', species: ['clown', 'tangblue', 'tangyellow', 'puffer', 'angel', 'dragon'] });
    // The koi is exempt from the mixed cap and is appended after the school.
    expect(clampResidentSelection({ mode: 'school', species: ['clown', 'tangblue', 'tangyellow', 'puffer', 'angel', 'dragon', 'koi'] })).toEqual({ mode: 'school', species: ['clown', 'tangblue', 'tangyellow', 'puffer', 'angel', 'dragon', 'koi'] });
    expect(residentRoster({ mode: 'school', species: ['koi'] })).toEqual(['koi']);
    expect(residentRoster({ mode: 'school', species: ['clown', 'koi'] })).toEqual([...Array<string>(6).fill('clown'), 'koi']);
    // A locked guardian dragon is ignored.
    expect(residentRoster({ mode: 'school', species: ['clown', 'dragon'] }, false)).toEqual(Array<string>(6).fill('clown'));
    expect(residentRoster({ mode: 'single', species: ['dragon'] }, false)).toEqual([...DEFAULT_RESIDENT_ROSTER]);
  });
});

describe('scenery spots: hiding, kelp, cave and occupancy', () => {
  const stepFor = (pond: Pond, seconds: number, tempo: 'calm' | 'busy' | 'surge' = 'calm', asleep = false): void => {
    const dt = 1 / 60;
    for (let i = 0; i < Math.round(seconds * 60); i++) pond.step(dt, tempo, asleep, false);
  };
  const stepUntil = (pond: Pond, done: () => boolean, maxSeconds: number, asleep = false): boolean => {
    const dt = 1 / 60;
    for (let i = 0; i < Math.round(maxSeconds * 60); i++) {
      if (done()) return true;
      pond.step(dt, 'calm', asleep, false);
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

  it('tucks residents into the cave, kelp and coral at night and lets them out in the morning', () => {
    const pond = new Pond(); pond.reset();
    stepFor(pond, 25, 'calm', true);
    for (const spot of SPOTS) {
      const occupant = pond.spotOccupant(spot.id);
      expect(occupant, spot.id).not.toBeNull();
      expect(occupant!.hide).toMatchObject({ mode: 'sleep', phase: 'inside' });
      expect([occupant!.x, occupant!.y]).toEqual(spot.anchor);
    }
    expect(pond.fish.every(f => f.stage === 'asleep' && f.y > 165 && f.speed < 16)).toBe(true);
    // poking a sleeper only earns a sleepy bubble; nobody is chased out of bed
    expect(pond.tap(164, 224)).toMatchObject({ kind: 'spot', spot: 'cave', action: 'sleeping' });
    expect(pond.spotOccupant('cave')).not.toBeNull();
    // morning: everyone slips back out and the spots are free again
    expect(stepUntil(pond, () => SPOTS.every(s => pond.spotOccupant(s.id) === null) && pond.fish.every(f => f.hide === null), 20)).toBe(true);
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
      if (!outcome) pond.step(1 / 60, 'calm', false, false);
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
    expect(pond.fish).toHaveLength(6);
    expect(pond.fish.every(f => f.kind === 'swimmer-whale')).toBe(true);
    pond.setResidents({ mode: 'school', species: ['swimmer-blue', 'swimmer-whale'] });
    expect(pond.fish).toHaveLength(9);
    expect(pond.fish.filter(f => f.kind === 'swimmer-whale')).toHaveLength(4);
    expect(pond.fish.filter(f => f.kind === 'swimmer-blue')).toHaveLength(5);
    pond.tap(160, 140); pond.feed();
    for (let i = 0; i < 600; i++) {
      pond.step(1 / 60, 'calm', false, false);
      for (const f of pond.fish) {
        expect(Number.isFinite(f.x + f.y + f.angle + f.speed)).toBe(true);
        expect(f.x).toBeGreaterThanOrEqual(SWIM.xMin); expect(f.x).toBeLessThanOrEqual(SWIM.xMax);
        expect(f.y).toBeGreaterThanOrEqual(SWIM.yMin); expect(f.y).toBeLessThanOrEqual(SWIM.yMax);
      }
    }
    expect(pond.pellets.length).toBeLessThan(4);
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
      for (let i = 0; i < 120; i++) pond.step(dt, 'calm', false, false);
      let prev = pond.dragonSpine()!.map(n => ({ x: n.x, y: n.y }));
      let worst = 0, headStep = 0;
      for (let i = 0; i < 60 * 30; i++) {
        pond.step(dt, 'calm', false, false);
        const nodes = pond.dragonSpine()!;
        nodes.forEach((n, k) => {
          const step = Math.hypot(n.x - prev[k]!.x, n.y - prev[k]!.y);
          if (k === 0) headStep = Math.max(headStep, step); else worst = Math.max(worst, step);
        });
        prev = nodes.map(n => ({ x: n.x, y: n.y }));
      }
      // (a travelling wave makes the tail swing a little wider than the head; the spin bug was 6–10×)
      expect(worst, `coilIn=${coilIn}`).toBeLessThan(headStep * 2.5);
    }
  });
  it('answers a tapped pillar by wrapping it, with part of the body hidden behind the column', () => {
    const pond = new Pond({ mode: 'single', species: ['dragon'] }, true); pond.reset();
    const dragon = pond.fish[0]!; const body = dragon.dragon!;
    const pillar = PILLARS[0]!;
    expect(pond.dragonSpine()).toHaveLength(76);
    expect(pond.focusNearest(pillar.x, 150)).toMatchObject({ name: pillar.label, latin: pillar.latin });
    expect(pond.tap(pillar.x, 150)).toMatchObject({ kind: 'pillar', pillar: pillar.id, action: 'summoned' });
    expect(body.coil).toMatchObject({ pillar: 0 });
    const theta0 = body.coil!.theta;
    let behind = 0, front = 0, turns = 0, closest = Infinity;
    for (let i = 0; i < 60 * 14; i++) {
      pond.step(dt, 'calm', false, false);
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
  it('goes looking for a pillar on its own, lets go again, and only a dragon in the tank answers', () => {
    const pond = new Pond({ mode: 'single', species: ['dragon'] }, true); pond.reset();
    const body = pond.fish[0]!.dragon!;
    body.coilIn = .05;
    let coiled = false, released = false;
    for (let i = 0; i < 60 * 40; i++) {
      pond.step(dt, 'calm', false, false);
      if (body.coil) coiled = true; else if (coiled) released = true;
    }
    expect(coiled).toBe(true); expect(released).toBe(true);
    expect(body.wraps).toBeGreaterThanOrEqual(1);
    // a school without the guardian dragon: the pillar only ripples
    pond.setResidents({ mode: 'single', species: ['clown'] });
    expect(pond.dragonSpine()).toBeNull();
    expect(pond.tap(PILLARS[1]!.x, 150)).toMatchObject({ kind: 'pillar', pillar: PILLARS[1]!.id, action: 'none' });
    // bedtime: the dragon coils around a pillar to sleep, and a tap on the pillar does not wake it
    const night = new Pond({ mode: 'single', species: ['dragon'] }, true); night.reset();
    for (let i = 0; i < 180; i++) night.step(dt, 'calm', true, false);
    expect(night.fish[0]!.dragon!.coil).not.toBeNull();
    expect(night.tap(PILLARS[0]!.x, 150)).toMatchObject({ kind: 'pillar', action: 'sleeping' });
    expect(night.fish[0]!.dragon!.coil?.phase).toBe('wrap');
  });
  it('sleeps coiled around a pillar all night instead of circling below it, then lets go in the morning', () => {
    const pond = new Pond({ mode: 'single', species: ['dragon'] }, true); pond.reset();
    const dragon = pond.fish[0]!; const body = dragon.dragon!;
    pond.step(dt, 'calm', true, false);
    // At bedtime the roost starts at the foot of a pillar and winds upward.
    expect(body.coil).not.toBeNull();
    expect(body.coil).toMatchObject({ phase: 'wrap', dir: 1, roost: true });
    const pillar = PILLARS[body.coil!.pillar]!;
    expect(body.coil!.y).toBeGreaterThanOrEqual(Math.min(pillar.bottom - 14, 225) - .01);
    const startY = body.coil!.y;
    for (let i = 0; i < 60 * 60; i++) pond.step(dt, 'calm', true, false);
    expect(body.coil).not.toBeNull();
    expect(body.coil!.phase).toBe('rest');
    const nodes = pond.dragonSpine()!;
    // Part of the body hides behind the column and part wraps in front of it.
    expect(nodes.filter(n => n.z < 0).length).toBeGreaterThan(8);
    expect(nodes.filter(n => n.z >= 0).length).toBeGreaterThan(8);
    // It climbed from the foot: the head rests in the upper half of the pillar, above the tail.
    expect(startY - dragon.y).toBeGreaterThan(70);
    expect(dragon.y).toBeLessThan((pillar.top + pillar.bottom) / 2);
    expect(dragon.y).toBeGreaterThan(pillar.top);
    expect(nodes[0]!.y).toBeLessThan(nodes[nodes.length - 1]!.y - 40);
    expect(Math.abs(dragon.x - pillar.x)).toBeLessThan(pillar.halfWidth + 12);
    // The roost holds through the whole night: no release, no drifting away.
    const restY = dragon.y, restX = dragon.x;
    for (let i = 0; i < 60 * 120; i++) pond.step(dt, 'calm', true, false);
    expect(body.coil?.phase).toBe('rest');
    expect(dragon.x).toBe(restX); expect(dragon.y).toBe(restY);
    // Morning: it wakes, lingers on the pillar for a few breaths, then swims off.
    let released = false;
    for (let i = 0; i < 60 * 25; i++) { pond.step(dt, 'calm', false, false); if (!body.coil) { released = true; break; } }
    expect(released).toBe(true);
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
      pond.step(1 / 60, 'calm', false, false);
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
    for (let i = 0; i < 30; i++) pond.step(1 / 60, 'calm', false, false);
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
  it('lets a sleeping koi leap at night and keeps the default lanes for the nine fish', () => {
    const pond = new Pond(); pond.reset();
    const lanes = pond.fish.filter(f => f.kind !== 'koi').map(f => [f.hx, f.hy]);
    expect(lanes).toEqual([[104, 132], [138, 108], [116, 166], [178, 112], [210, 146], [84, 108], [244, 122], [204, 172], [158, 144]]);
    pond.setKoiState(60 * 60, false); pond.drainEvents();
    for (let i = 0; i < 60 * 30; i++) pond.step(1 / 60, 'calm', true, false);
    expect(pond.beginGateLeap()).toMatchObject({ kind: 'gate', action: 'leap' });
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
