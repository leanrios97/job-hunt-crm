import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { ALL } from '../../../shared/api'
import { companies } from '../../companies'
import { contacts } from '../hooks'
import { newProspectPath } from '../model/links'
import { CONTACT_LEVELS } from '../model/types'
import { Card, Empty, ErrorMessage, FilterBar, MultiSelect, TableSkeleton, PageHeader, Pagination, SelectField, SortHeader, type FilterChip } from '../../../shared/ui'
import { toggleOrdering, useDebouncedFilter, useUrlFilters } from '../../../shared/lib'
import { ContactForm } from './ContactForm'
import { ContactLevelBadge } from './ContactLevelBadge'

const FILTER_KEYS = ['search', 'company', 'contacted', 'ordering', 'page'] as const
const FILTER_LISTS = ['level'] as const

export function ContactsPage() {
  const { t } = useTranslation()
  const { filters, update, reset, isFiltered } = useUrlFilters({ keys: FILTER_KEYS, lists: FILTER_LISTS })
  const [creating, setCreating] = useState(false)
  const ordering = filters.ordering || 'full_name'
  const page = Number(filters.page) || 1
  const [searchText, setSearchText] = useDebouncedFilter(filters.search, (search) => update({ search }))
  const { data: companyList } = companies.useList(ALL)
  const { data, isLoading, error, isFetching } = contacts.useList({ ...filters, ordering, page })
  const sort = (f: string) => update({ ordering: toggleOrdering(ordering, f) })
  const rows = data?.results ?? []
  const show = { role: rows.some((c) => c.role), email: rows.some((c) => c.email), phone: rows.some((c) => c.phone) }
  const companyOptions = (companyList?.results ?? []).map((c) => ({ value: String(c.id), label: c.name }))
  const levelOptions = CONTACT_LEVELS.map((level) => ({ value: level, label: t(`contacts.levels.${level}`) }))
  const contactedOptions = [
    { value: 'true', label: t('contacts.contactedYes') },
    { value: 'false', label: t('contacts.contactedNo') },
  ]
  const labelOf = (options: { value: string; label: string }[], value: string) => options.find((o) => o.value === value)?.label ?? value
  const chips: FilterChip[] = [
    ...(filters.level.length
      ? [{ key: 'level', label: t('contacts.level'), value: filters.level.map((l) => labelOf(levelOptions, l)).join(', '), onRemove: () => update({ level: [] }) }]
      : []),
    ...(filters.company
      ? [{ key: 'company', label: t('common.company'), value: labelOf(companyOptions, filters.company), onRemove: () => update({ company: '' }) }]
      : []),
    ...(filters.contacted
      ? [{ key: 'contacted', label: t('contacts.contacted'), value: labelOf(contactedOptions, filters.contacted), onRemove: () => update({ contacted: '' }) }]
      : []),
  ]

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
      <FilterBar
        search={{
          label: t('contacts.search'),
          placeholder: t('contacts.searchPlaceholder'),
          value: searchText,
          onChange: setSearchText,
        }}
        chips={chips}
        onClear={
          isFiltered(['ordering'])
            ? () => {
                setSearchText('')
                reset(['ordering'])
              }
            : undefined
        }
      >
        <MultiSelect label={t('contacts.level')} options={levelOptions} value={filters.level} onChange={(level) => update({ level })} />
        <SelectField
          label={t('common.company')}
          emptyLabel={t('common.any')}
          options={companyOptions}
          value={filters.company}
          onChange={(e) => update({ company: e.target.value })}
        />
        <SelectField
          label={t('contacts.contacted')}
          emptyLabel={t('common.any')}
          options={contactedOptions}
          value={filters.contacted}
          onChange={(e) => update({ contacted: e.target.value })}
        />
      </FilterBar>
      <ErrorMessage error={error} />
      <div className="card overflow-x-auto" aria-busy={isFetching}>
        {isLoading ? (
          <TableSkeleton columns={6} />
        ) : !data?.results.length ? (
          <Empty>{t('contacts.empty')}</Empty>
        ) : (
          <>
            {/* A column with nothing on any row of the page is left out instead of a wall of dashes. */}
            <table className="table">
              <thead>
                <tr>
                  <SortHeader label={t('common.name')} field="full_name" ordering={ordering} onSort={sort} />
                  {show.role && <th>{t('common.role')}</th>}
                  <SortHeader label={t('contacts.level')} field="level" ordering={ordering} onSort={sort} />
                  <SortHeader label={t('common.company')} field="company__name" ordering={ordering} onSort={sort} />
                  {show.email && <th>{t('common.email')}</th>}
                  {show.phone && <th>{t('common.phone')}</th>}
                  <th>{t('contacts.outreach')}</th>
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
                    {show.role && <td>{c.role || '—'}</td>}
                    <td>{c.level ? <ContactLevelBadge level={c.level} /> : '—'}</td>
                    <td>{c.company_name ?? '—'}</td>
                    {show.email && <td>{c.email ? <a className="btn-link" href={`mailto:${c.email}`}>{c.email}</a> : '—'}</td>}
                    {show.phone && <td className="whitespace-nowrap">{c.phone || '—'}</td>}
                    <td className="whitespace-nowrap">
                      {c.has_prospect ? (
                        t('contacts.contactedYes')
                      ) : (
                        <Link className="btn-link" to={newProspectPath(c)}>
                          {t('contacts.createProspect')}
                        </Link>
                      )}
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
