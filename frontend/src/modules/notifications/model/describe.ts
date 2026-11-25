import type { TFunction } from 'i18next'
import { formatDate } from '../../../shared/lib'
import { contentNotificationMessage, contentNotificationTarget, isContentNotification } from '../../content'
import { prospectNextActionLabel, prospectWho } from '../../prospects'
import type { AppNotification } from './types'

type DueFlags = { next_action_overdue: boolean; next_action_due_today: boolean }

// The server decides overdue/today against the user's time zone; never the browser
// clock, so the bell always agrees with the indicators. reference_date is the due date.
function when(t: TFunction, n: AppNotification, flags: DueFlags) {
  if (flags.next_action_overdue) return t('notifications.overdueSince', { date: formatDate(n.reference_date) })
  if (flags.next_action_due_today) return t('notifications.dueToday')
  return t('notifications.dueOn', { date: formatDate(n.reference_date) })
}

/** The sentence a notification shows in the bell. */
export function notificationMessage(t: TFunction, n: AppNotification): string {
  if (isContentNotification(n)) return contentNotificationMessage(n)
  if (n.kind === 'new_opportunities') return t('notifications.opportunitiesMessage', { count: n.count ?? 0 })
  if (n.kind === 'prospect_follow_up_due') {
    const who = prospectWho(n.prospect.contact_name, n.prospect.company_name)
    return t('notifications.prospectMessage', { action: prospectNextActionLabel(n.prospect.next_action), who, when: when(t, n, n.prospect) })
  }
  const { position_title: position, company_name: company } = n.application
  if (n.kind === 'next_action_due') {
    return t('notifications.nextActionMessage', { action: n.application.next_action, position, company, when: when(t, n, n.application) })
  }
  return t('notifications.staleMessage', { position, company, count: n.application.days_since_last_contact ?? 0 })
}

/** Where a notification links to, and the title used to label its dismiss button. */
export function notificationTarget(t: TFunction, n: AppNotification): { to: string; title: string } {
  if (isContentNotification(n)) return contentNotificationTarget(n)
  if (n.kind === 'new_opportunities') return { to: '/opportunities', title: t('notifications.opportunitiesTitle') }
  return n.kind === 'prospect_follow_up_due'
    ? { to: `/prospects/${n.prospect.id}`, title: prospectWho(n.prospect.contact_name, n.prospect.company_name) }
    : { to: `/applications/${n.application.id}`, title: `${n.application.position_title} @ ${n.application.company_name}` }
}
