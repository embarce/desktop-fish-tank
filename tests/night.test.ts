import { describe, expect, it } from 'vitest';
import { Pond, type PointerPresence } from '../src/app/domain/pond';
import type { NightClock } from '../src/app/domain/dayclock';
import { GATHER, GATHER_RADIUS, LAMP, LAMP_BOOST, LAMP_POOL, MAX_CURIOUS, MAX_CURIOUS_DEEP } from '../src/app/domain/interaction';

const NIGHT: NightClock = { mix: 1, tempo: 0.85, deep: false };
const DEEP: NightClock = { mix: 1, tempo: 0.7, deep: true };
const DAY: NightClock = { mix: 0, tempo: 1, deep: false };

const pointer = (x: number, y: number, state: PointerPresence['state'] = 'rest', speed = 0): PointerPresence =>
  ({ x, y, state, speed, inside: true, holdSeconds: 0, movedLx: 0 });

const gatherFish = (p: Pond) => p.fish.filter(f => f.mood === 'gather-light');

describe('night gather-light (趋光)', () => {
  it('recruits bold fish within 70 px after dark, capped at 3, and approaches the light slowly', () => {
    const p = new Pond(); p.reset();
    p.setPointer(pointer(160, 120));
    let maxCount = 0, minDistance = Infinity;
    for (let i = 0; i < 60 * 5; i++) {
      p.step(1 / 60, 'calm', NIGHT, false);
      const gathered = gatherFish(p);
      maxCount = Math.max(maxCount, gathered.length);
      for (const fish of gathered) {
        expect(fish.moodState?.kind).toBe('gather-light');
        expect(fish.moodState!.dist).toBeGreaterThanOrEqual(14);
        expect(fish.moodState!.dist).toBeLessThanOrEqual(20);
        const d = Math.hypot(fish.x - 160, fish.y - 120);
        minDistance = Math.min(minDistance, d);
        expect(d).toBeLessThanOrEqual(GATHER_RADIUS + 50);
      }
    }
    expect(maxCount).toBeGreaterThanOrEqual(1);
    expect(maxCount).toBeLessThanOrEqual(MAX_CURIOUS);
    expect(minDistance).toBeLessThan(32);
    for (const fish of p.fish) if (fish.mood === 'gather-light') expect(fish.id).not.toBe(1);
  });

  it('caps deep night at 2 gathered fish', () => {
    const p = new Pond(); p.reset();
    p.setPointer(pointer(160, 120));
    let maxCount = 0;
    for (let i = 0; i < 60 * 5; i++) {
      p.step(1 / 60, 'calm', DEEP, false);
      maxCount = Math.max(maxCount, gatherFish(p).length);
    }
    expect(maxCount).toBeGreaterThanOrEqual(1);
    expect(maxCount).toBeLessThanOrEqual(MAX_CURIOUS_DEEP);
  });

  it('does not run in daylight, with the lamp off, or in quiet mode', () => {
    const day = new Pond(); day.reset();
    day.setPointer(pointer(160, 120));
    for (let i = 0; i < 60 * 3; i++) day.step(1 / 60, 'calm', DAY, false);
    expect(gatherFish(day)).toHaveLength(0);

    const noLamp = new Pond(); noLamp.reset(); noLamp.setNightLamp(false);
    noLamp.setPointer(pointer(160, 120));
    for (let i = 0; i < 60 * 3; i++) { noLamp.step(1 / 60, 'calm', NIGHT, false); expect(gatherFish(noLamp)).toHaveLength(0); }

    const quiet = new Pond(); quiet.reset(); quiet.setQuiet(true);
    quiet.setPointer(pointer(160, 120));
    for (let i = 0; i < 60 * 3; i++) { quiet.step(1 / 60, 'calm', NIGHT, false); expect(gatherFish(quiet)).toHaveLength(0); }
  });

  it('fades after 12 s: no new gatherers join and the light empties out', () => {
    const p = new Pond(); p.reset();
    p.setPointer(pointer(160, 120));
    for (let i = 0; i < 60 * 22; i++) p.step(1 / 60, 'calm', NIGHT, false);
    for (let i = 0; i < 60 * 3; i++) {
      p.step(1 / 60, 'calm', NIGHT, false);
      expect(gatherFish(p)).toHaveLength(0);
    }
    expect(GATHER.fadeAfter).toBe(12);
  });

  it('a night dart only gives a quiet nudge: no startle, no annoyance, no shelter dash', () => {
    const p = new Pond(); p.reset();
    const fish = p.fish[1]!;
    p.setPointer(pointer(fish.x, fish.y, 'dart', 400));
    p.step(1 / 60, 'calm', NIGHT, false);
    expect(p.fish.every(f => f.startle === 0)).toBe(true);
    expect(p.fish.every(f => !f.hide)).toBe(true);
    expect(p.fish.some(f => (f.nudgeTtl ?? 0) > 0)).toBe(true);
    for (let round = 0; round < 3; round++) {
      p.setPointer(pointer(fish.x, fish.y, 'dart', 400));
      p.step(1 / 60, 'calm', NIGHT, false);
      p.setPointer(pointer(fish.x, fish.y, 'rest', 0));
      p.step(1 / 60, 'calm', NIGHT, false);
    }
    expect(p.pointerAnnoyed()).toBe(false);
  });

  it('pins gathered fish in place under reduced motion', () => {
    const p = new Pond(); p.reset();
    p.setPointer(pointer(160, 120));
    for (let i = 0; i < 60; i++) p.step(1 / 60, 'calm', NIGHT, true);
    const gathered = gatherFish(p);
    expect(gathered.length).toBeGreaterThan(0);
    const poses = gathered.map(f => ({ f, x: f.x, y: f.y }));
    for (let i = 0; i < 30; i++) p.step(1 / 60, 'calm', NIGHT, true);
    for (const pose of poses) { expect(pose.f.x).toBe(pose.x); expect(pose.f.y).toBe(pose.y); }
  });
});

