import { describe, expect, it } from 'vitest'
import { makeExperience, makeProject, makeSkill } from '../../../test/profileFixtures'
import { groupSkills } from '../../cv'
import { parseHighlights, serializeHighlights } from './highlights'
import { toForm, toPayload, type FieldDef } from './fields'
import { groupProjectsByExperience } from './projectGroups'
import { reorderSkillsInCategory } from './skillOrder'

describe('highlights', () => {
  it('parses one highlight per non-blank line, trimmed', () => {
    expect(parseHighlights('  Built X \n\n Shipped Y\r\n  ')).toEqual(['Built X', 'Shipped Y'])
    expect(parseHighlights('')).toEqual([])
  })

  it('serializes to the backend format: one per line, blanks dropped', () => {
    expect(serializeHighlights(['Built X ', '', '  ', 'Shipped Y'])).toBe('Built X\nShipped Y')
    expect(serializeHighlights([])).toBe('')
  })

  it('round-trips', () => {
    const text = 'One\nTwo\nThree'
    expect(serializeHighlights(parseHighlights(text))).toBe(text)
  })
})

describe('reorderSkillsInCategory', () => {
  const skills = [
    makeSkill({ id: 1, name: 'Python', category: 'Languages' }),
    makeSkill({ id: 2, name: 'Django', category: 'Backend' }),
    makeSkill({ id: 3, name: 'Go', category: 'Languages' }),
    makeSkill({ id: 4, name: 'Rust', category: 'Languages' }),
  ]

  it('moves a skill within its category and keeps the category order', () => {
    const next = reorderSkillsInCategory(skills, 'Languages', 2, 0)
    expect(next.map((s) => s.name)).toEqual(['Rust', 'Python', 'Go', 'Django'])
    expect(groupSkills(next).map((g) => g.category)).toEqual(['Languages', 'Backend'])
  })
})

describe('groupProjectsByExperience', () => {
  const experiences = [makeExperience({ id: 1, company: 'Acme', order: 0 }), makeExperience({ id: 2, company: 'Globex', order: 1 })]
  const projects = [
    makeProject({ id: 1, name: 'Side tool', order: 0 }),
    makeProject({ id: 2, name: 'Shop', experience: 2, order: 1 }),
    makeProject({ id: 3, name: 'Billing', experience: 1, order: 2 }),
    makeProject({ id: 4, name: 'Orphan', experience: 99, order: 3 }),
  ]

  it('groups by experience in experience order, then personal projects, skipping empty groups', () => {
    const groups = groupProjectsByExperience(projects, experiences)
    expect(groups.map((g) => g.experience?.company ?? null)).toEqual(['Acme', 'Globex', null])
    expect(groups.map((g) => g.items.map((p) => p.name))).toEqual([['Billing'], ['Shop'], ['Side tool', 'Orphan']])
  })

  it('returns no groups for no projects', () => {
    expect(groupProjectsByExperience([], experiences)).toEqual([])
  })
})

describe('select fields', () => {
  const experience: FieldDef = {
    name: 'experience',
    label: 'Experience',
    type: 'select',
    numeric: true,
    emptyLabel: 'None',
    options: [{ value: '1', label: 'Acme — Dev' }],
  }

  it('blanks an id that is not among the options, so saving sends null', () => {
    const form = toForm([experience], { experience: 99 })
    expect(form.experience).toBe('')
    expect(toPayload([experience], form)).toEqual({ experience: null })
  })

  it('keeps a known id and sends it as a number', () => {
    expect(toPayload([experience], toForm([experience], { experience: 1 }))).toEqual({ experience: 1 })
  })

  it('sends null, never 0, for a blank numeric select without a blank choice', () => {
    const noBlank: FieldDef = { ...experience, emptyLabel: undefined, options: [] }
    expect(toPayload([noBlank], { experience: '' })).toEqual({ experience: null })
  })
})
