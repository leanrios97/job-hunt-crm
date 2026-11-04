import { useMutation, useQuery, useQueryClient, type QueryKey } from '@tanstack/react-query'
import type { Id } from '../../shared/api'
import type { TranslationKey } from '../../shared/i18n/keys'
import { catalogApi } from './api'
import type { AnyCatalogItem, CatalogKind } from './model/types'

export const catalogKeys = {
  all: ['catalogs'] as const,
  list: (kind: CatalogKind) => ['catalogs', kind] as const,
}

/** `/api/choices/` (every form, filter, badge and the board read catalogs through it). */
const CHOICES_KEY = ['choices']

/**
 * What else a catalog change shows up in, besides its own list and the choices.
 * Status flags drive the stale rule (application lists, dashboard, bell) and the funnel;
 * sources and stages are grouped by in the metrics.
 */
const DEPENDENTS: Record<CatalogKind, QueryKey[]> = {
  statuses: [['applications'], ['dashboard'], ['notifications'], ['metrics']],
  sources: [['metrics']],
  stages: [['metrics']],
}

/** Every key a change to this catalog invalidates (scoped, never the whole cache). */
export function catalogInvalidations(kind: CatalogKind): QueryKey[] {
  return [catalogKeys.list(kind), CHOICES_KEY, ...DEPENDENTS[kind]]
}

export function useCatalog(kind: CatalogKind) {
  return useQuery({ queryKey: catalogKeys.list(kind), queryFn: catalogApi(kind).list })
}

/**
 * A catalog mutation. Settled, not only on success: a failed reorder or a 409 means the
 * list on screen is out of date, so it reloads either way. Errors are shown next to the
 * affected row by the editor, so they are not toasted.
 */
function useCatalogMutation<V, R>(kind: CatalogKind, mutationFn: (vars: V) => Promise<R>, successMessage: TranslationKey) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn,
    onSettled: () => Promise.all(catalogInvalidations(kind).map((queryKey) => qc.invalidateQueries({ queryKey }))),
    meta: { successMessage, silentError: true },
  })
}

export function useCreateCatalogItem(kind: CatalogKind) {
  return useCatalogMutation(kind, (data: Partial<AnyCatalogItem>) => catalogApi(kind).create(data), 'toasts.catalogItemCreated')
}

export function useUpdateCatalogItem(kind: CatalogKind) {
  return useCatalogMutation(
    kind,
    ({ id, data }: { id: Id; data: Partial<AnyCatalogItem> }) => catalogApi(kind).update(id, data),
    'toasts.catalogItemUpdated',
  )
}

export function useDeleteCatalogItem(kind: CatalogKind) {
  return useCatalogMutation(kind, (id: Id) => catalogApi(kind).remove(id), 'toasts.catalogItemDeleted')
}

export function useReorderCatalog(kind: CatalogKind) {
  return useCatalogMutation(kind, (ids: Id[]) => catalogApi(kind).reorder(ids), 'toasts.catalogReordered')
}
