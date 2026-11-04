import type { JobApplication } from './types'

type NextActionField = 'next_action' | 'next_action_due'
type NextActionMessage = 'nextAction.actionRequired' | 'nextAction.dueRequired'

/**
 * A next step and its due date go together (the API's rule); past dates are fine. Returns
 * the i18n key of the message for whichever of the two is missing.
 */
export function nextActionErrors(action: string, due: string): Partial<Record<NextActionField, NextActionMessage>> {
  const hasAction = action.trim() !== ''
  const hasDue = due !== ''
  if (hasDue && !hasAction) return { next_action: 'nextAction.actionRequired' }
  if (hasAction && !hasDue) return { next_action_due: 'nextAction.dueRequired' }
  return {}
}

export type NextActionUrgency = 'overdue' | 'today'

type UrgencyFields = Pick<JobApplication, 'next_action' | 'next_action_overdue' | 'next_action_due_today'>

/** How pressing a pending step is, from the backend's flags (never this clock); null when not due yet. */
export function nextActionUrgency(a: UrgencyFields): NextActionUrgency | null {
  if (!a.next_action) return null
  if (a.next_action_overdue) return 'overdue'
  return a.next_action_due_today ? 'today' : null
}
