import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { Id } from '../../../shared/api'
import { ErrorMessage, TableSkeleton, useConfirm } from '../../../shared/ui'
import { useCatalog, useDeleteCatalogItem, useReorderCatalog, useUpdateCatalogItem } from '../hooks'
import { closedBlocker, countsAsActiveBlocker, deactivateBlocker, defaultBlocker, displayName, moveItem } from '../model/rules'
import { statusTone } from '../model/statusTone'
import { CHOICE_GROUP, STATUS_COLORS, type AnyCatalogItem, type CatalogKind, type StatusColor } from '../model/types'
import { AddItemForm } from './AddItemForm'
import { DeleteButton, FlagCheckbox, IconButton, NameField } from './controls'
import { errorText, useBlockerText } from './text'

/** Inline editor for one option catalog: rename, recolor, flags, reorder, availability, delete, add. */
export function CatalogEditor({ kind }: { kind: CatalogKind }) {
  const { t } = useTranslation()
  const blockerText = useBlockerText()
  const isStatus = kind === 'statuses'
  const { data: items, isLoading, error } = useCatalog(kind)
  const update = useUpdateCatalogItem(kind)
  const remove = useDeleteCatalogItem(kind)
  const reorder = useReorderCatalog(kind)
  // The last failed action per row, shown under that row's name.
  const [rowErrors, setRowErrors] = useState<Record<Id, string>>({})
  const { confirm, confirmDialog } = useConfirm()

  if (isLoading) return <TableSkeleton rows={3} columns={isStatus ? 9 : 6} />
  if (!items) return <ErrorMessage error={error} />

  // Keys come from the backend at runtime, so they bypass the typed key union.
  const translate = t as unknown as (key: string, options: { defaultValue: string }) => string
  const builtinName = (key: string) => translate(`choices.${CHOICE_GROUP[kind]}.${key}`, { defaultValue: '' }) || undefined
  const nameOf = (item: AnyCatalogItem) => displayName(item, builtinName)
  const fail = (id: Id) => (err: unknown) => setRowErrors((e) => ({ ...e, [id]: errorText(err) }))
  const clear = (id: Id) => setRowErrors((e) => Object.fromEntries(Object.entries(e).filter(([k]) => k !== String(id))))

  const patch = (item: AnyCatalogItem, data: Partial<AnyCatalogItem>) => {
    clear(item.id)
    update.mutate({ id: item.id, data }, { onError: fail(item.id) })
  }

  // A failed reorder is reported on the row whose arrow was pressed, and a retry clears it.
  const move = (item: AnyCatalogItem, index: number, step: -1 | 1) => {
    clear(item.id)
    const ids = moveItem(
      items.map((i) => i.id),
      index,
      step,
    )
    reorder.mutate(ids, { onError: fail(item.id) })
  }

  const destroy = (item: AnyCatalogItem) => {
    void confirm({
      title: t('settings.catalog.deleteConfirm', { name: nameOf(item) }),
      confirmLabel: t('confirm.delete'),
      destructive: true,
      // A failure closes the dialog too: it is reported under the row's name.
      onConfirm: () => {
        clear(item.id)
        return remove.mutateAsync(item.id).catch(fail(item.id))
      },
    })
  }

  return (
    <>
      {confirmDialog}
      {/* Headers wrap so the status table fits a 1366px screen without scrolling sideways. */}
      <table className="table [&_th]:whitespace-normal">
        <thead>
          <tr>
            <th className="w-20">{t('settings.catalog.columns.order')}</th>
            <th>{t('settings.catalog.columns.name')}</th>
            {isStatus && (
              <>
                <th className="w-44">{t('settings.catalog.columns.color')}</th>
                <th className="w-28">{t('settings.catalog.columns.countsAsActive')}</th>
                <th className="w-24">{t('settings.catalog.columns.closed')}</th>
              </>
            )}
            <th className="w-24">{t('settings.catalog.columns.active')}</th>
            <th className="w-28">{t('settings.catalog.columns.default')}</th>
            <th className="w-20 text-right">{t('settings.catalog.columns.usage')}</th>
            <th className="w-24">
              <span className="sr-only">{t('common.actions')}</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {items.map((item, index) => {
            const name = nameOf(item)
            const deactivate = item.is_active ? deactivateBlocker(item) : null
            return (
              <tr key={item.id}>
                <td className="whitespace-nowrap">
                  <IconButton label={t('settings.catalog.moveUp', { name })} disabled={index === 0 || reorder.isPending} onClick={() => move(item, index, -1)}>
                    ↑
                  </IconButton>
                  <IconButton
                    label={t('settings.catalog.moveDown', { name })}
                    disabled={index === items.length - 1 || reorder.isPending}
                    onClick={() => move(item, index, 1)}
                  >
                    ↓
                  </IconButton>
                </td>
                <td>
                  <NameField
                    // Re-mounts after a save so the field shows the stored name.
                    key={`${item.label}|${name}`}
                    item={item}
                    name={name}
                    builtinName={builtinName(item.key)}
                    error={rowErrors[item.id]}
                    onSave={(label) => patch(item, { label })}
                  />
                </td>
                {isStatus && (
                  <>
                    <td>
                      <span className="flex items-center gap-2">
                        <select
                          className="input w-auto"
                          aria-label={t('settings.catalog.colorFor', { name })}
                          value={item.color}
                          onChange={(e) => patch(item, { color: e.target.value as StatusColor })}
                        >
                          {STATUS_COLORS.map((c) => (
                            <option key={c} value={c}>
                              {t(`settings.colors.${c}`)}
                            </option>
                          ))}
                        </select>
                        <span aria-hidden="true" className={`size-4 shrink-0 rounded ring-1 ring-inset ${statusTone(item.color)}`} />
                      </span>
                    </td>
                    <td>
                      <FlagCheckbox
                        label={t('settings.catalog.countsAsActiveFor', { name })}
                        checked={!!item.counts_as_active}
                        reason={blockerText(countsAsActiveBlocker(item))}
                        onChange={(v) => patch(item, { counts_as_active: v })}
                      />
                    </td>
                    <td>
                      <FlagCheckbox
                        label={t('settings.catalog.closedFor', { name })}
                        checked={!!item.is_closed}
                        reason={blockerText(closedBlocker(item))}
                        onChange={(v) => patch(item, { is_closed: v })}
                      />
                    </td>
                  </>
                )}
                <td>
                  <FlagCheckbox
                    label={t('settings.catalog.activeFor', { name })}
                    checked={item.is_active}
                    reason={blockerText(deactivate)}
                    onChange={(v) => patch(item, { is_active: v })}
                  />
                </td>
                <td>
                  <FlagCheckbox
                    type="radio"
                    name={`default-${kind}`}
                    label={t('settings.catalog.defaultFor', { name })}
                    checked={item.is_default}
                    reason={item.is_default ? undefined : blockerText(defaultBlocker(item))}
                    onChange={() => patch(item, { is_default: true })}
                  />
                </td>
                <td className="text-right tabular-nums">{item.usage_count}</td>
                <td>
                  <DeleteButton item={item} name={name} onDelete={() => destroy(item)} />
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
      <AddItemForm kind={kind} />
    </>
  )
}
