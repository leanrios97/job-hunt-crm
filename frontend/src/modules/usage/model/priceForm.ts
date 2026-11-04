import type { NewPrice, PriceRates } from './types'

export const RATE_FIELDS = [
  'input_per_mtok',
  'output_per_mtok',
  'cache_write_5m_per_mtok',
  'cache_write_1h_per_mtok',
  'cache_read_per_mtok',
] as const satisfies readonly (keyof PriceRates)[]

export type RateField = (typeof RATE_FIELDS)[number]

/** The manual price form, as typed; an empty `effective_from` means "from now". */
export type PriceFormValues = Record<RateField, string> & {
  model: string
  /** A datetime-local value (local time), or empty. */
  effective_from: string
}

export type PriceFormError = 'required' | 'invalid'
export type PriceFormErrors = Partial<Record<keyof PriceFormValues, PriceFormError>>

export const EMPTY_PRICE_FORM: PriceFormValues = {
  model: '',
  input_per_mtok: '',
  output_per_mtok: '',
  cache_write_5m_per_mtok: '',
  cache_write_1h_per_mtok: '',
  cache_read_per_mtok: '',
  effective_from: '',
}

/** "1,25" and "1.25" both read as 1.25; anything that is not a number >= 0 is null. */
export function parseRate(raw: string): number | null {
  const text = raw.trim().replace(',', '.')
  if (!/^\d+(\.\d+)?$/.test(text)) return null
  return Number(text)
}

export function validatePriceForm(values: PriceFormValues): PriceFormErrors {
  const errors: PriceFormErrors = {}
  if (!values.model.trim()) errors.model = 'required'
  for (const field of RATE_FIELDS) {
    if (!values[field].trim()) errors[field] = 'required'
    else if (parseRate(values[field]) === null) errors[field] = 'invalid'
  }
  if (values.effective_from && Number.isNaN(new Date(values.effective_from).getTime())) errors.effective_from = 'invalid'
  return errors
}

/** The request body of a valid form; the local effective_from is sent as an ISO instant. */
export function toNewPrice(values: PriceFormValues): NewPrice {
  const rate = (field: RateField) => parseRate(values[field]) ?? 0
  const price: NewPrice = {
    model: values.model.trim().toLowerCase(),
    input_per_mtok: rate('input_per_mtok'),
    output_per_mtok: rate('output_per_mtok'),
    cache_write_5m_per_mtok: rate('cache_write_5m_per_mtok'),
    cache_write_1h_per_mtok: rate('cache_write_1h_per_mtok'),
    cache_read_per_mtok: rate('cache_read_per_mtok'),
  }
  if (values.effective_from) price.effective_from = new Date(values.effective_from).toISOString()
  return price
}
