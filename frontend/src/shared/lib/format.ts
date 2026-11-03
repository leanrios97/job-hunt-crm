import type { Option as Choice } from './option'
import i18n, { localeFor } from '../i18n'

/**
 * Date display rules (Argentina): numeric dates are always day-first (dd/mm/yyyy),
 * whatever the UI language; month names follow the language (es-AR / en-GB).
 */

/** Zone of the user (matches the backend TIME_ZONE); API datetimes are UTC. */
export const DISPLAY_TIME_ZONE = 'America/Argentina/Cordoba'

const EMPTY = '—'

const pad = (n: number) => String(n).padStart(2, '0')

/** Calendar parts of an ISO date ("YYYY-MM-DD", extra time ignored), read as-is with no time zone. */
function isoDateParts(value: string): { y: number; m: number; d: number } {
  const [y, m, d] = value.slice(0, 10).split('-').map(Number)
  return { y, m: m || 1, d: d || 1 }
}

/** ISO date as dd/mm/yyyy. */
export function formatDate(value: string | null | undefined): string {
  if (!value) return EMPTY
  const { y, m, d } = isoDateParts(value)
  return `${pad(d)}/${pad(m)}/${y}`
}

/** ISO date as dd/mm (e.g. week labels on charts). */
export function formatDayMonth(value: string | null | undefined): string {
  if (!value) return EMPTY
  const { m, d } = isoDateParts(value)
  return `${pad(d)}/${pad(m)}`
}

/** ISO date as a short month name and year ("Jan 2020" / "ene 2020") in the UI language, or in `lng` when given. */
export function formatMonthYear(value: string, lng?: string): string {
  const { y, m } = isoDateParts(value)
  // Built and formatted in UTC so the local zone never moves it to the previous month.
  return new Intl.DateTimeFormat(localeFor(lng), { month: 'short', year: 'numeric', timeZone: 'UTC' }).format(
    new Date(Date.UTC(y, m - 1, 1)),
  )
}

/** ISO datetime (UTC from the API) as dd/mm/yyyy HH:mm (24h) in the user's zone. */
export function formatDateTime(value: string | null | undefined): string {
  if (!value) return EMPTY
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return EMPTY
  const parts = new Intl.DateTimeFormat('en-GB', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    timeZone: DISPLAY_TIME_ZONE,
  }).formatToParts(date)
  const get = (type: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === type)?.value ?? ''
  return `${get('day')}/${get('month')}/${get('year')} ${get('hour')}:${get('minute')}`
}

export function formatMonthRange(start: string | null, end: string | null, lng?: string): string {
  if (!start && !end) return ''
  const from = start ? formatMonthYear(start, lng) : ''
  const to = end ? formatMonthYear(end, lng) : i18n.t('cv.document.present', { lng })
  return `${from} – ${to}`
}

export function labelFor(choices: Choice[] | undefined, value: string): string {
  return choices?.find((c) => c.value === value)?.label ?? value
}

/**
 * Today's calendar date in the user's zone (DISPLAY_TIME_ZONE, same as the backend's
 * local_today()), as YYYY-MM-DD. Never the browser's local date: a browser in another
 * zone, or past UTC midnight, would otherwise default forms to the wrong day.
 */
export function todayIso(): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    timeZone: DISPLAY_TIME_ZONE,
  }).formatToParts(new Date())
  const get = (type: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === type)?.value ?? ''
  return `${get('year')}-${get('month')}-${get('day')}`
}

/** The user's calendar date `days` from today, as YYYY-MM-DD (for date inputs). */
export function addDaysIso(days: number): string {
  const { y, m, d } = isoDateParts(todayIso())
  // Plain calendar arithmetic in UTC, so no zone or DST shift can move the day.
  const date = new Date(Date.UTC(y, m - 1, d + days))
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`
}

const KB = 1024
const MB = KB * 1024

export function formatFileSize(bytes: number): string {
  if (bytes >= MB) return `${(bytes / MB).toFixed(1)} MB`
  return bytes >= KB ? `${Math.round(bytes / KB)} KB` : `${bytes} B`
}
