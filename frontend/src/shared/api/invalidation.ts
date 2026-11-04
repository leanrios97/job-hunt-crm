import { hashKey, useQueryClient, type Query, type QueryClient, type QueryKey } from '@tanstack/react-query'
import type { Id } from './types'

/**
 * Cross-module cache invalidation: producers publish a change to a source, consumers
 * declare which of their reads derive from it. Neither names the other.
 *
 * How a module takes part (the rule for every new module):
 *
 * 1. Everything goes in the module's `keys.ts`, never in `hooks.ts` or UI files: the source
 *    ids it publishes (declaration merging, below) and the `dependsOn(...)` calls for its
 *    own reads. The module's `index.ts` imports `./keys` for that side effect, so the
 *    registrations exist as soon as anything uses the module.
 * 2. Source ids are `<module>:<thing>`: `catalogs:statuses`, `settings:staleDays`, and
 *    `<module>:any` for "any write to this module's records" (`applications:any`).
 * 3. After a write, a producer refreshes its own reads and calls `invalidateFor(source)`
 *    (`usePublish` does both). It never invalidates another module's keys directly, and
 *    never calls `invalidateQueries()` without a key.
 * 4. Reads of code that is not a module yet register in app/legacyInvalidation.ts until
 *    their area migrates. A source published by such code is declared next to its producer
 *    (`assistant:turn` in the assistant chat hook) and moves to the module's keys.ts later.
 *
 * Sources are declared by declaration merging, the way React Query's `Register` works, so
 * shared/ names no domain and a mistyped id fails to compile:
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
 * to any of them refreshes those queries. The consumer calls it at module load, in its
 * keys.ts; the producer never names its consumers. Registering the same key twice is a no-op.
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

/** Queries about one record under `root`: its detail and nested reads (`[root, 'activity', id]`). */
export const isAbout = (root: unknown, id: Id) => (query: Query) => query.queryKey[0] === root && query.queryKey.slice(1).includes(id)

export interface PublishOptions {
  /** The producer's own reads. The first one is the record's root (`[resource]`). */
  keys: readonly QueryKey[]
  /** What the write publishes. Omitted refreshes every query (legacy resources only). */
  source?: InvalidationSource
}

/**
 * The refresh a producer runs after a write: its own `keys` plus whatever registered
 * `dependsOn(source)`. Called with the id of a deleted record, it skips the queries about
 * that record under the first key: its page is still mounted and they would only 404.
 */
export function usePublish({ keys, source }: PublishOptions) {
  const qc = useQueryClient()
  return (deleted?: Id) => {
    const predicate = deleted === undefined ? undefined : (query: Query) => !isAbout(keys[0]?.[0], deleted)(query)
    if (!source) return qc.invalidateQueries({ predicate })
    // A producer may also list its own reads as dependents (so other writers refresh them):
    // each key is invalidated once.
    const unique = new Map([...keys, ...dependentsOf(source)].map((key) => [hashKey(key), key]))
    return invalidateAll(qc, [...unique.values()], predicate)
  }
}
