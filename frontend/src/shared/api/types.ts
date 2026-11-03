export type Id = number

/** A DRF paginated list response. */
export interface Paginated<T> {
  count: number
  next: string | null
  previous: string | null
  results: T[]
}
