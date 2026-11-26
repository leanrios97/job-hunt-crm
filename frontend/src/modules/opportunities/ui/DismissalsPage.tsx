import { useId, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { useUrlFilters } from '../../../shared/lib'
import { EmptyState, PageHeader, QueryState, Skeleton, SkeletonRegion } from '../../../shared/ui'
import { useDismissalInsights } from '../hooks'
import { dismissCategoryLabel, formatShare, parseDateParam, type CategoryKeywords, type DismissalInsights } from '../model/dismissals'
import { sourceLabel } from '../model/sources'
import { SOURCES, type SourceKey } from '../model/types'
import { CategoryBars, CategorySourceBars, FilterUsageBars, WeeklyColumns } from './DismissalCharts'

const FILTER_KEYS = ['from', 'to', 'source'] as const

/** "Descartes": why postings get dismissed, by category, source and week, and the words each category shares. */
export function DismissalsPage() {
  const { t, i18n } = useTranslation()
  const lng = i18n.resolvedLanguage
  const { filters, update, reset, isFiltered } = useUrlFilters({ keys: FILTER_KEYS })
  const source = SOURCES.find((s) => s === filters.source) ?? ''
  const params = { from: parseDateParam(filters.from), to: parseDateParam(filters.to), source }
  const query = useDismissalInsights(params)

  return (
    <div>
      <PageHeader title={t('opportunities.dismissals.title')} />
      <Filters
        from={params.from}
        to={params.to}
        source={source}
        onChange={(patch) => update(patch)}
        onReset={isFiltered() ? () => reset() : undefined}
      />
      <QueryState query={query} loading={<DashboardSkeleton />}>
        {(data) => (data.total === 0 ? <NoDismissals /> : <Dashboard data={data} lng={lng} />)}
      </QueryState>
    </div>
  )
}

function Filters({ from, to, source, onChange, onReset }: {
  from: string
  to: string
  source: SourceKey | ''
  onChange: (patch: Partial<Record<(typeof FILTER_KEYS)[number], string>>) => void
  onReset?: () => void
}) {
  const { t, i18n } = useTranslation()
  const id = useId()
  const options: { value: SourceKey | ''; label: string }[] = [
    { value: '', label: t('opportunities.dismissals.allSources') },
    ...SOURCES.map((s) => ({ value: s, label: sourceLabel(s, i18n.resolvedLanguage) })),
  ]
  return (
    <div className="mb-4 flex flex-wrap items-end gap-x-4 gap-y-3">
      <div>
        <label htmlFor={`${id}-from`} className="field-label">{t('opportunities.dismissals.from')}</label>
        <input id={`${id}-from`} type="date" className="input" value={from} max={to || undefined} onChange={(e) => onChange({ from: e.target.value })} />
      </div>
      <div>
        <label htmlFor={`${id}-to`} className="field-label">{t('opportunities.dismissals.to')}</label>
        <input id={`${id}-to`} type="date" className="input" value={to} min={from || undefined} onChange={(e) => onChange({ to: e.target.value })} />
      </div>
      <fieldset>
        <legend className="field-label">{t('opportunities.dismissals.source')}</legend>
        <div className="flex min-h-9 flex-wrap items-center gap-x-4 gap-y-1">
          {options.map((option) => (
            <label key={option.value || 'all'} className="flex min-h-6 items-center gap-1.5 text-sm text-ink-2">
              <input type="radio" name={`${id}-source`} value={option.value} checked={source === option.value} onChange={() => onChange({ source: option.value })} />
              {option.label}
            </label>
          ))}
        </div>
      </fieldset>
      {onReset && (
        <button type="button" className="btn" onClick={onReset}>
          {t('opportunities.dismissals.clearFilters')}
        </button>
      )}
    </div>
  )
}

function NoDismissals() {
  const { t } = useTranslation()
  return (
    <div className="card">
      <EmptyState title={t('opportunities.dismissals.emptyTitle')}>{t('opportunities.dismissals.emptyText')}</EmptyState>
    </div>
  )
}

function DashboardSkeleton() {
  return (
    <SkeletonRegion className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-3">
        {[0, 1, 2].map((i) => (
          <Skeleton key={i} className="h-20 w-full" />
        ))}
      </div>
      <Skeleton className="h-56 w-full" />
    </SkeletonRegion>
  )
}

function Kpi({ label, value, detail }: { label: string; value: ReactNode; detail?: ReactNode }) {
  return (
    <div className="card p-4">
      <dt className="text-xs font-medium text-ink-3">{label}</dt>
      <dd className="mt-1 text-2xl font-semibold text-ink tabular-nums">{value}</dd>
      {detail && <dd className="mt-0.5 text-xs text-ink-3">{detail}</dd>}
    </div>
  )
}

function Dashboard({ data, lng }: { data: DismissalInsights; lng?: string }) {
  const { t } = useTranslation()
  const top = data.by_category[0]
  return (
    <div className="space-y-4">
      <section aria-label={t('opportunities.dismissals.kpis')}>
        <dl className="grid gap-3 sm:grid-cols-3">
          <Kpi label={t('opportunities.dismissals.total')} value={data.total} />
          <Kpi
            label={t('opportunities.dismissals.automatic')}
            value={formatShare(data.auto / data.total, lng)}
            detail={t('opportunities.dismissals.autoManual', { auto: data.auto, manual: data.manual })}
          />
          {top && (
            <Kpi
              label={t('opportunities.dismissals.topReason')}
              value={dismissCategoryLabel(top.category, lng)}
              detail={`${top.count} · ${formatShare(top.share, lng)}`}
            />
          )}
        </dl>
      </section>
      <div className="grid gap-4 lg:grid-cols-2">
        <CategoryBars data={data} lng={lng} />
        <CategorySourceBars data={data} lng={lng} />
        <FilterUsageBars data={data} lng={lng} />
      </div>
      <WeeklyColumns data={data} lng={lng} />
      <Keywords entries={data.keywords} lng={lng} />
    </div>
  )
}

function Keywords({ entries, lng }: { entries: CategoryKeywords[]; lng?: string }) {
  const { t } = useTranslation()
  const title = t('opportunities.dismissals.keywords')
  return (
    <section className="card p-4" aria-label={title}>
      <h2 className="text-sm font-semibold text-ink">{title}</h2>
      <p className="mt-0.5 text-xs text-ink-3">{t('opportunities.dismissals.keywordsHelp')}</p>
      <div className="mt-3 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {entries.map((entry) => (
          <CategoryKeywordList key={entry.category} entry={entry} lng={lng} />
        ))}
      </div>
    </section>
  )
}

