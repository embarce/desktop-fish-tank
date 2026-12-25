import { describe, expect, it } from 'vitest';
import {
  ACHIEVEMENTS, SYSTEM_SPECIES, advanceOpenTime, allLatestSpecies, completeKoiAscension,
  condenseCreature, createCustomSpecies, customPackage, edgeEligibility, emptyState, evolveCreature,
  importCustomSpecies, initialCustomDraft, markFirstLaunch, migrateLegacy, publishCustomSpecies,
  reconcileAchievements, recordCare, requirementProgress, selectEdge, speciesById, validateCustomSpecies,
  setGrowthFocus,
  type CustomDraft,
} from '../src/app/domain/species';

const DAY = new Date('2026-12-25T10:00:00Z');

function readyBlob(): string {
  // Small valid PNG data URL used only as a bounded opaque string by the pure domain tests.
  return 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl2nXQAAAAASUVORK5CYII=';
}

function customDraft(): CustomDraft {
  return {
    ...initialCustomDraft('潮灯兽', [readyBlob(), readyBlob(), readyBlob()], 'hover-fish'),
    forms: [
      { id: 'origin', name: '微光幼体', description: '', art: { kind: 'custom', width: 16, height: 16, frames: [readyBlob(), readyBlob(), readyBlob()] } },
      { id: 'adult', name: '潮灯兽', description: '', art: { kind: 'custom', width: 24, height: 24, frames: [readyBlob(), readyBlob(), readyBlob()] } },
    ],
    edges: [{ id: 'origin-adult', from: 'origin', to: 'adult', label: '亮起潮灯', requirements: [{ kind: 'growth', value: 40 }] }],
  };
}

describe('species catalog and first launch', () => {
  it('ships the confirmed eight system lines, 28 forms and four branching species', () => {
    expect(SYSTEM_SPECIES).toHaveLength(8);
    expect(SYSTEM_SPECIES.reduce((sum, species) => sum + species.forms.length, 0)).toBe(28);
    const branching = SYSTEM_SPECIES.filter(species => new Set(species.edges.map(edge => edge.choiceGroup).filter(Boolean)).size > 0);
    expect(branching.map(species => species.id).sort()).toEqual(['octo-coral', 'puffer', 'seahorse-line', 'turtle-green']);
  });

  it('keeps a new tank stocked while leaving expansion species achievement-gated', () => {
    const started = markFirstLaunch(emptyState(), DAY.toISOString(), 1);
    expect(started.state.creatures).toHaveLength(5);
    expect(started.state.creatures.every(creature => creature.inTank)).toBe(true);
    expect(started.state.unlockedSpecies).toEqual(expect.arrayContaining(['clown', 'tangblue', 'puffer', 'angel', 'koi']));
    expect(started.state.unlockedSpecies).not.toContain('turtle-green');
    expect(started.state.unlockedSpecies).not.toContain('octo-coral');
    expect(started.state.unlockedAchievements['first-open']).toBe(DAY.toISOString());
  });

  it('migrates every old access path without asking players to earn it again', () => {
    const state = migrateLegacy({
      selection: { mode: 'school', species: ['clown', 'tangblue', 'tangyellow', 'puffer', 'angel', 'koi'] },
      koiSeconds: 1000, dragonUnlocked: false, openDays: 9, totalOpenSeconds: 3600, now: DAY.toISOString(),
    });
    expect(state.legacyMigrated).toBe(true);
    expect(state.unlockedSpecies).toEqual(expect.arrayContaining(SYSTEM_SPECIES.map(species => species.id)));
    const koi = state.creatures.find(creature => creature.speciesId === 'koi');
    expect(koi).toMatchObject({ openSeconds: 1000, formId: 'carp', inTank: true });
    expect(state.unlockedAchievements['companion-hour']).toBeTruthy();
  });

  it('preserves a completed koi history even when the old tank had switched to the dragon alone', () => {
    const state = migrateLegacy({ selection: { mode: 'single', species: ['dragon'] }, koiSeconds: 0, dragonUnlocked: true, now: DAY.toISOString() });
    const koi = state.creatures.find(creature => creature.speciesId === 'koi');
    expect(koi?.status).toBe('completed');
    expect(koi?.history).toHaveLength(1);
  });
});

