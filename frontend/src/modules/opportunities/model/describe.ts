import i18n, { localeFor } from '../../../shared/i18n'
import { choiceLabel } from '../../catalogs'
import type { FetchRun, Reason } from './types'

const SECOND = 1000
const UNITS: [Intl.RelativeTimeFormatUnit, number][] = [
  ['year', 365 * 24 * 3600],
  ['month', 30 * 24 * 3600],
  ['week', 7 * 24 * 3600],
  ['day', 24 * 3600],
  ['hour', 3600],
  ['minute', 60],
]

const lang = (lng?: string) => lng ?? i18n.resolvedLanguage ?? 'es'

/** "hace 3 horas" / "3 hours ago"; under a minute, "hace instantes". */
export function relativeTime(iso: string, now: Date = new Date(), lng?: string): string {
  const seconds = Math.round((new Date(iso).getTime() - now.getTime()) / SECOND)
  const format = new Intl.RelativeTimeFormat(localeFor(lang(lng)), { numeric: 'auto' })
  for (const [unit, size] of UNITS) {
    if (Math.abs(seconds) >= size) return format.format(Math.round(seconds / size), unit)
  }
  return i18n.t('opportunities.time.justNow', { lng: lang(lng) })
}

/** One reason of the rule score, in the UI language. */
export function reasonText(reason: Reason, lng?: string): string {
  const l = lang(lng)
  switch (reason.code) {
    case 'keyword_in_title':
    case 'keyword_in_tags':
    case 'keyword_in_description':
      return i18n.t(`opportunities.reasons.${reason.code}`, { keywords: reason.params.keywords.join(', '), lng: l })
    case 'cv_skills':
      return i18n.t('opportunities.reasons.cv_skills', {
        skills: reason.params.skills.join(', '),
        count: reason.params.count,
        lng: l,
      })
    case 'salary_meets_minimum':
      return i18n.t('opportunities.reasons.salary_meets_minimum', {
        amount: new Intl.NumberFormat(localeFor(l)).format(reason.params.minimum),
        lng: l,
      })
    case 'seniority_match':
      return i18n.t('opportunities.reasons.seniority_match', {
        seniority: choiceLabel('seniority', reason.params.seniority, undefined, l),
        lng: l,
      })
    case 'salary_listed':
    case 'remote':
      return i18n.t(`opportunities.reasons.${reason.code}`, { lng: l })
  }
}

/** "Última búsqueda: hace 3 h · 12 nuevas", plus what went wrong, if anything. */
export function runStatus(run: FetchRun | null, now: Date = new Date(), lng?: string): string {
  const l = lang(lng)
  if (!run) return i18n.t('opportunities.run.never', { lng: l })
  const parts = [i18n.t('opportunities.run.last', { when: relativeTime(run.started_at, now, l), lng: l })]
  if (!run.finished_at) parts.push(i18n.t('opportunities.run.running', { lng: l }))
  else if (run.error_code !== 'no_keywords') parts.push(i18n.t('opportunities.run.newCount', { count: run.new_count, lng: l }))
  if (run.error_code) {
    parts.push(i18n.t(`opportunities.run.errors.${run.error_code}`, { detail: run.error, lng: l }))
  }
  return parts.join(' · ')
}

/** `current` plus the comma-separated keywords in `typed`, each once (case-insensitive). */
export function addKeywords(current: readonly string[], typed: string): string[] {
  const result = [...current]
  const seen = new Set(current.map((k) => k.toLocaleLowerCase()))
  for (const raw of typed.split(',')) {
    const keyword = raw.trim()
    if (keyword && !seen.has(keyword.toLocaleLowerCase())) {
      seen.add(keyword.toLocaleLowerCase())
      result.push(keyword)
    }
  }
  return result
}

/** Analysis costs and caps: cents from a cent up ("US$ 0,50"), two significant digits below ("US$ 0,0002"). */
export function formatAiCost(usd: string | number, lng?: string): string {
  const value = Number(usd)
  const digits = value === 0 || Math.abs(value) >= 0.01 ? { minimumFractionDigits: 2, maximumFractionDigits: 2 } : { maximumSignificantDigits: 2 }
  return new Intl.NumberFormat(localeFor(lang(lng)), { style: 'currency', currency: 'USD', ...digits }).format(value)
}
