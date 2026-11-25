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

// For error responses without a JSON code (e.g. from a proxy).
const CODE_BY_STATUS: Record<number, ErrorCode> = {
  400: 'too_long',
  403: 'forbidden',
  409: 'busy',
  415: 'forbidden',
  429: 'rate_limited',
  503: 'not_configured',
}

/** The code of a failed (non-streaming) response: the body's own code wins. */
export async function errorCodeForResponse(response: Response): Promise<ErrorCode> {
  try {
    const body = (await response.json()) as { code?: unknown }
    if (isErrorCode(body.code)) return body.code
  } catch {
    // Not JSON: fall back to the status.
  }
  return CODE_BY_STATUS[response.status] ?? 'api_error'
}
