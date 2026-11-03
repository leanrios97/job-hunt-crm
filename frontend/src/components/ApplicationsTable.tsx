import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import type { JobApplication } from '../api/types'
import { formatDate } from '../lib/format'
import { NextActionIndicator, StaleIndicator, StatusBadge } from './StatusBadge'
import { Empty } from './ui'

/** Compact read-only table used on company and contact detail pages. */
export function ApplicationsTable({ items, showCompany = true }: { items: JobApplication[]; showCompany?: boolean }) {
  const { t } = useTranslation()
  if (!items.length) return <Empty>{t('applications.noApplications')}</Empty>
  return (
    <div className="overflow-x-auto">
      <table className="table">
        <thead>
          <tr>
            <th>{t('common.position')}</th>
            {showCompany && <th>{t('common.company')}</th>}
            <th>{t('common.status')}</th>
            <th>{t('common.applied')}</th>
            <th>{t('common.lastContact')}</th>
          </tr>
        </thead>
        <tbody>
          {items.map((a) => (
            <tr key={a.id}>
              <td>
                <Link className="btn-link" to={`/applications/${a.id}`}>
                  {a.position_title}
                </Link> <NextActionIndicator application={a} />
              </td>
              {showCompany && <td>{a.company_name}</td>}
              <td>
                <StatusBadge status={a.status} />
              </td>
              <td className="whitespace-nowrap">{formatDate(a.applied_at)}</td>
              <td className="whitespace-nowrap">
                {formatDate(a.last_contact_at)} <StaleIndicator isStale={a.is_stale} days={a.days_since_last_contact} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
