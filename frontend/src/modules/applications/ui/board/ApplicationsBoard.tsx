import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
  type UniqueIdentifier,
} from '@dnd-kit/core'
import { useMemo, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import type { StatusChoice } from '../../../../api/types'
import { choiceLabel, useLocalizedChoices } from '../../../../i18n/choices'
import { readStorage, writeStorage, type QueryValue } from '../../../../shared/lib'
import { CardSkeleton, Empty, ErrorMessage } from '../../../../shared/ui'
import { useApplications, useMoveApplication, type MoveVariables } from '../../hooks'
import { boardColumns, canDropOn, groupByStatus } from '../../model/board'
import type { ApplicationStatus, JobApplication } from '../../model/types'
import { NextActionIndicator, StaleIndicator } from '../badges/StatusBadge'
import { buildAnnouncements, collisionDetection, makeColumnKeyboardCoordinates } from './dnd'

export const COLLAPSED_STORAGE_KEY = 'job-hunt-crm.board.collapsed'

/** The board shows every match at once; this is the API's max page size. */
const BOARD_PAGE_SIZE = 500

type StageLabel = (stage: string) => string

export function ApplicationsBoard({ filters }: { filters: Record<string, QueryValue> }) {
  const { t } = useTranslation()
  const params = { ...filters, page: undefined, ordering: filters.ordering || '-applied_at', page_size: BOARD_PAGE_SIZE }
  const { data, isLoading, error, isFetching } = useApplications(params)
  const { data: choices, isLoading: choicesLoading, error: choicesError } = useLocalizedChoices()
  const move = useMoveApplication({ silentError: true })
  const [failure, setFailure] = useState<{ title: string; message: string } | null>(null)
  const [collapsed, setCollapsed] = useState<ApplicationStatus[]>(() => {
    const stored = readStorage<unknown>(COLLAPSED_STORAGE_KEY, [])
    return Array.isArray(stored) ? stored.filter((s): s is string => typeof s === 'string') : []
  })
  const [activeId, setActiveId] = useState<UniqueIdentifier | null>(null)

  const items = useMemo(() => data?.results ?? [], [data])
  const statuses = useMemo(() => choices?.status ?? [], [choices])
  const columns = useMemo(() => boardColumns(statuses, items), [statuses, items])
  const columnKeys = useMemo(() => columns.map((c) => c.value), [columns])
  const grouped = useMemo(() => groupByStatus(items, columnKeys), [items, columnKeys])
  // Cards can only move into active statuses.
  const moveTargets = useMemo(() => columns.filter((c) => c.is_active), [columns])
  const byId = useMemo(() => new Map(items.map((a) => [a.id, a])), [items])
  const titleOf = (id: UniqueIdentifier) => byId.get(Number(id))?.position_title ?? String(id)
  const labelOf = (status: string) => choiceLabel('status', status, statuses)
  const stageLabel: StageLabel = (stage) => choiceLabel('stage_reached', stage, choices?.stage_reached)
  const active = activeId === null ? undefined : byId.get(Number(activeId))

  // Keyboard drags step only through columns that accept drops.
  const coordinateGetter = useMemo(() => makeColumnKeyboardCoordinates(() => moveTargets.map((c) => c.value)), [moveTargets])
  const sensors = useSensors(
    // A small distance keeps plain clicks on links and the "move to" menu working.
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter }),
  )

  const moveTo = (application: JobApplication, status: ApplicationStatus) => {
    if (application.status === status) return
    setFailure(null)
    const vars: MoveVariables = { id: application.id, status, title: application.position_title }
    move.mutate(vars, {
      onError: (err) => setFailure({ title: vars.title, message: err instanceof Error ? err.message : t('errors.generic') }),
    })
  }

  const toggleCollapsed = (status: ApplicationStatus) => {
    const next = collapsed.includes(status) ? collapsed.filter((s) => s !== status) : [...collapsed, status]
    setCollapsed(next)
    writeStorage(COLLAPSED_STORAGE_KEY, next)
  }

  const onDragStart = ({ active }: DragStartEvent) => setActiveId(active.id)
  const onDragEnd = ({ active, over }: DragEndEvent) => {
    setActiveId(null)
    const application = byId.get(Number(active.id))
    if (application && over && canDropOn(over.id, moveTargets)) moveTo(application, over.id)
  }

  if (isLoading || choicesLoading) return <CardSkeleton count={4} />

  return (
    <div aria-busy={isFetching}>
      <ErrorMessage error={error ?? choicesError} />
      {failure && (
        <div role="alert" className="mb-3 flex items-start justify-between gap-3 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
          <span>{t('board.moveFailed', failure)}</span>
          <button type="button" className="btn-link shrink-0 text-red-800" onClick={() => setFailure(null)}>
            {t('board.dismiss')}
          </button>
        </div>
      )}
      {data && data.count > items.length && (
        <p className="mb-3 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          {t('board.truncated', { shown: items.length, count: data.count })}
        </p>
      )}
      <DndContext
        sensors={sensors}
        collisionDetection={collisionDetection}
        onDragStart={onDragStart}
        onDragEnd={onDragEnd}
        onDragCancel={() => setActiveId(null)}
        accessibility={{
          announcements: buildAnnouncements(titleOf, labelOf),
          screenReaderInstructions: { draggable: t('board.instructions') },
        }}
      >
        <div role="group" aria-label={t('board.label')} className="-mx-1 flex snap-x gap-3 overflow-x-auto px-1 pb-3">
          {columns.map((column) => (
            <BoardColumn
              key={column.value}
              status={column.value}
              label={column.label}
              items={grouped[column.value]}
              collapsible={column.is_closed}
              droppable={column.is_active}
              collapsed={collapsed.includes(column.value)}
              onToggle={() => toggleCollapsed(column.value)}
              onMove={moveTo}
              moveTargets={moveTargets}
              stageLabel={stageLabel}
              draggingId={activeId}
            />
          ))}
        </div>
        <DragOverlay>{active ? <CardBody application={active} stageLabel={stageLabel} overlay /> : null}</DragOverlay>
      </DndContext>
    </div>
  )
}

