import { createQueryKeys, dependsOn } from '../../shared/api'

export const dashboardKeys = createQueryKeys('dashboard')

// Status flags and the stale threshold decide `is_stale` and the counts.
dependsOn(['catalogs:statuses', 'settings:staleDays'], [dashboardKeys.all])

// Everything that shows applications, their counts or their timeline.
dependsOn('applications:any', [dashboardKeys.all])

// Applying to an opportunity creates an application.
dependsOn('opportunities:any', [dashboardKeys.all])
