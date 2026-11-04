import { useId, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { useSearchParams } from 'react-router'
import { useConversionMetrics, useProspectMetrics } from '../api/hooks'
import type {
  ConversionGroup,
  ConversionMetrics,
  ConversionRow,
  MetricsGroupBy,
  MetricsPeriod,
  ProspectMetrics,
  ProspectMetricsRow,
} from '../api/types'
import { Card, Empty, ErrorMessage, CardSkeleton, PageHeader } from '../components/ui'
import { localeFor } from '../i18n'
import { choiceLabel } from '../modules/catalogs'
import { formatDate } from '../lib/format'

const PERIODS: readonly MetricsPeriod[] = ['30', '90', '365', 'all']
const GROUPINGS: readonly MetricsGroupBy[] = ['source', 'cv_variant']
const DEFAULT_PERIOD: MetricsPeriod = 'all'
const DEFAULT_GROUP_BY: MetricsGroupBy = 'source'
// Applications (conversion funnel) or outreach (prospects per segment and channel).
const VIEWS = ['applications', 'outreach'] as const
type MetricsView = (typeof VIEWS)[number]
const DEFAULT_VIEW: MetricsView = 'applications'

/** Below this many applications a rate is mostly noise, so it is shown muted. */
export const SMALL_SAMPLE = 5

function pick<T extends string>(value: string | null, allowed: readonly T[], fallback: T): T {
  return allowed.includes(value as T) ? (value as T) : fallback
}

export function MetricsPage() {
  const { t } = useTranslation()
  const [params, setParams] = useSearchParams()
  const period = pick(params.get('period'), PERIODS, DEFAULT_PERIOD)
  const groupBy = pick(params.get('group_by'), GROUPINGS, DEFAULT_GROUP_BY)
  const view = pick(params.get('view'), VIEWS, DEFAULT_VIEW)

  // Defaults stay out of the URL so the plain /metrics link is the canonical view.
  function update(key: 'period' | 'group_by' | 'view', value: string, fallback: string) {
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev)
        if (value === fallback) next.delete(key)
        else next.set(key, value)
        return next
      },
      { replace: true },
    )
  }

  return (
    <>
      <PageHeader title={t('metrics.title')} />

      <div className="mb-4 flex flex-wrap items-end gap-x-6 gap-y-3">
        <Segmented
          legend={t('metrics.view')}
          options={VIEWS.map((v) => ({ value: v, label: t(`metrics.views.${v}`) }))}
          value={view}
          onChange={(v) => update('view', v, DEFAULT_VIEW)}
        />
        <Segmented
          legend={t('metrics.period')}
          options={PERIODS.map((p) => ({ value: p, label: t(`metrics.periods.${p}`) }))}
          value={period}
          onChange={(v) => update('period', v, DEFAULT_PERIOD)}
        />
        {view === 'applications' && (
          <Segmented
            legend={t('metrics.groupBy')}
            options={GROUPINGS.map((g) => ({ value: g, label: t(`metrics.groupings.${g}`) }))}
            value={groupBy}
            onChange={(v) => update('group_by', v, DEFAULT_GROUP_BY)}
          />
        )}
      </div>

      {view === 'applications' ? <ConversionView period={period} groupBy={groupBy} /> : <OutreachView period={period} />}
    </>
  )
}

function ConversionView({ period, groupBy }: { period: MetricsPeriod; groupBy: MetricsGroupBy }) {
  const { t } = useTranslation()
  const { data, isLoading, error } = useConversionMetrics(period, groupBy)
  return (
    <>
      {isLoading ? (
        <CardSkeleton count={1} />
      ) : error || !data ? (
        <ErrorMessage error={error} />
      ) : (
        <Card
          title={t(`metrics.tableTitle.${data.group_by}`)}
          actions={data.since && <span className="text-xs font-normal text-slate-500">{t('metrics.since', { date: formatDate(data.since) })}</span>}
        >
          {data.overall.total === 0 ? (
            <div className="text-center">
              <Empty>{t('metrics.empty')}</Empty>
              <p className="-mt-4 pb-4 text-xs text-slate-500">{t('metrics.emptyHint')}</p>
            </div>
          ) : (
            <ConversionTable data={data} />
          )}
        </Card>
      )}
    </>
  )
}

