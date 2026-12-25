import type { LanguagePreference, ResolvedLocale } from './domain/model';

export function resolveLocale(preference: LanguagePreference, systemLanguages: readonly string[]): ResolvedLocale {
  if (preference === 'zh-CN' || preference === 'en') return preference;
  for (const raw of systemLanguages) {
    const tag = raw.trim().toLowerCase().replace(/_/g, '-');
    if (tag === 'zh' || tag.startsWith('zh-')) return 'zh-CN';
    if (tag === 'en' || tag.startsWith('en-')) return 'en';
  }
  return 'en';
}

export function normalizeLanguage(value: unknown): LanguagePreference {
  return value === 'zh-CN' || value === 'en' ? value : 'system';
}
