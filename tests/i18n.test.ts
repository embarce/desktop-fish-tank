import { describe, expect, it } from 'vitest';
import { normalizeLanguage, resolveLocale } from '../src/app/i18n-core';

describe('language resolution', () => {
  it('follows the first supported system language', () => {
    expect(resolveLocale('system', ['fr-FR', 'zh-Hans-CN', 'en-US'])).toBe('zh-CN');
    expect(resolveLocale('system', ['ja-JP', 'en-GB'])).toBe('en');
    expect(resolveLocale('system', ['zh-Hant-TW'])).toBe('zh-CN');
  });

  it('falls back to English when no preferred language is supported', () => {
    expect(resolveLocale('system', ['fr-FR', 'de-DE'])).toBe('en');
    expect(resolveLocale('system', [])).toBe('en');
  });

  it('keeps an explicit language even when the system differs', () => {
    expect(resolveLocale('en', ['zh-CN'])).toBe('en');
    expect(resolveLocale('zh-CN', ['en-US'])).toBe('zh-CN');
  });

  it('normalizes unknown persisted values back to system', () => {
    expect(normalizeLanguage('en')).toBe('en');
    expect(normalizeLanguage('zh-CN')).toBe('zh-CN');
    expect(normalizeLanguage('fr')).toBe('system');
    expect(normalizeLanguage(undefined)).toBe('system');
  });
});
