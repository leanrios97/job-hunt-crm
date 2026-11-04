import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { invalidateAll, invalidateFor, type Id } from '../../shared/api'
import { mutationMeta } from '../../shared/feedback'
import type { TranslationKey } from '../../shared/i18n'
import { catalogApi, choicesApi } from './api'
import { catalogKeys, catalogSource, choicesKeys } from './keys'
import { localizeChoices } from './model/choices'
import type { AnyCatalogItem, CatalogKind } from './model/types'

export function useCatalog(kind: CatalogKind) {
  return useQuery({ queryKey: catalogKeys.list(kind), queryFn: catalogApi(kind).list })
}

/**
 * A catalog mutation. Settled, not only on success: a failed reorder or a 409 means the
 * list on screen is out of date, so it reloads either way, and so does whatever registered
 * as depending on this catalog. Errors are shown next to the affected row by the editor,
 * so they are not toasted.
 */
function useCatalogMutation<V, R>(kind: CatalogKind, mutationFn: (vars: V) => Promise<R>, successMessage: TranslationKey) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn,
    onSettled: () => Promise.all([invalidateAll(qc, [catalogKeys.list(kind)]), invalidateFor(qc, catalogSource(kind))]),
    meta: mutationMeta(successMessage, { silentError: true }),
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

/**
 * `/api/choices/` with labels resolved for the active UI language. The catalogs only change
 * from Settings, whose mutations refresh this key through the registry (keys.ts), so the
 * cache never goes stale on its own.
 */
export function useLocalizedChoices() {
  const query = useQuery({ queryKey: choicesKeys.all, queryFn: choicesApi.get, staleTime: Infinity })
  const { i18n } = useTranslation()
  const lng = i18n.resolvedLanguage
  const data = useMemo(() => (query.data ? localizeChoices(query.data, lng) : undefined), [query.data, lng])
  return { ...query, data }
}
