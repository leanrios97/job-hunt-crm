import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { useLocalizedChoices, type Choice } from '../../../catalogs'
import { ALL } from '../../../../shared/api'
import { useDebouncedFilter, useUrlFilters, type UrlFilters } from '../../../../shared/lib'
import { Empty, ErrorMessage, FilterBar, MultiSelect, PageHeader, type FilterChip, Pagination, SelectField, TableSkeleton, TextField } from '../../../../shared/ui'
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
  const active: FilterChip[] = [
    ...(filters.status.length
      ? [{ key: 'status', label: t('common.status'), value: filters.status.map((s) => labelOf(choices?.status, s)).join(', '), onRemove: () => update({ status: [] }) }]
      : []),
    ...single.filter((f) => filters[f.key]).map((f) => ({ key: f.key, label: f.label, value: f.value(filters[f.key]), onRemove: () => update({ [f.key]: '' }) })),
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

      <FilterBar
        search={{ value: searchText, onChange: setSearchText, placeholder: t('applications.searchPlaceholder') }}
        chips={active}
        onClear={
          isFiltered(['ordering'])
            ? () => {
                setSearchText('')
                reset(['ordering'])
              }
            : undefined
        }
      >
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
      </FilterBar>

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
