import { useId, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { deleteBlocker } from '../model/rules'
import type { AnyCatalogItem } from '../model/types'

export function IconButton({ label, disabled, onClick, children }: { label: string; disabled: boolean; onClick: () => void; children: ReactNode }) {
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

/**
 * A checkbox or radio saved on change. With a `reason` it is disabled, and the reason is
 * shown on hover (the wrapper's title: disabled inputs get no pointer events) and read by
 * assistive tech as the control's description.
 */
export function FlagCheckbox({
  label,
  checked,
  reason,
  onChange,
  type = 'checkbox',
  name,
}: {
  label: string
  checked: boolean
  reason?: string
  onChange: (value: boolean) => void
  type?: 'checkbox' | 'radio'
  name?: string
}) {
  const reasonId = useId()
  return (
    <span title={reason} className="inline-flex size-6 items-center justify-center">
      <input
        type={type}
        name={name}
        className="size-4 cursor-pointer accent-sky-700 disabled:cursor-not-allowed"
        aria-label={label}
        aria-describedby={reason ? reasonId : undefined}
        checked={checked}
        disabled={!!reason}
        onChange={(e) => onChange(e.target.checked)}
      />
      {reason && (
        <span id={reasonId} className="sr-only">
          {reason}
        </span>
      )}
    </span>
  )
}

/**
 * The item's name, editable in place and saved on blur. A built-in item shows its
 * translated default name; clearing the field (or typing that name back) restores it.
 */
export function NameField({
  item,
  name,
  builtinName,
  error,
  onSave,
}: {
  item: AnyCatalogItem
  name: string
  builtinName?: string
  error?: string
  onSave: (label: string) => void
}) {
  const { t } = useTranslation()
  const id = useId()
  const [value, setValue] = useState(name)
  const customised = item.label.trim() !== ''
  const hint = builtinName
    ? customised
      ? t('settings.catalog.customName', { name: builtinName })
      : t('settings.catalog.defaultName')
    : undefined

  const commit = () => {
    const typed = value.trim()
    // An item without a built-in name needs one: put the stored name back.
    if (!typed && !builtinName) return setValue(name)
    const label = !typed || typed === builtinName ? '' : typed
    if (label !== item.label) onSave(label)
    else setValue(label || builtinName || name)
  }

  const describedBy = [hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(' ') || undefined
  return (
    <div className="min-w-40">
      <input
        className="input"
        aria-label={t('settings.catalog.nameFor', { name })}
        aria-invalid={!!error}
        aria-describedby={describedBy}
        title={t('settings.catalog.keyTooltip', { key: item.key })}
        value={value}
        maxLength={80}
        onChange={(e) => setValue(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur()
          if (e.key === 'Escape') setValue(name)
        }}
      />
      {hint && (
        <p id={`${id}-hint`} className="mt-0.5 text-[11px] text-slate-500">
          {hint}
        </p>
      )}
      {error && (
        <p id={`${id}-error`} role="alert" className="mt-1 text-xs text-red-700">
          {error}
        </p>
      )}
    </div>
  )
}

/** "Delete" for sighted users, "Delete <name>" for assistive tech; explains why when blocked. */
export function DeleteButton({ item, name, onDelete }: { item: AnyCatalogItem; name: string; onDelete: () => void }) {
  const { t } = useTranslation()
  const reasonId = useId()
  const blocker = deleteBlocker(item)
  const reason =
    blocker === 'default'
      ? t('settings.catalog.cannotDeleteDefault')
      : blocker === 'inUse'
        ? t('settings.catalog.cannotDeleteInUse', { count: item.usage_count })
        : undefined
  // aria-disabled (not `disabled`) keeps the button focusable so the reason stays reachable.
  return (
    <>
      <button
        type="button"
        className="btn btn-danger aria-disabled:cursor-not-allowed aria-disabled:opacity-50"
        aria-label={t('settings.catalog.deleteFor', { name })}
        aria-disabled={reason ? true : undefined}
        aria-describedby={reason ? reasonId : undefined}
        title={reason}
        onClick={() => !reason && onDelete()}
      >
        {t('settings.catalog.delete')}
      </button>
      {reason && (
        <span id={reasonId} className="sr-only">
          {reason}
        </span>
      )}
    </>
  )
}
