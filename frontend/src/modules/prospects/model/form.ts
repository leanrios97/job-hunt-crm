import type { Prospect, ProspectChannel, ProspectLanguage, ProspectPayload, ProspectSegment } from './types'

/** The prospect form's fields, as the inputs hold them (ids and dates as strings). */
export type ProspectFormState = {
  company: string
  contact: string
  segment: ProspectSegment
  channel: ProspectChannel
  language: ProspectLanguage
  hook: string
  message: string
  notes: string
  next_action: string
  next_action_due: string
}

export const EMPTY_PROSPECT_FORM: ProspectFormState = {
  company: '',
  contact: '',
  segment: 'startup',
  channel: 'email',
  language: 'es',
  hook: '',
  message: '',
  notes: '',
  next_action: '',
  next_action_due: '',
}

const ID = /^[1-9]\d*$/

/** A new prospect's form, with the company and contact given as `?company=&contact=` ids. */
export function newProspectForm(params: URLSearchParams): ProspectFormState {
  const id = (key: string) => {
    const value = params.get(key) ?? ''
    return ID.test(value) ? value : ''
  }
  return { ...EMPTY_PROSPECT_FORM, company: id('company'), contact: id('contact') }
}

export function fromProspect(p: Prospect): ProspectFormState {
  return {
    company: String(p.company),
    contact: p.contact ? String(p.contact) : '',
    segment: p.segment,
    channel: p.channel,
    language: p.language,
    hook: p.hook,
    message: p.message,
    notes: p.notes,
    next_action: p.next_action,
    next_action_due: p.next_action_due ?? '',
  }
}

/** What the form sends: numeric ids, null for no contact and no due date, a trimmed next step. */
export function toProspectPayload(form: ProspectFormState): ProspectPayload {
  return {
    ...form,
    company: Number(form.company),
    contact: form.contact ? Number(form.contact) : null,
    next_action: form.next_action.trim(),
    next_action_due: form.next_action_due || null,
  }
}

/**
 * The API's rules on editing: a converted prospect keeps its company (the application's),
 * and a closed one takes no next step (the transitions clear it).
 */
export function formLocks(existing: Pick<Prospect, 'application' | 'status'> | undefined) {
  return { companyLocked: existing?.application != null, closed: existing?.status === 'closed' }
}
