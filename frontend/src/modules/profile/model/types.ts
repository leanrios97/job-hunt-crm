import type { Id } from '../../../shared/api'

export type EmploymentType = 'employee' | 'freelance'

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
  employment_type: EmploymentType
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
  /** The experience (job or freelance work) it was built in; null for a personal project. */
  experience: Id | null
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
