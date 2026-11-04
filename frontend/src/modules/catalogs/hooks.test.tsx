import { QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { jsonResponse } from '../../test/fixtures'
import { createTestQueryClient } from '../../test/render'
import { catalogKeys, useUpdateCatalogItem } from './hooks'

afterEach(() => vi.unstubAllGlobals())

function setup(kind: 'statuses' | 'sources') {
  vi.stubGlobal('fetch', vi.fn(async () => jsonResponse({ id: 1 })))
  const qc = createTestQueryClient()
  for (const key of [catalogKeys.list(kind), ['choices'], ['applications', 'list', {}], ['dashboard'], ['companies', 'list', {}], ['metrics', 'x']]) {
    qc.setQueryData(key, {})
  }
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>
  const { result } = renderHook(() => useUpdateCatalogItem(kind), { wrapper })
  const invalidated = (key: readonly unknown[]) => qc.getQueryState(key)?.isInvalidated
  return { result, invalidated }
}

describe('catalog mutations', () => {
  it('invalidate only what a status change shows up in', async () => {
    const { result, invalidated } = setup('statuses')
    await act(() => result.current.mutateAsync({ id: 1, data: { label: 'x' } }))
    await waitFor(() => expect(invalidated(catalogKeys.list('statuses'))).toBe(true))
    expect(invalidated(['choices'])).toBe(true)
    expect(invalidated(['applications', 'list', {}])).toBe(true)
    expect(invalidated(['dashboard'])).toBe(true)
    expect(invalidated(['companies', 'list', {}])).toBe(false)
  })

  it('leave applications alone for a source change', async () => {
    const { result, invalidated } = setup('sources')
    await act(() => result.current.mutateAsync({ id: 1, data: { label: 'x' } }))
    await waitFor(() => expect(invalidated(['choices'])).toBe(true))
    expect(invalidated(['metrics', 'x'])).toBe(true)
    expect(invalidated(['applications', 'list', {}])).toBe(false)
    expect(invalidated(['companies', 'list', {}])).toBe(false)
  })
})
