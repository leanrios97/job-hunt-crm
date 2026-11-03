import { keepPreviousData, useMutation, useQuery, useQueryClient, type MutationMeta, type QueryKey } from '@tanstack/react-query'
import { buildQuery, type QueryValue } from '../lib/query'
import { http } from './client'
import { createQueryKeys } from './queryKeys'
import type { Id, Paginated } from './types'

export type ListParams = Record<string, QueryValue>

export interface ResourceOptions {
  /** Toast meta applied to every save/delete of this resource (callers can override it). */
  meta?: { save?: MutationMeta; delete?: MutationMeta }
  /**
   * Keys refreshed after a save or delete. Omitted means every query, because most
   * resources feed the dashboard, the bell and other lists.
   */
  invalidates?: QueryKey[]
}

export interface MutationOptions {
  meta?: MutationMeta
}

/** Generic list/detail/save/delete hooks for a DRF ModelViewSet resource. */
export function resource<T extends { id: Id }>(path: string, key: string, options: ResourceOptions = {}) {
  const keys = createQueryKeys<ListParams>(key)

  function useInvalidate() {
    const qc = useQueryClient()
    return () =>
      options.invalidates
        ? Promise.all(options.invalidates.map((queryKey) => qc.invalidateQueries({ queryKey })))
        : qc.invalidateQueries()
  }

  return {
    keys,
    useList(params: ListParams = {}) {
      return useQuery({
        queryKey: keys.list(params),
        queryFn: () => http.get<Paginated<T>>(`${path}/${buildQuery(params)}`),
        placeholderData: keepPreviousData,
      })
    },
    useDetail(id: Id | undefined) {
      return useQuery({
        queryKey: keys.detail(id),
        queryFn: () => http.get<T>(`${path}/${id}/`),
        enabled: id !== undefined,
      })
    },
    useSave(mutationOptions: MutationOptions = {}) {
      const invalidate = useInvalidate()
      return useMutation({
        mutationFn: ({ id, data }: { id?: Id; data: Partial<T> }) =>
          id ? http.patch<T>(`${path}/${id}/`, data) : http.post<T>(`${path}/`, data),
        onSuccess: invalidate,
        meta: { ...options.meta?.save, ...mutationOptions.meta },
      })
    },
    useDelete(mutationOptions: MutationOptions = {}) {
      const invalidate = useInvalidate()
      return useMutation({
        mutationFn: (id: Id) => http.delete(`${path}/${id}/`),
        onSuccess: invalidate,
        meta: { ...options.meta?.delete, ...mutationOptions.meta },
      })
    },
  }
}
