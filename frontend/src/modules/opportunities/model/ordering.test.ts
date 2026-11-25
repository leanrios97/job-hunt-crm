import { describe, expect, it } from 'vitest'
import { DEFAULT_ORDERING, parseOrdering, parseView, SORT_FIELDS } from './ordering'

describe('parseOrdering', () => {
  it('accepts every sortable field in both directions', () => {
    for (const field of SORT_FIELDS) {
      expect(parseOrdering(field)).toBe(field)
      expect(parseOrdering(`-${field}`)).toBe(`-${field}`)
    }
  })

  it('falls back to the default (best match first) for anything else', () => {
    expect(DEFAULT_ORDERING).toBe('-score')
    for (const raw of [null, '', 'description', '--score', 'score,title', '-']) expect(parseOrdering(raw)).toBe('-score')
  })
})

describe('parseView', () => {
  it('is cards unless the URL asks for the grid', () => {
    expect(parseView('grid')).toBe('grid')
    for (const raw of [null, '', 'cards', 'table', 'GRID']) expect(parseView(raw)).toBe('cards')
  })
})
