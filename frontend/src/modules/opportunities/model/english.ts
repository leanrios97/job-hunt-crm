import i18n from '../../../shared/i18n'
import type { EnglishLevel, MaxEnglishLevel } from './types'

/** The options of "maximum English level you accept", in the order the form lists them. */
export const MAX_ENGLISH_LEVELS: readonly MaxEnglishLevel[] = ['any', 'none', 'A1', 'A2', 'B1', 'B2', 'C1', 'C2']

const lang = (lng?: string) => lng ?? i18n.resolvedLanguage ?? 'es'

/** "Any level (no filter)", "No English required", "A2"... */
export function maxEnglishLabel(value: MaxEnglishLevel, lng?: string): string {
  return i18n.t(`opportunities.english.max.${value}`, { lng: lang(lng) })
}

/**
 * The card's English badge: the level a posting REQUIRES, or that English is required without a
 * level. Nothing for "no requirement" and for rows that were not analyzed.
 */
export function englishBadgeText(level: EnglishLevel | undefined, lng?: string): string | null {
  if (!level || level === 'none') return null
  if (level === 'unspecified') return i18n.t('opportunities.english.badge.unspecified', { lng: lang(lng) })
  return i18n.t('opportunities.english.badge.level', { level, lng: lang(lng) })
}
