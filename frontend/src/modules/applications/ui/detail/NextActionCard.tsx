import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { NextStepCard } from '../../../../shared/ui'
import { useCompleteNextAction } from '../../hooks'
import type { JobApplication } from '../../model/types'

/** The pending next step, front and center, with a one-click "done". */
export function NextActionCard({ app }: { app: JobApplication }) {
  const { t } = useTranslation()
  const complete = useCompleteNextAction()
  const editUrl = `/applications/${app.id}/edit`

  return (
    <NextStepCard
      title={t('nextAction.title')}
      step={app}
      headerAction={
        <Link to={editUrl} className="btn-link text-xs" aria-label={t('nextAction.edit')}>
          {t('common.edit')}
        </Link>
      }
      empty={
        <p className="text-sm text-slate-500">
          {t('nextAction.none')}{' '}
          <Link to={editUrl} className="btn-link">
            {t('nextAction.add')}
          </Link>
        </p>
      }
    >
      <div className="mt-3 flex items-center gap-2">
        <button type="button" className="btn btn-primary" disabled={complete.isPending} onClick={() => complete.mutate(app.id)}>
          {complete.isPending ? t('common.saving') : t('nextAction.markDone')}
        </button>
      </div>
    </NextStepCard>
  )
}
