import { describe, expect, it } from 'vitest'
import { dependentsOf } from '../../shared/api'
import { applicationKeys, eventKeys } from './keys'

describe('applications in the invalidation registry', () => {
  it('derive from every catalog and the stale threshold', () => {
    for (const source of ['catalogs:statuses', 'catalogs:sources', 'catalogs:stages', 'settings:staleDays'] as const) {
      expect(dependentsOf(source)).toContainEqual(applicationKeys.all)
    }
  })

  it('refresh on an application change published by another module (a prospect conversion)', () => {
    expect(dependentsOf('applications:any')).toEqual(expect.arrayContaining([applicationKeys.all, eventKeys.all]))
  })
})
