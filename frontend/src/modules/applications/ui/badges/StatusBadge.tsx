import { useTranslation } from 'react-i18next'
import { choiceLabel, useLocalizedChoices } from '../../../../i18n/choices'
import { formatDate } from '../../../../shared/lib'
import { statusTone } from '../../../catalogs'
import { nextActionUrgency } from '../../model/nextAction'
import type { ApplicationStatus, JobApplication } from '../../model/types'

/** Status pill; label and color come from the status catalog (`/api/choices/`). */
export function StatusBadge({ status }: { status: ApplicationStatus }) {
  const { data: choices } = useLocalizedChoices()
  const { i18n } = useTranslation()
  const item = choices?.status.find((s) => s.value === status)
  // Until the catalog loads, a built-in still shows its translation.
  const label = choiceLabel('status', status, choices?.status, i18n.resolvedLanguage)
  return (
    <span
      className={`inline-flex items-center whitespace-nowrap rounded px-1.5 py-0.5 text-xs font-medium ring-1 ring-inset ${statusTone(item?.color)}`}
    >
      {label}
    </span>
  )
}

export function StaleIndicator({ isStale, days }: { isStale: boolean; days: number | null }) {
  const { t } = useTranslation()
  if (!isStale) return null
  const text = t('status.stale', { days: days ?? '?' })
  return (
    <span
      role="img"
      aria-label={text}
      title={text}
      className="inline-flex items-center gap-1 rounded bg-orange-100 px-1.5 py-0.5 text-xs font-medium text-orange-800"
    >
      <span aria-hidden="true">●</span>
      {t('status.staleShort', { days })}
    </span>
  )
}

type NextActionFields = Pick<JobApplication, 'next_action' | 'next_action_due' | 'next_action_overdue' | 'next_action_due_today'>

/** Flags a next step that is due today or overdue; renders nothing otherwise. Prospects use it too. */
export function NextActionIndicator({ application: a }: { application: NextActionFields }) {
  const { t } = useTranslation()
  const urgency = nextActionUrgency(a)
  if (!urgency) return null
  const overdue = urgency === 'overdue'
  const text = overdue
    ? t('nextAction.overdueLabel', { action: a.next_action, date: formatDate(a.next_action_due) })
    : t('nextAction.dueTodayLabel', { action: a.next_action })
  return (
    <span
      role="img"
      aria-label={text}
      title={text}
      className={`inline-flex items-center gap-1 whitespace-nowrap rounded px-1.5 py-0.5 text-xs font-medium ${
        overdue ? 'bg-red-100 text-red-800' : 'bg-amber-100 text-amber-800'
      }`}
    >
      <span aria-hidden="true">◆</span>
      {overdue ? t('nextAction.overdue') : t('nextAction.todayShort')}
    </span>
  )
}
