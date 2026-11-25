import { METRIC_FIELDS, type Id, type MetricCounters, type MetricField, type MetricSnapshot } from './types'

/** Form state: every counter is the raw text of its input. */
export type MetricForm = { date: string } & Record<MetricField, string>

export type MetricFormErrors = Partial<Record<'date' | MetricField, 'required' | 'invalid'>>

export interface MetricPayload extends MetricCounters {
  variant: Id
  date: string
}

export const emptyMetricForm = (date: string): MetricForm => ({
  date,
  views: '',
  likes: '',
  comments: '',
  saves: '',
  shares: '',
  clicks: '',
})

export const metricFormFrom = (snapshot: MetricSnapshot): MetricForm => ({
  date: snapshot.date,
  views: String(snapshot.views),
  likes: String(snapshot.likes),
  comments: String(snapshot.comments),
  saves: String(snapshot.saves),
  shares: String(snapshot.shares),
  clicks: String(snapshot.clicks),
})

/** The newest snapshot by date (ties by id), or null. */
export function latestSnapshot(snapshots: readonly MetricSnapshot[]): MetricSnapshot | null {
  return snapshots.reduce<MetricSnapshot | null>(
    (best, s) => (!best || s.date > best.date || (s.date === best.date && s.id > best.id) ? s : best),
    null,
  )
}

/** The snapshot of that day, if any: saving again that day edits it (the API allows one per day). */
export function snapshotForDate(snapshots: readonly MetricSnapshot[], date: string): MetricSnapshot | undefined {
  return snapshots.find((s) => s.date === date)
}

/** Validated payload from the form (blank counts as 0), or the field errors. */
export function metricPayload(variant: Id, form: MetricForm): MetricPayload | { errors: MetricFormErrors } {
  const errors: MetricFormErrors = {}
  if (!form.date) errors.date = 'required'
  const counters = {} as MetricCounters
  for (const field of METRIC_FIELDS) {
    const text = form[field].trim()
    if (text === '') counters[field] = 0
    else if (/^\d+$/.test(text)) counters[field] = Number(text)
    else errors[field] = 'invalid'
  }
  if (Object.keys(errors).length) return { errors }
  return { variant, date: form.date, ...counters }
}
