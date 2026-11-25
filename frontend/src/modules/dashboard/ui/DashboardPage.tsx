import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { useDashboard } from '../hooks'
import type { Dashboard } from '../model/types'
import { EventList, NextActionIndicator, StaleIndicator, StatusBadge, type ApplicationStatus } from '../../applications'
import { Card, Empty, ErrorMessage, CardSkeleton, PageHeader } from '../../../shared/ui'
import { choiceLabel, useLocalizedChoices } from '../../catalogs'
import { NewOpportunitiesCard } from '../../opportunities'
import { formatDate, formatDayMonth } from '../../../shared/lib'
import { DeltaChip } from '../../../shared/ui'
import { localeFor } from '../../../shared/i18n'
import { PROSPECT_CLOSE_REASONS, PROSPECT_STATUSES } from '../../prospects'

export function DashboardPage() {
  const { data, isLoading, error } = useDashboard()
  const { data: choices } = useLocalizedChoices()
  const { t } = useTranslation()

  if (isLoading) return <CardSkeleton count={4} />
  if (error || !data) return <ErrorMessage error={error} />

  const maxWeek = Math.max(1, ...data.applications_per_week.map((w) => w.count))
  const hasWeeklyData = data.applications_per_week.some((w) => w.count > 0)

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

      <div className="mb-4 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
        <Stat label={t('dashboard.active')} value={data.active_count} to="/applications" />
        <ResponseRateStat data={data.response_rate_90d} />
        <Stat
          label={t('dashboard.ghosting', { days: data.ghosting_days })}
          value={data.ghosting_count}
          to="/applications?ghosted=true"
          tone="text-orange-700"
        />
        <Stat label={t('dashboard.overdueActions')} value={data.overdue_actions_count} to={NEXT_STEPS_URL} tone="text-red-700" />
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
          {!hasWeeklyData ? (
            <Empty>{t('dashboard.perWeekEmpty')}</Empty>
          ) : (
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
          )}
        </Card>

        <ProspectsCard data={data.prospects} />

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

function ResponseRateStat({ data }: { data: Dashboard['response_rate_90d'] }) {
  const { t, i18n } = useTranslation()
  const percent = new Intl.NumberFormat(localeFor(i18n.resolvedLanguage), { style: 'percent', maximumFractionDigits: 0 })
  return (
    <Link to="/metrics?period=90" className="card block px-3 py-2 hover:border-sky-300">
      <span className="block text-xs text-slate-500">{t('dashboard.responseRate90')}</span>
      <span className="text-2xl font-semibold text-slate-900">{data.rate === null ? '—' : percent.format(data.rate)}</span>
      <span className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-[11px] text-slate-500">
        <DeltaChip points={data.delta_pct_points} />
        {t('dashboard.vsPrevious90')}
      </span>
    </Link>
  )
}

function ProspectsCard({ data }: { data: Dashboard['prospects'] }) {
  const { t } = useTranslation()
  const isEmpty = PROSPECT_STATUSES.every((s) => data.pipeline[s] === 0)
  return (
    <Card
      title={t('dashboard.prospects.title')}
      className="lg:col-span-2"
      actions={
        <Link to="/prospects" className="btn-link text-xs font-normal">
          {t('dashboard.prospects.viewAll')}
        </Link>
      }
    >
      {isEmpty ? (
        <Empty>{t('dashboard.prospects.empty')}</Empty>
      ) : (
        <div className="space-y-3">
          <ul aria-label={t('dashboard.prospects.pipeline')} className="grid grid-cols-2 gap-x-6 gap-y-1 sm:grid-cols-4">
            {PROSPECT_STATUSES.map((status) => (
              <li key={status} className="flex items-baseline justify-between gap-2 text-sm">
                <span className="text-slate-600">{t(`prospects.statuses.${status}`)}</span>
                <span className="font-semibold text-slate-900 tabular-nums">{data.pipeline[status]}</span>
              </li>
            ))}
          </ul>
          <Link
            to="/prospects?overdue=true"
            className="btn-link block text-sm"
          >
            {t('dashboard.prospects.overdue')}: <span className={data.overdue_count > 0 ? 'font-semibold text-red-700' : 'font-semibold'}>{data.overdue_count}</span>
          </Link>
          <div>
            <h3 className="mb-1 text-xs font-medium text-slate-500">{t('dashboard.prospects.closeReasons')}</h3>
            <ul aria-label={t('dashboard.prospects.closeReasons')} className="flex flex-wrap gap-x-6 gap-y-1">
              {PROSPECT_CLOSE_REASONS.map((reason) => (
                <li key={reason} className="flex items-baseline gap-1.5 text-sm">
                  <span className="text-slate-600">{t(`prospects.closeReasons.${reason}`)}</span>
                  <span className="font-semibold text-slate-900 tabular-nums">{data.close_reasons[reason]}</span>
                </li>
              ))}
            </ul>
          </div>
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
