import { useId, type InputHTMLAttributes, type TextareaHTMLAttributes } from 'react'
import type { Option } from '../lib'
import { Combobox, type ComboboxProps } from './Combobox'
import { Select, type SelectChangeEvent, type SelectItem } from './Select'

interface FieldProps {
  label: string
  hint?: string
  error?: string
  className?: string
}

function describedBy(id: string, hint?: string, error?: string) {
  return [hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(' ') || undefined
}

function FieldMeta({ id, hint, error }: { id: string; hint?: string; error?: string }) {
  return (
    <>
      {hint && (
        <p id={`${id}-hint`} className="mt-1 text-xs text-ink-3">
          {hint}
        </p>
      )}
      {error && (
        <p id={`${id}-error`} className="mt-1 text-xs text-danger">
          {error}
        </p>
      )}
    </>
  )
}

export function TextField({
  label,
  hint,
  error,
  className,
  ...props
}: FieldProps & InputHTMLAttributes<HTMLInputElement>) {
  const id = useId()
  return (
    <div className={className}>
      <label htmlFor={id} className="field-label">
        {label}
      </label>
      <input id={id} className="input" aria-invalid={!!error} aria-describedby={describedBy(id, hint, error)} {...props} />
      <FieldMeta id={id} hint={hint} error={error} />
    </div>
  )
}

export function TextAreaField({
  label,
  hint,
  error,
  className,
  ...props
}: FieldProps & TextareaHTMLAttributes<HTMLTextAreaElement>) {
  const id = useId()
  return (
    <div className={className}>
      <label htmlFor={id} className="field-label">
        {label}
      </label>
      <textarea id={id} className="input" aria-invalid={!!error} aria-describedby={describedBy(id, hint, error)} {...props} />
      <FieldMeta id={id} hint={hint} error={error} />
    </div>
  )
}

interface SelectFieldProps extends FieldProps {
  options: readonly (Option | SelectItem)[]
  /** A first option with the empty value (e.g. "Any"), choosable to clear the field. */
  emptyLabel?: string
  /** Shown while the value matches no option; unlike `emptyLabel` it is not an option. */
  placeholder?: string
  value: string
  onChange?: (event: SelectChangeEvent) => void
  disabled?: boolean
  required?: boolean
  name?: string
}

/** A labelled custom select (see Select) with its hint and error lines. */
export function SelectField({ label, hint, error, className, options, emptyLabel, ...props }: SelectFieldProps) {
  const id = useId()
  const labelId = `${id}-label`
  const items = emptyLabel !== undefined ? [{ value: '', label: emptyLabel }, ...options] : options
  return (
    <div className={className}>
      <label id={labelId} htmlFor={id} className="field-label">
        {label}
      </label>
      <Select
        id={id}
        aria-labelledby={labelId}
        aria-invalid={!!error}
        aria-describedby={describedBy(id, hint, error)}
        options={items}
        {...props}
      />
      <FieldMeta id={id} hint={hint} error={error} />
    </div>
  )
}

/** A labelled text field with suggestions (see Combobox) and its hint and error lines. */
export function ComboboxField({ label, hint, error, className, ...props }: FieldProps & Omit<ComboboxProps, 'id'>) {
  const id = useId()
  return (
    <div className={className}>
      <label htmlFor={id} className="field-label">
        {label}
      </label>
      <Combobox id={id} aria-invalid={!!error} aria-describedby={describedBy(id, hint, error)} {...props} />
      <FieldMeta id={id} hint={hint} error={error} />
    </div>
  )
}
