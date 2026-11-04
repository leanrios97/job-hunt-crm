import i18n from '../../../shared/i18n'
import { nextStepUrgency } from '../../../shared/lib'
import type { Prospect } from './types'

/** Due today or overdue, by the server's flags (never the browser clock). Closed prospects never are. */
export function isFollowUpDue(
  prospect: Pick<Prospect, 'status' | 'next_action' | 'next_action_overdue' | 'next_action_due_today'>,
): boolean {
  return prospect.status !== 'closed' && nextStepUrgency(prospect) !== null
}

// The backend stores its suggested next steps in English; show them in the UI language.
const DEFAULT_ACTIONS = {
  'Follow up': 'prospects.defaultActions.followUp',
  'Close if no reply': 'prospects.defaultActions.closeIfNoReply',
  'Answer the reply': 'prospects.defaultActions.answerReply',
} as const

/** A prospect's next step as the UI shows it: suggested steps translated, typed ones as is. */
export function nextActionLabel(action: string): string {
  const key = DEFAULT_ACTIONS[action as keyof typeof DEFAULT_ACTIONS]
  return key ? i18n.t(key) : action
}

/** Who a prospect is about: the contact at the company, or just the company. */
export function prospectWho(contactName: string | null | undefined, companyName: string): string {
  return contactName ? `${contactName} @ ${companyName}` : companyName
}
