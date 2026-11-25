import { createQueryKeys, dependsOn } from '../../shared/api'

export const metricsKeys = createQueryKeys('metrics')

// The funnel groups by source and stage and counts by status.
dependsOn(['catalogs:statuses', 'catalogs:sources', 'catalogs:stages'], [metricsKeys.all])

// Applications feed every metric.
dependsOn('applications:any', [metricsKeys.all])

// The outreach metrics count prospects.
dependsOn('prospects:any', [metricsKeys.scope('prospects')])
