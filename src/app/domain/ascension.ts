/** Koi growth, the Dragon Gate and the unlock rule. Pure rules only: no pond state, no storage. */
import { formatDuration } from './companion';

/** Open-tank minutes at which the koi becomes a carp, a golden koi, and qualified to leap. */
export const KOI_STAGE_MINUTES = [15, 40, 60] as const;
export type KoiStage = 'fry' | 'carp' | 'gold';
export const KOI_STAGES: readonly KoiStage[] = ['fry', 'carp', 'gold'];
export const KOI_STAGE_LABELS: Record<KoiStage, string> = { fry: '鱼苗', carp: '鲤鱼', gold: '金鲤' };
/** Open-tank seconds needed before the koi may leap the gate. */
export const KOI_QUALIFY_SECONDS = KOI_STAGE_MINUTES[2] * 60;

export function koiStage(seconds: number): KoiStage {
  const s = Math.max(0, seconds);
  return s >= KOI_STAGE_MINUTES[1] * 60 ? 'gold' : s >= KOI_STAGE_MINUTES[0] * 60 ? 'carp' : 'fry';
}
export function koiQualified(seconds: number): boolean { return Math.max(0, seconds) >= KOI_QUALIFY_SECONDS; }
export function koiSecondsLeft(seconds: number): number { return Math.max(0, KOI_QUALIFY_SECONDS - Math.max(0, seconds)); }

/** "已养 23 分钟" — whole minutes, floored, so the text never claims more time than has passed. */
export function koiAgeText(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  return s < 60 ? '刚入缸' : `已养 ${formatDuration(s - (s % 60))}`;
}
/** "再养 37 分钟可跃龙门" / "可跃龙门". */
export function koiCountdownText(seconds: number): string {
  if (koiQualified(seconds)) return '可跃龙门';
  const left = koiSecondsLeft(seconds);
  // Round the wait up to the next minute: "再养 1 分钟" must never show at the last second.
  return `再养 ${formatDuration(Math.ceil(left / 60) * 60)}可跃龙门`;
}
export function koiStageUpText(stage: KoiStage): string {
  return stage === 'carp' ? '阿鲤长成了鲤鱼。' : stage === 'gold' ? '阿鲤长成了金鲤，额角冒出了小角。' : '';
}
/** Why a tap on the gate did nothing yet: the koi has not been raised long enough. */
export function koiYoungText(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  return `阿鲤${s < 60 ? '刚入缸' : `才养了 ${formatDuration(s - (s % 60))}`}，要满 1 小时才有资格跃龙门。`;
}

/** Auspicious lines shown on the ascension banner. */
export const BLESSINGS: readonly string[] = [
  '鱼跃龙门，一朝化龙',
  '金鳞岂是池中物，一跃风云便化龙',
  '龙门一跃，前程似锦',
  '鲤跃龙门，风云际会',
  '一朝跃龙门，岁岁有余庆',
  '龙腾四海，吉星高照',
  '鱼跃龙门年年好，龙腾四海步步高',
  '金鲤化龙，步步登高',
];
/** One line from the list, chosen by an integer seed. */
export function pickBlessing(seed: number): string {
  const n = Number.isFinite(seed) ? Math.abs(Math.floor(seed)) : 0;
  return BLESSINGS[n % BLESSINGS.length]!;
}
