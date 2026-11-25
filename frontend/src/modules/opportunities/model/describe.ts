import i18n, { localeFor } from '../../../shared/i18n'
import { choiceLabel } from '../../catalogs'
import type { FetchRun, Opportunity, Reason } from './types'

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

type FactFields = Pick<Opportunity, 'work_mode' | 'location' | 'seniority' | 'published_at' | 'applications_count'>

/** The short facts under a card's salary: work mode, place, seniority, when, applicants. */
export function buildFacts(o: FactFields, now: Date = new Date(), lng?: string): string[] {
  const l = lang(lng)
  const where = o.location || (o.work_mode === 'remote' ? i18n.t('opportunities.card.remoteAnywhere', { lng: l }) : '')
  return [
    o.work_mode && choiceLabel('work_mode', o.work_mode, undefined, l),
    where,
    o.seniority && choiceLabel('seniority', o.seniority, undefined, l),
    o.published_at && i18n.t('opportunities.card.published', { when: relativeTime(o.published_at, now, l), lng: l }),
    o.applications_count !== null && i18n.t('opportunities.card.applicants', { count: o.applications_count, lng: l }),
  ].filter((fact): fact is string => Boolean(fact))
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

const LINKEDIN_ERRORS = ['source_error', 'rate_limited', 'time_budget', 'unexpected', 'stale'] as const

/**
 * The compact LinkedIn line ("LinkedIn: hace 3 h · 5 nuevas"), or null when LinkedIn has never
 * run (no token, or nothing yet). A failure shows a short translated reason only: the run's raw
 * `error` text is never displayed. `kind` picks the LinkedIn Jobs (default) or LinkedIn Posts line.
 */
export function linkedinStatus(
  run: FetchRun | null | undefined,
  now: Date = new Date(),
  lng?: string,
  kind: 'jobs' | 'posts' = 'jobs',
): string | null {
  if (!run) return null
  const l = lang(lng)
  const ns = kind === 'posts' ? 'opportunities.linkedinPosts' : 'opportunities.linkedin'
  if (!run.finished_at) return i18n.t(`${ns}.running`, { lng: l })
  const when = relativeTime(run.started_at, now, l)
  if (run.ok) return i18n.t(`${ns}.ok`, { when, count: run.new_count, lng: l })
  // Items were fetched, so the run is a partial success (some keywords failed or were skipped).
  if (run.fetched_count > 0) return i18n.t(`${ns}.partial`, { when, count: run.new_count, lng: l })
  const code = LINKEDIN_ERRORS.find((known) => known === run.error_code) ?? 'unexpected'
  return i18n.t(`${ns}.failed`, {
    when,
    reason: i18n.t(`${ns}.errors.${code}`, { lng: l }),
    lng: l,
  })
}

/** "3 posts waiting for analysis" (stored posts the model has not read yet), or null when none wait. */
export function postsPendingText(count: number | undefined, lng?: string): string | null {
  if (!count || count < 1) return null
  return i18n.t('opportunities.linkedinPosts.pending', { count, lng: lang(lng) })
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
