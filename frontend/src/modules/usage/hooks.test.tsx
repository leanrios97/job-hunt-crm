import { focusManager, QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { jsonResponse } from '../../test/fixtures'
import { createTestQueryClient } from '../../test/render'
import { useAddPrice, useRefreshPrices, useUsageSummary } from './hooks'
import { usageKeys } from './keys'

afterEach(() => vi.unstubAllGlobals())

const SUMMARY_KEY = usageKeys.summary({ period: '7d' })

function setup(body: unknown = {}) {
  const fetch = vi.fn(async (_input: RequestInfo | URL) => jsonResponse(body))
  vi.stubGlobal('fetch', fetch)
  const qc = createTestQueryClient()
  for (const key of [SUMMARY_KEY, usageKeys.prices(), ['unrelated']]) qc.setQueryData(key, {})
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>
  const invalidated = (key: readonly unknown[]) => qc.getQueryState(key)?.isInvalidated
  return { fetch, wrapper, invalidated }
}

describe('usage hooks', () => {
  it('a price refresh recomputes the summaries and the price table only', async () => {
    const { wrapper, invalidated } = setup({ updated: [], unchanged: [], errors: [], source_url: '' })
    const { result } = renderHook(() => useRefreshPrices(), { wrapper })
    await act(() => result.current.mutateAsync())
    await waitFor(() => expect(invalidated(SUMMARY_KEY)).toBe(true))
    expect(invalidated(usageKeys.prices())).toBe(true)
    expect(invalidated(['unrelated'])).toBe(false)
  })

  it('a manual price recomputes the summaries and the price table', async () => {
    const { wrapper, invalidated } = setup({ id: 2 })
    const { result } = renderHook(() => useAddPrice(), { wrapper })
    await act(() =>
      result.current.mutateAsync({
        model: 'claude-sonnet-5-5',
        input_per_mtok: 2,
        output_per_mtok: 10,
        cache_write_5m_per_mtok: 2.5,
        cache_write_1h_per_mtok: 4,
        cache_read_per_mtok: 0.1,
      }),
    )
    await waitFor(() => expect(invalidated(SUMMARY_KEY)).toBe(true))
    expect(invalidated(usageKeys.prices())).toBe(true)
  })

  it('does not ask for a summary while the custom range is incomplete', async () => {
    const { fetch, wrapper } = setup()
    const { result } = renderHook(() => useUsageSummary(null), { wrapper })
    await act(async () => undefined)
    expect(result.current.fetchStatus).toBe('idle')
    expect(fetch).not.toHaveBeenCalled()
  })

  it('asks for the selected period', async () => {
    const { fetch, wrapper } = setup({ totals: {} })
    renderHook(() => useUsageSummary({ period: '30d' }), { wrapper })
    await waitFor(() => expect(fetch).toHaveBeenCalled())
    expect(String(fetch.mock.calls[0][0])).toContain('/usage/summary/?period=30d')
  })

  it('refetches the summary when the window regains focus, even while it is fresh', async () => {
    const { fetch, wrapper } = setup({ totals: {} })
    renderHook(() => useUsageSummary({ period: 'today' }), { wrapper })
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(1))
    try {
      act(() => focusManager.setFocused(false))
      act(() => focusManager.setFocused(true))
      await waitFor(() => expect(fetch).toHaveBeenCalledTimes(2))
    } finally {
      focusManager.setFocused(undefined)
    }
  })
})
