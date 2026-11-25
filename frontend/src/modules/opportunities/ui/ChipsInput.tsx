import { useId, useState, type KeyboardEvent } from 'react'
import type { AddedEntries } from '../model/rules'

interface Props {
  label: string
  hint?: string
  addLabel: string
  placeholder?: string
  value: readonly string[]
  onChange: (next: string[]) => void
  /** The text typed and not added yet. The form owns it: Save commits it and "unsaved" counts it. */
  typed: string
  onTypedChange: (text: string) => void
  /** `current` plus the entries in `typed`; `error` is the first problem found. */
  add: (current: readonly string[], typed: string) => AddedEntries
  /** The message of a problem `add` reported. */
  problemText: (error: NonNullable<AddedEntries['error']>) => string
  removeLabel: (entry: string) => string
  /** The line under the list (for example "2 of 50 entries"); omitted for lists without a maximum. */
  counter?: string
  /** A Save was blocked by the typed text: show what is wrong with it. */
  showPending?: boolean
  /** Keys that add the typed text; Enter by default. */
  commitKeys?: readonly string[]
  /** A message from the API for this field. */
  error?: string
}

/** A list of short entries (keywords, blocked phrases or companies): typed, added with Enter or the button, removed with a chip's ×. */
export function ChipsInput({
  label, hint, addLabel, placeholder, value, onChange, typed, onTypedChange, add, problemText, removeLabel, counter,
  showPending, commitKeys = ['Enter'], error,
}: Props) {
  const labelId = useId()
  const inputId = useId()
  const hintId = useId()
  const problemId = useId()
  const [problem, setProblem] = useState<AddedEntries['error']>(null)
  const pending = showPending && typed.trim() ? add(value, typed).error : null
  const shown = problem ?? pending
  const message = shown ? problemText(shown) : error

  function commit() {
    if (!typed.trim()) return
    const added = add(value, typed)
    const changed = added.list.length !== value.length
    if (changed) onChange(added.list)
    setProblem(added.error)
    // The text stays only when nothing could be added, so it can be corrected.
    if (added.error === null || changed) onTypedChange('')
  }

  function onKey(event: KeyboardEvent<HTMLInputElement>) {
    if (!commitKeys.includes(event.key)) return
    event.preventDefault()
    commit()
  }

  return (
    <div role="group" aria-labelledby={labelId}>
      <label id={labelId} htmlFor={inputId} className="field-label">
        {label}
      </label>
      {hint && (
        <p id={hintId} className="mb-1 text-xs text-slate-500">
          {hint}
        </p>
      )}
      <div className="flex items-start gap-2">
        <input
          id={inputId}
          className="input flex-1"
          value={typed}
          placeholder={placeholder}
          aria-invalid={!!message}
          aria-describedby={[hint && hintId, message && problemId].filter(Boolean).join(' ') || undefined}
          onChange={(e) => {
            onTypedChange(e.target.value)
            setProblem(null)
          }}
          onKeyDown={onKey}
        />
        <button type="button" className="btn" onClick={commit}>
          {addLabel}
        </button>
      </div>
      {message && (
        <p id={problemId} className="mt-1 text-xs text-red-700">
          {message}
        </p>
      )}
      {value.length > 0 && (
        <ul className="mt-2 flex flex-wrap gap-1.5">
          {value.map((entry) => (
            <li key={entry} className="inline-flex items-center gap-1 rounded-full bg-slate-100 py-0.5 pr-1 pl-2.5 text-sm text-slate-800">
              {entry}
              <button
                type="button"
                className="rounded-full px-1 text-slate-500 hover:bg-slate-200 hover:text-slate-800"
                aria-label={removeLabel(entry)}
                onClick={() => onChange(value.filter((e) => e !== entry))}
              >
                <span aria-hidden="true">×</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {counter && <p className="mt-1 text-xs text-slate-500">{counter}</p>}
    </div>
  )
}
