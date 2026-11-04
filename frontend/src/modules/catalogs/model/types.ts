import type { Id } from '../../../shared/api'

/** The editable option catalogs (Settings), by their API path segment. */
export type CatalogKind = 'statuses' | 'sources' | 'stages'

export const CATALOG_KINDS: readonly CatalogKind[] = ['statuses', 'sources', 'stages']

/** The `/api/choices/` group each catalog feeds (also the i18n `choices.<group>` namespace). */
export const CHOICE_GROUP: Record<CatalogKind, 'status' | 'source' | 'stage_reached'> = {
  statuses: 'status',
  sources: 'source',
  stages: 'stage_reached',
}

export const STATUS_COLORS = [
  'slate',
  'zinc',
  'sky',
  'indigo',
  'violet',
  'teal',
  'emerald',
  'emerald_solid',
  'amber',
  'orange',
  'red',
  'rose',
] as const

export type StatusColor = (typeof STATUS_COLORS)[number]

/** One catalog entry as Settings edits it. `label` is blank for built-ins (the UI translates the key). */
export interface CatalogItem {
  id: Id
  key: string
  label: string
  order: number
  /** Offered for new records ("available"); inactive items stay on existing ones. */
  is_active: boolean
  is_default: boolean
  usage_count: number
}

export interface StatusItem extends CatalogItem {
  color: StatusColor
  /** Applications in this status get follow-up reminders when there is no contact. */
  counts_as_active: boolean
  /** The status ends the process. */
  is_closed: boolean
}

/** Any item of any catalog; status-only fields are absent for sources and stages. */
export type AnyCatalogItem = CatalogItem & Partial<Pick<StatusItem, 'color' | 'counts_as_active' | 'is_closed'>>
