import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { useChoices } from '../api/hooks'
import type { CatalogChoice, Choice, Choices } from '../api/types'
import i18n from '.'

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
 * Fixed choices (event types): translation first, then the backend label, then the value.
 */
export function choiceLabel(group: ChoiceGroup, value: string, backend?: Choice[], lng?: string): string {
  const stored = backend?.find((c) => c.value === value)?.label
  if (stored && CATALOG_GROUPS.includes(group)) return stored
  return translate(`choices.${group}.${value}`, { defaultValue: stored || value, lng })
}

export function translateChoices<T extends Choice>(group: ChoiceGroup, backend: T[], lng?: string): T[] {
  return backend.map((c) => ({ ...c, label: choiceLabel(group, c.value, backend, lng) }))
}

/** Options for a select: active items, plus the current value even if it was deactivated. */
export function selectableOptions<T extends CatalogChoice>(items: T[], current?: string): T[] {
  return items.filter((c) => c.is_active || c.value === current)
}

/** `/api/choices/` with labels resolved for the active UI language. */
export function useLocalizedChoices() {
  const query = useChoices()
  const { i18n: instance } = useTranslation()
  const lng = instance.resolvedLanguage
  const data = useMemo<Choices | undefined>(() => {
    if (!query.data) return undefined
    const raw = query.data
    return {
      status: translateChoices('status', raw.status, lng),
      stage_reached: translateChoices('stage_reached', raw.stage_reached, lng),
      source: translateChoices('source', raw.source, lng),
      event_type: translateChoices('event_type', raw.event_type, lng),
    }
  }, [query.data, lng])
  return { ...query, data }
}
