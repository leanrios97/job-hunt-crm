import { describe, expect, it } from 'vitest'
import { dependentsOf } from '../../shared/api'
import { companies } from './hooks'

describe('companies in the invalidation registry', () => {
  it('refresh on an application change (counts per company, the company page list)', () => {
    expect(dependentsOf('applications')).toContainEqual(companies.keys.all)
  })
})
