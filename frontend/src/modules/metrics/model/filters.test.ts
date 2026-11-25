import { describe, expect, it } from 'vitest'
import { PERIODS, pick } from './filters'

describe('pick', () => {
  it('keeps an allowed value', () => {
    expect(pick('90', PERIODS, 'all')).toBe('90')
  })

  it('falls back for an unknown or missing value', () => {
    expect(pick('7', PERIODS, 'all')).toBe('all')
    expect(pick(null, PERIODS, 'all')).toBe('all')
  })
})
