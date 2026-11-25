import type { InterviewSession, Proposal } from '../modules/interview/model/types'

export function makeSession(extra: Partial<InterviewSession> = {}): InterviewSession {
  return {
    id: 'a1b2',
    thread_id: 'interview:a1b2',
    phase: 'identity',
    pending_count: 0,
    created_at: '2026-11-10T12:00:00Z',
    updated_at: '2026-11-10T12:30:00Z',
    ...extra,
  }
}

export function makeProposal(extra: Partial<Proposal> = {}): Proposal {
  return {
    id: 7,
    session: 'a1b2',
    target: 'profile',
    op: 'update',
    target_id: null,
    payload: { headline: 'Senior backend developer' },
    rationale: 'You said you lead the backend team.',
    inferred: false,
    status: 'pending',
    created_at: '2026-11-10T12:10:00Z',
    resolved_at: null,
    ...extra,
  }
}
