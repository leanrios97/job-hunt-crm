import { createQueryKeys, dependsOn } from '../../shared/api'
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

/** `/api/choices/`, the read-only view of every catalog that forms, filters and badges use. */
export const choicesKeys = createQueryKeys('choices')

/** The registry source a change to this catalog publishes (consumers `dependsOn` it). */
export const catalogSource = (kind: CatalogKind) => `catalogs:${kind}` as const

// The choices are built from every catalog.
dependsOn(['catalogs:statuses', 'catalogs:sources', 'catalogs:stages'], [choicesKeys.all])
