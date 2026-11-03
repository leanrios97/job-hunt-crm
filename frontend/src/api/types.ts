export type Id = number

export interface Paginated<T> {
  count: number
  next: string | null
  previous: string | null
  results: T[]
}

export interface Choice {
  value: string
  label: string
}

/** Badge palette for statuses; mirrors ApplicationStatus.Color on the backend. */
export const STATUS_COLORS = [
  'slate',
  'zinc',
  'sky',
  'indigo',
  'violet',
  'teal',
  'emerald',
  'emerald_solid',
  'amber',
  'orange',
  'red',
  'rose',
] as const
export type StatusColor = (typeof STATUS_COLORS)[number]

/**
 * A catalog entry from `/api/choices/`. `label` is blank for built-ins, meaning
 * "use the UI translation for the key"; any text overrides that translation.
 */
export interface CatalogChoice extends Choice {
  is_active: boolean
  is_default: boolean
}

export interface StatusChoice extends CatalogChoice {
  color: StatusColor
  counts_as_active: boolean
  is_closed: boolean
}

export interface Choices {
  status: StatusChoice[]
  stage_reached: CatalogChoice[]
  source: CatalogChoice[]
  event_type: Choice[]
}

/** Editable catalog item from `/api/settings/{statuses,sources,stages}/`. */
export interface CatalogItem {
  id: Id
  key: string
  label: string
  order: number
  is_active: boolean
  is_default: boolean
  usage_count: number
}

export interface StatusItem extends CatalogItem {
  color: StatusColor
  counts_as_active: boolean
  is_closed: boolean
}

export interface AppSettings {
  stale_after_days: number
}

export interface Company {
  id: Id
  name: string
  website: string
  industry: string
  location: string
  notes: string
  application_count?: number
  created_at: string
  updated_at: string
}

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

/** Key of an item in the status catalog (built-in or user-created). */
export type ApplicationStatus = string

export interface JobApplication {
  id: Id
  company: Id
  company_name: string
  position_title: string
  job_url: string
  source: string
  status: ApplicationStatus
  stage_reached: string
  applied_at: string | null
  last_contact_at: string | null
  salary_expectation: string
  contacts: Id[]
  contacts_detail: Pick<Contact, 'id' | 'full_name' | 'role' | 'email'>[]
  cv_variant: Id | null
  cv_variant_name: string | null
  notes: string
  /** The single pending next step; set together with `next_action_due` or both empty. */
  next_action: string
  next_action_due: string | null
  /** Computed by the backend against its "today": due before today / due today. */
  next_action_overdue: boolean
  next_action_due_today: boolean
  days_since_last_contact: number | null
  is_stale: boolean
  created_at: string
  updated_at: string
}

export interface Attachment {
  id: Id
  application: Id | null
  original_name: string
  media_type: string
  size: number
  download_url: string
  created_at: string
}

export interface ApplicationEvent {
  id: Id
  application: Id
  application_title: string
  company_name: string
  contact: Id | null
  contact_name: string | null
  date: string
  event_type: string
  description: string
  created_at: string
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

export type NotificationKind = 'stale_application' | 'next_action_due' | 'prospect_follow_up_due'

interface NotificationBase {
  id: Id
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
export type AppNotification = ApplicationNotification | ProspectNotification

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

// --- Prospects (cold outreach) ------------------------------------------------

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

export const PROSPECT_EVENT_TYPES = ['sent', 'follow_up', 'reply', 'call', 'closed', 'converted', 'note'] as const
export type ProspectEventType = (typeof PROSPECT_EVENT_TYPES)[number]

/** One outreach thread to one person at a company without a published posting. */
export interface Prospect {
  id: Id
  company: Id
  company_name: string
  contact: Id | null
  contact_detail: Pick<Contact, 'id' | 'full_name' | 'role' | 'email'> | null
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
