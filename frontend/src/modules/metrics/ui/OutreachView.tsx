import { useId, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Card, CardSkeleton, Empty, ErrorMessage } from '../../../shared/ui'
import { formatDate } from '../../../shared/lib'
import { useProspectMetrics } from '../hooks'
import type { FollowUpStats, MetricsPeriod, ProspectMetrics, ProspectMetricsRow } from '../model/types'
import { DeltaBlock } from './DeltaBlock'
import { usePercent } from './format'

/** Outreach results: one table per segment and one per channel, the overall row pinned. */
export function OutreachView({ period }: { period: MetricsPeriod }) {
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
      {data.deltas && (
        <Card title={t('metrics.outreach.headline')}>
          <DeltaBlock
            window={data.previous}
            items={[
              { key: 'reply', label: t('metrics.outreach.replyRate'), rate: data.overall.reply_rate, delta: data.deltas.reply_rate },
              { key: 'call', label: t('metrics.outreach.callRate'), rate: data.overall.call_rate, delta: data.deltas.call_rate },
              { key: 'converted', label: t('metrics.outreach.convertedRate'), rate: data.overall.converted_rate, delta: data.deltas.converted_rate },
            ]}
          />
        </Card>
      )}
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
  const hintId = useId()
  const counts = ['sent', 'replied', 'call', 'converted'] as const
  const rateColumns = ['replyRate', 'callRate', 'convertedRate', 'followUp1', 'followUp2'] as const
  const followUp = (stats: FollowUpStats) => (stats.sent === 0 ? '—' : `${stats.replied} / ${stats.sent} · ${percent(stats.rate)}`)
  // Rows with nothing sent have no rate to distrust, so only the ones with data get the badge.
  const flagged = (row: ProspectMetricsRow) => row.sent > 0 && row.small_sample
  const hasSmallSample = flagged(overall) || rows.some((r) => flagged(r.row))
  const line = (label: string, row: ProspectMetricsRow, pinned = false, key?: string) => (
    <tr key={key ?? label} data-small-sample={flagged(row)} className={pinned ? 'bg-slate-50 font-medium' : undefined}>
      <th scope="row" className="px-3 py-1.5 text-left font-medium whitespace-nowrap text-slate-900">
        {label}
        {flagged(row) && (
          <span
            className="ml-2 rounded bg-amber-50 px-1.5 py-0.5 text-[11px] font-medium text-amber-800 ring-1 ring-amber-200"
            title={t('metrics.outreach.smallSampleHint')}
            aria-describedby={hintId}
          >
            {t('metrics.smallSample')}
          </span>
        )}
      </th>
      {counts.map((c) => (
        <td key={c} className="text-right tabular-nums">
          {row[c]}
        </td>
      ))}
      <td className="text-right tabular-nums">{percent(row.reply_rate)}</td>
      <td className="text-right tabular-nums">{percent(row.call_rate)}</td>
      <td className="text-right tabular-nums">{percent(row.converted_rate)}</td>
      <td className="text-right whitespace-nowrap tabular-nums">{followUp(row.follow_up_1)}</td>
      <td className="text-right whitespace-nowrap tabular-nums">{followUp(row.follow_up_2)}</td>
    </tr>
  )
  return (
    <Card title={title} actions={since}>
      <div className="-mx-4 overflow-x-auto">
        <table className="table" aria-label={title}>
          <thead>
            <tr>
              <th scope="col">{groupLabel}</th>
              {counts.map((c) => (
                <th key={c} scope="col" className="text-right">
                  {t(`metrics.outreach.${c}`)}
                </th>
              ))}
              {rateColumns.map((c) => (
                <th key={c} scope="col" className="text-right">
                  {t(`metrics.outreach.${c}`)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {line(t('metrics.outreach.overall'), overall, true)}
            {rows.map((r) => line(r.label, r.row, false, r.key))}
          </tbody>
        </table>
      </div>
      {hasSmallSample && (
        <p id={hintId} className="mt-3 text-xs text-slate-500">
          {t('metrics.outreach.smallSampleHint')}
        </p>
      )}
    </Card>
  )
}
