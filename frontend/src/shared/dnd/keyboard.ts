import type { KeyboardCoordinateGetter } from '@dnd-kit/core'

/** The columns a dragged card may land on, in board order, and (optionally) the one it started in. */
export interface ColumnRoute {
  columns: string[]
  origin?: string
}

/** Which arrows step: left/right only (columns in a row), or every arrow (columns that may stack). */
export type ColumnAxes = 'horizontal' | 'both'

export interface ColumnKeyboardOptions {
  axes?: ColumnAxes
  /** Pixels below the target column's top edge where the card lands. */
  yOffset?: number
}

const STEPS: Record<ColumnAxes, Record<string, number>> = {
  horizontal: { ArrowRight: 1, ArrowLeft: -1 },
  both: { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 },
}

/**
 * Arrow keys jump the dragged card straight to the previous/next column of its route.
 * `routeOf` gets the dragged card's `data` and is read on every key press, so the route always
 * reflects the current columns. Without a column under the card, the walk starts from the route's
 * `origin`, or (when the route has none) from the column the card's centre is in.
 */
export function makeColumnKeyboardCoordinates(
  routeOf: (data: unknown) => ColumnRoute | null,
  { axes = 'horizontal', yOffset = 0 }: ColumnKeyboardOptions = {},
): KeyboardCoordinateGetter {
  const steps = STEPS[axes]
  return (event, { context }) => {
    const step = steps[event.code] ?? 0
    const { active, collisionRect, droppableRects, over } = context
    if (!step || !collisionRect) return undefined
    const route = routeOf(active?.data.current)
    if (!route) return undefined
    event.preventDefault()
    const targets = route.columns.flatMap((id) => {
      const rect = droppableRects.get(id)
      return rect ? [{ id, rect }] : []
    })
    let index = targets.findIndex((c) => c.id === over?.id)
    if (index < 0) {
      if (route.origin !== undefined) {
        index = targets.findIndex((c) => c.id === route.origin)
      } else {
        const centerX = collisionRect.left + collisionRect.width / 2
        index = targets.findIndex((c) => centerX >= c.rect.left && centerX <= c.rect.right)
      }
    }
    const target = targets[Math.min(targets.length - 1, Math.max(0, index + step))]
    if (!target) return undefined
    return { x: target.rect.left + (target.rect.width - collisionRect.width) / 2, y: target.rect.top + yOffset }
  }
}