describe('night glow: plankton, tails, ripples, bubbles, lamp boost', () => {
  it('drops glowing plankton at night and lights up the eater\'s tail for 20 s (at most 3 tails)', () => {
    const p = new Pond(); p.reset();
    for (let i = 0; i < 30; i++) p.step(1 / 60, 'calm', NIGHT, false);
    let sawGlowPellet = false, sawGlowingTail = false, maxGlowing = 0;
    for (let cycle = 0; cycle < 5; cycle++) {
      expect(p.feedPlankton()).toBe(true);
      expect(p.pellets.find(x => x.kind === 'plankton')?.glow).toBe(true);
      sawGlowPellet = true;
      for (let i = 0; i < 60 * 20; i++) {
        p.step(1 / 60, 'calm', NIGHT, false);
        const glowing = p.fish.filter(f => (f.glowTtl ?? 0) > 0);
        maxGlowing = Math.max(maxGlowing, glowing.length);
        if (glowing.some(f => f.glowTtl! > 19)) sawGlowingTail = true;
        if (!p.pellets.some(x => x.kind === 'plankton')) break;
      }
    }
    expect(sawGlowPellet).toBe(true);
    expect(sawGlowingTail).toBe(true);
    expect(maxGlowing).toBeGreaterThanOrEqual(1);
    expect(maxGlowing).toBeLessThanOrEqual(3);
    // Glowing tails fade away on their own.
    for (let i = 0; i < 60 * 21; i++) p.step(1 / 60, 'calm', NIGHT, false);
    expect(p.fish.every(f => (f.glowTtl ?? 0) === 0)).toBe(true);
    // Daytime plankton does not glow.
    const day = new Pond(); day.reset(); day.feedPlankton();
    expect(day.pellets[0]?.glow).toBe(false);
  });

  it('lights the tail only when the glowing plankton is actually eaten', () => {
    const p = new Pond(); p.reset();
    for (let i = 0; i < 30; i++) p.step(1 / 60, 'calm', NIGHT, false);
    p.feedPlankton();
    let eaten = false;
    for (let i = 0; i < 60 * 20 && !eaten; i++) {
      p.step(1 / 60, 'calm', NIGHT, false);
      eaten = p.drainEvents().some(e => e.kind === 'plankton-eaten');
    }
    expect(eaten).toBe(true);
    expect(p.fish.some(f => (f.glowTtl ?? 0) > 19)).toBe(true);
  });

  it('answers a night tap with a glowing ripple and glow bubble', () => {
    const p = new Pond(); p.reset();
    p.step(1 / 60, 'calm', NIGHT, false);
    p.tap(160, 140);
    expect(p.ripples.at(-1)?.glow).toBe(true);
    expect(p.bubbles.some(b => b.glow === true)).toBe(true);
    const day = new Pond(); day.reset();
    day.step(1 / 60, 'calm', DAY, false);
    day.tap(160, 140);
    expect(day.ripples.at(-1)?.glow).toBeUndefined();
    expect(day.bubbles.some(b => b.glow === true)).toBe(false);
  });

  it('greets at night with several firefly bubbles (one in deep night)', () => {
    const night = new Pond(); night.reset();
    const fish = night.fish[1]!;
    expect(night.greet(fish.id)).toBe('greeted');
    let maxGlow = 0;
    for (let i = 0; i < 120; i++) {
      night.step(1 / 60, 'calm', NIGHT, false);
      maxGlow = Math.max(maxGlow, night.bubbles.filter(b => b.glow && b.source === 'user').length);
    }
    expect(maxGlow).toBeGreaterThanOrEqual(2);
    expect(maxGlow).toBeLessThanOrEqual(3);

    const deep = new Pond(); deep.reset();
    const deepFish = deep.fish[1]!;
    expect(deep.greet(deepFish.id)).toBe('greeted');
    let deepMax = 0;
    for (let i = 0; i < 120; i++) {
      deep.step(1 / 60, 'calm', DEEP, false);
      deepMax = Math.max(deepMax, deep.bubbles.filter(b => b.glow && b.source === 'user').length);
    }
    expect(deepMax).toBe(1);
  });

  it('boosts the lamp for 60 s after a golden pellet is eaten and then decays back', () => {
    const p = new Pond(); p.reset();
    expect(p.lanternBoostRemaining()).toBe(0);
    p.lanternBoost();
    expect(p.lanternBoostRemaining()).toBe(LAMP_BOOST);
    for (let i = 0; i < 60; i++) p.step(1 / 60, 'calm', NIGHT, false);
    expect(p.lanternBoostRemaining()).toBeGreaterThan(58.9);
    expect(p.lanternBoostRemaining()).toBeLessThan(59.1);
    // A second boost only ever extends, never shortens.
    p.lanternBoost(10);
    expect(p.lanternBoostRemaining()).toBeGreaterThan(58.9);
    for (let i = 0; i < 60 * 60; i++) p.step(1 / 60, 'calm', NIGHT, false);
    expect(p.lanternBoostRemaining()).toBe(0);
  });
});

