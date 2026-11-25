import { sortByOrder } from '../../../shared/lib'
import type { CvVariant, RenderedCv } from './types'
import type { Id } from '../../../shared/api'
import type { Profile, Skill } from '../../profile'

/** Category the backend gives skills without one (resume/serializers.render_cv). */
export const OTHER_CATEGORY = 'Other'

export type CvSelection = Pick<CvVariant, 'name' | 'target_role' | 'language' | 'custom_summary' | 'experiences' | 'skills' | 'projects'>

/** A variant that picks nothing: every entry, the profile summary. */
export const EMPTY_SELECTION: CvSelection = {
  name: '',
  target_role: '',
  language: 'en',
  custom_summary: '',
  experiences: [],
  skills: [],
  projects: [],
}

/** Skills grouped by category, groups in order of first appearance (as render_cv does). */
export function groupSkills(skills: readonly Skill[]): { category: string; skills: Skill[] }[] {
  const groups = new Map<string, Skill[]>()
  for (const skill of skills) {
    const category = skill.category || OTHER_CATEGORY
    groups.set(category, [...(groups.get(category) ?? []), skill])
  }
  return [...groups].map(([category, items]) => ({ category, skills: items }))
}

/** `CVVariant._pick`: an empty selection (or one whose items no longer exist) includes everything. */
function pick<T extends { id: Id; order: number }>(all: readonly T[], selected: readonly Id[]): T[] {
  const ordered = sortByOrder(all)
  const chosen = ordered.filter((item) => selected.includes(item.id))
  return chosen.length ? chosen : ordered
}

/**
 * The CV a variant produces, computed on the client so the editor can preview unsaved
 * changes (the render endpoint only knows saved variants). Mirrors `CVVariant.resolve` +
 * `render_cv`: empty selection = all items, a non-blank custom summary overrides the
 * profile's, education is always included.
 */
export function resolveCv(profile: Profile, selection: CvSelection, id: Id = 0): RenderedCv {
  const { experiences, education, skills, projects, updated_at: _updatedAt, ...basics } = profile
  const pickedSkills = pick(skills, selection.skills)
  return {
    variant: { id, name: selection.name, target_role: selection.target_role, language: selection.language },
    profile: basics,
    summary: selection.custom_summary.trim() || profile.summary,
    experiences: pick(experiences, selection.experiences),
    education: sortByOrder(education),
    skills: pickedSkills,
    skill_groups: groupSkills(pickedSkills),
    projects: pick(projects, selection.projects),
  }
}
