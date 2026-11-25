/** Helpers for lists the backend sorts by an `order` field (ties broken by id). */

/** A copy of `items` with the element at `from` moved to `to`; out-of-range moves are no-ops. */
export function moveItem<T>(items: readonly T[], from: number, to: number): T[] {
  const next = [...items]
  if (from < 0 || from >= next.length || to < 0 || to >= next.length || from === to) return next
  const [moved] = next.splice(from, 1)
  next.splice(to, 0, moved)
  return next
}

/** A sorted copy, in the backend's `ordering = ["order", "id"]`. */
export function sortByOrder<T extends { id: number; order: number }>(items: readonly T[]): T[] {
  return [...items].sort((a, b) => a.order - b.order || a.id - b.id)
}

/** The `order` that puts a new entry at the end of the list. */
export function nextOrder(items: readonly { order: number }[]): number {
  return items.reduce((max, item) => Math.max(max, item.order + 1), 0)
}
