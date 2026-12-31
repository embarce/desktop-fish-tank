import { describe, expect, it } from 'vitest';
import { Pond, type PointerPresence } from '../src/app/domain/pond';
import type { NightClock } from '../src/app/domain/dayclock';
import { DART, EVAL_RADIUS, GREET, MAX_CURIOUS } from '../src/app/domain/interaction';

const DAY: NightClock = { mix: 0, tempo: 1, deep: false };

const pointer = (x: number, y: number, state: PointerPresence['state'] = 'rest', speed = 0): PointerPresence =>
  ({ x, y, state, speed, inside: true, holdSeconds: 0, movedLx: 0 });

const step = (pond: Pond, seconds: number, reduced = false, clock = DAY): void => {
  const frames = Math.round(seconds * 60);
  for (let i = 0; i < frames; i++) pond.step(1 / 60, 'calm', clock, reduced);
};

const curiousFish = (pond: Pond) => pond.fish.filter(f => f.mood === 'curious');
const escortFish = (pond: Pond) => pond.fish.filter(f => f.mood === 'escort');

describe('pointer curiosity: rest = curious, hold budget, habituation', () => {
  it('recruits only bold fish within 90 px after resting 0.4 s, capped by MAX_CURIOUS', () => {
    const p = new Pond(); p.reset();
    p.setPointer(pointer(160, 120));
    step(p, 0.2);
    expect(curiousFish(p)).toHaveLength(0);
    step(p, 2.2);
    const curious = curiousFish(p);
    expect(curious.length).toBeGreaterThanOrEqual(1);
    expect(curious.length).toBeLessThanOrEqual(MAX_CURIOUS);
    for (const fish of curious) {
      expect(fish.moodState?.kind).toBe('curious');
      expect(fish.id).not.toBe(1); // id 1 is too shy (boldness 0.348 < 0.35)
      expect(Math.hypot(fish.x - 160, fish.y - 120)).toBeLessThanOrEqual(EVAL_RADIUS + 30);
    }
    // Every curious fish holds a perch point 16–24 px away from the pointer.
    for (const fish of curious) expect(fish.moodState!.dist).toBeGreaterThanOrEqual(16);
    for (const fish of curious) expect(fish.moodState!.dist).toBeLessThanOrEqual(24);
  });

  it('approaches and then perches near the pointer before drifting away', () => {
    const p = new Pond(); p.reset();
    p.setPointer(pointer(160, 120));
    let minDistance = Infinity, sawPerch = false, sawLeave = false;
    for (let i = 0; i < 60 * 26; i++) {
      p.step(1 / 60, 'calm', DAY, false);
      for (const fish of p.fish) {
        if (fish.mood !== 'curious') continue;
        minDistance = Math.min(minDistance, Math.hypot(fish.x - 160, fish.y - 120));
        if (fish.moodState?.phase === 'perch') sawPerch = true;
        if (fish.moodState?.phase === 'leave') sawLeave = true;
      }
    }
    expect(sawPerch).toBe(true);
    expect(sawLeave).toBe(true);
    expect(minDistance).toBeLessThan(38); // came close but not onto the pointer
    expect(curiousFish(p)).toHaveLength(0); // eventually everyone loses interest
  });

  it('stops recruiting new fish after 20 s of continuous pointer presence', () => {
    const p = new Pond(); p.reset();
    p.setPointer(pointer(160, 120));
    step(p, 30);
    for (let i = 0; i < 180; i++) {
      p.step(1 / 60, 'calm', DAY, false);
      expect(curiousFish(p)).toHaveLength(0);
    }
  });

  it('lets a steady sweep recruit exactly one bold escort once the sweep has lasted 0.6 s and 50 px', () => {
    const p = new Pond(); p.reset();
    let sawEscort = false;
    for (let i = 0; i < 90; i++) {
      const x = 100 + i * 1.8; // ≈108 px/s, 1.5 s, ~162 px travelled
      p.setPointer(pointer(x, 120, 'escort', 108));
      p.step(1 / 60, 'calm', DAY, false);
      const escorts = escortFish(p);
      expect(escorts.length).toBeLessThanOrEqual(1);
      if (escorts.length === 1) sawEscort = true;
    }
    expect(sawEscort).toBe(true);
  });

  it('does not recruit when food is out, during a leap ceremony, or for the steady dragon and koi', () => {
    const p = new Pond(); p.reset();
    p.feed(14);
    p.setPointer(pointer(160, 120));
    let sawCuriousWhileFood = false;
    for (let i = 0; i < 60 * 3 && p.pellets.length > 0; i++) {
      p.step(1 / 60, 'calm', DAY, false);
      if (curiousFish(p).length) sawCuriousWhileFood = true;
    }
    expect(p.pellets.length).toBeGreaterThan(0);
    expect(sawCuriousWhileFood).toBe(false);

    const koiOnly = new Pond({ mode: 'single', species: ['koi'] }); koiOnly.reset();
    koiOnly.setPointer(pointer(160, 130));
    step(koiOnly, 4);
    expect(curiousFish(koiOnly)).toHaveLength(0);

    const dragonOnly = new Pond({ mode: 'single', species: ['dragon'] }, true); dragonOnly.reset();
    dragonOnly.setPointer(pointer(160, 120));
    step(dragonOnly, 4);
    expect(curiousFish(dragonOnly)).toHaveLength(0);
  });

  it('drops curiosity when the pointer leaves the water, when feeding, and near a tap', () => {
    const off = new Pond(); off.reset();
    off.setPointer(pointer(160, 120));
    step(off, 1.6);
    expect(curiousFish(off).length).toBeGreaterThan(0);
    off.setPointer(null);
    expect(curiousFish(off)).toHaveLength(0);

    const fed = new Pond(); fed.reset();
    fed.setPointer(pointer(160, 120));
    step(fed, 1.6);
    expect(curiousFish(fed).length).toBeGreaterThan(0);
    fed.feed(1);
    expect(curiousFish(fed)).toHaveLength(0);

    const tapped = new Pond(); tapped.reset();
    tapped.setPointer(pointer(160, 120));
    step(tapped, 2.2);
    expect(curiousFish(tapped).length).toBeGreaterThan(0);
    tapped.tap(160, 120);
    expect(curiousFish(tapped)).toHaveLength(0);
  });

  it('keeps reduced motion residents in place: they look over, bubble once, and never shift', () => {
    const p = new Pond(); p.reset();
    p.setPointer(pointer(160, 120));
    step(p, 0.6, true);
    const pinned = p.fish.filter(f => f.mood === 'curious');
    expect(pinned.length).toBeGreaterThan(0);
    const poses = pinned.map(f => ({ fish: f, x: f.x, y: f.y }));
    step(p, 1.2, true);
    for (const pose of poses) {
      expect(pose.fish.x).toBe(pose.x);
      expect(pose.fish.y).toBe(pose.y);
    }
    // Escort and dart displacement never start under reduced motion.
    const before = p.fish.map(f => ({ f, x: f.x, y: f.y }));
    for (let i = 0; i < 60; i++) {
      p.setPointer(pointer(120 + i * 2, 120, 'escort', 120));
      p.step(1 / 60, 'calm', DAY, true);
    }
    expect(escortFish(p)).toHaveLength(0);
    for (const b of before) if (b.f.moodState?.pinned) { expect(b.f.x).toBe(b.x); expect(b.f.y).toBe(b.y); }
  });
});

