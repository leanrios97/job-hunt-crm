import { describe, expect, it } from 'vitest'
import { dependentsOf } from '../shared/api'
import { contactKeys } from '../modules/contacts'
import { conversationKeys } from '../modules/conversations'
import { cvKeys } from '../modules/cv'
import { dashboardKeys, statusCountKeys } from '../modules/dashboard'
import { metricsKeys } from '../modules/metrics'
import { notificationKeys } from '../modules/notifications'
import { PROFILE_KEY } from '../modules/profile'

// Each module registers its own reads next to its keys; this checks the wiring between modules.

describe('cross-module invalidation registrations', () => {
  it('refreshes what shows is_stale on a status or stale-threshold change', () => {
    for (const source of ['catalogs:statuses', 'settings:staleDays'] as const) {
      const keys = dependentsOf(source)
      expect(keys).toContainEqual(dashboardKeys.all)
      expect(keys).toContainEqual(notificationKeys.all)
      expect(keys).toContainEqual(contactKeys.scope('activity'))
    }
  })

  it('refreshes the metrics on any catalog change, but not on the stale threshold', () => {
    for (const source of ['catalogs:statuses', 'catalogs:sources', 'catalogs:stages'] as const) {
      expect(dependentsOf(source)).toContainEqual(metricsKeys.all)
    }
    expect(dependentsOf('settings:staleDays')).not.toContainEqual(metricsKeys.all)
  })

  it('refreshes every view of applications on an application change', () => {
    const keys = dependentsOf('applications:any')
    for (const key of [dashboardKeys.all, notificationKeys.all, metricsKeys.all, contactKeys.scope('activity'), cvKeys.all, conversationKeys.all]) {
      expect(keys).toContainEqual(key)
    }
  })

  it('refreshes the stage strip counts on application, opportunity and status changes, apart from the dashboard', () => {
    for (const source of ['applications:any', 'opportunities:any', 'catalogs:statuses'] as const) {
      expect(dependentsOf(source)).toContainEqual(statusCountKeys.all)
    }
    // Its own root: refreshing the strip never refetches the full dashboard payload.
    expect(statusCountKeys.all[0]).not.toBe(dashboardKeys.all[0])
  })

  it('refreshes the conversations list when an assistant turn ends', () => {
    expect(dependentsOf('assistant:turn')).toContainEqual(conversationKeys.all)
  })

  it('refreshes the profile and every CV variant (and its rendered CV) when an interview proposal is applied', () => {
    const keys = dependentsOf('interview:applied')
    expect(keys).toContainEqual(PROFILE_KEY)
    expect(keys).toContainEqual(cvKeys.all)
  })

  it('refreshes every CV variant when a profile section is reordered', () => {
    expect(dependentsOf('profile:reordered')).toContainEqual(cvKeys.all)
  })

  it('refreshes the bell and the outreach metrics on a prospect change, not the conversion funnel', () => {
    const keys = dependentsOf('prospects:any')
    expect(keys).toContainEqual(notificationKeys.all)
    expect(keys).toContainEqual(metricsKeys.scope('prospects'))
    expect(keys).not.toContainEqual(metricsKeys.all)
  })
})
