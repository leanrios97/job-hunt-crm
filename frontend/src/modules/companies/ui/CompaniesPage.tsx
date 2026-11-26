import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { companies } from '../hooks'
import { Card, Empty, ErrorMessage, FilterBar, TableSkeleton, PageHeader, Pagination, SortHeader } from '../../../shared/ui'
import { safeHref, toggleOrdering, useDebounced } from '../../../shared/lib'
import { CompanyForm } from './CompanyForm'

export function CompaniesPage() {
  const { t } = useTranslation()
  const [search, setSearch] = useState('')
  const [ordering, setOrdering] = useState('name')
  const [page, setPage] = useState(1)
  const [creating, setCreating] = useState(false)
  const debounced = useDebounced(search)
  const { data, isLoading, error } = companies.useList({ search: debounced, ordering, page })
  const sort = (f: string) => setOrdering(toggleOrdering(ordering, f))

  return (
    <>
      <PageHeader
        title={t('companies.title')}
        actions={
          <button type="button" className="btn btn-primary" onClick={() => setCreating((c) => !c)} aria-expanded={creating}>
            {creating ? t('common.closeForm') : t('companies.new')}
          </button>
        }
      />
      {creating && (
        <Card title={t('companies.new')} className="mb-3">
          <CompanyForm onSaved={() => setCreating(false)} />
        </Card>
      )}
      <FilterBar
        search={{
          label: t('companies.search'),
          placeholder: t('companies.searchPlaceholder'),
          value: search,
          onChange: (value) => {
            setSearch(value)
            setPage(1)
          },
        }}
        onClear={
          search
            ? () => {
                setSearch('')
                setPage(1)
              }
            : undefined
        }
      />
      <ErrorMessage error={error} />
      <div className="card overflow-x-auto">
        {isLoading ? (
          <TableSkeleton columns={5} />
        ) : !data?.results.length ? (
          <Empty>{t('companies.empty')}</Empty>
        ) : (
          <>
            <table className="table">
              <thead>
                <tr>
                  <SortHeader label={t('common.name')} field="name" ordering={ordering} onSort={sort} />
                  <SortHeader label={t('common.industry')} field="industry" ordering={ordering} onSort={sort} />
                  <th>{t('common.location')}</th>
                  <SortHeader label={t('companies.applications')} field="application_count" ordering={ordering} onSort={sort} />
                  <th>{t('common.website')}</th>
                </tr>
              </thead>
              <tbody>
                {data.results.map((c) => (
                  <tr key={c.id}>
                    <td>
                      <Link className="role-link" to={`/companies/${c.id}`}>
                        {c.name}
                      </Link>
                    </td>
                    <td>{c.industry || <span className="text-ink-3">—</span>}</td>
                    <td>{c.location || <span className="text-ink-3">—</span>}</td>
                    <td>{c.application_count ?? 0}</td>
                    <td className="max-w-56 truncate">
                      {safeHref(c.website) ? (
                        <a className="btn-link" href={safeHref(c.website)} target="_blank" rel="noopener noreferrer">
                          {c.website.replace(/^https?:\/\//, '')}
                        </a>
                      ) : (
                        // Not an http(s) URL: shown as text, never as a clickable href.
                        c.website || <span className="text-ink-3">—</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <Pagination page={page} count={data.count} onPage={setPage} />
          </>
        )}
      </div>
    </>
  )
}
