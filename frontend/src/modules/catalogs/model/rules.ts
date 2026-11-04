import type { Id } from '../../../shared/api'
import type { AnyCatalogItem, CatalogItem } from './types'

/**
 * Pure catalog rules shared by the Settings editor. They mirror the backend validation so
 * the UI can disable a control and say why before the user hits an API error.
 * Each `*Blocker` returns why an action is not allowed, or null when it is.
 */

/** Why an action on a catalog item is not allowed. */
export type CatalogBlocker = 'closed' | 'countsAsActive' | 'default' | 'inactive' | 'inUse'

/**
 * Name shown for an item: the label typed in Settings, else the built-in translation of
 * its key, else the raw key.
 */
export function displayName(item: Pick<CatalogItem, 'key' | 'label'>, builtinName: (key: string) => string | undefined): string {
  return item.label.trim() || builtinName(item.key) || item.key
}

/** A closed status cannot trigger follow-ups. */
export function countsAsActiveBlocker(item: AnyCatalogItem): CatalogBlocker | null {
  return item.is_closed ? 'closed' : null
}

/** A status that triggers follow-ups cannot be closed. */
export function closedBlocker(item: AnyCatalogItem): CatalogBlocker | null {
  return item.counts_as_active ? 'countsAsActive' : null
}

/** The default must stay available; pick another default first. */
export function deactivateBlocker(item: CatalogItem): CatalogBlocker | null {
  return item.is_default ? 'default' : null
}

/** Only an available item can become the default. */
export function defaultBlocker(item: CatalogItem): CatalogBlocker | null {
  return item.is_active ? null : 'inactive'
}

/** The default and items still used by records cannot be deleted (deactivate them instead). */
export function deleteBlocker(item: CatalogItem): CatalogBlocker | null {
  if (item.is_default) return 'default'
  if (item.usage_count > 0) return 'inUse'
  return null
}

/** The full new order after moving the item at `index` one step; unchanged past either end. */
export function moveItem(ids: readonly Id[], index: number, step: -1 | 1): Id[] {
  const next = [...ids]
  const target = index + step
  if (target < 0 || target >= next.length) return next
  ;[next[index], next[target]] = [next[target], next[index]]
  return next
}
