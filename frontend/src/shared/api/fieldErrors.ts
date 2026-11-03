import { ApiError } from './client'

/** Keys DRF uses for errors that do not belong to a single field. */
const GENERAL_KEYS = new Set(['detail', 'non_field_errors'])

/** Per-field messages from a DRF validation error, for rendering next to each control. */
export function fieldErrors(error: unknown): Record<string, string> {
  if (!(error instanceof ApiError) || !error.body || typeof error.body !== 'object') return {}
  return Object.fromEntries(
    Object.entries(error.body as Record<string, unknown>).map(([k, v]) => [k, Array.isArray(v) ? v.join(' ') : String(v)]),
  )
}

/** True when the error is a validation error tied to at least one form field (not a general one). */
export function hasFieldErrors(error: unknown): boolean {
  return Object.keys(fieldErrors(error)).some((key) => !GENERAL_KEYS.has(key))
}
