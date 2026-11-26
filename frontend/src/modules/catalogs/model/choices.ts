import i18n from '../../../shared/i18n'
import type { Option } from '../../../shared/lib'
import type { StatusColor } from './types'

export type Choice = Option

/**
 * A catalog entry from `/api/choices/`. `label` is blank for built-ins, meaning
 * "use the UI translation for the key"; any text overrides that translation.
 */
export interface CatalogChoice extends Choice {
  is_active: boolean
  is_default: boolean
}

export interface StatusChoice extends CatalogChoice {
  color: StatusColor
  counts_as_active: boolean
  is_closed: boolean
}

/**
 * `/api/choices/`: every catalog plus the fixed backend enums (event types and the posting's
 * work mode, seniority, currency and period), for forms, filters, badges and the board.
 */
export interface Choices {
  status: StatusChoice[]
  stage_reached: CatalogChoice[]
  source: CatalogChoice[]
  event_type: Choice[]
  work_mode: Choice[]
  seniority: Choice[]
  salary_currency: Choice[]
  salary_period: Choice[]
}

export type ChoiceGroup = keyof Choices

// Groups backed by an editable catalog (Settings); the rest are fixed backend enums.
const CATALOG_GROUPS: readonly ChoiceGroup[] = ['status', 'stage_reached', 'source']

// Keys are built from backend values at runtime, so they bypass the typed key union.
const translate = i18n.t as unknown as (key: string, options: { defaultValue: string; lng?: string }) => string

/**
 * Display label for a choice value.
 *
 * Catalog items (status, stage, source): a label typed in Settings wins; a blank label
 * (built-ins) uses the UI translation for the key; otherwise the raw key.
 * Fixed choices (event types, posting enums): translation first, then the backend label,
 * then the value.
 */
export function choiceLabel(group: ChoiceGroup, value: string, backend?: Choice[], lng?: string): string {
  const stored = backend?.find((c) => c.value === value)?.label
  if (stored && CATALOG_GROUPS.includes(group)) return stored
  return translate(`choices.${group}.${value}`, { defaultValue: stored || value, lng })
}

export function translateChoices<T extends Choice>(group: ChoiceGroup, backend: T[], lng?: string): T[] {
  // A group missing from the payload (older or degraded backend) reads as empty: the app shell
  // renders on every page and must not crash on it.
  return (backend ?? []).map((c) => ({ ...c, label: choiceLabel(group, c.value, backend, lng) }))
}

/** Options for a select: active items, plus the current value even if it was deactivated. */
export function selectableOptions<T extends CatalogChoice>(items: T[], current?: string): T[] {
  return items.filter((c) => c.is_active || c.value === current)
}

/** Every group of `/api/choices/` with its labels resolved for `lng`. */
export function localizeChoices(raw: Choices, lng?: string): Choices {
  return {
    status: translateChoices('status', raw.status, lng),
    stage_reached: translateChoices('stage_reached', raw.stage_reached, lng),
    source: translateChoices('source', raw.source, lng),
    event_type: translateChoices('event_type', raw.event_type, lng),
    work_mode: translateChoices('work_mode', raw.work_mode, lng),
    seniority: translateChoices('seniority', raw.seniority, lng),
    salary_currency: translateChoices('salary_currency', raw.salary_currency, lng),
    salary_period: translateChoices('salary_period', raw.salary_period, lng),
  }
}
