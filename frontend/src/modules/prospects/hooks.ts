import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { invalidateFor, usePublish, type Id, type ListParams } from '../../shared/api'
import { mutationMeta } from '../../shared/feedback'
import { prospectsApi, type TransitionData } from './api'
import { prospectEventsKey, prospectKeys } from './keys'
import type { NewProspectEvent } from './model/types'

/**
 * After any prospect write: refresh this module's reads (lists, details, timelines) and
 * whatever registered `dependsOn('prospects:any')` (the bell's follow-ups, the outreach
 * metrics). Called with a deleted id, it skips that prospect's own queries.
 */
function usePublishChange() {
  return usePublish({ keys: [prospectKeys.all], source: 'prospects:any' })
}

export function useProspects(params: ListParams = {}) {
  return useQuery({ queryKey: prospectKeys.list(params), queryFn: () => prospectsApi.list(params), placeholderData: keepPreviousData })
}

export function useProspect(id: Id | undefined) {
  return useQuery({ queryKey: prospectKeys.detail(id), queryFn: () => prospectsApi.get(id as Id), enabled: id !== undefined })
}

/** Creates or updates; the form renders field errors inline, so only general errors are toasted. */
export function useSaveProspect() {
  const publish = usePublishChange()
  return useMutation({
    mutationFn: prospectsApi.save,
    onSuccess: () => publish(),
    meta: mutationMeta('toasts.prospectSaved', { inlineFieldErrors: true }),
  })
}

export function useDeleteProspect() {
  const publish = usePublishChange()
  return useMutation({
    mutationFn: prospectsApi.remove,
    // The deleted prospect's page is still mounted until the caller navigates away.
    onSuccess: (_data, id) => publish(id),
    meta: mutationMeta('toasts.prospectDeleted'),
  })
}

/** A prospect's timeline (nested under the prospect, newest first). */
export function useProspectEvents(id: Id) {
  return useQuery({ queryKey: prospectEventsKey(id), queryFn: () => prospectsApi.events(id) })
}

export function useAddProspectEvent(id: Id) {
  const publish = usePublishChange()
  return useMutation({
    mutationFn: (data: NewProspectEvent) => prospectsApi.addEvent(id, data),
    onSuccess: () => publish(),
    meta: mutationMeta('toasts.prospectEventAdded', { inlineFieldErrors: true }),
  })
}

/** Moves a prospect along its cadence; the dates, the next step and the timeline change with it. */
export function useProspectTransition(id: Id) {
  const publish = usePublishChange()
  return useMutation({
    mutationFn: ({ path, data }: { path: string; data: TransitionData }) => prospectsApi.transition(id, path, data),
    onSuccess: () => publish(),
    meta: mutationMeta('toasts.prospectUpdated'),
  })
}

/**
 * Creates (or returns the already linked) application for a prospect. Both sides change:
 * the prospect closes as converted, and an application appears wherever applications show.
 */
export function useConvertProspect(id: Id) {
  const qc = useQueryClient()
  const publish = usePublishChange()
  return useMutation({
    mutationFn: (positionTitle: string) => prospectsApi.convert(id, positionTitle),
    onSuccess: () => Promise.all([publish(), invalidateFor(qc, 'applications:any')]),
    meta: mutationMeta('toasts.prospectConverted'),
  })
}
