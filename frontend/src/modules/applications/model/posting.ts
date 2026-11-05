import i18n, { localeFor } from '../../../shared/i18n'

// Posting data: what the job ad offers. The fixed choices mirror the backend's
// JobApplication TextChoices (also served by /api/choices/); labels are UI translations.
export const CURRENCIES = ['ARS', 'USD', 'EUR'] as const
export const SALARY_PERIODS = ['monthly', 'yearly', 'hourly'] as const
export const WORK_MODES = ['remote', 'hybrid', 'onsite'] as const
export const SENIORITIES = ['junior', 'semi_senior', 'senior', 'lead'] as const
export type Currency = (typeof CURRENCIES)[number]
export type SalaryPeriod = (typeof SALARY_PERIODS)[number]
export type WorkMode = (typeof WORK_MODES)[number]
export type Seniority = (typeof SENIORITIES)[number]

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
  const money = (value: string) =>
    currency
      ? new Intl.NumberFormat(locale, { style: 'currency', currency, currencyDisplay: 'code', ...FRACTION }).format(Number(value))
      : new Intl.NumberFormat(locale, FRACTION).format(Number(value))
  const plain = (value: string) => new Intl.NumberFormat(locale, FRACTION).format(Number(value))

  let amount: string
  if (min !== null && max !== null) amount = Number(min) === Number(max) ? money(min) : `${money(min)} – ${plain(max)}`
  else if (min !== null) amount = i18n.t('applications.posting.from', { amount: money(min), lng })
  else amount = i18n.t('applications.posting.upTo', { amount: money(max as string), lng })

  return period ? `${amount} / ${i18n.t(`applications.posting.perPeriod.${period}`, { lng })}` : amount
}

type PostingField = 'salary_max' | 'salary_currency'
type PostingMessage = 'applications.posting.maxBelowMin' | 'applications.posting.currencyRequired'

/**
 * The backend's range rules, checked before submitting: max >= min when both are set, and any
 * amount needs a currency. Returns the i18n key of each field's message.
 */
export function postingErrors(form: { salary_min: string; salary_max: string; salary_currency: string }): Partial<
  Record<PostingField, PostingMessage>
> {
  const min = form.salary_min.trim()
  const max = form.salary_max.trim()
  const errors: Partial<Record<PostingField, PostingMessage>> = {}
  if (min && max && Number(max) < Number(min)) errors.salary_max = 'applications.posting.maxBelowMin'
  if ((min || max) && !form.salary_currency) errors.salary_currency = 'applications.posting.currencyRequired'
  return errors
}
