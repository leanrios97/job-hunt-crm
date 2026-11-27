/**
 * Assistant error codes. Mirrors backend/assistant/errors.py plus the client-side
 * `network`; every code has an `assistant.errors.<code>` translation (tested).
 */
export const ERROR_CODES = [
  'not_configured',
  'invalid_request',
  'too_long',
  'forbidden',
  'busy',
  'rate_limited',
  'thread_too_long',
  'auth',
  'overloaded',
  'unavailable',
  'api_error',
  'refusal',
  'max_tokens',
  'truncated',
  'empty_reply',
  'timeout',
  'internal',
  'attachment_invalid',
  'attachments_too_large',
  'attachment_unavailable',
  'attachment_unreadable',
  'attachment_rejected',
  'daily_cap',
  'network',
] as const

export type ErrorCode = (typeof ERROR_CODES)[number]

export function isErrorCode(value: unknown): value is ErrorCode {
  return typeof value === 'string' && (ERROR_CODES as readonly string[]).includes(value)
}

// For error responses without a JSON code (e.g. from a proxy). `not_configured` only ever
// comes from the body: a bare 503 is a service that is down.
const CODE_BY_STATUS: Record<number, ErrorCode> = {
  400: 'too_long',
  403: 'forbidden',
  409: 'busy',
  415: 'forbidden',
  429: 'rate_limited',
  500: 'internal',
  502: 'api_error',
  503: 'unavailable',
  504: 'timeout',
}

export interface ResponseFailure {
  code: ErrorCode
  /**
   * Set when the backend ran the turn before it failed (e.g. the model service was down):
   * the turn was saved, and `true` means it also wrote data. Unset when it never started.
   */
  mutated?: boolean
}

/** What a failed (non-streaming) response says: the body's own code wins over the status. */
export async function failureForResponse(response: Response): Promise<ResponseFailure> {
  let body: { code?: unknown; mutated?: unknown } = {}
  try {
    body = (await response.json()) as typeof body
  } catch {
    // Not JSON: fall back to the status.
  }
  const code = isErrorCode(body?.code) ? body.code : (CODE_BY_STATUS[response.status] ?? 'api_error')
  return typeof body?.mutated === 'boolean' ? { code, mutated: body.mutated } : { code }
}

/** The code of a failed (non-streaming) response: the body's own code wins. */
export async function errorCodeForResponse(response: Response): Promise<ErrorCode> {
  return (await failureForResponse(response)).code
}
