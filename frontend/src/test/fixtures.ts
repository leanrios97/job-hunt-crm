import type { Paginated } from '../shared/api'
import type { AppNotification, ApplicationNotification, NotificationList, ProspectNotification } from '../modules/notifications'
import type { CatalogChoice, Choices, StatusChoice } from '../modules/catalogs'
import type { Attachment, JobApplication } from '../modules/applications'
import type { Prospect } from '../modules/prospects'

const status = (value: string, color: StatusChoice['color'], flags: Partial<StatusChoice> = {}): StatusChoice => ({
  value,
  label: '',
  color,
  counts_as_active: false,
  is_closed: false,
  is_active: true,
  is_default: false,
  ...flags,
})

const option = (value: string, flags: Partial<CatalogChoice> = {}): CatalogChoice => ({
  value,
  label: '',
  is_active: true,
  is_default: false,
  ...flags,
})

/** `/api/choices/` as the migrations seed it: built-ins with blank labels (UI translation applies). */
export function makeChoices(overrides: Partial<Choices> = {}): Choices {
  return {
    status: [
      status('draft', 'slate'),
      status('applied', 'sky', { counts_as_active: true, is_default: true }),
      status('in_review', 'indigo', { counts_as_active: true }),
      status('interviewing', 'violet', { counts_as_active: true }),
      status('technical_test', 'amber', { counts_as_active: true }),
      status('offer', 'emerald', { counts_as_active: true }),
      status('hired', 'emerald_solid', { is_closed: true }),
      status('rejected', 'red', { is_closed: true }),
      status('ghosted', 'zinc', { is_closed: true }),
      status('withdrawn', 'zinc', { is_closed: true }),
    ],
    stage_reached: ['none', 'cv_screening', 'hr_interview', 'technical_interview', 'technical_test', 'final_interview', 'offer'].map((v) =>
      option(v, { is_default: v === 'none' }),
    ),
    source: ['linkedin', 'indeed', 'computrabajo', 'referral', 'company_site', 'email', 'other'].map((v) =>
      option(v, { is_default: v === 'linkedin' }),
    ),
    event_type: [{ value: 'note', label: 'Note' }],
    // Fixed posting choices, with the backend's English labels (the UI translates them).
    work_mode: [
      { value: 'remote', label: 'Remote' },
      { value: 'hybrid', label: 'Hybrid' },
      { value: 'onsite', label: 'On-site' },
    ],
    seniority: [
      { value: 'junior', label: 'Junior' },
      { value: 'semi_senior', label: 'Semi-senior' },
      { value: 'senior', label: 'Senior' },
      { value: 'lead', label: 'Lead' },
    ],
    salary_currency: [
      { value: 'ARS', label: 'ARS' },
      { value: 'USD', label: 'USD' },
      { value: 'EUR', label: 'EUR' },
    ],
    salary_period: [
      { value: 'monthly', label: 'Monthly' },
      { value: 'yearly', label: 'Yearly' },
      { value: 'hourly', label: 'Hourly' },
    ],
    ...overrides,
  }
}

export { status as makeStatusChoice, option as makeCatalogChoice }

export function makeApplication(overrides: Partial<JobApplication> = {}): JobApplication {
  return {
    id: 1,
    company: 10,
    company_name: 'Acme',
    position_title: 'Backend Engineer',
    job_url: '',
    source: 'linkedin',
    status: 'applied',
    stage_reached: 'cv_screening',
    applied_at: '2026-10-01',
    last_contact_at: '2026-10-10',
    salary_expectation: '',
    salary_min: null,
    salary_max: null,
    salary_currency: '',
    salary_period: '',
    work_mode: '',
    location: '',
    seniority: '',
    job_description: '',
    contacts: [],
    contacts_detail: [],
    cv_variant: null,
    cv_variant_name: null,
    notes: '',
    next_action: '',
    next_action_due: null,
    next_action_overdue: false,
    next_action_due_today: false,
    days_since_last_contact: 9,
    is_stale: false,
    created_at: '2026-10-01T00:00:00Z',
    updated_at: '2026-10-01T00:00:00Z',
    ...overrides,
  }
}

