import type { CSSProperties, ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { useDashboard } from '../hooks'
import type { Dashboard } from '../model/types'
import { EventList, NextActionIndicator, StaleIndicator, type ApplicationStatus } from '../../applications'
import { Empty, ErrorMessage, CardSkeleton, PageHeader } from '../../../shared/ui'
import { StageGlyph, choiceLabel, stageCounts, stageOf, useLocalizedChoices, type Stage } from '../../catalogs'
import { useConversionMetrics, type FunnelLevel } from '../../metrics'
import { useOpportunitySummary } from '../../opportunities'
import { formatDate, formatDayMonth } from '../../../shared/lib'
import { DeltaChip } from '../../../shared/ui'
import { localeFor } from '../../../shared/i18n'
import { PROSPECT_CLOSE_REASONS, PROSPECT_STATUSES } from '../../prospects'

const NEXT_STEPS_URL = '/applications?has_next_action=true&ordering=next_action_due'

// "Stage reached" catalog keys onto the pipeline color ramp; a custom stage reads as review.
const REACHED_STAGE: Record<string, Stage> = {
  cv_screening: 'review',
  hr_interview: 'interview',
  technical_interview: 'interview',
  final_interview: 'test',
  technical_test: 'test',
  offer: 'offer',
}

function usePercent() {
  const { i18n } = useTranslation()
  return new Intl.NumberFormat(localeFor(i18n.resolvedLanguage), { style: 'percent', maximumFractionDigits: 0 })
}

function Panel({ title, sub, end, className = '', children }: { title: ReactNode; sub?: ReactNode; end?: ReactNode; className?: string; children: ReactNode }) {
  return (
    <section className={`panel ${className}`}>
      <div className="panel-head">
        <h2>{title}</h2>
        {sub && <span className="sub">{sub}</span>}
        {end && <div className="end">{end}</div>}
      </div>
      {children}
    </section>
  )
}

export function DashboardPage() {
  const { data, isLoading, error } = useDashboard()
  const { t } = useTranslation()

  if (isLoading) return <CardSkeleton count={4} />
  if (error || !data) return <ErrorMessage error={error} />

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

      <div className="dash">
        <FunnelPanel data={data} />
        <TodayPanel data={data} />
        <NextStepsPanel data={data.next_actions} />
        <FollowUpPanel data={data} />
        <WeeklyPanel weeks={data.applications_per_week} />
        <TallyPanel counts={data.status_counts} />
        <Panel title={t('dashboard.recentActivity')} className="w12">
          {data.recent_events.length === 0 ? <Empty>{t('dashboard.noEvents')}</Empty> : <EventList events={data.recent_events} showApplication />}
        </Panel>
      </div>
    </>
  )
}

