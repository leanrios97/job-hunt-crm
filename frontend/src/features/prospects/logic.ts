import type { Prospect, ProspectStatus } from '../../api/types'
import i18n from '../../i18n'

/** Quick actions of the detail page; each maps to a `/api/prospects/{id}/<path>/` action. */
export type ProspectAction = 'markSent' | 'logFollowUp' | 'gotReply' | 'call' | 'close' | 'convert'

export const ACTION_PATHS: Record<Exclude<ProspectAction, 'convert'>, string> = {
  markSent: 'mark-sent',
  logFollowUp: 'follow-up',
  gotReply: 'reply',
  call: 'call',
  close: 'close',
}

/** Mirrors the transitions allowed by tracker/prospects.py on the backend. */
const ACTIONS_BY_STATUS: Record<ProspectStatus, ProspectAction[]> = {
  researched: ['markSent', 'close', 'convert'],
  sent: ['logFollowUp', 'gotReply', 'call', 'close', 'convert'],
  follow_up_1: ['logFollowUp', 'gotReply', 'call', 'close', 'convert'],
  follow_up_2: ['gotReply', 'call', 'close', 'convert'],
  replied: ['call', 'close', 'convert'],
  call: ['close', 'convert'],
  closed: ['convert'],
}

export function availableActions(prospect: Pick<Prospect, 'status' | 'application'>): ProspectAction[] {
  // Once linked to an application, converting again would only return that application.
  if (prospect.application !== null) return ACTIONS_BY_STATUS[prospect.status].filter((a) => a !== 'convert')
  return ACTIONS_BY_STATUS[prospect.status]
}

// The backend stores its suggested next steps in English; show them in the UI language.
const DEFAULT_ACTIONS = {
  'Follow up': 'prospects.defaultActions.followUp',
  'Close if no reply': 'prospects.defaultActions.closeIfNoReply',
  'Answer the reply': 'prospects.defaultActions.answerReply',
} as const

export function nextActionLabel(action: string): string {
  const key = DEFAULT_ACTIONS[action as keyof typeof DEFAULT_ACTIONS]
  return key ? i18n.t(key) : action
}

/** Due today or overdue, by the server's flags (never the browser clock). */
export function isFollowUpDue(
  prospect: Pick<Prospect, 'status' | 'next_action' | 'next_action_overdue' | 'next_action_due_today'>,
): boolean {
  return prospect.status !== 'closed' && !!prospect.next_action && (prospect.next_action_overdue || prospect.next_action_due_today)
}

export function prospectWho(contactName: string | null | undefined, companyName: string): string {
  return contactName ? `${contactName} @ ${companyName}` : companyName
}

// Full class strings so Tailwind keeps them in the build.
export const PROSPECT_STATUS_TONES: Record<ProspectStatus, string> = {
  researched: 'bg-slate-100 text-slate-700 ring-slate-300',
  sent: 'bg-sky-50 text-sky-800 ring-sky-300',
  follow_up_1: 'bg-indigo-50 text-indigo-800 ring-indigo-300',
  follow_up_2: 'bg-violet-50 text-violet-800 ring-violet-300',
  replied: 'bg-teal-50 text-teal-800 ring-teal-300',
  call: 'bg-emerald-50 text-emerald-800 ring-emerald-300',
  closed: 'bg-zinc-100 text-zinc-600 ring-zinc-300',
}
