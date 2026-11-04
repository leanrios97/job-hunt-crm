import { useEffect, useEffectEvent, useState } from 'react'
import { useSearchParams } from 'react-router'
import { useDebounced } from './useDebounced'

export type UrlFilters<K extends string, L extends string> = Record<K, string> & Record<L, string[]>

interface UrlFilterOptions<K extends string, L extends string> {
  /** Filters with one value (`?company=7`). A `page` key goes back to 1 on any change. */
  keys: readonly K[]
  /** Filters with several values, repeated or comma-separated (`?status=a&status=b`). */
  lists?: readonly L[]
  /** Params that are not filters (e.g. a view mode): kept as they are on every change. */
  keep?: readonly string[]
}

/** Filters kept in the URL, so a filtered view can be bookmarked, shared or linked to. */
export function useUrlFilters<K extends string, L extends string = never>({ keys, lists = [], keep = [] }: UrlFilterOptions<K, L>) {
  const [params, setParams] = useSearchParams()
  const filters = {
    ...Object.fromEntries(keys.map((k) => [k, params.get(k) ?? ''])),
    ...Object.fromEntries(lists.map((k) => [k, params.getAll(k).flatMap((v) => v.split(',')).filter(Boolean)])),
  } as UrlFilters<K, L>
  const names: readonly (K | L)[] = [...keys, ...lists]

  const write = (next: Record<string, string | string[]>) => {
    const out = new URLSearchParams()
    for (const [k, v] of Object.entries(next)) {
      if (Array.isArray(v)) v.forEach((x) => out.append(k, x))
      else if (v) out.set(k, v)
    }
    for (const k of keep) {
      const value = params.get(k)
      if (value) out.set(k, value)
    }
    setParams(out, { replace: true })
  }

  return {
    filters,
    /** Applies a change; any change goes back to the first page. */
    update: (patch: Partial<UrlFilters<K, L>>) => write({ ...filters, page: '', ...patch }),
    /** Clears every filter except `preserve` (e.g. the sort order). */
    reset: (preserve: readonly (K | L)[] = []) =>
      write(Object.fromEntries(names.filter((k) => preserve.includes(k)).map((k) => [k, filters[k] as string | string[]]))),
    /** Whether any filter is set, not counting `ignore`. */
    isFiltered: (ignore: readonly (K | L)[] = []) =>
      names.some((k) => {
        const value = filters[k] as string | string[]
        return !ignore.includes(k) && value.length > 0
      }),
  }
}

/**
 * A free-text filter: the field changes at once, `commit` (e.g. writing the URL) runs only
 * once typing pauses, so typing does not fire a request per keystroke.
 */
export function useDebouncedFilter(committed: string, commit: (value: string) => void, delayMs = 300) {
  const [text, setText] = useState(committed)
  const settled = useDebounced(text, delayMs)
  const onSettled = useEffectEvent((value: string) => {
    if (value !== committed) commit(value)
  })
  useEffect(() => onSettled(settled), [settled])
  return [text, setText] as const
}
