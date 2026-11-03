import { useId, useState, type FormEvent, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { fieldErrors } from '../../api/client'
import { catalogResource, type CatalogKind } from '../../api/hooks'
import { STATUS_COLORS, type CatalogItem, type Id, type StatusColor, type StatusItem } from '../../api/types'
import { ErrorMessage, TableSkeleton, SelectField, TextField } from '../../components/ui'
import { choiceLabel, type ChoiceGroup } from '../../i18n/choices'
import { statusTone } from '../../lib/catalog'
import { useConfirm } from '../../shared/ui/useConfirm'

const GROUP: Record<CatalogKind, ChoiceGroup> = { statuses: 'status', sources: 'source', stages: 'stage_reached' }

type Item = CatalogItem & Partial<Pick<StatusItem, 'color' | 'counts_as_active' | 'is_closed'>>
const CATALOGS = {
  statuses: catalogResource<Item>('statuses'),
  sources: catalogResource<Item>('sources'),
  stages: catalogResource<Item>('stages'),
}

const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error))

/** Inline editor for one option catalog: rename, recolor, flags, reorder, (de)activate, delete, add. */
export function CatalogEditor({ kind }: { kind: CatalogKind }) {
  const catalog = CATALOGS[kind]
  const { t } = useTranslation()
  const isStatus = kind === 'statuses'
  const group = GROUP[kind]
  const { data: items, isLoading, error } = catalog.useList()
  const update = catalog.useUpdate()
  const remove = catalog.useDelete()
  const reorder = catalog.useReorder()
  // The last failed action per row, shown next to that row's name.
  const [rowErrors, setRowErrors] = useState<Record<Id, string>>({})
  const { confirm, confirmDialog } = useConfirm()

  if (isLoading) return <TableSkeleton rows={3} columns={6} />
  if (!items) return <ErrorMessage error={error} />

  const builtinName = (key: string) => choiceLabel(group, key)
  const nameOf = (item: Item) => item.label || builtinName(item.key)
  const fail = (id: Id) => (err: unknown) => setRowErrors((e) => ({ ...e, [id]: errorText(err) }))
  const clear = (id: Id) => setRowErrors((e) => Object.fromEntries(Object.entries(e).filter(([k]) => k !== String(id))))

  const patch = (item: Item, data: Partial<Item>) => {
    clear(item.id)
    update.mutate({ id: item.id, data }, { onError: fail(item.id) })
  }

  const move = (index: number, step: -1 | 1) => {
    const ids = items.map((i) => i.id)
    const target = index + step
    ;[ids[index], ids[target]] = [ids[target], ids[index]]
    reorder.mutate(ids, { onError: fail(items[index].id) })
  }

  const destroy = (item: Item) => {
    void confirm({
      title: t('settings.catalog.deleteConfirm', { name: nameOf(item) }),
      confirmLabel: t('confirm.delete'),
      destructive: true,
      // A failure closes the dialog too: it is reported next to the row.
      onConfirm: () => {
        clear(item.id)
        return remove.mutateAsync(item.id).catch(fail(item.id))
      },
    })
  }

  return (
    <>
      {confirmDialog}
      <div className="overflow-x-auto">
        <table className="table">
          <thead>
            <tr>
              <th>{t('settings.catalog.columns.order')}</th>
              <th>{t('settings.catalog.columns.name')}</th>
              <th>{t('settings.catalog.columns.key')}</th>
              {isStatus && (
                <>
                  <th>{t('settings.catalog.columns.color')}</th>
                  <th>{t('settings.catalog.columns.countsAsActive')}</th>
                  <th>{t('settings.catalog.columns.closed')}</th>
                </>
              )}
              <th>{t('settings.catalog.columns.active')}</th>
              <th>{t('settings.catalog.columns.default')}</th>
              <th>{t('settings.catalog.columns.usage')}</th>
              <th>
                <span className="sr-only">{t('common.actions')}</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {items.map((item, index) => {
              const name = nameOf(item)
              return (
                <tr key={item.id}>
                  <td className="whitespace-nowrap">
                    <IconButton label={t('settings.catalog.moveUp', { name })} disabled={index === 0 || reorder.isPending} onClick={() => move(index, -1)}>
                      ↑
                    </IconButton>
                    <IconButton
                      label={t('settings.catalog.moveDown', { name })}
                      disabled={index === items.length - 1 || reorder.isPending}
                      onClick={() => move(index, 1)}
                    >
                      ↓
                    </IconButton>
                  </td>
                  <td className="min-w-48">
                    <NameInput
                      // Re-mounts after a save so the field shows the stored label.
                      key={item.label}
                      item={item}
                      name={name}
                      placeholder={builtinName(item.key)}
                      error={rowErrors[item.id]}
                      onSave={(label) => patch(item, { label })}
                    />
                  </td>
                  <td className="whitespace-nowrap">
                    <code className="text-xs text-slate-500">{item.key}</code>
                    {!item.is_active && (
                      <span className="ml-1.5 rounded bg-slate-200 px-1 py-0.5 text-[11px] text-slate-600">{t('settings.catalog.inactive')}</span>
                    )}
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
                          <span aria-hidden="true" className={`rounded px-1.5 py-0.5 text-xs font-medium whitespace-nowrap ring-1 ring-inset ${statusTone(item.color)}`}>
                            {name}
                          </span>
                        </span>
                      </td>
                      <td>
                        <Check
                          label={t('settings.catalog.countsAsActiveFor', { name })}
                          checked={!!item.counts_as_active}
                          disabled={item.is_closed}
                          onChange={(v) => patch(item, { counts_as_active: v })}
                        />
                      </td>
                      <td>
                        <Check
                          label={t('settings.catalog.closedFor', { name })}
                          checked={!!item.is_closed}
                          disabled={item.counts_as_active}
                          onChange={(v) => patch(item, { is_closed: v })}
                        />
                      </td>
                    </>
                  )}
                  <td>
                    <Check
                      label={t('settings.catalog.activeFor', { name })}
                      checked={item.is_active}
                      // The default must stay active; pick another default first.
                      disabled={item.is_default}
                      onChange={(v) => patch(item, { is_active: v })}
                    />
                  </td>
                  <td>
                    <span className="inline-flex size-6 items-center justify-center">
                      <input
                        type="radio"
                        name={`default-${kind}`}
                        className="size-4 cursor-pointer accent-sky-700 disabled:cursor-not-allowed"
                        aria-label={t('settings.catalog.defaultFor', { name })}
                        checked={item.is_default}
                        disabled={!item.is_active}
                        onChange={() => patch(item, { is_default: true })}
                      />
                    </span>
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
      </div>
      <AddItemForm kind={kind} />
    </>
  )
}

function IconButton({ label, disabled, onClick, children }: { label: string; disabled: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
      className="inline-flex size-7 cursor-pointer items-center justify-center rounded text-slate-600 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-30"
    >
      <span aria-hidden="true">{children}</span>
    </button>
  )
}

function Check({ label, checked, disabled, onChange }: { label: string; checked: boolean; disabled?: boolean; onChange: (value: boolean) => void }) {
  return (
    <span className="inline-flex size-6 items-center justify-center">
      <input
        type="checkbox"
        className="size-4 cursor-pointer accent-sky-700 disabled:cursor-not-allowed"
        aria-label={label}
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
      />
    </span>
  )
}

function NameInput({
  item,
  name,
  placeholder,
  error,
  onSave,
}: {
  item: Item
  name: string
  placeholder: string
  error?: string
  onSave: (label: string) => void
}) {
  const { t } = useTranslation()
  const id = useId()
  const [value, setValue] = useState(item.label)
  const commit = () => {
    if (value.trim() !== item.label) onSave(value.trim())
  }
  return (
    <>
      <input
        className="input"
        aria-label={t('settings.catalog.nameFor', { name })}
        aria-invalid={!!error}
        aria-describedby={error ? `${id}-error` : undefined}
        placeholder={placeholder}
        value={value}
        maxLength={80}
        onChange={(e) => setValue(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur()
          if (e.key === 'Escape') setValue(item.label)
        }}
      />
      {error && (
        <p id={`${id}-error`} role="alert" className="mt-1 text-xs text-red-700">
          {error}
        </p>
      )}
    </>
  )
}

function DeleteButton({ item, name, onDelete }: { item: Item; name: string; onDelete: () => void }) {
  const { t } = useTranslation()
  const reasonId = useId()
  const reason = item.is_default
    ? t('settings.catalog.cannotDeleteDefault')
    : item.usage_count > 0
      ? t('settings.catalog.cannotDeleteInUse', { count: item.usage_count })
      : undefined
  // aria-disabled (not `disabled`) keeps the button focusable so the reason stays reachable.
  return (
    <>
      <button
        type="button"
        className="btn btn-danger aria-disabled:cursor-not-allowed aria-disabled:opacity-50"
        aria-disabled={reason ? true : undefined}
        aria-describedby={reason ? reasonId : undefined}
        title={reason}
        onClick={() => !reason && onDelete()}
      >
        {t('settings.catalog.deleteItem', { name })}
      </button>
      {reason && (
        <span id={reasonId} className="sr-only">
          {reason}
        </span>
      )}
    </>
  )
}

function AddItemForm({ kind }: { kind: CatalogKind }) {
  const { t } = useTranslation()
  const create = CATALOGS[kind].useCreate()
  const [label, setLabel] = useState('')
  const [color, setColor] = useState<StatusColor>('slate')
  const isStatus = kind === 'statuses'
  const errors = fieldErrors(create.error)
  const nameError = errors.label ?? errors.key ?? (create.error && !errors.color ? errorText(create.error) : undefined)

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!label.trim()) return
    create.mutate({ label: label.trim(), ...(isStatus ? { color } : {}) }, { onSuccess: () => setLabel('') })
  }

  return (
    <form onSubmit={submit} className="mt-3 flex flex-wrap items-start gap-2">
      <TextField
        className="w-64"
        label={t(`settings.${kind}.newLabel`)}
        value={label}
        maxLength={80}
        error={nameError}
        onChange={(e) => setLabel(e.target.value)}
      />
      {isStatus && (
        <SelectField
          label={t('settings.statuses.newColor')}
          options={STATUS_COLORS.map((c) => ({ value: c, label: t(`settings.colors.${c}`) }))}
          value={color}
          error={errors.color}
          onChange={(e) => setColor(e.target.value as StatusColor)}
        />
      )}
      <button type="submit" className="btn btn-primary mt-5" disabled={!label.trim() || create.isPending}>
        {t(`settings.${kind}.add`)}
      </button>
    </form>
  )
}
