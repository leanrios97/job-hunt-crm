import type { Id } from '../../../shared/api'
import type { ApplicationEvent, JobApplication } from '../../applications'

/** How much hiring say the person has; mirrors Contact.Level on the backend. */
export const CONTACT_LEVELS = ['founder', 'c_level', 'eng_leader', 'tech_lead', 'recruiter', 'other'] as const
export type ContactLevel = (typeof CONTACT_LEVELS)[number]

export interface Contact {
  id: Id
  company: Id | null
  company_name: string | null
  full_name: string
  /** The exact title the person uses. */
  role: string
  level: ContactLevel | ''
  email: string
  phone: string
  linkedin_url: string
  notes: string
  /** Whether any prospect (open or closed) targets this person. */
  has_prospect: boolean
  created_at: string
  updated_at: string
}

export interface ContactActivity {
  applications: JobApplication[]
  events: ApplicationEvent[]
}
