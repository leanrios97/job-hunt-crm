import type { Announcements, UniqueIdentifier } from '@dnd-kit/core'

/** A translate function without the app's key types, so any namespace's keys fit. */
export type Translate = (key: string, options?: Record<string, unknown>) => string

export interface AnnouncementOptions {
  t: Translate
  /** Messages live at `<keyPrefix>.start|over|notOver|end|endNoTarget|cancel`. */
  keyPrefix: string
  titleOf: (id: UniqueIdentifier) => string
  columnLabel: (column: string) => string
  /** The interpolation name the over/end messages use for the column label. */
  columnParam?: string
}

/** Screen-reader messages for drag and drop on a board of columns. */
export function buildAnnouncements({ t, keyPrefix, titleOf, columnLabel, columnParam = 'column' }: AnnouncementOptions): Announcements {
  const say = (key: string, id: UniqueIdentifier, column?: UniqueIdentifier) =>
    t(`${keyPrefix}.${key}`, column === undefined ? { title: titleOf(id) } : { title: titleOf(id), [columnParam]: columnLabel(String(column)) })
  return {
    onDragStart: ({ active }) => say('start', active.id),
    onDragOver: ({ active, over }) => (over ? say('over', active.id, over.id) : say('notOver', active.id)),
    onDragEnd: ({ active, over }) => (over ? say('end', active.id, over.id) : say('endNoTarget', active.id)),
    onDragCancel: ({ active }) => say('cancel', active.id),
  }
}
