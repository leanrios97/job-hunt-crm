import { useTranslation } from 'react-i18next'
import { Link, useLocation } from 'react-router'
import {
  FUNNEL_STAGES,
  OFF_FLOW_STAGES,
  StageGlyph,
  stageCounts,
  useLocalizedChoices,
  type Stage,
  type StageCount,
} from '../../modules/catalogs'
import { useDashboard } from '../../modules/dashboard'
import { useOpportunitySummary } from '../../modules/opportunities'

function Segment({ stage, data, current }: { stage: Stage; data: StageCount; current: boolean }) {
  const { t } = useTranslation()
  const label = t(`stages.${stage}`)
  const to = data.statuses.length ? `/applications?${new URLSearchParams({ status: data.statuses.join(',') })}` : '/applications'
  return (
    <Link
      to={to}
      className={`seg st-${stage} ${data.count ? '' : 'is-zero'}`}
      aria-label={t('stages.count', { stage: label, count: data.count })}
      aria-current={current ? 'true' : undefined}
    >
      <StageGlyph stage={stage} />
      <span className="seg-name">{label}</span>
      <span className="seg-count num">{data.count}</span>
    </Link>
  )
}

/**
 * The pipeline, always visible under the top bar: new opportunities feeding in, the funnel
 * stages and the off-flow ones, each with its live count and a link to its applications.
 */
export function StageStrip() {
  const { t } = useTranslation()
  const { pathname, search } = useLocation()
  const dashboard = useDashboard()
  const summary = useOpportunitySummary()
  const { data: choices } = useLocalizedChoices()

  const catalog = choices?.status ?? []
  // Catalog statuses with no applications still belong to their stage (for the link).
  const statusCounts = {
    ...Object.fromEntries(catalog.map((item) => [item.value, 0])),
    ...(dashboard.data?.status_counts ?? {}),
  }
  const stages = stageCounts(statusCounts, catalog)
  const newCount = summary.data?.counts?.new

  const filtered = pathname === '/applications' ? new URLSearchParams(search).getAll('status').join(',').split(',').filter(Boolean).sort() : []
  const isCurrent = (stage: Stage) =>
    filtered.length > 0 && stages[stage].statuses.length > 0 && filtered.join(',') === stages[stage].statuses.join(',')

  return (
    <div className="strip-wrap">
      <nav className="strip" aria-label={t('stages.stripLabel')}>
        {newCount !== undefined && (
          <Link
            to="/opportunities"
            className="seg st-feed strip-feed"
            aria-label={t('stages.count', { stage: t('stages.feed'), count: newCount })}
            aria-current={pathname === '/opportunities' ? 'true' : undefined}
          >
            <StageGlyph stage="feed" />
            <span className="seg-name">{t('stages.feedShort')}</span>
            <span className="seg-count num">{newCount}</span>
          </Link>
        )}
        {dashboard.data && (
          <>
            <div className="strip-group">
              {FUNNEL_STAGES.map((stage) => (
                <Segment key={stage} stage={stage} data={stages[stage]} current={isCurrent(stage)} />
              ))}
            </div>
            <div className="strip-group off">
              <span className="strip-note">{t('stages.offFlow')}</span>
              {OFF_FLOW_STAGES.map((stage) => (
                <Segment key={stage} stage={stage} data={stages[stage]} current={isCurrent(stage)} />
              ))}
            </div>
          </>
        )}
      </nav>
    </div>
  )
}
