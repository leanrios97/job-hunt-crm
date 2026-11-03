import { useMutation, useQueryClient, type MutationMeta } from '@tanstack/react-query'
import { http } from '../../api/client'
import type { ApplicationStatus, Id, JobApplication, Paginated } from '../../api/types'

const LIST_KEY = ['applications', 'list']

export interface MoveVariables {
  id: Id
  status: ApplicationStatus
  title: string
}

/**
 * PATCHes an application's status, moving it in every cached list right away and restoring
 * them on failure. `meta` drives the toasts (the board reports failures itself).
 */
export function useMoveApplication(meta: MutationMeta = { successMessage: 'toasts.statusChanged' }) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, status }: MoveVariables) => http.patch<JobApplication>(`/applications/${id}/`, { status }),
    onMutate: async ({ id, status }) => {
      await qc.cancelQueries({ queryKey: LIST_KEY })
      const snapshot = qc.getQueriesData<Paginated<JobApplication>>({ queryKey: LIST_KEY })
      qc.setQueriesData<Paginated<JobApplication>>({ queryKey: LIST_KEY }, (old) =>
        old ? { ...old, results: old.results.map((a) => (a.id === id ? { ...a, status } : a)) } : old,
      )
      return { snapshot }
    },
    onError: (_error, _vars, context) => {
      for (const [key, data] of context?.snapshot ?? []) qc.setQueryData(key, data)
    },
    // Detail, dashboard and the timeline (a status change adds an event) all depend on this.
    // Not awaited: per-call callbacks (the error message) would otherwise wait for the refetch.
    meta,
    onSettled: () => {
      void qc.invalidateQueries()
    },
  })
}
