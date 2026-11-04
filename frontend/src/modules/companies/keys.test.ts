import { describe, expect, it } from 'vitest'
import { dependentsOf } from '../../shared/api'
import { companies } from './hooks'
import { companyKeys } from './keys'

describe('companies in the invalidation registry', () => {
  it('refresh on an application change (counts per company, the company page list)', () => {
    expect(dependentsOf('applications:any')).toContainEqual(companyKeys.all)
  })

  it('register the same root the companies resource reads under', () => {
    expect(companies.keys.all).toEqual(companyKeys.all)
  })
})
