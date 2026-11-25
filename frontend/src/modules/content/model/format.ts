import { formatDateTime } from '../../../shared/lib'

const EMPTY = '—'

const numbers = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 1 })

/** A counter or an average for display (module texts are Spanish, so the number format is es-AR). */
export function formatCount(value: number | null | undefined): string {
  return value === null || value === undefined ? EMPTY : numbers.format(value)
}

/** The calendar day (dd/mm/yyyy) of an API datetime, in the user's zone rather than UTC's. */
export function formatLocalDay(value: string | null | undefined): string {
  return formatDateTime(value).slice(0, 10)
}

const dollars = new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 2 })

/** A USD amount for display (the AI budget). */
export function formatUsd(value: number): string {
  return dollars.format(value)
}
