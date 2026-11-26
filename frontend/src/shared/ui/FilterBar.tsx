import { useId, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

export interface FilterChip {
  key: string
  label: string
  value: string
  onRemove: () => void
}

interface FilterBarProps {
  /** `label` names the search for screen readers (default: "Search"). */
  search: { value: string; onChange: (value: string) => void; placeholder?: string; label?: string }
  /** The filters behind the "Filters" button that hold a value, shown as removable chips. */
  chips?: FilterChip[]
  /** Clears search and filters; the button shows only when given. */
  onClear?: () => void
  /** The filter fields, laid out in the folding panel. Without them there is no Filters button. */
  children?: ReactNode
}

/**
 * The list toolbar: a search that is always in view, and the rest of the filters folded behind
 * a "Filters" button that counts the active ones. Each active filter is a chip that removes it.
 */
export function FilterBar({ search, chips = [], onClear, children }: FilterBarProps) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const searchId = useId()
  const panelId = useId()

  return (
    <form role="search" className="mb-3" onSubmit={(e) => e.preventDefault()}>
      <div className="flex flex-wrap items-center gap-2.5">
        <div className="relative min-w-0 flex-[1_1_320px] sm:max-w-[520px]">
          <label htmlFor={searchId} className="sr-only">
            {search.label ?? t('common.search')}
          </label>
          <svg aria-hidden="true" viewBox="0 0 20 20" className="pointer-events-none absolute top-1/2 left-3 h-[18px] w-[18px] -translate-y-1/2 text-ink-2" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round">
            <circle cx="8.8" cy="8.8" r="5.3" />
            <path d="M12.8 12.8l4 4" />
          </svg>
          <input
            id={searchId}
            className="input min-h-10 pl-9"
            type="search"
            placeholder={search.placeholder}
            value={search.value}
            onChange={(e) => search.onChange(e.target.value)}
          />
        </div>
        {children && (
          <button
            type="button"
            className={`btn min-h-10 ${open ? 'border-ink bg-surface-2' : ''}`}
            aria-expanded={open}
            aria-controls={panelId}
            aria-label={chips.length ? t('common.filterBar.toggleCount', { count: chips.length }) : t('common.filterBar.toggle')}
            onClick={() => setOpen((v) => !v)}
          >
            <svg aria-hidden="true" viewBox="0 0 20 20" className="h-[18px] w-[18px]" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round">
              <path d="M3 5h14M6 10h8M8.5 15h3" />
            </svg>
            {t('common.filterBar.toggle')}
            {chips.length > 0 && (
              <span className="count-badge num" aria-hidden="true">
                {chips.length}
              </span>
            )}
          </button>
        )}
        {chips.length > 0 && (
          <ul className="flex flex-wrap gap-1.5" aria-label={t('common.filterBar.chips')}>
            {chips.map((chip) => {
              const text = t('common.filterBar.chip', { label: chip.label, value: chip.value })
              return (
                <li key={chip.key} className="inline-flex items-center gap-1 rounded-full bg-accent-soft py-1 pr-1 pl-3 text-[13.5px] font-semibold text-accent-text">
                  {text}
                  <button
                    type="button"
                    className="grid size-6 cursor-pointer place-items-center rounded-full hover:bg-[color-mix(in_srgb,var(--accent)_18%,transparent)]"
                    aria-label={t('common.filterBar.remove', { filter: text })}
                    onClick={chip.onRemove}
                  >
                    <svg aria-hidden="true" viewBox="0 0 20 20" className="size-3.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
                      <path d="M5.5 5.5l9 9M14.5 5.5l-9 9" />
                    </svg>
                  </button>
                </li>
              )
            })}
          </ul>
        )}
        {onClear && (
          <button type="button" className="btn btn-quiet" onClick={onClear}>
            {t('common.filterBar.clear')}
          </button>
        )}
      </div>
      {open && children && (
        <div id={panelId} className="panel mt-3 grid grid-cols-[repeat(auto-fill,minmax(min(100%,210px),1fr))] gap-x-3.5 gap-y-3">
          {children}
        </div>
      )}
    </form>
  )
}
