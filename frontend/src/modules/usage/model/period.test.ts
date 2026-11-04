import { describe, expect, it } from 'vitest'
import { customRangeError, isPeriod, summaryParams } from './period'

describe('periods', () => {
  it('knows the backend periods only', () => {
    expect(['today', '7d', '30d', 'month', 'custom'].every(isPeriod)).toBe(true)
    expect(isPeriod('year')).toBe(false)
    expect(isPeriod(null)).toBe(false)
  })

  it('sends presets as they are', () => {
    expect(summaryParams({ period: '7d', from: '2026-01-01', to: '' })).toEqual({ period: '7d' })
  })

  it('sends a custom range only when it is complete and valid', () => {
    expect(summaryParams({ period: 'custom', from: '2026-10-01', to: '2026-10-31' })).toEqual({
      period: 'custom',
      from: '2026-10-01',
      to: '2026-10-31',
    })
    expect(summaryParams({ period: 'custom', from: '2026-10-01', to: '' })).toBeNull()
    expect(summaryParams({ period: 'custom', from: '2026-10-31', to: '2026-10-01' })).toBeNull()
  })

  it('explains an invalid custom range', () => {
    expect(customRangeError('', '2026-01-01')).toBe('missing')
    expect(customRangeError('2026-02-01', '2026-01-31')).toBe('order')
    expect(customRangeError('2026-01-01', '2026-01-01')).toBeNull()
    // 366 days is the limit, a leap year included.
    expect(customRangeError('2024-01-01', '2024-12-31')).toBeNull()
    expect(customRangeError('2024-01-01', '2025-01-01')).toBe('tooLong')
  })
})
