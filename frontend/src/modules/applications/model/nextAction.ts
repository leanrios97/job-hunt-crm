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
