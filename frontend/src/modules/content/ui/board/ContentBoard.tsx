import {
  DndContext,
  useDraggable,
  useDroppable,
  type DragEndEvent,
  type DragStartEvent,
  type UniqueIdentifier,
} from '@dnd-kit/core'
import { useId, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router'
import { buildAnnouncements, collisionDetection, makeColumnKeyboardCoordinates, useBoardSensors } from '../../../../shared/dnd'
import { toast } from '../../../../shared/feedback'
import { formatDate, formatDateTime } from '../../../../shared/lib'
import { content } from '../../hooks'
import { translate, useContentT, type ContentT } from '../../i18n'
import {
  BOARD_COLUMNS,
  boardCardId,
  canDrop,
  columnOf,
  dropTargets,
  groupBoard,
  moveIntent,
  type BoardColumn,
  type BoardItem,
  type PendingMoves,
} from '../../model/board'
import { localizeErrors, type LocalizedErrors } from '../../model/errors'
import type { Roadmap, RoadmapVariantItem } from '../../model/types'
import { contentPaths } from '../../paths'
import { FormatBadge } from '../common/FormatBadge'
import { MoveDateDialog, type DatedStatus } from './MoveDateDialog'

const EMPTY_KEYS: Record<BoardColumn, string> = {
  produce: 'overview.empty.produce',
  draft: 'overview.empty.draft',
  scheduled: 'overview.empty.scheduled',
  published: 'overview.empty.published',
}

// Each draggable carries its item, so the keyboard sensor knows where the card may go. Every arrow
// steps (the columns stack on narrow screens); the card lands just inside the column's top edge.
const coordinateGetter = makeColumnKeyboardCoordinates(
  (data) => {
    const item = (data as { item?: BoardItem } | undefined)?.item
    if (!item) return null
    const origin = columnOf(item)
    return { origin, columns: BOARD_COLUMNS.filter((c) => c === origin || canDrop(item, c)) }
  },
  { axes: 'both', yOffset: 8 },
)

const titleOf = (item: BoardItem) => (item.kind === 'piece' ? item.title : item.piece_title)

function errorMessage(error: unknown): string {
  const { fields, general } = localizeErrors(error)
  return [...general, ...Object.values(fields)][0] ?? translate('errors.generic')
}

/** A failed save, for the date dialog: the date field keeps its own error, every other one goes on top. */
function dialogErrors(error: unknown, field: string): LocalizedErrors {
  const { fields, general } = localizeErrors(error)
  const { [field]: own, ...others } = fields
  const rest = [...general, ...Object.values(others)]
  return { fields: own ? { [field]: own } : {}, general: own || rest.length ? rest : [translate('errors.generic')] }
}

/** Leaving `published` drops the publication date (the backend enforces it too). */
const leavingPublished = (item: RoadmapVariantItem) => (item.status === 'published' ? { published_at: null } : {})

/** A move in flight: where the card shows meanwhile (null: hidden) and which move set it. */
interface Move {
  column: BoardColumn | null
  token: number
}

interface Asking {
  item: RoadmapVariantItem
  status: DatedStatus
  /** The move holding the card in its new column; null once a failed save put it back. */
  token: number | null
  saving: boolean
  errors?: LocalizedErrors
}

/**
 * The weekly content board. Each column is a real state and moving a card changes it:
 * a piece dropped on drafts becomes produced; a publication moves between draft, scheduled
 * and published (the last two ask for their date first). Every move also works without
 * dragging: keyboard drag from the card's handle, or its "produced" button / "move to" menu.
 */
export function ContentBoard({ roadmap }: { roadmap: Roadmap }) {
  const t = useContentT()
  const savePiece = content.pieces.useSave()
  const saveVariant = content.variants.useSave()
  const [moves, setMoves] = useState<Record<string, Move>>({})
  // Mirrors `moves` synchronously, so two events before a render cannot both move one card.
  const claimed = useRef(new Map<string, number>())
  const lastToken = useRef(0)
  const [asking, setAsking] = useState<Asking | null>(null)
  const [active, setActive] = useState<BoardItem | null>(null)

  const pending = useMemo<PendingMoves>(() => Object.fromEntries(Object.entries(moves).map(([key, move]) => [key, move.column])), [moves])
  const moving = useMemo(() => new Set(Object.keys(moves)), [moves])
  const columns = useMemo(() => groupBoard(roadmap, pending), [roadmap, pending])
  const byId = useMemo(() => new Map(Object.values(columns).flat().map((item) => [boardCardId(item), item])), [columns])
  const columnLabel = (column: BoardColumn) => t(`overview.columns.${column}`)

  // Columns the dragged card may land on, its own included (dropping there changes nothing).
  const enabled = (column: BoardColumn) => !active || column === columnOf(active) || canDrop(active, column)
  const sensors = useBoardSensors(coordinateGetter)

  /** Shows a card in `column` while its move runs; null (refused) when the card is already moving. */
  const claim = (key: string, column: BoardColumn | null): number | null => {
    if (claimed.current.has(key)) return null
    const token = ++lastToken.current
    claimed.current.set(key, token)
    setMoves((current) => ({ ...current, [key]: { column, token } }))
    return token
  }

  /** Ends the move `token` of a card; a newer move of the same card is left alone. */
  const settle = (key: string, token: number) => {
    if (claimed.current.get(key) === token) claimed.current.delete(key)
    setMoves((current) => {
      if (current[key]?.token !== token) return current
      const next = { ...current }
      delete next[key]
      return next
    })
  }

  const run = (key: string, token: number, save: Promise<unknown>, success: string) =>
    save.then(
      () => toast.success(success),
      (error: unknown) => toast.error(errorMessage(error)),
    ).finally(() => settle(key, token))

  const movedToast = (column: BoardColumn) => translate('toasts.variantMoved', { column: columnLabel(column) })

  const requestMove = (item: BoardItem, column: BoardColumn) => {
    const intent = moveIntent(item, column)
    if (!intent) return
    const key = boardCardId(item)
    // A produced piece leaves the board.
    const token = claim(key, intent.type === 'produced' ? null : intent.status)
    if (token === null) return
    if (item.kind === 'piece') {
      void run(key, token, savePiece.mutateAsync({ id: item.id, data: { production_done: true } }), translate('toasts.pieceProduced'))
    } else if (intent.type === 'status') {
      void run(key, token, saveVariant.mutateAsync({ id: item.id, data: { status: intent.status, ...leavingPublished(item) } }), movedToast(intent.status))
    } else if (intent.type === 'askDate') {
      setAsking({ item, status: intent.status, token, saving: false })
    }
  }

  // The dialog closes only once the save succeeds; on a failure it stays with the error and the card goes back.
  const confirmDate = (value: string) => {
    if (!asking || asking.saving) return
    const { item, status } = asking
    const key = boardCardId(item)
    const token = asking.token ?? claim(key, status)
    if (token === null) return
    setAsking({ ...asking, token, saving: true, errors: undefined })
    const field = status === 'scheduled' ? 'scheduled_at' : 'published_at'
    saveVariant.mutateAsync({ id: item.id, data: { status, [field]: value, ...leavingPublished(item) } }).then(
      () => {
        toast.success(movedToast(status))
        settle(key, token)
        setAsking(null)
      },
      (error: unknown) => {
        settle(key, token)
        setAsking((current) => current && { ...current, token: null, saving: false, errors: dialogErrors(error, field) })
      },
    )
  }

  const cancelDate = () => {
    if (!asking || asking.saving) return
    if (asking.token !== null) settle(boardCardId(asking.item), asking.token)
    setAsking(null)
  }

  const itemOf = (id: UniqueIdentifier) => byId.get(String(id))
  const onDragStart = ({ active: dragged }: DragStartEvent) => setActive(itemOf(dragged.id) ?? null)
  const onDragEnd = ({ active: dragged, over }: DragEndEvent) => {
    setActive(null)
    const item = itemOf(dragged.id)
    if (item && over) requestMove(item, over.id as BoardColumn)
  }

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={collisionDetection}
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      onDragCancel={() => setActive(null)}
      accessibility={{ announcements: boardAnnouncements(t, itemOf, columnLabel), screenReaderInstructions: { draggable: t('overview.dnd.instructions') } }}
    >
      <div role="group" aria-label={t('overview.board')} className="grid items-start gap-4 md:grid-cols-2 xl:grid-cols-4">
        {BOARD_COLUMNS.map((column, index) => (
          <BoardColumnView
            key={column}
            column={column}
            index={index}
            label={columnLabel(column)}
            items={columns[column]}
            empty={t(EMPTY_KEYS[column])}
            disabled={!enabled(column)}
            dragging={active !== null}
            activeId={active ? boardCardId(active) : null}
            moving={moving}
            onMove={requestMove}
            columnLabel={columnLabel}
          />
        ))}
      </div>
      {asking && <MoveDateDialog item={asking.item} status={asking.status} pending={asking.saving} errors={asking.errors} onSubmit={confirmDate} onCancel={cancelDate} />}
    </DndContext>
  )
}

