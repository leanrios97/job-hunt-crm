import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useSearchParams } from 'react-router'
import { ALL, applications, companies, contacts } from '../api/hooks'
import { MultiSelect } from '../components/MultiSelect'
import { ApplicationsBoard } from '../features/board/ApplicationsBoard'
import { VIEW_PARAM, useViewMode, type ViewMode } from '../features/board/useViewMode'
import { NextActionIndicator, StaleIndicator, StatusBadge } from '../components/StatusBadge'
import { Empty, ErrorMessage, TableSkeleton, PageHeader, Pagination, SelectField, SortHeader, TextField } from '../components/ui'
import { choiceLabel, useLocalizedChoices } from '../i18n/choices'
import { formatDate } from '../lib/format'
import { toggleOrdering } from '../lib/query'

const SINGLE_KEYS = [
  'search',
  'company',
  'contact',
  'source',
  'stage_reached',
  'applied_at_after',
  'applied_at_before',
  'is_stale',
  'has_next_action',
  'ordering',
  'page',
] as const

/** Filters live in the URL so a filtered view can be bookmarked or linked from the dashboard. */
function useFilters() {
  const [params, setParams] = useSearchParams()
  const filters = {
    ...Object.fromEntries(SINGLE_KEYS.map((k) => [k, params.get(k) ?? ''])),
    status: params.getAll('status').flatMap((s) => s.split(',')).filter(Boolean),
  } as Record<(typeof SINGLE_KEYS)[number], string> & { status: string[] }

  const update = (patch: Partial<typeof filters>) => {
    const next = { ...filters, page: '', ...patch }
    const out = new URLSearchParams()
    for (const [k, v] of Object.entries(next)) {
      if (Array.isArray(v)) v.forEach((x) => out.append(k, x))
      else if (v) out.set(k, v)
    }
    // The table/board choice is not a filter: keep it when filters change or are cleared.
    const view = params.get(VIEW_PARAM)
    if (view) out.set(VIEW_PARAM, view)
    setParams(out, { replace: true })
  }
  return { filters, update }
}

export function ApplicationsPage() {
  const { filters, update } = useFilters()
  const { t } = useTranslation()
  const { data: choices } = useLocalizedChoices()
  const { data: companyList } = companies.useList(ALL)
  const { data: contactList } = contacts.useList(ALL)
  const ordering = filters.ordering || '-applied_at'
  const page = Number(filters.page) || 1

  // Debounce free-text search so typing does not fire a request per keystroke.
  const [searchText, setSearchText] = useState(filters.search)
  useEffect(() => {
    const t = setTimeout(() => searchText !== filters.search && update({ search: searchText }), 300)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchText])

  const [view, setView] = useViewMode()

  const hasFilters = Object.entries(filters).some(([k, v]) => k !== 'ordering' && (Array.isArray(v) ? v.length : v))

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
        <TextField label={t('applications.appliedFrom')} type="date" value={filters.applied_at_after} onChange={(e) => update({ applied_at_after: e.target.value })} />
        <TextField label={t('applications.appliedTo')} type="date" value={filters.applied_at_before} onChange={(e) => update({ applied_at_before: e.target.value })} />
        <div className="flex items-end">
          {hasFilters && (
            <button
              type="button"
              className="btn"
              onClick={() => {
                setSearchText('')
                update(Object.fromEntries([...SINGLE_KEYS.map((k) => [k, '']), ['status', []], ['ordering', filters.ordering]]))
              }}
            >
              {t('applications.clearFilters')}
            </button>
          )}
        </div>
      </form>

      {view === 'board' ? (
        <ApplicationsBoard filters={filters} />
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

type Filters = ReturnType<typeof useFilters>['filters']

function ApplicationsTableView({
  filters,
  ordering,
  page,
  update,
}: {
  filters: Filters
  ordering: string
  page: number
  update: ReturnType<typeof useFilters>['update']
}) {
  const { t } = useTranslation()
  const { data: choices } = useLocalizedChoices()
  const { data, isLoading, error, isFetching } = applications.useList({ ...filters, ordering, page })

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
            <table className="table">
              <thead>
                <tr>
                  <SortHeader label={t('common.position')} field="position_title" ordering={ordering} onSort={(f) => update({ ordering: toggleOrdering(ordering, f) })} />
                  <SortHeader label={t('common.company')} field="company__name" ordering={ordering} onSort={(f) => update({ ordering: toggleOrdering(ordering, f) })} />
                  <SortHeader label={t('common.status')} field="status" ordering={ordering} onSort={(f) => update({ ordering: toggleOrdering(ordering, f) })} />
                  <th>{t('common.stage')}</th>
                  <th>{t('common.source')}</th>
                  <th>{t('common.contacts')}</th>
                  <SortHeader label={t('common.applied')} field="applied_at" ordering={ordering} onSort={(f) => update({ ordering: toggleOrdering(ordering, f) })} />
                  <SortHeader label={t('common.lastContact')} field="last_contact_at" ordering={ordering} onSort={(f) => update({ ordering: toggleOrdering(ordering, f) })} />
                </tr>
              </thead>
              <tbody>
                {data.results.map((a) => (
                  <tr key={a.id}>
                    <td>
                      <Link className="btn-link" to={`/applications/${a.id}`}>
                        {a.position_title}
                      </Link> <NextActionIndicator application={a} />
                    </td>
                    <td>
                      <Link className="hover:underline" to={`/companies/${a.company}`}>
                        {a.company_name}
                      </Link>
                    </td>
                    <td>
                      <StatusBadge status={a.status} />
                    </td>
                    <td className="whitespace-nowrap">{choiceLabel('stage_reached', a.stage_reached, choices?.stage_reached)}</td>
                    <td>{choiceLabel('source', a.source, choices?.source)}</td>
                    <td>{a.contacts_detail.map((c) => c.full_name).join(', ') || '—'}</td>
                    <td className="whitespace-nowrap">{formatDate(a.applied_at)}</td>
                    <td className="whitespace-nowrap">
                      {formatDate(a.last_contact_at)} <StaleIndicator isStale={a.is_stale} days={a.days_since_last_contact} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <Pagination page={page} count={data.count} onPage={(p) => update({ page: String(p) })} />
          </>
        )}
      </div>
    </>
  )
}
