import { useTranslation } from 'react-i18next'
import { formatDate, nextStepUrgency } from '../../../../shared/lib'
import { StageGlyph, choiceLabel, stageOf, statusTone, useLocalizedChoices } from '../../../catalogs'
import type { ApplicationStatus, JobApplication } from '../../model/types'

/**
 * Status pill; label and color come from the status catalog (`/api/choices/`). The glyph shows
 * the pipeline stage by shape, so the status never depends on color alone.
 */
export function StatusBadge({ status }: { status: ApplicationStatus }) {
  const { data: choices } = useLocalizedChoices()
  const { i18n } = useTranslation()
  const item = choices?.status.find((s) => s.value === status)
  // Until the catalog loads, a built-in still shows its translation.
  const label = choiceLabel('status', status, choices?.status, i18n.resolvedLanguage)
  return (
    <span
      className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full py-0.5 pr-2.5 pl-2 text-[13px] font-semibold ring-1 ring-inset ${statusTone(item?.color)}`}
    >
      <StageGlyph stage={stageOf(status, item)} inheritColor />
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
      className="inline-flex items-center gap-1 rounded-md bg-attn-soft px-1.5 py-0.5 text-[12.5px] font-semibold text-attn"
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
  const urgency = nextStepUrgency(a)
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
      className={`inline-flex items-center gap-1 whitespace-nowrap rounded-md px-1.5 py-0.5 text-[12.5px] font-semibold ${
        overdue ? 'bg-attn-soft text-attn' : 'bg-accent-soft text-accent-text'
      }`}
    >
      <span aria-hidden="true">◆</span>
      {overdue ? t('nextAction.overdue') : t('nextAction.todayShort')}
    </span>
  )
}
