import type { Education, Experience, Profile, Project, Skill } from '../modules/profile'

export function makeExperience(overrides: Partial<Experience> = {}): Experience {
  const highlights = overrides.highlights ?? ''
  return {
    id: 1,
    company: 'Acme',
    role: 'Engineer',
    location: '',
    start_date: '2022-01-01',
    end_date: null,
    description: '',
    highlights,
    highlight_list: highlights.split('\n').map((h) => h.trim()).filter(Boolean),
    employment_type: 'employee',
    order: 0,
    ...overrides,
  }
}

export function makeSkill(overrides: Partial<Skill> = {}): Skill {
  return { id: 1, name: 'Python', category: 'Languages', level: '', order: 0, ...overrides }
}

export function makeProject(overrides: Partial<Project> = {}): Project {
  return { id: 1, name: 'CRM', description: '', url: '', tech: '', experience: null, order: 0, ...overrides }
}

export function makeEducation(overrides: Partial<Education> = {}): Education {
  return { id: 1, institution: 'State University', degree: 'BSc Computer Science', start_date: null, end_date: null, order: 0, ...overrides }
}

export function makeProfile(overrides: Partial<Profile> = {}): Profile {
  return {
    full_name: 'Ana Gómez',
    headline: 'Backend developer',
    email: 'ana@example.com',
    phone: '',
    location: 'Córdoba',
    linkedin_url: '',
    github_url: '',
    portfolio_url: '',
    summary: 'Master summary',
    experiences: [],
    education: [],
    skills: [],
    projects: [],
    updated_at: '2026-11-01T00:00:00Z',
    ...overrides,
  }
}
