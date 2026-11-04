import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook } from '@testing-library/react'
import type { ReactNode } from 'react'
import { describe, expect, it } from 'vitest'
import { dependentsOf, dependsOn, invalidateAll, invalidateFor, isAbout, usePublish } from './invalidation'

// Test-only sources, declared the same way producer modules declare theirs.
declare module './invalidation' {
  interface InvalidationSources {
    'test:a': true
    'test:b': true
    'test:pub': true
  }
}

function seed(...keys: (readonly unknown[])[]) {
  const qc = new QueryClient()
  for (const key of keys) qc.setQueryData(key, {})
  const invalidated = (key: readonly unknown[]) => qc.getQueryState(key)?.isInvalidated
  return { qc, invalidated }
}

describe('invalidation registry', () => {
  it('records what each consumer derives from, once per key', () => {
    dependsOn('test:a', [['reg-x'], ['reg-y', 'list']])
    dependsOn(['test:a', 'test:b'], [['reg-x']])
    expect(dependentsOf('test:a')).toEqual([['reg-x'], ['reg-y', 'list']])
    expect(dependentsOf('test:b')).toEqual([['reg-x']])
  })

  it('refreshes only the queries registered for the source', async () => {
    dependsOn('test:a', [['inv-a']])
    dependsOn('test:b', [['inv-b']])
    const { qc, invalidated } = seed(['inv-a', 'detail', 1], ['inv-b'], ['other'])
    await invalidateFor(qc, 'test:a')
    expect(invalidated(['inv-a', 'detail', 1])).toBe(true)
    expect(invalidated(['inv-b'])).toBe(false)
    expect(invalidated(['other'])).toBe(false)
  })

  it('leaves queries outside the source dependents alone', async () => {
    const { qc, invalidated } = seed(['untouched'])
    await invalidateFor(qc, 'test:b')
    expect(invalidated(['untouched'])).toBe(false)
  })

  it('invalidates several keys at once and lets a predicate skip queries', async () => {
    const { qc, invalidated } = seed(['k', 1], ['k', 2], ['j'])
    await invalidateAll(qc, [['k'], ['j']], (query) => query.queryKey[1] !== 2)
    expect(invalidated(['k', 1])).toBe(true)
    expect(invalidated(['k', 2])).toBe(false)
    expect(invalidated(['j'])).toBe(true)
  })
})

describe('isAbout', () => {
  it('matches the queries of one record under a root, nested reads included', () => {
    const { qc } = seed()
    const about = (key: readonly unknown[]) => isAbout('things', 7)(qc.getQueryCache().build(qc, { queryKey: key }))
    expect(about(['things', 'detail', 7])).toBe(true)
    expect(about(['things', 'activity', 7])).toBe(true)
    expect(about(['things', 'detail', 8])).toBe(false)
    expect(about(['others', 'detail', 7])).toBe(false)
  })
})

describe('usePublish', () => {
  dependsOn('test:pub', [['pub-consumer']])

  function publishWith(qc: QueryClient, options: Parameters<typeof usePublish>[0]) {
    const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>
    return renderHook(() => usePublish(options), { wrapper }).result.current
  }

  it('refreshes its own keys and the source dependents, nothing else', async () => {
    const { qc, invalidated } = seed(['things', 'list'], ['events', 'list'], ['pub-consumer'], ['unrelated'])
    const publish = publishWith(qc, { keys: [['things'], ['events']], source: 'test:pub' })
    await act(async () => {
      await publish()
    })
    expect(invalidated(['things', 'list'])).toBe(true)
    expect(invalidated(['events', 'list'])).toBe(true)
    expect(invalidated(['pub-consumer'])).toBe(true)
    expect(invalidated(['unrelated'])).toBe(false)
  })

  it("skips a deleted record's own queries, under the first key only", async () => {
    const { qc, invalidated } = seed(['things', 'detail', 7], ['things', 'detail', 8], ['events', 'detail', 7])
    const publish = publishWith(qc, { keys: [['things'], ['events']], source: 'test:pub' })
    await act(async () => {
      await publish(7)
    })
    expect(invalidated(['things', 'detail', 7])).toBe(false)
    expect(invalidated(['things', 'detail', 8])).toBe(true)
    expect(invalidated(['events', 'detail', 7])).toBe(true)
  })

  it('refreshes every query without a source (legacy resources)', async () => {
    const { qc, invalidated } = seed(['things', 'list'], ['unrelated'])
    const publish = publishWith(qc, { keys: [['things']] })
    await act(async () => {
      await publish()
    })
    expect(invalidated(['unrelated'])).toBe(true)
  })
})
