import type { Proposal, ProposalPayload, ProposalTarget } from './types'

type Row = Record<string, unknown>

/** The profile data a proposal is compared with: the profile and its section lists. */
export interface ProfileData extends Row {
  experiences?: Row[]
  education?: Row[]
  skills?: Row[]
  projects?: Row[]
}

const SECTIONS: Record<Exclude<ProposalTarget, 'profile'>, keyof ProfileData> = {
  experience: 'experiences',
  education: 'education',
  skill: 'skills',
  project: 'projects',
}

// Not what the user would recognise as "the entry": ids, list position and derived fields.
const HIDDEN_FIELDS = new Set(['id', 'order', 'highlight_list', 'updated_at', 'experiences', 'education', 'skills', 'projects'])

/** The record a proposal changes, as the profile currently has it (undefined when unknown). */
export function currentRecord(profile: ProfileData | undefined, target: ProposalTarget, targetId: number | null): Row | undefined {
  if (!profile) return undefined
  if (target === 'profile') return profile
  if (targetId === null) return undefined
  const rows = profile[SECTIONS[target]]
  return Array.isArray(rows) ? rows.find((row) => row.id === targetId) : undefined
}

export interface PayloadRow {
  field: string
  value: unknown
  /** The current value an update replaces, when known. */
  previous?: unknown
}

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null)

/**
 * What a proposal changes, field by field: every field of a create, the fields an update
 * actually changes (with their current value) and what a delete removes.
 */
export function proposalRows(proposal: Proposal, current: Row | undefined): PayloadRow[] {
  if (proposal.op === 'delete') {
    if (!current) return []
    return Object.entries(current)
      .filter(([field]) => !HIDDEN_FIELDS.has(field))
      .map(([field, value]) => ({ field, value }))
  }
  const entries = Object.entries(proposal.payload)
  if (proposal.op === 'create' || !current) return entries.map(([field, value]) => ({ field, value }))
  return entries.filter(([field, value]) => !same(current[field], value)).map(([field, value]) => ({ field, value, previous: current[field] }))
}

/** A payload value as text, for display and for the edit form. */
export function valueText(value: unknown): string {
  if (value === null || value === undefined) return ''
  if (typeof value === 'string') return value
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  return JSON.stringify(value)
}

/** The edit form's values: every payload field as text. */
export function toDraft(payload: ProposalPayload): Record<string, string> {
  return Object.fromEntries(Object.entries(payload).map(([field, value]) => [field, valueText(value)]))
}

/**
 * The edited payload: each text goes back to the type the field had, when it parses as
 * such. Anything else is sent as typed, so the backend reports it next to the field.
 */
export function fromDraft(draft: Record<string, string>, original: ProposalPayload): ProposalPayload {
  return Object.fromEntries(Object.entries(draft).map(([field, text]) => [field, restore(text, original[field])]))
}

function restore(text: string, original: unknown): unknown {
  if (original === null || original === undefined) return text === '' ? null : text
  if (typeof original === 'number') return text.trim() !== '' && Number.isFinite(Number(text)) ? Number(text) : text
  if (typeof original === 'boolean') return text === 'true' ? true : text === 'false' ? false : text
  if (typeof original === 'object') {
    try {
      return JSON.parse(text) as unknown
    } catch {
      return text
    }
  }
  return text
}

const LONG_FIELDS = new Set(['summary', 'description', 'highlights'])
const LONG_TEXT = 80

/** Free-text fields (and long values) are edited in a textarea. */
export function isLongField(field: string, value: string): boolean {
  return LONG_FIELDS.has(field) || value.length > LONG_TEXT || value.includes('\n')
}
