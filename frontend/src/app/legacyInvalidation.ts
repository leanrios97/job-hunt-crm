import { applications, choicesKeys, contacts, dashboardKeys, metricsKeys, notificationKeys } from '../api/hooks'
import { dependsOn } from '../shared/api'

/**
 * What legacy (not yet migrated) reads derive from, in the invalidation registry. A module
 * registers its own reads next to its keys; when a legacy area becomes a module, its lines
 * move there and leave this file, which is deleted once it is empty.
 */

/** `/api/choices/` is built from every catalog (forms, filters, badges, the board). */
dependsOn(['catalogs:statuses', 'catalogs:sources', 'catalogs:stages'], [choicesKeys.all])

/** Status flags and the stale threshold decide `is_stale` and the reminders. */
dependsOn(
  ['catalogs:statuses', 'settings:staleDays'],
  [
    applications.keys.all,
    dashboardKeys.all,
    notificationKeys.all,
    // A contact's activity lists their applications with status and is_stale.
    contacts.keys.scope('activity'),
  ],
)

/** The funnel groups by source and stage and counts by status. */
dependsOn(['catalogs:statuses', 'catalogs:sources', 'catalogs:stages'], [metricsKeys.all])
