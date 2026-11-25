import { http, type Paginated } from '../../shared/api'
import type { InterviewSession, Proposal, ProposalPayload, ProposalStatus, TranscriptMessage } from './model/types'

/** The streaming chat endpoint; it is read with fetch, not the JSON client. */
export const chatUrl = (sessionId: string) => `/api/interview/sessions/${sessionId}/chat/`

/** HTTP adapter for `/api/interview/`. */
export const interviewApi = {
  sessions: () => http.get<Paginated<InterviewSession>>('/interview/sessions/'),
  session: (id: string) => http.get<InterviewSession>(`/interview/sessions/${id}/`),
  createSession: () => http.post<InterviewSession>('/interview/sessions/', {}),
  proposals: (id: string, status: ProposalStatus) => http.get<Proposal[]>(`/interview/sessions/${id}/proposals/?status=${status}`),
  messages: (id: string) => http.get<TranscriptMessage[]>(`/interview/sessions/${id}/messages/`),
  /** Without `payload` the proposal is applied as proposed. */
  approve: (id: number, payload?: ProposalPayload) =>
    http.post<Proposal>(`/interview/proposals/${id}/approve/`, payload === undefined ? {} : { payload }),
  reject: (id: number) => http.post<Proposal>(`/interview/proposals/${id}/reject/`, {}),
}
