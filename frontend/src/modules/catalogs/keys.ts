import type { CatalogKind } from './model/types'

declare module '../../shared/api/invalidation' {
  interface InvalidationSources {
    'catalogs:statuses': true
    'catalogs:sources': true
    'catalogs:stages': true
  }
}

export const catalogKeys = {
  all: ['catalogs'] as const,
  list: (kind: CatalogKind) => ['catalogs', kind] as const,
}

/** The registry source a change to this catalog publishes (consumers `dependsOn` it). */
export const catalogSource = (kind: CatalogKind) => `catalogs:${kind}` as const
