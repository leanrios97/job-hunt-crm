import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { http } from '../shared/api/client'
import { resource, type ResourceOptions } from '../shared/api/resource'
import { buildQuery, type QueryValue } from '../shared/lib/query'
import type { TranslationKey } from '../shared/i18n/keys'
import type {
  AppSettings,
  ApplicationEvent,
  Attachment,
  CatalogItem,
  Choices,
  Company,
  Contact,
  ContactActivity,
  Conversation,
  ConversationDetail,
  ConversationLinks,
  ConversionMetrics,
  CvVariant,
  Dashboard,
  Education,
  Experience,
  Id,
  JobApplication,
  MetricsGroupBy,
  MetricsPeriod,
  NotificationList,
  Paginated,
  Profile,
  ProfileBasics,
  Project,
  Prospect,
  ProspectEvent,
  ProspectMetrics,
  RenderedCv,
  Skill,
} from './types'

type Params = Record<string, QueryValue>

/**
 * Toasts for a resource's save and delete. Saves come from forms that render field
 * errors inline, so only general errors are toasted for them.
 */
function feedback(saved: TranslationKey, deleted: TranslationKey): ResourceOptions {
  return {
    meta: {
      save: { successMessage: saved, inlineFieldErrors: true },
      delete: { successMessage: deleted },
    },
  }
}

const ENTRY_FEEDBACK = feedback('toasts.entrySaved', 'toasts.entryDeleted')

export const companies = resource<Company>('/companies', 'companies', feedback('toasts.companySaved', 'toasts.companyDeleted'))
export const contacts = resource<Contact>('/contacts', 'contacts', feedback('toasts.contactSaved', 'toasts.contactDeleted'))
export const applications = resource<JobApplication>('/applications', 'applications', feedback('toasts.applicationSaved', 'toasts.applicationDeleted'))

/**
 * Logs the next step as done on the timeline and clears it. Refreshes everything: the
 * detail, its timeline, lists, the dashboard and the bell all show the next step.
 */
export function useCompleteNextAction() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: Id) => http.post<JobApplication>(`/applications/${id}/complete-next-action/`, {}),
    onSuccess: () => qc.invalidateQueries(),
    meta: { successMessage: 'toasts.nextActionCompleted' },
  })
}
export const events = resource<ApplicationEvent>('/events', 'events', feedback('toasts.eventSaved', 'toasts.eventDeleted'))
export const attachments = resource<Attachment>('/attachments', 'attachments', feedback('toasts.saved', 'toasts.fileDeleted'))

/** Uploads a file; without an application it only belongs to a chat conversation. */
export function uploadAttachment(file: File, application?: Id) {
  const form = new FormData()
  form.append('file', file)
  if (application !== undefined) form.append('application', String(application))
  return http.upload<Attachment>('/attachments/', form)
}

export function deleteAttachment(id: Id) {
  return http.delete(`/attachments/${id}/`)
}

/** Uploads every file. One failing does not stop the others; the mutation fails after all ended. */
export function useUploadAttachments(application: Id) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (files: File[]) => {
      const results = await Promise.allSettled(files.map((file) => uploadAttachment(file, application)))
      const failure = results.find((result) => result.status === 'rejected')
      if (failure) throw failure.reason
    },
    onSettled: () => qc.invalidateQueries({ queryKey: ['attachments'] }),
    meta: { successMessage: 'toasts.filesUploaded' },
  })
}

export const prospects = resource<Prospect>('/prospects', 'prospects', feedback('toasts.prospectSaved', 'toasts.prospectDeleted'))

/** A prospect's timeline (nested under the prospect, newest first). */
export function useProspectEvents(id: Id) {
  return useQuery({
    queryKey: ['prospects', 'events', id],
    queryFn: () => http.get<ProspectEvent[]>(`/prospects/${id}/events/`),
  })
}

export function useAddProspectEvent(id: Id) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (data: Pick<ProspectEvent, 'date' | 'event_type' | 'description'>) =>
      http.post<ProspectEvent>(`/prospects/${id}/events/`, data),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['prospects'] }),
    meta: { successMessage: 'toasts.prospectEventAdded', inlineFieldErrors: true },
  })
}

/**
 * Moves a prospect along its cadence (`mark-sent`, `follow-up`, `reply`, `call`, `close`).
 * Refreshes everything: lists, the timeline, the bell and the metrics all depend on it.
 */
