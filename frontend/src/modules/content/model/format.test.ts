import { describe, expect, it } from 'vitest'
import { formatCount, formatLocalDay } from './format'

describe('formatCount', () => {
  it('formats with the locale grouping and at most one decimal', () => {
    expect(formatCount(1500)).toBe(new Intl.NumberFormat('es-AR', { maximumFractionDigits: 1 }).format(1500))
    expect(formatCount(2.25)).toMatch(/^2[.,][23]$/)
  })

  it('shows a dash for missing values', () => {
    expect(formatCount(null)).toBe('—')
    expect(formatCount(undefined)).toBe('—')
  })
})

describe('formatLocalDay', () => {
  it('uses the day in the user zone, not the UTC one', () => {
    expect(formatLocalDay('2026-11-03T15:00:00Z')).toBe('03/11/2026')
    expect(formatLocalDay('2026-11-04T01:30:00Z')).toBe('03/11/2026')
  })

  it('is a dash when there is no date', () => {
    expect(formatLocalDay(null)).toBe('—')
  })
})
