import { DISPLAY_TIME_ZONE } from '../../../shared/lib'

/** An API datetime (UTC) as the value of a `datetime-local` input, in the user's zone. */
export function toDatetimeLocal(value: string | null | undefined): string {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  const parts = new Intl.DateTimeFormat('en-GB', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    timeZone: DISPLAY_TIME_ZONE,
  }).formatToParts(date)
  const get = (type: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === type)?.value ?? ''
  return `${get('year')}-${get('month')}-${get('day')}T${get('hour')}:${get('minute')}`
}

/**
 * A `datetime-local` value as the API payload: a naive datetime, which the backend reads in
 * its own time zone (the user's), or null when empty.
 */
export function fromDatetimeLocal(value: string): string | null {
  return value ? `${value}:00` : null
}
