import { describe, expect, it } from 'vitest'
import { shiftWeek, weekParam } from './week'

describe('shiftWeek', () => {
  it('moves a date by whole weeks', () => {
    expect(shiftWeek('2026-11-02', 1)).toBe('2026-11-09')
    expect(shiftWeek('2026-11-02', -1)).toBe('2026-10-26')
  })

  it('crosses month and year boundaries without zone drift', () => {
    expect(shiftWeek('2026-12-28', 1)).toBe('2027-01-04')
    expect(shiftWeek('2027-01-04', -1)).toBe('2026-12-28')
  })
})

describe('weekParam', () => {
  it('is the bare date when valid and undefined for the current week', () => {
    expect(weekParam('2026-11-09')).toBe('2026-11-09')
    expect(weekParam(null)).toBeUndefined()
    expect(weekParam('')).toBeUndefined()
    expect(weekParam('not-a-date')).toBeUndefined()
  })
})

describe('weekParam with impossible dates', () => {
  it('falls back to the current week when the date does not exist', () => {
    expect(weekParam('2026-13-45')).toBeUndefined()
    expect(weekParam('2026-02-30')).toBeUndefined()
    expect(weekParam('2026-00-10')).toBeUndefined()
    expect(weekParam('2025-02-29')).toBeUndefined()
    expect(weekParam('0000-01-05')).toBeUndefined()
  })

  it('accepts real edge dates', () => {
    expect(weekParam('2028-02-29')).toBe('2028-02-29')
    expect(weekParam('2026-12-31')).toBe('2026-12-31')
    expect(weekParam('0050-01-01')).toBe('0050-01-01')
  })
})
