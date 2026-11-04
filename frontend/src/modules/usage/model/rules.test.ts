import { describe, expect, it } from 'vitest'
import { niceMax } from './chart'
import { formatRate, formatShare, formatTokens, formatUsd } from './format'
import { customRangeError, isPeriod, summaryParams } from './period'
import { EMPTY_PRICE_FORM, parseRate, toNewPrice, validatePriceForm, type PriceFormValues } from './priceForm'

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

describe('formatting', () => {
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

  it('shows a share as a percentage', () => {
    expect(formatShare(0.3333, 'en-GB')).toBe('33.3%')
  })

  it('rounds the chart scale up to a round number', () => {
    expect(niceMax(0)).toBe(1)
    expect(niceMax(0.3)).toBeCloseTo(0.5)
    expect(niceMax(2)).toBe(2)
    expect(niceMax(2.1)).toBe(2.5)
    expect(niceMax(7)).toBe(10)
  })
})

describe('manual price form', () => {
  const filled: PriceFormValues = {
    ...EMPTY_PRICE_FORM,
    model: ' Claude-Sonnet-5-5 ',
    input_per_mtok: '2',
    output_per_mtok: '10',
    cache_write_5m_per_mtok: '2,5',
    cache_write_1h_per_mtok: '4',
    cache_read_per_mtok: '0.10',
  }

  it('reads decimal commas and refuses negatives and text', () => {
    expect(parseRate('2,5')).toBe(2.5)
    expect(parseRate(' 0.10 ')).toBe(0.1)
    expect(parseRate('-1')).toBeNull()
    expect(parseRate('abc')).toBeNull()
  })

  it('requires the model and every rate', () => {
    expect(validatePriceForm(EMPTY_PRICE_FORM)).toEqual({
      model: 'required',
      input_per_mtok: 'required',
      output_per_mtok: 'required',
      cache_write_5m_per_mtok: 'required',
      cache_write_1h_per_mtok: 'required',
      cache_read_per_mtok: 'required',
    })
    expect(validatePriceForm({ ...filled, output_per_mtok: '-3' })).toEqual({ output_per_mtok: 'invalid' })
    expect(validatePriceForm(filled)).toEqual({})
  })

  it('builds the request, without a start date when none was given', () => {
    expect(toNewPrice(filled)).toEqual({
      model: 'claude-sonnet-5-5',
      input_per_mtok: 2,
      output_per_mtok: 10,
      cache_write_5m_per_mtok: 2.5,
      cache_write_1h_per_mtok: 4,
      cache_read_per_mtok: 0.1,
    })
  })

  it('sends a start date as an ISO instant', () => {
    const local = '2026-10-15T09:30'
    expect(toNewPrice({ ...filled, effective_from: local }).effective_from).toBe(new Date(local).toISOString())
  })
})
