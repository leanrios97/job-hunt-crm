import { useId } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { formatDate } from '../../../../shared/lib'
import { useCompleteNextAction } from '../../hooks'
import { nextActionUrgency, type NextActionUrgency } from '../../model/nextAction'
import type { JobApplication } from '../../model/types'

const CARD_TONE: Record<NextActionUrgency, string> = {
  overdue: 'border-red-300 bg-red-50',
  today: 'border-amber-300 bg-amber-50',
}

/** The pending next step, front and center, with a one-click "done". */
export function NextActionCard({ app }: { app: JobApplication }) {
  const { t } = useTranslation()
  const complete = useCompleteNextAction()
  const headingId = useId()
  const editUrl = `/applications/${app.id}/edit`
  const urgency = nextActionUrgency(app)

  return (
    <section aria-labelledby={headingId} className={`card ${urgency ? CARD_TONE[urgency] : ''}`}>
      <div className="card-title flex items-center justify-between gap-2">
        <h2 id={headingId}>{t('nextAction.title')}</h2>
        {app.next_action && (
          <Link to={editUrl} className="btn-link text-xs" aria-label={t('nextAction.edit')}>
            {t('common.edit')}
          </Link>
        )}
      </div>
      <div className="p-4">
        {app.next_action ? (
          <>
            <p className="font-medium text-slate-900">{app.next_action}</p>
            <p className="mt-1 flex flex-wrap items-center gap-2 text-sm text-slate-600">
              {t('nextAction.dueOn', { date: formatDate(app.next_action_due) })}
              {app.next_action_overdue && (
                <span className="rounded bg-red-100 px-1.5 py-0.5 text-xs font-medium text-red-800">{t('nextAction.overdue')}</span>
              )}
              {app.next_action_due_today && (
                <span className="rounded bg-amber-100 px-1.5 py-0.5 text-xs font-medium text-amber-800">{t('nextAction.dueToday')}</span>
              )}
            </p>
            <div className="mt-3 flex items-center gap-2">
              <button type="button" className="btn btn-primary" disabled={complete.isPending} onClick={() => complete.mutate(app.id)}>
                {complete.isPending ? t('common.saving') : t('nextAction.markDone')}
              </button>
            </div>
          </>
        ) : (
          <p className="text-sm text-slate-500">
            {t('nextAction.none')}{' '}
            <Link to={editUrl} className="btn-link">
              {t('nextAction.add')}
            </Link>
          </p>
        )}
      </div>
    </section>
  )
}
