import { describe, expect, it } from 'vitest'
import { CURRENCY, formatAxisUsd, formatRate, formatShare, formatTokens, formatUsd } from './format'

describe('formatting', () => {
  it('shows axis amounts with up to three decimals, so a half tick is not rounded up', () => {
    expect(formatAxisUsd(0.025, 'en-GB')).toBe('US$0.025')
    expect(formatAxisUsd(0.05, 'en-GB')).toBe('US$0.05')
    expect(formatAxisUsd(0, 'en-GB')).toBe('US$0.00')
    expect(formatAxisUsd(0.0042, 'en-GB')).toBe('US$0.004')
  })

  it('shows dollars with cents, and sub-cent costs with four decimals', () => {
    expect(formatUsd(12.5, 'en-GB')).toBe('US$12.50')
    expect(formatUsd(0, 'en-GB')).toBe('US$0.00')
    expect(formatUsd(0.0042, 'en-GB')).toBe('US$0.0042')
  })

  it('shows rates with up to four decimals', () => {
    expect(formatRate(2, 'en-GB')).toBe('US$2.00')
    expect(formatRate(0.125, 'en-GB')).toBe('US$0.125')
  })

  it('shows small token counts exactly and big ones compact', () => {
    expect(formatTokens(9_999, 'en-GB')).toBe('9,999')
    expect(formatTokens(1_250_000, 'en-GB')).toBe('1.3M')
  })

  it('formats costs and rates in the backend currency', () => {
    expect(CURRENCY).toBe('USD')
    expect(formatUsd(1, 'en-US')).toBe('$1.00')
    expect(formatRate(1, 'en-US')).toBe('$1.00')
  })

  it('shows a share as a percentage', () => {
    expect(formatShare(0.3333, 'en-GB')).toBe('33.3%')
  })
})
