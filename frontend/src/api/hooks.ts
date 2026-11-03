import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { buildQuery, type QueryValue } from '../lib/query'
import { http } from './client'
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

/** Generic list/detail/save/delete hooks for a DRF ModelViewSet resource. */
function resource<T extends { id: Id }>(path: string, key: string) {
  return {
    useList(params: Params = {}) {
      return useQuery({
        queryKey: [key, 'list', params],
        queryFn: () => http.get<Paginated<T>>(`${path}/${buildQuery(params)}`),
        placeholderData: keepPreviousData,
      })
    },
    useDetail(id: Id | undefined) {
      return useQuery({
        queryKey: [key, 'detail', id],
        queryFn: () => http.get<T>(`${path}/${id}/`),
        enabled: id !== undefined,
      })
    },
    useSave() {
      const qc = useQueryClient()
      return useMutation({
        mutationFn: ({ id, data }: { id?: Id; data: Partial<T> }) =>
          id ? http.patch<T>(`${path}/${id}/`, data) : http.post<T>(`${path}/`, data),
        onSuccess: () => qc.invalidateQueries(),
      })
    },
    useDelete() {
      const qc = useQueryClient()
      return useMutation({
        mutationFn: (id: Id) => http.delete(`${path}/${id}/`),
        onSuccess: () => qc.invalidateQueries(),
      })
    },
  }
}

export const companies = resource<Company>('/companies', 'companies')
export const contacts = resource<Contact>('/contacts', 'contacts')
export const applications = resource<JobApplication>('/applications', 'applications')

/**
 * Logs the next step as done on the timeline and clears it. Refreshes everything: the
 * detail, its timeline, lists, the dashboard and the bell all show the next step.
 */
export function useCompleteNextAction() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: Id) => http.post<JobApplication>(`/applications/${id}/complete-next-action/`, {}),
    onSuccess: () => qc.invalidateQueries(),
  })
}
export const events = resource<ApplicationEvent>('/events', 'events')
export const attachments = resource<Attachment>('/attachments', 'attachments')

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
  })
}

export const prospects = resource<Prospect>('/prospects', 'prospects')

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
  })
}

/** Creates (or returns the already linked) application for a prospect. */
export function useConvertProspect(id: Id) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (positionTitle: string) =>
      http.post<JobApplication>(`/prospects/${id}/convert/`, { position_title: positionTitle }),
    onSuccess: () => qc.invalidateQueries(),
  })
}
export const cvVariants = resource<CvVariant>('/cv-variants', 'cv-variants')
export const experiences = resource<Experience>('/profile/experiences', 'experiences')
export const education = resource<Education>('/profile/education', 'education')
export const skills = resource<Skill>('/profile/skills', 'skills')
export const projects = resource<Project>('/profile/projects', 'projects')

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
  const useInvalidatingMutation = <V, R>(mutationFn: (vars: V) => Promise<R>) => {
    const qc = useQueryClient()
    // Settled, not only on success: a failed reorder or a 409 means the list on screen is
    // out of date, so reload it either way.
    return useMutation({ mutationFn, onSettled: () => qc.invalidateQueries() })
  }
  return {
    useList() {
      return useQuery({ queryKey: ['settings', kind], queryFn: () => http.get<T[]>(`${path}/`) })
    },
    useCreate() {
      return useInvalidatingMutation((data: Partial<T>) => http.post<T>(`${path}/`, data))
    },
    useUpdate() {
      return useInvalidatingMutation(({ id, data }: { id: Id; data: Partial<T> }) => http.patch<T>(`${path}/${id}/`, data))
    },
    useDelete() {
      return useInvalidatingMutation((id: Id) => http.delete(`${path}/${id}/`))
    },
    useReorder() {
      return useInvalidatingMutation((ids: Id[]) => http.post<T[]>(`${path}/reorder/`, { ids }))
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

function useNotificationAction<V>(mutationFn: (vars: V) => Promise<unknown>) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn,
    onSuccess: () => qc.invalidateQueries({ queryKey: NOTIFICATIONS_KEY }),
  })
}

export function useMarkNotificationRead() {
  return useNotificationAction((id: Id) => http.post(`/notifications/${id}/read/`, {}))
}

export function useDismissNotification() {
  return useNotificationAction((id: Id) => http.post(`/notifications/${id}/dismiss/`, {}))
}

export function useMarkAllNotificationsRead() {
  return useNotificationAction<void>(() => http.post('/notifications/read-all/', {}))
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
  })
}
