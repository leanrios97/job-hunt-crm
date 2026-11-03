import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useSearchParams } from 'react-router'
import { ALL, companies, prospects } from '../api/hooks'
import { PROSPECT_CHANNELS, PROSPECT_SEGMENTS, PROSPECT_STATUSES } from '../api/types'
import { Empty, ErrorMessage, TableSkeleton, PageHeader, Pagination, SelectField, SortHeader, TextField } from '../components/ui'
import { FollowUpIndicator, ProspectStatusBadge } from '../features/prospects/ProspectBadges'
import { isFollowUpDue } from '../features/prospects/logic'
import { formatDate } from '../lib/format'
import { toggleOrdering } from '../lib/query'

const FILTER_KEYS = ['search', 'status', 'segment', 'channel', 'company', 'overdue', 'ordering', 'page'] as const
type Filters = Record<(typeof FILTER_KEYS)[number], string>

/** Filters live in the URL so a filtered view can be bookmarked, as on the applications list. */
function useFilters() {
  const [params, setParams] = useSearchParams()
  const filters = Object.fromEntries(FILTER_KEYS.map((k) => [k, params.get(k) ?? ''])) as Filters
  const update = (patch: Partial<Filters>) => {
    const next = { ...filters, page: '', ...patch }
    const out = new URLSearchParams()
    for (const [k, v] of Object.entries(next)) if (v) out.set(k, v)
    setParams(out, { replace: true })
  }
  return { filters, update }
}

export function ProspectsPage() {
  const { t } = useTranslation()
  const { filters, update } = useFilters()
  const { data: companyList } = companies.useList(ALL)
  const ordering = filters.ordering || '-created_at'
  const page = Number(filters.page) || 1
  const { data, isLoading, error, isFetching } = prospects.useList({ ...filters, ordering, page })

  // Debounce free-text search so typing does not fire a request per keystroke.
  const [searchText, setSearchText] = useState(filters.search)
  useEffect(() => {
    const timer = setTimeout(() => searchText !== filters.search && update({ search: searchText }), 300)
    return () => clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchText])

  const hasFilters = FILTER_KEYS.some((k) => k !== 'ordering' && filters[k])
  const sort = (field: string) => update({ ordering: toggleOrdering(ordering, field) })

  return (
    <>
      <PageHeader
        title={t('prospects.title')}
        actions={
          <Link to="/prospects/new" className="btn btn-primary">
            {t('prospects.new')}
          </Link>
        }
      />

      <form role="search" className="card mb-3 grid gap-3 p-3 sm:grid-cols-2 lg:grid-cols-6" onSubmit={(e) => e.preventDefault()}>
        <TextField
          className="lg:col-span-2"
          label={t('common.search')}
          type="search"
          placeholder={t('prospects.searchPlaceholder')}
          value={searchText}
          onChange={(e) => setSearchText(e.target.value)}
        />
        <SelectField
          label={t('common.status')}
          emptyLabel={t('common.any')}
          options={PROSPECT_STATUSES.map((s) => ({ value: s, label: t(`prospects.statuses.${s}`) }))}
          value={filters.status}
          onChange={(e) => update({ status: e.target.value })}
        />
        <SelectField
          label={t('prospects.segment')}
          emptyLabel={t('common.any')}
          options={PROSPECT_SEGMENTS.map((s) => ({ value: s, label: t(`prospects.segments.${s}`) }))}
          value={filters.segment}
          onChange={(e) => update({ segment: e.target.value })}
        />
        <SelectField
          label={t('prospects.channel')}
          emptyLabel={t('common.any')}
          options={PROSPECT_CHANNELS.map((c) => ({ value: c, label: t(`prospects.channels.${c}`) }))}
          value={filters.channel}
          onChange={(e) => update({ channel: e.target.value })}
        />
        <SelectField
          label={t('common.company')}
          emptyLabel={t('common.any')}
          options={(companyList?.results ?? []).map((c) => ({ value: String(c.id), label: c.name }))}
          value={filters.company}
          onChange={(e) => update({ company: e.target.value })}
        />
        <SelectField
          label={t('prospects.overdueOnly')}
          emptyLabel={t('common.any')}
          options={[{ value: 'true', label: t('prospects.overdueOnlyYes') }]}
          value={filters.overdue}
          onChange={(e) => update({ overdue: e.target.value })}
        />
        <div className="flex items-end">
          {hasFilters && (
            <button
              type="button"
              className="btn"
              onClick={() => {
                setSearchText('')
                update({ ...Object.fromEntries(FILTER_KEYS.map((k) => [k, ''])), ordering: filters.ordering })
              }}
            >
              {t('applications.clearFilters')}
            </button>
          )}
        </div>
      </form>

      <ErrorMessage error={error} />
      <div className="card overflow-x-auto" aria-busy={isFetching}>
        {isLoading ? (
          <TableSkeleton columns={6} />
        ) : !data?.results.length ? (
          <Empty>{t('prospects.noMatches')}</Empty>
        ) : (
          <>
            <table className="table">
              <thead>
                <tr>
                  <SortHeader label={t('common.company')} field="company__name" ordering={ordering} onSort={sort} />
                  <th>{t('common.contact')}</th>
                  <SortHeader label={t('common.status')} field="status" ordering={ordering} onSort={sort} />
                  <SortHeader label={t('prospects.segment')} field="segment" ordering={ordering} onSort={sort} />
                  <SortHeader label={t('prospects.channel')} field="channel" ordering={ordering} onSort={sort} />
                  <SortHeader label={t('prospects.sentAt')} field="sent_at" ordering={ordering} onSort={sort} />
                  <SortHeader label={t('prospects.nextStep')} field="next_action_due" ordering={ordering} onSort={sort} />
                </tr>
              </thead>
              <tbody>
                {data.results.map((p) => {
                  const due = isFollowUpDue(p)
                  return (
                    <tr key={p.id} data-due={due} className={due ? (p.next_action_overdue ? 'bg-red-50' : 'bg-amber-50') : undefined}>
                      <td>
                        <Link className="btn-link" to={`/prospects/${p.id}`}>
                          {p.company_name}
                        </Link>
                      </td>
                      <td>{p.contact_detail?.full_name ?? '—'}</td>
                      <td>
                        <ProspectStatusBadge status={p.status} />
                      </td>
                      <td>{t(`prospects.segments.${p.segment}`)}</td>
                      <td>{t(`prospects.channels.${p.channel}`)}</td>
                      <td className="whitespace-nowrap">{formatDate(p.sent_at)}</td>
                      <td className="whitespace-nowrap">
                        {formatDate(p.next_action_due)} <FollowUpIndicator prospect={p} />
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
            <Pagination page={page} count={data.count} onPage={(p) => update({ page: String(p) })} />
          </>
        )}
      </div>
    </>
  )
}
