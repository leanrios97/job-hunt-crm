import { useTranslation } from 'react-i18next'
import { DeltaChip } from '../../../shared/ui'
import { formatDate } from '../../../shared/lib'
import type { MetricsWindow, RateDelta } from '../model/types'
import { usePercent } from './format'

/** Headline rates of the whole period next to their change against the previous window of the same length. */
export function DeltaBlock({
  items,
  window,
}: {
  items: { key: string; label: string; rate: number | null; delta: RateDelta }[]
  window: MetricsWindow<unknown> | null
}) {
  const { t } = useTranslation()
  const percent = usePercent()
  return (
    <div className="mb-4">
      <ul aria-label={t('metrics.deltaLabel')} className="flex flex-wrap gap-x-6 gap-y-2">
        {items.map((i) => (
          <li key={i.key} className="flex items-baseline gap-2">
            <span className="text-xs text-slate-500">{i.label}</span>
            <span className="text-lg font-semibold text-slate-900 tabular-nums">{percent(i.rate)}</span>
            <DeltaChip points={i.delta.pct_points} />
          </li>
        ))}
      </ul>
      {window && (
        <p className="mt-1 text-xs text-slate-500">
          {t('metrics.deltaHint', { since: formatDate(window.since), until: formatDate(window.until) })}
        </p>
      )}
    </div>
  )
}
