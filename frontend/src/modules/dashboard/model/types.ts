import type { ApplicationEvent, ApplicationStatus, JobApplication } from '../../applications'
import type { ProspectCloseReason, ProspectStatus } from '../../prospects'

export interface ResponseRate90d {
  total: number
  responded: number
  rate: number | null
  previous_total: number
  previous_responded: number
  previous_rate: number | null
  delta: number | null
  /** Change against the previous 90 days, in percentage points. */
  delta_pct_points: number | null
}

export interface ProspectsSummary {
  /** Every prospect status with its count, in pipeline order. */
  pipeline: Record<ProspectStatus, number>
  overdue_count: number
  /** Every close reason with its count. */
  close_reasons: Record<ProspectCloseReason, number>
}

export interface Dashboard {
  /** Deprecated by the backend: use `active_count` or `status_counts`. */
  total: number
  /** Applications whose status counts as active. */
  active_count: number
  response_rate_90d: ResponseRate90d
  /** Silent active applications at least `ghosting_days` old. */
  ghosting_count: number
  ghosting_days: number
  overdue_actions_count: number
  prospects: ProspectsSummary
  status_counts: Record<ApplicationStatus, number>
  stale_count: number
  stale_applications: JobApplication[]
  next_actions: {
    total: number
    overdue_count: number
    today_count: number
    next_7_days_count: number
    /** Soonest due first (so overdue first), capped by the backend. */
    applications: JobApplication[]
  }
  applications_per_week: { week_start: string; count: number }[]
  recent_events: ApplicationEvent[]
}
