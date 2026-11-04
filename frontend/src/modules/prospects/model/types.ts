import type { Id } from '../../../shared/api'

export const PROSPECT_SEGMENTS = ['startup', 'agency', 'abroad'] as const
export type ProspectSegment = (typeof PROSPECT_SEGMENTS)[number]

export const PROSPECT_CHANNELS = ['email', 'linkedin', 'x', 'contact_form', 'other'] as const
export type ProspectChannel = (typeof PROSPECT_CHANNELS)[number]

export const PROSPECT_LANGUAGES = ['es', 'en_written'] as const
export type ProspectLanguage = (typeof PROSPECT_LANGUAGES)[number]

/** In pipeline order; mirrors Prospect.Status on the backend. */
export const PROSPECT_STATUSES = ['researched', 'sent', 'follow_up_1', 'follow_up_2', 'replied', 'call', 'closed'] as const
export type ProspectStatus = (typeof PROSPECT_STATUSES)[number]

export const PROSPECT_CLOSE_REASONS = ['no_reply', 'not_now', 'not_interested', 'converted'] as const
export type ProspectCloseReason = (typeof PROSPECT_CLOSE_REASONS)[number]

export type ProspectEventType = 'sent' | 'follow_up' | 'reply' | 'call' | 'closed' | 'converted' | 'note'

/** One outreach thread to one person at a company without a published posting. */
export interface Prospect {
  id: Id
  company: Id
  company_name: string
  contact: Id | null
  contact_detail: { id: Id; full_name: string; role: string; email: string } | null
  segment: ProspectSegment
  channel: ProspectChannel
  language: ProspectLanguage
  hook: string
  message: string
  /** Read-only through CRUD: it changes through the transition actions. */
  status: ProspectStatus
  close_reason: ProspectCloseReason | ''
  sent_at: string | null
  follow_up_1_at: string | null
  follow_up_2_at: string | null
  next_action: string
  next_action_due: string | null
  /** Computed by the backend against its today. */
  next_action_overdue: boolean
  next_action_due_today: boolean
  notes: string
  application: Id | null
  application_title: string | null
  created_at: string
  updated_at: string
}

/** What the form sends: the CRUD fields (status and dates change through the transitions). */
export type ProspectPayload = Partial<
  Pick<Prospect, 'company' | 'contact' | 'segment' | 'channel' | 'language' | 'hook' | 'message' | 'notes' | 'next_action' | 'next_action_due'>
>

export interface ProspectEvent {
  id: Id
  prospect: Id
  contact: Id | null
  contact_name: string | null
  date: string
  event_type: ProspectEventType
  description: string
  created_at: string
}

export type NewProspectEvent = Pick<ProspectEvent, 'date' | 'event_type' | 'description'>
