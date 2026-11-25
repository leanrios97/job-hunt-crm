import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { fetchConversionMetrics, fetchProspectMetrics } from './api'
import { metricsKeys } from './keys'
import type { MetricsGroupBy, MetricsPeriod } from './model/types'

/** Conversion funnel per source or CV variant. Keeps the last table on screen while switching. */
export function useConversionMetrics(period: MetricsPeriod, groupBy: MetricsGroupBy, minAgeDays = 0) {
  return useQuery({
    queryKey: metricsKeys.scope('conversion', period, groupBy, minAgeDays),
    queryFn: () => fetchConversionMetrics(period, groupBy, minAgeDays),
    placeholderData: keepPreviousData,
  })
}

/** Outreach results per segment and channel. Keeps the last tables on screen while switching. */
export function useProspectMetrics(period: MetricsPeriod) {
  return useQuery({
    queryKey: metricsKeys.scope('prospects', period),
    queryFn: () => fetchProspectMetrics(period),
    placeholderData: keepPreviousData,
  })
}