function CategoryKeywordList({ entry, lng }: { entry: CategoryKeywords; lng?: string }) {
  const { t } = useTranslation()
  const label = dismissCategoryLabel(entry.category, lng)
  const max = Math.max(...entry.terms.map((term) => term.score), Number.EPSILON)
  return (
    <div>
      <h3 className="text-xs font-semibold text-ink">
        {label} <span className="font-normal text-ink-3">· {t('opportunities.dismissals.postings', { count: entry.docs })}</span>
      </h3>
      {entry.enough_data && entry.terms.length > 0 ? (
        <ul aria-label={label} className="mt-2 flex flex-wrap gap-1.5">
          {entry.terms.map((term) => (
            <li key={term.term} className="relative overflow-hidden rounded-full bg-bg px-2.5 py-0.5 text-xs text-ink ring-1 ring-line">
              {/* The wash behind the chip is the term's weight relative to the strongest one. */}
              <span aria-hidden="true" className="absolute inset-y-0 left-0 bg-sel" style={{ width: `${(term.score / max) * 100}%` }} />
              <span className="relative">
                {term.term} <span className="text-ink-3 tabular-nums">({term.docs})</span>
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-2 text-xs text-ink-3">
          {entry.enough_data ? t('opportunities.dismissals.noKeywords') : t('opportunities.dismissals.lowData')}
        </p>
      )}
    </div>
  )
}
