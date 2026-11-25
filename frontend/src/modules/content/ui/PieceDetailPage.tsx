import { useState, type ReactNode } from 'react'
import { useNavigate, useParams } from 'react-router'
import { ALL } from '../../../shared/api'
import { toast } from '../../../shared/feedback'
import { formatDate, formatDateTime, safeHref } from '../../../shared/lib'
import { Card, PageHeader } from '../../../shared/ui'
import { content } from '../hooks'
import { translate, useContentT } from '../i18n'
import { formatCount } from '../model/format'
import { latestSnapshot } from '../model/metrics'
import { METRIC_FIELDS, type Account, type Piece, type PlatformVariant } from '../model/types'
import { contentPaths } from '../paths'
import { FormatBadge } from './common/FormatBadge'
import { QueryState } from './common/QueryState'
import { StatusBadge } from './common/StatusBadge'
import { useConfirmDelete } from './common/useConfirmDelete'
import { MetricsDialog } from './forms/MetricsDialog'
import { PieceDialog } from './forms/PieceDialog'
import { VariantDialog } from './forms/VariantDialog'

/** One piece with its details and one publication per platform account. */
export function PieceDetailPage() {
  const pieceId = Number(useParams().pieceId)
  const piece = content.pieces.useDetail(Number.isInteger(pieceId) ? pieceId : undefined)
  return <QueryState query={piece}>{(data) => <PieceView piece={data} />}</QueryState>
}

function PieceView({ piece }: { piece: Piece }) {
  const t = useContentT()
  const navigate = useNavigate()
  const save = content.pieces.useSave()
  const topics = content.topics.useList({ ...ALL, project: piece.project })
  const { askDelete, confirmDialog } = useConfirmDelete(content.pieces.useDelete())
  const [editing, setEditing] = useState(false)
  const topicName = topics.data?.results.find((topic) => topic.id === piece.topic)?.name

  const toggleProduced = () =>
    save.mutate(
      { id: piece.id, data: { production_done: !piece.production_done } },
      { onError: () => toast.error(translate('errors.generic')) },
    )

  return (
    <>
      <PageHeader
        title={piece.title}
        back={{ to: contentPaths.project(piece.project, 'pieces'), label: t('project.pieces') }}
        actions={
          <>
            <button type="button" className="btn" disabled={save.isPending} onClick={toggleProduced}>
              {piece.production_done ? t('piece.markPending') : t('overview.markProduced')}
            </button>
            <button type="button" className="btn" onClick={() => setEditing(true)}>
              {t('piece.edit')}
            </button>
            <button
              type="button"
              className="btn btn-danger"
              onClick={() =>
                void askDelete(piece.id, {
                  title: t('pieces.deleteTitle'),
                  message: t('pieces.deleteMessage', { title: piece.title }),
                  success: t('toasts.pieceDeleted'),
                }).then((deleted) => deleted && navigate(contentPaths.project(piece.project, 'pieces'), { replace: true }))
              }
            >
              {t('piece.delete')}
            </button>
          </>
        }
      />

      <Card className="mb-4">
        <dl className="grid gap-3 text-sm sm:grid-cols-4">
          <Detail label={t('fields.topic')} value={topicName ?? '—'} />
          <Detail label={t('fields.format')} value={<FormatBadge format={piece.format} />} />
          <Detail label={t('fields.productionDate')} value={formatDate(piece.production_date)} />
          <Detail label={t('fields.status')} value={piece.production_done ? t('piece.produced') : t('piece.pending')} />
        </dl>
        {piece.description && <p className="mt-3 text-sm whitespace-pre-line text-slate-700">{piece.description}</p>}
      </Card>

      <VariantsSection piece={piece} />

      {editing && <PieceDialog projectId={piece.project} piece={piece} onClose={() => setEditing(false)} />}
      {confirmDialog}
    </>
  )
}

function Detail({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div>
      <dt className="text-xs font-medium text-slate-500">{label}</dt>
      <dd className="text-slate-900">{value}</dd>
    </div>
  )
}

