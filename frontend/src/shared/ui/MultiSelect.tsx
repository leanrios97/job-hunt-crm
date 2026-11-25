import { useEffect, useId, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { Option as Choice } from '../lib'

interface MultiSelectProps {
  label: string
  options: Choice[]
  value: string[]
  onChange: (value: string[]) => void
  placeholder?: string
  /** Replaces the default summary of the selection on the button (e.g. "All sources"). */
  summary?: string
  /** The last `minSelected` checked options cannot be unchecked, and "clear" is not offered. */
  minSelected?: number
  /** A note under the options, e.g. why an option is locked. */
  hint?: string
  disabled?: boolean
}

/**
 * Compact disclosure with a checkbox list (status, source and kind filters, the "Search in" picker). The
 * panel is a labelled group; Escape closes it and gives the focus back to its button, an outside click
 * closes it without moving the focus.
 */
export function MultiSelect({ label, options, value, onChange, placeholder, summary: customSummary, minSelected = 0, hint, disabled }: MultiSelectProps) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const panelId = useId()
  const rootRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (!open) return
    const onDocClick = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      setOpen(false)
      triggerRef.current?.focus() // the focused checkbox is about to disappear
    }
    document.addEventListener('mousedown', onDocClick)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDocClick)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  const toggle = (v: string) =>
    onChange(value.includes(v) ? value.filter((x) => x !== v) : [...value, v])

  const locked = value.length <= minSelected
  const summary = customSummary ?? (value.length
    ? options
        .filter((o) => value.includes(o.value))
        .map((o) => o.label)
        .join(', ')
    : (placeholder ?? t('common.any')))

  return (
    <div className="relative" ref={rootRef}>
      <span className="field-label" aria-hidden="true">
        {label}
      </span>
      <button
        ref={triggerRef}
        type="button"
        className="input flex w-full items-center justify-between gap-2 text-left"
        aria-label={`${label}: ${summary}`}
        aria-haspopup="true"
        aria-expanded={open}
        aria-controls={panelId}
        disabled={disabled}
        onClick={() => setOpen((o) => !o)}
      >
        <span className="truncate">{summary}</span>
        <span aria-hidden="true" className="text-slate-400">
          ▾
        </span>
      </button>
      {open && (
        <fieldset
          id={panelId}
          className="absolute z-20 mt-1 max-h-72 w-full min-w-48 overflow-auto rounded-md border border-slate-200 bg-white p-1 shadow-lg"
        >
          <legend className="sr-only">{label}</legend>
          {options.map((o) => (
            <label
              key={o.value}
              className="flex min-h-7 cursor-pointer items-center gap-2 rounded px-2 text-sm hover:bg-slate-50"
            >
              <input
                type="checkbox"
                checked={value.includes(o.value)}
                disabled={locked && value.includes(o.value)}
                onChange={() => toggle(o.value)}
              />
              {o.label}
            </label>
          ))}
          {hint && <p className="px-2 py-1 text-xs text-slate-500">{hint}</p>}
          {value.length > 0 && minSelected === 0 && (
            <button type="button" className="btn-link w-full px-2 py-1 text-left" onClick={() => onChange([])}>
              {t('multiSelect.clear')}
            </button>
          )}
        </fieldset>
      )}
    </div>
  )
}
