import i18n from '../i18n'

export class ApiError extends Error {
  readonly status: number
  readonly body: unknown
  /** A write whose response was lost: the server may have applied it, so check before retrying. */
  readonly outcomeUnknown: boolean

  /** `status` is 0 when the server could not be reached; `message` overrides the derived one. */
  constructor(status: number, body: unknown, message?: string, { outcomeUnknown = false } = {}) {
    super(message ?? ApiError.describe(status, body))
    this.status = status
    this.body = body
    this.outcomeUnknown = outcomeUnknown
  }

  /** Turns DRF validation payloads (`{field: ["msg"]}`) into a readable message. */
  static describe(status: number, body: unknown): string {
    if (body && typeof body === 'object') {
      const parts = Object.entries(body as Record<string, unknown>).map(([field, msg]) => {
        const text = Array.isArray(msg) ? msg.join(' ') : String(msg)
        return field === 'detail' || field === 'non_field_errors' ? text : `${field}: ${text}`
      })
      if (parts.length) return parts.join(' · ')
    }
    return i18n.t('errors.requestFailed', { status })
  }
}

const BASE = '/api'

export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  // A FormData body gets its Content-Type from the browser, with the multipart boundary.
  const contentType: HeadersInit = init.body instanceof FormData ? {} : { 'Content-Type': 'application/json' }
  let res: Response
  try {
    res = await fetch(`${BASE}${path}`, {
      ...init,
      headers: { ...contentType, Accept: 'application/json', ...init.headers },
    })
  } catch (error) {
    throw transportError(error, init.signal)
  }
  if (res.status === 204) return undefined as T
  let text: string
  try {
    text = await res.text()
  } catch (error) {
    // The connection can also drop (or the caller abort) while the body streams in. A write
    // got a status line by then: the server may have saved it, so say so instead of
    // inviting a blind retry that could apply it twice.
    const failure = transportError(error, init.signal)
    if (failure instanceof ApiError && isWrite(init.method)) {
      throw new ApiError(0, null, i18n.t('errors.outcomeUnknown'), { outcomeUnknown: true })
    }
    throw failure
  }
  const body = parseJson(text)
  if (!res.ok) {
    // Proxy error pages (502/504 HTML) are not DRF payloads: keep the status, use a generic message.
    throw new ApiError(res.status, body === INVALID ? null : body)
  }
  if (body === INVALID) throw new ApiError(res.status, null, i18n.t('errors.invalidResponse'))
  return body as T
}

/**
 * What a failed transfer rejects with. A cancelled request is not a failure to report, so
 * the abort is rethrown as is: fetch rejects with the signal's reason, which is a
 * DOMException only when the caller did not pass one. Anything else means no complete
 * response arrived (offline, DNS, refused, dropped): the localized network error.
 */
function transportError(error: unknown, signal: AbortSignal | null | undefined): unknown {
  if (signal?.aborted || (error instanceof DOMException && error.name === 'AbortError')) return error
  return new ApiError(0, null, i18n.t('errors.network'))
}

const isWrite = (method: string | undefined) => !!method && !['GET', 'HEAD', 'OPTIONS'].includes(method.toUpperCase())

const INVALID = Symbol('invalid JSON')

function parseJson(text: string): unknown {
  if (!text) return null
  try {
    return JSON.parse(text)
  } catch {
    return INVALID
  }
}

export const http = {
  get: <T>(path: string) => api<T>(path),
  post: <T>(path: string, data: unknown) => api<T>(path, { method: 'POST', body: JSON.stringify(data) }),
  put: <T>(path: string, data: unknown) => api<T>(path, { method: 'PUT', body: JSON.stringify(data) }),
  patch: <T>(path: string, data: unknown) =>
    api<T>(path, { method: 'PATCH', body: JSON.stringify(data) }),
  upload: <T>(path: string, data: FormData) => api<T>(path, { method: 'POST', body: data }),
  delete: (path: string) => api<void>(path, { method: 'DELETE' }),
}