describe('night sail keeps everyone in the water', () => {
  it('never starts a loft excursion after dark and brings an existing one back down', () => {
    const p = new Pond(); p.reset();
    for (let i = 0; i < 60 * 120; i++) {
      p.step(1 / 60, 'calm', NIGHT, false);
      for (const fish of p.fish) {
        // Only a forced lift could exist; the night never starts one.
        if (fish.lift && !fish.lift.leaving && i > 1) throw new Error('night should not start a loft excursion');
      }
    }
    const fish = p.fish[0]!;
    fish.lift = { leaving: false, until: 1e9, dir: 1 };
    fish.y = -4;
    p.step(1 / 60, 'calm', NIGHT, false);
    expect(fish.lift?.leaving).toBe(true);
    for (let i = 0; i < 60 * 20 && fish.lift; i++) p.step(1 / 60, 'calm', NIGHT, false);
    expect(fish.lift).toBeNull();
    expect(fish.y).toBeGreaterThanOrEqual(30);
  });

  it('still allows daytime loft excursions', () => {
    const p = new Pond(); p.reset();
    let lifted = false;
    for (let i = 0; i < 60 * 90 && !lifted; i++) {
      p.step(1 / 60, 'calm', DAY, false);
      if (p.fish.some(f => !!f.lift)) lifted = true;
    }
    expect(lifted).toBe(true);
  });

  it('gathers toward the lamp light pool below the lamp instead of pinning fish to the top edge', () => {
    // The hanging lamp sits near the top edge; goals must lean toward a pool inside the water band.
    expect(LAMP_POOL.y).toBeGreaterThan(LAMP.y + 25);
    const p = new Pond(); p.reset();
    for (let i = 0; i < 60 * 30; i++) p.step(1 / 60, 'calm', NIGHT, false);
    let sumY = 0, count = 0, nearTop = 0;
    for (let i = 0; i < 60 * 60; i++) {
      p.step(1 / 60, 'calm', NIGHT, false);
      for (const fish of p.fish) {
        if (fish.lift || fish.hide || fish.leap) continue;
        sumY += fish.y; count++;
        if (fish.y < 96) nearTop++;
      }
    }
    const meanY = sumY / count;
    expect(meanY).toBeGreaterThan(108);
    expect(nearTop / count).toBeLessThan(0.2);
  });
});
