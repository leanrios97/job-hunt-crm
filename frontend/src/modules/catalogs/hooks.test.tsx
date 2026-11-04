import { QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { dependsOn } from '../../shared/api'
import { jsonResponse } from '../../test/fixtures'
import { createTestQueryClient } from '../../test/render'
import { useUpdateCatalogItem } from './hooks'
import { catalogKeys } from './keys'

afterEach(() => vi.unstubAllGlobals())

// Probe consumers: the producer contract is "refresh my own list and invalidateFor(source)".
dependsOn('catalogs:statuses', [['probe-statuses']])
dependsOn('catalogs:sources', [['probe-sources']])

function setup(kind: 'statuses' | 'sources', status = 200) {
  vi.stubGlobal('fetch', vi.fn(async () => jsonResponse(status === 200 ? { id: 1 } : { detail: 'Conflict' }, status)))
  const qc = createTestQueryClient()
  for (const key of [catalogKeys.list(kind), ['probe-statuses'], ['probe-sources'], ['unrelated']]) qc.setQueryData(key, {})
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>
  const { result } = renderHook(() => useUpdateCatalogItem(kind), { wrapper })
  const invalidated = (key: readonly unknown[]) => qc.getQueryState(key)?.isInvalidated
  return { result, invalidated }
}

describe('catalog mutations', () => {
  it('refresh their own list and publish only their own source', async () => {
    const { result, invalidated } = setup('statuses')
    await act(() => result.current.mutateAsync({ id: 1, data: { label: 'x' } }))
    await waitFor(() => expect(invalidated(catalogKeys.list('statuses'))).toBe(true))
    expect(invalidated(['probe-statuses'])).toBe(true)
    expect(invalidated(['probe-sources'])).toBe(false)
    expect(invalidated(['unrelated'])).toBe(false)
  })

  it('publish the source of the catalog that changed', async () => {
    const { result, invalidated } = setup('sources')
    await act(() => result.current.mutateAsync({ id: 1, data: { label: 'x' } }))
    await waitFor(() => expect(invalidated(['probe-sources'])).toBe(true))
    expect(invalidated(['probe-statuses'])).toBe(false)
  })

  it('publish even when the change fails, since the list on screen is out of date', async () => {
    const { result, invalidated } = setup('statuses', 409)
    await act(() => result.current.mutateAsync({ id: 1, data: { label: 'x' } }).catch(() => undefined))
    await waitFor(() => expect(invalidated(['probe-statuses'])).toBe(true))
  })
})
