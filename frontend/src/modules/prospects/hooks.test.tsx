import { QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { dependsOn } from '../../shared/api'
import { jsonResponse } from '../../test/fixtures'
import { createTestQueryClient } from '../../test/render'
import { useAddProspectEvent, useConvertProspect, useDeleteProspect, useProspectTransition, useSaveProspect } from './hooks'
import { prospectEventsKey, prospectKeys } from './keys'

// Probe consumers: the producer contract is "refresh my reads and invalidateFor('prospects:any')".
dependsOn('prospects:any', [['probe-prospects']])
dependsOn('applications:any', [['probe-applications']])

afterEach(() => vi.unstubAllGlobals())

function setup() {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (_url: string, init?: RequestInit) => (init?.method === 'DELETE' ? new Response(null, { status: 204 }) : jsonResponse({ id: 5 }))),
  )
  const qc = createTestQueryClient()
  const keys = [prospectKeys.list({}), prospectKeys.detail(5), prospectKeys.detail(6), prospectEventsKey(5), ['probe-prospects'], ['probe-applications'], ['unrelated']]
  for (const key of keys) qc.setQueryData(key, {})
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>
  const invalidated = (key: readonly unknown[]) => qc.getQueryState(key)?.isInvalidated
  return { qc, wrapper, invalidated }
}

describe('prospect writes', () => {
  it('refresh the module reads and publish only the prospects source, never every query', async () => {
    const { wrapper, invalidated } = setup()
    const { result } = renderHook(() => useSaveProspect(), { wrapper })
    await act(() => result.current.mutateAsync({ id: 5, data: { notes: 'x' } }))
    expect(invalidated(prospectKeys.list({}))).toBe(true)
    expect(invalidated(prospectKeys.detail(5))).toBe(true)
    expect(invalidated(['probe-prospects'])).toBe(true)
    expect(invalidated(['probe-applications'])).toBe(false)
    expect(invalidated(['unrelated'])).toBe(false)
  })

  it("skip the deleted prospect's own queries, its timeline included", async () => {
    const { wrapper, invalidated } = setup()
    const { result } = renderHook(() => useDeleteProspect(), { wrapper })
    await act(() => result.current.mutateAsync(5))
    expect(invalidated(prospectKeys.detail(5))).toBe(false)
    expect(invalidated(prospectEventsKey(5))).toBe(false)
    expect(invalidated(prospectKeys.detail(6))).toBe(true)
    expect(invalidated(['probe-prospects'])).toBe(true)
  })

  it('publish transitions and timeline notes (the bell and the metrics depend on them)', async () => {
    const { wrapper, invalidated, qc } = setup()
    const transition = renderHook(() => useProspectTransition(5), { wrapper }).result
    await act(() => transition.current.mutateAsync({ path: 'mark-sent', data: { date: '2026-11-03' } }))
    expect(invalidated(prospectEventsKey(5))).toBe(true)
    expect(invalidated(['probe-prospects'])).toBe(true)

    for (const key of [prospectEventsKey(5), ['probe-prospects']]) qc.setQueryData(key, {})
    const note = renderHook(() => useAddProspectEvent(5), { wrapper }).result
    await act(() => note.current.mutateAsync({ date: '2026-11-03', event_type: 'note', description: 'x' }))
    expect(invalidated(prospectEventsKey(5))).toBe(true)
    expect(invalidated(['probe-prospects'])).toBe(true)
  })

  it('publish both sources on a conversion: the prospect closes and an application appears', async () => {
    const { wrapper, invalidated } = setup()
    const { result } = renderHook(() => useConvertProspect(5), { wrapper })
    await act(() => result.current.mutateAsync('Backend developer'))
    expect(invalidated(['probe-prospects'])).toBe(true)
    expect(invalidated(['probe-applications'])).toBe(true)
    expect(invalidated(['unrelated'])).toBe(false)
  })
})
