import { QueryClientProvider } from '@tanstack/react-query'
import { act, render, renderHook, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { dependsOn } from '../../shared/api'
import { Toaster } from '../../shared/feedback/Toaster'
import { toastStore } from '../../shared/feedback/toastStore'
import { jsonResponse, makeApplication, paginated } from '../../test/fixtures'
import { createTestQueryClient } from '../../test/render'
import { useAddEvent, useDeleteApplication, useMoveApplication, useSaveApplication } from './hooks'
import { applicationKeys, attachmentKeys, eventKeys } from './keys'

// A probe consumer: the producer contract is "refresh my reads and invalidateFor('applications:any')".
dependsOn('applications:any', [['probe-applications']])

function Mover() {
  // The board's options: it reports failures itself but keeps the success toast.
  const move = useMoveApplication({ silentError: true })
  return (
    <button type="button" onClick={() => move.mutate({ id: 1, status: 'interview', title: 'Dev' })}>
      move
    </button>
  )
}

function renderMover() {
  render(
    <QueryClientProvider client={createTestQueryClient()}>
      <Mover />
      <Toaster />
    </QueryClientProvider>,
  )
  return userEvent.setup()
}

afterEach(() => {
  act(() => toastStore.clear())
  vi.unstubAllGlobals()
})

describe('useMoveApplication', () => {
  it('keeps the success toast when the caller adds its own meta', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse({ id: 1, status: 'interview' })))
    const user = renderMover()
    await user.click(screen.getByRole('button', { name: 'move' }))
    expect(await screen.findByText('Status updated.')).toBeInTheDocument()
  })

  it('stays silent on failure when the caller reports errors itself', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse({ detail: 'Nope' }, 400)))
    const user = renderMover()
    await user.click(screen.getByRole('button', { name: 'move' }))
    await vi.waitFor(() => expect(vi.mocked(fetch)).toHaveBeenCalled())
    await act(async () => {})
    expect(screen.queryByText('Nope')).not.toBeInTheDocument()
  })
})

function setupCache(fetchBody: unknown = { id: 1 }) {
  vi.stubGlobal('fetch', vi.fn(async (_url: string, init?: RequestInit) => (init?.method === 'DELETE' ? new Response(null, { status: 204 }) : jsonResponse(fetchBody))))
  const qc = createTestQueryClient()
  const keys = [
    applicationKeys.list({}),
    applicationKeys.detail(1),
    applicationKeys.detail(2),
    eventKeys.list({ application: 1 }),
    attachmentKeys.list({ application: 1 }),
    attachmentKeys.list({ application: 2 }),
    ['probe-applications'],
    ['unrelated'],
  ]
  for (const key of keys) qc.setQueryData(key, {})
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>
  const invalidated = (key: readonly unknown[]) => qc.getQueryState(key)?.isInvalidated
  return { qc, wrapper, invalidated }
}

