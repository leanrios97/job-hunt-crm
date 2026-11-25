import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { ApiError, invalidateAll, invalidateFor } from '../../shared/api'
import { mutationMeta } from '../../shared/feedback'
import { interviewApi } from './api'
import { interviewKeys } from './keys'
import type { ChatMessage } from '../assistant'
import type { ProposalPayload, ProposalStatus, TranscriptMessage } from './model/types'

export function useInterviewSessions() {
  return useQuery({ queryKey: interviewKeys.sessions(), queryFn: interviewApi.sessions })
}

export function useInterviewSession(id: string) {
  return useQuery({ queryKey: interviewKeys.session(id), queryFn: () => interviewApi.session(id) })
}

export function useCreateInterviewSession() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: interviewApi.createSession,
    onSuccess: () => qc.invalidateQueries({ queryKey: interviewKeys.sessions() }),
    meta: mutationMeta(undefined, { errorMessage: 'interview.errors.createFailed' }),
  })
}

export function useProposals(sessionId: string, status: ProposalStatus, enabled = true) {
  return useQuery({
    queryKey: interviewKeys.proposalList(sessionId, status),
    queryFn: () => interviewApi.proposals(sessionId, status),
    enabled,
  })
}

const toChatMessage = (message: TranscriptMessage, index: number): ChatMessage => ({
  id: `history-${index}`,
  role: message.role,
  text: message.text,
  ...(message.attachments.length > 0 && { attachments: message.attachments.map(({ id, name }) => ({ id, name })) }),
})

/**
 * The session's transcript as chat messages. The chat hook appends each turn to this
 * cache entry, so it is never refetched behind a live conversation.
 */
export function useInterviewMessages(sessionId: string) {
  return useQuery({
    queryKey: interviewKeys.messages(sessionId),
    queryFn: async () => (await interviewApi.messages(sessionId)).map(toChatMessage),
    staleTime: Infinity,
    refetchOnWindowFocus: false,
  })
}

/** What a resolved proposal (or a finished turn) changes in the session: its lists and counts. */
export function refreshSession(qc: QueryClient, sessionId: string) {
  return invalidateAll(qc, [interviewKeys.proposals(sessionId), interviewKeys.session(sessionId), interviewKeys.sessions()])
}

/** 409: another tab (or request) resolved it first, so the lists on screen are stale. */
const refreshIfStale = (qc: QueryClient, sessionId: string) => (error: unknown) => {
  if (error instanceof ApiError && error.status === 409) void refreshSession(qc, sessionId)
}

/** Applies a proposal, as proposed or with an edited `payload`. The card reports errors itself. */
export function useApproveProposal(sessionId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, payload }: { id: number; payload?: ProposalPayload }) => interviewApi.approve(id, payload),
    onSuccess: () => Promise.all([refreshSession(qc, sessionId), invalidateFor(qc, 'interview:applied')]),
    onError: refreshIfStale(qc, sessionId),
    meta: mutationMeta('interview.toasts.approved', { silentError: true }),
  })
}

export function useRejectProposal(sessionId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: number) => interviewApi.reject(id),
    onSuccess: () => refreshSession(qc, sessionId),
    onError: refreshIfStale(qc, sessionId),
    meta: mutationMeta(undefined, { silentError: true }),
  })
}
