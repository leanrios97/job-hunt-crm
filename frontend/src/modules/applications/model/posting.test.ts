import { describe, expect, it } from 'vitest'
import { formatSalaryRange, normalizeAmount, postingErrors, type SalaryRange } from './posting'

const range = (overrides: Partial<SalaryRange> = {}): SalaryRange => ({
  salary_min: '2000.00',
  salary_max: '2800.00',
  salary_currency: 'USD',
  salary_period: 'monthly',
  ...overrides,
})

describe('formatSalaryRange', () => {
  it('formats the range with the currency code, Spanish grouping and the period', () => {
    expect(formatSalaryRange(range(), 'es')).toMatch(/^USD\s2\.000 – 2\.800 \/ mes$/)
  })

  it('follows the English locale', () => {
    expect(formatSalaryRange(range({ salary_period: 'yearly' }), 'en')).toMatch(/^USD\s2,000 – 2,800 \/ year$/)
  })

  it('keeps cents only when there are any', () => {
    expect(formatSalaryRange(range({ salary_min: '1500.50', salary_max: null, salary_period: '' }), 'es')).toMatch(
      /^Desde USD\s1\.500,5$/,
    )
  })

  it('shows an open-ended range and a single amount', () => {
    expect(formatSalaryRange(range({ salary_min: null, salary_currency: 'ARS', salary_period: 'hourly' }), 'es')).toMatch(
      /^Hasta ARS\s2\.800 \/ hora$/,
    )
    expect(formatSalaryRange(range({ salary_max: '2000.00', salary_currency: 'EUR' }), 'en')).toMatch(/^EUR\s2,000 \/ month$/)
  })

  it('returns null without any amount', () => {
    expect(formatSalaryRange(range({ salary_min: null, salary_max: null }), 'es')).toBeNull()
  })
})

describe('normalizeAmount', () => {
  it('trims, turns a decimal comma into a dot and keeps blank as empty', () => {
    expect(normalizeAmount(' 1500,5 ')).toBe('1500.5')
    expect(normalizeAmount('2000.50')).toBe('2000.50')
    expect(normalizeAmount('  ')).toBe('')
  })

  it('returns null for anything that is not a number with up to 2 decimals', () => {
    expect(normalizeAmount('2k')).toBeNull()
    expect(normalizeAmount('1,5,0')).toBeNull()
    expect(normalizeAmount('1.234')).toBeNull()
  })
})

describe('postingErrors', () => {
  it('accepts an empty range, and a full valid one', () => {
    expect(postingErrors({ salary_min: '', salary_max: '', salary_currency: '' })).toEqual({})
    expect(postingErrors({ salary_min: '2000', salary_max: '2000', salary_currency: 'USD' })).toEqual({})
  })

  it('asks for a currency when an amount is set', () => {
    expect(postingErrors({ salary_min: '', salary_max: '100', salary_currency: '' })).toEqual({
      salary_currency: 'applications.posting.currencyRequired',
    })
  })

  it('flags amounts that are not plain numbers instead of dropping them', () => {
    for (const bad of ['2k', '1,5,0', '1.000,50', '-1', '2.000', '1e3', '12 000']) {
      expect(postingErrors({ salary_min: bad, salary_max: '', salary_currency: 'USD' }), bad).toEqual({
        salary_min: 'applications.posting.invalidAmount',
      })
    }
    expect(postingErrors({ salary_min: '', salary_max: 'lots', salary_currency: 'USD' })).toEqual({
      salary_max: 'applications.posting.invalidAmount',
    })
  })

  it('accepts a comma or a dot as the decimal separator', () => {
    expect(postingErrors({ salary_min: '1500,5', salary_max: '2000.50', salary_currency: 'USD' })).toEqual({})
    expect(postingErrors({ salary_min: '3000,5', salary_max: '3000.25', salary_currency: 'USD' })).toEqual({
      salary_max: 'applications.posting.maxBelowMin',
    })
  })

  it('rejects a maximum below the minimum', () => {
    expect(postingErrors({ salary_min: '3000', salary_max: '2000', salary_currency: 'ARS' })).toEqual({
      salary_max: 'applications.posting.maxBelowMin',
    })
  })
})
