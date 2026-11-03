import { afterEach, describe, expect, it, vi } from 'vitest'
import { jsonResponse } from '../../test/fixtures'
import { http } from './client'

afterEach(() => vi.unstubAllGlobals())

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
