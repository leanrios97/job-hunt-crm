import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { createQueryKeys, http } from '../shared/api'
import { resource, type ResourceOptions } from '../shared/api/resource'
import { mutationMeta } from '../shared/feedback'
import { buildQuery, type QueryValue } from '../shared/lib'
import type { TranslationKey } from '../shared/i18n'
import type { Attachment, JobApplication } from '../modules/applications'
import type {
  Choices,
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

/** Keys of legacy reads that other modules' changes refresh (registered in app/legacyInvalidation). */
export const choicesKeys = createQueryKeys('choices')
export const dashboardKeys = createQueryKeys('dashboard')
export const metricsKeys = createQueryKeys('metrics')
export const notificationKeys = createQueryKeys('notifications')

/**
 * Toasts for a resource's save and delete. Saves come from forms that render field
 * errors inline, so only general errors are toasted for them.
 */
function feedback(saved: TranslationKey, deleted: TranslationKey): ResourceOptions {
  return {
    meta: {
      save: mutationMeta(saved, { inlineFieldErrors: true }),
      delete: mutationMeta(deleted),
    },
  }
}

const ENTRY_FEEDBACK = feedback('toasts.entrySaved', 'toasts.entryDeleted')

/** @deprecated Import from modules/companies; this re-export goes when the companies pages move there. */
export { companies } from '../modules/companies'

/** @deprecated Import from shared/api; this re-export goes as the modules that use it migrate. */
export { ALL } from '../shared/api'

export const contacts = resource<Contact>('/contacts', 'contacts', feedback('toasts.contactSaved', 'toasts.contactDeleted'))
/**
 * A file sent in an assistant chat: stored without an application, so it only belongs to
 * the conversation. (An application's own files go through modules/applications.)
 */
export function uploadAttachment(file: File) {
  const form = new FormData()
  form.append('file', file)
  return http.upload<Attachment>('/attachments/', form)
}

export function deleteAttachment(id: Id) {
  return http.delete(`/attachments/${id}/`)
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
 * and the board. They only change from Settings, whose catalog mutations refresh this key
 * through the invalidation registry, so the cache never goes stale on its own.
 */
export function useChoices() {
  return useQuery({
    queryKey: choicesKeys.all,
    queryFn: () => http.get<Choices>('/choices/'),
    staleTime: Infinity,
  })
}

export function useDashboard() {
  return useQuery({ queryKey: dashboardKeys.all, queryFn: () => http.get<Dashboard>('/dashboard/') })
}

/** Conversion funnel per source or CV variant. Keeps the last table on screen while switching. */
export function useConversionMetrics(period: MetricsPeriod, groupBy: MetricsGroupBy) {
  return useQuery({
    queryKey: metricsKeys.scope('conversion', period, groupBy),
    queryFn: () => http.get<ConversionMetrics>(`/metrics/conversion/${buildQuery({ period, group_by: groupBy })}`),
    placeholderData: keepPreviousData,
  })
}

/** Outreach results per segment and channel. Keeps the last tables on screen while switching. */
export function useProspectMetrics(period: MetricsPeriod) {
  return useQuery({
    queryKey: metricsKeys.scope('prospects', period),
    queryFn: () => http.get<ProspectMetrics>(`/metrics/prospects/${buildQuery({ period })}`),
    placeholderData: keepPreviousData,
  })
}

export function useContactActivity(id: Id | undefined) {
  return useQuery({
    queryKey: contacts.keys.scope('activity', id),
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

/**
 * Notifications for the navbar bell. Listing also generates the due ones on the backend.
 * Application and event writes refresh it through the invalidation registry, so registering
 * contact clears the bell without waiting for the next poll.
 */
export function useNotifications() {
  return useQuery({
    queryKey: notificationKeys.all,
    queryFn: () => http.get<NotificationList>('/notifications/'),
    refetchInterval: 60_000,
  })
}

function useNotificationAction<V>(mutationFn: (vars: V) => Promise<unknown>, successMessage?: TranslationKey) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn,
    onSuccess: () => qc.invalidateQueries({ queryKey: notificationKeys.all }),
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
