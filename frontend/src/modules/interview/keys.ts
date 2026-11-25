import type { ProposalStatus } from './model/types'

declare module '../../shared/api/invalidation' {
  interface InvalidationSources {
    /** An approved proposal changed the resume profile (basics or a section row). */
    'interview:applied': true
    /** An interview turn that reached the backend ended: it saved the transcript and its billed calls. */
    'interview:turn': true
  }
}

export const interviewKeys = {
  all: ['interview'] as const,
  sessions: () => ['interview', 'sessions'] as const,
  session: (id: string) => ['interview', 'session', id] as const,
  /** Every proposal list of a session (all statuses). */
  proposals: (id: string) => ['interview', 'proposals', id] as const,
  proposalList: (id: string, status: ProposalStatus) => ['interview', 'proposals', id, status] as const,
  messages: (id: string) => ['interview', 'messages', id] as const,
}
