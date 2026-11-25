import { describe, expect, it } from 'vitest'
import { dependentsOf } from '../../shared/api'
import { usageKeys } from './keys'

describe('usage in the invalidation registry', () => {
  it('recomputes every summary and the price table when a price version is added', () => {
    const dependents = dependentsOf('usage:prices')
    expect(dependents).toContainEqual(usageKeys.summaries())
    expect(dependents).toContainEqual(usageKeys.prices())
  })

  it('refreshes every summary, not the price table, when an assistant turn ends', () => {
    // The backend records the turn's billed calls before it reports the turn as done.
    const dependents = dependentsOf('assistant:turn')
    expect(dependents).toContainEqual(usageKeys.summaries())
    expect(dependents).not.toContainEqual(usageKeys.prices())
  })

  it('refreshes every summary when a profile interview turn ends', () => {
    // Interview turns are billed under their "interview:<session>" thread.
    expect(dependentsOf('interview:turn')).toContainEqual(usageKeys.summaries())
  })
})
