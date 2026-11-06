import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { useDashboard } from '../api/hooks'
import type { Dashboard } from '../api/types'
import { EventList, NextActionIndicator, StaleIndicator, StatusBadge, type ApplicationStatus } from '../modules/applications'
import { Card, Empty, ErrorMessage, CardSkeleton, PageHeader } from '../components/ui'
import { choiceLabel, useLocalizedChoices } from '../modules/catalogs'
import { NewOpportunitiesCard } from '../modules/opportunities'
import { formatDate, formatDayMonth } from '../lib/format'

export function DashboardPage() {
  const { data, isLoading, error } = useDashboard()
  const { data: choices } = useLocalizedChoices()
  const { t } = useTranslation()

  if (isLoading) return <CardSkeleton count={4} />
  if (error || !data) return <ErrorMessage error={error} />

  const maxWeek = Math.max(1, ...data.applications_per_week.map((w) => w.count))

  return (
    <>
      <PageHeader
        title={t('dashboard.title')}
        actions={
          <>
            <Link to="/metrics" className="btn">
              {t('dashboard.viewMetrics')}
            </Link>
            <Link to="/applications/new" className="btn btn-primary">
              {t('common.newApplication')}
            </Link>
          </>
        }
      />

      <div className="mb-4 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
        <Stat label={t('dashboard.total')} value={data.total} to="/applications" />
        <Stat label={t('dashboard.stale')} value={data.stale_count} to="/applications?is_stale=true" tone="text-orange-700" />
        <NewOpportunitiesCard />
        {(Object.entries(data.status_counts) as [ApplicationStatus, number][])
          .filter(([, n]) => n > 0)
          .map(([status, n]) => (
            <Stat
              key={status}
              label={choiceLabel('status', status, choices?.status)}
              value={n}
              to={`/applications?status=${status}`}
            />
          ))}
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <NextStepsCard data={data.next_actions} />

        <Card title={t('dashboard.needsFollowUp', { count: data.stale_count })} className="lg:col-span-2">
          {data.stale_applications.length === 0 ? (
            <Empty>{t('dashboard.nothingStale')}</Empty>
          ) : (
            <table className="table">
              <thead>
                <tr>
                  <th>{t('common.position')}</th>
                  <th>{t('common.company')}</th>
                  <th>{t('common.status')}</th>
                  <th>{t('common.lastContact')}</th>
                </tr>
              </thead>
              <tbody>
                {data.stale_applications.map((a) => (
                  <tr key={a.id}>
                    <td>
                      <Link className="btn-link" to={`/applications/${a.id}`}>
                        {a.position_title}
                      </Link>
                    </td>
                    <td>{a.company_name}</td>
                    <td>
                      <StatusBadge status={a.status} />
                    </td>
                    <td className="whitespace-nowrap">
                      {formatDate(a.last_contact_at ?? a.applied_at)}{' '}
                      <StaleIndicator isStale={a.is_stale} days={a.days_since_last_contact} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>

        <Card title={t('dashboard.perWeekTitle')}>
          <ol className="flex h-36 items-end gap-1.5" aria-label={t('dashboard.perWeekLabel')}>
            {data.applications_per_week.map((w) => (
              <li key={w.week_start} className="flex h-full flex-1 flex-col items-center justify-end gap-1">
                <span className="text-xs text-slate-600">{w.count}</span>
                <span
                  className="w-full rounded-t bg-sky-600"
                  style={{ height: `${(w.count / maxWeek) * 100}%`, minHeight: w.count ? 4 : 1 }}
                  title={t('dashboard.weekOf', { date: formatDate(w.week_start), count: w.count })}
                />
                <span className="text-[10px] text-slate-500">{formatDayMonth(w.week_start)}</span>
              </li>
            ))}
          </ol>
        </Card>

        <Card title={t('dashboard.recentActivity')} className="lg:col-span-3">
          {data.recent_events.length === 0 ? <Empty>{t('dashboard.noEvents')}</Empty> : <EventList events={data.recent_events} showApplication />}
        </Card>
      </div>
    </>
  )
}

const NEXT_STEPS_URL = '/applications?has_next_action=true&ordering=next_action_due'

function NextStepsCard({ data }: { data: Dashboard['next_actions'] }) {
  const { t } = useTranslation()
  const counts = [
    { label: t('dashboard.nextStepsOverdue'), value: data.overdue_count, tone: 'text-red-700' },
    { label: t('dashboard.nextStepsToday'), value: data.today_count, tone: 'text-amber-700' },
    { label: t('dashboard.nextStepsWeek'), value: data.next_7_days_count, tone: 'text-slate-900' },
  ]
  return (
    <Card
      title={t('dashboard.nextSteps')}
      className="lg:col-span-3"
      actions={
        data.total > 0 && (
          <Link to={NEXT_STEPS_URL} className="btn-link text-xs font-normal">
            {t('dashboard.nextStepsViewAll', { count: data.total })}
          </Link>
        )
      }
    >
      <dl className="mb-3 flex flex-wrap gap-x-6 gap-y-1">
        {counts.map((c) => (
          <div key={c.label} className="flex items-baseline gap-1.5">
            <dt className="text-xs text-slate-500">{c.label}</dt>
            <dd className={`text-lg font-semibold ${c.tone}`}>{c.value}</dd>
          </div>
        ))}
      </dl>
      {data.applications.length === 0 ? (
        <Empty>{t('dashboard.nextStepsEmpty')}</Empty>
      ) : (
        <div className="overflow-x-auto">
          <table className="table">
            <thead>
              <tr>
                <th>{t('nextAction.title')}</th>
                <th>{t('common.position')}</th>
                <th>{t('common.company')}</th>
                <th>{t('dashboard.due')}</th>
              </tr>
            </thead>
            <tbody>
              {data.applications.map((a) => (
                <tr key={a.id}>
                  <td>{a.next_action}</td>
                  <td>
                    <Link className="btn-link" to={`/applications/${a.id}`}>
                      {a.position_title}
                    </Link>
                  </td>
                  <td>{a.company_name}</td>
                  <td className="whitespace-nowrap">
                    {formatDate(a.next_action_due)} <NextActionIndicator application={a} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  )
}

function Stat({ label, value, to, tone = 'text-slate-900' }: { label: string; value: number; to: string; tone?: string }) {
  return (
    <Link to={to} className="card block px-3 py-2 hover:border-sky-300">
      <span className="block text-xs text-slate-500">{label}</span>
      <span className={`text-2xl font-semibold ${tone}`}>{value}</span>
    </Link>
  )
}
