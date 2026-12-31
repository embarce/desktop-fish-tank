import { describe, expect, it } from 'vitest';
import { Pond } from '../src/app/domain/pond';
import type { NightClock } from '../src/app/domain/dayclock';
import { BEG_BUDGET, FED_BEG, FED_CAP, FED_LOOKUP, FED_QUESTION } from '../src/app/domain/interaction';
import { defaultEchoState, normalizeEchoState } from '../src/app/domain/focus';

const DAY: NightClock = { mix: 0, tempo: 1, deep: false };
const NIGHT: NightClock = { mix: 1, tempo: 0.85, deep: false };
const DEEP: NightClock = { mix: 1, tempo: 0.7, deep: true };

const feedingMood = (p: Pond) => p.fish.filter(f => f.moodState?.kind === 'lookup' || f.moodState?.kind === 'beg');

describe('feeding clock: look up and gather after long without food', () => {
  it('stays quiet for the first 20 visible minutes', () => {
    const p = new Pond(); p.reset();
    let touched = false;
    for (let i = 0; i < 60 * 60 * 19; i++) {
      p.step(1 / 60, 'calm', DAY, false);
      if (feedingMood(p).length || p.fish.some(f => f.mood === 'lookup' || f.mood === 'beg')) { touched = true; break; }
    }
    expect(touched).toBe(false);
    expect(p.fedAge()).toBeGreaterThan(19 * 60 - 1);
    expect(FED_CAP).toBe(21600);
  });

  it('looks up one fish at a time from 20 minutes on, with at least 180 s between starts', () => {
    const p = new Pond(); p.reset();
    p.setFedAge(FED_LOOKUP);
    const started: number[] = [];
    let prev = new Set<number>(); let maxConcurrent = 0, begs = 0;
    for (let i = 0; i < 60 * 60 * 23; i++) { // 20 min → 43 min (still level 1)
      p.step(1 / 60, 'calm', DAY, false);
      const now = new Set<number>();
      for (const f of p.fish) if (f.moodState?.kind === 'lookup') now.add(f.id);
      for (const id of now) if (!prev.has(id)) started.push((i + 1) / 60);
      maxConcurrent = Math.max(maxConcurrent, now.size);
      begs += p.fish.filter(f => f.moodState?.kind === 'beg').length;
      prev = now;
    }
    expect(started.length).toBeGreaterThanOrEqual(2);
    expect(maxConcurrent).toBeLessThanOrEqual(1);
    expect(begs).toBe(0);
    for (let i = 1; i < started.length; i++) expect(started[i]! - started[i - 1]!).toBeGreaterThanOrEqual(179.9);
    expect(BEG_BUDGET.lookupEvery).toBe(180);
  });

  it('gathers a small team at 46 minutes within 10 minutes, never longer than 5 s or 15 s per 10 minutes', () => {
    const p = new Pond(); p.reset();
    p.setFedAge(FED_QUESTION + 60); // 46 min → level 2
    let sceneStart: number | null = null, scenes = 0, maxFish = 0, totalSeconds = 0, longest = 0;
    for (let i = 0; i < 60 * 600; i++) {
      p.step(1 / 60, 'calm', DAY, false);
      const beg = p.fish.filter(f => f.moodState?.kind === 'beg');
      if (beg.length) {
        if (sceneStart === null) sceneStart = i / 60;
        maxFish = Math.max(maxFish, beg.length);
      } else if (sceneStart !== null) {
        const duration = i / 60 - sceneStart;
        scenes++; totalSeconds += duration; longest = Math.max(longest, duration);
        sceneStart = null;
      }
    }
    expect(scenes).toBeGreaterThanOrEqual(1);
    expect(maxFish).toBeGreaterThanOrEqual(2);
    expect(maxFish).toBeLessThanOrEqual(3);
    expect(longest).toBeLessThanOrEqual(5.05);
    expect(totalSeconds).toBeLessThanOrEqual(BEG_BUDGET.maxBegSecondsPer10Min + .05);
  });

  it('drops every look-up / beg within one second of feeding and resets the clock at the first bite', () => {
    const p = new Pond(); p.reset();
    p.setFedAge(FED_QUESTION + 60);
    let active = false;
    for (let i = 0; i < 60 * 300 && !active; i++) { p.step(1 / 60, 'calm', DAY, false); active = feedingMood(p).length > 0; }
    expect(active).toBe(true);
    p.feed(1);
    expect(feedingMood(p)).toHaveLength(0);
    let eatenAt = -1;
    for (let i = 0; i < 60 * 20 && eatenAt < 0; i++) { p.step(1 / 60, 'calm', DAY, false); if (p.pellets.length === 0) eatenAt = i; }
    expect(eatenAt).toBeGreaterThanOrEqual(0);
    expect(p.fedAge()).toBeLessThan(1.5);
    // No new performance for the next 19 minutes (the clock restarted at zero).
    let touched = false;
    for (let i = 0; i < 60 * 60 * 19; i++) {
      p.step(1 / 60, 'calm', DAY, false);
      if (feedingMood(p).length) { touched = true; break; }
    }
    expect(touched).toBe(false);
  });

  it('resets the clock even when only one pellet of a pinch is eaten', () => {
    const p = new Pond(); p.reset();
    p.setFedAge(50 * 60);
    p.feed(4);
    let firstBite = -1;
    for (let i = 0; i < 60 * 20 && firstBite < 0; i++) {
      p.step(1 / 60, 'calm', DAY, false);
      if (p.pellets.length < 4) firstBite = i;
    }
    expect(firstBite).toBeGreaterThanOrEqual(0);
    expect(p.fedAge()).toBeLessThan(.05);
  });

  it('answers a greeting with peering instead of a tail flick while looking up or begging', () => {
    const p = new Pond(); p.reset();
    p.setFedAge(FED_LOOKUP);
    let fish: Pond['fish'][number] | null = null;
    for (let i = 0; i < 60 * 200 && !fish; i++) {
      p.step(1 / 60, 'calm', DAY, false);
      fish = p.fish.find(f => f.moodState?.kind === 'lookup') ?? null;
    }
    expect(fish).not.toBeNull();
    const before = p.bubbles.length;
    expect(p.greet(fish!.id)).toBe('peering');
    expect(fish!.moodState?.kind).toBe('lookup');
    expect(p.bubbles.length).toBeGreaterThanOrEqual(before);

    const q = new Pond(); q.reset();
    q.setFedAge(FED_QUESTION + 60);
    let beggar: Pond['fish'][number] | null = null;
    for (let i = 0; i < 60 * 200 && !beggar; i++) {
      q.step(1 / 60, 'calm', DAY, false);
      beggar = q.fish.find(f => f.moodState?.kind === 'beg') ?? null;
    }
    expect(beggar).not.toBeNull();
    expect(q.greet(beggar!.id)).toBe('peering');
  });
});

