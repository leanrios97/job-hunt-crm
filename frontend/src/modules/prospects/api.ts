import { http, type Id, type ListParams, type Paginated } from '../../shared/api'
import { buildQuery } from '../../shared/lib'
import type { JobApplication } from '../applications'
import type { NewProspectEvent, Prospect, ProspectEvent, ProspectPayload } from './model/types'

/** What a transition sends: the day it happened and, to close, the reason. */
export interface TransitionData {
  date?: string
  close_reason?: string
}

/** HTTP adapter for prospects: the only code that calls `/api/prospects/...`. */
export const prospectsApi = {
  list: (params: ListParams) => http.get<Paginated<Prospect>>(`/prospects/${buildQuery(params)}`),
  get: (id: Id) => http.get<Prospect>(`/prospects/${id}/`),
  save: ({ id, data }: { id?: Id; data: ProspectPayload }) =>
    id ? http.patch<Prospect>(`/prospects/${id}/`, data) : http.post<Prospect>('/prospects/', data),
  remove: (id: Id) => http.delete(`/prospects/${id}/`),
  /** The timeline, newest first (not paginated). */
  events: (id: Id) => http.get<ProspectEvent[]>(`/prospects/${id}/events/`),
  /** Only notes can be added by hand; the transitions log the rest. */
  addEvent: (id: Id, data: NewProspectEvent) => http.post<ProspectEvent>(`/prospects/${id}/events/`, data),
  /** Moves the prospect along its cadence (`mark-sent`, `follow-up`, `reply`, `call`, `close`). */
  transition: (id: Id, path: string, data: TransitionData) => http.post<Prospect>(`/prospects/${id}/${path}/`, data),
  /** Creates (or returns the already linked) application. */
  convert: (id: Id, positionTitle: string) => http.post<JobApplication>(`/prospects/${id}/convert/`, { position_title: positionTitle }),
}
