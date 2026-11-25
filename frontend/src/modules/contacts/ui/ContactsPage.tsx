import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { ALL } from '../../../shared/api'
import { companies } from '../../companies'
import { contacts } from '../hooks'
import { Card, Empty, ErrorMessage, TableSkeleton, PageHeader, Pagination, SelectField, SortHeader, TextField } from '../../../shared/ui'
import { toggleOrdering, useDebounced } from '../../../shared/lib'
import { ContactForm } from './ContactForm'

export function ContactsPage() {
  const { t } = useTranslation()
  const [search, setSearch] = useState('')
  const [company, setCompany] = useState('')
  const [ordering, setOrdering] = useState('full_name')
  const [page, setPage] = useState(1)
  const [creating, setCreating] = useState(false)
  const debounced = useDebounced(search)
  const { data: companyList } = companies.useList(ALL)
  const { data, isLoading, error } = contacts.useList({ search: debounced, company, ordering, page })
  const sort = (f: string) => setOrdering(toggleOrdering(ordering, f))

  return (
    <>
      <PageHeader
        title={t('contacts.title')}
        actions={
          <button type="button" className="btn btn-primary" onClick={() => setCreating((c) => !c)} aria-expanded={creating}>
            {creating ? t('common.closeForm') : t('contacts.new')}
          </button>
        }
      />
      {creating && (
        <Card title={t('contacts.new')} className="mb-3">
          <ContactForm onSaved={() => setCreating(false)} />
        </Card>
      )}
      <div className="mb-3 grid max-w-2xl gap-3 sm:grid-cols-2">
        <TextField
          label={t('contacts.search')}
          type="search"
          placeholder={t('contacts.searchPlaceholder')}
          value={search}
          onChange={(e) => {
            setSearch(e.target.value)
            setPage(1)
          }}
        />
        <SelectField
          label={t('common.company')}
          emptyLabel={t('common.any')}
          options={(companyList?.results ?? []).map((c) => ({ value: String(c.id), label: c.name }))}
          value={company}
          onChange={(e) => {
            setCompany(e.target.value)
            setPage(1)
          }}
        />
      </div>
      <ErrorMessage error={error} />
      <div className="card overflow-x-auto">
        {isLoading ? (
          <TableSkeleton columns={5} />
        ) : !data?.results.length ? (
          <Empty>{t('contacts.empty')}</Empty>
        ) : (
          <>
            <table className="table">
              <thead>
                <tr>
                  <SortHeader label={t('common.name')} field="full_name" ordering={ordering} onSort={sort} />
                  <th>{t('common.role')}</th>
                  <SortHeader label={t('common.company')} field="company__name" ordering={ordering} onSort={sort} />
                  <th>{t('common.email')}</th>
                  <th>{t('common.phone')}</th>
                </tr>
              </thead>
              <tbody>
                {data.results.map((c) => (
                  <tr key={c.id}>
                    <td>
                      <Link className="btn-link" to={`/contacts/${c.id}`}>
                        {c.full_name}
                      </Link>
                    </td>
                    <td>{c.role || '—'}</td>
                    <td>{c.company_name ?? '—'}</td>
                    <td>{c.email ? <a className="btn-link" href={`mailto:${c.email}`}>{c.email}</a> : '—'}</td>
                    <td className="whitespace-nowrap">{c.phone || '—'}</td>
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
