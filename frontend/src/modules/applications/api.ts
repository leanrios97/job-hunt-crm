import { http, type Id, type ListParams, type Paginated } from '../../shared/api'
import { buildQuery } from '../../shared/lib'
import type { ApplicationEvent, ApplicationPayload, ApplicationStatus, Attachment, JobApplication } from './model/types'

/** HTTP adapter for applications: the only code that calls their endpoints. */
export const applicationsApi = {
  list: (params: ListParams) => http.get<Paginated<JobApplication>>(`/applications/${buildQuery(params)}`),
  get: (id: Id) => http.get<JobApplication>(`/applications/${id}/`),
  save: ({ id, data }: { id?: Id; data: ApplicationPayload }) =>
    id ? http.patch<JobApplication>(`/applications/${id}/`, data) : http.post<JobApplication>('/applications/', data),
  remove: (id: Id) => http.delete(`/applications/${id}/`),
  /** The backend validates the catalog value and records the change on the timeline. */
  setStatus: (id: Id, status: ApplicationStatus) => http.patch<JobApplication>(`/applications/${id}/`, { status }),
  /** Logs the next step as done on the timeline and clears it. */
  completeNextAction: (id: Id) => http.post<JobApplication>(`/applications/${id}/complete-next-action/`, {}),
}

export type NewEvent = Pick<ApplicationEvent, 'application' | 'date' | 'event_type' | 'contact' | 'description'>

/** An application's timeline (`/api/events/`). */
export const eventsApi = {
  list: (params: ListParams) => http.get<Paginated<ApplicationEvent>>(`/events/${buildQuery(params)}`),
  create: (data: NewEvent) => http.post<ApplicationEvent>('/events/', data),
  remove: (id: Id) => http.delete(`/events/${id}/`),
}

/** An application's files (`/api/attachments/?application=<id>`). */
export const attachmentsApi = {
  list: (params: ListParams) => http.get<Paginated<Attachment>>(`/attachments/${buildQuery(params)}`),
  upload: (file: File, application: Id) => {
    const form = new FormData()
    form.append('file', file)
    form.append('application', String(application))
    return http.upload<Attachment>('/attachments/', form)
  },
  remove: (id: Id) => http.delete(`/attachments/${id}/`),
}
