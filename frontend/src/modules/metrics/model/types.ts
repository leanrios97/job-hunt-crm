import type { ProspectChannel, ProspectSegment } from '../../prospects'

export type MetricsPeriod = '30' | '90' | '365' | 'all'
export type MetricsGroupBy = 'source' | 'cv_variant' | 'work_mode' | 'seniority' | 'company'

/** Applications that reached at least this stage; `rate` is 0..1, null when the total is 0. */
export interface FunnelLevel {
  key: string
  count: number
  /** Share of the row's total. */
  rate: number | null
  /** Share of the previous level (the first level is compared to the total); null on a zero denominator. */
  step_rate: number | null
}

/** Days from application to first response. Every figure is null when `sample_size` is 0. */
export interface TimeToResponse {
  median_days: number | null
  mean_days: number | null
  sample_size: number
}

export interface ConversionRates {
  responded: number | null
  offers: number | null
  hired: number | null
}

export interface ConversionRow {
  total: number
  /** Reached any stage beyond the default ("none") or has a response event. */
  responded: number
  /** Reached the "offer" stage, or has the "offer" / "hired" status. */
  offers: number
  hired: number
  rates: ConversionRates
  /** Hired / offers; null without offers. */
  offer_to_hired_rate: number | null
  /** True when `total` is too small for the rates to mean much. */
  small_sample: boolean
  time_to_response: TimeToResponse
  funnel: FunnelLevel[]
}

export interface ConversionGroup extends ConversionRow {
  /**
   * Source key, CV variant id, work mode / seniority key (null: unspecified) or company id.
   * `label` is blank for built-in sources, the name for CV variants and companies.
   */
  key: string | number | null
  label: string | null
}

/** Change of a rate against the previous window; `pct_points` is null when either side has no data. */
export interface RateDelta {
  current: number | null
  previous: number | null
  absolute: number | null
  pct_points: number | null
}

export interface MetricsWindow<Row> {
  since: string
  until: string
  overall: Row
}

export interface ConversionMetrics {
  period: MetricsPeriod
  group_by: MetricsGroupBy
  min_age_days: number
  /** Applications in the period before the min-age filter. */
  population_total: number
  /** Applications left after the min-age filter. */
  matured_total: number
  today: string
  since: string | null
  /** Funnel levels in catalog order, the default stage left out. */
  stages: { key: string; label: string; is_active: boolean }[]
  /** Biggest groups first. */
  groups: ConversionGroup[]
  overall: ConversionRow
  /** Null for period "all". */
  previous: MetricsWindow<ConversionRow> | null
  deltas: { responded: RateDelta; offers: RateDelta; hired: RateDelta } | null
}

// --- Outreach metrics ---------------------------------------------------------

export interface FollowUpStats {
  sent: number
  replied: number
  rate: number | null
}

/** `sent` counts sent prospects; the others count those among them; rates are 0..1 or null. */
export interface ProspectMetricsRow {
  sent: number
  replied: number
  call: number
  converted: number
  reply_rate: number | null
  converted_rate: number | null
  /** Call / sent. */
  call_rate: number | null
  small_sample: boolean
  follow_up_1: FollowUpStats
  follow_up_2: FollowUpStats
}

export interface ProspectMetrics {
  period: MetricsPeriod
  today: string
  since: string | null
  by_segment: (ProspectMetricsRow & { key: ProspectSegment })[]
  by_channel: (ProspectMetricsRow & { key: ProspectChannel })[]
  overall: ProspectMetricsRow
  /** Null for period "all". */
  previous: MetricsWindow<ProspectMetricsRow> | null
  deltas: { reply_rate: RateDelta; converted_rate: RateDelta; call_rate: RateDelta } | null
}
