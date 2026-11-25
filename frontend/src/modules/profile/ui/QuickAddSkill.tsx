import { useId, useRef, useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { fieldErrors, unmappedErrors } from '../../../shared/api'
import { ErrorMessage } from '../../../shared/ui'
import type { SaveMutation } from '../model/fields'

/**
 * One-line skill creation: type a name, press Enter. The category stays filled between
 * adds, so a run of skills of one category needs no re-typing. Has its own mutation, so
 * its errors show here and not in the edit drawer.
 */
export function QuickAddSkill({ categories, save, order }: { categories: string[]; save: SaveMutation; order: number }) {
  const { t } = useTranslation()
  const nameId = useId()
  const categoryId = useId()
  const listId = useId()
  const hintId = useId()
  const errorId = useId()
  const nameRef = useRef<HTMLInputElement>(null)
  const [name, setName] = useState('')
  const [category, setCategory] = useState('')
  const errors = fieldErrors(save.error)

  const submit = (e: FormEvent) => {
    e.preventDefault()
    const trimmed = name.trim()
    if (!trimmed) return
    save.mutate(
      { data: { name: trimmed, category: category.trim(), level: '', order } },
      {
        onSuccess: () => {
          setName('')
          nameRef.current?.focus()
        },
      },
    )
  }

  return (
    <form onSubmit={submit} aria-label={t('profile.quickAdd.title')} className="rounded-md border border-dashed border-slate-300 bg-slate-50/60 p-3">
      <div className="grid gap-2 sm:grid-cols-[minmax(0,2fr)_minmax(0,1.4fr)_auto] sm:items-end">
        <div>
          <label htmlFor={nameId} className="field-label">
            {t('profile.quickAdd.name')}
          </label>
          <input
            ref={nameRef}
            id={nameId}
            className="input"
            value={name}
            onChange={(e) => setName(e.target.value)}
            aria-describedby={errors.name ? `${hintId} ${errorId}` : hintId}
            aria-invalid={!!errors.name}
            required
          />
        </div>
        <div>
          <label htmlFor={categoryId} className="field-label">
            {t('profile.quickAdd.category')}
          </label>
          <input id={categoryId} className="input" list={listId} value={category} onChange={(e) => setCategory(e.target.value)} autoComplete="off" />
          <datalist id={listId}>
            {categories.map((c) => (
              <option key={c} value={c} />
            ))}
          </datalist>
        </div>
        <button type="submit" className="btn btn-primary" disabled={save.isPending}>
          {t('profile.quickAdd.submit')}
        </button>
      </div>
      {errors.name && (
        <p id={errorId} className="mt-1 text-xs text-red-700">
          {errors.name}
        </p>
      )}
      <p id={hintId} className="mt-1.5 text-xs text-slate-500">
        {t('profile.quickAdd.hint')}
      </p>
      <ErrorMessage error={unmappedErrors(save.error, ['name'])} />
    </form>
  )
}
