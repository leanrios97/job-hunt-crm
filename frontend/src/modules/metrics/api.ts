import { http } from '../../shared/api'
import { buildQuery } from '../../shared/lib'
import type { ConversionMetrics, MetricsGroupBy, MetricsPeriod, ProspectMetrics } from './model/types'

export function fetchConversionMetrics(period: MetricsPeriod, groupBy: MetricsGroupBy, minAgeDays: number) {
  return http.get<ConversionMetrics>(
    `/metrics/conversion/${buildQuery({ period, group_by: groupBy, min_age_days: minAgeDays || undefined })}`,
  )
}

export function fetchProspectMetrics(period: MetricsPeriod) {
  return http.get<ProspectMetrics>(`/metrics/prospects/${buildQuery({ period })}`)
}