export function makeAttachment(overrides: Partial<Attachment> = {}): Attachment {
  const id = overrides.id ?? 1
  return {
    id,
    application: null,
    original_name: 'cv.pdf',
    media_type: 'application/pdf',
    size: 1024,
    download_url: `/api/attachments/${id}/download/`,
    created_at: '2026-10-30T12:00:00Z',
    ...overrides,
  }
}

export function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}

export function paginated<T>(results: T[]): Paginated<T> {
  return { count: results.length, next: null, previous: null, results }
}

export function makeNotification(overrides: Partial<ApplicationNotification> = {}): ApplicationNotification {
  return {
    id: 1,
    kind: 'stale_application',
    count: null,
    application: {
      id: 1,
      position_title: 'Backend Engineer',
      company_name: 'Acme',
      status: 'applied',
      days_since_last_contact: 15,
      next_action: '',
      next_action_due: null,
      next_action_overdue: false,
      next_action_due_today: false,
    },
    prospect: null,
    reference_date: '2026-10-12',
    created_at: '2026-10-26T00:00:00Z',
    read_at: null,
    dismissed_at: null,
    ...overrides,
  }
}

/**
 * A next-step reminder; its reference date is the step's due date. `due` sets the server's
 * flags (overdue by default, as the default date is in the past).
 */
export function makeNextActionNotification(
  overrides: Partial<ApplicationNotification> = {},
  due: 'overdue' | 'today' = 'overdue',
): ApplicationNotification {
  const reference_date = overrides.reference_date ?? '2026-10-20'
  const base = makeNotification()
  return makeNotification({
    kind: 'next_action_due',
    reference_date,
    application: {
      ...base.application,
      next_action: 'Send references',
      next_action_due: reference_date,
      next_action_overdue: due === 'overdue',
      next_action_due_today: due === 'today',
    },
    ...overrides,
  })
}

export function notificationList(results: AppNotification[]): NotificationList {
  return { count: results.length, unread_count: results.filter((n) => !n.read_at).length, results }
}

export function makeProspect(overrides: Partial<Prospect> = {}): Prospect {
  return {
    id: 5,
    company: 10,
    company_name: 'Initech Labs',
    contact: 20,
    contact_detail: { id: 20, full_name: 'Jane Doe', role: 'CEO', email: '' },
    segment: 'agency',
    channel: 'linkedin',
    language: 'es',
    hook: 'Nearshore staffing for US clients',
    message: '',
    status: 'researched',
    close_reason: '',
    sent_at: null,
    follow_up_1_at: null,
    follow_up_2_at: null,
    next_action: '',
    next_action_due: null,
    next_action_overdue: false,
    next_action_due_today: false,
    notes: '',
    application: null,
    application_title: null,
    created_at: '2026-10-01T00:00:00Z',
    updated_at: '2026-10-01T00:00:00Z',
    ...overrides,
  }
}

/** A prospect follow-up reminder (overdue by default); its reference date is the due date. */
export function makeProspectNotification(overrides: Partial<ProspectNotification> = {}): ProspectNotification {
  const reference_date = overrides.reference_date ?? '2026-10-22'
  return {
    id: 1,
    kind: 'prospect_follow_up_due',
    count: null,
    application: null,
    prospect: {
      id: 5,
      company_name: 'Initech Labs',
      contact_name: 'Jane Doe',
      status: 'sent',
      next_action: 'Follow up',
      next_action_due: reference_date,
      next_action_overdue: true,
      next_action_due_today: false,
    },
    reference_date,
    created_at: '2026-10-26T00:00:00Z',
    read_at: null,
    dismissed_at: null,
    ...overrides,
  }
}
