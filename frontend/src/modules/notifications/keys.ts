import { createQueryKeys, dependsOn } from '../../shared/api'

/** Notification reads: the navbar bell. */
export const notificationKeys = createQueryKeys('notifications')

// Status flags and the stale threshold decide the reminders.
dependsOn(['catalogs:statuses', 'settings:staleDays'], [notificationKeys.all])

// Applications, due prospect follow-ups and new opportunities all ring the bell.
dependsOn(['applications:any', 'prospects:any', 'opportunities:any'], [notificationKeys.all])
