import { describe, expect, it } from 'vitest'
import { applications, choicesKeys, contacts, dashboardKeys, metricsKeys, notificationKeys } from '../api/hooks'
import { dependentsOf } from '../shared/api'
import './legacyInvalidation'

describe('legacy invalidation registrations', () => {
  it('refreshes the choices on any catalog change', () => {
    for (const source of ['catalogs:statuses', 'catalogs:sources', 'catalogs:stages'] as const) {
      expect(dependentsOf(source)).toContainEqual(choicesKeys.all)
    }
  })

  it('refreshes what shows is_stale on a status or stale-threshold change', () => {
    for (const source of ['catalogs:statuses', 'settings:staleDays'] as const) {
      const keys = dependentsOf(source)
      expect(keys).toContainEqual(applications.keys.all)
      expect(keys).toContainEqual(dashboardKeys.all)
      expect(keys).toContainEqual(notificationKeys.all)
      expect(keys).toContainEqual(contacts.keys.scope('activity'))
    }
  })

  it('refreshes the metrics on any catalog change, but not on the stale threshold', () => {
    for (const source of ['catalogs:statuses', 'catalogs:sources', 'catalogs:stages'] as const) {
      expect(dependentsOf(source)).toContainEqual(metricsKeys.all)
    }
    expect(dependentsOf('settings:staleDays')).not.toContainEqual(metricsKeys.all)
  })

  it('leaves applications alone for a source or stage change', () => {
    expect(dependentsOf('catalogs:sources')).not.toContainEqual(applications.keys.all)
    expect(dependentsOf('catalogs:stages')).not.toContainEqual(applications.keys.all)
  })
})
