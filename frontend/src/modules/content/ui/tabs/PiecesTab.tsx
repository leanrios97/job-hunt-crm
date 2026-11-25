import { useState } from 'react'
import { Link } from 'react-router'
import { ALL, type Id } from '../../../../shared/api'
import { toast } from '../../../../shared/feedback'
import { formatDate } from '../../../../shared/lib'
import { content } from '../../hooks'
import { translate, useContentT } from '../../i18n'
import type { Piece } from '../../model/types'
import { contentPaths } from '../../paths'
import { QueryState } from '../common/QueryState'
import { useConfirmDelete } from '../common/useConfirmDelete'
import { FormatBadge } from '../common/FormatBadge'
import { PieceDialog } from '../forms/PieceDialog'

/** Pieces of a project: title, topic, production date and a quick "produced" toggle. */
export function PiecesTab({ projectId }: { projectId: Id }) {
  const t = useContentT()
  const pieces = content.pieces.useList({ ...ALL, project: projectId })
  const topics = content.topics.useList({ ...ALL, project: projectId })
  const save = content.pieces.useSave()
  const { askDelete, confirmDialog } = useConfirmDelete(content.pieces.useDelete())
  const [editing, setEditing] = useState<Piece | 'new' | null>(null)
  const topicName = new Map((topics.data?.results ?? []).map((topic) => [topic.id, topic.name]))

  const toggleProduced = (piece: Piece, done: boolean) =>
    save.mutate({ id: piece.id, data: { production_done: done } }, { onError: () => toast.error(translate('errors.generic')) })

  return (
    <div className="space-y-3">
      <div className="flex justify-end">
        <button type="button" className="btn btn-primary" onClick={() => setEditing('new')}>
          {t('pieces.new')}
        </button>
      </div>
      <QueryState query={pieces} isEmpty={(d) => d.results.length === 0} empty={t('pieces.empty')}>
        {(data) => (
          <div className="card overflow-x-auto">
            <table className="table">
              <thead>
                <tr>
                  <th>{t('fields.title')}</th>
                  <th>{t('fields.topic')}</th>
                  <th>{t('fields.productionDate')}</th>
                  <th>{t('fields.produced')}</th>
                  <th>
                    <span className="sr-only">{t('common.actions')}</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {data.results.map((piece) => (
                  <tr key={piece.id}>
                    <td>
                      <Link className="btn-link" to={contentPaths.piece(piece.id)}>
                        {piece.title}
                      </Link>
                      <span className="ml-2"><FormatBadge format={piece.format} /></span>
                    </td>
                    <td>{piece.topic ? (topicName.get(piece.topic) ?? '—') : '—'}</td>
                    <td>{formatDate(piece.production_date)}</td>
                    <td>
                      <input
                        type="checkbox"
                        aria-label={t('pieces.producedToggle', { title: piece.title })}
                        checked={piece.production_done}
                        disabled={save.isPending}
                        onChange={(e) => toggleProduced(piece, e.target.checked)}
                      />
                    </td>
                    <td className="space-x-3 whitespace-nowrap text-right">
                      <button type="button" className="btn-link" onClick={() => setEditing(piece)}>
                        {t('common.edit')}
                      </button>
                      <button
                        type="button"
                        className="btn-link text-red-700"
                        onClick={() =>
                          void askDelete(piece.id, {
                            title: t('pieces.deleteTitle'),
                            message: t('pieces.deleteMessage', { title: piece.title }),
                            success: t('toasts.pieceDeleted'),
                          })
                        }
                      >
                        {t('common.delete')}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </QueryState>
      {editing && <PieceDialog projectId={projectId} piece={editing === 'new' ? undefined : editing} onClose={() => setEditing(null)} />}
      {confirmDialog}
    </div>
  )
}
