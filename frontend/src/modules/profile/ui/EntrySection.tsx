import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { moveItem, nextOrder } from '../../../shared/lib'
import { Empty, OverflowMenu } from '../../../shared/ui'
import type { FieldDef, SaveMutation } from '../model/fields'
import type { Id } from '../../../shared/api'
import { EntryDrawer } from './EntryDrawer'
import { SectionCard } from './SectionCard'
import { DragHandle, SortableList } from './SortableList'
import { useEntryEditor } from './useEntryEditor'

export interface SectionLabels {
  title: string
  add: string
  newTitle: string
  editTitle: string
  empty: string
}

/** A titled slice of a section's entries, e.g. the projects of one experience. */
export interface EntryGroup<T> {
  key: string
  /** Accessible name of the group. */
  label: string
  heading: ReactNode
  items: T[]
}

interface EntrySectionProps<T extends { id: Id; order: number }> {
  /** Anchor id for the section index. */
  id: string
  labels: SectionLabels
  items: T[]
  fields: FieldDef[]
  save: SaveMutation
  /** Resolves once deleted; the confirmation stays pending until then. */
  onDelete: (id: Id) => Promise<unknown>
  onReorder: (next: T[]) => void
  /** A reorder of this section is being saved. */
  reordering?: boolean
  /** Accessible name of an entry (also its row button's visible text). */
  nameOf: (item: T) => string
  /** Secondary line(s) of a row. */
  meta?: (item: T) => ReactNode
  /** Right-aligned detail of a row, e.g. its dates. */
  aside?: (item: T) => ReactNode
  /**
   * Splits the entries into titled groups, each reordered on its own. A reorder sends every
   * entry, group after group, so the saved order follows the groups.
   */
  groupBy?: (items: T[]) => EntryGroup<T>[]
}

/**
 * One profile section (experience, projects, education): an ordered list of entries that
 * open in a drawer to edit, reorder by drag and drop or from each row's menu, and are
 * deleted from the menu or the drawer after an in-app confirmation.
 */
export function EntrySection<T extends { id: Id; order: number }>({
  id,
  labels,
  items,
  fields,
  save,
  onDelete,
  onReorder,
  reordering,
  nameOf,
  meta,
  aside,
  groupBy,
}: EntrySectionProps<T>) {
  const { t } = useTranslation()
  const editor = useEntryEditor<T>({ items, save, onDelete, nameOf })
  const { editing } = editor
  const groups = groupBy?.(items)
  const reorderGroup = (key: string, next: T[]) => onReorder((groups ?? []).flatMap((g) => (g.key === key ? next : g.items)))

  const renderList = (list: T[], reorder: (next: T[]) => void, scope: string) => {
    const move = (index: number, to: number) => reorder(moveItem(list, index, to))
    return (
      <SortableList
        items={list}
        onReorder={reorder}
        scope={scope}
        className="divide-y divide-slate-100 px-2 py-1"
        renderItem={(item, { index, handle }) => (
          <div className="flex items-center gap-1 bg-white py-1.5">
            <DragHandle handle={handle} />
            <button
              type="button"
              onClick={() => editor.open(item)}
              aria-label={t('profile.editItem', { name: nameOf(item) })}
              className="group flex min-w-0 flex-1 flex-col gap-x-4 rounded-md px-2 py-1.5 text-left hover:bg-slate-50 sm:flex-row sm:items-baseline sm:justify-between"
            >
              <span className="min-w-0">
                <span className="block font-medium text-slate-900 group-hover:text-sky-800">{nameOf(item)}</span>
                {meta && <span className="block text-xs text-slate-500">{meta(item)}</span>}
              </span>
              {aside && <span className="shrink-0 text-xs text-slate-500 tabular-nums">{aside(item)}</span>}
            </button>
            <OverflowMenu
              label={t('profile.rowActions', { name: nameOf(item) })}
              items={[
                { label: t('common.edit'), onSelect: () => editor.open(item) },
                { label: t('profile.moveUp'), onSelect: () => move(index, index - 1), disabled: index === 0 },
                { label: t('profile.moveDown'), onSelect: () => move(index, index + 1), disabled: index === list.length - 1 },
                { label: t('common.delete'), onSelect: () => editor.askDelete(item), destructive: true },
              ]}
            />
          </div>
        )}
      />
    )
  }

  return (
    <SectionCard
      id={id}
      title={labels.title}
      count={items.length}
      saving={reordering}
      headingRef={editor.headingRef}
      actions={
        <button type="button" className="btn" onClick={() => editor.open('new')}>
          <span aria-hidden="true">+</span> {labels.add}
        </button>
      }
    >
      {items.length === 0 ? (
        <Empty>{labels.empty}</Empty>
      ) : (
        <>
          {groups
            ? groups.map((group) => (
                <div key={group.key} role="group" aria-label={group.label} className="border-t border-slate-100 first:border-t-0">
                  <h3 className="flex flex-wrap items-center gap-2 px-4 pt-3 text-xs font-semibold text-slate-700">{group.heading}</h3>
                  {renderList(group.items, (next) => reorderGroup(group.key, next), `${id}-${group.key}`)}
                </div>
              ))
            : renderList(items, onReorder, id)}
          {items.length > 1 && <p className="border-t border-slate-100 px-4 py-2 text-xs text-slate-500">{t('profile.reorderHint')}</p>}
        </>
      )}
      {editing && (
        <EntryDrawer
          key={editing === 'new' ? 'new' : editing.id}
          title={editing === 'new' ? labels.newTitle : labels.editTitle}
          fields={fields}
          save={save}
          item={editing === 'new' ? undefined : editing}
          createDefaults={{ order: nextOrder(items) }}
          onClose={editor.close}
          onDelete={editing === 'new' ? undefined : () => editor.askDelete(editing)}
          returnFocus={editor.returnFocus}
        />
      )}
      {editor.confirmDialog}
    </SectionCard>
  )
}
