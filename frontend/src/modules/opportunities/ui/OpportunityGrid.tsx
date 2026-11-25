import { useTranslation } from 'react-i18next'
import { formatDate, safeHref, toggleOrdering } from '../../../shared/lib'
import { SortHeader } from '../../../shared/ui'
import { formatSalaryRange } from '../../applications'
import { choiceLabel } from '../../catalogs'
import { useAnalyzeOpportunity } from '../hooks'
import type { Ordering, SortField } from '../model/ordering'
import { dismissCategoryLabel, failedFiltersText } from '../model/dismissals'
import { postTitle } from '../model/post'
import type { ScoreThresholds } from '../model/score'
import { sourceLabel } from '../model/sources'
import type { ApplyResult, Opportunity, OpportunitySummary } from '../model/types'
import { AnalysisError, ScoreBadge } from './OpportunityCard'
import { OpportunityActions } from './OpportunityActions'
import { SourceBadge } from './SourceBadge'

/** The sortable columns, in display order; salary and actions sit between them unsorted. */
const LEADING: SortField[] = ['score', 'ai_score', 'title', 'company_name', 'source', 'work_mode', 'location']
const TRAILING: SortField[] = ['published_at', 'fetched_at']

interface GridProps {
  items: Opportunity[]
  ordering: Ordering
  onSort: (ordering: Ordering) => void
  ai?: OpportunitySummary['ai']
  thresholds?: ScoreThresholds
  onApplied: (result: ApplyResult) => void
}

/** The inbox as a table: one row per posting, sortable on the server by the column headers. */
export function OpportunityGrid({ items, ordering, onSort, ai, thresholds, onApplied }: GridProps) {
  const { t } = useTranslation()
  const header = (field: SortField) => (
    <SortHeader key={field} label={t(`opportunities.grid.${field}`)} field={field} ordering={ordering} onSort={(f) => onSort(toggleOrdering(ordering, f) as Ordering)} />
  )
  return (
    // Its own horizontal scroll: a narrow screen never scrolls the whole page sideways.
    <div className="card overflow-x-auto">
      <table className="table" aria-label={t('opportunities.card.listLabel')}>
        <thead>
          <tr>
            {LEADING.map(header)}
            <th>{t('opportunities.grid.salary')}</th>
            {TRAILING.map(header)}
            <th>{t('opportunities.grid.actions')}</th>
          </tr>
        </thead>
        <tbody>
          {items.map((o) => (
            <GridRow key={o.id} opportunity={o} ai={ai} thresholds={thresholds} onApplied={onApplied} />
          ))}
        </tbody>
      </table>
    </div>
  )
}

function GridRow({ opportunity: o, ai, thresholds, onApplied }: { opportunity: Opportunity; ai?: OpportunitySummary['ai']; thresholds?: ScoreThresholds; onApplied: (result: ApplyResult) => void }) {
  const { t, i18n } = useTranslation()
  const lng = i18n.resolvedLanguage
  const analyze = useAnalyzeOpportunity()
  const analyzed = analyze.data?.id === o.id && analyze.data.ai_analyzed_at ? analyze.data : o
  const isPost = o.kind === 'post'
  const title = isPost ? postTitle(o) : o.title
  const href = safeHref(o.url)
  const failedFilters = o.status === 'dismissed' ? failedFiltersText(o.dismiss_filters, lng) : null
  const linkLabel = isPost
    ? t('opportunities.card.openPostLabel', { title })
    : t('opportunities.card.openPostingLabel', { title: o.title, source: sourceLabel(o.source, lng) })
  return (
    <tr>
      <td>
        <ScoreBadge score={o.score} thresholds={thresholds} label={t('opportunities.card.score', { score: o.score })} />
      </td>
      <td className="whitespace-nowrap">
        {analyzed.ai_score !== null ? (
          <>
            <span className="sr-only">{t('opportunities.grid.aiScore', { score: analyzed.ai_score })}</span>
            <span aria-hidden="true" className="font-medium text-violet-900">
              {analyzed.ai_score}
            </span>
          </>
        ) : (
          <span className="text-slate-500">
            <span aria-hidden="true">—</span>
            <span className="sr-only">{t('opportunities.grid.notAnalyzed')}</span>
          </span>
        )}
      </td>
      <td className="min-w-56">
        {href ? (
          <a className="btn-link font-medium" href={href} target="_blank" rel="noopener noreferrer" aria-label={linkLabel}>
            {title}
          </a>
        ) : (
          <span className="font-medium text-slate-900">{title}</span>
        )}
        {o.status === 'dismissed' && o.dismiss_category && (
          <p className="mt-0.5 text-xs text-slate-600">
            {t('opportunities.card.dismissedCategory', { category: dismissCategoryLabel(o.dismiss_category, lng) })}
          </p>
        )}
        {failedFilters && <p className="mt-0.5 text-xs text-slate-600">{failedFilters}</p>}
      </td>
      <td className="min-w-32">{o.company_name || '—'}</td>
      <td>
        <SourceBadge source={o.source} />
      </td>
      <td className="whitespace-nowrap">{o.work_mode ? choiceLabel('work_mode', o.work_mode, undefined, lng) : '—'}</td>
      <td className="min-w-32">{o.location || '—'}</td>
      <td className="whitespace-nowrap">{formatSalaryRange(o, lng) ?? '—'}</td>
      <td className="whitespace-nowrap">{formatDate(o.published_at)}</td>
      <td className="whitespace-nowrap">{formatDate(o.fetched_at)}</td>
      <td>
        <div className="flex min-w-max items-center gap-1.5">
          <OpportunityActions
            opportunity={o}
            analysis={{ pending: analyze.isPending, done: Boolean(analyzed.ai_analyzed_at), run: () => analyze.mutate(o.id) }}
            onApplied={onApplied}
          />
        </div>
        {analyze.error && <AnalysisError error={analyze.error} ai={ai} />}
      </td>
    </tr>
  )
}
