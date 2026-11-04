import { describe, expect, it } from 'vitest'
import { choicesKeys, CONVERSATIONS_KEY, contacts, cvVariants, dashboardKeys, metricsKeys, notificationKeys, prospects } from '../api/hooks'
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

  it('refreshes every legacy view of applications on an application change', () => {
    const keys = dependentsOf('applications')
    for (const key of [dashboardKeys.all, notificationKeys.all, metricsKeys.all, contacts.keys.scope('activity'), prospects.keys.all, cvVariants.keys.all, CONVERSATIONS_KEY]) {
      expect(keys).toContainEqual(key)
    }
  })

  it('leaves the choices alone on an application change', () => {
    expect(dependentsOf('applications')).not.toContainEqual(choicesKeys.all)
  })
})
