import type { MetricsGroupBy, MetricsPeriod } from './types'

export const PERIODS: readonly MetricsPeriod[] = ['30', '90', '365', 'all']
export const GROUPINGS: readonly MetricsGroupBy[] = ['source', 'cv_variant', 'work_mode', 'seniority', 'company']
// Minimum age of an application, in days, before it counts: recent ones had no time to get an answer.
export const MIN_AGES = ['0', '7', '14', '30'] as const
export type MinAge = (typeof MIN_AGES)[number]
export const DEFAULT_MIN_AGE: MinAge = '0'
export const DEFAULT_PERIOD: MetricsPeriod = 'all'
export const DEFAULT_GROUP_BY: MetricsGroupBy = 'source'
// Applications (conversion funnel) or outreach (prospects per segment and channel).
export const VIEWS = ['applications', 'outreach'] as const
export type MetricsView = (typeof VIEWS)[number]
export const DEFAULT_VIEW: MetricsView = 'applications'

/** The URL value when it is one of the allowed ones, the fallback otherwise. */
export function pick<T extends string>(value: string | null, allowed: readonly T[], fallback: T): T {
  return allowed.includes(value as T) ? (value as T) : fallback
}