function boardAnnouncements(t: ContentT, itemOf: (id: UniqueIdentifier) => BoardItem | undefined, columnLabel: (column: BoardColumn) => string) {
  const title = (id: UniqueIdentifier) => {
    const item = itemOf(id)
    return item ? titleOf(item) : String(id)
  }
  return buildAnnouncements({ t, keyPrefix: 'overview.dnd', titleOf: title, columnLabel: (column) => columnLabel(column as BoardColumn) })
}

interface ColumnProps {
  column: BoardColumn
  index: number
  label: string
  items: BoardItem[]
  empty: string
  /** The dragged card cannot be dropped here. */
  disabled: boolean
  dragging: boolean
  activeId: string | null
  /** Cards with a move in flight: their controls are off until it settles. */
  moving: ReadonlySet<string>
  onMove: (item: BoardItem, column: BoardColumn) => void
  columnLabel: (column: BoardColumn) => string
}

function BoardColumnView({ column, index, label, items, empty, disabled, dragging, activeId, moving, onMove, columnLabel }: ColumnProps) {
  const t = useContentT()
  const headingId = useId()
  const { setNodeRef, isOver } = useDroppable({ id: column, disabled })
  const state = disabled
    ? 'cursor-no-drop border-dashed border-slate-300 opacity-60'
    : isOver
      ? 'border-sky-500 ring-2 ring-sky-300'
      : dragging
        ? 'border-sky-300 border-dashed'
        : 'border-slate-200'

  return (
    <section
      ref={setNodeRef}
      aria-labelledby={headingId}
      data-board-column={column}
      data-board-index={index}
      className={`flex min-h-32 flex-col rounded-lg border bg-slate-100/70 transition-colors ${state}`}
    >
      <header className="flex items-center justify-between gap-2 px-3 py-2">
        <h2 id={headingId} className="text-xs font-semibold tracking-wide text-slate-700 uppercase">
          {label}
        </h2>
        <span className="rounded-full bg-white px-1.5 py-0.5 text-[11px] font-medium text-slate-600 ring-1 ring-slate-200">
          <span className="sr-only">{t('overview.count')} </span>
          {items.length}
        </span>
      </header>
      <ul className="flex flex-col gap-2 px-2 pb-2">
        {items.length ? (
          items.map((item) => (
            <li key={boardCardId(item)}>
              <BoardCard item={item} dragging={activeId === boardCardId(item)} busy={moving.has(boardCardId(item))} onMove={onMove} columnLabel={columnLabel} />
            </li>
          ))
        ) : (
          <li className="px-1 py-2 text-sm text-slate-500">{empty}</li>
        )}
      </ul>
    </section>
  )
}