function BoardColumn({
  status,
  label,
  items,
  collapsible,
  droppable,
  collapsed,
  onToggle,
  onMove,
  moveTargets,
  stageLabel,
  draggingId,
}: {
  status: ApplicationStatus
  label: string
  items: JobApplication[]
  collapsible: boolean
  droppable: boolean
  collapsed: boolean
  onToggle: () => void
  onMove: (application: JobApplication, status: ApplicationStatus) => void
  moveTargets: StatusChoice[]
  stageLabel: StageLabel
  draggingId: UniqueIdentifier | null
}) {
  const { t } = useTranslation()
  const { setNodeRef, isOver } = useDroppable({ id: status, disabled: !droppable })
  const width = collapsed ? 'w-14' : 'w-72 sm:w-64 xl:w-72'

  return (
    <section
      ref={setNodeRef}
      aria-label={t('board.columnLabel', { status: label, count: items.length })}
      className={`flex max-h-[75vh] shrink-0 snap-start flex-col rounded-lg border bg-slate-100/70 ${width} ${
        isOver ? 'border-sky-500 ring-2 ring-sky-300' : 'border-slate-200'
      }`}
    >
      <header className={`flex items-center gap-2 px-2 py-2 ${collapsed ? 'flex-col' : 'justify-between'}`}>
        {collapsible && (
          <button
            type="button"
            className="inline-flex size-6 cursor-pointer items-center justify-center rounded text-slate-500 hover:bg-slate-200"
            aria-expanded={!collapsed}
            aria-label={t(collapsed ? 'board.expand' : 'board.collapse', { status: label })}
            onClick={onToggle}
          >
            <span aria-hidden="true">{collapsed ? '›' : '‹'}</span>
          </button>
        )}
        <h2 className={`flex items-center gap-2 text-xs font-semibold tracking-wide text-slate-700 uppercase ${collapsed ? '[writing-mode:vertical-rl]' : 'grow'}`}>
          <span>{label}</span>
          <span className="rounded-full bg-white px-1.5 py-0.5 text-[11px] font-medium text-slate-600 ring-1 ring-slate-200">{items.length}</span>
        </h2>
      </header>
      {!collapsed && (
        <ul className="flex min-h-16 flex-col gap-2 overflow-y-auto px-2 pb-2">
          {items.length ? (
            items.map((a) => (
              <li key={a.id}>
                <BoardCard application={a} onMove={onMove} moveTargets={moveTargets} stageLabel={stageLabel} dragging={draggingId === a.id} />
              </li>
            ))
          ) : (
            <li>
              <Empty>{t('board.empty')}</Empty>
            </li>
          )}
        </ul>
      )}
    </section>
  )
}

