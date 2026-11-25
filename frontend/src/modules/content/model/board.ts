import type { Roadmap, RoadmapPieceItem, RoadmapVariantItem, VariantStatus } from './types'

/** Board columns, one per real state: pieces still to produce, then each publication status. */
export const BOARD_COLUMNS = ['produce', 'draft', 'scheduled', 'published'] as const
export type BoardColumn = (typeof BOARD_COLUMNS)[number]

export type BoardItem = RoadmapPieceItem | RoadmapVariantItem

/** What a drop asks for: a piece becomes produced, or a publication changes status (maybe after asking a date). */
export type MoveIntent = { type: 'produced' } | { type: 'status'; status: 'draft' } | { type: 'askDate'; status: 'scheduled' | 'published' }

/** Unique id of a card on the board (pieces and variants share number ranges). */
export const boardCardId = (item: BoardItem) => `${item.kind}-${item.id}`

export function columnOf(item: BoardItem): BoardColumn {
  return item.kind === 'piece' ? 'produce' : item.status
}

const VARIANT_COLUMNS: VariantStatus[] = ['draft', 'scheduled', 'published']

/** Columns a card may be dropped on: a piece only on drafts (it is produced), a variant on any other status. */
export function dropTargets(item: BoardItem): BoardColumn[] {
  if (item.kind === 'piece') return ['draft']
  return VARIANT_COLUMNS.filter((status) => status !== item.status)
}

export function canDrop(item: BoardItem, column: BoardColumn): boolean {
  return dropTargets(item).includes(column)
}

export function moveIntent(item: BoardItem, column: BoardColumn): MoveIntent | null {
  if (!canDrop(item, column)) return null
  if (item.kind === 'piece') return { type: 'produced' }
  if (column === 'draft') return { type: 'status', status: 'draft' }
  return { type: 'askDate', status: column as 'scheduled' | 'published' }
}

/** Where a card shows while its move is pending: another column, or null to hide it. */
export type PendingMoves = Record<string, BoardColumn | null>

export function groupBoard(roadmap: Roadmap, pending: PendingMoves): Record<BoardColumn, BoardItem[]> {
  const groups: Record<BoardColumn, BoardItem[]> = { produce: [], draft: [], scheduled: [], published: [] }
  const items: BoardItem[] = [...roadmap.to_produce, ...roadmap.drafts, ...roadmap.scheduled, ...roadmap.published]
  const moved: BoardItem[] = []
  for (const item of items) {
    if (boardCardId(item) in pending) moved.push(item)
    else groups[columnOf(item)].push(item)
  }
  // A card being moved lands at the end of its new column.
  for (const item of moved) {
    const target = pending[boardCardId(item)]
    if (target) groups[target].push(item)
  }
  return groups
}
