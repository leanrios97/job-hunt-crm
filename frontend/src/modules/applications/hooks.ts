import { keepPreviousData, useMutation, useQuery, useQueryClient, type MutationMeta, type Query } from '@tanstack/react-query'
import { invalidateAll, usePublish, type Id, type ListParams, type Paginated } from '../../shared/api'
import { mutationMeta } from '../../shared/feedback'
import i18n from '../../shared/i18n'
import { settleAll } from '../../shared/lib'
import { applicationsApi, attachmentsApi, eventsApi, type NewEvent } from './api'
import { cachedStatus, withStatus } from './cache'
import { applicationKeys, attachmentKeys, eventKeys } from './keys'
import type { ApplicationPayload, ApplicationStatus, JobApplication } from './model/types'

/** The timeline and the files are not paginated in the UI: far more than one application holds. */
const PER_APPLICATION = 200

/** Files uploaded at the same time; the rest wait for a free slot. */
const UPLOAD_CONCURRENCY = 3

/** Every status move, so a settling move can tell whether others are still in flight. */
const MOVE_KEY = [...applicationKeys.all, 'move'] as const

/**
 * After an application or timeline write: refresh this module's reads and everything that
 * registered `dependsOn('applications:any')` (dashboard, bell, metrics, other modules' views).
 * Attachments are left out: no application or event payload carries attachment fields.
 */
function usePublishChange() {
  return usePublish({ keys: [applicationKeys.all, eventKeys.all], source: 'applications:any' })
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

/** Attachment lists of one application (`attachmentKeys.list({ application, ... })`). */
const isAttachmentListOf = (application: Id) => (query: Query) =>
  (query.queryKey[2] as { application?: unknown } | undefined)?.application === application

export function useDeleteApplication() {
  const qc = useQueryClient()
  const publish = usePublishChange()
  return useMutation({
    mutationFn: applicationsApi.remove,
    // The deleted application's page is still mounted until the caller navigates away. Its
    // files go with it on the backend, so its cached file list is refreshed too.
    onSuccess: (_data, id) => Promise.all([publish(id), invalidateAll(qc, [attachmentKeys.lists()], isAttachmentListOf(id))]),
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
 * Changes an application's status, moving it in every cached list right away. `meta` is
 * merged over the default success toast (the board adds `silentError` because it reports
 * failures itself, and keeps the success toast).
 *
 * Several moves can be in flight (cards dragged in a row): a failure puts back only its own
 * card, and the refresh waits for the last move to settle, so a refetch never brings back a
 * card another pending move already placed.
 */
export function useMoveApplication(meta: MutationMeta = {}) {
  const qc = useQueryClient()
  const publish = usePublishChange()
  const lists = applicationKeys.lists()
  return useMutation({
    mutationKey: MOVE_KEY,
    mutationFn: ({ id, status }: MoveVariables) => applicationsApi.setStatus(id, status),
    onMutate: async ({ id, status }) => {
      await qc.cancelQueries({ queryKey: lists })
      const previous = cachedStatus(qc.getQueriesData<Paginated<JobApplication>>({ queryKey: lists }), id)
      qc.setQueriesData<Paginated<JobApplication>>({ queryKey: lists }, (page) => withStatus(page, id, status))
      return { previous }
    },
    onError: (_error, { id }, context) => {
      const previous = context?.previous
      if (previous !== undefined) qc.setQueriesData<Paginated<JobApplication>>({ queryKey: lists }, (page) => withStatus(page, id, previous))
    },
    meta: { ...mutationMeta('toasts.statusChanged'), ...meta },
    // Still counted as in flight here, so 1 means this is the last move. Not awaited: per-call
    // callbacks (the board's error message) would wait for the refetch.
    onSettled: () => {
      if (qc.isMutating({ mutationKey: MOVE_KEY }) <= 1) void publish()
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

/** One error for a batch: how many files failed, which ones, and the first reason. */
function uploadError(files: readonly File[], results: readonly PromiseSettledResult<unknown>[]): Error | null {
  const failed = results.flatMap((result, i) => (result.status === 'rejected' ? [{ file: files[i], reason: result.reason as unknown }] : []))
  if (!failed.length) return null
  const summary = i18n.t('applications.uploadFailed', {
    failed: failed.length,
    total: files.length,
    names: failed.map((f) => f.file.name).join(', '),
  })
  const reason = failed[0].reason instanceof Error ? failed[0].reason.message : ''
  return new Error(reason ? `${summary} ${reason}` : summary)
}

/**
 * Uploads every file, a few at a time. One failing does not stop the others; the mutation
 * fails after all ended, naming the files that did not make it.
 */
export function useUploadAttachments(application: Id) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (files: File[]) => {
      const error = uploadError(files, await settleAll(files, UPLOAD_CONCURRENCY, (file) => attachmentsApi.upload(file, application)))
      if (error) throw error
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
