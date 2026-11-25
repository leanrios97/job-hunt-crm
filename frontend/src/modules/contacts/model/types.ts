import type { Id } from '../../../shared/api'
import type { ApplicationEvent, JobApplication } from '../../applications'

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

export interface ContactActivity {
  applications: JobApplication[]
  events: ApplicationEvent[]
}
