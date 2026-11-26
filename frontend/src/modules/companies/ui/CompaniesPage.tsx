import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { companies } from '../hooks'
import { Card, Empty, ErrorMessage, TableSkeleton, PageHeader, Pagination, SortHeader, TextField } from '../../../shared/ui'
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
      <div className="mb-3 max-w-md">
        <TextField
          label={t('companies.search')}
          type="search"
          placeholder={t('companies.searchPlaceholder')}
          value={search}
          onChange={(e) => {
            setSearch(e.target.value)
            setPage(1)
          }}
        />
      </div>
      <ErrorMessage error={error} />
      <div className="card overflow-x-auto">
        {isLoading ? (
          <TableSkeleton columns={4} />
        ) : !data?.results.length ? (
          <Empty>{t('companies.empty')}</Empty>
        ) : (
          <>
            {/* A column with nothing on any row of the page is left out instead of a wall of dashes. */}
            <table className="table">
              <thead>
                <tr>
                  <SortHeader label={t('common.name')} field="name" ordering={ordering} onSort={sort} />
                  {data.results.some((c) => c.industry) && <SortHeader label={t('common.industry')} field="industry" ordering={ordering} onSort={sort} />}
                  {data.results.some((c) => c.location) && <th>{t('common.location')}</th>}
                  <SortHeader label={t('companies.applications')} field="application_count" ordering={ordering} onSort={sort} />
                  {data.results.some((c) => c.website) && <th>{t('common.website')}</th>}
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
                    {data.results.some((r) => r.industry) && <td>{c.industry || <span className="text-ink-3">—</span>}</td>}
                    {data.results.some((r) => r.location) && <td>{c.location || <span className="text-ink-3">—</span>}</td>}
                    <td>{c.application_count ?? 0}</td>
                    {data.results.some((r) => r.website) && (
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
                    )}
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