/** The hero: new opportunities feeding the funnel of stages reached, with the step conversion. */
function FunnelPanel({ data }: { data: Dashboard }) {
  const { t } = useTranslation()
  const percent = usePercent()
  const { data: choices } = useLocalizedChoices()
  const conversion = useConversionMetrics('all', 'source').data
  const newCount = useOpportunitySummary().data?.counts?.new
  const stages = stageCounts(data.status_counts ?? {}, choices?.status)
  const appliedLabel = t('dashboard.funnel.applied')

  const overall = conversion?.overall
  const total = overall?.total ?? 0
  const levels: { key: string; label: string; stage: Stage; count: number; stepRate: number | null }[] = overall?.funnel
    ? [
        { key: 'applied', label: appliedLabel, stage: 'applied', count: total, stepRate: null },
        ...overall.funnel.map((level: FunnelLevel) => ({
          key: level.key,
          label: choiceLabel('stage_reached', level.key, choices?.stage_reached),
          stage: REACHED_STAGE[level.key] ?? 'review',
          count: level.count,
          stepRate: level.step_rate,
        })),
      ]
    : []
  const max = Math.max(1, total)

  return (
    <Panel
      title={t('dashboard.funnel.title')}
      sub={
        <Link to="/applications" className="text-ink-2 no-underline hover:text-ink hover:underline">
          {t('dashboard.funnel.active', { count: data.active_count })}
        </Link>
      }
      className="w8"
    >
      <div className="funnel-layout">
        {newCount !== undefined && (
          <Link to="/opportunities" className="feed-in" aria-label={`${t('opportunities.dashboard.count', { count: newCount })}. ${t('dashboard.funnel.feedHint')}`}>
            <span className="lbl">{t('opportunities.dashboard.title')}</span>
            <span className="big num">{newCount}</span>
            <span className="hint">{t('dashboard.funnel.feedHint')}</span>
          </Link>
        )}
        {levels.length === 0 || total === 0 ? (
          <p className="self-center text-ink-2">{t('dashboard.funnel.empty')}</p>
        ) : (
          <ol className="funnel" aria-label={t('dashboard.funnel.label')} style={{ '--levels': levels.length } as CSSProperties}>
            {levels.map((level, i) => {
              const next = levels[i + 1]
              const r = level.count / max
              let rn = next ? next.count / max : r
              if (next && next.count === 0) rn = Math.max(r * 0.35, 0.04)
              const top = ((1 - r) / 2) * 100
              const topNext = ((1 - rn) / 2) * 100
              const clip = `polygon(0 ${top}%, 52% ${top}%, 100% ${topNext}%, 100% ${100 - topNext}%, 52% ${100 - top}%, 0 ${100 - top}%)`
              return (
                <li key={level.key} className={`fstage st-${level.stage} ${level.count ? '' : 'is-zero'}`} style={{ '--r': r } as CSSProperties}>
                  <div className="fstage-top">
                    <span className="fstage-name">
                      <StageGlyph stage={level.stage} />
                      <span>{level.label}</span>
                    </span>
                    <span className="fstage-count num">{level.count}</span>
                  </div>
                  <div className="fbar" aria-hidden="true">
                    <div className="fbar-shape" style={{ clipPath: clip }} />
                  </div>
                  <div className="fstage-conv">
                    {i === 0 ? (
                      t('dashboard.funnel.start')
                    ) : level.stepRate === null ? (
                      // Nobody reached the previous stage: there is no conversion to show.
                      <b>—</b>
                    ) : (
                      <>
                        <b>{percent.format(level.stepRate)}</b> {t('dashboard.funnel.from', { stage: levels[i - 1].label })}
                      </>
                    )}
                  </div>
                </li>
              )
            })}
          </ol>
        )}
      </div>
      <div className="funnel-foot">
        <span aria-hidden="true">{t('dashboard.funnel.offIntro')}</span>
        <ul aria-label={t('dashboard.funnel.offLabel')}>
          {(['noreply', 'closed'] as const).map((stage) => (
            <li key={stage} className={`st-${stage}`}>
              <StageGlyph stage={stage} />
              <span>{t(`stages.${stage}`)}</span> <b className="num">{stages[stage].count}</b>
            </li>
          ))}
        </ul>
        <p className="note">{t('dashboard.funnel.note')}</p>
      </div>
    </Panel>
  )
}

const ICONS = {
  alert: (
    <>
      <path d="M10 3l7.5 13.5h-15z" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
      <path d="M10 8.5v3.5" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
      <circle cx="10" cy="14.2" r="1" fill="currentColor" />
    </>
  ),
  clock: (
    <>
      <circle cx="10" cy="10" r="7" fill="none" stroke="currentColor" strokeWidth="1.6" />
      <path d="M10 6v4.3l2.8 1.8" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </>
  ),
  unlink: (
    <path
      d="M8 6.5L9.5 5a3.2 3.2 0 0 1 4.5 4.5L12.5 11M12 13.5L10.5 15A3.2 3.2 0 0 1 6 10.5L7.5 9M4 4l12 12"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
    />
  ),
}

