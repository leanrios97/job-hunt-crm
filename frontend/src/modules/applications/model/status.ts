import type { Id } from '../../../shared/api'
import type { ApplicationStatus, JobApplication } from './types'

/** A cached list page with one application moved to `status`: the optimistic update of a move. */
export function withStatus<P extends { results: JobApplication[] }>(page: P | undefined, id: Id, status: ApplicationStatus): P | undefined {
  return page ? { ...page, results: page.results.map((a) => (a.id === id ? { ...a, status } : a)) } : page
}

/** The status a control shows: the one being saved while a move is pending, else the stored one. */
export function shownStatus(stored: ApplicationStatus, pending: { status: ApplicationStatus } | undefined): ApplicationStatus {
  return pending ? pending.status : stored
}
