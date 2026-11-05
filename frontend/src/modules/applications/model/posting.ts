import i18n, { localeFor } from '../../../shared/i18n'

// Posting data: what the job ad offers. The values are the backend's JobApplication
// TextChoices; the options and their labels come from /api/choices/ (useLocalizedChoices).
export type Currency = 'ARS' | 'USD' | 'EUR'
export type SalaryPeriod = 'monthly' | 'yearly' | 'hourly'
export type WorkMode = 'remote' | 'hybrid' | 'onsite'
export type Seniority = 'junior' | 'semi_senior' | 'senior' | 'lead'

/** The salary range fields, as the API returns them (amounts are decimal strings). */
export type SalaryRange = {
  salary_min: string | null
  salary_max: string | null
  salary_currency: Currency | ''
  salary_period: SalaryPeriod | ''
}

// Cents only when there are any: "2.000", but "1.500,5".
const FRACTION = { minimumFractionDigits: 0, maximumFractionDigits: 2 } as const

/**
 * The posted range for display, e.g. "USD 2.000 – 2.800 / mes" (es) or "USD 2,000 – 2,800 /
 * month" (en); "Desde …" / "Hasta …" when open-ended. Null when the posting has no amount.
 */
export function formatSalaryRange(range: SalaryRange, lng: string = i18n.resolvedLanguage ?? 'es'): string | null {
  const { salary_min: min, salary_max: max, salary_currency: currency, salary_period: period } = range
  if (min === null && max === null) return null
  const locale = localeFor(lng)
  const plain = (value: string) => new Intl.NumberFormat(locale, FRACTION).format(Number(value))
  const money = (value: string) =>
    currency
      ? new Intl.NumberFormat(locale, { style: 'currency', currency, currencyDisplay: 'code', ...FRACTION }).format(Number(value))
      : plain(value)

  let amount: string
  if (min !== null && max !== null) amount = Number(min) === Number(max) ? money(min) : `${money(min)} – ${plain(max)}`
  else if (min !== null) amount = i18n.t('applications.posting.from', { amount: money(min), lng })
  else amount = i18n.t('applications.posting.upTo', { amount: money(max as string), lng })

  return period ? `${amount} / ${i18n.t(`applications.posting.perPeriod.${period}`, { lng })}` : amount
}

// Digits with an optional decimal part of up to 2 digits (the backend stores cents), after
// a single "," or "." separator. Anything else, thousands separators included, is rejected.
const AMOUNT = /^\d+(?:[.,]\d{1,2})?$/

/**
 * A typed salary amount as the API takes it: trimmed, with a decimal comma turned into a
 * dot. '' when blank, null when it is not a valid amount.
 */
export function normalizeAmount(raw: string): string | null {
  const value = raw.trim()
  if (!value) return ''
  return AMOUNT.test(value) ? value.replace(',', '.') : null
}

type PostingField = 'salary_min' | 'salary_max' | 'salary_currency'
type PostingMessage =
  | 'applications.posting.invalidAmount'
  | 'applications.posting.maxBelowMin'
  | 'applications.posting.currencyRequired'

/**
 * Checked before submitting: each amount must be a number with up to 2 decimals, and the
 * backend's range rules (max >= min when both are set, any amount needs a currency). Returns
 * the i18n key of each field's message.
 */
export function postingErrors(form: { salary_min: string; salary_max: string; salary_currency: string }): Partial<
  Record<PostingField, PostingMessage>
> {
  const min = normalizeAmount(form.salary_min)
  const max = normalizeAmount(form.salary_max)
  const errors: Partial<Record<PostingField, PostingMessage>> = {}
  if (min === null) errors.salary_min = 'applications.posting.invalidAmount'
  if (max === null) errors.salary_max = 'applications.posting.invalidAmount'
  else if (min && max && Number(max) < Number(min)) errors.salary_max = 'applications.posting.maxBelowMin'
  const typed = form.salary_min.trim() || form.salary_max.trim()
  if (typed && !form.salary_currency) errors.salary_currency = 'applications.posting.currencyRequired'
  return errors
}
