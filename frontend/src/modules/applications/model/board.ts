import type { JobApplication } from './types'

/** The status-catalog fields the board needs (a status choice from `/api/choices/`). */
type BoardStatus = { value: string; is_active: boolean }

/**
 * Board columns from the status catalog, in catalog order: every active status, plus an
 * inactive one while some application still sits in it (so no card disappears).
 */
export function boardColumns<S extends BoardStatus>(statuses: S[], items: Pick<JobApplication, 'status'>[]): S[] {
  const used = new Set(items.map((a) => a.status))
  return statuses.filter((s) => s.is_active || used.has(s.value))
}

/** Whether a drag can end on `id`: only active status columns (inactive ones keep their cards but take no new ones). */
export function canDropOn(id: string | number, moveTargets: Pick<BoardStatus, 'value'>[]): id is string {
  return typeof id === 'string' && moveTargets.some((s) => s.value === id)
}

/** One bucket per column key (empty ones included), preserving the incoming order inside each. */
export function groupByStatus(items: JobApplication[], keys: string[]): Record<string, JobApplication[]> {
  const groups: Record<string, JobApplication[]> = Object.fromEntries(keys.map((k) => [k, [] as JobApplication[]]))
  for (const item of items) groups[item.status]?.push(item)
  return groups
}
