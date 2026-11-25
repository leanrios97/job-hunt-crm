import { moveItem } from '../../../shared/lib'
import { groupSkills } from '../../cv'
import type { Skill } from './types'

/**
 * Skills share one `order` sequence but appear grouped by category. Moving a chip inside
 * its category keeps the groups' sequence and returns the flattened, regrouped list.
 */
export function reorderSkillsInCategory(skills: readonly Skill[], category: string, from: number, to: number): Skill[] {
  return groupSkills(skills).flatMap((group) => (group.category === category ? moveItem(group.skills, from, to) : group.skills))
}

/** `skills` with one category's skills replaced by `next` (same skills, new sequence). */
export function replaceSkillGroup(skills: readonly Skill[], category: string, next: Skill[]): Skill[] {
  return groupSkills(skills).flatMap((group) => (group.category === category ? next : group.skills))
}
