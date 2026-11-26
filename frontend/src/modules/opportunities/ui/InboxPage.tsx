import { useId, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useSearchParams } from 'react-router'
import { ApiError } from '../../../shared/api'
import { useToast } from '../../../shared/feedback'
import { Empty, ErrorMessage, PageHeader, Pagination, Select, Skeleton, SkeletonRegion, Tabs } from '../../../shared/ui'
import { useOpportunities, useOpportunitySummary, useRunSearch } from '../hooks'
import { formatAiCost, linkedinStatus, postsPendingText, runStatus } from '../model/describe'
import { orderingParts, parseOrdering, parseView, type InboxView } from '../model/ordering'
import { parseKindParam, parseSourceParam, runRequestSources } from '../model/sources'
import {
  OPPORTUNITY_STATUSES,
  type ApplyResult,
  type FetchRun,
  type OpportunityKind,
  type OpportunityStatus,
  type OpportunitySummary,
  type Ordering,
  type SourceOutcome,
} from '../model/types'
import { KindFilter, SourceFilter } from './InboxFilters'
import { OpportunityGrid } from './OpportunityGrid'
import { PreferencesPanel } from './PreferencesPanel'
import { RunResultList, RunSourcesSelect } from './RunControls'
import { TriageList } from './TriageList'
import { useRunSources } from './useRunSources'

const PAGE_SIZE = 25
/** The cards' sort presets; any other order (picked in the grid) is added as one more option. */
const ORDERINGS: { value: Ordering; key: 'opportunities.sort.score' | 'opportunities.sort.date' }[] = [
  { value: '-score', key: 'opportunities.sort.score' },
  { value: '-published_at', key: 'opportunities.sort.date' },
]

