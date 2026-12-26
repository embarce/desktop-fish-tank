import type { ResolvedLocale, WeatherKind } from './model';

export interface DailyFishFacts {
  locale: ResolvedLocale;
  openMinutes: number;
  weather: WeatherKind | null;
  focusDone: number;
  hardwareBand: 'calm' | 'busy' | 'surge';
  fileDrops: number;
}

export type DailyFishPhase = 'disabled' | 'waiting' | 'thinking' | 'showing' | 'done';
export type DailyFishSource = 'local' | 'model';
export interface DailyFishState {
  phase: DailyFishPhase;
  day: string;
  source: DailyFishSource | null;
  message: string;
}

export interface DailyFishTick {
  enabled: boolean;
  hour: number;
  day: string;
  facts: DailyFishFacts;
  modelAllowed: boolean;
}

export type DailyFishEvent =
  | { type: 'tick'; input: DailyFishTick }
  | { type: 'model-ready'; text: string; locale: ResolvedLocale; fallback: string }
  | { type: 'model-failed'; fallback: string }
  | { type: 'dismissed' };

export type DailyFishEffect = 'none' | 'show-local' | 'request-model' | 'show' | 'hide';

export function createDailyFishState(day = ''): DailyFishState {
  return { phase: 'waiting', day, source: null, message: '' };
}

export function dailyFishEligible(facts: DailyFishFacts, hour: number): boolean {
  return hour >= 18 && facts.openMinutes >= 10;
}

export function pickDailyFish(facts: DailyFishFacts, seed = 0): string {
  const en = facts.locale === 'en';
  if (facts.weather === 'rain' || facts.weather === 'storm') return en ? 'Rain outside, and the water feels just right.' : '外面在下雨，水里正好慢慢听。';
  if (facts.weather === 'snow') return en ? 'Snow outside. The reef keeps its own small warmth.' : '外面落雪了，礁石边还留着一小圈暖意。';
  if (facts.focusDone >= 2) return en ? 'Two complete focus sessions landed in the tide today.' : '今天捞起了两次完整的专注。';
  if (facts.fileDrops >= 3) return en ? 'Several file bottles made it to shore. The desktop feels lighter.' : '好几只文件瓶靠岸了，桌面轻了一点。';
  if (facts.hardwareBand === 'surge') return en ? 'The current is fast tonight. Even the fish are taking a breath.' : '今晚水流有点急，鱼也先靠礁石歇一歇。';
  if (facts.openMinutes >= 60) return en ? 'The water stayed with you for a whole hour today.' : '今天这片水，安安静静陪了你一个钟头。';
  const calm = [en ? 'The water is calm tonight. The fish are in no hurry.' : '今天水很平，鱼也没急着去哪儿。', en ? 'Nothing urgent happened in the reef. That is a fine thing.' : '礁石边没发生什么大事，这样也很好。'];
  return calm[Math.abs(seed) % calm.length]!;
}

/** The only payload the optional model path may receive: coarse allowlisted bands. */
export interface FishWhisperModelFacts {
  locale: ResolvedLocale;
  openMinutesBand: 'lt10' | '10-30' | '30-60' | '60plus';
  weatherKind: 'clear' | 'cloudy' | 'rain' | 'fog' | 'snow' | 'wind' | 'storm' | 'unknown';
  hardwareBand: 'calm' | 'busy' | 'surge' | 'unknown';
  focusBand: '0' | '1' | '2' | '3plus';
  filesBand: '0' | '1-3' | '4plus';
  koiStage: 'none' | 'fry' | 'carp' | 'gold' | 'dragon';
  dragonUnlocked: boolean;
}

export function coarseFacts(facts: DailyFishFacts, koiStage: FishWhisperModelFacts['koiStage'], dragonUnlocked: boolean): FishWhisperModelFacts {
  return {
    locale: facts.locale,
    openMinutesBand: facts.openMinutes < 10 ? 'lt10' : facts.openMinutes < 30 ? '10-30' : facts.openMinutes < 60 ? '30-60' : '60plus',
    weatherKind: facts.weather ?? 'unknown',
    hardwareBand: facts.hardwareBand,
    focusBand: facts.focusDone <= 0 ? '0' : facts.focusDone === 1 ? '1' : facts.focusDone === 2 ? '2' : '3plus',
    filesBand: facts.fileDrops <= 0 ? '0' : facts.fileDrops <= 3 ? '1-3' : '4plus',
    koiStage,
    dragonUnlocked,
  };
}

/** Reject model output that could leak or invent specifics instead of using the safe local sentence. */
export function validateModelWhisper(raw: string, locale: ResolvedLocale): string | null {
  const text = raw.replace(/\s+/g, ' ').trim();
  if (!text || text.length > (locale === 'en' ? 112 : 48)) return null;
  if (/[\r\n]|https?:\/\/|www\.|@|[\w.+-]+@[\w.-]+|\d/.test(text)) return null;
  if (locale === 'en' && /[\u3400-\u9fff]/.test(text)) return null;
  if (locale === 'zh-CN' && !/[\u3400-\u9fff]/.test(text)) return null;
  if (/(主人|只有你|别离开我|别走|想我吗|查了|看到了你的|剪贴板|文件名|密码|only you|miss me|don.t leave|master|clipboard|password|file name)/i.test(text)) return null;
  return text;
}

export function reduceDailyFish(state: DailyFishState, event: DailyFishEvent): { state: DailyFishState; effect: DailyFishEffect } {
  if (event.type === 'dismissed') {
    if (state.phase !== 'showing') return { state, effect: 'none' };
    return { state: { ...state, phase: 'done' }, effect: 'hide' };
  }
  if (event.type === 'model-ready') {
    if (state.phase !== 'thinking') return { state, effect: 'none' };
    const accepted = validateModelWhisper(event.text, event.locale);
    return {
      state: { ...state, phase: 'showing', source: accepted ? 'model' : 'local', message: accepted ?? event.fallback },
      effect: 'show',
    };
  }
  if (event.type === 'model-failed') {
    if (state.phase !== 'thinking') return { state, effect: 'none' };
    return { state: { ...state, phase: 'showing', source: 'local', message: event.fallback }, effect: 'show' };
  }
  const input = event.input;
  if (!input.enabled) return { state: { phase: 'disabled', day: input.day, source: null, message: '' }, effect: state.phase === 'showing' ? 'hide' : 'none' };
  if (state.day !== input.day) state = createDailyFishState(input.day);
  if (state.phase === 'done' || state.phase === 'showing' || state.phase === 'thinking') return { state, effect: 'none' };
  if (!dailyFishEligible(input.facts, input.hour)) return { state: { ...state, phase: 'waiting', source: null, message: '' }, effect: 'none' };
  if (input.modelAllowed) return { state: { ...state, phase: 'thinking', source: null, message: '' }, effect: 'request-model' };
  return { state: { ...state, phase: 'showing', source: 'local', message: pickDailyFish(input.facts, Math.floor(Date.now() / 86_400_000)) }, effect: 'show-local' };
}
