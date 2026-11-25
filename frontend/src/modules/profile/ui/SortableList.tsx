import { DndContext, PointerSensor, useDraggable, useDroppable, useSensor, useSensors, type DragEndEvent } from '@dnd-kit/core'
import type { ReactNode } from 'react'
import type { Id } from '../../../shared/api'
import { moveItem } from '../../../shared/lib'

export interface DragHandleProps {
  ref: (el: HTMLElement | null) => void
  [key: string]: unknown
}

interface SortableListProps<T extends { id: Id }> {
  items: T[]
  onReorder: (next: T[]) => void
  renderItem: (item: T, ctx: { index: number; handle: DragHandleProps; dragging: boolean }) => ReactNode
  className?: string
  itemClassName?: string
  /** Lists side by side (skill categories) need distinct ids so a drop never crosses lists. */
  scope?: string
}

/**
 * Pointer drag and drop for a short list. The keyboard alternative lives in each row's own
 * controls (Move up / Move down), so the drag handle is a mouse/touch affordance only.
 */
export function SortableList<T extends { id: Id }>({ items, onReorder, renderItem, className, itemClassName = '', scope = 'list' }: SortableListProps<T>) {
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }))
  const key = (id: Id) => `${scope}:${id}`

  const onDragEnd = ({ active, over }: DragEndEvent) => {
    if (!over || active.id === over.id) return
    const from = items.findIndex((item) => key(item.id) === active.id)
    const to = items.findIndex((item) => key(item.id) === over.id)
    if (from < 0 || to < 0) return
    onReorder(moveItem(items, from, to))
  }

  return (
    <DndContext sensors={sensors} onDragEnd={onDragEnd}>
      <ul className={className}>
        {items.map((item, index) => (
          <SortableItem key={item.id} id={key(item.id)} className={itemClassName}>
            {(handle, dragging) => renderItem(item, { index, handle, dragging })}
          </SortableItem>
        ))}
      </ul>
    </DndContext>
  )
}

function SortableItem({ id, className, children }: { id: string; className: string; children: (handle: DragHandleProps, dragging: boolean) => ReactNode }) {
  const { setNodeRef, setActivatorNodeRef, listeners, transform, isDragging } = useDraggable({ id })
  const { setNodeRef: setDropRef, isOver } = useDroppable({ id })
  const style = transform ? { transform: `translate3d(${transform.x}px, ${transform.y}px, 0)`, zIndex: 10, position: 'relative' as const } : undefined
  const indicator = isOver && !isDragging ? 'ring-2 ring-sky-500 ring-offset-1' : ''
  return (
    <li ref={setDropRef} className={`${className} ${indicator} rounded-md`}>
      <div ref={setNodeRef} style={style} className={isDragging ? 'opacity-80 shadow-lg' : undefined}>
        {children({ ref: setActivatorNodeRef, ...listeners }, isDragging)}
      </div>
    </li>
  )
}

/** Six-dot grip shown as the drag handle. Hidden from assistive tech (see SortableList). */
export function DragHandle({ handle, className = '' }: { handle: DragHandleProps; className?: string }) {
  const { ref, ...listeners } = handle
  return (
    <span
      ref={ref}
      {...listeners}
      aria-hidden="true"
      className={`inline-flex size-6 shrink-0 cursor-grab touch-none items-center justify-center rounded text-slate-400 hover:bg-slate-100 hover:text-slate-600 active:cursor-grabbing ${className}`}
    >
      <svg viewBox="0 0 12 16" className="size-3.5" fill="currentColor">
        <circle cx="3" cy="3" r="1.3" />
        <circle cx="9" cy="3" r="1.3" />
        <circle cx="3" cy="8" r="1.3" />
        <circle cx="9" cy="8" r="1.3" />
        <circle cx="3" cy="13" r="1.3" />
        <circle cx="9" cy="13" r="1.3" />
      </svg>
    </span>
  )
}
