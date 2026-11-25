import type { Id } from '../../../shared/api'
import type { JobApplication } from '../../applications'
import type { Prospect } from '../../prospects'

export type NotificationKind =
  | 'stale_application'
  | 'next_action_due'
  | 'prospect_follow_up_due'
  | 'new_opportunities'
  | 'content_publication_due_today'
  | 'content_publication_overdue'
  | 'content_production_overdue'

interface NotificationBase {
  id: Id
  /** New opportunities only: how many good matches the day's runs found. */
  count: number | null
  /** Silence start for stale ones; the due date for next steps and prospect follow-ups. */
  reference_date: string
  created_at: string
  read_at: string | null
  dismissed_at: string | null
}

/** Stale application or due next step: always about an application. */
export interface ApplicationNotification extends NotificationBase {
  kind: 'stale_application' | 'next_action_due'
  application: Pick<
    JobApplication,
    | 'id'
    | 'position_title'
    | 'company_name'
    | 'status'
    | 'days_since_last_contact'
    | 'next_action'
    | 'next_action_due'
    | 'next_action_overdue'
    | 'next_action_due_today'
  >
  prospect: null
}

/** Due or overdue follow-up of an open prospect. */
export interface ProspectNotification extends NotificationBase {
  kind: 'prospect_follow_up_due'
  application: null
  prospect: Pick<
    Prospect,
    'id' | 'company_name' | 'status' | 'next_action' | 'next_action_due' | 'next_action_overdue' | 'next_action_due_today'
  > & { contact_name: string | null }
}

/** In-app notification; named to avoid clashing with the DOM `Notification` global. */
/** Good matches from the daily search: points at the opportunities inbox, not at a record. */
export interface OpportunitiesNotification extends NotificationBase {
  kind: 'new_opportunities'
  application: null
  prospect: null
}

/** A scheduled publication due or overdue, or a piece whose production is overdue (content module). */
export interface ContentNotification extends NotificationBase {
  kind: 'content_publication_due_today' | 'content_publication_overdue' | 'content_production_overdue'
  application: null
  prospect: null
  content_target_id: number
  /** Null if the record was deleted meanwhile. */
  content: { target: 'variant' | 'piece'; id: Id; title: string; project: Id; piece: Id } | null
}

export type AppNotification = ApplicationNotification | ProspectNotification | OpportunitiesNotification | ContentNotification

export interface NotificationList {
  count: number
  unread_count: number
  results: AppNotification[]
}
