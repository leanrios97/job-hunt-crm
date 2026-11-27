// Test helpers for the content module: a routed render and a tiny fake of its API.
import { QueryClientProvider } from '@tanstack/react-query'
import { render } from '@testing-library/react'
import type { ReactElement } from 'react'
import { RouterProvider, createMemoryRouter } from 'react-router'
import { afterEach, vi } from 'vitest'
import { Toaster } from '../../shared/feedback/Toaster'
import { jsonResponse } from '../../test/fixtures'
import { createTestQueryClient } from '../../test/render'
import './i18n'

export interface RecordedCall {
  method: string
  url: string
  body: unknown
}

type Handler = unknown | ((call: RecordedCall) => unknown)

/**
 * Stubs `fetch` with canned answers keyed `"METHOD /api/path/"` (the query string is ignored
 * unless the key has one). An unknown request answers 404 so a missing stub fails loudly.
 * A handler may be a function of the call (sync or async); returning a Response sends it as is.
 */
export function mockApi(handlers: Record<string, Handler>) {
  const calls: RecordedCall[] = []
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    const method = (init?.method ?? 'GET').toUpperCase()
    const call: RecordedCall = { method, url: String(url), body: init?.body ? JSON.parse(String(init.body)) : undefined }
    calls.push(call)
    const handler = handlers[`${method} ${call.url}`] ?? handlers[`${method} ${call.url.split('?')[0]}`]
    if (handler === undefined) return jsonResponse({ detail: `No stub for ${method} ${call.url}` }, 404)
    // A handler may also return a promise, to hold the answer until the test releases it.
    const result = await (typeof handler === 'function' ? (handler as (c: RecordedCall) => unknown)(call) : handler)
    if (result instanceof Response) return result
    return result === null ? new Response(null, { status: 204 }) : jsonResponse(result)
  })
  vi.stubGlobal('fetch', fetchMock)
  return { calls, writes: () => calls.filter((c) => c.method !== 'GET'), urls: () => calls.map((c) => c.url) }
}

interface RenderOptions {
  /** Where the element is mounted; its params come from here (default `/x`). */
  path?: string
  /** Initial location (default: `path`). */
  at?: string
  /** Extra routes, e.g. a page the element navigates to. */
  routes?: { path: string; element: ReactElement }[]
}

export function renderContent(element: ReactElement, { path = '/x', at = path, routes = [] }: RenderOptions = {}) {
  const qc = createTestQueryClient()
  const router = createMemoryRouter([{ path, element }, ...routes], { initialEntries: [at] })
  const view = render(
    <QueryClientProvider client={qc}>
      <RouterProvider router={router} />
      <Toaster />
    </QueryClientProvider>,
  )
  return { ...view, router, qc }
}

const stamps = { created_at: '2026-11-01T10:00:00Z', updated_at: '2026-11-01T10:00:00Z' }

export const makeProject = (o: Record<string, unknown> = {}) => ({ id: 1, name: 'Automatizaciones', description: 'Nicho de automatización', ...stamps, ...o })
export const makeAccount = (o: Record<string, unknown> = {}) => ({ id: 1, project: 1, platform: 'instagram', handle: '@demo_user', url: '', ...stamps, ...o })
export const makeTopic = (o: Record<string, unknown> = {}) => ({ id: 1, project: 1, name: 'n8n', description: '', ...stamps, ...o })
export const makePiece = (o: Record<string, unknown> = {}) => ({
  id: 1,
  project: 1,
  topic: null,
  format: 'reel',
  title: 'Reel de n8n',
  description: '',
  language: 'es',
  production_date: null,
  production_done: false,
  ...stamps,
  ...o,
})
export const makeIdea = (o: Record<string, unknown> = {}) => ({
  id: 1,
  project: 1,
  topic: null,
  title: 'Idea de prueba',
  description: '',
  status: 'proposed',
  source: 'manual',
  converted_piece: null,
  ...stamps,
  ...o,
})
export const makeVariant = (o: Record<string, unknown> = {}) => ({
  id: 1,
  piece: 1,
  account: 1,
  caption: '',
  url: '',
  status: 'draft',
  scheduled_at: null,
  published_at: null,
  ...stamps,
  ...o,
})
export const makeSnapshot = (o: Record<string, unknown> = {}) => ({
  id: 1,
  variant: 1,
  date: '2026-11-03',
  views: 100,
  likes: 10,
  comments: 2,
  saves: 3,
  shares: 4,
  clicks: 5,
  ...stamps,
  ...o,
})

// Every test starts without a stubbed fetch left over from the previous one.
afterEach(() => vi.unstubAllGlobals())
