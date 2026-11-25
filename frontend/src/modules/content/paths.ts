import type { Id } from '../../shared/api'

/**
 * Where the module is mounted. The module's own links are built from this one constant;
 * the router mounts the descriptor's relative routes under the same prefix.
 */
export const CONTENT_BASE = '/content'

export const contentPaths = {
  overview: CONTENT_BASE,
  projects: `${CONTENT_BASE}/projects`,
  project: (id: Id, tab?: string) => `${CONTENT_BASE}/projects/${id}${tab ? `?tab=${tab}` : ''}`,
  piece: (id: Id) => `${CONTENT_BASE}/pieces/${id}`,
}
