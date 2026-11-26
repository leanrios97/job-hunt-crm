import { useId, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { formatDate, nextStepUrgency, type NextStepFlags, type NextStepUrgency } from '../lib'

const CARD_TONE: Record<NextStepUrgency, string> = {
  overdue: 'border-danger/45 bg-danger-soft',
  today: 'border-attn/45 bg-attn-soft',
}

interface NextStepCardProps {
  title: string
  step: NextStepFlags & { next_action_due: string | null }
  /** The step as shown (e.g. translated); defaults to `step.next_action`. */
  label?: string
  /** Next to the title while a step is set (e.g. an edit link). */
  headerAction?: ReactNode
  /** Under the due date while a step is set (e.g. a "done" button). */
  children?: ReactNode
  /** Shown when there is no step. */
  empty: ReactNode
}

/**
 * The pending next step of a record (an application, a prospect), front and center: tinted
 * when it is due today or overdue, by the backend's flags. A named region, found by its title.
 */
export function NextStepCard({ title, step, label = step.next_action, headerAction, children, empty }: NextStepCardProps) {
  const { t } = useTranslation()
  const headingId = useId()
  const urgency = nextStepUrgency(step)

  return (
    <section aria-labelledby={headingId} className={`card ${urgency ? CARD_TONE[urgency] : ''}`}>
      <div className="card-title flex items-center justify-between gap-2">
        <h2 id={headingId}>{title}</h2>
        {step.next_action && headerAction}
      </div>
      <div className="p-4">
        {step.next_action ? (
          <>
            <p className="font-medium text-ink">{label}</p>
            <p className="mt-1 flex flex-wrap items-center gap-2 text-sm text-ink-2">
              {t('nextAction.dueOn', { date: formatDate(step.next_action_due) })}
              {step.next_action_overdue && (
                <span className="rounded bg-danger-soft px-1.5 py-0.5 text-xs font-medium text-danger">{t('nextAction.overdue')}</span>
              )}
              {step.next_action_due_today && (
                <span className="rounded bg-attn-soft px-1.5 py-0.5 text-xs font-medium text-attn">{t('nextAction.dueToday')}</span>
              )}
            </p>
            {children}
          </>
        ) : (
          empty
        )}
      </div>
    </section>
  )
}