describe('quick darts: soft startle, cooldown, and "stop teasing" annoyance', () => {
  it('gives a short soft startle without a shelter dash and respects a per-fish cooldown', () => {
    const p = new Pond(); p.reset();
    const target = p.fish[1]!;
    p.setPointer(pointer(target.x, target.y, 'dart', 400));
    step(p, 1 / 60);
    expect(target.startle).toBeGreaterThan(0);
    expect(target.startle).toBeLessThanOrEqual(DART.startleMax + 1e-6);
    expect(target.startle).toBeGreaterThanOrEqual(DART.startleMin - 1 / 60 - 1e-6);
    expect(target.hide).toBeNull();
    expect(target.dartReadyAt).toBeGreaterThan(0);
    // Still inside the cooldown: darting again right away does not startle it again.
    const first = target.startle, readyAt = target.dartReadyAt!;
    step(p, 0.3);
    p.setPointer(pointer(target.x, target.y, 'dart', 400));
    step(p, 1 / 60);
    expect(target.dartReadyAt).toBe(readyAt);
    expect(target.startle).toBeLessThan(first);
  });

  it('enters an 8 s annoyed state after 3 quick darts within 4 s, then recovers', () => {
    const p = new Pond(); p.reset();
    const fish = p.fish[1]!;
    expect(p.pointerAnnoyed()).toBe(false);
    for (let round = 0; round < 3; round++) {
      p.setPointer(pointer(fish.x, fish.y, 'dart', 400));
      step(p, 1 / 60);
      p.setPointer(pointer(fish.x, fish.y, 'rest', 0));
      step(p, 0.2);
    }
    expect(p.pointerAnnoyed()).toBe(true);
    expect(p.fish.every(f => f.mood === 'annoyed' || !!f.moodState)).toBe(true);
    // Nobody is recruited while annoyed, even with the pointer resting close by.
    p.setPointer(pointer(160, 120));
    step(p, 2.4);
    expect(curiousFish(p)).toHaveLength(0);
    step(p, 9);
    expect(p.pointerAnnoyed()).toBe(false);
    for (const f of p.fish) if (!f.moodState) expect(f.mood).not.toBe('annoyed');
  });
});

