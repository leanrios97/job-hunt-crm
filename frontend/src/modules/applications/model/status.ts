import type { ApplicationStatus } from './types'

/** The status a control shows: the one being saved while a move is pending, else the stored one. */
export function shownStatus(stored: ApplicationStatus, pending: { status: ApplicationStatus } | undefined): ApplicationStatus {
  return pending ? pending.status : stored
}
