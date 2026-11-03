import { describe, expect, it } from 'vitest'
import { buildQuery, toggleOrdering } from './query'

describe('buildQuery', () => {
  it('skips empty values and repeats array params', () => {
    const qs = buildQuery({
      search: 'django',
      status: ['applied', 'interviewing'],
      company: '',
      contact: undefined,
      page: 2,
      is_stale: null,
    })
    expect(qs).toBe('?search=django&status=applied&status=interviewing&page=2')
  })

  it('returns an empty string when nothing is set', () => {
    expect(buildQuery({ search: '', status: [] })).toBe('')
  })

  it('serializes booleans', () => {
    expect(buildQuery({ is_stale: true })).toBe('?is_stale=true')
  })
})

describe('toggleOrdering', () => {
  it('sorts ascending on a new column', () => {
    expect(toggleOrdering('-applied_at', 'company__name')).toBe('company__name')
  })

  it('flips direction on the same column', () => {
    expect(toggleOrdering('applied_at', 'applied_at')).toBe('-applied_at')
    expect(toggleOrdering('-applied_at', 'applied_at')).toBe('applied_at')
  })
})
