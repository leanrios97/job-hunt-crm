import type { Experience, Project, Skill } from '../../profile'

/** How an entry is named across the profile and the variant editor (also its accessible name). */
export const describeExperience = (e: Pick<Experience, 'role' | 'company'>) => `${e.role} — ${e.company}`
export const describeProject = (p: Pick<Project, 'name'>) => p.name
export const describeSkill = (s: Pick<Skill, 'name'>) => s.name
