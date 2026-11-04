import { describe, expect, it } from 'vitest'
import { dependentsOf } from '../../shared/api'
import { usageKeys } from './keys'

describe('usage in the invalidation registry', () => {
  it('recomputes every summary and the price table when a price version is added', () => {
    const dependents = dependentsOf('usage:prices')
    expect(dependents).toContainEqual(usageKeys.summaries())
    expect(dependents).toContainEqual(usageKeys.prices())
  })
})
