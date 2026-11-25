import { useId, useRef, type ClipboardEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { moveItem } from '../../../shared/lib'
import { parseHighlights } from '../model/highlights'

interface HighlightsEditorProps {
  label: string
  hint?: string
  error?: string
  value: string[]
  onChange: (next: string[]) => void
}

/**
 * Experience achievements as an editable list: one input per bullet. Enter adds a bullet
 * right after the current one, pasting several lines makes one bullet per line, and each
 * bullet can be moved or removed.
 */
export function HighlightsEditor({ label, hint, error, value, onChange }: HighlightsEditorProps) {
  const { t } = useTranslation()
  const hintId = useId()
  const errorId = useId()
  const listRef = useRef<HTMLOListElement>(null)

  const focusInput = (index: number) =>
    requestAnimationFrame(() => listRef.current?.querySelectorAll<HTMLTextAreaElement>('textarea')[index]?.focus())

  const insertAt = (index: number, items: string[]) => {
    onChange([...value.slice(0, index), ...items, ...value.slice(index)])
    focusInput(index + items.length - 1)
  }
  const remove = (index: number) => {
    onChange(value.filter((_, i) => i !== index))
    focusInput(Math.max(0, index - 1))
  }
  const move = (from: number, to: number) => onChange(moveItem(value, from, to))

  const onPaste = (index: number) => (e: ClipboardEvent<HTMLTextAreaElement>) => {
    const lines = parseHighlights(e.clipboardData.getData('text'))
    if (lines.length < 2) return
    e.preventDefault()
    const el = e.currentTarget
    const current = value[index]
    // The first line joins the text around the caret; the rest become new bullets after it.
    const before = current.slice(0, el.selectionStart)
    const after = current.slice(el.selectionEnd)
    const merged = [`${before}${lines[0]}`, ...lines.slice(1, -1), `${lines[lines.length - 1]}${after}`]
    onChange([...value.slice(0, index), ...merged, ...value.slice(index + 1)])
    focusInput(index + merged.length - 1)
  }

  return (
    <fieldset aria-describedby={[hint && hintId, error && errorId].filter(Boolean).join(' ') || undefined}>
      <legend className="field-label">{label}</legend>
      {hint && (
        <p id={hintId} className="-mt-0.5 mb-2 text-xs text-slate-500">
          {hint}
        </p>
      )}
      {value.length === 0 ? (
        <p className="rounded-md border border-dashed border-slate-300 px-3 py-3 text-sm text-slate-500">{t('profile.highlightsEditor.empty')}</p>
      ) : (
        <ol ref={listRef} className="space-y-1.5">
          {value.map((item, index) => {
            const n = index + 1
            return (
              <li key={index} className="flex items-start gap-1.5">
                <span aria-hidden="true" className="mt-2 w-5 shrink-0 text-right text-xs text-slate-400 tabular-nums">
                  {n}.
                </span>
                <textarea
                  aria-label={t('profile.highlightsEditor.item', { n })}
                  className="input min-h-8 flex-1 resize-y [field-sizing:content]"
                  rows={1}
                  value={item}
                  onChange={(e) => onChange(value.map((v, i) => (i === index ? e.target.value.replace(/\r?\n/g, ' ') : v)))}
                  onPaste={onPaste(index)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault()
                      insertAt(index + 1, [''])
                    }
                  }}
                />
                <div className="flex shrink-0 items-center">
                  <IconButton label={t('profile.highlightsEditor.moveUp', { n })} disabled={index === 0} onClick={() => move(index, index - 1)} path="M12 19V5M5 12l7-7 7 7" />
                  <IconButton
                    label={t('profile.highlightsEditor.moveDown', { n })}
                    disabled={index === value.length - 1}
                    onClick={() => move(index, index + 1)}
                    path="M12 5v14M5 12l7 7 7-7"
                  />
                  <IconButton label={t('profile.highlightsEditor.remove', { n })} onClick={() => remove(index)} path="M6 6l12 12M18 6L6 18" danger />
                </div>
              </li>
            )
          })}
        </ol>
      )}
      {error && (
        <p id={errorId} className="mt-1 text-xs text-red-700">
          {error}
        </p>
      )}
      <button type="button" className="btn mt-2" onClick={() => insertAt(value.length, [''])}>
        <span aria-hidden="true">+</span> {t('profile.highlightsEditor.add')}
      </button>
    </fieldset>
  )
}

function IconButton({ label, onClick, disabled, path, danger }: { label: string; onClick: () => void; disabled?: boolean; path: string; danger?: boolean }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
      className={`inline-flex size-8 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-30 disabled:hover:bg-transparent ${
        danger ? 'hover:text-red-700' : 'hover:text-slate-800'
      }`}
    >
      <svg aria-hidden="true" viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d={path} />
      </svg>
    </button>
  )
}
