import { useId, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { Id } from '../../../shared/api'

export interface PickerItem {
  id: Id
  label: string
  meta?: string
}

interface SectionPickerProps {
  title: string
  items: PickerItem[]
  /** Saved selection; empty means "include all" (CVVariant._pick). */
  selected: Id[]
  onChange: (ids: Id[]) => void
  /** Lay the checkboxes in columns (long lists of short items, e.g. skills). */
  columns?: boolean
}

/**
 * What a CV variant includes from one profile section, with the backend's "empty selection
 * = include all" rule made explicit as a choice. Picking specific entries shows a
 * searchable checklist; going back to "Include all" saves an empty selection but remembers
 * the picks in case the user switches again.
 */
export function SectionPicker({ title, items, selected, onChange, columns }: SectionPickerProps) {
  const { t } = useTranslation()
  const name = useId()
  const searchId = useId()
  const [mode, setMode] = useState<'all' | 'pick'>(selected.length ? 'pick' : 'all')
  const [remembered, setRemembered] = useState<Id[]>(selected)
  const [query, setQuery] = useState('')

  const known = selected.filter((id) => items.some((item) => item.id === id))
  const needle = query.trim().toLocaleLowerCase()
  const shown = needle ? items.filter((item) => `${item.label} ${item.meta ?? ''}`.toLocaleLowerCase().includes(needle)) : items

  /** Saves only ids still in the profile: a deleted entry never lingers in the selection. */
  const emit = (ids: Id[]) => onChange(ids.filter((id) => items.some((item) => item.id === id)))
  const choose = (next: 'all' | 'pick') => {
    setMode(next)
    if (next === 'all') {
      setRemembered(selected)
      onChange([])
    } else emit(remembered)
  }
  const toggle = (id: Id) => emit(selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id])

  return (
    <fieldset>
      <legend className="flex w-full flex-wrap items-baseline justify-between gap-2 text-sm font-semibold text-slate-900">
        {title}
        <span className="text-xs font-normal text-slate-500">
          {mode === 'all' || !known.length ? t('cv.include.summaryAll') : t('cv.include.summaryPicked', { count: known.length })}
        </span>
      </legend>
      <div role="radiogroup" aria-label={t('cv.include.label')} className="mt-2 inline-flex rounded-md border border-slate-300 bg-slate-50 p-0.5">
        {(['all', 'pick'] as const).map((m) => (
          <label
            key={m}
            className="relative inline-flex min-h-8 cursor-pointer items-center rounded px-3 text-sm text-slate-700 hover:text-slate-900 has-checked:bg-sky-700 has-checked:font-medium has-checked:text-white has-focus-visible:outline-2 has-focus-visible:outline-sky-600"
          >
            <input type="radio" className="sr-only" name={name} checked={mode === m} onChange={() => choose(m)} />
            {t(m === 'all' ? 'cv.include.all' : 'cv.include.pick')}
          </label>
        ))}
      </div>

      {mode === 'all' ? (
        <p className="mt-2 text-xs text-slate-500">{t('cv.include.allHint')}</p>
      ) : (
        <div className="mt-3 space-y-2">
          {known.length === 0 && (
            <p role="status" className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
              {t('cv.include.noneWarning')}
            </p>
          )}
          {items.length > 1 && (
            <div>
              <label htmlFor={searchId} className="field-label">
                {t('cv.include.search', { section: title })}
              </label>
              <input id={searchId} type="search" className="input" value={query} onChange={(e) => setQuery(e.target.value)} autoComplete="off" />
            </div>
          )}
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
            <span aria-live="polite">{t('cv.include.count', { selected: known.length, total: items.length })}</span>
            <span className="flex gap-3">
              <button type="button" className="btn-link text-xs" onClick={() => emit([...new Set([...selected, ...shown.map((i) => i.id)])])} disabled={!shown.length}>
                {t('cv.include.selectShown')}
              </button>
              <button type="button" className="btn-link text-xs" onClick={() => onChange([])} disabled={!selected.length}>
                {t('cv.include.clear')}
              </button>
            </span>
          </div>
          {shown.length === 0 ? (
            <p className="py-2 text-sm text-slate-500">{t('cv.include.noMatches', { query: query.trim() })}</p>
          ) : (
            <ul className={columns ? 'grid gap-x-3 sm:grid-cols-2 xl:grid-cols-3' : 'space-y-0.5'}>
              {shown.map((item) => (
                <li key={item.id}>
                  <label className="flex min-h-8 cursor-pointer items-start gap-2 rounded px-1.5 py-1 hover:bg-slate-50">
                    <input type="checkbox" className="mt-0.5 size-4 shrink-0" checked={selected.includes(item.id)} onChange={() => toggle(item.id)} />
                    <span className="min-w-0 text-sm">
                      <span className="block text-slate-900">{item.label}</span>
                      {item.meta && <span className="block text-xs break-words text-slate-500">{item.meta}</span>}
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </fieldset>
  )
}