describe('greet: tapping a resident name tag', () => {
  it('greets once per fish per 6 s and only one fish per second', () => {
    const p = new Pond(); p.reset();
    const a = p.fish[1]!, b = p.fish[2]!;
    expect(p.greet(a.id)).toBe('greeted');
    expect(a.mood).toBe('greet');
    expect(a.moodState?.kind).toBe('greet');
    expect(p.greet(b.id)).toBe('spacing');   // whole tank: one response per second
    step(p, 1.2);
    expect(p.greet(b.id)).toBe('greeted');
    expect(p.greet(a.id)).toBe('spacing');   // a is still cooling down

    const q = new Pond(); q.reset();
    const c = q.fish[1]!;
    expect(q.greet(c.id)).toBe('greeted');
    step(q, 7);
    expect(q.greet(c.id)).toBe('greeted');   // cooldown over after 6 s
  });

  it('turns, flicks the tail, gives a bubble and returns to cruising', () => {
    const p = new Pond(); p.reset();
    p.setPointer(pointer(160, 140));
    const fish = p.fish[1]!;
    expect(p.greet(fish.id)).toBe('greeted');
    let maxIntensity = 0;
    for (let i = 0; i < 120; i++) { p.step(1 / 60, 'calm', DAY, false); maxIntensity = Math.max(maxIntensity, fish.intensity); }
    expect(maxIntensity).toBeGreaterThan(0.55);
    expect(fish.moodState).toBeUndefined();
    expect(fish.mood).toBe('none');
    expect(p.bubbles.some(b => b.source === 'user')).toBe(true);
  });

  it('says busy while eating, hiding, leaping or already performing', () => {
    const p = new Pond(); p.reset();
    const a = p.fish[1]!, b = p.fish[2]!, c = p.fish[3]!;
    a.hide = { spot: 'cave', mode: 'visit', phase: 'inside', timer: 30, age: 0, grace: 0, throughEntry: true };
    expect(p.greet(a.id)).toBe('busy');
    b.target = 999;
    expect(p.greet(b.id)).toBe('busy');
    c.mood = 'curious';
    c.moodState = { kind: 'curious', phase: 'perch', t: 0, until: 2, side: 1, emitted: false, ox: 1, oy: 0, dist: 20 };
    expect(p.greet(c.id)).toBe('busy');
    expect(p.greet(99999)).toBe('busy');
  });

  it('gets annoyed after the third tap inside 12 s, swims off and refuses for 8 s', () => {
    const p = new Pond(); p.reset();
    const fish = p.fish[1]!;
    expect(p.greet(fish.id)).toBe('greeted');
    expect(p.greet(fish.id)).toBe('spacing');     // cooldown, still counts as a tap
    expect(p.greet(fish.id)).toBe('annoyed');     // third tap inside 12 s
    expect(fish.startle).toBeGreaterThan(0);
    expect(fish.mood).not.toBe('greet');
    expect(p.greet(fish.id)).toBe('annoyed');     // refuses while sulking
    step(p, 9);
    expect(p.greet(fish.id)).toBe('greeted');     // cooled down after 8 s
  });

  it('greets in place under reduced motion: turns, bubbles and does not shift position', () => {
    const p = new Pond(); p.reset();
    p.setPointer(pointer(160, 140));
    const fish = p.fish[1]!;
    expect(p.greet(fish.id)).toBe('greeted');
    step(p, 0.1, true);
    expect(fish.moodState?.pinned).toBe(true);
    const x = fish.x, y = fish.y;
    step(p, 1.2, true);
    expect(fish.x).toBe(x); expect(fish.y).toBe(y);
    step(p, 0.6, true);
    expect(fish.moodState).toBeUndefined();
    expect(GREET.cooldown).toBe(6);
  });
});
