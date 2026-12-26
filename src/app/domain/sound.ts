export type SoundPresetId = 'fine-water' | 'deep-sea' | 'rain-night' | 'writing' | 'warm-light' | 'custom';
export type WarmSource = 'fire' | 'tape';

export interface SoundMix {
  preset: SoundPresetId;
  current: number;
  rain: number;
  bubbles: number;
  warm: number;
  warmSource: WarmSource;
  piano: number;
  feedback: boolean;
  master: number;
}

export interface SoundPreset { id: Exclude<SoundPresetId, 'custom'>; label: string; labelKey: string; mix: SoundMix; }

const base = { master: 68, feedback: true } as const;
export const SOUND_PRESETS: readonly SoundPreset[] = [
  { id: 'fine-water', label: '细小的水声', labelKey: 'sound.preset.fine', mix: { ...base, preset: 'fine-water', current: 55, rain: 0, bubbles: 18, warm: 0, warmSource: 'fire', piano: 0 } },
  { id: 'deep-sea', label: '深海', labelKey: 'sound.preset.deep', mix: { ...base, preset: 'deep-sea', current: 68, rain: 0, bubbles: 26, warm: 0, warmSource: 'fire', piano: 0 } },
  { id: 'rain-night', label: '雨夜', labelKey: 'sound.preset.rain', mix: { ...base, preset: 'rain-night', current: 45, rain: 55, bubbles: 8, warm: 12, warmSource: 'fire', piano: 0 } },
  { id: 'writing', label: '写作', labelKey: 'sound.preset.writing', mix: { ...base, preset: 'writing', current: 48, rain: 0, bubbles: 8, warm: 0, warmSource: 'fire', piano: 24 } },
  { id: 'warm-light', label: '暖灯', labelKey: 'sound.preset.warm', mix: { ...base, preset: 'warm-light', current: 30, rain: 12, bubbles: 0, warm: 48, warmSource: 'tape', piano: 18 } },
];

const clamp = (value: unknown, fallback: number): number => {
  const number = Number(value);
  return Number.isFinite(number) ? Math.min(100, Math.max(0, Math.round(number))) : fallback;
};

export function defaultSoundMix(): SoundMix { return { ...SOUND_PRESETS[0]!.mix }; }

export function normalizeSoundMix(value: unknown): SoundMix {
  const raw = value && typeof value === 'object' ? value as Partial<SoundMix> : {};
  const preset = SOUND_PRESETS.some(item => item.id === raw.preset) || raw.preset === 'custom' ? raw.preset as SoundPresetId : 'custom';
  return {
    preset,
    current: clamp(raw.current, 55),
    rain: clamp(raw.rain, 0),
    bubbles: clamp(raw.bubbles, 18),
    warm: clamp(raw.warm, 0),
    warmSource: raw.warmSource === 'tape' ? 'tape' : 'fire',
    piano: clamp(raw.piano, 0),
    feedback: raw.feedback !== false,
    master: clamp(raw.master, 68),
  };
}

export function applySoundPreset(current: SoundMix, id: SoundPresetId): SoundMix {
  if (id === 'custom') return { ...current, preset: 'custom' };
  const preset = SOUND_PRESETS.find(item => item.id === id);
  return preset ? { ...preset.mix } : { ...current };
}

export function updateSoundChannel(mix: SoundMix, channel: 'current' | 'rain' | 'bubbles' | 'warm' | 'piano' | 'master', value: number): SoundMix {
  return { ...mix, preset: 'custom', [channel]: clamp(value, mix[channel]) };
}

export function isSoundSilent(mix: SoundMix): boolean {
  return mix.master <= 0 || (mix.current <= 0 && mix.rain <= 0 && mix.bubbles <= 0 && mix.warm <= 0 && mix.piano <= 0);
}