function VariantsSection({ piece }: { piece: Piece }) {
  const t = useContentT()
  const variants = content.variants.useList({ ...ALL, piece: piece.id })
  const accounts = content.accounts.useList({ ...ALL, project: piece.project })
  const { askDelete, confirmDialog } = useConfirmDelete(content.variants.useDelete())
  const [editing, setEditing] = useState<PlatformVariant | 'new' | null>(null)
  const [metricsFor, setMetricsFor] = useState<{ variant: PlatformVariant; label: string } | null>(null)
  const accountOf = new Map((accounts.data?.results ?? []).map((account) => [account.id, account]))
  const labelOf = (account: Account | undefined) => (account ? `${t(`platforms.${account.platform}`)} · ${account.handle}` : '—')

  return (
    <Card
      title={t('variants.title')}
      actions={
        <button type="button" className="btn btn-primary" onClick={() => setEditing('new')}>
          {t('variants.new')}
        </button>
      }
    >
      <QueryState query={variants} isEmpty={(d) => d.results.length === 0} empty={t('variants.empty')}>
        {(data) => (
          <ul className="divide-y divide-slate-100">
            {data.results.map((variant) => {
              const label = labelOf(accountOf.get(variant.account))
              const href = safeHref(variant.url)
              return (
                <li key={variant.id} className="space-y-1 py-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="font-medium text-slate-900">{label}</p>
                    <StatusBadge kind="variant" status={variant.status} />
                  </div>
                  <p className="flex flex-wrap gap-x-4 text-xs text-slate-500">
                    {variant.scheduled_at && <span>{t('variants.scheduled', { date: formatDateTime(variant.scheduled_at) })}</span>}
                    {variant.published_at && <span>{t('variants.published', { date: formatDateTime(variant.published_at) })}</span>}
                  </p>
                  {variant.caption && <p className="text-sm whitespace-pre-line text-slate-700">{variant.caption}</p>}
                  <LatestMetrics variantId={variant.id} />
                  <div className="flex flex-wrap items-center gap-3 pt-1">
                    {href && (
                      <a className="btn-link" href={href} target="_blank" rel="noopener noreferrer">
                        {t('variants.open')}
                      </a>
                    )}
                    <button type="button" className="btn-link" onClick={() => setMetricsFor({ variant, label: `${piece.title} · ${label}` })}>
                      {t('variants.metrics')}
                    </button>
                    <button type="button" className="btn-link" onClick={() => setEditing(variant)}>
                      {t('common.edit')}
                    </button>
                    <button
                      type="button"
                      className="btn-link text-red-700"
                      onClick={() =>
                        void askDelete(variant.id, {
                          title: t('variants.deleteTitle'),
                          message: t('variants.deleteMessage', { account: label }),
                          success: t('toasts.variantDeleted'),
                        })
                      }
                    >
                      {t('common.delete')}
                    </button>
                  </div>
                </li>
              )
            })}
          </ul>
        )}
      </QueryState>
      {editing && <VariantDialog piece={piece} variant={editing === 'new' ? undefined : editing} onClose={() => setEditing(null)} />}
      {metricsFor && <MetricsDialog variantId={metricsFor.variant.id} label={metricsFor.label} onClose={() => setMetricsFor(null)} />}
      {confirmDialog}
    </Card>
  )
}

/** The newest manual snapshot of a publication, or a note that none was loaded yet. */
function LatestMetrics({ variantId }: { variantId: number }) {
  const t = useContentT()
  const snapshots = content.metrics.useList({ variant: variantId, ordering: '-date', page_size: 1 })
  if (!snapshots.isSuccess) return null
  const latest = latestSnapshot(snapshots.data.results)
  if (!latest) return <p className="text-xs text-slate-500">{t('variants.noMetrics')}</p>
  return (
    <p className="text-xs text-slate-600">
      {t('metrics.latestInline', { date: formatDate(latest.date) })} {METRIC_FIELDS.map((f) => `${t(`metricFields.${f}`)}: ${formatCount(latest[f])}`).join(' · ')}
    </p>
  )
}
