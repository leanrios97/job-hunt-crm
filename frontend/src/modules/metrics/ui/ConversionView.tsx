import { useId } from 'react'
import { useTranslation } from 'react-i18next'
import { Card, CardSkeleton, Empty, ErrorMessage } from '../../../shared/ui'
import { formatDate } from '../../../shared/lib'
import { choiceLabel } from '../../catalogs'
import { useConversionMetrics } from '../hooks'
import type { ConversionGroup, ConversionMetrics, ConversionRow, MetricsGroupBy, MetricsPeriod } from '../model/types'
import { DeltaBlock } from './DeltaBlock'
import { useDays, usePercent } from './format'

export function ConversionView({ period, groupBy, minAgeDays }: { period: MetricsPeriod; groupBy: MetricsGroupBy; minAgeDays: number }) {
  const { t } = useTranslation()
  const { data, isLoading, error } = useConversionMetrics(period, groupBy, minAgeDays)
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
          {data.min_age_days > 0 && (
            <p className="mb-3 rounded-md bg-slate-50 px-3 py-2 text-xs text-slate-600">
              {t('metrics.maturedNote', { matured: data.matured_total, population: data.population_total, days: data.min_age_days })}
            </p>
          )}
          {data.deltas && (
            <DeltaBlock
              window={data.previous}
              items={[
                { key: 'responded', label: t('metrics.responded'), rate: data.overall.rates.responded, delta: data.deltas.responded },
                { key: 'offers', label: t('metrics.offers'), rate: data.overall.rates.offers, delta: data.deltas.offers },
                { key: 'hired', label: t('metrics.hired'), rate: data.overall.rates.hired, delta: data.deltas.hired },
              ]}
            />
          )}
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

function ConversionTable({ data }: { data: ConversionMetrics }) {
  const { t } = useTranslation()
  const hintId = useId()
  const stageChoices = data.stages.map((s) => ({ value: s.key, label: s.label }))
  // Stable sort: the backend's tie order (by label) survives.
  const groups = [...data.groups].sort((a, b) => b.total - a.total)
  const hasSmallSample = data.overall.small_sample || groups.some((g) => g.small_sample)

  function groupLabel(group: ConversionGroup): string {
    switch (data.group_by) {
      case 'cv_variant':
        return group.label || t('metrics.noCvVariant')
      case 'company':
        return group.label ?? ''
      case 'work_mode':
      case 'seniority': {
        // A null key is the bucket of applications that never set the field.
        if (group.key === null) return t('metrics.unspecified')
        const key = String(group.key)
        return choiceLabel(data.group_by, key, [{ value: key, label: group.label ?? '' }])
      }
      default: {
        const key = String(group.key)
        return choiceLabel('source', key, [{ value: key, label: group.label ?? '' }])
      }
    }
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
              <th scope="col">{t('metrics.hired')}</th>
              <th scope="col">{t('metrics.offerToHired')}</th>
              <th scope="col">{t('metrics.timeToResponse')}</th>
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
        {hasSmallSample && <p id={hintId}>{t('metrics.smallSampleHint')}</p>}
        <p>{t('metrics.definitions')}</p>
      </div>
    </>
  )
}

function Row({ label, row, hintId, pinned = false }: { label: string; row: ConversionRow; hintId: string; pinned?: boolean }) {
  const { t } = useTranslation()
  const percent = usePercent()
  const days = useDays()
  const small = row.small_sample
  const ttr = row.time_to_response
  const muted = small ? 'text-slate-400' : 'text-slate-700'
  return (
    <tr data-small-sample={small} className={pinned ? 'bg-slate-50 font-medium' : undefined}>
      <th scope="row" className="px-3 py-1.5 text-left align-top font-medium whitespace-nowrap text-slate-900">
        {label}
        {small && (
          <span
            className="ml-2 rounded bg-amber-50 px-1.5 py-0.5 text-[11px] font-medium text-amber-800 ring-1 ring-amber-200"
            title={t('metrics.smallSampleHint')}
            aria-describedby={hintId}
          >
            {t('metrics.smallSample')}
          </span>
        )}
      </th>
      <td className="text-right font-semibold tabular-nums">{row.total}</td>
      <LevelCell count={row.responded} rate={row.rates.responded} muted={small} />
      {row.funnel.map((level, i) => (
        // The first level is compared with the total, which is already the main figure.
        <LevelCell key={level.key} count={level.count} rate={level.rate} stepRate={i === 0 ? null : level.step_rate} muted={small} />
      ))}
      <LevelCell count={row.offers} rate={row.rates.offers} muted={small} />
      <LevelCell count={row.hired} rate={row.rates.hired} muted={small} />
      <td data-cell="offer-to-hired" className={`text-xs tabular-nums ${muted}`}>
        {percent(row.offer_to_hired_rate)}
      </td>
      <td data-cell="time-to-response" className={`text-xs whitespace-nowrap tabular-nums ${muted}`}>
        {ttr.sample_size === 0 || ttr.median_days === null
          ? '—'
          : t('metrics.timeToResponseValue', { days: days(ttr.median_days), count: ttr.sample_size })}
      </td>
    </tr>
  )
}

/** Count and share as text; the bar under it only repeats the share visually. */
function LevelCell({ count, rate, stepRate = null, muted }: { count: number; rate: number | null; stepRate?: number | null; muted: boolean }) {
  const { t } = useTranslation()
  const percent = usePercent()
  return (
    <td className="min-w-24">
      <span className={`block text-xs whitespace-nowrap tabular-nums ${muted ? 'text-slate-400' : 'text-slate-700'}`}>
        {`${count} · ${percent(rate)}`}
      </span>
      {stepRate !== null && (
        <span className="block text-[11px] whitespace-nowrap text-slate-500 tabular-nums">{t('metrics.ofPreviousStep', { rate: percent(stepRate) })}</span>
      )}
      <span aria-hidden="true" className="mt-1 block h-1.5 w-full rounded-full bg-slate-100">
        <span
          className={`block h-full rounded-full ${muted ? 'bg-sky-300' : 'bg-sky-600'}`}
          style={{ width: `${Math.round((rate ?? 0) * 100)}%` }}
        />
      </span>
    </td>
  )
}
