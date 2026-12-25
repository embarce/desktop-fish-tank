import { describe, expect, it } from 'vitest';
import { applySoundPreset, defaultSoundMix, isSoundSilent, normalizeSoundMix, SOUND_PRESETS, updateSoundChannel } from '../src/app/domain/sound';

describe('Tide Audio mix', () => {
  it('provides five deterministic presets with the legacy fine-water default', () => {
    expect(SOUND_PRESETS).toHaveLength(5);
    expect(defaultSoundMix()).toMatchObject({ preset: 'fine-water', current: 55, rain: 0, bubbles: 18, warm: 0, piano: 0 });
    expect(applySoundPreset(defaultSoundMix(), 'rain-night')).toMatchObject({ current: 45, rain: 55, bubbles: 8, warm: 12, warmSource: 'fire' });
  });

  it('clamps channels, preserves a chosen warm source and marks manual edits custom', () => {
    const mix = updateSoundChannel({ ...defaultSoundMix(), warmSource: 'tape' }, 'piano', 999);
    expect(mix.piano).toBe(100);
    expect(mix.preset).toBe('custom');
    expect(normalizeSoundMix({ current: -4, rain: 'oops', warmSource: 'tape', master: 180 })).toMatchObject({ current: 0, rain: 0, warmSource: 'tape', master: 100 });
  });

  it('treats master zero or all-zero channels as silent', () => {
    expect(isSoundSilent({ ...defaultSoundMix(), master: 0 })).toBe(true);
    expect(isSoundSilent({ ...defaultSoundMix(), current: 0, rain: 0, bubbles: 0, warm: 0, piano: 0 })).toBe(true);
    expect(isSoundSilent(defaultSoundMix())).toBe(false);
  });
});