describe('feeding clock: hop, deep night, reduced motion and rule invariance', () => {
  it('level 3 adds at most one tiny surface hop per scene, and deep night drops it', () => {
    const day = new Pond(); day.reset();
    day.setFedAge(FED_BEG + 60); // 101 min → level 3
    let scenes = 0, sceneActive = false, newPops = 0, prevPops = 0;
    for (let i = 0; i < 60 * 600; i++) {
      day.step(1 / 60, 'calm', DAY, false);
      if (day.pops.length > prevPops) newPops++;
      prevPops = day.pops.length;
      const beg = day.fish.some(f => f.moodState?.kind === 'beg');
      if (beg && !sceneActive) { sceneActive = true; scenes++; }
      else if (!beg && sceneActive) sceneActive = false;
    }
    expect(scenes).toBeGreaterThanOrEqual(1);
    expect(newPops).toBeGreaterThanOrEqual(1);
    expect(newPops).toBeLessThanOrEqual(scenes);

    const deep = new Pond(); deep.reset();
    deep.setFedAge(FED_BEG + 60);
    let deepScenes = 0, deepActive = false, deepPops = 0, deepPrev = 0;
    for (let i = 0; i < 60 * 240; i++) {
      deep.step(1 / 60, 'calm', DEEP, false);
      if (deep.pops.length > deepPrev) deepPops++;
      deepPrev = deep.pops.length;
      const beg = deep.fish.some(f => f.moodState?.kind === 'beg');
      if (beg && !deepActive) { deepActive = true; deepScenes++; }
      else if (!beg && deepActive) deepActive = false;
    }
    expect(deepScenes).toBeGreaterThanOrEqual(1);
    expect(deepPops).toBe(0);
  });

  it('under reduced motion look-up and beg stay in place with no hop and no nibble ripple', () => {
    const p = new Pond(); p.reset();
    p.setFedAge(FED_BEG + 60);
    const poses = new Map<number, { x: number; y: number }>();
    let sawFeeding = false, sawPinned = false, pops = 0, prevPops = 0, nibbleRipples = 0;
    for (let i = 0; i < 60 * 130; i++) {
      p.step(1 / 60, 'calm', DAY, true);
      if (p.pops.length > prevPops) pops++;
      prevPops = p.pops.length;
      for (const r of p.ripples) if (r.age < 2 / 60 && r.y === 62 && r.size === 5) nibbleRipples++;
      for (const f of p.fish) {
        const m = f.moodState;
        if (!m || (m.kind !== 'lookup' && m.kind !== 'beg')) { poses.delete(f.id); continue; }
        sawFeeding = true;
        if (m.pinned) {
          sawPinned = true;
          const first = poses.get(f.id);
          if (first) { expect(f.x).toBe(first.x); expect(f.y).toBe(first.y); }
          else poses.set(f.id, { x: f.x, y: f.y });
        }
      }
    }
    expect(sawFeeding).toBe(true);
    expect(sawPinned).toBe(true);
    expect(pops).toBe(0);
    expect(nibbleRipples).toBe(0);
  });

  it('never changes hunger, cruising or eating: five hours unfed matches a freshly fed tank exactly', () => {
    const a = new Pond(); a.reset();
    const b = new Pond(); b.reset(); b.setFedAge(5 * 3600);
    a.feed(4); b.feed(4);
    let diverged = false;
    for (let i = 0; i < 60 * 60; i++) {
      a.step(1 / 60, 'calm', DAY, false); b.step(1 / 60, 'calm', DAY, false);
      for (let k = 0; k < a.fish.length; k++) {
        const fa = a.fish[k]!, fb = b.fish[k]!;
        if (fa.x !== fb.x || fa.y !== fb.y || fa.speed !== fb.speed || fa.hunger !== fb.hunger) { diverged = true; break; }
      }
      if (diverged) break;
    }
    expect(diverged).toBe(false);
    expect(a.drainEvents().map(e => e.kind)).toEqual(b.drainEvents().map(e => e.kind));
    expect(a.pellets.length).toBe(b.pellets.length);
  });

  it('persists the feeding clock as one integer, caps at six hours, and does not fire on restore', () => {
    const p = new Pond(); p.reset();
    p.setFedAge(3600);
    expect(p.fedAge()).toBe(3600);
    for (let i = 0; i < 60; i++) p.step(1 / 60, 'calm', DAY, false);
    expect(p.fedAge()).toBeCloseTo(3601, 2);
    p.setFedAge(999999);
    expect(p.fedAge()).toBe(FED_CAP);
    const q = new Pond(); q.reset(); q.setFedAge(3600);
    let touched = false;
    for (let i = 0; i < 60 * 30; i++) {
      q.step(1 / 60, 'calm', DAY, false);
      if (feedingMood(q).length) { touched = true; break; }
    }
    expect(touched).toBe(false);
    expect(defaultEchoState().fedAgeSeconds).toBe(0);
    expect(normalizeEchoState({ fedAgeSeconds: 999999 }).fedAgeSeconds).toBe(21600);
    expect(normalizeEchoState({ fedAgeSeconds: -10 }).fedAgeSeconds).toBe(0);
    expect(normalizeEchoState({}).fedAgeSeconds).toBe(0);
    // A quiet hour under night sail still looks up once the clock passes 20 minutes.
    const n = new Pond(); n.reset(); n.setFedAge(3600);
    let nightLookup = false;
    for (let i = 0; i < 60 * 120 && !nightLookup; i++) {
      n.step(1 / 60, 'calm', NIGHT, false);
      nightLookup = n.fish.some(f => f.moodState?.kind === 'lookup' || f.moodState?.kind === 'beg');
    }
    expect(nightLookup).toBe(true);
  });
});
