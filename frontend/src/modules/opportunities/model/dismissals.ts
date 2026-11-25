import i18n from '../../../shared/i18n'
import { choiceLabel } from '../../catalogs'
import { DISMISS_CATEGORIES, DISMISS_FILTERS, SOURCES, type DismissCategory, type DismissFilter, type DismissFilterName, type SourceKey } from './types'

export { DISMISS_CATEGORIES, DISMISS_FILTERS, type DismissCategory, type DismissFilter, type DismissFilterName }

const lang = (lng?: string) => lng ?? i18n.resolvedLanguage ?? 'es'

/** "Inglés", "Ubicación", ...: an unknown value is shown as it is. */
export function dismissCategoryLabel(category: string, lng?: string): string {
  return i18n.t(`opportunities.dismissCategories.${category}`, { lng: lang(lng), defaultValue: category })
}

/** "modalidad", "ubicación", ...: a filter's name for the middle of a sentence (an unknown one as it is). */
export function dismissFilterLabel(name: string, lng?: string): string {
  return i18n.t(`opportunities.dismissFilters.${name}`, { lng: lang(lng), defaultValue: name })
}

/** What the posting had for a failed filter, translated: "presencial", "Brasil, Chile", "2,500 USD/month". */
function foundText({ filter, found }: DismissFilter, lng?: string): string {
  if (found === '' || found === null || found === undefined) return ''
  const language = lang(lng)
  switch (filter) {
    case 'work_mode':
    case 'seniority':
      return choiceLabel(filter, String(found), undefined, language).toLocaleLowerCase(language)
    case 'location':
      return String(found)
        .split(',')
        .map((place) => place.trim())
        .filter(Boolean)
        .map((place) => i18n.t(`opportunities.geo.${place}`, { lng: language, defaultValue: place }))
        .join(', ')
    case 'salary':
      return i18n.t('opportunities.dismissFilters.salaryFound', { lng: language, amount: new Intl.NumberFormat(language).format(Number(found)) })
    default:
      return String(found)
  }
}

/** "modalidad (presencial)": one failed filter and what the posting had (just the filter when that is unknown),
 * followed by "(preferencia anterior)" when it failed under a past preference. */
export function failedFilterText(failure: DismissFilter, lng?: string): string {
  const found = foundText(failure, lng)
  const label = dismissFilterLabel(failure.filter, lng)
  const text = found ? `${label} (${found})` : label
  return failure.historical ? `${text} ${i18n.t('opportunities.dismissFilters.historical', { lng: lang(lng) })}` : text
}

/** "No cumple: modalidad (presencial), seniority (junior)", or null when no known filter failed. */
export function failedFiltersText(filters: readonly DismissFilter[] | undefined, lng?: string): string | null {
  const known = (filters ?? []).filter((f) => (DISMISS_FILTERS as readonly string[]).includes(f.filter))
  if (known.length === 0) return null
  return i18n.t('opportunities.card.failedFilters', { lng: lang(lng), filters: known.map((f) => failedFilterText(f, lng)).join(', ') })
}

export interface KeywordTerm {
  term: string
  /** Mean TF-IDF weight inside the category minus outside it (0-1). */
  score: number
  /** How many postings of the category contain it. */
  docs: number
}

export interface CategoryKeywords {
  category: DismissCategory
  docs: number
  /** False when the category has fewer than `min_keyword_docs` postings: `terms` is then empty. */
  enough_data: boolean
  terms: KeywordTerm[]
}

export interface WeeklyDismissals {
  /** The Monday that starts the week, local time (YYYY-MM-DD). */
  week_start: string
  total: number
  by_category: Partial<Record<DismissCategory, number>>
}

/** GET /api/opportunities/dismissals/insights/ */
export interface DismissalInsights {
  range: { from: string | null; to: string | null }
  timezone: string
  total: number
  /** Dismissed by the pipeline (rules, filters, the model) / by the user. */
  auto: number
  manual: number
  /** Sorted by count, descending. */
  by_category: { category: DismissCategory; count: number; share: number }[]
  by_category_source: { category: DismissCategory; source: SourceKey; count: number }[]
  /** Every week from the first to the last with data, gaps as zeros. */
  weekly: WeeklyDismissals[]
  top_category: DismissCategory | null
  /** The preference filters that failed, by count then priority; a row counts in each of its filters (absent on an older server). */
  by_filter?: { filter: DismissFilterName; count: number; share: number }[]
  /** Dismissed rows with at least one failed filter. */
  filtered_total?: number
  min_keyword_docs: number
  keywords: CategoryKeywords[]
}

export type SeriesKey = DismissCategory | 'rest'

/** The weekly stacks: the `limit` first categories of `ranked` as series, the others folded into "rest". */
export function weeklySeries(weekly: WeeklyDismissals[], ranked: readonly DismissCategory[], limit = 3) {
  const top = ranked.slice(0, limit)
  const hasRest = ranked.length > limit
  const keys: SeriesKey[] = hasRest ? [...top, 'rest'] : [...top]
  const weeks = weekly.map((week) => {
    const values = Object.fromEntries(keys.map((key) => [key, 0])) as Record<SeriesKey, number>
    for (const [category, count] of Object.entries(week.by_category) as [DismissCategory, number][]) {
      if (top.includes(category)) values[category] += count
      else if (hasRest) values.rest += count
    }
    return { week_start: week.week_start, total: week.total, values }
  })
  return { keys, weeks }
}

/** One row per category (in `ranked` order) with its sources in canonical order. */
export function sourceStacks(rows: DismissalInsights['by_category_source'], ranked: readonly DismissCategory[]) {
  return ranked.map((category) => {
    const segments = SOURCES.flatMap((source) => {
      const count = rows.find((row) => row.category === category && row.source === source)?.count ?? 0
      return count > 0 ? [{ source, count }] : []
    })
    return { category, total: segments.reduce((sum, s) => sum + s.count, 0), segments }
  })
}

/** "60 %": a 0-1 share as a whole percentage in the UI language. */
export function formatShare(value: number, lng?: string) {
  return new Intl.NumberFormat(lng, { style: 'percent', maximumFractionDigits: 0 }).format(value)
}

/** A `?from=`/`?to=` value: kept only when it is a real YYYY-MM-DD date. */
export function parseDateParam(raw: string | null): string {
  if (!raw || !/^\d{4}-\d{2}-\d{2}$/.test(raw)) return ''
  const date = new Date(`${raw}T00:00:00Z`)
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === raw ? raw : ''
}
