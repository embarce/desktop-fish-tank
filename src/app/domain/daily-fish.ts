import type { ResolvedLocale, WeatherKind } from './model';

export interface DailyFishFacts {
  locale: ResolvedLocale;
  openMinutes: number;
  weather: WeatherKind | null;
  focusDone: number;
  hardwareBand: 'calm' | 'busy' | 'surge';
  fileDrops: number;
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
