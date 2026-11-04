import { describe, expect, it } from 'vitest'
import { dependentsOf } from '../../shared/api'
import { prospectKeys } from './keys'

describe('prospects in the invalidation registry', () => {
  it('refresh on an application change (the linked application title)', () => {
    expect(dependentsOf('applications:any')).toContainEqual(prospectKeys.all)
  })
})
