/** Shapes of /api/interview/ (see backend/interview/serializers.py). */

/** The interview phases, in the order the interviewer goes through them. */
export const PHASES = ['identity', 'education', 'experience', 'skills', 'projects', 'behavioral', 'goals', 'references', 'done'] as const
export type Phase = (typeof PHASES)[number]

export interface InterviewSession {
  /** A UUID. */
  id: string
  thread_id: string
  phase: Phase
  pending_count: number
  created_at: string
  updated_at: string
}

export type ProposalTarget = 'profile' | 'experience' | 'education' | 'skill' | 'project'
export type ProposalOp = 'create' | 'update' | 'delete'
export type ProposalStatus = 'pending' | 'approved' | 'rejected'

/** A field -> value change; values are what the resume serializers accept (mostly strings). */
export type ProposalPayload = Record<string, unknown>

export interface Proposal {
  id: number
  /** The session's UUID. */
  session: string
  target: ProposalTarget
  op: ProposalOp
  /** The row to update or delete; null for creates and for the profile. */
  target_id: number | null
  payload: ProposalPayload
  rationale: string
  /** The interviewer inferred it instead of the user stating it. */
  inferred: boolean
  status: ProposalStatus
  created_at: string
  resolved_at: string | null
}

/** One message of GET /sessions/{id}/messages/. */
export interface TranscriptMessage {
  role: 'user' | 'assistant'
  text: string
  attachments: { id: number; name: string; media_type: string }[]
}

/** Events of POST /sessions/{id}/chat/: the assistant chat's plus `proposal` and `phase`. */
export type InterviewEvent =
  | { type: 'status'; tool: string }
  | { type: 'token'; text: string }
  | { type: 'error'; code: string; message: string }
  | { type: 'proposal'; proposal: Proposal }
  | { type: 'phase'; phase: Phase }
  | { type: 'done'; mutated: boolean }