describe('care, growth and achievements', () => {
  it('freezes off-tank residents and shares open-tank time only with active residents', () => {
    let state = markFirstLaunch(emptyState(), DAY.toISOString(), 1).state;
    const resting = state.creatures[0]!;
    state.creatures.push({ ...resting, id: 'resting', name: '待机', inTank: false, status: 'resting' });
    const advanced = advanceOpenTime(state, 600, DAY, 1).state;
    const active = advanced.creatures[0]!;
    const waiting = advanced.creatures.find(creature => creature.id === 'resting')!;
    expect(active.openSeconds).toBe(600);
    expect(active.growth).toBeCloseTo(10, 5);
    expect(waiting.openSeconds).toBe(0);
    expect(waiting.growth).toBe(0);
  });

  it('caps daily care without punishing extra interaction', () => {
    let state = markFirstLaunch(emptyState(), DAY.toISOString(), 1).state;
    for (let i = 0; i < 10; i++) state = recordCare(state, 'feed', DAY).state;
    expect(state.creatures[0]!.dailyCare).toBe(6);
    expect(state.creatures[0]!.traits.vitality).toBe(6);
    expect(state.creatures[0]!.care.fullness).toBe(100);
    expect(state.stats.feeds).toBe(10);
    expect(recordCare(state, 'feed', DAY).reason).toBe('capped');
  });

  it('turns a growth focus into a small care bonus without locking branches', () => {
    let state = markFirstLaunch(emptyState(), DAY.toISOString(), 1).state;
    const creature = state.creatures[0]!;
    state = setGrowthFocus(state, creature.id, 'vitality');
    state = { ...state, creatures: state.creatures.map(item => item.id === creature.id ? { ...item, growth: 0, dailyGrowth: 0, dailyCare: 0, careDay: '2026-12-25', focus: 'vitality' } : item) };
    state = recordCare(state, 'feed', DAY, { openDays: 1 }).state;
    const fed = state.creatures.find(item => item.id === creature.id)!;
    expect(fed.dailyGrowth).toBe(5);
    expect(fed.traits.vitality).toBe(1);
    expect(fed.focus).toBe('vitality');
  });

  it('unlocks achievements idempotently and grants species in the same reducer', () => {
    let state = markFirstLaunch(emptyState(), DAY.toISOString(), 1).state;
    state = advanceOpenTime(state, 3600, DAY, 2).state;
    expect(state.unlockedAchievements['companion-hour']).toBeTruthy();
    expect(state.unlockedSpecies).toContain('turtle-green');
    const again = reconcileAchievements(state, new Date(DAY.getTime() + 5000).toISOString()).state;
    expect(again.unlockedAchievements['companion-hour']).toBe(state.unlockedAchievements['companion-hour']);
    expect(ACHIEVEMENTS.filter(item => item.rewardSpeciesIds.includes('turtle-green'))).toHaveLength(1);
  });
});

describe('evolution rules', () => {
  it('shows exact progress and does not let a branch auto-pick itself', () => {
    let state = markFirstLaunch(emptyState(), DAY.toISOString(), 1).state;
    let creature = state.creatures.find(item => item.speciesId === 'puffer')!;
    state = advanceOpenTime(state, 720, DAY, 1).state;
    creature = state.creatures.find(item => item.id === creature.id)!;
    for (let i = 0; i < 6; i++) state = recordCare(state, 'feed', DAY).state;
    creature = state.creatures.find(item => item.id === creature.id)!;
    const young = edgeEligibility(state, creature, speciesById(state, 'puffer')!.edges[0]!);
    expect(young.met).toBe(true);
    const youngOutcome = evolveCreature(state, creature.id, speciesById(state, 'puffer')!.edges[0]!.id, DAY.toISOString());
    expect(youngOutcome.evolved).toBe(true);
    state = youngOutcome.state;
    creature = state.creatures.find(item => item.id === creature.id)!;
    for (let i = 0; i < 6; i++) state = recordCare(state, 'feed', new Date('2026-12-26T10:00:00Z')).state;
    for (let i = 0; i < 6; i++) state = recordCare(state, 'habitat', new Date('2026-12-27T10:00:00Z')).state;
    state = advanceOpenTime(state, 3600, new Date('2026-12-27T10:00:00Z'), 1).state;
    creature = state.creatures.find(item => item.id === creature.id)!;
    const finals = speciesById(state, 'puffer')!.edges.filter(item => item.choiceGroup === 'puffer-final');
    expect(finals.every(edge => edgeEligibility(state, creature, edge).met)).toBe(true);
    expect(evolveCreature(state, creature.id, finals[0]!.id, DAY.toISOString()).reason).toBe('not-ready');
    state = selectEdge(state, creature.id, finals[0]!.id);
    creature = state.creatures.find(item => item.id === creature.id)!;
    expect(edgeEligibility(state, creature, finals[0]!).ready).toBe(true);
    const outcome = evolveCreature(state, creature.id, finals[0]!.id, DAY.toISOString());
    expect(outcome.evolved).toBe(true);
    expect(outcome.state.creatures.find(item => item.id === creature.id)!.formId).toBe('ember');
    expect(outcome.state.stats.branches).toBe(1);
  });

  it('reports a clear requirement and treats solid growth as sufficient for linear species', () => {
    let state = markFirstLaunch(emptyState(), DAY.toISOString(), 1).state;
    const creature = state.creatures.find(item => item.speciesId === 'clown')!;
    const edge = speciesById(state, 'clown')!.edges[0]!;
    const before = requirementProgress(state, creature, edge.requirements[0]!);
    expect(before).toMatchObject({ current: 0, target: 480, met: false });
    state = advanceOpenTime(state, 600, DAY, 1).state;
    for (let i = 0; i < 6; i++) state = recordCare(state, 'habitat', DAY).state;
    const after = state.creatures.find(item => item.id === creature.id)!;
    expect(edgeEligibility(state, after, edge).met).toBe(true);
    expect(evolveCreature(state, creature.id, edge.id, DAY.toISOString()).evolved).toBe(true);
  });

  it('keeps koi stages automatic and completes the dragon gate only through its special effect', () => {
    let state = markFirstLaunch(emptyState(), DAY.toISOString(), 1).state;
    const koiId = state.creatures.find(item => item.speciesId === 'koi')!.id;
    state = advanceOpenTime(state, 3600, DAY, 1, 3600).state;
    const koi = state.creatures.find(item => item.id === koiId)!;
    expect(koi.formId).toBe('gold');
    const edge = speciesById(state, 'koi')!.edges[0]!;
    expect(edgeEligibility(state, koi, edge).met).toBe(true);
    expect(edgeEligibility(state, koi, edge).ready).toBe(false);
    expect(evolveCreature(state, koiId, edge.id, DAY.toISOString()).reason).toBe('special');
    const completed = completeKoiAscension(state, DAY.toISOString()).state;
    expect(completed.creatures.find(item => item.id === koiId)!.status).toBe('completed');
  });
});