/** The opportunities inbox: postings found by the daily search, by status. */
export function InboxPage() {
  const { t, i18n } = useTranslation()
  const toast = useToast()
  const [params, setParams] = useSearchParams()
  // Filters live in the URL; invalid values fall back to "no filter".
  const sources = parseSourceParam(params.get('source'))
  const sourceParam = sources.join(',')
  const kind = parseKindParam(params.get('kind'))
  const summary = useOpportunitySummary(sourceParam ? { source: sourceParam } : {})
  const run = useRunSearch()
  const [runSources, setRunSources] = useRunSources()
  const [outcomes, setOutcomes] = useState<SourceOutcome[] | null>(null)
  const [runError, setRunError] = useState<unknown>(null)
  const [applied, setApplied] = useState<ApplyResult | null>(null)
  // The summary's counts already follow the source filter; the kind narrows them further.
  const allCounts = summary.data?.counts
  const counts = kind ? (summary.data?.by_kind?.[kind] ?? allCounts) : allCounts
  const total = allCounts ? OPPORTUNITY_STATUSES.reduce((sum, s) => sum + allCounts[s], 0) : null
  const [prefsOpen, setPrefsOpen] = useState(false)
  // The order is the API's `ordering`, applied on the server to the whole (paginated) result set.
  const ordering = parseOrdering(params.get('sort'))
  const view = parseView(params.get('view'))
  // The page belongs to the tab it was picked on: another tab starts on the first one. Changing a
  // filter or the order goes back to it in their handlers, so the list stays mounted and keeps
  // showing the previous rows while the new ones load.
  const activeStatus = params.get('status')
  const [paging, setPaging] = useState({ status: activeStatus, page: 1 })
  const page = paging.status === activeStatus ? paging.page : 1
  const setPage = (next: number) => setPaging({ status: activeStatus, page: next })
  // Nothing stored at all (not just nothing under the source filter): the preferences come first.
  const nothingYet = total === 0 && sources.length === 0
  const showPrefs = prefsOpen || nothingYet
  const lng = i18n.resolvedLanguage
  const linkedin = summary.data ? linkedinStatus(summary.data.latest_linkedin_run, undefined, lng) : null
  // Stored posts the model has not read yet are part of the LinkedIn Posts line.
  const linkedinPosts = summary.data
    ? [
        linkedinStatus(summary.data.latest_linkedin_post_run, undefined, lng, 'posts'),
        postsPendingText(summary.data.posts_pending_analysis, lng),
      ]
        .filter(Boolean)
        .join(' · ') || null
    : null

  async function searchNow() {
    setRunError(null)
    setOutcomes(null)
    try {
      const result = await run.mutateAsync(runRequestSources(runSources))
      if (result.sources?.length) {
        setOutcomes(result.sources)
        const searched = result.sources.filter((o) => o.status === 'ran' || o.status === 'partial')
        if (searched.length) toast.success(t('opportunities.run.result', { count: searched.reduce((sum, o) => sum + o.new_count, 0) }))
      } else if (result.ok === false) toast.error(runStatus(result as FetchRun, undefined, lng))
      else toast.success(t('opportunities.run.result', { count: result.new_count ?? 0 }))
    } catch (error) {
      if (error instanceof ApiError && error.status === 400) setRunError(error)
      else toast.error(error instanceof ApiError && error.status === 409 ? t('opportunities.run.inProgress') : error instanceof Error ? error.message : t('errors.generic'))
    }
  }

  function setFilter(name: 'source' | 'kind' | 'view', value: string) {
    // The view only changes how the same page looks.
    if (name !== 'view') setPage(1)
    setParams(
      (current) => {
        const next = new URLSearchParams(current)
        if (value) next.set(name, value)
        else next.delete(name)
        return next
      },
      { replace: true },
    )
  }

  // The toast says what happened; the notice below keeps the link to the application.
  function onApplied(result: ApplyResult) {
    toast.success(result.already_tracked ? t('toasts.opportunityAlreadyTracked') : t('toasts.opportunityApplied'))
    setApplied(result)
  }

  function setOrdering(value: Ordering) {
    setPage(1)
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
        lede={
          <div className="flex flex-col gap-0.5">
            <p role="status">{summary.data ? runStatus(summary.data.latest_run, undefined, i18n.resolvedLanguage) : ' '}</p>
            {linkedin && <p>{linkedin}</p>}
            {linkedinPosts && <p>{linkedinPosts}</p>}
          </div>
        }
        actions={
          <>
            <div className="flex flex-wrap items-end gap-2">
              <button type="button" className="btn" aria-expanded={showPrefs} onClick={() => setPrefsOpen((v) => !v)} disabled={nothingYet}>
                {showPrefs ? t('opportunities.hidePreferences') : t('opportunities.preferences')}
              </button>
              <RunSourcesSelect selected={runSources} onChange={setRunSources} disabled={run.isPending} />
              <button type="button" className="btn btn-primary" onClick={() => void searchNow()} disabled={run.isPending}>
                {run.isPending ? t('opportunities.searching') : t('opportunities.searchNow')}
              </button>
            </div>
          </>
        }
      />
      {run.isPending && (
        <p role="status" className="mb-4 text-sm text-slate-600">
          {t('opportunities.run.progress')}
        </p>
      )}
      {runError !== null && (
        <div className="mb-4">
          <ErrorMessage error={runError} />
        </div>
      )}
      {outcomes && <RunResultList outcomes={outcomes} onClose={() => setOutcomes(null)} />}

      {showPrefs && <PreferencesPanel onSaved={() => setPrefsOpen(false)} />}

      {applied && applied.application !== null && (
        <div role="status" className="mb-4 flex items-center justify-between gap-3 rounded-ctl border border-line bg-surface px-4 py-2.5 text-sm shadow-[inset_3px_0_0_var(--s-applied)]">
          <span>
            {t(applied.already_tracked ? 'opportunities.applied.alreadyTracked' : 'opportunities.applied.message', { title: applied.title })}{' '}
            <Link className="btn-link font-medium" to={`/applications/${applied.application}`}>
              {t('opportunities.applied.open')}
            </Link>
          </span>
          <button type="button" className="icon-btn size-7" aria-label={t('opportunities.applied.close')} onClick={() => setApplied(null)}>
            <span aria-hidden="true">×</span>
          </button>
        </div>
      )}

      <div className="mb-4 flex flex-wrap items-end justify-between gap-x-5 gap-y-3 text-sm">
        <div className="flex flex-wrap items-end gap-3">
          <KindFilter kind={kind} onChange={(value) => setFilter('kind', value)} />
          <SourceFilter selected={sources} counts={summary.data?.by_source} onChange={(value) => setFilter('source', value)} />
        </div>
        <div className="flex flex-wrap items-end gap-3">
          {/* The grid sorts from its column headers; the cards from this control. */}
          {view === 'cards' && <SortSelect ordering={ordering} onChange={setOrdering} />}
          <ViewToggle view={view} onChange={(value) => setFilter('view', value === 'grid' ? 'grid' : '')} />
        </div>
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
              <OpportunityList
                key={status}
                status={status}
                page={page}
                onPage={setPage}
                ordering={ordering}
                view={view}
                onSort={setOrdering}
                kind={kind}
                source={sourceParam}
                ai={summary.data?.ai}
                thresholds={summary.data?.score_thresholds}
                empty={nothingYet}
                onApplied={onApplied}
              />
            ),
          }
        })}
      />
    </>
  )
}

