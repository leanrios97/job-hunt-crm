import { describe, expect, it } from 'vitest'
import { MAX_STALE_DAYS, MIN_STALE_DAYS, parseStaleDays } from './staleDays'

describe('parseStaleDays', () => {
  it('accepts whole numbers from 1 to 365', () => {
    expect(parseStaleDays('1')).toBe(1)
    expect(parseStaleDays(' 14 ')).toBe(14)
    expect(parseStaleDays('365')).toBe(365)
    expect([MIN_STALE_DAYS, MAX_STALE_DAYS]).toEqual([1, 365])
  })

  it('rejects out-of-range, fractional and empty values', () => {
    for (const value of ['0', '366', '-3', '2.5', '', 'abc']) expect(parseStaleDays(value)).toBeNull()
  })
})
