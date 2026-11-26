import { createQueryKeys, dependsOn } from '../../shared/api'

export const dashboardKeys = createQueryKeys('dashboard')

// Status flags and the stale threshold decide `is_stale` and the counts.
dependsOn(['catalogs:statuses', 'settings:staleDays'], [dashboardKeys.all])

// Everything that shows applications, their counts or their timeline.
dependsOn('applications:any', [dashboardKeys.all])

// Applying to an opportunity creates an application.
dependsOn('opportunities:any', [dashboardKeys.all])

/**
 * The stage strip's per-status counts. A key of its own, outside `dashboardKeys.all`, so
 * keeping the strip fresh never refetches the full dashboard.
 */
export const statusCountKeys = createQueryKeys('statusCounts')

dependsOn(['catalogs:statuses', 'applications:any', 'opportunities:any'], [statusCountKeys.all])
