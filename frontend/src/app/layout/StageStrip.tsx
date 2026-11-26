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
import { useStatusCounts } from '../../modules/dashboard'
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

/** Same footprint as the real strip (feed + funnel + off-flow), so nothing jumps when it fills. */
function StripSkeleton() {
  return (
    <div data-testid="strip-skeleton" className="contents" aria-hidden="true">
      <span className="seg seg-skeleton strip-feed" />
      <div className="strip-group">
        {FUNNEL_STAGES.map((stage) => (
          <span key={stage} className="seg seg-skeleton" />
        ))}
      </div>
      <div className="strip-group off">
        {OFF_FLOW_STAGES.map((stage) => (
          <span key={stage} className="seg seg-skeleton" />
        ))}
      </div>
    </div>
  )
}

/**
 * The pipeline, always visible under the top bar: new opportunities feeding in, the funnel
 * stages and the off-flow ones, each with its live count and a link to its applications.
 */
export function StageStrip() {
  const { t } = useTranslation()
  const { pathname, search } = useLocation()
  const counts = useStatusCounts()
  const summary = useOpportunitySummary()
  const { data: choices } = useLocalizedChoices()

  const catalog = choices?.status ?? []
  // Catalog statuses with no applications still belong to their stage (for the link).
  const statusCounts = {
    ...Object.fromEntries(catalog.map((item) => [item.value, 0])),
    ...(counts.data?.status_counts ?? {}),
  }
  const stages = stageCounts(statusCounts, catalog)
  const newCount = summary.data?.counts?.new

  const filtered = pathname === '/applications' ? new URLSearchParams(search).getAll('status').join(',').split(',').filter(Boolean).sort() : []
  const isCurrent = (stage: Stage) =>
    filtered.length > 0 && stages[stage].statuses.length > 0 && filtered.join(',') === stages[stage].statuses.join(',')

  // The feed and the stages appear together: wait until the summary has settled too (a failed
  // summary only leaves the feed out).
  const ready = counts.isSuccess && !summary.isPending
  const failed = counts.isError

  return (
    <div className="strip-wrap">
      <nav className="strip" aria-label={t('stages.stripLabel')} aria-busy={!ready && !failed}>
        {failed ? (
          <p className="strip-error" role="alert">
            {t('stages.loadError')}
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => {
                void counts.refetch()
                if (summary.isError) void summary.refetch()
              }}
            >
              {t('stages.retry')}
            </button>
          </p>
        ) : !ready ? (
          <StripSkeleton />
        ) : (
          <>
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
