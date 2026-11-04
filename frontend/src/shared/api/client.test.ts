import { afterEach, describe, expect, it, vi } from 'vitest'
import { jsonResponse } from '../../test/fixtures'
import { ApiError, api, http } from './client'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('http.upload', () => {
  it('lets the browser set the multipart Content-Type and its boundary', async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ id: 1 }, 201))
    vi.stubGlobal('fetch', fetchMock)
    const form = new FormData()
    form.append('file', new File(['x'], 'a.pdf'))

    await expect(http.upload('/attachments/', form)).resolves.toEqual({ id: 1 })

    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe('/api/attachments/')
    expect(init.method).toBe('POST')
    expect(init.body).toBe(form)
    expect(init.headers).toEqual({ Accept: 'application/json' })
  })

  it('keeps sending JSON everywhere else', async () => {
    const fetchMock = vi.fn(async () => jsonResponse({}))
    vi.stubGlobal('fetch', fetchMock)
    await http.post('/things/', { a: 1 })
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
    expect(init.headers).toEqual({ 'Content-Type': 'application/json', Accept: 'application/json' })
  })
})

describe('api error mapping', () => {
  it('turns a network failure into a localized ApiError', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new TypeError('Failed to fetch'))))
    const error = await http.get('/things/').catch((e: unknown) => e)
    expect(error).toBeInstanceOf(ApiError)
    expect(error).toMatchObject({ status: 0, message: 'Could not reach the server. Check your connection and try again.' })
  })

  it('lets an aborted request reject as an abort, not a network error', async () => {
    const abort = new DOMException('The operation was aborted.', 'AbortError')
    vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(abort)))
    await expect(http.get('/things/')).rejects.toBe(abort)
  })

  it('rejects with the signal reason when the caller aborts with a non-DOMException', async () => {
    const controller = new AbortController()
    const reason = new Error('navigated away')
    controller.abort(reason)
    vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(reason)))
    await expect(api('/things/', { signal: controller.signal })).rejects.toBe(reason)
  })

  it('maps a connection dropped while reading the body to the localized network error', async () => {
    const res = new Response('{"a":1}', { status: 200 })
    vi.spyOn(res, 'text').mockRejectedValue(new TypeError('network error'))
    vi.stubGlobal('fetch', vi.fn(async () => res))
    await expect(http.get('/things/')).rejects.toMatchObject({ status: 0, message: 'Could not reach the server. Check your connection and try again.' })
  })

  it('warns that a write may have been saved when its response body is lost', async () => {
    const res = new Response('{"id":1}', { status: 201 })
    vi.spyOn(res, 'text').mockRejectedValue(new TypeError('network error'))
    vi.stubGlobal('fetch', vi.fn(async () => res))
    const error = await http.post('/things/', {}).catch((e: unknown) => e)
    expect(error).toBeInstanceOf(ApiError)
    expect(error).toMatchObject({
      status: 0,
      outcomeUnknown: true,
      message: 'The connection dropped before the server answered. It may have saved the change: check before retrying.',
    })
  })

  it('lets an abort while reading the body reject as an abort', async () => {
    const controller = new AbortController()
    const abort = new DOMException('The operation was aborted.', 'AbortError')
    const res = new Response('{}', { status: 200 })
    vi.spyOn(res, 'text').mockImplementation(async () => {
      controller.abort(abort)
      throw abort
    })
    vi.stubGlobal('fetch', vi.fn(async () => res))
    await expect(api('/things/', { signal: controller.signal })).rejects.toBe(abort)
  })

  it('maps a non-JSON error page (e.g. a 502 from the proxy) to a localized ApiError', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('<html><body>Bad Gateway</body></html>', { status: 502, headers: { 'Content-Type': 'text/html' } })))
    const error = await http.get('/things/').catch((e: unknown) => e)
    expect(error).toBeInstanceOf(ApiError)
    expect(error).toMatchObject({ status: 502, body: null, message: 'The server could not complete the request (error 502). Try again in a moment.' })
  })

  it('uses the same message for an empty error body', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status: 500 })))
    await expect(http.get('/things/')).rejects.toMatchObject({ status: 500, message: expect.stringContaining('error 500') })
  })

  it('reports a successful response that is not JSON as an invalid response', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('<!doctype html>', { status: 200 })))
    await expect(http.get('/things/')).rejects.toMatchObject({ status: 200, message: 'The server sent an unexpected response. Reload the page and try again.' })
  })

  it('keeps describing DRF validation errors', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse({ name: ['Required.'] }, 400)))
    await expect(http.post('/things/', {})).rejects.toMatchObject({ status: 400, message: 'name: Required.' })
  })

  it('translates the messages to Spanish', async () => {
    const { default: i18n } = await import('../i18n')
    await i18n.changeLanguage('es')
    vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new TypeError('Failed to fetch'))))
    await expect(http.get('/things/')).rejects.toMatchObject({ message: 'No se pudo conectar con el servidor. Revisa tu conexión e inténtalo de nuevo.' })
  })
})
