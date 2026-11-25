import { QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { dependsOn } from '../../shared/api'
import { jsonResponse, paginated } from '../../test/fixtures'
import { createTestQueryClient } from '../../test/render'
import { content, useConvertIdea, useCreatePublication, usePublished, useRoadmap } from './hooks'
import { ROOTS, publishedKey, roadmapKey, topicSummaryKey } from './keys'

// A consumer outside the module: the contract is that content writes reach it via 'content:any'.
dependsOn('content:any', [['probe-content']])

afterEach(() => vi.unstubAllGlobals())

function setup(respond: (url: string, init?: RequestInit) => Response = () => jsonResponse({ id: 5 })) {
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => (init?.method === 'DELETE' ? new Response(null, { status: 204 }) : respond(url, init)))
  vi.stubGlobal('fetch', fetchMock)
  const qc = createTestQueryClient()
  const keys: (readonly unknown[])[] = [
    content.pieces.keys.list({}),
    content.pieces.keys.detail(5),
    content.projects.keys.detail(5),
    content.projects.keys.detail(6),
    publishedKey(5),
    topicSummaryKey(5),
    roadmapKey(undefined),
    content.ideas.keys.list({}),
    ['probe-content'],
    ['unrelated'],
  ]
  for (const key of keys) qc.setQueryData(key, {})
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>
  const invalidated = (key: readonly unknown[]) => qc.getQueryState(key)?.isInvalidated
  return { qc, wrapper, invalidated, fetchMock }
}

describe('content writes', () => {
  it('refresh every content read and the registered consumers, never unrelated queries', async () => {
    const { wrapper, invalidated } = setup()
    const { result } = renderHook(() => content.pieces.useSave(), { wrapper })
    await act(() => result.current.mutateAsync({ id: 5, data: { production_done: true } }))
    expect(invalidated(content.pieces.keys.list({}))).toBe(true)
    expect(invalidated(roadmapKey(undefined))).toBe(true)
    expect(invalidated(publishedKey(5))).toBe(true)
    expect(invalidated(topicSummaryKey(5))).toBe(true)
    expect(invalidated(['probe-content'])).toBe(true)
    expect(invalidated(['unrelated'])).toBe(false)
  })

  it("skip the deleted project's own detail, published history and summary", async () => {
    const { wrapper, invalidated } = setup()
    const { result } = renderHook(() => content.projects.useDelete(), { wrapper })
    await act(() => result.current.mutateAsync(5))
    expect(invalidated(content.projects.keys.detail(5))).toBe(false)
    expect(invalidated(publishedKey(5))).toBe(false)
    expect(invalidated(topicSummaryKey(5))).toBe(false)
    expect(invalidated(content.projects.keys.detail(6))).toBe(true)
    expect(invalidated(roadmapKey(undefined))).toBe(true)
  })

  it('reach the reads of every other resource through the content source', async () => {
    const { wrapper, invalidated, qc } = setup()
    const probes = Object.values(ROOTS).map((root) => [root, 'probe'] as const)
    for (const key of probes) qc.setQueryData(key, {})
    const { result } = renderHook(() => content.variants.useSave(), { wrapper })
    await act(() => result.current.mutateAsync({ data: { caption: 'x' } }))
    for (const key of probes) expect(invalidated(key)).toBe(true)
  })
})

describe('useConvertIdea', () => {
  it('posts the conversion and refreshes ideas, pieces, the roadmap and the summary', async () => {
    const { wrapper, invalidated, fetchMock } = setup()
    const { result } = renderHook(() => useConvertIdea(), { wrapper })
    const piece = await act(() => result.current.mutateAsync(3))
    expect(piece).toEqual({ id: 5 })
    expect(fetchMock).toHaveBeenCalledWith('/api/content/ideas/3/convert/', expect.objectContaining({ method: 'POST' }))
    expect(invalidated(content.ideas.keys.list({}))).toBe(true)
    expect(invalidated(content.pieces.keys.list({}))).toBe(true)
    expect(invalidated(roadmapKey(undefined))).toBe(true)
    expect(invalidated(topicSummaryKey(5))).toBe(true)
    expect(invalidated(['unrelated'])).toBe(false)
  })
})

describe('useCreatePublication', () => {
  it('posts once and refreshes every content read, never unrelated queries', async () => {
    const { wrapper, invalidated, fetchMock } = setup(() => jsonResponse({ piece: { id: 5 }, variant: { id: 6 }, metrics: null }))
    const { result } = renderHook(() => useCreatePublication(), { wrapper })
    await act(() => result.current.mutateAsync({ project: 5 }))
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(fetchMock).toHaveBeenCalledWith('/api/content/publications/', expect.objectContaining({ method: 'POST' }))
    expect(invalidated(content.pieces.keys.list({}))).toBe(true)
    expect(invalidated(publishedKey(5))).toBe(true)
    expect(invalidated(roadmapKey(undefined))).toBe(true)
    expect(invalidated(content.ideas.keys.list({}))).toBe(true)
    expect(invalidated(['unrelated'])).toBe(false)
  })
})

describe('reads', () => {
  it('useRoadmap requests the given week', async () => {
    const { wrapper, fetchMock } = setup(() => jsonResponse({ week_start: '2026-11-09', week_end: '2026-11-15', to_produce: [], drafts: [], scheduled: [], published: [] }))
    const { result } = renderHook(() => useRoadmap('2026-11-09'), { wrapper })
    await waitFor(() => expect(result.current.isSuccess).toBe(true))
    expect(fetchMock).toHaveBeenCalledWith('/api/content/roadmap/?week=2026-11-09', expect.anything())
  })

  it('usePublished stays idle without a project', () => {
    const { wrapper, fetchMock } = setup(() => jsonResponse(paginated([])))
    renderHook(() => usePublished(undefined), { wrapper })
    expect(fetchMock).not.toHaveBeenCalled()
  })
})
