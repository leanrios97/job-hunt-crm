/**
 * A pending next step (an application's or a prospect's follow-up). The backend computes
 * the due flags against the user's time zone; the UI never compares dates itself.
 */
export interface NextStepFlags {
  next_action: string
  next_action_overdue: boolean
  next_action_due_today: boolean
}

export type NextStepUrgency = 'overdue' | 'today'

/** The backend's `max_length` of a next step (applications and prospects alike). */
export const NEXT_STEP_MAX_LENGTH = 200

/** How pressing a pending step is, from the backend's flags (never this clock); null when not due yet. */
export function nextStepUrgency(step: NextStepFlags): NextStepUrgency | null {
  if (!step.next_action) return null
  if (step.next_action_overdue) return 'overdue'
  return step.next_action_due_today ? 'today' : null
}
