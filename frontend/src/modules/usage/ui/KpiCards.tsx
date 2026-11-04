import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { formatShare, formatTokens, formatUsd } from '../model/format'
import type { UsageBucket } from '../model/types'

function Kpi({ label, value, detail }: { label: string; value: ReactNode; detail?: ReactNode }) {
  return (
    <div className="card p-4">
      <dt className="text-xs font-medium text-slate-500">{label}</dt>
      <dd className="mt-1 text-2xl font-semibold text-slate-900 tabular-nums">{value}</dd>
      {detail && <dd className="mt-0.5 text-xs text-slate-500">{detail}</dd>}
    </div>
  )
}

/** The period's headline numbers: cost, tokens in and out, cache hit share. */
export function KpiCards({ totals, locale }: { totals: UsageBucket; locale: string }) {
  const { t } = useTranslation()
  const tokens = (n: number) => formatTokens(n, locale)
  return (
    <dl className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      <Kpi
        label={t('usage.kpi.cost')}
        value={formatUsd(totals.cost_usd, locale)}
        detail={t('usage.kpi.calls', { count: totals.calls })}
      />
      <Kpi
        label={t('usage.kpi.input')}
        value={tokens(totals.input_tokens)}
        detail={t('usage.kpi.cached', {
          written: tokens(totals.cache_creation_input_tokens),
          read: tokens(totals.cache_read_input_tokens),
        })}
      />
      <Kpi label={t('usage.kpi.output')} value={tokens(totals.output_tokens)} />
      <Kpi
        label={t('usage.kpi.cacheHit')}
        value={formatShare(totals.cache_hit_share, locale)}
        detail={t('usage.kpi.cacheHitHelp')}
      />
    </dl>
  )
}