function Segmented<T extends string>({
  legend,
  options,
  value,
  onChange,
}: {
  legend: string
  options: { value: T; label: string }[]
  value: T
  onChange: (value: T) => void
}) {
  const name = useId()
  return (
    <fieldset>
      <legend className="field-label">{legend}</legend>
      <div className="inline-flex rounded-md border border-slate-300 bg-white p-0.5 shadow-xs">
        {options.map((o) => (
          <label key={o.value} className="relative">
            <input
              type="radio"
              name={name}
              value={o.value}
              checked={o.value === value}
              onChange={() => onChange(o.value)}
              className="peer absolute inset-0 cursor-pointer opacity-0"
            />
            <span className="flex min-h-7 items-center rounded px-3 text-sm font-medium text-slate-600 peer-checked:bg-sky-700 peer-checked:text-white peer-hover:text-slate-900 peer-checked:peer-hover:text-white peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-sky-600">
              {o.label}
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  )
}

function usePercent() {
  const { i18n } = useTranslation()
  const format = new Intl.NumberFormat(localeFor(i18n.resolvedLanguage), { style: 'percent', maximumFractionDigits: 0 })
  return (rate: number | null) => (rate === null ? '—' : format.format(rate))
}

function ConversionTable({ data }: { data: ConversionMetrics }) {
  const { t } = useTranslation()
  const hintId = useId()
  const stageChoices = data.stages.map((s) => ({ value: s.key, label: s.label }))
  // Stable sort: the backend's tie order (by label) survives.
  const groups = [...data.groups].sort((a, b) => b.total - a.total)
  const hasSmallSample = data.overall.total < SMALL_SAMPLE || groups.some((g) => g.total < SMALL_SAMPLE)

  function groupLabel(group: ConversionGroup): string {
    if (data.group_by === 'cv_variant') return group.label || t('metrics.noCvVariant')
    const key = String(group.key)
    return choiceLabel('source', key, [{ value: key, label: group.label ?? '' }])
  }

  return (
    <>
      {/* Wide funnels scroll inside the card, never the page. */}
      <div className="-mx-4 overflow-x-auto">
        <table className="table">
          <thead>
            <tr>
              <th scope="col">{t(`metrics.groupings.${data.group_by}`)}</th>
              <th scope="col" className="text-right">
                {t('metrics.applications')}
              </th>
              <th scope="col">{t('metrics.responded')}</th>
              {data.stages.map((s) => (
                <th key={s.key} scope="col">
                  {choiceLabel('stage_reached', s.key, stageChoices)}
                </th>
              ))}
              <th scope="col">{t('metrics.offers')}</th>
            </tr>
          </thead>
          <tbody>
            <Row label={t('metrics.overall')} row={data.overall} hintId={hintId} pinned />
            {groups.map((g) => (
              <Row key={String(g.key)} label={groupLabel(g)} row={g} hintId={hintId} />
            ))}
          </tbody>
        </table>
      </div>
      <div className="mt-3 space-y-1 text-xs text-slate-500">
        {hasSmallSample && <p id={hintId}>{t('metrics.smallSampleHint', { count: SMALL_SAMPLE })}</p>}
        <p>{t('metrics.definitions')}</p>
      </div>
    </>
  )
}

function Row({ label, row, hintId, pinned = false }: { label: string; row: ConversionRow; hintId: string; pinned?: boolean }) {
  const { t } = useTranslation()
  const small = row.total < SMALL_SAMPLE
  return (
    <tr data-small-sample={small} className={pinned ? 'bg-slate-50 font-medium' : undefined}>
      <th scope="row" className="px-3 py-1.5 text-left align-top font-medium whitespace-nowrap text-slate-900">
        {label}
        {small && (
          <span
            className="ml-2 rounded bg-amber-50 px-1.5 py-0.5 text-[11px] font-medium text-amber-800 ring-1 ring-amber-200"
            title={t('metrics.smallSampleHint', { count: SMALL_SAMPLE })}
            aria-describedby={hintId}
          >
            {t('metrics.smallSample')}
          </span>
        )}
      </th>
      <td className="text-right font-semibold tabular-nums">{row.total}</td>
      <LevelCell count={row.responded} rate={row.rates.responded} muted={small} />
      {row.funnel.map((level) => (
        <LevelCell key={level.key} count={level.count} rate={level.rate} muted={small} />
      ))}
      <LevelCell count={row.offers} rate={row.rates.offers} muted={small} />
    </tr>
  )
}

/** Count and share as text; the bar under it only repeats the share visually. */
function LevelCell({ count, rate, muted }: { count: number; rate: number | null; muted: boolean }) {
  const percent = usePercent()
  return (
    <td className="min-w-24">
      <span className={`block text-xs whitespace-nowrap tabular-nums ${muted ? 'text-slate-400' : 'text-slate-700'}`}>
        {`${count} · ${percent(rate)}`}
      </span>
      <span aria-hidden="true" className="mt-1 block h-1.5 w-full rounded-full bg-slate-100">
        <span
          className={`block h-full rounded-full ${muted ? 'bg-sky-300' : 'bg-sky-600'}`}
          style={{ width: `${Math.round((rate ?? 0) * 100)}%` }}
        />
      </span>
    </td>
  )
}

/** Outreach results: one table per segment and one per channel, the overall row pinned. */
function OutreachView({ period }: { period: MetricsPeriod }) {
  const { t } = useTranslation()
  const { data, isLoading, error } = useProspectMetrics(period)
  if (isLoading) return <CardSkeleton count={2} />
  if (error || !data) return <ErrorMessage error={error} />
  if (data.overall.sent === 0) {
    return (
      <Card title={t('metrics.views.outreach')}>
        <Empty>{t('metrics.outreach.empty')}</Empty>
      </Card>
    )
  }
  const since = data.since && <span className="text-xs font-normal text-slate-500">{t('metrics.outreach.since', { date: formatDate(data.since) })}</span>
  return (
    <div className="space-y-4">
      <OutreachTable
        title={t('metrics.outreach.bySegment')}
        groupLabel={t('metrics.outreach.segment')}
        since={since}
        overall={data.overall}
        rows={data.by_segment.map((r) => ({ label: t(`prospects.segments.${r.key}`), row: r, key: r.key }))}
      />
      <OutreachTable
        title={t('metrics.outreach.byChannel')}
        groupLabel={t('metrics.outreach.channel')}
        since={since}
        overall={data.overall}
        rows={data.by_channel.map((r) => ({ label: t(`prospects.channels.${r.key}`), row: r, key: r.key }))}
      />
      <p className="text-xs text-slate-500">{t('metrics.outreach.definitions')}</p>
    </div>
  )
}

function OutreachTable({
  title,
  groupLabel,
  since,
  overall,
  rows,
}: {
  title: string
  groupLabel: string
  since: ReactNode
  overall: ProspectMetrics['overall']
  rows: { key: string; label: string; row: ProspectMetricsRow }[]
}) {
  const { t } = useTranslation()
  const percent = usePercent()
  const columns = ['sent', 'replied', 'call', 'converted'] as const
  const line = (label: string, row: ProspectMetricsRow, pinned = false, key?: string) => (
    <tr key={key ?? label} className={pinned ? 'bg-slate-50 font-medium' : undefined}>
      <th scope="row" className="px-3 py-1.5 text-left font-medium whitespace-nowrap text-slate-900">
        {label}
      </th>
      {columns.map((c) => (
        <td key={c} className="text-right tabular-nums">
          {row[c]}
        </td>
      ))}
      <td className="text-right tabular-nums">{percent(row.reply_rate)}</td>
    </tr>
  )
  return (
    <Card title={title} actions={since}>
      <div className="-mx-4 overflow-x-auto">
        <table className="table" aria-label={title}>
          <thead>
            <tr>
              <th scope="col">{groupLabel}</th>
              {columns.map((c) => (
                <th key={c} scope="col" className="text-right">
                  {t(`metrics.outreach.${c}`)}
                </th>
              ))}
              <th scope="col" className="text-right">
                {t('metrics.outreach.replyRate')}
              </th>
            </tr>
          </thead>
          <tbody>
            {line(t('metrics.outreach.overall'), overall, true)}
            {rows.map((r) => line(r.label, r.row, false, r.key))}
          </tbody>
        </table>
      </div>
    </Card>
  )
}
