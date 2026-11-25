import { describe, expect, it } from 'vitest'
import { fromDatetimeLocal, toDatetimeLocal } from './dates'

describe('datetime-local conversion', () => {
  it('shows an API UTC instant in the display zone (UTC-3)', () => {
    expect(toDatetimeLocal('2026-11-06T17:30:00Z')).toBe('2026-11-06T14:30')
    expect(toDatetimeLocal('2026-11-06T02:00:00Z')).toBe('2026-11-05T23:00')
  })

  it('is empty for missing or invalid values', () => {
    expect(toDatetimeLocal(null)).toBe('')
    expect(toDatetimeLocal('nope')).toBe('')
  })

  it('sends a local value as a naive datetime and an empty one as null', () => {
    expect(fromDatetimeLocal('2026-11-06T14:30')).toBe('2026-11-06T14:30:00')
    expect(fromDatetimeLocal('')).toBeNull()
  })
})