function BoardCard({
  application,
  onMove,
  moveTargets,
  stageLabel,
  dragging,
}: {
  application: JobApplication
  onMove: (application: JobApplication, status: ApplicationStatus) => void
  moveTargets: StatusChoice[]
  stageLabel: StageLabel
  dragging: boolean
}) {
  const { t } = useTranslation()
  const { attributes, listeners, setNodeRef, setActivatorNodeRef } = useDraggable({ id: application.id })
  const title = application.position_title

  return (
    // Pointer drags start anywhere on the card; keyboard drags only from the handle (dnd-kit checks the activator).
    <article ref={setNodeRef} {...listeners} className={`touch-manipulation ${dragging ? 'opacity-40' : ''}`}>
      <CardBody
        application={application}
        stageLabel={stageLabel}
        handle={
          <button
            type="button"
            ref={setActivatorNodeRef}
            {...attributes}
            aria-label={t('board.dragHandle', { title })}
            className="inline-flex size-6 shrink-0 cursor-grab items-center justify-center rounded text-slate-400 hover:bg-slate-100 hover:text-slate-700 active:cursor-grabbing"
          >
            <span aria-hidden="true">⠿</span>
          </button>
        }
        footer={
          <select
            className="input mt-2 min-h-7 py-0.5 text-xs"
            aria-label={t('board.moveTo', { title })}
            value=""
            onChange={(e) => e.target.value && onMove(application, e.target.value)}
          >
            <option value="">{t('board.moveToPlaceholder')}</option>
            {moveTargets
              .filter((s) => s.value !== application.status)
              .map((s) => (
                <option key={s.value} value={s.value}>
                  {s.label}
                </option>
              ))}
          </select>
        }
      />
    </article>
  )
}

function CardBody({
  application: a,
  stageLabel,
  handle,
  footer,
  overlay = false,
}: {
  application: JobApplication
  stageLabel: StageLabel
  handle?: ReactNode
  footer?: ReactNode
  overlay?: boolean
}) {
  const { t } = useTranslation()
  const contact = a.contacts_detail[0]?.full_name
  return (
    <div className={`rounded-md border border-slate-200 bg-white p-2.5 shadow-xs ${overlay ? 'rotate-1 shadow-lg ring-2 ring-sky-300' : ''}`}>
      <div className="flex items-start justify-between gap-2">
        <Link className="btn-link leading-snug" to={`/applications/${a.id}`}>
          {a.position_title}
        </Link>
        {handle}
      </div>
      <p className="mt-0.5 text-xs font-medium text-slate-700">{a.company_name}</p>
      <dl className="mt-2 space-y-1 text-xs text-slate-600">
        {a.stage_reached && a.stage_reached !== 'none' && (
          <div>
            <dt className="sr-only">{t('common.stageReached')}</dt>
            <dd>{stageLabel(a.stage_reached)}</dd>
          </div>
        )}
        <div>
          <dt className="sr-only">{t('common.lastContact')}</dt>
          <dd className="flex flex-wrap items-center gap-1.5">
            <span>
              {a.days_since_last_contact === null ? t('board.noContactYet') : t('board.daysSinceContact', { count: a.days_since_last_contact })}
            </span>
            <StaleIndicator isStale={a.is_stale} days={a.days_since_last_contact} />
            <NextActionIndicator application={a} />
          </dd>
        </div>
        {contact && (
          <div>
            <dt className="sr-only">{t('common.contact')}</dt>
            <dd>{contact}</dd>
          </div>
        )}
      </dl>
      {footer}
    </div>
  )
}
