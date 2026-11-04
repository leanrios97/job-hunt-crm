import type { Id, Paginated } from '../../shared/api'
import type { ApplicationStatus, JobApplication } from './model/types'

/** Cache-shape helpers of the hooks: how a write patches the cached pages in place. */

/** A cached list page with one application moved to `status`: the optimistic update of a move. */
export function withStatus<P extends { results: JobApplication[] }>(page: P | undefined, id: Id, status: ApplicationStatus): P | undefined {
  return page ? { ...page, results: page.results.map((a) => (a.id === id ? { ...a, status } : a)) } : page
}

/** The status `id` has in the first cached page that holds it, or undefined. */
export function cachedStatus(pages: readonly (readonly [unknown, Paginated<JobApplication> | undefined])[], id: Id): ApplicationStatus | undefined {
  for (const [, page] of pages) {
    const found = page?.results.find((a) => a.id === id)
    if (found) return found.status
  }
  return undefined
}
