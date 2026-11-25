import type { Id } from '../../../shared/api'
import type { Education, Experience, ProfileBasics, Project, Skill } from '../../profile'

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
