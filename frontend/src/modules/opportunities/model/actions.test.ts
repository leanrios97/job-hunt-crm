import { describe, expect, it } from 'vitest'
import { availableActions } from './actions'

describe('availableActions', () => {
  it.each([
    ['new', false, ['apply', 'save', 'dismiss', 'analyze']],
    ['saved', false, ['apply', 'dismiss', 'restore', 'analyze']],
    ['dismissed', false, ['save', 'restore']],
    ['applied', true, ['viewApplication', 'analyze']],
    // The application was deleted: restore it or apply again.
    ['applied', false, ['apply', 'restore', 'analyze']],
  ] as const)('%s (has application: %s) offers %j', (status, hasApplication, expected) => {
    expect(availableActions(status, hasApplication)).toEqual(expected)
  })
})
