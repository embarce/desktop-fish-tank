import { describe, expect, it } from 'vitest';
import { coarseFacts, createDailyFishState, dailyFishEligible, pickDailyFish, reduceDailyFish, validateModelWhisper, type DailyFishFacts, type DailyFishTick } from '../src/app/domain/daily-fish';

const base: DailyFishFacts = { locale: 'zh-CN', openMinutes: 20, weather: null, focusDone: 0, hardwareBand: 'calm', fileDrops: 0 };

describe('daily fish whisper', () => {
  it('is eligible only after 18:00 with ten visible minutes', () => {
    expect(dailyFishEligible(base, 17)).toBe(false);
    expect(dailyFishEligible({ ...base, openMinutes: 9 }, 18)).toBe(false);
    expect(dailyFishEligible(base, 18)).toBe(true);
  });
  it('selects grounded local copy in both languages', () => {
    expect(pickDailyFish({ ...base, weather: 'rain' })).toContain('下雨');
    expect(pickDailyFish({ ...base, locale: 'en', weather: 'rain' })).toBe('Rain outside, and the water feels just right.');
    expect(pickDailyFish({ ...base, focusDone: 2 })).toContain('两次');
    expect(pickDailyFish({ ...base, locale: 'en', hardwareBand: 'surge' })).toContain('current is fast');
  });

  it('uses a local fallback when the model path is disabled', () => {
    const input: DailyFishTick = { enabled: true, hour: 19, day: '2026-12-25', facts: base, modelAllowed: false };
    const result = reduceDailyFish(createDailyFishState('2026-12-25'), { type: 'tick', input });
    expect(result.effect).toBe('show-local');
    expect(result.state).toMatchObject({ phase: 'showing', source: 'local' });
  });

  it('requests a model only when explicitly allowed and falls back on failure', () => {
    const input: DailyFishTick = { enabled: true, hour: 19, day: '2026-12-25', facts: base, modelAllowed: true };
    const thinking = reduceDailyFish(createDailyFishState('2026-12-25'), { type: 'tick', input });
    expect(thinking.effect).toBe('request-model');
    expect(thinking.state.phase).toBe('thinking');
    const fallback = reduceDailyFish(thinking.state, { type: 'model-failed', fallback: '今晚水很平。' });
    expect(fallback.effect).toBe('show');
    expect(fallback.state).toMatchObject({ phase: 'showing', source: 'local', message: '今晚水很平。' });
  });

  it('rejects model output that invents specifics or tries to expose private context', () => {
    expect(validateModelWhisper('The water is calm tonight. The fish are in no hurry.', 'en')).toBe('The water is calm tonight. The fish are in no hurry.');
    expect(validateModelWhisper('I saw your clipboard and file name secret.txt.', 'en')).toBeNull();
    expect(validateModelWhisper('我是主人，只有你能陪我。', 'zh-CN')).toBeNull();
    expect(validateModelWhisper('今天你复制了 42 次代码。', 'zh-CN')).toBeNull();
    expect(validateModelWhisper('English only text', 'zh-CN')).toBeNull();
  });

  it('coarsens every fact before the optional model path', () => {
    const facts = coarseFacts({ ...base, openMinutes: 24, focusDone: 7, fileDrops: 9 }, 'carp', true);
    expect(facts).toEqual({ locale: 'zh-CN', openMinutesBand: '10-30', weatherKind: 'unknown', hardwareBand: 'calm', focusBand: '3plus', filesBand: '4plus', koiStage: 'carp', dragonUnlocked: true });
    expect(Object.keys(facts).sort()).toEqual(['dragonUnlocked', 'filesBand', 'focusBand', 'hardwareBand', 'koiStage', 'locale', 'openMinutesBand', 'weatherKind']);
  });

  it('turns off completely and does not request or show a whisper', () => {
    const input: DailyFishTick = { enabled: false, hour: 19, day: '2026-12-25', facts: base, modelAllowed: false };
    const result = reduceDailyFish({ ...createDailyFishState('2026-12-25'), phase: 'showing' }, { type: 'tick', input });
    expect(result.state.phase).toBe('disabled');
    expect(result.effect).toBe('hide');
  });
});
