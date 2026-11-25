import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { useLocalizedChoices } from '../../../catalogs'
import { ALL } from '../../../../shared/api'
import { useDebouncedFilter, useUrlFilters, type UrlFilters } from '../../../../shared/lib'
import { Empty, ErrorMessage, MultiSelect, PageHeader, Pagination, SelectField, TableSkeleton, TextField } from '../../../../shared/ui'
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

      <form role="search" className="card mb-3 grid gap-3 p-3 sm:grid-cols-2 lg:grid-cols-6" onSubmit={(e) => e.preventDefault()}>
        <TextField
          className="lg:col-span-2"
          label={t('common.search')}
          type="search"
          placeholder={t('applications.searchPlaceholder')}
          value={searchText}
          onChange={(e) => setSearchText(e.target.value)}
        />
        <MultiSelect label={t('common.status')} options={choices?.status ?? []} value={filters.status} onChange={(status) => update({ status })} />
        <SelectField
          label={t('common.company')}
          emptyLabel={t('common.any')}
          options={(companyList?.results ?? []).map((c) => ({ value: String(c.id), label: c.name }))}
          value={filters.company}
          onChange={(e) => update({ company: e.target.value })}
        />
        <SelectField
          label={t('common.contact')}
          emptyLabel={t('common.any')}
          options={(contactList?.results ?? []).map((c) => ({ value: String(c.id), label: c.full_name }))}
          value={filters.contact}
          onChange={(e) => update({ contact: e.target.value })}
        />
        <SelectField
          label={t('applications.followUp')}
          emptyLabel={t('common.any')}
          options={[
            { value: 'true', label: t('applications.staleOnly') },
            { value: 'false', label: t('applications.notStale') },
          ]}
          value={filters.is_stale}
          onChange={(e) => update({ is_stale: e.target.value })}
        />
        <SelectField
          label={t('applications.response')}
          emptyLabel={t('common.any')}
          options={[
            { value: 'true', label: t('applications.ghostedOnly') },
            { value: 'false', label: t('applications.notGhosted') },
          ]}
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
        <div className="flex items-end">
          {isFiltered(['ordering']) && (
            <button
              type="button"
              className="btn"
              onClick={() => {
                setSearchText('')
                reset(['ordering'])
              }}
            >
              {t('applications.clearFilters')}
            </button>
          )}
        </div>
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
    <div role="group" aria-label={t('applications.view.label')} className="inline-flex rounded-md shadow-xs">
      {options.map((o, i) => (
        <button
          key={o.view}
          type="button"
          aria-pressed={value === o.view}
          onClick={() => onChange(o.view)}
          className={`btn shadow-none ${i === 0 ? 'rounded-r-none' : '-ml-px rounded-l-none'} ${
            value === o.view ? 'border-sky-700 bg-sky-50 text-sky-800 hover:bg-sky-50' : ''
          }`}
        >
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
      <div className="card overflow-x-auto" aria-busy={isFetching}>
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
