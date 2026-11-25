import { QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { jsonResponse } from '../../test/fixtures'
import { createTestQueryClient } from '../../test/render'
// Registers what the usage and applications reads derive from, as the app does.
import '../usage'
import '../applications'
import { useAnalyzeOpportunity, useApplyOpportunity, useOpportunityStatus, useOpportunitySummary, useRunSearch } from './hooks'
import { opportunitiesApi } from './api'
import { opportunityKeys } from './keys'

afterEach(() => vi.unstubAllGlobals())

const LIST = opportunityKeys.list({ status: 'new' })
const USAGE = ['usage', 'summary', { period: '7d' }]
const APPLICATIONS = ['applications', 'list', {}]

function setup(response: Response | (() => Response) = jsonResponse({ id: 1 })) {
  const fetch = vi.fn(async () => (typeof response === 'function' ? response() : response))
  vi.stubGlobal('fetch', fetch)
  const qc = createTestQueryClient()
  for (const key of [LIST, opportunityKeys.summary(), USAGE, APPLICATIONS, ['unrelated']]) qc.setQueryData(key, {})
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>
  const invalidated = (key: readonly unknown[]) => qc.getQueryState(key)?.isInvalidated
  return { fetch, wrapper, invalidated }
}

describe('opportunity hooks', () => {
  it('a status change refreshes the inbox and its counts only', async () => {
    const { fetch, wrapper, invalidated } = setup()
    const { result } = renderHook(() => useOpportunityStatus('dismiss'), { wrapper })
    await act(() => result.current.mutateAsync({ id: 4, category: 'english', note: 'Inglés C2' }))
    expect(fetch).toHaveBeenCalledWith(
      '/api/opportunities/4/dismiss/',
      expect.objectContaining({ method: 'POST', body: '{"category":"english","note":"Inglés C2"}' }),
    )
    await waitFor(() => expect(invalidated(LIST)).toBe(true))
    expect(invalidated(opportunityKeys.summary())).toBe(true)
    expect(invalidated(APPLICATIONS)).toBe(false)
    expect(invalidated(['unrelated'])).toBe(false)
  })

  it('applying also refreshes the applications', async () => {
    const { wrapper, invalidated } = setup()
    const { result } = renderHook(() => useApplyOpportunity(), { wrapper })
    await act(() => result.current.mutateAsync(4))
    await waitFor(() => expect(invalidated(APPLICATIONS)).toBe(true))
    expect(invalidated(LIST)).toBe(true)
  })

  it('an analysis refreshes the usage report, even when it fails', async () => {
    const { wrapper, invalidated } = setup(() => jsonResponse({ code: 'refused', detail: 'no' }, 502))
    const { result } = renderHook(() => useAnalyzeOpportunity(), { wrapper })
    await act(() => result.current.mutateAsync(4).catch(() => undefined))
    await waitFor(() => expect(invalidated(USAGE)).toBe(true))
    expect(invalidated(LIST)).toBe(true)
  })

  it('a search run refreshes the inbox', async () => {
    const { fetch, wrapper, invalidated } = setup(jsonResponse({ id: 1, ok: true, new_count: 3 }))
    const { result } = renderHook(() => useRunSearch(), { wrapper })
    await act(() => result.current.mutateAsync())
    expect(fetch).toHaveBeenCalledWith('/api/opportunities/run/', expect.objectContaining({ method: 'POST' }))
    await waitFor(() => expect(invalidated(opportunityKeys.summary())).toBe(true))
  })

  it('a search run sends the selected sources only when it names some, and refreshes the filtered reads too', async () => {
    const { fetch, wrapper, invalidated } = setup(() => jsonResponse({ id: 1, ok: true, new_count: 3, sources: [] }))
    const { result } = renderHook(() => useRunSearch(), { wrapper })
    await act(() => result.current.mutateAsync(['linkedin', 'linkedin_post']))
    expect(fetch).toHaveBeenLastCalledWith('/api/opportunities/run/', expect.objectContaining({ body: '{"sources":["linkedin","linkedin_post"]}' }))
    await act(() => result.current.mutateAsync(undefined))
    expect(fetch).toHaveBeenLastCalledWith('/api/opportunities/run/', expect.objectContaining({ body: '{}' }))
    expect(invalidated(LIST)).toBe(true)
  })

  it('the summary keys include the source filter, and the request carries it', async () => {
    expect(opportunityKeys.summary()).toEqual(['opportunities', 'summary'])
    expect(opportunityKeys.summary({ source: 'linkedin' })).toEqual(['opportunities', 'summary', { source: 'linkedin' }])
    expect(opportunityKeys.list({ status: 'new', kind: 'post', source: 'linkedin_post' })).not.toEqual(opportunityKeys.list({ status: 'new' }))
    const { fetch, wrapper } = setup(() => jsonResponse({ counts: {} }))
    const { result } = renderHook(() => useOpportunitySummary({ source: 'linkedin,linkedin_post' }), { wrapper })
    await waitFor(() => expect(result.current.isSuccess).toBe(true))
    expect(fetch).toHaveBeenCalledWith('/api/opportunities/summary/?source=linkedin%2Clinkedin_post', expect.anything())
    await opportunitiesApi.summary()
    expect(fetch).toHaveBeenCalledWith('/api/opportunities/summary/', expect.anything())
  })
})
