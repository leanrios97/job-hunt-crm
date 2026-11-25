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

/**
 * The error only when it is a field validation error, for a form's inline summary; general
 * errors (network, 5xx, `detail`) are reported by the mutation toast instead.
 */
export function validationError(error: unknown): unknown {
  return hasFieldErrors(error) ? error : null
}

/**
 * The validation error when some of its field errors have no control on the form (so
 * they would otherwise be invisible), for the form's inline summary; null otherwise.
 */
export function unmappedErrors(error: unknown, knownKeys: readonly string[]): unknown {
  if (!hasFieldErrors(error)) return null
  return Object.keys(fieldErrors(error)).some((key) => !GENERAL_KEYS.has(key) && !knownKeys.includes(key)) ? error : null
}