/** Response rate plus what needs attention. Zeros stay neutral: nothing to alarm about. */
function TodayPanel({ data }: { data: Dashboard }) {
  const { t } = useTranslation()
  const percent = usePercent()
  const rate = data.response_rate_90d
  const items = [
    { key: 'overdue', label: t('dashboard.overdueActions'), count: data.overdue_actions_count, to: NEXT_STEPS_URL, icon: ICONS.alert },
    { key: 'ghosting', label: t('dashboard.ghosting', { days: data.ghosting_days }), count: data.ghosting_count, to: '/applications?ghosted=true', icon: ICONS.clock },
    { key: 'stale', label: t('dashboard.staleLink'), count: data.stale_count, to: '/applications?is_stale=true', icon: ICONS.unlink },
  ]
  return (
    <section className="panel today w4" aria-label={t('dashboard.attention')}>
      <Link to="/metrics?period=90" className="today-rate">
        <h2 className="text-[19px] font-bold">{t('dashboard.responseRate90')}</h2>
        <span className="mt-1 flex flex-wrap items-baseline gap-3">
          <span className="rate-big num">{rate.rate === null ? '—' : percent.format(rate.rate)}</span>
          <span className="inline-flex flex-wrap items-center gap-x-1.5 text-[13.5px] text-ink-2">
            <DeltaChip points={rate.delta_pct_points} />
            {t('dashboard.vsPrevious90')}
          </span>
        </span>
        {rate.rate !== null && rate.previous_rate !== null && (
          <span className="rate-bars" aria-hidden="true">
            <span className="rate-bar">
              <span>90 d</span>
              <span className="track">
                <i style={{ width: `${rate.rate * 100}%` }} />
              </span>
              <span className="num">{percent.format(rate.rate)}</span>
            </span>
            <span className="rate-bar prev">
              <span>{t('dashboard.vsPrevious90')}</span>
              <span className="track">
                <i style={{ width: `${rate.previous_rate * 100}%` }} />
              </span>
              <span className="num">{percent.format(rate.previous_rate)}</span>
            </span>
          </span>
        )}
      </Link>
      <ul className="attn">
        {items.map((item) => (
          <li key={item.key}>
            {/* "alert" only with something to act on: a zero is calm, not a warning. */}
            <Link to={item.to} data-state={item.count ? 'alert' : 'calm'}>
              <span className={`ico ${item.count ? 'is-on' : ''}`} aria-hidden="true">
                <svg width="18" height="18" viewBox="0 0 20 20">
                  {item.icon}
                </svg>
              </span>
              <span className="t">{item.label}</span>
              <span className={`n num ${item.count ? '' : 'is-zero'}`}>{item.count}</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  )
}

function NextStepsPanel({ data }: { data: Dashboard['next_actions'] }) {
  const { t } = useTranslation()
  const { data: choices } = useLocalizedChoices()
  const counts = [
    { key: 'over', label: t('dashboard.nextStepsOverdue'), value: data.overdue_count },
    { key: 'today', label: t('dashboard.nextStepsToday'), value: data.today_count },
    { key: 'week', label: t('dashboard.nextStepsWeek'), value: data.next_7_days_count },
  ]
  return (
    <Panel
      title={t('dashboard.nextSteps')}
      sub={
        <dl className="due-sum">
          {counts.map((c) => (
            <div key={c.key} className={`due-chip ${c.key === 'over' && c.value > 0 ? 'over' : ''}`}>
              <dt>{c.label}</dt>
              <dd className="num">{c.value}</dd>
            </div>
          ))}
        </dl>
      }
      end={
        data.total > 0 && (
          <Link to={NEXT_STEPS_URL} className="btn-link">
            {t('dashboard.nextStepsViewAll', { count: data.total })}
          </Link>
        )
      }
      className="w8"
    >
      {data.applications.length === 0 ? (
        <Empty>{t('dashboard.nextStepsEmpty')}</Empty>
      ) : (
        <ol className="steps">
          {data.applications.map((a) => {
            const stage = stageOf(a.status, choices?.status.find((s) => s.value === a.status))
            return (
              <li key={a.id} className="step">
                <span className="step-when">
                  {formatDate(a.next_action_due)}
                  <NextActionIndicator application={a} />
                </span>
                <div className={`step-bar st-${stage}`}>
                  <div className="step-what">{a.next_action}</div>
                  <div className="step-ctx">
                    <Link className="btn-link text-[13.5px]" to={`/applications/${a.id}`}>
                      {a.position_title}
                    </Link>
                    , {a.company_name}
                  </div>
                </div>
                <span className={`pill st-${stage}`}>
                  <StageGlyph stage={stage} />
                  {choiceLabel('status', a.status, choices?.status)}
                </span>
              </li>
            )
          })}
        </ol>
      )}
    </Panel>
  )
}

function FollowUpPanel({ data }: { data: Dashboard }) {
  const { t } = useTranslation()
  return (
    <div className="w4 grid content-start gap-[18px]">
      <Panel title={t('dashboard.needsFollowUp', { count: data.stale_count })}>
        {data.stale_applications.length === 0 ? (
          <Empty>{t('dashboard.nothingStale')}</Empty>
        ) : (
          <ul className="follow">
            {data.stale_applications.map((a) => (
              <li key={a.id}>
                <StageGlyph stage="noreply" />
                <span className="who">
                  <Link className="btn-link block" to={`/applications/${a.id}`}>
                    {a.company_name}
                  </Link>
                  <span className="text-[13.5px] text-ink-2">
                    {a.position_title} · {formatDate(a.last_contact_at ?? a.applied_at)}{' '}
                    <StaleIndicator isStale={a.is_stale} days={a.days_since_last_contact} />
                  </span>
                </span>
                {a.days_since_last_contact !== null && (
                  <span className="days">
                    {a.days_since_last_contact}
                    <small>{t('dashboard.daysWithoutContact')}</small>
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}
      </Panel>
      <ProspectsPanel data={data.prospects} />
    </div>
  )
}

function ProspectsPanel({ data }: { data: Dashboard['prospects'] }) {
  const { t } = useTranslation()
  const isEmpty = PROSPECT_STATUSES.every((s) => data.pipeline[s] === 0)
  return (
    <Panel
      title={t('dashboard.prospects.title')}
      end={
        <Link to="/prospects" className="btn-link">
          {t('dashboard.prospects.viewAll')}
        </Link>
      }
    >
      {isEmpty ? (
        <Empty>{t('dashboard.prospects.empty')}</Empty>
      ) : (
        <div className="space-y-4">
          <ul aria-label={t('dashboard.prospects.pipeline')} className="grid grid-cols-2 gap-x-6 gap-y-1">
            {PROSPECT_STATUSES.map((status) => (
              <li key={status} className="flex items-baseline justify-between gap-2 text-sm">
                <span className="text-ink-2">{t(`prospects.statuses.${status}`)}</span>
                <span className="num font-bold text-ink">{data.pipeline[status]}</span>
              </li>
            ))}
          </ul>
          <Link to="/prospects?overdue=true" className="btn-link block">
            {t('dashboard.prospects.overdue')}:{' '}
            <span className={data.overdue_count > 0 ? 'font-bold text-attn' : 'font-bold'}>{data.overdue_count}</span>
          </Link>
          <div>
            <h3 className="mb-1 text-[13px] font-semibold text-ink-2">{t('dashboard.prospects.closeReasons')}</h3>
            <ul aria-label={t('dashboard.prospects.closeReasons')} className="flex flex-wrap gap-x-6 gap-y-1">
              {PROSPECT_CLOSE_REASONS.map((reason) => (
                <li key={reason} className="flex items-baseline gap-1.5 text-sm">
                  <span className="text-ink-2">{t(`prospects.closeReasons.${reason}`)}</span>
                  <span className="num font-bold text-ink">{data.close_reasons[reason]}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </Panel>
  )
}

function WeeklyPanel({ weeks }: { weeks: Dashboard['applications_per_week'] }) {
  const { t } = useTranslation()
  const max = Math.max(1, ...weeks.map((w) => w.count))
  const hasData = weeks.some((w) => w.count > 0)
  return (
    <Panel title={t('dashboard.perWeekTitle')} className="w8">
      {!hasData ? (
        <Empty>{t('dashboard.perWeekEmpty')}</Empty>
      ) : (
        <ol className="week-chart mb-8" aria-label={t('dashboard.perWeekLabel')}>
          {weeks.map((w, i) => {
            const current = i === weeks.length - 1
            return (
              <li key={w.week_start}>
                <span className="val num">{w.count}</span>
                <span
                  className={`bar ${current ? 'current' : ''}`}
                  style={{ height: `${(w.count / max) * 75}%`, minHeight: w.count ? 4 : 1 }}
                  title={t('dashboard.weekOf', { date: formatDate(w.week_start), count: w.count })}
                />
                <span className="lbl">{formatDayMonth(w.week_start)}</span>
              </li>
            )
          })}
        </ol>
      )}
    </Panel>
  )
}

/** Applications per status, colored by stage, each linking to its filtered list. */
function TallyPanel({ counts }: { counts: Dashboard['status_counts'] }) {
  const { t } = useTranslation()
  const { data: choices } = useLocalizedChoices()
  const entries = (Object.entries(counts ?? {}) as [ApplicationStatus, number][]).filter(([, n]) => n > 0)
  const total = entries.reduce((sum, [, n]) => sum + n, 0)
  const stageFor = (status: string) => stageOf(status, choices?.status.find((s) => s.value === status))
  return (
    <Panel title={t('dashboard.tallyTitle')} sub={total > 0 && t('dashboard.tallySub', { count: total })} className="w4">
      {total === 0 ? (
        <Empty>{t('dashboard.funnel.empty')}</Empty>
      ) : (
        <>
          <div className="tally-bar" aria-hidden="true">
            {entries.map(([status, n]) => (
              <i key={status} className={`st-${stageFor(status)}`} style={{ width: `${(n / total) * 100}%` }} />
            ))}
          </div>
          <ul className="tally" aria-label={t('dashboard.tallyTitle')}>
            {entries.map(([status, n]) => (
              <li key={status}>
                <Link to={`/applications?status=${status}`}>
                  <StageGlyph stage={stageFor(status)} />
                  <span>{choiceLabel('status', status, choices?.status)}</span>
                  <b className="num">{n}</b>
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}
    </Panel>
  )
}