describe('custom species workshop', () => {
  it('creates a linear custom species and validates every resource locally', () => {
    let state = markFirstLaunch(emptyState(), DAY.toISOString(), 1).state;
    const draft = customDraft();
    const preview = createCustomSpecies({ ...draft, id: 'custom-1' }, []);
    expect(validateCustomSpecies(preview)).toEqual([]);
    const published = publishCustomSpecies(state, draft, DAY.toISOString());
    expect(published.errors).toEqual([]);
    expect(published.species?.version).toBe(1);
    expect(published.state.unlockedSpecies).toContain(published.species!.id);
    expect(published.state.unlockedAchievements['first-species']).toBeTruthy();
    state = published.state;
    const condensed = condenseCreature(state, published.species!.id, '小灯', DAY.toISOString());
    expect(condensed.creature?.formId).toBe('origin');
  });

  it('rejects scripts-shaped PNG payloads, cycles and unreachable forms', () => {
    const draft = customDraft();
    draft.forms[0]!.art.kind === 'custom' && (draft.forms[0]!.art.frames[0] = 'javascript:alert(1)');
    draft.edges.push({ id: 'loop', from: 'adult', to: 'origin', label: '回到起点', requirements: [] });
    draft.forms.push({ id: 'lost', name: '孤岛', description: '', art: { kind: 'custom', width: 16, height: 16, frames: [readyBlob(), readyBlob(), readyBlob()] } });
    const errors = validateCustomSpecies(createCustomSpecies({ ...draft, id: 'bad' }, []));
    expect(errors.join('；')).toContain('PNG 帧');
    expect(errors.join('；')).toContain('无法从起点到达');
  });

  it('publishes immutable versions and roundtrips the export package after validation', () => {
    let state = markFirstLaunch(emptyState(), DAY.toISOString(), 1).state;
    const first = publishCustomSpecies(state, customDraft(), DAY.toISOString());
    state = first.state;
    const exportText = customPackage(first.species!);
    const imported = importCustomSpecies(emptyState(), JSON.parse(exportText), DAY.toISOString());
    expect(imported.errors).toEqual([]);
    expect(imported.species?.version).toBe(1);
    const second = publishCustomSpecies(state, { ...customDraft(), id: first.species!.id, description: '第二版' }, DAY.toISOString());
    expect(second.species?.version).toBe(2);
    expect(allLatestSpecies(second.state).find(item => item.id === first.species!.id)?.description).toBe('第二版');
    expect(second.state.customSpecies.filter(item => item.id === first.species!.id)).toHaveLength(2);
  });
});
