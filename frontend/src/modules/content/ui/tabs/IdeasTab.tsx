import { useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { ALL, ApiError, type Id } from '../../../../shared/api'
import { toast } from '../../../../shared/feedback'
import { formatDate } from '../../../../shared/lib'
import { SelectField } from '../../../../shared/ui'
import { content, useAiBudget, useConvertIdea, useSuggestIdeas } from '../../hooks'
import { translate, useContentT } from '../../i18n'
import { localizeErrors } from '../../model/errors'
import { formatUsd } from '../../model/format'
import { IDEA_STATUSES, type Idea, type IdeaStatus } from '../../model/types'
import { contentPaths } from '../../paths'
import { QueryState } from '../common/QueryState'
import { StatusBadge } from '../common/StatusBadge'
import { useConfirmDelete } from '../common/useConfirmDelete'
import { IdeaDialog } from '../forms/IdeaDialog'

/** Ideas of a project by status: add by hand, accept, discard or turn into a piece. */
export function IdeasTab({ projectId }: { projectId: Id }) {
  const t = useContentT()
  const navigate = useNavigate()
  const [status, setStatus] = useState('')
  const [editing, setEditing] = useState<Idea | 'new' | null>(null)
  const ideas = content.ideas.useList({ ...ALL, project: projectId, status })
  const save = content.ideas.useSave()
  const convert = useConvertIdea()
  const { askDelete, confirmDialog } = useConfirmDelete(content.ideas.useDelete())
  const topics = content.topics.useList({ ...ALL, project: projectId })
  const topicName = new Map((topics.data?.results ?? []).map((topic) => [topic.id, topic.name]))

  const setIdeaStatus = (idea: Idea, next: IdeaStatus) =>
    save.mutate(
      { id: idea.id, data: { status: next } },
      {
        onSuccess: () => toast.success(translate('toasts.ideaUpdated')),
        onError: (error) => toast.error(localizeErrors(error).general[0] ?? translate('errors.generic')),
      },
    )

  const convertIdea = (idea: Idea) =>
    convert.mutate(idea.id, {
      onSuccess: (piece) => {
        toast.success(translate('toasts.ideaConverted'))
        navigate(contentPaths.piece(piece.id))
      },
      onError: (error) => {
        const { general, fields } = localizeErrors(error)
        toast.error([...general, ...Object.values(fields)].join(' ') || translate('errors.generic'))
      },
    })

  const busy = save.isPending || convert.isPending

  // AI suggestions cost money: they only run when the button is pressed.
  const budget = useAiBudget().data
  const suggest = useSuggestIdeas()
  const capReached = budget !== undefined && budget.remaining_usd <= 0
  const suggestIdeas = () =>
    suggest.mutate(projectId, {
      onSuccess: () => toast.success(translate('toasts.ideasSuggested')),
      onError: (error) => {
        const code = error instanceof ApiError ? (error.body as { code?: string } | null)?.code : undefined
        toast.error(translate(code === 'daily_cap_reached' ? 'ideas.ai.capReached' : code === 'in_progress' ? 'ideas.ai.inProgress' : 'ideas.ai.failed'))
      },
    })

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <SelectField
          className="w-48"
          label={t('fields.status')}
          emptyLabel={t('common.all')}
          options={IDEA_STATUSES.map((s) => ({ value: s, label: t(`ideaStatuses.${s}`) }))}
          value={status}
          onChange={(e) => setStatus(e.target.value)}
        />
        <div className="flex flex-wrap items-center justify-end gap-3">
          <div className="text-right">
            <button type="button" className="btn" disabled={suggest.isPending || capReached} onClick={suggestIdeas}>
              {suggest.isPending ? t('ideas.ai.loading') : t('ideas.ai.button')}
            </button>
            {budget && (
              <p className="mt-1 text-xs text-slate-500">
                {capReached
                  ? t('ideas.ai.capReached')
                  : t('ideas.ai.budget', { remaining: formatUsd(budget.remaining_usd), cap: formatUsd(budget.daily_cap_usd) })}
              </p>
            )}
          </div>
          <button type="button" className="btn btn-primary" onClick={() => setEditing('new')}>
            {t('ideas.new')}
          </button>
        </div>
      </div>

      <QueryState query={ideas} isEmpty={(d) => d.results.length === 0} empty={status ? t('ideas.emptyFiltered') : t('ideas.empty')}>
        {(data) => (
          <ul className="card divide-y divide-slate-100">
            {data.results.map((idea) => (
              <li key={idea.id} className="flex flex-wrap items-start justify-between gap-3 p-3">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="font-medium text-slate-900">{idea.title}</p>
                    <StatusBadge kind="idea" status={idea.status} />
                    {idea.source === 'ai' && (
                      <span className="inline-block rounded-full bg-violet-100 px-2 py-0.5 text-xs font-medium text-violet-800">{t('ideas.ai.badge')}</span>
                    )}
                  </div>
                  {idea.description && <p className="mt-1 text-sm text-slate-600">{idea.description}</p>}
                  <p className="mt-1 text-xs text-slate-500">
                    {[idea.topic ? topicName.get(idea.topic) : null, formatDate(idea.created_at.slice(0, 10))].filter(Boolean).join(' · ')}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {idea.status === 'proposed' && (
                    <button type="button" className="btn" disabled={busy} onClick={() => setIdeaStatus(idea, 'accepted')}>
                      {t('ideas.accept')}
                    </button>
                  )}
                  {(idea.status === 'proposed' || idea.status === 'accepted') && (
                    <>
                      <button type="button" className="btn btn-primary" disabled={busy} onClick={() => convertIdea(idea)}>
                        {t('ideas.convert')}
                      </button>
                      <button type="button" className="btn" disabled={busy} onClick={() => setIdeaStatus(idea, 'discarded')}>
                        {t('ideas.discard')}
                      </button>
                    </>
                  )}
                  {idea.status === 'discarded' && (
                    <button type="button" className="btn" disabled={busy} onClick={() => setIdeaStatus(idea, 'proposed')}>
                      {t('ideas.reopen')}
                    </button>
                  )}
                  {idea.status === 'converted' && idea.converted_piece && (
                    <Link className="btn" to={contentPaths.piece(idea.converted_piece)}>
                      {t('ideas.viewPiece')}
                    </Link>
                  )}
                  <button type="button" className="btn-link" onClick={() => setEditing(idea)}>
                    {t('common.edit')}
                  </button>
                  <button
                    type="button"
                    className="btn-link text-red-700"
                    onClick={() =>
                      void askDelete(idea.id, {
                        title: t('ideas.deleteTitle'),
                        message: t('ideas.deleteMessage', { title: idea.title }),
                        success: t('toasts.ideaDeleted'),
                      })
                    }
                  >
                    {t('common.delete')}
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </QueryState>
      {editing && <IdeaDialog projectId={projectId} idea={editing === 'new' ? undefined : editing} onClose={() => setEditing(null)} />}
      {confirmDialog}
    </div>
  )
}
