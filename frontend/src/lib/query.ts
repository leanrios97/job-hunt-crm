export type QueryValue = string | number | boolean | null | undefined | (string | number)[]

/** Builds a query string, skipping empty values and repeating array params (`?a=1&a=2`). */
export function buildQuery(params: Record<string, QueryValue>): string {
  const search = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    if (value === null || value === undefined || value === '') continue
    if (Array.isArray(value)) {
      for (const item of value) search.append(key, String(item))
    } else {
      search.append(key, String(value))
    }
  }
  const qs = search.toString()
  return qs ? `?${qs}` : ''
}

/** DRF ordering toggle: clicking a new column sorts ascending, the same column flips direction. */
export function toggleOrdering(current: string, field: string): string {
  if (current === field) return `-${field}`
  if (current === `-${field}`) return field
  return field
}
