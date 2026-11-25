import { ApiError } from '../../../shared/api'
import { localizeMessage } from './errors'
import { METRIC_FIELDS, type MetricField, type PieceFormat } from './types'

/** The two guided flows: registering something already published, and planning something new. */
export type WizardKind = 'published' | 'planned'

export const STEP_IDS = {
  published: ['what', 'where', 'metrics'],
  planned: ['what', 'when'],
} as const satisfies Record<WizardKind, readonly string[]>

export interface PublicationDraft {
  /** Project id as a select value; only used when the flow asks for the project. */
  project: string
  /** Accepted idea the plan starts from ('' when none). */
  ideaId: string
  title: string
  description: string
  topic: string
  format: PieceFormat
  account: string
  /** ISO day: the publication date (published) or the planned publication date (planned). */
  date: string
  productionDate: string
  url: string
  caption: string
  metrics: Record<MetricField, string>
}

export const EMPTY_DRAFT: PublicationDraft = {
  project: '',
  ideaId: '',
  title: '',
  description: '',
  topic: '',
  format: 'reel',
  account: '',
  date: '',
  productionDate: '',
  url: '',
  caption: '',
  metrics: { views: '', likes: '', comments: '', saves: '', shares: '', clicks: '' },
}

export interface StepContext {
  /** True when the flow also asks for the project (it is started outside a project). */
  needsProject: boolean
}

/** Validation codes; the UI turns them into Spanish text (`stepErrors.<code>`). */
export type StepErrorCode = 'required' | 'invalidUrl' | 'invalidMetric' | 'productionAfterPublication'
export type StepErrors = Partial<Record<string, StepErrorCode>>

export const nextStep = (current: number, total: number) => Math.min(current + 1, total - 1)
export const prevStep = (current: number) => Math.max(current - 1, 0)
/** Percentage of the flow reached once the 0-based `current` step is on screen. */
export const progress = (current: number, total: number) => ((current + 1) / total) * 100

const blank = (value: string) => value.trim() === ''
const isHttpUrl = (value: string) => /^https?:\/\/\S+$/i.test(value.trim())

/** Errors of one step of a flow; an empty object means the user may move on. */
export function validateStep(kind: WizardKind, step: number, draft: PublicationDraft, { needsProject }: StepContext): StepErrors {
  const id: string = STEP_IDS[kind][step]
  const errors: StepErrors = {}
  if (id === 'what') {
    if (needsProject && blank(draft.project)) errors.project = 'required'
    if (blank(draft.title)) errors.title = 'required'
  } else if (id === 'where' || id === 'when') {
    if (blank(draft.account)) errors.account = 'required'
    if (blank(draft.date)) errors.date = 'required'
    if (id === 'where' && !blank(draft.url) && !isHttpUrl(draft.url)) errors.url = 'invalidUrl'
    if (id === 'when' && draft.productionDate && draft.date && draft.productionDate > draft.date) {
      errors.productionDate = 'productionAfterPublication'
    }
  } else if (id === 'metrics') {
    for (const field of METRIC_FIELDS) {
      const value = draft.metrics[field].trim()
      if (value !== '' && !/^\d+$/.test(value)) errors[field] = 'invalidMetric'
    }
  }
  return errors
}

/** The earliest step whose fields are invalid, or null when the whole draft is valid. */
export function firstErrorStep(kind: WizardKind, draft: PublicationDraft, context: StepContext): number | null {
  const index = STEP_IDS[kind].findIndex((_, step) => Object.keys(validateStep(kind, step, draft, context)).length > 0)
  return index === -1 ? null : index
}

interface PayloadOptions {
  projectId: number
  /** Reuse this piece (e.g. converted from an idea) instead of creating one. */
  pieceId?: number
}

const atNoon = (day: string) => `${day}T12:00:00`

/** Body of `POST /content/publications/` for the draft. */
export function buildPayload(kind: WizardKind, draft: PublicationDraft, { projectId, pieceId }: PayloadOptions): Record<string, unknown> {
  const piece =
    pieceId ?? {
      title: draft.title.trim(),
      description: draft.description,
      ...(draft.topic ? { topic: Number(draft.topic) } : {}),
      format: draft.format,
    }
  const base = { project: projectId, piece, account: Number(draft.account) }

  if (kind === 'planned') {
    return {
      ...base,
      ...(draft.productionDate ? { production_date: draft.productionDate } : {}),
      status: 'scheduled',
      scheduled_at: atNoon(draft.date),
    }
  }

  const counters = Object.fromEntries(METRIC_FIELDS.filter((f) => draft.metrics[f].trim() !== '').map((f) => [f, Number(draft.metrics[f])]))
  return {
    ...base,
    status: 'published',
    published_at: atNoon(draft.date),
    url: draft.url.trim(),
    caption: draft.caption,
    ...(Object.keys(counters).length > 0 ? { metrics: { date: draft.date, ...counters } } : {}),
  }
}

export interface PublicationErrors {
  /** Spanish message per draft field. */
  fields: Record<string, string>
  general: string[]
  /** Step that holds the first field error (the wizard jumps back to it), or null. */
  step: number | null
}

const FIELD_NAMES: Record<string, string> = { published_at: 'date', scheduled_at: 'date', production_date: 'productionDate' }
const GENERAL = new Set(['detail', 'non_field_errors', 'status', 'variant', 'piece', 'metrics'])
const WHAT_FIELDS = new Set(['project', 'title', 'description', 'topic', 'format'])

const texts = (value: unknown): string[] => (Array.isArray(value) ? value.map(String) : [String(value)]).map(localizeMessage)
const isRecord = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value)

/** Step that holds a field: `what` fields on step 1, metrics on the last step of `published`. */
function stepOf(kind: WizardKind, field: string): number {
  if (WHAT_FIELDS.has(field)) return 0
  if (kind === 'published' && (field === 'metricsDate' || (METRIC_FIELDS as readonly string[]).includes(field))) return 2
  return 1
}

/** A failed `POST /content/publications/`: nested `piece`/`variant`/`metrics` errors, flattened and in Spanish. */
export function mapPublicationErrors(error: unknown, kind: WizardKind): PublicationErrors {
  if (!error) return { fields: {}, general: [], step: null }
  const body = error instanceof ApiError ? error.body : null
  if (!isRecord(body)) {
    return { fields: {}, general: error instanceof Error && error.message ? [localizeMessage(error.message)] : [], step: null }
  }
  const fields: Record<string, string> = {}
  const general: string[] = []
  const add = (field: string, value: unknown) => {
    if (GENERAL.has(field)) general.push(...texts(value))
    else fields[field] = texts(value).join(' ')
  }
  for (const [key, value] of Object.entries(body)) {
    if (!isRecord(value)) {
      add(key, value)
      continue
    }
    for (const [inner, innerValue] of Object.entries(value)) {
      const name = key === 'metrics' && inner === 'date' ? 'metricsDate' : (FIELD_NAMES[inner] ?? inner)
      add(name, innerValue)
    }
  }
  const steps = Object.keys(fields).map((field) => stepOf(kind, field))
  return { fields, general, step: steps.length > 0 ? Math.min(...steps) : null }
}
