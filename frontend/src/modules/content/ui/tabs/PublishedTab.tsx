import { useState } from 'react'
import { Link } from 'react-router'
import type { Id } from '../../../../shared/api'
import { formatDate, safeHref } from '../../../../shared/lib'
import { usePublished } from '../../hooks'
import { useContentT } from '../../i18n'
import { formatCount, formatLocalDay } from '../../model/format'
import { METRIC_FIELDS, type PublishedVariant } from '../../model/types'
import { contentPaths } from '../../paths'
import { QueryState } from '../common/QueryState'
import { FormatBadge } from '../common/FormatBadge'
import { MetricsDialog } from '../forms/MetricsDialog'
import { PublicationButtons } from '../forms/PublicationButtons'
import { PublicationWizard } from '../forms/PublicationWizard'
import type { WizardKind } from '../../model/publication'

/** History of what the project already published, with the latest metrics of each publication. */
export function PublishedTab({ projectId }: { projectId: Id }) {
  const t = useContentT()
  const published = usePublished(projectId)
  const [metricsFor, setMetricsFor] = useState<PublishedVariant | null>(null)
  const [wizard, setWizard] = useState<WizardKind | null>(null)

  return (
    <>
      <QueryState
        query={published}
        isEmpty={(rows) => rows.length === 0}
        empty={
          <div className="space-y-3">
            <p>{t('published.empty')}</p>
            <p className="text-sm">{t('published.emptyHint')}</p>
            <div className="flex justify-center">
              <PublicationButtons onOpen={setWizard} />
            </div>
          </div>
        }
      >
        {(rows) => {
          // A metric no publication has a value for is left out instead of a wall of dashes.
          const metricFields = METRIC_FIELDS.filter((f) => rows.some((row) => row.latest_metrics?.[f] != null))
          return (
            <div className="space-y-3">
              <div className="flex justify-end">
                <PublicationButtons onOpen={setWizard} />
              </div>
              <div className="card overflow-x-auto">
                <table className="table">
                  <thead>
                    <tr>
                      <th>{t('published.piece')}</th>
                      <th>{t('published.account')}</th>
                      <th>{t('published.publishedAt')}</th>
                      {metricFields.map((f) => (
                        <th key={f}>{t(`metricFields.${f}`)}</th>
                      ))}
                      <th>{t('published.metricsDate')}</th>
                      <th>
                        <span className="sr-only">{t('common.actions')}</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((row) => (
                      <tr key={row.id}>
                        <td>
                          <Link className="btn-link" to={contentPaths.piece(row.piece)}>
                            {row.piece_title}
                          </Link>
                          <span className="ml-2"><FormatBadge format={row.format} /></span>
                          {safeHref(row.url) && (
                            <a className="ml-2 text-xs text-accent-text hover:underline" href={safeHref(row.url)} target="_blank" rel="noopener noreferrer">
                              {t('published.openPost')}
                            </a>
                          )}
                        </td>
                        <td>{`${t(`platforms.${row.platform}`)} · ${row.handle}`}</td>
                        <td>{formatLocalDay(row.published_at)}</td>
                        {metricFields.map((f) => (
                          <td key={f}>{row.latest_metrics ? formatCount(row.latest_metrics[f]) : '—'}</td>
                        ))}
                        <td>{row.latest_metrics ? formatDate(row.latest_metrics.date) : t('published.noMetrics')}</td>
                        <td className="whitespace-nowrap text-right">
                          <button type="button" className="btn-link" onClick={() => setMetricsFor(row)}>
                            {t('published.loadMetrics')}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )
        }}
      </QueryState>
      {wizard && <PublicationWizard kind={wizard} projectId={projectId} onClose={() => setWizard(null)} />}
      {metricsFor && (
        <MetricsDialog
          variantId={metricsFor.id}
          label={`${metricsFor.piece_title} · ${metricsFor.handle}`}
          onClose={() => setMetricsFor(null)}
        />
      )}
    </>
  )
}
