import { describe, expect, it } from 'vitest'
import { dependentsOf } from '../../shared/api'
import { choicesKeys } from './keys'

describe('catalogs in the invalidation registry', () => {
  it('refresh the choices on any catalog change', () => {
    for (const source of ['catalogs:statuses', 'catalogs:sources', 'catalogs:stages'] as const) {
      expect(dependentsOf(source)).toContainEqual(choicesKeys.all)
    }
  })
})
