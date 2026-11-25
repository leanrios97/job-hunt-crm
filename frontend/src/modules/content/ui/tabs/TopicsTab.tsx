import { useState } from 'react'
import { ALL, type Id } from '../../../../shared/api'
import { content, useTopicSummary } from '../../hooks'
import { useContentT } from '../../i18n'
import { formatCount, formatLocalDay } from '../../model/format'
import { METRIC_FIELDS, PIECE_FORMATS, type Topic } from '../../model/types'
import { QueryState } from '../common/QueryState'
import { useConfirmDelete } from '../common/useConfirmDelete'
import { TopicDialog } from '../forms/TopicDialog'

/**
 * Topics of a project with what each one covered (pieces, publications, last publication)
 * and how it performed (latest metrics added up, average views per publication).
 */
export function TopicsTab({ projectId }: { projectId: Id }) {
  const t = useContentT()
  const summary = useTopicSummary(projectId)
  const topics = content.topics.useList({ ...ALL, project: projectId })
  const { askDelete, confirmDialog } = useConfirmDelete(content.topics.useDelete())
  const [editing, setEditing] = useState<Topic | 'new' | null>(null)
  const byId = new Map((topics.data?.results ?? []).map((topic) => [topic.id, topic]))

  return (
    <div className="space-y-3">
      <div className="flex justify-end">
        <button type="button" className="btn btn-primary" onClick={() => setEditing('new')}>
          {t('topics.new')}
        </button>
      </div>
      <QueryState query={summary} isEmpty={(rows) => rows.length === 0} empty={t('topics.empty')}>
        {(rows) => (
          <div className="card overflow-x-auto">
            <table className="table">
              <thead>
                <tr>
                  <th>{t('fields.topic')}</th>
                  <th>{t('topics.pieces')}</th>
                  <th>{t('topics.published')}</th>
                  <th>{t('topics.lastPublished')}</th>
                  {METRIC_FIELDS.map((f) => (
                    <th key={f}>{t(`metricFields.${f}`)}</th>
                  ))}
                  <th>{t('topics.averageViews')}</th>
                  <th>{t('topics.byFormat')}</th>
                  <th>
                    <span className="sr-only">{t('common.actions')}</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => {
                  const topic = row.topic === null ? undefined : byId.get(row.topic)
                  return (
                    <tr key={row.topic ?? 'none'}>
                      <td className="font-medium">{row.name ?? t('fields.noTopic')}</td>
                      <td>{row.pieces_count}</td>
                      <td>{row.published_variants_count}</td>
                      <td>{formatLocalDay(row.last_published_at)}</td>
                      {METRIC_FIELDS.map((f) => (
                        <td key={f}>{formatCount(row.metrics[f])}</td>
                      ))}
                      <td>{formatCount(row.average_views_per_published_variant)}</td>
                      <td className="whitespace-nowrap text-xs">
                        {PIECE_FORMATS.map((f) => (
                          <div key={f}>{`${t(`formats.${f}`)}: ${row.by_format[f].published_variants} · ${formatCount(row.by_format[f].average_views_per_published_variant)}`}</div>
                        ))}
                      </td>
                      <td className="space-x-3 whitespace-nowrap text-right">
                        {topic && (
                          <>
                            <button type="button" className="btn-link" onClick={() => setEditing(topic)}>
                              {t('common.edit')}
                            </button>
                            <button
                              type="button"
                              className="btn-link text-red-700"
                              onClick={() =>
                                void askDelete(topic.id, {
                                  title: t('topics.deleteTitle'),
                                  message: t('topics.deleteMessage', { name: topic.name }),
                                  success: t('toasts.topicDeleted'),
                                })
                              }
                            >
                              {t('common.delete')}
                            </button>
                          </>
                        )}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </QueryState>
      {editing && <TopicDialog projectId={projectId} topic={editing === 'new' ? undefined : editing} onClose={() => setEditing(null)} />}
      {confirmDialog}
    </div>
  )
}
