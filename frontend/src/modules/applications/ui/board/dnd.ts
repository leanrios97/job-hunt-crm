import {
  pointerWithin,
  rectIntersection,
  type Announcements,
  type CollisionDetection,
  type KeyboardCoordinateGetter,
  type UniqueIdentifier,
} from '@dnd-kit/core'
import i18n from '../../../../shared/i18n'

/** Screen-reader messages for drag and drop, in the active UI language. */
export function buildAnnouncements(
  titleOf: (id: UniqueIdentifier) => string,
  statusLabel: (status: string) => string,
): Announcements {
  const t = i18n.t
  return {
    onDragStart: ({ active }) => t('board.announce.start', { title: titleOf(active.id) }),
    onDragOver: ({ active, over }) =>
      over
        ? t('board.announce.over', { title: titleOf(active.id), status: statusLabel(String(over.id)) })
        : t('board.announce.notOver', { title: titleOf(active.id) }),
    onDragEnd: ({ active, over }) =>
      over
        ? t('board.announce.end', { title: titleOf(active.id), status: statusLabel(String(over.id)) })
        : t('board.announce.endNoTarget', { title: titleOf(active.id) }),
    onDragCancel: ({ active }) => t('board.announce.cancel', { title: titleOf(active.id) }),
  }
}

// Keyboard drags have no pointer position, so fall back to rectangle overlap.
export const collisionDetection: CollisionDetection = (args) => {
  const hits = pointerWithin(args)
  return hits.length ? hits : rectIntersection(args)
}

/**
 * Left/right arrows jump a dragged card straight to the neighbouring column.
 * `columnKeys` is read on every key press, so it always reflects the current columns.
 */
export function makeColumnKeyboardCoordinates(columnKeys: () => string[]): KeyboardCoordinateGetter {
  return (event, { context }) => {
    const step = event.code === 'ArrowRight' ? 1 : event.code === 'ArrowLeft' ? -1 : 0
    const { collisionRect, droppableRects, over } = context
    if (!step || !collisionRect) return undefined
    event.preventDefault()
    const columns = columnKeys().flatMap((status) => {
      const rect = droppableRects.get(status)
      return rect ? [{ status, rect }] : []
    })
    const centerX = collisionRect.left + collisionRect.width / 2
    let index = columns.findIndex((c) => c.status === over?.id)
    if (index < 0) index = columns.findIndex((c) => centerX >= c.rect.left && centerX <= c.rect.right)
    const target = columns[Math.min(columns.length - 1, Math.max(0, index + step))]
    if (!target) return undefined
    return { x: target.rect.left + (target.rect.width - collisionRect.width) / 2, y: target.rect.top }
  }
}
