import type { Id } from '../../../shared/api'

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
