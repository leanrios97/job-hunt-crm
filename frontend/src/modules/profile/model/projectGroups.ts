import type { Experience, Project } from './types'

export interface ProjectGroup {
  /** The experience the projects were built in; null for the personal projects. */
  experience: Experience | null
  items: Project[]
}

/**
 * Projects grouped under the experience they belong to, in the experiences' order, then the
 * personal ones (no experience, or one that is not in the list). Empty groups are left out;
 * each group keeps the projects' own order.
 */
export function groupProjectsByExperience(projects: Project[], experiences: Experience[]): ProjectGroup[] {
  const byExperience = new Map<Experience['id'], Project[]>(experiences.map((e) => [e.id, []]))
  const personal: Project[] = []
  for (const project of projects) {
    const bucket = project.experience == null ? undefined : byExperience.get(project.experience)
    ;(bucket ?? personal).push(project)
  }
  const groups: ProjectGroup[] = experiences
    .map((experience) => ({ experience, items: byExperience.get(experience.id) ?? [] }))
    .filter((group) => group.items.length > 0)
  if (personal.length > 0) groups.push({ experience: null, items: personal })
  return groups
}
