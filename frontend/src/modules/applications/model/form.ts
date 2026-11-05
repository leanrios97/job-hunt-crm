import { normalizeAmount } from './posting'
import type { ApplicationPayload, JobApplication } from './types'

/** The application form's fields, as the inputs hold them (strings). */
export type ApplicationFormState = {
  company: string
  position_title: string
  job_url: string
  source: string
  status: string
  stage_reached: string
  applied_at: string
  last_contact_at: string
  salary_expectation: string
  salary_min: string
  salary_max: string
  salary_currency: JobApplication['salary_currency']
  salary_period: JobApplication['salary_period']
  work_mode: JobApplication['work_mode']
  location: string
  seniority: JobApplication['seniority']
  job_description: string
  contacts: string[]
  cv_variant: string
  notes: string
  next_action: string
  next_action_due: string
}

/** The backend's `max_length` of `position_title`. */
export const POSITION_TITLE_MAX_LENGTH = 200

type DefaultableChoice = { value: string; is_default: boolean }

/** The catalogs a new form takes its defaults from. */
export type CatalogDefaults = Record<'status' | 'source' | 'stage_reached', DefaultableChoice[]>

const CATALOG_FIELDS = ['status', 'stage_reached', 'source'] as const

const defaultKey = (items: DefaultableChoice[] | undefined) => items?.find((c) => c.is_default)?.value ?? ''

/** A blank form preset with each catalog's default item and `today` as the application date. */
export function emptyForm(choices: CatalogDefaults | undefined, today: string): ApplicationFormState {
  return {
    company: '',
    position_title: '',
    job_url: '',
    source: defaultKey(choices?.source),
    status: defaultKey(choices?.status),
    stage_reached: defaultKey(choices?.stage_reached),
    applied_at: today,
    last_contact_at: '',
    salary_expectation: '',
    salary_min: '',
    salary_max: '',
    salary_currency: '',
    salary_period: '',
    work_mode: '',
    location: '',
    seniority: '',
    job_description: '',
    contacts: [],
    cv_variant: '',
    notes: '',
    next_action: '',
    next_action_due: '',
  }
}

export function fromApplication(a: JobApplication): ApplicationFormState {
  return {
    company: String(a.company),
    position_title: a.position_title,
    job_url: a.job_url,
    source: a.source,
    status: a.status,
    stage_reached: a.stage_reached,
    applied_at: a.applied_at ?? '',
    last_contact_at: a.last_contact_at ?? '',
    salary_expectation: a.salary_expectation,
    salary_min: a.salary_min ?? '',
    salary_max: a.salary_max ?? '',
    salary_currency: a.salary_currency,
    salary_period: a.salary_period,
    work_mode: a.work_mode,
    location: a.location,
    seniority: a.seniority,
    job_description: a.job_description,
    contacts: a.contacts.map(String),
    cv_variant: a.cv_variant ? String(a.cv_variant) : '',
    notes: a.notes,
    next_action: a.next_action,
    next_action_due: a.next_action_due ?? '',
  }
}

/**
 * What the form sends: numbers for ids, null for empty dates, salary amounts and no CV
 * variant, amounts with a dot as the decimal separator, a trimmed next step. Amounts are
 * checked first (postingErrors), so an invalid one never gets here. A blank catalog key (an empty catalog) is left out so the
 * backend default applies.
 */
export function toPayload(form: ApplicationFormState): ApplicationPayload {
  const payload: ApplicationPayload = {
    ...form,
    company: Number(form.company),
    salary_min: normalizeAmount(form.salary_min) || null,
    salary_max: normalizeAmount(form.salary_max) || null,
    applied_at: form.applied_at || null,
    last_contact_at: form.last_contact_at || null,
    next_action: form.next_action.trim(),
    next_action_due: form.next_action_due || null,
    contacts: form.contacts.map(Number),
    cv_variant: form.cv_variant ? Number(form.cv_variant) : null,
  }
  for (const key of CATALOG_FIELDS) if (!form[key]) delete payload[key]
  return payload
}
