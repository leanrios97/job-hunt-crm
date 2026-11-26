import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { choiceLabel, stageOf, useLocalizedChoices } from '../../../catalogs'
import { formatDate, toggleOrdering } from '../../../../shared/lib'
import { Empty, SortHeader } from '../../../../shared/ui'
import type { JobApplication } from '../../model/types'
import { NextActionIndicator, StaleIndicator, StatusBadge } from '../badges/StatusBadge'

interface ApplicationsTableProps {
  items: JobApplication[]
  /** Off where every row has the same company (its detail page). */
  showCompany?: boolean
  /** Stage, source, work mode and contact columns: the applications list. Detail pages show the compact table. */
  detailed?: boolean
  /** Sortable headers (the API's `ordering`); without it the headers are plain. */
  sort?: { ordering: string; onSort: (ordering: string) => void }
}

/** Applications as a table: the full list page and the compact one on company and contact pages. */
export function ApplicationsTable({ items, showCompany = true, detailed = false, sort }: ApplicationsTableProps) {
  const { t } = useTranslation()
  const { data: choices } = useLocalizedChoices()
  if (!items.length) return <Empty>{t('applications.noApplications')}</Empty>

  const header = (label: string, field?: string) =>
    sort && field ? (
      <SortHeader label={label} field={field} ordering={sort.ordering} onSort={(f) => sort.onSort(toggleOrdering(sort.ordering, f))} />
    ) : (
      <th>{label}</th>
    )

  return (
    <div className="overflow-x-auto">
      {/* Each row carries its stage: the left bar is colored by it (the status badge names it). */}
      <table className="table apps-table">
        <thead>
          <tr>
            {header(t('common.position'), 'position_title')}
            {showCompany && header(t('common.company'), 'company__name')}
            {header(t('common.status'), 'status')}
            {detailed && (
              <>
                <th>{t('common.stage')}</th>
                <th>{t('common.source')}</th>
                <th>{t('applications.posting.workMode')}</th>
                <th>{t('common.contacts')}</th>
              </>
            )}
            {header(t('common.applied'), 'applied_at')}
            {header(t('common.lastContact'), 'last_contact_at')}
          </tr>
        </thead>
        <tbody>
          {items.map((a) => (
            <tr key={a.id} className={`st-${stageOf(a.status, choices?.status.find((s) => s.value === a.status))}`}>
              <td>
                <Link className="role-link" to={`/applications/${a.id}`}>
                  {a.position_title}
                </Link> <NextActionIndicator application={a} />
              </td>
              {showCompany && (
                <td data-label={t('common.company')}>
                  <Link className="hover:underline" to={`/companies/${a.company}`}>
                    {a.company_name}
                  </Link>
                </td>
              )}
              <td data-label={t('common.status')}>
                <StatusBadge status={a.status} />
              </td>
              {detailed && (
                <>
                  <td data-label={t('common.stage')} className="whitespace-nowrap">{choiceLabel('stage_reached', a.stage_reached, choices?.stage_reached)}</td>
                  <td data-label={t('common.source')}>{choiceLabel('source', a.source, choices?.source)}</td>
                  <td data-label={t('applications.posting.workMode')}>{a.work_mode ? choiceLabel('work_mode', a.work_mode, choices?.work_mode) : <span className="text-ink-3">—</span>}</td>
                  <td data-label={t('common.contacts')}>{a.contacts_detail.map((c) => c.full_name).join(', ') || <span className="text-ink-3">—</span>}</td>
                </>
              )}
              <td data-label={t('common.applied')} className="whitespace-nowrap">{formatDate(a.applied_at)}</td>
              <td data-label={t('common.lastContact')} className="whitespace-nowrap">
                {formatDate(a.last_contact_at)} <StaleIndicator isStale={a.is_stale} days={a.days_since_last_contact} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
