/** The columns the API sorts by (backend ORDERINGS in opportunities/api.py): keep both in sync. */
export const SORT_FIELDS = ['score', 'ai_score', 'title', 'company_name', 'source', 'work_mode', 'location', 'published_at', 'fetched_at'] as const
export type SortField = (typeof SORT_FIELDS)[number]

/** A DRF `ordering` value: a field ascending, or descending with "-". */
export type Ordering = SortField | `-${SortField}`

/** Best match first: the inbox's order when the URL names none (or one the API does not know). */
export const DEFAULT_ORDERING: Ordering = '-score'

const isSortField = (value: string): value is SortField => (SORT_FIELDS as readonly string[]).includes(value)

/** `?sort=` validated; DEFAULT_ORDERING otherwise. */
export function parseOrdering(raw: string | null): Ordering {
  if (!raw) return DEFAULT_ORDERING
  const field = raw.startsWith('-') ? raw.slice(1) : raw
  return isSortField(field) ? (raw as Ordering) : DEFAULT_ORDERING
}

/** The field and direction of an ordering. */
export function orderingParts(ordering: Ordering): { field: SortField; descending: boolean } {
  const descending = ordering.startsWith('-')
  return { field: (descending ? ordering.slice(1) : ordering) as SortField, descending }
}

export const VIEWS = ['cards', 'grid'] as const
export type InboxView = (typeof VIEWS)[number]

/** `?view=` validated: the cards unless the URL asks for the grid. */
export function parseView(raw: string | null): InboxView {
  return raw === 'grid' ? 'grid' : 'cards'
}