function cardDate(item: BoardItem, t: ContentT): string | null {
  if (item.kind === 'piece') return item.production_date ? formatDate(item.production_date) : t('overview.noDate')
  if (item.status === 'published') return formatDateTime(item.published_at)
  if (item.status === 'scheduled') return formatDateTime(item.scheduled_at)
  return null
}

function BoardCard({
  item,
  dragging,
  busy,
  onMove,
  columnLabel,
}: {
  item: BoardItem
  dragging: boolean
  busy: boolean
  onMove: (item: BoardItem, column: BoardColumn) => void
  columnLabel: (column: BoardColumn) => string
}) {
  const t = useContentT()
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform } = useDraggable({ id: boardCardId(item), data: { item }, disabled: busy })
  const title = titleOf(item)
  const pieceId = item.kind === 'piece' ? item.id : item.piece
  const when = cardDate(item, t)
  const style = transform ? { transform: `translate3d(${transform.x}px, ${transform.y}px, 0)` } : undefined

  return (
    // Pointer drags start anywhere on the card; keyboard drags only from the handle (dnd-kit checks the activator).
    <article
      ref={setNodeRef}
      {...listeners}
      aria-label={title}
      aria-busy={busy || undefined}
      style={style}
      className={`touch-manipulation rounded-md border border-slate-200 bg-white p-2.5 shadow-xs ${dragging ? 'relative z-10 shadow-lg ring-2 ring-sky-300' : ''}`}
    >
      <div className="flex items-start justify-between gap-2">
        <p className="leading-snug font-medium text-slate-900">{title}</p>
        <button
          type="button"
          ref={setActivatorNodeRef}
          {...attributes}
          aria-disabled={busy}
          aria-label={t('overview.dnd.handle', { title })}
          className="inline-flex size-7 shrink-0 cursor-grab items-center justify-center rounded text-slate-500 hover:bg-slate-100 hover:text-slate-800 focus-visible:outline-2 focus-visible:outline-sky-600 active:cursor-grabbing"
        >
          <span aria-hidden="true">⠿</span>
        </button>
      </div>
      <div className="mt-1 flex flex-wrap items-center gap-1.5">
        {item.kind === 'piece' && <FormatBadge format={item.format} />}
        {item.overdue && <span className="inline-block rounded-full bg-red-100 px-2 py-0.5 text-xs font-medium text-red-800">{t('overview.overdue')}</span>}
        {busy && <span className="text-xs text-slate-500">{t('common.saving')}</span>}
      </div>
      <p className="mt-1 text-xs text-slate-500">{item.project_name}</p>
      <p className="flex flex-wrap gap-x-3 text-sm text-slate-600">
        {item.kind === 'variant' && <span>{`${t(`platforms.${item.platform}`)} · ${item.handle}`}</span>}
        {when && <span>{when}</span>}
      </p>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        {item.kind === 'piece' ? (
          <button type="button" className="btn" aria-disabled={busy || undefined} onClick={() => !busy && onMove(item, 'draft')}>
            {t('overview.markProduced')}
          </button>
        ) : (
          <select
            className="input min-h-7 w-auto py-0.5 text-xs"
            aria-label={t('overview.moveTo', { title })}
            value=""
            aria-disabled={busy || undefined}
            onChange={(e) => !busy && e.target.value && onMove(item, e.target.value as BoardColumn)}
          >
            <option value="">{t('overview.moveToPlaceholder')}</option>
            {dropTargets(item).map((column) => (
              <option key={column} value={column}>
                {columnLabel(column)}
              </option>
            ))}
          </select>
        )}
        <Link className="btn" to={contentPaths.piece(pieceId)}>
          {t('overview.openPiece')}
        </Link>
      </div>
    </article>
  )
}
