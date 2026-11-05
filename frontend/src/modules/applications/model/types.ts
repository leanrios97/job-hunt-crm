import type { Id } from '../../../shared/api'
import type { Currency, SalaryPeriod, Seniority, WorkMode } from './posting'

/** Key of an item in the status catalog (built-in or user-created). */
export type ApplicationStatus = string

/** The contact fields an application embeds. */
export interface ApplicationContact {
  id: Id
  full_name: string
  role: string
  email: string
}

/**
 * An application as the API returns it. It carries no attachment fields (files have their
 * own endpoint), so application writes never refresh the file lists; hooks.test.tsx checks
 * that, and only a delete refreshes the deleted application's files.
 */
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
  /** The user's own ask ("pretensión"), free text; the posting's range is below. */
  salary_expectation: string
  /** Posting data: the range the job ad offers. Amounts are decimal strings ("2000.00"). */
  salary_min: string | null
  salary_max: string | null
  salary_currency: Currency | ''
  salary_period: SalaryPeriod | ''
  work_mode: WorkMode | ''
  location: string
  seniority: Seniority | ''
  job_description: string
  contacts: Id[]
  contacts_detail: ApplicationContact[]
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

/** What a save sends: ids instead of embedded records, nullable dates. */
export type ApplicationPayload = Partial<Omit<JobApplication, 'contacts_detail' | 'company_name' | 'cv_variant_name'>>

/** One entry of an application's timeline. */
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

/** A stored file: an application's, or (without `application`) one sent in a chat. */
export interface Attachment {
  id: Id
  application: Id | null
  original_name: string
  media_type: string
  size: number
  download_url: string
  created_at: string
}
