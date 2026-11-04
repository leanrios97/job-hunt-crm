import { QueryClient } from '@tanstack/react-query'
import { describe, expect, it } from 'vitest'
import { dependentsOf, dependsOn, invalidateAll, invalidateFor } from './invalidation'

// Test-only sources, declared the same way producer modules declare theirs.
declare module './invalidation' {
  interface InvalidationSources {
    'test:a': true
    'test:b': true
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
