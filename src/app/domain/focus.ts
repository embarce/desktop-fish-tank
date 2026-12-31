export type FocusStatus = 'idle' | 'running' | 'paused';
export const FOCUS_DURATIONS = [15, 25, 50] as const;
export type FocusDuration = typeof FOCUS_DURATIONS[number];

export interface FocusState {
  status: FocusStatus;
  durationMinutes: FocusDuration;
  remainingSeconds: number;
  endsAt: string | null;
  sessionId: string | null;
}

export interface EchoState {
  focus: FocusState;
  tideGlow: number;
  goldScale: boolean;
  pendingGoldenFeed: boolean;
  dailyFeedCount: number;
  dailyFeedDay: string;
  /** Visible seconds since any resident last ate (0..21600); feeds only the look-up / beg mood. */
  fedAgeSeconds: number;
  /** Tank-level rapport 0..100 (never decreases), the local day it was last gained on, and a 3-bit mask of today's gained kinds. */
  rapport: number;
  rapportDay: string;
  rapportMask: number;
}

export interface FocusTick { state: EchoState; completed: boolean; }

const clamp = (value: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, value));
const durationOf = (value: unknown): FocusDuration => FOCUS_DURATIONS.includes(value as FocusDuration) ? value as FocusDuration : 25;

export function defaultFocusState(durationMinutes: FocusDuration = 25): FocusState {
  return { status: 'idle', durationMinutes, remainingSeconds: durationMinutes * 60, endsAt: null, sessionId: null };
}

export function defaultEchoState(): EchoState {
  return { focus: defaultFocusState(), tideGlow: 0, goldScale: false, pendingGoldenFeed: false, dailyFeedCount: 0, dailyFeedDay: '', fedAgeSeconds: 0, rapport: 0, rapportDay: '', rapportMask: 0 };
}

export function normalizeEchoState(value: unknown): EchoState {
  const raw = value && typeof value === 'object' ? value as Partial<EchoState> : {};
  const focusRaw = raw.focus && typeof raw.focus === 'object' ? raw.focus as Partial<FocusState> : {};
  const durationMinutes = durationOf(focusRaw.durationMinutes);
  const status: FocusStatus = focusRaw.status === 'running' || focusRaw.status === 'paused' ? focusRaw.status : 'idle';
  const maxSeconds = durationMinutes * 60;
  const remainingSeconds = Number.isFinite(focusRaw.remainingSeconds)
    ? clamp(Math.round(focusRaw.remainingSeconds as number), 0, maxSeconds)
    : maxSeconds;
  const endsAt = status === 'running' && typeof focusRaw.endsAt === 'string' && Number.isFinite(Date.parse(focusRaw.endsAt)) ? focusRaw.endsAt : null;
  const sessionId = status === 'idle' ? null : typeof focusRaw.sessionId === 'string' ? focusRaw.sessionId : null;
  const tideGlow = clamp(Math.round(Number(raw.tideGlow) || 0), 0, 100);
  return {
    focus: { status: endsAt || status !== 'running' ? status : 'paused', durationMinutes, remainingSeconds, endsAt, sessionId },
    tideGlow,
    goldScale: tideGlow >= 100,
    pendingGoldenFeed: raw.pendingGoldenFeed === true,
    dailyFeedCount: clamp(Math.round(Number(raw.dailyFeedCount) || 0), 0, 99),
    dailyFeedDay: typeof raw.dailyFeedDay === 'string' ? raw.dailyFeedDay.slice(0, 10) : '',
    fedAgeSeconds: clamp(Math.round(Number(raw.fedAgeSeconds) || 0), 0, 21600),
    rapport: clamp(Math.round(Number(raw.rapport) || 0), 0, 100),
    rapportDay: typeof raw.rapportDay === 'string' ? raw.rapportDay.slice(0, 10) : '',
    rapportMask: clamp(Math.round(Number(raw.rapportMask) || 0), 0, 7),
  };
}

export function focusRemaining(state: EchoState, now = Date.now()): number {
  const focus = state.focus;
  if (focus.status === 'running' && focus.endsAt) {
    return clamp(Math.ceil((Date.parse(focus.endsAt) - now) / 1000), 0, focus.durationMinutes * 60);
  }
  return focus.remainingSeconds;
}

export function startFocus(state: EchoState, durationMinutes: FocusDuration, now = Date.now(), sessionId = `focus-${now}`): EchoState {
  const duration = durationOf(durationMinutes);
  const seconds = duration * 60;
  return { ...state, focus: { status: 'running', durationMinutes: duration, remainingSeconds: seconds, endsAt: new Date(now + seconds * 1000).toISOString(), sessionId } };
}

export function pauseFocus(state: EchoState, now = Date.now()): EchoState {
  if (state.focus.status !== 'running') return state;
  const remainingSeconds = focusRemaining(state, now);
  return { ...state, focus: { ...state.focus, status: 'paused', remainingSeconds, endsAt: null } };
}

export function resumeFocus(state: EchoState, now = Date.now()): EchoState {
  if (state.focus.status !== 'paused') return state;
  const remainingSeconds = Math.max(1, state.focus.remainingSeconds);
  return { ...state, focus: { ...state.focus, status: 'running', endsAt: new Date(now + remainingSeconds * 1000).toISOString() } };
}

export function cancelFocus(state: EchoState): EchoState {
  return { ...state, focus: defaultFocusState(state.focus.durationMinutes) };
}

/** Resolve an elapsed session exactly once and apply its daily Tide Glow reward. */
export function tickFocus(state: EchoState, now = Date.now(), localDay = ''): FocusTick {
  if (state.focus.status !== 'running') return { state, completed: false };
  const remainingSeconds = focusRemaining(state, now);
  if (remainingSeconds > 0) {
    return { state: { ...state, focus: { ...state.focus, remainingSeconds } }, completed: false };
  }
  const sameDay = state.dailyFeedDay === localDay;
  const dailyFeedCount = (sameDay ? state.dailyFeedCount : 0) + 1;
  const rewardable = dailyFeedCount <= 4;
  const tideGlow = rewardable ? clamp(state.tideGlow + 25, 0, 100) : state.tideGlow;
  return {
    completed: true,
    state: {
      ...state,
      focus: defaultFocusState(state.focus.durationMinutes),
      tideGlow,
      goldScale: tideGlow >= 100,
      pendingGoldenFeed: true,
      dailyFeedCount,
      dailyFeedDay: localDay,
    },
  };
}

export function consumeGoldenFeed(state: EchoState): EchoState {
  return state.pendingGoldenFeed ? { ...state, pendingGoldenFeed: false } : state;
}

export function tideGlowLabel(state: EchoState): string {
  return state.goldScale ? '100%' : `${state.tideGlow}%`;
}
