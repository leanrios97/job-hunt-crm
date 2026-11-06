import type { Id } from '../shared/api/types'
import type { ApplicationEvent, ApplicationStatus, JobApplication } from '../modules/applications'
import type { Prospect, ProspectChannel, ProspectSegment } from '../modules/prospects'

export type { Id, Paginated } from '../shared/api/types'

/** @deprecated Import from modules/companies; this re-export goes when the companies pages move there. */
export type { Company } from '../modules/companies'

export interface Contact {
  id: Id
  company: Id | null
  company_name: string | null
  full_name: string
  role: string
  email: string
  phone: string
  linkedin_url: string
  notes: string
  created_at: string
  updated_at: string
}

export interface Dashboard {
  total: number
  status_counts: Record<ApplicationStatus, number>
  stale_count: number
  stale_applications: JobApplication[]
  next_actions: {
    total: number
    overdue_count: number
    today_count: number
    next_7_days_count: number
    /** Soonest due first (so overdue first), capped by the backend. */
    applications: JobApplication[]
  }
  applications_per_week: { week_start: string; count: number }[]
  recent_events: ApplicationEvent[]
}

export interface ContactActivity {
  applications: JobApplication[]
  events: ApplicationEvent[]
}

export interface Experience {
  id: Id
  company: string
  role: string
  location: string
  start_date: string
  end_date: string | null
  description: string
  highlights: string
  highlight_list: string[]
  order: number
}

export interface Education {
  id: Id
  institution: string
  degree: string
  start_date: string | null
  end_date: string | null
  order: number
}

export interface Skill {
  id: Id
  name: string
  category: string
  level: string
  order: number
}

export interface Project {
  id: Id
  name: string
  description: string
  url: string
  tech: string
  order: number
}

export interface ProfileBasics {
  full_name: string
  headline: string
  email: string
  phone: string
  location: string
  linkedin_url: string
  github_url: string
  portfolio_url: string
  summary: string
}

export interface Profile extends ProfileBasics {
  experiences: Experience[]
  education: Education[]
  skills: Skill[]
  projects: Project[]
  updated_at: string
}

export interface CvVariant {
  id: Id
  name: string
  target_role: string
  custom_summary: string
  experiences: Id[]
  skills: Id[]
  projects: Id[]
  language: 'en' | 'es'
  notes: string
  application_count: number
  created_at: string
  updated_at: string
}

export interface RenderedCv {
  variant: { id: Id; name: string; target_role: string; language: 'en' | 'es' }
  profile: ProfileBasics
  summary: string
  experiences: Experience[]
  education: Education[]
  skills: Skill[]
  skill_groups: { category: string; skills: Skill[] }[]
  projects: Project[]
}

export type NotificationKind = 'stale_application' | 'next_action_due' | 'prospect_follow_up_due' | 'new_opportunities'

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

export type AppNotification = ApplicationNotification | ProspectNotification | OpportunitiesNotification

export interface NotificationList {
  count: number
  unread_count: number
  results: AppNotification[]
}

export type MetricsPeriod = '30' | '90' | '365' | 'all'
export type MetricsGroupBy = 'source' | 'cv_variant'

/** Applications that reached at least this stage; `rate` is 0..1, null when the total is 0. */
export interface FunnelLevel {
  key: string
  count: number
  rate: number | null
}

export interface ConversionRow {
  total: number
  /** Reached any stage beyond the default ("none"). */
  responded: number
  /** Reached the "offer" stage, or has the "offer" / "hired" status. */
  offers: number
  hired: number
  rates: { responded: number | null; offers: number | null; hired: number | null }
  funnel: FunnelLevel[]
}

export interface ConversionGroup extends ConversionRow {
  /** Source key, or CV variant id (null: applications without a variant). */
  key: string | number | null
  /** Stored source label (blank for built-ins: translate the key) or the CV variant name. */
  label: string | null
}

export interface ConversionMetrics {
  period: MetricsPeriod
  group_by: MetricsGroupBy
  today: string
  since: string | null
  /** Funnel levels in catalog order, the default stage left out. */
  stages: { key: string; label: string; is_active: boolean }[]
  /** Biggest groups first. */
  groups: ConversionGroup[]
  overall: ConversionRow
}

// --- Outreach metrics ---------------------------------------------------------

/** `sent` counts sent prospects; the others count those among them; reply_rate is 0..1 or null. */
export interface ProspectMetricsRow {
  sent: number
  replied: number
  call: number
  converted: number
  reply_rate: number | null
}

export interface ProspectMetrics {
  period: MetricsPeriod
  today: string
  since: string | null
  by_segment: (ProspectMetricsRow & { key: ProspectSegment })[]
  by_channel: (ProspectMetricsRow & { key: ProspectChannel })[]
  overall: ProspectMetricsRow
}

/** An assistant thread in the conversations index. */
export interface Conversation {
  id: Id
  thread_id: string
  title: string
  application: Id | null
  application_label: string | null
  company: Id | null
  company_name: string | null
  contact: Id | null
  contact_name: string | null
  created_at: string
  updated_at: string
  last_message_at: string
}

/** What the person saw in the chat: no thinking, tool calls or tool results. */
export interface ConversationMessage {
  role: 'user' | 'assistant'
  text: string
  attachments: { id: Id; name: string; media_type: string }[]
}

export interface ConversationDetail extends Conversation {
  messages: ConversationMessage[]
  /** False when the thread's saved history is gone: there is nothing to open or continue. */
  has_history: boolean
}

export type ConversationLinks = Pick<Conversation, 'application' | 'company' | 'contact'>
