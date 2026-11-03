import { useEffect, useId, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { Option as Choice } from '../lib/option'

interface MultiSelectProps {
  label: string
  options: Choice[]
  value: string[]
  onChange: (value: string[]) => void
  placeholder?: string
}

/** Compact disclosure with a checkbox list; used for status filters and contact pickers. */
export function MultiSelect({ label, options, value, onChange, placeholder }: MultiSelectProps) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const panelId = useId()
  const rootRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const onDocClick = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    document.addEventListener('mousedown', onDocClick)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDocClick)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  const toggle = (v: string) =>
    onChange(value.includes(v) ? value.filter((x) => x !== v) : [...value, v])

  const summary = value.length
    ? options
        .filter((o) => value.includes(o.value))
        .map((o) => o.label)
        .join(', ')
    : (placeholder ?? t('common.any'))

  return (
    <div className="relative" ref={rootRef}>
      <span className="field-label" aria-hidden="true">
        {label}
      </span>
      <button
        type="button"
        className="input flex w-full items-center justify-between gap-2 text-left"
        aria-label={`${label}: ${summary}`}
        aria-expanded={open}
        aria-controls={panelId}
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
                onChange={() => toggle(o.value)}
              />
              {o.label}
            </label>
          ))}
          {value.length > 0 && (
            <button type="button" className="btn-link w-full px-2 py-1 text-left" onClick={() => onChange([])}>
              {t('multiSelect.clear')}
            </button>
          )}
        </fieldset>
      )}
    </div>
  )
}
