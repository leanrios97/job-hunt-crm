import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { dependsOn } from './invalidation'
import { resource } from './resource'

declare module './invalidation' {
  interface InvalidationSources {
    'test:things': true
  }
}

dependsOn('test:things', [['things-consumer']])

afterEach(() => vi.unstubAllGlobals())

function setup(options: Parameters<typeof resource>[2] = {}) {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { status: 204 })))
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const things = resource<{ id: number }>('/things', 'things', options)
  const keys = [things.keys.detail(1), things.keys.scope('activity', 1), things.keys.detail(2), things.keys.list({}), ['dashboard'], ['things-consumer']]
  for (const key of keys) qc.setQueryData(key, {})
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>
  const { result } = renderHook(() => things.useDelete(), { wrapper })
  const invalidated = (key: readonly unknown[]) => qc.getQueryState(key)?.isInvalidated
  return { things, result, invalidated }
}

describe('resource useDelete', () => {
  it('does not refetch the deleted record, so its page never flashes a 404', async () => {
    const { things, result, invalidated } = setup()
    await act(() => result.current.mutateAsync(1))
    expect(invalidated(things.keys.detail(1))).toBe(false)
    expect(invalidated(things.keys.scope('activity', 1))).toBe(false)
  })

  it('without a source, still refreshes lists, other records and the rest of the app', async () => {
    const { things, result, invalidated } = setup()
    await act(() => result.current.mutateAsync(1))
    expect(invalidated(things.keys.list({}))).toBe(true)
    expect(invalidated(things.keys.detail(2))).toBe(true)
    expect(invalidated(['dashboard'])).toBe(true)
  })

  it('with a source, refreshes only its own queries and the registered consumers', async () => {
    const { things, result, invalidated } = setup({ source: 'test:things' })
    await act(() => result.current.mutateAsync(1))
    expect(invalidated(things.keys.detail(1))).toBe(false)
    expect(invalidated(things.keys.list({}))).toBe(true)
    expect(invalidated(['things-consumer'])).toBe(true)
    expect(invalidated(['dashboard'])).toBe(false)
  })
})
