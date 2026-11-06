import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useSearchParams } from 'react-router'
import { ApiError } from '../../../shared/api'
import { useToast } from '../../../shared/feedback'
import { Empty, ErrorMessage, PageHeader, Pagination, Skeleton, SkeletonRegion, Tabs } from '../../../shared/ui'
import { useOpportunities, useOpportunitySummary, useRunSearch } from '../hooks'
import { runStatus } from '../model/describe'
import { OPPORTUNITY_STATUSES, type ApplyResult, type OpportunityStatus, type OpportunitySummary, type Ordering } from '../model/types'
import { OpportunityCard } from './OpportunityCard'
import { PreferencesPanel } from './PreferencesPanel'

const PAGE_SIZE = 25
const ORDERINGS: { value: Ordering; key: 'opportunities.sort.score' | 'opportunities.sort.date' }[] = [
  { value: '-score', key: 'opportunities.sort.score' },
  { value: '-published_at', key: 'opportunities.sort.date' },
]

const isOrdering = (value: string | null): value is Ordering => ORDERINGS.some((o) => o.value === value)

/** The opportunities inbox: postings found by the daily search, by status. */
export function InboxPage() {
  const { t, i18n } = useTranslation()
  const toast = useToast()
  const [params, setParams] = useSearchParams()
  const summary = useOpportunitySummary()
  const run = useRunSearch()
  const [applied, setApplied] = useState<ApplyResult | null>(null)
  const counts = summary.data?.counts
  const total = counts ? OPPORTUNITY_STATUSES.reduce((sum, s) => sum + counts[s], 0) : null
  const [prefsOpen, setPrefsOpen] = useState(false)
  const requested = params.get('sort')
  const ordering: Ordering = isOrdering(requested) ? requested : '-score'
  // Nothing found yet: the preferences are the first thing to fill in.
  const showPrefs = prefsOpen || total === 0

  async function searchNow() {
    try {
      const result = await run.mutateAsync()
      if (result.ok) toast.success(t('opportunities.run.result', { count: result.new_count }))
      else toast.error(runStatus(result, undefined, i18n.resolvedLanguage))
    } catch (error) {
      toast.error(
        error instanceof ApiError && error.status === 409 ? t('opportunities.run.inProgress') : error instanceof Error ? error.message : t('errors.generic'),
      )
    }
  }

  // The toast says what happened; the notice below keeps the link to the application.
  function onApplied(result: ApplyResult) {
    toast.success(result.already_tracked ? t('toasts.opportunityAlreadyTracked') : t('toasts.opportunityApplied'))
    setApplied(result)
  }

  function setOrdering(value: Ordering) {
    setParams(
      (current) => {
        const next = new URLSearchParams(current)
        next.set('sort', value)
        return next
      },
      { replace: true },
    )
  }

  return (
    <>
      <PageHeader
        title={t('opportunities.title')}
        actions={
          <>
            <button type="button" className="btn" aria-expanded={showPrefs} onClick={() => setPrefsOpen((v) => !v)} disabled={total === 0}>
              {showPrefs ? t('opportunities.hidePreferences') : t('opportunities.preferences')}
            </button>
            <button type="button" className="btn btn-primary" onClick={() => void searchNow()} disabled={run.isPending}>
              {run.isPending ? t('opportunities.searching') : t('opportunities.searchNow')}
            </button>
          </>
        }
      />
      <p role="status" className="-mt-2 mb-4 text-sm text-slate-600">
        {summary.data ? runStatus(summary.data.latest_run, undefined, i18n.resolvedLanguage) : ' '}
      </p>

      {showPrefs && <PreferencesPanel onSaved={() => setPrefsOpen(false)} />}

      {applied && applied.application !== null && (
        <div role="status" className="mb-4 flex items-center justify-between gap-3 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-900">
          <span>
            {t(applied.already_tracked ? 'opportunities.applied.alreadyTracked' : 'opportunities.applied.message', { title: applied.title })}{' '}
            <Link className="btn-link font-medium" to={`/applications/${applied.application}`}>
              {t('opportunities.applied.open')}
            </Link>
          </span>
          <button type="button" className="rounded px-1 text-emerald-700 hover:bg-emerald-100" aria-label={t('opportunities.applied.close')} onClick={() => setApplied(null)}>
            <span aria-hidden="true">×</span>
          </button>
        </div>
      )}

      <div className="mb-3 flex items-center justify-end gap-2 text-sm">
        <label htmlFor="opportunity-sort" className="text-slate-600">
          {t('opportunities.sort.label')}
        </label>
        <select id="opportunity-sort" className="input w-auto" value={ordering} onChange={(e) => setOrdering(e.target.value as Ordering)}>
          {ORDERINGS.map((o) => (
            <option key={o.value} value={o.value}>
              {t(o.key)}
            </option>
          ))}
        </select>
      </div>

      <Tabs
        label={t('opportunities.statusTabs')}
        param="status"
        tabs={OPPORTUNITY_STATUSES.map((status) => {
          const label = t(`opportunities.status.${status}`)
          return {
            id: status,
            label: counts ? t('opportunities.tabCount', { label, count: counts[status] }) : label,
            content: (
              <OpportunityList key={`${status}${ordering}`} status={status} ordering={ordering} ai={summary.data?.ai} thresholds={summary.data?.score_thresholds} empty={total === 0} onApplied={onApplied} />
            ),
          }
        })}
      />
    </>
  )
}

interface ListProps {
  status: OpportunityStatus
  ordering: Ordering
  ai?: OpportunitySummary['ai']
  thresholds?: OpportunitySummary['score_thresholds']
  /** Nothing in any status yet: the first-run message instead of the per-status one. */
  empty: boolean
  onApplied: (result: ApplyResult) => void
}

function OpportunityList({ status, ordering, ai, thresholds, empty, onApplied }: ListProps) {
  const { t } = useTranslation()
  const [page, setPage] = useState(1)
  const list = useOpportunities({ status, ordering, page: String(page) })

  if (list.error) return <ErrorMessage error={list.error} />
  if (!list.data) return <ListSkeleton />
  if (list.data.count === 0) return <Empty>{empty ? t('opportunities.empty') : t(`opportunities.emptyStatus.${status}`)}</Empty>
  return (
    <>
      <ul aria-label={t('opportunities.card.listLabel')} className="space-y-3">
        {list.data.results.map((opportunity) => (
          <li key={opportunity.id}>
            <OpportunityCard opportunity={opportunity} ai={ai} thresholds={thresholds} onApplied={onApplied} />
          </li>
        ))}
      </ul>
      {list.data.count > PAGE_SIZE && <Pagination page={page} count={list.data.count} pageSize={PAGE_SIZE} onPage={setPage} />}
    </>
  )
}

function ListSkeleton() {
  const { t } = useTranslation()
  return (
    <SkeletonRegion label={t('opportunities.loading')}>
      <div className="space-y-3">
        {Array.from({ length: 3 }, (_, i) => (
          <div key={i} className="card space-y-2 p-4">
            <Skeleton className="h-4 w-1/2" />
            <Skeleton className="h-3 w-1/3" />
            <Skeleton className="h-3 w-3/4" />
          </div>
        ))}
      </div>
    </SkeletonRegion>
  )
}
