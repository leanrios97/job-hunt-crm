import { http, type Id } from '../../shared/api'
import { buildQuery } from '../../shared/lib'
import type { AiBudget, Piece, PublicationResult, PublishedVariant, Roadmap, SuggestIdeasResult, TopicSummaryRow } from './model/types'

const BASE = '/content'

/** HTTP adapter for the non-CRUD reads and actions of the content API (`/api/content/...`). */
export const contentApi = {
  /** Weekly roadmap across all projects; `week` is any date in the week (omitted: this week). */
  roadmap: (week: string | undefined) => http.get<Roadmap>(`${BASE}/roadmap/${buildQuery({ week })}`),
  /** Published variants of a project with their latest metrics (not paginated). */
  published: (projectId: Id) => http.get<PublishedVariant[]>(`${BASE}/projects/${projectId}/published/`),
  /** Coverage and performance per topic (not paginated). */
  topicSummary: (projectId: Id) => http.get<TopicSummaryRow[]>(`${BASE}/projects/${projectId}/topics/summary/`),
  /** Creates a piece from the idea and marks the idea as converted. */
  convertIdea: (id: Id) => http.post<Piece>(`${BASE}/ideas/${id}/convert/`, {}),
  /** Today's AI spend and the daily cap. */
  aiBudget: () => http.get<AiBudget>(`${BASE}/ai-budget/`),
  /** Asks Claude for new ideas. Spends money: only ever called from a button. */
  suggestIdeas: (projectId: Id) => http.post<SuggestIdeasResult>(`${BASE}/projects/${projectId}/suggest-ideas/`, {}),
  /** Creates (or reuses) a piece, one variant and an optional first snapshot in one transaction. */
  createPublication: (payload: Record<string, unknown>) =>
    http.post<PublicationResult>(`${BASE}/publications/`, payload),
}

/**
 * Download URL of the CSV export: of one project, or of all of them. A plain link is enough:
 * the API answers with `Content-Disposition: attachment`, so the browser saves the file.
 */
export function exportCsvUrl(projectId?: Id): string {
  return projectId === undefined ? `/api${BASE}/export.csv` : `/api${BASE}/projects/${projectId}/export.csv`
}