interface ListProps {
  status: OpportunityStatus
  page: number
  onPage: (page: number) => void
  ordering: Ordering
  view: InboxView
  onSort: (ordering: Ordering) => void
  /** '' for every kind. */
  kind: OpportunityKind | ''
  /** Comma-separated source keys; '' for every source. */
  source: string
  ai?: OpportunitySummary['ai']
  thresholds?: OpportunitySummary['score_thresholds']
  /** Nothing in any status yet: the first-run message instead of the per-status one. */
  empty: boolean
  onApplied: (result: ApplyResult) => void
}

function OpportunityList({ status, page, onPage, ordering, view, onSort, kind, source, ai, thresholds, empty, onApplied }: ListProps) {
  const { t } = useTranslation()
  const { i18n } = useTranslation()
  const list = useOpportunities({ status, ordering, ...(kind && { kind }), ...(source && { source }), page: String(page) })
  // The AI cost note is said once for the whole list, not repeated on every card.
  const costNote =
    ai && status !== 'dismissed'
      ? t('opportunities.ai.costHint', {
          model: ai.model,
          cap: formatAiCost(ai.daily_cap_usd, i18n.resolvedLanguage),
          spent: formatAiCost(ai.spent_today_usd, i18n.resolvedLanguage),
        })
      : null

  if (list.error) return <ErrorMessage error={list.error} />
  if (!list.data) return <ListSkeleton />
  if (list.data.count === 0) return <Empty>{empty ? t('opportunities.empty') : t(`opportunities.emptyStatus.${status}`)}</Empty>
  // A new order, filter or page is loading: the previous rows stay, dimmed, instead of a skeleton.
  const refreshing = list.isPlaceholderData
  return (
    <div aria-busy={refreshing} className={`transition-opacity ${refreshing ? 'opacity-60' : ''}`}>
      {view === 'grid' ? (
        <>
          {costNote && <p className="mb-2 text-[13px] text-ink-2">{costNote}</p>}
          <OpportunityGrid items={list.data.results} ordering={ordering} onSort={onSort} ai={ai} thresholds={thresholds} onApplied={onApplied} />
        </>
      ) : (
        <TriageList
          // A new page, order or filter is a new list: the selection starts over at its first row.
          key={[page, ordering, kind, source].join('|')}
          items={list.data.results}
          count={list.data.count}
          ai={ai}
          thresholds={thresholds}
          onApplied={onApplied}
          note={costNote}
          busy={refreshing}
        />
      )}
      {list.data.count > PAGE_SIZE && <Pagination page={page} count={list.data.count} pageSize={PAGE_SIZE} onPage={onPage} />}
    </div>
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

/** "Sort by" for the cards: the presets, plus the current order when the grid picked another one. */
function SortSelect({ ordering, onChange }: { ordering: Ordering; onChange: (ordering: Ordering) => void }) {
  const { t } = useTranslation()
  const custom = ORDERINGS.some((o) => o.value === ordering) ? null : orderingParts(ordering)
  return (
    <div className="flex items-center gap-2">
      <label htmlFor="opportunity-sort" className="font-medium text-ink-2">
        {t('opportunities.sort.label')}
      </label>
      <Select
        id="opportunity-sort"
        className="w-auto min-w-[15ch]"
        value={ordering}
        onValueChange={(value) => onChange(parseOrdering(value))}
        options={[
          ...ORDERINGS.map((o) => ({ value: o.value, label: t(o.key) })),
          ...(custom
            ? [
                {
                  value: ordering,
                  label: t('opportunities.sort.custom', {
                    column: t(`opportunities.grid.${custom.field}`),
                    direction: t(custom.descending ? 'opportunities.sort.descending' : 'opportunities.sort.ascending'),
                  }),
                },
              ]
            : []),
        ]}
      />
    </div>
  )
}

const VIEW_OPTIONS: readonly InboxView[] = ['cards', 'grid']

/** Segmented "Cards / Grid" control; the choice lives in `?view=`. */
function ViewToggle({ view, onChange }: { view: InboxView; onChange: (view: InboxView) => void }) {
  const { t } = useTranslation()
  const labelId = useId()
  return (
    <div>
      <span id={labelId} className="field-label">
        {t('opportunities.view.label')}
      </span>
      <div role="group" aria-labelledby={labelId} className="seg-ctl">
        {VIEW_OPTIONS.map((value) => (
          <button
            key={value}
            type="button"
            aria-pressed={view === value}
            onClick={() => onChange(value)}
          >
            {t(`opportunities.view.${value}`)}
          </button>
        ))}
      </div>
    </div>
  )
}