export function useProspectTransition(id: Id) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ path, data }: { path: string; data: { date?: string; close_reason?: string } }) =>
      http.post<Prospect>(`/prospects/${id}/${path}/`, data),
    onSuccess: () => qc.invalidateQueries(),
    meta: { successMessage: 'toasts.prospectUpdated' },
  })
}

/** Creates (or returns the already linked) application for a prospect. */
export function useConvertProspect(id: Id) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (positionTitle: string) =>
      http.post<JobApplication>(`/prospects/${id}/convert/`, { position_title: positionTitle }),
    onSuccess: () => qc.invalidateQueries(),
    meta: { successMessage: 'toasts.prospectConverted' },
  })
}
export const cvVariants = resource<CvVariant>('/cv-variants', 'cv-variants', feedback('toasts.cvVariantSaved', 'toasts.cvVariantDeleted'))
export const experiences = resource<Experience>('/profile/experiences', 'experiences', ENTRY_FEEDBACK)
export const education = resource<Education>('/profile/education', 'education', ENTRY_FEEDBACK)
export const skills = resource<Skill>('/profile/skills', 'skills', ENTRY_FEEDBACK)
export const projects = resource<Project>('/profile/projects', 'projects', ENTRY_FEEDBACK)

/**
 * Option catalogs (statuses, sources, stages, event types) for every form, filter, badge
 * and the board. They only change from Settings, whose mutations invalidate every query,
 * so the cache never goes stale on its own.
 */
export function useChoices() {
  return useQuery({
    queryKey: ['choices'],
    queryFn: () => http.get<Choices>('/choices/'),
    staleTime: Infinity,
  })
}

export type CatalogKind = 'statuses' | 'sources' | 'stages'

/**
 * Settings CRUD for one catalog. Every change invalidates all queries: labels, colors and
 * flags show up in choices, badges, the board, the dashboard and the stale rule.
 */
export function catalogResource<T extends CatalogItem>(kind: CatalogKind) {
  const path = `/settings/${kind}`
  // The editor shows every failure next to the affected row, so errors are not toasted.
  const useInvalidatingMutation = <V, R>(mutationFn: (vars: V) => Promise<R>, successMessage: TranslationKey) => {
    const qc = useQueryClient()
    // Settled, not only on success: a failed reorder or a 409 means the list on screen is
    // out of date, so reload it either way.
    return useMutation({ mutationFn, onSettled: () => qc.invalidateQueries(), meta: { successMessage, silentError: true } })
  }
  return {
    useList() {
      return useQuery({ queryKey: ['settings', kind], queryFn: () => http.get<T[]>(`${path}/`) })
    },
    useCreate() {
      return useInvalidatingMutation((data: Partial<T>) => http.post<T>(`${path}/`, data), 'toasts.catalogItemCreated')
    },
    useUpdate() {
      return useInvalidatingMutation(
        ({ id, data }: { id: Id; data: Partial<T> }) => http.patch<T>(`${path}/${id}/`, data),
        'toasts.catalogItemUpdated',
      )
    },
    useDelete() {
      return useInvalidatingMutation((id: Id) => http.delete(`${path}/${id}/`), 'toasts.catalogItemDeleted')
    },
    useReorder() {
      return useInvalidatingMutation((ids: Id[]) => http.post<T[]>(`${path}/reorder/`, { ids }), 'toasts.catalogReordered')
    },
  }
}


export function useAppSettings() {
  return useQuery({ queryKey: ['settings', 'app'], queryFn: () => http.get<AppSettings>('/settings/') })
}

/** The stale threshold drives is_stale, filters, the dashboard and notifications: refresh all. */
export function useSaveAppSettings() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (data: AppSettings) => http.patch<AppSettings>('/settings/', data),
    onSuccess: () => qc.invalidateQueries(),
    meta: { successMessage: 'toasts.settingsSaved', inlineFieldErrors: true },
  })
}

export function useDashboard() {
  return useQuery({ queryKey: ['dashboard'], queryFn: () => http.get<Dashboard>('/dashboard/') })
}

/** Conversion funnel per source or CV variant. Keeps the last table on screen while switching. */
export function useConversionMetrics(period: MetricsPeriod, groupBy: MetricsGroupBy) {
  return useQuery({
    queryKey: ['metrics', 'conversion', period, groupBy],
    queryFn: () => http.get<ConversionMetrics>(`/metrics/conversion/${buildQuery({ period, group_by: groupBy })}`),
    placeholderData: keepPreviousData,
  })
}

