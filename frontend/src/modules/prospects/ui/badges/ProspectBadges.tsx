import { useTranslation } from 'react-i18next'
import { NextActionIndicator } from '../../../applications'
import { statusTone } from '../../../catalogs'
import { nextActionLabel } from '../../model/followUp'
import { PROSPECT_STATUS_COLORS } from '../../model/tones'
import type { Prospect, ProspectStatus } from '../../model/types'

/** Pipeline status pill of a prospect (fixed statuses, translated in the UI). */
export function ProspectStatusBadge({ status }: { status: ProspectStatus }) {
  const { t } = useTranslation()
  return (
    <span
      className={`inline-flex items-center whitespace-nowrap rounded px-1.5 py-0.5 text-xs font-medium ring-1 ring-inset ${statusTone(PROSPECT_STATUS_COLORS[status])}`}
    >
      {t(`prospects.statuses.${status}`)}
    </span>
  )
}

type FollowUpFields = Pick<Prospect, 'next_action' | 'next_action_due' | 'next_action_overdue' | 'next_action_due_today'>

/** Same flag as an application's next step, with the suggested step in the UI language. */
export function FollowUpIndicator({ prospect }: { prospect: FollowUpFields }) {
  return <NextActionIndicator application={{ ...prospect, next_action: nextActionLabel(prospect.next_action) }} />
}