describe('application writes', () => {
  it('refresh the module reads and publish only the applications source', async () => {
    const { wrapper, invalidated } = setupCache()
    const { result } = renderHook(() => useSaveApplication(), { wrapper })
    await act(() => result.current.mutateAsync({ id: 1, data: { notes: 'x' } }))
    expect(invalidated(applicationKeys.list({}))).toBe(true)
    expect(invalidated(applicationKeys.detail(1))).toBe(true)
    expect(invalidated(eventKeys.list({ application: 1 }))).toBe(true)
    expect(invalidated(['probe-applications'])).toBe(true)
    expect(invalidated(['unrelated'])).toBe(false)
  })

  it('leave the files alone on a save: no application payload carries attachment fields', async () => {
    const { wrapper, invalidated } = setupCache()
    const { result } = renderHook(() => useSaveApplication(), { wrapper })
    await act(() => result.current.mutateAsync({ id: 1, data: { notes: 'x' } }))
    expect(invalidated(attachmentKeys.list({ application: 1 }))).toBe(false)
  })

  it('skip the deleted application own queries, which would only 404', async () => {
    const { wrapper, invalidated } = setupCache()
    const { result } = renderHook(() => useDeleteApplication(), { wrapper })
    await act(() => result.current.mutateAsync(1))
    expect(invalidated(applicationKeys.detail(1))).toBe(false)
    expect(invalidated(applicationKeys.detail(2))).toBe(true)
    expect(invalidated(['probe-applications'])).toBe(true)
  })

  it("refresh the deleted application's file list, which the backend emptied, and no other", async () => {
    const { wrapper, invalidated } = setupCache()
    const { result } = renderHook(() => useDeleteApplication(), { wrapper })
    await act(() => result.current.mutateAsync(1))
    expect(invalidated(attachmentKeys.list({ application: 1 }))).toBe(true)
    expect(invalidated(attachmentKeys.list({ application: 2 }))).toBe(false)
  })

  it('publish timeline writes too: they change contact dates and the reminders', async () => {
    const { wrapper, invalidated } = setupCache()
    const { result } = renderHook(() => useAddEvent(), { wrapper })
    await act(() => result.current.mutateAsync({ application: 1, date: '2026-11-03', event_type: 'note', contact: null, description: '' }))
    expect(invalidated(applicationKeys.detail(1))).toBe(true)
    expect(invalidated(['probe-applications'])).toBe(true)
  })

  it('move a card in every cached list at once and put it back on failure', async () => {
    let fail: (response: Response) => void = () => undefined
    vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>((resolve) => (fail = resolve))))
    const qc = createTestQueryClient()
    const key = applicationKeys.list({ page: 1 })
    qc.setQueryData(key, paginated([makeApplication({ id: 1, status: 'applied' })]))
    const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>
    const { result } = renderHook(() => useMoveApplication({ silentError: true }), { wrapper })
    const statusInCache = () => qc.getQueryData<{ results: { status: string }[] }>(key)?.results[0].status

    act(() => result.current.mutate({ id: 1, status: 'offer', title: 'Dev' }))
    await vi.waitFor(() => expect(statusInCache()).toBe('offer'))
    await act(async () => fail(jsonResponse({ detail: 'Nope' }, 400)))
    await vi.waitFor(() => expect(statusInCache()).toBe('applied'))
  })

  it('put back only the failed card when two moves overlap, and refresh once the last one settles', async () => {
    const pending = new Map<string, (response: Response) => void>()
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string) => new Promise<Response>((resolve) => pending.set(String(url), resolve))),
    )
    const qc = createTestQueryClient()
    const key = applicationKeys.list({ page: 1 })
    qc.setQueryData(key, paginated([makeApplication({ id: 1, status: 'applied' }), makeApplication({ id: 2, status: 'applied' })]))
    qc.setQueryData(['probe-applications'], {})
    const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>
    const { result } = renderHook(() => [useMoveApplication({ silentError: true }), useMoveApplication({ silentError: true })] as const, { wrapper })
    const statuses = () => qc.getQueryData<{ results: { status: string }[] }>(key)?.results.map((a) => a.status)
    const refreshed = () => qc.getQueryState(['probe-applications'])?.isInvalidated

    act(() => result.current[0].mutate({ id: 1, status: 'offer', title: 'A' }))
    act(() => result.current[1].mutate({ id: 2, status: 'interviewing', title: 'B' }))
    await vi.waitFor(() => expect(pending.size).toBe(2))
    expect(statuses()).toEqual(['offer', 'interviewing'])

    await act(async () => pending.get('/api/applications/1/')?.(jsonResponse({ detail: 'Nope' }, 400)))
    await vi.waitFor(() => expect(statuses()).toEqual(['applied', 'interviewing']))
    expect(refreshed()).toBe(false)

    await act(async () => pending.get('/api/applications/2/')?.(jsonResponse({ id: 2, status: 'interviewing' })))
    await vi.waitFor(() => expect(refreshed()).toBe(true))
  })
})
