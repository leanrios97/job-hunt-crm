import { describe, expect, it } from 'vitest'
import { makeEducation, makeExperience, makeProfile, makeProject, makeSkill } from '../../../test/profileFixtures'
import { groupSkills, resolveCv } from './resolveCv'

describe('groupSkills', () => {
  it('groups by category in first-appearance order, blank category as Other', () => {
    const groups = groupSkills([
      makeSkill({ id: 1, name: 'Docker', category: '' }),
      makeSkill({ id: 2, name: 'Python', category: 'Languages' }),
      makeSkill({ id: 3, name: 'Git', category: '' }),
    ])
    expect(groups.map((g) => [g.category, g.skills.map((s) => s.name)])).toEqual([
      ['Other', ['Docker', 'Git']],
      ['Languages', ['Python']],
    ])
  })
})

describe('resolveCv (mirrors CVVariant.resolve on the backend)', () => {
  const profile = makeProfile({
    summary: 'Master summary',
    experiences: [makeExperience({ id: 2, role: 'Lead', order: 1 }), makeExperience({ id: 1, role: 'Junior', order: 0 })],
    projects: [makeProject({ id: 1, name: 'CRM' }), makeProject({ id: 2, name: 'Bot', order: 1 })],
    skills: [makeSkill({ id: 1, name: 'Python' }), makeSkill({ id: 2, name: 'Django', category: 'Backend', order: 1 })],
    education: [makeEducation({ id: 1 })],
  })
  const empty = { name: 'v', target_role: '', language: 'en' as const, custom_summary: '', experiences: [], skills: [], projects: [] }

  it('includes everything, in profile order, when nothing is selected', () => {
    const cv = resolveCv(profile, empty)
    expect(cv.experiences.map((e) => e.role)).toEqual(['Junior', 'Lead'])
    expect(cv.projects).toHaveLength(2)
    expect(cv.skills).toHaveLength(2)
    expect(cv.skill_groups.map((g) => g.category)).toEqual(['Languages', 'Backend'])
    expect(cv.summary).toBe('Master summary')
  })

  it('keeps only the selected items, in profile order', () => {
    const cv = resolveCv(profile, { ...empty, experiences: [2, 1], projects: [2], skills: [2] })
    expect(cv.experiences.map((e) => e.role)).toEqual(['Junior', 'Lead'])
    expect(cv.projects.map((p) => p.name)).toEqual(['Bot'])
    expect(cv.skill_groups).toEqual([{ category: 'Backend', skills: [expect.objectContaining({ name: 'Django' })] }])
  })

  it('treats a selection of ids missing from the profile as empty (include all)', () => {
    expect(resolveCv(profile, { ...empty, projects: [99] }).projects).toHaveLength(2)
  })

  it('overrides the summary only when the custom one is not blank', () => {
    expect(resolveCv(profile, { ...empty, custom_summary: '  Tailored  ' }).summary).toBe('Tailored')
    expect(resolveCv(profile, { ...empty, custom_summary: '   ' }).summary).toBe('Master summary')
  })

  it('always includes education and the variant meta', () => {
    const cv = resolveCv(profile, { ...empty, name: 'Backend', target_role: 'Backend Engineer', language: 'es' }, 7)
    expect(cv.education).toHaveLength(1)
    expect(cv.variant).toEqual({ id: 7, name: 'Backend', target_role: 'Backend Engineer', language: 'es' })
    expect(cv.profile.full_name).toBe('Ana Gómez')
  })
})

describe('resolveCv ordering', () => {
  it('breaks order ties by id, like the backend', () => {
    const profile = makeProfile({ experiences: [makeExperience({ id: 9, role: 'Later id', order: 0 }), makeExperience({ id: 3, role: 'Earlier id', order: 0 })] })
    const cv = resolveCv(profile, { name: '', target_role: '', language: 'en', custom_summary: '', experiences: [], skills: [], projects: [] })
    expect(cv.experiences.map((e) => e.role)).toEqual(['Earlier id', 'Later id'])
  })
})
