import { useId, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { useLocalizedChoices, type Choice } from '../../../catalogs'
import { ALL } from '../../../../shared/api'
import { useDebouncedFilter, useUrlFilters, type UrlFilters } from '../../../../shared/lib'
import { Empty, ErrorMessage, MultiSelect, PageHeader, Pagination, SelectField, TableSkeleton, TextField } from '../../../../shared/ui'
import { formatDate } from '../../../../shared/lib'
import { companies } from '../../../companies'
import { useApplications } from '../../hooks'
import { contacts } from '../../../contacts'
import { VIEW_PARAM, useViewMode, type ViewMode } from '../board/useViewMode'
import { ApplicationsTable } from './ApplicationsTable'
import { LazyBoard } from './LazyBoard'

const FILTER_KEYS = [
  'search',
  'company',
  'contact',
  'source',
  'stage_reached',
  'work_mode',
  'seniority',
  'applied_at_after',
  'applied_at_before',
  'is_stale',
  'ghosted',
  'has_next_action',
  'ordering',
  'page',
] as const

type Filters = UrlFilters<(typeof FILTER_KEYS)[number], 'status'>

export function ApplicationsPage() {
  // The table/board choice is not a filter: it survives filter changes and clearing.
  const { filters, update, reset, isFiltered } = useUrlFilters({ keys: FILTER_KEYS, lists: ['status'], keep: [VIEW_PARAM] })
  const { t } = useTranslation()
  const { data: choices } = useLocalizedChoices()
  const { data: companyList } = companies.useList(ALL)
  const { data: contactList } = contacts.useList(ALL)
  const ordering = filters.ordering || '-applied_at'
  const page = Number(filters.page) || 1
  const [searchText, setSearchText] = useDebouncedFilter(filters.search, (search) => update({ search }))
  const [view, setView] = useViewMode()
  const [filtersOpen, setFiltersOpen] = useState(false)
  const searchId = useId()
  const panelId = useId()

  // Every filter behind the "Filters" button that holds a value, as a removable chip.
  const labelOf = (options: Choice[] | undefined, value: string) => options?.find((o) => o.value === value)?.label ?? value
  const companyOptions = (companyList?.results ?? []).map((c) => ({ value: String(c.id), label: c.name }))
  const contactOptions = (contactList?.results ?? []).map((c) => ({ value: String(c.id), label: c.full_name }))
  const followUpOptions = [
    { value: 'true', label: t('applications.staleOnly') },
    { value: 'false', label: t('applications.notStale') },
  ]
  const responseOptions = [
    { value: 'true', label: t('applications.ghostedOnly') },
    { value: 'false', label: t('applications.notGhosted') },
  ]
  const single: { key: Exclude<(typeof FILTER_KEYS)[number], 'search' | 'ordering' | 'page' | 'has_next_action'>; label: string; value: (v: string) => string }[] = [
    { key: 'company', label: t('common.company'), value: (v) => labelOf(companyOptions, v) },
    { key: 'contact', label: t('common.contact'), value: (v) => labelOf(contactOptions, v) },
    { key: 'is_stale', label: t('applications.followUp'), value: (v) => labelOf(followUpOptions, v) },
    { key: 'ghosted', label: t('applications.response'), value: (v) => labelOf(responseOptions, v) },
    { key: 'source', label: t('common.source'), value: (v) => labelOf(choices?.source, v) },
    { key: 'stage_reached', label: t('common.stageReached'), value: (v) => labelOf(choices?.stage_reached, v) },
    { key: 'work_mode', label: t('applications.posting.workMode'), value: (v) => labelOf(choices?.work_mode, v) },
    { key: 'seniority', label: t('applications.posting.seniority'), value: (v) => labelOf(choices?.seniority, v) },
    { key: 'applied_at_after', label: t('applications.appliedFrom'), value: formatDate },
    { key: 'applied_at_before', label: t('applications.appliedTo'), value: formatDate },
  ]
  const active: { key: string; label: string; value: string; clear: Partial<Filters> }[] = [
    ...(filters.status.length
      ? [{ key: 'status', label: t('common.status'), value: filters.status.map((s) => labelOf(choices?.status, s)).join(', '), clear: { status: [] } }]
      : []),
    ...single.filter((f) => filters[f.key]).map((f) => ({ key: f.key, label: f.label, value: f.value(filters[f.key]), clear: { [f.key]: '' } })),
  ]

  return (
    <>
      <PageHeader
        title={t('applications.title')}
        actions={
          <>
            <ViewToggle value={view} onChange={setView} />
            <Link to="/applications/new" className="btn btn-primary">
              {t('common.newApplication')}
            </Link>
          </>
        }
      />

      <form role="search" className="mb-3" onSubmit={(e) => e.preventDefault()}>
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative min-w-0 flex-[1_1_320px] sm:max-w-[520px]">
            <label htmlFor={searchId} className="sr-only">
              {t('common.search')}
            </label>
            <svg aria-hidden="true" viewBox="0 0 20 20" className="pointer-events-none absolute top-1/2 left-3 h-[18px] w-[18px] -translate-y-1/2 text-ink-2" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round">
              <circle cx="8.8" cy="8.8" r="5.3" />
              <path d="M12.8 12.8l4 4" />
            </svg>
            <input
              id={searchId}
              className="input min-h-10 pl-9"
              type="search"
              placeholder={t('applications.searchPlaceholder')}
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
            />
          </div>
          <button
            type="button"
            className={`btn ${filtersOpen ? 'border-ink bg-surface-2' : ''}`}
            aria-expanded={filtersOpen}
            aria-controls={panelId}
            aria-label={active.length ? t('applications.filterPanel.toggleCount', { count: active.length }) : t('applications.filterPanel.toggle')}
            onClick={() => setFiltersOpen((open) => !open)}
          >
            <svg aria-hidden="true" viewBox="0 0 20 20" className="h-[18px] w-[18px]" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round">
              <path d="M3 5h14M6 10h8M8.5 15h3" />
            </svg>
            {t('applications.filterPanel.toggle')}
            {active.length > 0 && <span className="count-badge num" aria-hidden="true">{active.length}</span>}
          </button>
          {active.length > 0 && (
            <ul className="flex flex-wrap gap-1.5" aria-label={t('applications.filterPanel.chips')}>
              {active.map((chip) => {
                const text = t('applications.filterPanel.chip', { label: chip.label, value: chip.value })
                return (
                  <li key={chip.key} className="inline-flex items-center gap-1 rounded-full bg-accent-soft py-1 pr-1 pl-3 text-[13.5px] font-semibold text-accent-text">
                    {text}
                    <button type="button" className="grid size-6 place-items-center rounded-full hover:bg-[color-mix(in_srgb,var(--accent)_18%,transparent)]" aria-label={t('applications.filterPanel.remove', { filter: text })} onClick={() => update(chip.clear)}>
                      <svg aria-hidden="true" viewBox="0 0 20 20" className="size-3.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
                        <path d="M5.5 5.5l9 9M14.5 5.5l-9 9" />
                      </svg>
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
          {isFiltered(['ordering']) && (
            <button
              type="button"
              className="btn btn-quiet"
              onClick={() => {
                setSearchText('')
                reset(['ordering'])
              }}
            >
              {t('applications.clearFilters')}
            </button>
          )}
        </div>
        {filtersOpen && (
          <div id={panelId} className="panel mt-3 grid grid-cols-[repeat(auto-fill,minmax(min(100%,210px),1fr))] gap-x-3.5 gap-y-3">
          <MultiSelect label={t('common.status')} options={choices?.status ?? []} value={filters.status} onChange={(status) => update({ status })} />
          <SelectField
            label={t('common.company')}
            emptyLabel={t('common.any')}
            options={companyOptions}
            value={filters.company}
            onChange={(e) => update({ company: e.target.value })}
          />
          <SelectField
            label={t('common.contact')}
            emptyLabel={t('common.any')}
            options={contactOptions}
            value={filters.contact}
            onChange={(e) => update({ contact: e.target.value })}
          />
          <SelectField
            label={t('applications.followUp')}
            emptyLabel={t('common.any')}
            options={followUpOptions}
            value={filters.is_stale}
            onChange={(e) => update({ is_stale: e.target.value })}
          />
          <SelectField
            label={t('applications.response')}
            emptyLabel={t('common.any')}
            options={responseOptions}
            value={filters.ghosted}
            onChange={(e) => update({ ghosted: e.target.value })}
          />
          <SelectField
            label={t('common.source')}
            emptyLabel={t('common.any')}
            options={choices?.source ?? []}
            value={filters.source}
            onChange={(e) => update({ source: e.target.value })}
          />
          <SelectField
            label={t('common.stageReached')}
            emptyLabel={t('common.any')}
            options={choices?.stage_reached ?? []}
            value={filters.stage_reached}
            onChange={(e) => update({ stage_reached: e.target.value })}
          />
          <SelectField
            label={t('applications.posting.workMode')}
            emptyLabel={t('common.any')}
            options={choices?.work_mode ?? []}
            value={filters.work_mode}
            onChange={(e) => update({ work_mode: e.target.value })}
          />
          <SelectField
            label={t('applications.posting.seniority')}
            emptyLabel={t('common.any')}
            options={choices?.seniority ?? []}
            value={filters.seniority}
            onChange={(e) => update({ seniority: e.target.value })}
          />
          <TextField label={t('applications.appliedFrom')} type="date" value={filters.applied_at_after} onChange={(e) => update({ applied_at_after: e.target.value })} />
          <TextField label={t('applications.appliedTo')} type="date" value={filters.applied_at_before} onChange={(e) => update({ applied_at_before: e.target.value })} />
          </div>
        )}
      </form>

      {view === 'board' ? (
        <LazyBoard filters={filters} onSwitchToTable={() => setView('table')} />
      ) : (
        <ApplicationsTableView filters={filters} ordering={ordering} page={page} update={update} />
      )}
    </>
  )
}

function ViewToggle({ value, onChange }: { value: ViewMode; onChange: (view: ViewMode) => void }) {
  const { t } = useTranslation()
  const options: { view: ViewMode; label: string }[] = [
    { view: 'table', label: t('applications.view.table') },
    { view: 'board', label: t('applications.view.board') },
  ]
  return (
    <div role="group" aria-label={t('applications.view.label')} className="seg-ctl">
      {options.map((o) => (
        <button key={o.view} type="button" aria-pressed={value === o.view} onClick={() => onChange(o.view)}>
          {o.label}
        </button>
      ))}
    </div>
  )
}

function ApplicationsTableView({
  filters,
  ordering,
  page,
  update,
}: {
  filters: Filters
  ordering: string
  page: number
  update: (patch: Partial<Filters>) => void
}) {
  const { t } = useTranslation()
  const { data, isLoading, error, isFetching } = useApplications({ ...filters, ordering, page })

  return (
    <>
      <ErrorMessage error={error} />
      <div className="card overflow-hidden" aria-busy={isFetching}>
        {isLoading ? (
          <TableSkeleton columns={6} />
        ) : !data?.results.length ? (
          <Empty>{t('applications.noMatches')}</Empty>
        ) : (
          <>
            <ApplicationsTable items={data.results} detailed sort={{ ordering, onSort: (next) => update({ ordering: next }) }} />
            <Pagination page={page} count={data.count} onPage={(p) => update({ page: String(p) })} />
          </>
        )}
      </div>
    </>
  )
}
