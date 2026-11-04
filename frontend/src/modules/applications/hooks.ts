import { keepPreviousData, useMutation, useQuery, useQueryClient, type MutationMeta, type Query } from '@tanstack/react-query'
import { invalidateAll, invalidateFor, type Id, type ListParams, type Paginated } from '../../shared/api'
import { mutationMeta } from '../../shared/feedback'
import { applicationsApi, attachmentsApi, eventsApi, type NewEvent } from './api'
import { applicationKeys, attachmentKeys, eventKeys } from './keys'
import { withStatus } from './model/status'
import type { ApplicationPayload, ApplicationStatus, JobApplication } from './model/types'

/** The timeline and the files are not paginated in the UI: far more than one application holds. */
const PER_APPLICATION = 200

/**
 * After an application or timeline write: refresh this module's reads and everything that
 * registered `dependsOn('applications')` (dashboard, bell, metrics, other modules' views).
 * `deleted` skips that application's own queries: its page is still mounted and would 404.
 */
function usePublishChange() {
  const qc = useQueryClient()
  return (deleted?: Id) => {
    const predicate =
      deleted === undefined ? undefined : (query: Query) => !(query.queryKey[0] === applicationKeys.all[0] && query.queryKey.slice(1).includes(deleted))
    return Promise.all([invalidateAll(qc, [applicationKeys.all, eventKeys.all], predicate), invalidateFor(qc, 'applications', predicate)])
  }
}

export function useApplications(params: ListParams = {}) {
  return useQuery({
    queryKey: applicationKeys.list(params),
    queryFn: () => applicationsApi.list(params),
    placeholderData: keepPreviousData,
  })
}

export function useApplication(id: Id | undefined) {
  return useQuery({
    queryKey: applicationKeys.detail(id),
    queryFn: () => applicationsApi.get(id as Id),
    enabled: id !== undefined,
  })
}

/** Creates or updates; the form renders field errors inline, so only general errors are toasted. */
export function useSaveApplication() {
  const publish = usePublishChange()
  return useMutation({
    mutationFn: (vars: { id?: Id; data: ApplicationPayload }) => applicationsApi.save(vars),
    onSuccess: () => publish(),
    meta: mutationMeta('toasts.applicationSaved', { inlineFieldErrors: true }),
  })
}

export function useDeleteApplication() {
  const publish = usePublishChange()
  return useMutation({
    mutationFn: applicationsApi.remove,
    // The deleted application's page is still mounted until the caller navigates away.
    onSuccess: (_data, id) => publish(id),
    meta: mutationMeta('toasts.applicationDeleted'),
  })
}

/** Logs the next step as done (a timeline entry) and clears it. */
export function useCompleteNextAction() {
  const publish = usePublishChange()
  return useMutation({
    mutationFn: applicationsApi.completeNextAction,
    onSuccess: () => publish(),
    meta: mutationMeta('toasts.nextActionCompleted'),
  })
}

export interface MoveVariables {
  id: Id
  status: ApplicationStatus
  title: string
}

/**
 * Changes an application's status, moving it in every cached list right away and restoring
 * them on failure. `meta` is merged over the default success toast (the board adds
 * `silentError` because it reports failures itself, and keeps the success toast).
 */
export function useMoveApplication(meta: MutationMeta = {}) {
  const qc = useQueryClient()
  const publish = usePublishChange()
  const lists = applicationKeys.lists()
  return useMutation({
    mutationFn: ({ id, status }: MoveVariables) => applicationsApi.setStatus(id, status),
    onMutate: async ({ id, status }) => {
      await qc.cancelQueries({ queryKey: lists })
      const snapshot = qc.getQueriesData<Paginated<JobApplication>>({ queryKey: lists })
      qc.setQueriesData<Paginated<JobApplication>>({ queryKey: lists }, (page) => withStatus(page, id, status))
      return { snapshot }
    },
    onError: (_error, _vars, context) => {
      for (const [key, data] of context?.snapshot ?? []) qc.setQueryData(key, data)
    },
    meta: { ...mutationMeta('toasts.statusChanged'), ...meta },
    // Not awaited: per-call callbacks (the board's error message) would wait for the refetch.
    onSettled: () => {
      void publish()
    },
  })
}

export function useApplicationEvents(application: Id) {
  const params = { application, ordering: '-date', page_size: PER_APPLICATION }
  return useQuery({ queryKey: eventKeys.list(params), queryFn: () => eventsApi.list(params), placeholderData: keepPreviousData })
}

export function useAddEvent() {
  const publish = usePublishChange()
  return useMutation({
    mutationFn: (data: NewEvent) => eventsApi.create(data),
    onSuccess: () => publish(),
    meta: mutationMeta('toasts.eventSaved', { inlineFieldErrors: true }),
  })
}

export function useDeleteEvent() {
  const publish = usePublishChange()
  return useMutation({
    mutationFn: eventsApi.remove,
    onSuccess: () => publish(),
    meta: mutationMeta('toasts.eventDeleted'),
  })
}

export function useAttachments(application: Id) {
  const params = { application, page_size: PER_APPLICATION }
  return useQuery({ queryKey: attachmentKeys.list(params), queryFn: () => attachmentsApi.list(params), placeholderData: keepPreviousData })
}

/** Uploads every file. One failing does not stop the others; the mutation fails after all ended. */
export function useUploadAttachments(application: Id) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (files: File[]) => {
      const results = await Promise.allSettled(files.map((file) => attachmentsApi.upload(file, application)))
      const failure = results.find((result) => result.status === 'rejected')
      if (failure) throw failure.reason
    },
    onSettled: () => invalidateAll(qc, [attachmentKeys.all]),
    meta: mutationMeta('toasts.filesUploaded'),
  })
}

export function useDeleteAttachment() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: attachmentsApi.remove,
    onSuccess: () => invalidateAll(qc, [attachmentKeys.all]),
    meta: mutationMeta('toasts.fileDeleted'),
  })
}
