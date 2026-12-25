import { describe, expect, it } from 'vitest';
import { dailyFishEligible, pickDailyFish, type DailyFishFacts } from '../src/app/domain/daily-fish';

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
});
