import i18n from '../i18n'

export class ApiError extends Error {
  readonly status: number
  readonly body: unknown

  constructor(status: number, body: unknown) {
    super(ApiError.describe(status, body))
    this.status = status
    this.body = body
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

/** Per-field messages from a DRF validation error, for rendering next to each control. */
export function fieldErrors(error: unknown): Record<string, string> {
  if (!(error instanceof ApiError) || !error.body || typeof error.body !== 'object') return {}
  return Object.fromEntries(
    Object.entries(error.body as Record<string, unknown>).map(([k, v]) => [k, Array.isArray(v) ? v.join(' ') : String(v)]),
  )
}

const BASE = '/api'

export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  // A FormData body gets its Content-Type from the browser, with the multipart boundary.
  const contentType: HeadersInit = init.body instanceof FormData ? {} : { 'Content-Type': 'application/json' }
  const res = await fetch(`${BASE}${path}`, {
    ...init,
    headers: { ...contentType, Accept: 'application/json', ...init.headers },
  })
  if (res.status === 204) return undefined as T
  const text = await res.text()
  const body: unknown = text ? JSON.parse(text) : null
  if (!res.ok) throw new ApiError(res.status, body)
  return body as T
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
