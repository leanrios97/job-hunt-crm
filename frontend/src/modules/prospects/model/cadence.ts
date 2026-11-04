import { PROSPECT_CLOSE_REASONS, type Prospect, type ProspectCloseReason, type ProspectStatus } from './types'

/** Quick actions of the detail page; each but `convert` maps to a `/api/prospects/{id}/<path>/` transition. */
export type ProspectAction = 'markSent' | 'logFollowUp' | 'gotReply' | 'call' | 'close' | 'convert'

/** The actions that move the prospect along its cadence (all but converting). */
export type ProspectTransition = Exclude<ProspectAction, 'convert'>

export const TRANSITION_PATHS: Record<ProspectTransition, string> = {
  markSent: 'mark-sent',
  logFollowUp: 'follow-up',
  gotReply: 'reply',
  call: 'call',
  close: 'close',
}

/** Mirrors the transitions allowed by tracker/prospects.py on the backend. */
export const ACTIONS_BY_STATUS: Record<ProspectStatus, readonly ProspectAction[]> = {
  researched: ['markSent', 'close', 'convert'],
  sent: ['logFollowUp', 'gotReply', 'call', 'close', 'convert'],
  follow_up_1: ['logFollowUp', 'gotReply', 'call', 'close', 'convert'],
  follow_up_2: ['gotReply', 'call', 'close', 'convert'],
  replied: ['call', 'close', 'convert'],
  call: ['close', 'convert'],
  closed: ['convert'],
}

export function availableActions(prospect: Pick<Prospect, 'status' | 'application'>): ProspectAction[] {
  const actions = [...ACTIONS_BY_STATUS[prospect.status]]
  // Once linked to an application, converting again would only return that application.
  return prospect.application !== null ? actions.filter((a) => a !== 'convert') : actions
}

/** Every transition is logged on the timeline with a date; converting takes none. */
export function needsDate(action: ProspectAction): action is ProspectTransition {
  return action !== 'convert'
}

/** The step transitions shown as buttons (closing has its own reason picker). */
export function stepActions(actions: readonly ProspectAction[]): Exclude<ProspectTransition, 'close'>[] {
  return actions.filter((a): a is Exclude<ProspectTransition, 'close'> => needsDate(a) && a !== 'close')
}

/** Reasons a user can close with; `converted` is set by the conversion itself. */
export const MANUAL_CLOSE_REASONS: readonly ProspectCloseReason[] = PROSPECT_CLOSE_REASONS.filter((r) => r !== 'converted')
