import { describe, expect, it } from 'vitest';
import { Pond } from '../src/app/domain/pond';
import type { NightClock } from '../src/app/domain/dayclock';

const DAY: NightClock = { mix: 0, tempo: 1, deep: false };

describe('writing rhythm: bloom drops, swell and expiry', () => {
  it('drops a bloom of three specks spread apart and keeps the 90 s cooldown guard', () => {
    const p = new Pond(); p.reset();
    expect(p.feedPlankton(3)).toBe(true);
    const plankton = p.pellets.filter(pellet => pellet.kind === 'plankton');
    expect(plankton).toHaveLength(3);
    const xs = plankton.map(pellet => pellet.x);
    expect(new Set(xs).size).toBe(3);
    expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThanOrEqual(20);
    // While any plankton is still on the water the 90 s cooldown gate refuses another drop.
    expect(p.feedPlankton(1)).toBe(false);
    // Counts are clamped to 1..3.
    const q = new Pond(); q.reset();
    expect(q.feedPlankton(99)).toBe(true);
    expect(q.pellets.filter(pellet => pellet.kind === 'plankton')).toHaveLength(3);
    const r = new Pond(); r.reset();
    expect(r.feedPlankton(0)).toBe(true);
    expect(r.pellets.filter(pellet => pellet.kind === 'plankton')).toHaveLength(1);
  });

  it('centres the drop and lowers the cruise while a swell lasts, then expires after 90 s', () => {
    const swell = new Pond(); swell.reset();
    swell.setSwell(90);
    expect(swell.swellActive()).toBe(true);
    swell.feedPlankton(1);
    const x = swell.pellets.find(pellet => pellet.kind === 'plankton')!.x;
    expect(Math.abs(x - 160)).toBeLessThanOrEqual(30);
    for (let i = 0; i < 60 * 89; i++) swell.step(1 / 60, 'calm', DAY, false);
    expect(swell.swellActive()).toBe(true);
    for (let i = 0; i < 60 * 2; i++) swell.step(1 / 60, 'calm', DAY, false);
    expect(swell.swellActive()).toBe(false);

    const plain = new Pond(); plain.reset();
    plain.feedPlankton(1);
    const plainX = plain.pellets.find(pellet => pellet.kind === 'plankton')!.x;
    expect(Math.abs(plainX - 160)).toBeGreaterThanOrEqual(Math.abs(x - 160));
  });

  it('still marks night plankton as glowing when it is a bloom', () => {
    const p = new Pond(); p.reset();
    const night: NightClock = { mix: 1, tempo: 0.85, deep: false };
    p.step(1 / 60, 'calm', night, false);
    expect(p.feedPlankton(3)).toBe(true);
    expect(p.pellets.filter(pellet => pellet.kind === 'plankton').every(pellet => pellet.glow === true)).toBe(true);
  });
});
