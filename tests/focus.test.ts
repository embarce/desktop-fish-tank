import { describe, expect, it } from 'vitest';
import { Pond } from '../src/app/domain/pond';
import { cancelFocus, consumeGoldenFeed, defaultEchoState, focusRemaining, normalizeEchoState, pauseFocus, resumeFocus, startFocus, tickFocus } from '../src/app/domain/focus';

/** Day clock for pond steps (no night tint). */
const DAY = { mix: 0, tempo: 1, deep: false } as const;

describe('Tide Focus state', () => {
  it('starts, pauses, resumes and cancels without losing remaining seconds', () => {
    const start = 1_000_000;
    let state = startFocus(defaultEchoState(), 25, start, 'session-a');
    expect(state.focus.status).toBe('running');
    expect(focusRemaining(state, start + 60_000)).toBe(1440);
    state = pauseFocus(state, start + 60_000);
    expect(state.focus).toMatchObject({ status: 'paused', remainingSeconds: 1440, endsAt: null });
    state = resumeFocus(state, start + 120_000);
    expect(state.focus.status).toBe('running');
    expect(focusRemaining(state, start + 180_000)).toBe(1380);
    expect(cancelFocus(state).focus).toMatchObject({ status: 'idle', remainingSeconds: 1500 });
  });

  it('completes one session once and advances Tide Glow by 25', () => {
    const now = Date.parse('2026-12-25T10:00:00Z');
    const running = startFocus(defaultEchoState(), 15, now, 'session-b');
    const early = tickFocus(running, now + 15 * 60_000 - 1, '2026-12-25');
    expect(early.completed).toBe(false);
    const done = tickFocus(early.state, now + 15 * 60_000, '2026-12-25');
    expect(done.completed).toBe(true);
    expect(done.state).toMatchObject({ tideGlow: 25, goldScale: false, pendingGoldenFeed: true, dailyFeedCount: 1 });
    expect(tickFocus(done.state, now + 16 * 60_000, '2026-12-25').completed).toBe(false);
  });

  it('caps rewarded feeds at four per day while keeping the visual pending flag', () => {
    const now = Date.parse('2026-12-25T10:00:00Z');
    let state = defaultEchoState();
    for (let i = 0; i < 5; i++) {
      state = startFocus(state, 15, now, `session-${i}`);
      state = tickFocus(state, now + 15 * 60_000, '2026-12-25').state;
      state = consumeGoldenFeed(state);
    }
    expect(state.tideGlow).toBe(100);
    expect(state.goldScale).toBe(true);
    expect(state.dailyFeedCount).toBe(5);
    const nextDay = startFocus(state, 15, now, 'session-next');
    const next = tickFocus(nextDay, now + 15 * 60_000, '2026-12-26').state;
    expect(next).toMatchObject({ tideGlow: 100, dailyFeedCount: 1, dailyFeedDay: '2026-12-26', pendingGoldenFeed: true });
  });

  it('normalizes corrupt persisted state without accepting unknown durations', () => {
    const state = normalizeEchoState({ focus: { status: 'running', durationMinutes: 99, remainingSeconds: 99999, endsAt: 'bad' }, tideGlow: 300, dailyFeedCount: -5 });
    expect(state.focus).toMatchObject({ status: 'paused', durationMinutes: 25, remainingSeconds: 1500, endsAt: null });
    expect(state.tideGlow).toBe(100);
    expect(state.goldScale).toBe(true);
  });
});

describe('Golden Morsel pond behaviour', () => {
  it('spawns one special pellet and resolves it by eating or expiry', () => {
    const pond = new Pond(); pond.reset();
    expect(pond.feedGolden()).toBe(true);
    expect(pond.feedGolden()).toBe(false);
    expect(pond.pellets).toHaveLength(1);
    expect(pond.pellets[0]).toMatchObject({ kind: 'golden', x: 160 });
    const events = [];
    for (let i = 0; i < 60 * 40; i++) {
      pond.step(1 / 60, 'calm', DAY, false);
      events.push(...pond.drainEvents());
      if (events.some(event => event.kind === 'golden-eaten' || event.kind === 'golden-expired')) break;
    }
    expect(events.some(event => event.kind === 'golden-eaten' || event.kind === 'golden-expired')).toBe(true);
    expect(pond.pellets.some(pellet => pellet.kind === 'golden')).toBe(false);
  });
});

describe('typing plankton pond behaviour', () => {
  it('spawns one tiny target and lets the school consume it', () => {
    const pond = new Pond(); pond.reset();
    expect(pond.feedPlankton()).toBe(true);
    expect(pond.feedPlankton()).toBe(false);
    expect(pond.pellets[0]).toMatchObject({ kind: 'plankton', y: 58 });
    const events = [];
    for (let i = 0; i < 60 * 14; i++) {
      pond.step(1 / 60, 'calm', DAY, false);
      events.push(...pond.drainEvents());
      if (events.some(event => event.kind === 'plankton-eaten')) break;
    }
    expect(events.some(event => event.kind === 'plankton-eaten')).toBe(true);
    expect(pond.pellets.some(pellet => pellet.kind === 'plankton')).toBe(false);
  });
});
