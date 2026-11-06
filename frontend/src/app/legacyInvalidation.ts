import { CONVERSATIONS_KEY, contacts, cvVariants, dashboardKeys, metricsKeys, notificationKeys } from '../api/hooks'
import { dependsOn } from '../shared/api'

/**
 * What legacy (not yet migrated) reads derive from, in the invalidation registry. A module
 * registers its own reads next to its keys; when a legacy area becomes a module, its lines
 * move there and leave this file, which is deleted once it is empty.
 */

/** Status flags and the stale threshold decide `is_stale` and the reminders. */
dependsOn(
  ['catalogs:statuses', 'settings:staleDays'],
  [
    dashboardKeys.all,
    notificationKeys.all,
    // A contact's activity lists their applications with status and is_stale.
    contacts.keys.scope('activity'),
  ],
)

/** The funnel groups by source and stage and counts by status. */
dependsOn(['catalogs:statuses', 'catalogs:sources', 'catalogs:stages'], [metricsKeys.all])

/** Everything that shows applications, their counts or their timeline. */
dependsOn('applications:any', [
  dashboardKeys.all,
  notificationKeys.all,
  metricsKeys.all,
  contacts.keys.scope('activity'),
  // Applications sent with each CV variant.
  cvVariants.keys.all,
  // A conversation's linked application label.
  CONVERSATIONS_KEY,
])

/** Due prospect follow-ups ring the bell; the outreach metrics count prospects. */
dependsOn('prospects:any', [notificationKeys.all, metricsKeys.scope('prospects')])

/** A search run can raise the "new opportunities" notification; applying creates an application. */
dependsOn('opportunities:any', [notificationKeys.all, dashboardKeys.all])

/** Every turn saves the conversation (its title and last message) in the list. */
dependsOn('assistant:turn', [CONVERSATIONS_KEY])
