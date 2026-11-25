import { describe, expect, it } from 'vitest'
import { currentRecord, fromDraft, isLongField, proposalRows, toDraft } from './payload'
import type { Proposal } from './types'

const proposal = (extra: Partial<Proposal> = {}): Proposal => ({
  id: 1,
  session: 's1',
  target: 'profile',
  op: 'update',
  target_id: null,
  payload: {},
  rationale: '',
  inferred: false,
  status: 'pending',
  created_at: '2026-11-12T10:00:00Z',
  resolved_at: null,
  ...extra,
})

const profile = {
  full_name: 'Ana',
  headline: 'Dev',
  summary: '',
  experiences: [{ id: 4, company: 'Acme', role: 'Dev', start_date: '2020-01-01', end_date: null, order: 0, highlight_list: [] }],
  education: [],
  skills: [{ id: 9, name: 'Go', category: 'Lang', level: '', order: 2 }],
  projects: [],
}

describe('currentRecord', () => {
  it('is the profile itself for the profile target', () => {
    expect(currentRecord(profile, 'profile', null)).toBe(profile)
  })

  it('finds a section row by id', () => {
    expect(currentRecord(profile, 'experience', 4)).toEqual(profile.experiences[0])
    expect(currentRecord(profile, 'skill', 9)).toEqual(profile.skills[0])
  })

  it('is undefined without profile data, id or a matching row', () => {
    expect(currentRecord(undefined, 'skill', 9)).toBeUndefined()
    expect(currentRecord(profile, 'skill', null)).toBeUndefined()
    expect(currentRecord(profile, 'skill', 99)).toBeUndefined()
  })
})

describe('proposalRows', () => {
  it('lists every payload field of a create', () => {
    const rows = proposalRows(proposal({ target: 'skill', op: 'create', payload: { name: 'Rust', level: 'Basic' } }), undefined)
    expect(rows).toEqual([
      { field: 'name', value: 'Rust' },
      { field: 'level', value: 'Basic' },
    ])
  })

  it('shows only the fields an update changes, with their current value', () => {
    const rows = proposalRows(proposal({ payload: { full_name: 'Ana', headline: 'Senior dev' } }), profile)
    expect(rows).toEqual([{ field: 'headline', value: 'Senior dev', previous: 'Dev' }])
  })

  it('lists every field of an update whose current record is unknown', () => {
    const rows = proposalRows(proposal({ payload: { headline: 'Senior dev' } }), undefined)
    expect(rows).toEqual([{ field: 'headline', value: 'Senior dev' }])
  })

  it('shows what a delete removes, without ids, order or derived fields', () => {
    const rows = proposalRows(proposal({ target: 'experience', op: 'delete', target_id: 4 }), profile.experiences[0])
    expect(rows).toEqual([
      { field: 'company', value: 'Acme' },
      { field: 'role', value: 'Dev' },
      { field: 'start_date', value: '2020-01-01' },
      { field: 'end_date', value: null },
    ])
  })

  it('has nothing to show for a delete of an unknown row', () => {
    expect(proposalRows(proposal({ target: 'skill', op: 'delete', target_id: 99 }), undefined)).toEqual([])
  })
})

describe('drafts', () => {
  it('turns a payload into text values', () => {
    expect(toDraft({ name: 'Go', order: 3, end_date: null, active: true })).toEqual({ name: 'Go', order: '3', end_date: '', active: 'true' })
  })

  it('restores each value to the type the payload had', () => {
    const original = { name: 'Go', order: 3, end_date: null, active: true }
    expect(fromDraft({ name: ' Rust ', order: '5', end_date: '', active: 'false' }, original)).toEqual({
      name: ' Rust ',
      order: 5,
      end_date: null,
      active: false,
    })
  })

  it('keeps text the backend should validate instead of guessing', () => {
    expect(fromDraft({ order: 'abc', end_date: '2024-01-01' }, { order: 3, end_date: null })).toEqual({
      order: 'abc',
      end_date: '2024-01-01',
    })
  })
})

describe('isLongField', () => {
  it('is true for free-text fields and long values', () => {
    expect(isLongField('summary', '')).toBe(true)
    expect(isLongField('highlights', '')).toBe(true)
    expect(isLongField('name', 'x'.repeat(81))).toBe(true)
    expect(isLongField('name', 'Go')).toBe(false)
  })
})