/** Outreach results per segment and channel. Keeps the last tables on screen while switching. */
export function useProspectMetrics(period: MetricsPeriod) {
  return useQuery({
    queryKey: ['metrics', 'prospects', period],
    queryFn: () => http.get<ProspectMetrics>(`/metrics/prospects/${buildQuery({ period })}`),
    placeholderData: keepPreviousData,
  })
}

export function useContactActivity(id: Id | undefined) {
  return useQuery({
    queryKey: ['contacts', 'activity', id],
    queryFn: () => http.get<ContactActivity>(`/contacts/${id}/activity/`),
    enabled: id !== undefined,
  })
}

export function useProfile() {
  return useQuery({ queryKey: ['profile'], queryFn: () => http.get<Profile>('/profile/') })
}

export function useSaveProfile() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (data: ProfileBasics) => http.put<Profile>('/profile/', data),
    onSuccess: (profile) => qc.setQueryData(['profile'], profile),
    meta: { successMessage: 'toasts.profileSaved', inlineFieldErrors: true },
  })
}

export function useRenderedCv(id: Id | undefined) {
  return useQuery({
    queryKey: ['cv-variants', 'render', id],
    queryFn: () => http.get<RenderedCv>(`/cv-variants/${id}/render/`),
    enabled: id !== undefined,
  })
}

/** Fetches every option for small lookup selects (companies, contacts). */
export const ALL = { page_size: 500 } as const

const NOTIFICATIONS_KEY = ['notifications']

/**
 * Notifications for the navbar bell. Listing also generates the due ones on the backend.
 * Application and event mutations call `invalidateQueries()` with no key, which refreshes
 * this too, so registering contact clears the bell without waiting for the next poll.
 */
export function useNotifications() {
  return useQuery({
    queryKey: NOTIFICATIONS_KEY,
    queryFn: () => http.get<NotificationList>('/notifications/'),
    refetchInterval: 60_000,
  })
}

function useNotificationAction<V>(mutationFn: (vars: V) => Promise<unknown>, successMessage?: TranslationKey) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn,
    onSuccess: () => qc.invalidateQueries({ queryKey: NOTIFICATIONS_KEY }),
    // Marking one as read happens on every click through, so only failures are reported.
    meta: { successMessage },
  })
}

export function useMarkNotificationRead() {
  return useNotificationAction((id: Id) => http.post(`/notifications/${id}/read/`, {}))
}

export function useDismissNotification() {
  return useNotificationAction((id: Id) => http.post(`/notifications/${id}/dismiss/`, {}), 'toasts.notificationDismissed')
}

export function useMarkAllNotificationsRead() {
  return useNotificationAction<void>(() => http.post('/notifications/read-all/', {}), 'toasts.allNotificationsRead')
}

/** Query key of the conversations list (each assistant turn moves its conversation to the top). */
export const CONVERSATIONS_KEY = ['assistant-conversations']
const CONVERSATIONS_PATH = '/assistant/conversations'
const conversationPath = (threadId: string) => `${CONVERSATIONS_PATH}/${encodeURIComponent(threadId)}/`

/** Assistant conversations, most recent activity first (filters: search, application, company, contact). */
export function useConversations(params: Params = {}) {
  return useQuery({
    queryKey: [...CONVERSATIONS_KEY, 'list', params],
    queryFn: () => http.get<Paginated<Conversation>>(`${CONVERSATIONS_PATH}/${buildQuery(params)}`),
    placeholderData: keepPreviousData,
  })
}

/** One conversation with its history (read on demand, right before opening it). */
export function fetchConversation(threadId: string) {
  return http.get<ConversationDetail>(conversationPath(threadId))
}

export function useUpdateConversation() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ threadId, data }: { threadId: string; data: Partial<Pick<Conversation, 'title'> & ConversationLinks> }) =>
      http.patch<Conversation>(conversationPath(threadId), data),
    onSuccess: () => qc.invalidateQueries({ queryKey: CONVERSATIONS_KEY }),
    meta: { successMessage: 'toasts.conversationUpdated', inlineFieldErrors: true },
  })
}

/** `onDeleted` runs before the lists refetch (e.g. to leave a page the delete emptied). */
export function useDeleteConversation(onDeleted?: () => void) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (threadId: string) => http.delete(conversationPath(threadId)),
    onSuccess: () => {
      onDeleted?.()
      return qc.invalidateQueries({ queryKey: CONVERSATIONS_KEY })
    },
    // The confirmation dialog explains failures itself (e.g. a reply still streaming).
    meta: { successMessage: 'toasts.conversationDeleted', silentError: true },
  })
}
