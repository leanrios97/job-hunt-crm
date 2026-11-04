/** The report periods the backend understands; `custom` takes inclusive from/to dates. */
export const PERIODS = ['today', '7d', '30d', 'month', 'custom'] as const
export type Period = (typeof PERIODS)[number]

export const DEFAULT_PERIOD: Period = '30d'
/** Same limit as the backend (usage/summary.py MAX_CUSTOM_DAYS). */
export const MAX_CUSTOM_DAYS = 366

export interface PeriodSelection {
  period: Period
  from: string
  to: string
}

export type CustomRangeError = 'missing' | 'order' | 'tooLong'

export function isPeriod(value: unknown): value is Period {
  return typeof value === 'string' && (PERIODS as readonly string[]).includes(value)
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/

function dayNumber(iso: string): number {
  const [y, m, d] = iso.split('-').map(Number)
  return Date.UTC(y, m - 1, d) / 86_400_000
}

/** Why a custom range cannot be asked for, or null when it is valid. */
export function customRangeError(from: string, to: string): CustomRangeError | null {
  if (!ISO_DATE.test(from) || !ISO_DATE.test(to)) return 'missing'
  const days = dayNumber(to) - dayNumber(from) + 1
  if (days < 1) return 'order'
  if (days > MAX_CUSTOM_DAYS) return 'tooLong'
  return null
}

/** Query parameters for the summary, or null while a custom range is incomplete or invalid. */
export function summaryParams(selection: PeriodSelection): Record<string, string> | null {
  if (selection.period !== 'custom') return { period: selection.period }
  if (customRangeError(selection.from, selection.to)) return null
  return { period: 'custom', from: selection.from, to: selection.to }
}
