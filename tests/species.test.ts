import { describe, expect, it } from 'vitest';
import { Pond } from '../src/app/domain/pond';
import {
  ACHIEVEMENTS, SYSTEM_SPECIES, advanceOpenTime, allLatestSpecies, completeKoiAscension,
  condenseCreature, createCustomSpecies, customPackage, edgeEligibility, emptyState, evolveCreature,
  importCustomSpecies, initialCustomDraft, markFirstLaunch, migrateLegacy, publishCustomSpecies,
  normalizeCodexState, readyEvolutions, reconcileAchievements, recordCare, requirementProgress, selectEdge, speciesById, validateCustomSpecies,
  setGrowthFocus, sizeCap,
  type CodexState, type CustomDraft,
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

  it('backfills level and size for saves created before those fields existed', () => {
    const fresh = markFirstLaunch(emptyState(), DAY.toISOString(), 1).state;
    const old = JSON.parse(JSON.stringify(fresh)) as CodexState & { creatures: Record<string, unknown>[] };
    for (const creature of old.creatures) { Reflect.deleteProperty(creature, 'level'); Reflect.deleteProperty(creature, 'levelProgress'); Reflect.deleteProperty(creature, 'bodySize'); Reflect.deleteProperty(creature, 'dailySizeGain'); }
    old.creatures[0]!.growth = 70;
    const migrated = normalizeCodexState(old as unknown as CodexState);
    for (const creature of migrated.creatures) {
      expect(creature.level).toBeGreaterThanOrEqual(1);
      expect(creature.bodySize).toBeGreaterThanOrEqual(24);
      expect(creature.bodySize).toBeLessThanOrEqual(sizeCap(creature.level));
    }
    expect(migrated.creatures[0]!.level).toBeGreaterThanOrEqual(2);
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
  it('queues all ready tank residents in stable roster order without auto-picking branches', () => {
    let state = markFirstLaunch(emptyState(), DAY.toISOString(), 1).state;
    state = { ...state, creatures: state.creatures.map(item => (item.speciesId === 'clown' || item.speciesId === 'tangblue') ? { ...item, openSeconds: 900, growth: 40, level: 2 } : item) };
    const queue = readyEvolutions(state);
    expect(queue.map(item => item.creatureName)).toEqual(['小丑鱼', '蓝吊']);
    expect(queue.map(item => item.toName)).toEqual(['礁栖小丑鱼', '巡礁蓝吊']);
    // Puffer's branch is not selected yet, so readiness must not invent a route for it.
    const branched = { ...state, creatures: state.creatures.map(item => item.speciesId === 'puffer' ? { ...item, formId: 'spike', openSeconds: 2000, growth: 90, level: 3, bodySize: 60, traits: { vitality: 6, spirit: 6, affinity: 0 } } : item) };
    expect(readyEvolutions(branched).some(item => item.creatureName === '河豚')).toBe(false);
  });

  it('applies size grades to tank collision and pace without changing legacy residents that have no appearance', () => {
    const pond = new Pond({ mode: 'single', species: ['clown'] }); pond.reset();
    const baseSize = pond.fish[0]!.size, baseSpeed = pond.fish[0]!.speed;
    pond.setAppearances({ clown: { spriteId: 'test-small', name: '小浪', scale: .88 } });
    expect(pond.fish[0]!.size).toBeLessThan(baseSize);
    expect(pond.fish[0]!.speed).toBeGreaterThan(baseSpeed);
    pond.setAppearances({ clown: { spriteId: 'test-giant', name: '大浪', scale: 1.24 } });
    expect(pond.fish[0]!.size).toBeGreaterThan(baseSize);
    expect(pond.fish[0]!.speed).toBeLessThan(baseSpeed);
  });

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
    const ember = finals.find(edge => edge.to === 'ember')!, armor = finals.find(edge => edge.to === 'armor')!;
    expect(creature.level).toBeGreaterThanOrEqual(3);
    expect(creature.bodySize).toBeLessThan(60);
    expect(edgeEligibility(state, creature, ember).met).toBe(true);
    expect(edgeEligibility(state, creature, armor).met).toBe(false);
    expect(evolveCreature(state, creature.id, ember.id, DAY.toISOString()).reason).toBe('not-ready');
    state = selectEdge(state, creature.id, ember.id);
    creature = state.creatures.find(item => item.id === creature.id)!;
    expect(edgeEligibility(state, creature, ember).ready).toBe(true);
    const outcome = evolveCreature(state, creature.id, ember.id, DAY.toISOString());
    expect(outcome.evolved).toBe(true);
    expect(outcome.state.creatures.find(item => item.id === creature.id)!.formId).toBe('ember');
    expect(outcome.state.creatures.find(item => item.id === creature.id)!.level).toBeGreaterThanOrEqual(3);
    expect(outcome.state.creatures.find(item => item.id === creature.id)!.bodySize).toBeGreaterThanOrEqual(35);
    expect(outcome.state.stats.branches).toBe(1);
  });

  it('raises the body-size cap by level while daily care only moves size toward that cap', () => {
    let state = markFirstLaunch(emptyState(), DAY.toISOString(), 1).state;
    const id = state.creatures.find(item => item.speciesId === 'clown')!.id;
    let creature = state.creatures.find(item => item.id === id)!;
    expect(creature).toMatchObject({ level: 1, bodySize: 24 });
    expect(sizeCap(creature.level)).toBe(36);
    for (let i = 0; i < 10; i++) state = recordCare(state, 'feed', DAY).state;
    creature = state.creatures.find(item => item.id === id)!;
    expect(creature.level).toBeGreaterThanOrEqual(2);
    expect(creature.bodySize).toBeLessThanOrEqual(30);
    expect(creature.dailySizeGain).toBe(6);
    // The next day can fill toward the current cap but can never cross it.
    for (let i = 0; i < 6; i++) state = recordCare(state, 'feed', new Date('2026-12-26T10:00:00Z')).state;
    creature = state.creatures.find(item => item.id === id)!;
    expect(creature.bodySize).toBe(36);
    const capped = { ...state, creatures: state.creatures.map(item => item.id === id ? { ...item, level: 3, bodySize: 68, dailySizeGain: 0, dailyCare: 0, careDay: '2026-12-28' } : item) };
    const next = recordCare(capped, 'feed', new Date('2026-12-28T10:00:00Z')).state.creatures.find(item => item.id === id)!;
    expect(next.bodySize).toBe(68);
    expect(next.level).toBeLessThanOrEqual(3);
  });

  it('lets a sturdy puffer take the heavy route while blocking that branch for a compact one', () => {
    let state = markFirstLaunch(emptyState(), DAY.toISOString(), 1).state;
    let creature = state.creatures.find(item => item.speciesId === 'puffer')!;
    creature = { ...creature, formId: 'spike', openSeconds: 1500, level: 3, growth: 85, bodySize: 60, traits: { vitality: 6, spirit: 6, affinity: 2 } };
    state = { ...state, creatures: state.creatures.map(item => item.id === creature.id ? creature : item) };
    const edges = speciesById(state, 'puffer')!.edges.filter(edge => edge.choiceGroup === 'puffer-final');
    const armor = edges.find(edge => edge.to === 'armor')!, ember = edges.find(edge => edge.to === 'ember')!;
    expect(edgeEligibility(state, creature, armor).met).toBe(true);
    expect(edgeEligibility(state, creature, ember).met).toBe(false);
    state = selectEdge(state, creature.id, armor.id);
    const outcome = evolveCreature(state, creature.id, armor.id, DAY.toISOString());
    expect(outcome.evolved).toBe(true);
    expect(outcome.creature?.formId).toBe('armor');
    expect(outcome.creature?.bodySize).toBe(60);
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

  it('rejects contradictory or empty body-size conditions in authored routes', () => {
    const draft = customDraft();
    draft.edges[0]!.requirements.push({ kind: 'bodySize', min: 70, max: 50 });
    const errors = validateCustomSpecies(createCustomSpecies({ ...draft, id: 'bad-size' }, []));
    expect(errors.join('；')).toContain('体型下限不能高于上限');
    draft.edges[0]!.requirements = draft.edges[0]!.requirements.filter(item => item.kind !== 'bodySize');
    draft.edges[0]!.requirements.push({ kind: 'bodySize' });
    expect(validateCustomSpecies(createCustomSpecies({ ...draft, id: 'empty-size' }, [])).join('；')).toContain('至少需要下限或上限之一');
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
