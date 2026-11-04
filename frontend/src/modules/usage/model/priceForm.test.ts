import { describe, expect, it } from 'vitest'
import { EMPTY_PRICE_FORM, parseRate, toNewPrice, validatePriceForm, type PriceFormValues } from './priceForm'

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
