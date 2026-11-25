import { ApiError, fieldErrors, hasFieldErrors } from '../../../shared/api'

/** Why approving or rejecting a proposal failed, as the card reports it. */
export type ResolveError =
  | { kind: 'conflict' }
  /** The row it changes was deleted: the backend rejected the proposal. */
  | { kind: 'targetMissing' }
  | { kind: 'fields'; fields: Record<string, string> }
  | { kind: 'invalid'; detail: string }
  | { kind: 'failed' }

export function resolveError(error: unknown): ResolveError | null {
  if (!error) return null
  if (!(error instanceof ApiError)) return { kind: 'failed' }
  if (error.status === 409) {
    const code = (error.body as { code?: unknown } | null)?.code
    return code === 'target_missing' ? { kind: 'targetMissing' } : { kind: 'conflict' }
  }
  if (error.status === 400) {
    if (hasFieldErrors(error)) return { kind: 'fields', fields: fieldErrors(error) }
    return { kind: 'invalid', detail: fieldErrors(error).detail ?? fieldErrors(error).non_field_errors ?? '' }
  }
  return { kind: 'failed' }
}
