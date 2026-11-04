import { hashKey, type Query, type QueryClient, type QueryKey } from '@tanstack/react-query'

/**
 * The things whose change makes other cached queries out of date (a catalog, a setting, a
 * resource). Each producer module declares its own ids by declaration merging, the way
 * React Query's `Register` works, so shared/ names no domain and a mistyped id fails to
 * compile:
 *
 *   declare module '../../shared/api/invalidation' {
 *     interface InvalidationSources { 'catalogs:statuses': true }
 *   }
 */
// oxlint-disable-next-line typescript/no-empty-interface, typescript/no-empty-object-type -- filled in by declaration merging
export interface InvalidationSources {}

export type InvalidationSource = keyof InvalidationSources

/** Consumer query keys per source. Filled at module load by `dependsOn`. */
const registry = new Map<InvalidationSource, Map<string, QueryKey>>()

/**
 * Declares that the queries under `keys` (prefix match) derive from `sources`, so a change
 * to any of them refreshes those queries. The consumer calls it at module load, next to its
 * query keys; the producer never names its consumers. Registering the same key twice is a no-op.
 */
export function dependsOn(sources: InvalidationSource | readonly InvalidationSource[], keys: readonly QueryKey[]): void {
  for (const source of typeof sources === 'string' ? [sources] : sources) {
    const entries = registry.get(source) ?? new Map<string, QueryKey>()
    for (const key of keys) entries.set(hashKey(key), key)
    registry.set(source, entries)
  }
}

/** Every key registered as depending on `source`, in registration order. */
export function dependentsOf(source: InvalidationSource): QueryKey[] {
  return [...(registry.get(source)?.values() ?? [])]
}

/** Invalidates every key (prefix match) together; `predicate` can leave some queries out. */
export function invalidateAll(qc: QueryClient, keys: readonly QueryKey[], predicate?: (query: Query) => boolean) {
  return Promise.all(keys.map((queryKey) => qc.invalidateQueries({ queryKey, predicate })))
}

/** Refreshes what depends on `source`: the only call a producer makes after a change. */
export function invalidateFor(qc: QueryClient, source: InvalidationSource, predicate?: (query: Query) => boolean) {
  return invalidateAll(qc, dependentsOf(source), predicate)
}
