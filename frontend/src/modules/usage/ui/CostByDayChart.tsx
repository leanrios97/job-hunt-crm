import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { formatDate, formatDayMonth } from '../../../shared/lib'
import { niceMax } from '../model/chart'
import { formatTokens, formatUsd } from '../model/format'
import type { UsageSummary } from '../model/types'

type Day = UsageSummary['by_day'][number]

/** Above this many days the 2px gap between bars would leave no bar to see. */
const MAX_DAYS_WITH_GAP = 62

/**
 * Cost per local day as bars on a zero baseline (one series, so no legend: the card title
 * names it). Hovering or focusing a day shows its numbers; the same data is available as
 * a table below the chart.
 */
export function CostByDayChart({ days, locale }: { days: Day[]; locale: string }) {
  const { t } = useTranslation()
  const [active, setActive] = useState<number | null>(null)
  const max = niceMax(Math.max(...days.map((d) => d.cost_usd), 0))
  const gap = days.length <= MAX_DAYS_WITH_GAP
  const labelled = new Set([0, Math.floor((days.length - 1) / 2), days.length - 1])
  const shown = active === null ? null : days[active]
  // Kept inside the chart so the tooltip of the first and last days is not cut off.
  const tooltipLeft = active === null ? 0 : Math.min(Math.max(((active + 0.5) / days.length) * 100, 12), 88)

  return (
    <figure>
      <div className="flex gap-2">
        {/* Recessive y axis: the top of the scale and the zero baseline only. */}
        <div aria-hidden="true" className="flex h-40 flex-col justify-between text-right text-[11px] text-slate-500 tabular-nums">
          <span>{formatUsd(max, locale)}</span>
          <span>{formatUsd(max / 2, locale)}</span>
          <span>{formatUsd(0, locale)}</span>
        </div>
        <div className="relative min-w-0 flex-1">
          <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 h-40">
            <div className="absolute inset-x-0 top-0 border-t border-slate-100" />
            <div className="absolute inset-x-0 top-1/2 border-t border-slate-100" />
          </div>
          <ul
            aria-label={t('usage.chart.label')}
            className={`relative flex h-40 items-end border-b border-slate-300 ${gap ? 'gap-0.5' : ''}`}
            onMouseLeave={() => setActive(null)}
          >
            {days.map((day, index) => {
              const height = day.cost_usd > 0 ? Math.max((day.cost_usd / max) * 100, 1.5) : 0
              const description = `${formatDate(day.date)}: ${formatUsd(day.cost_usd, locale)}`
              return (
                <li
                  key={day.date}
                  // The whole column is the hit target, not only the (maybe tiny) bar.
                  className="flex h-full min-w-0 flex-1 cursor-default items-end outline-none focus-visible:bg-sky-50"
                  tabIndex={index === (active ?? days.length - 1) ? 0 : -1}
                  aria-label={description}
                  onMouseEnter={() => setActive(index)}
                  onFocus={() => setActive(index)}
                  onBlur={() => setActive(null)}
                  onKeyDown={(e) => {
                    const next = e.key === 'ArrowRight' ? index + 1 : e.key === 'ArrowLeft' ? index - 1 : null
                    if (next === null || next < 0 || next >= days.length) return
                    e.preventDefault()
                    ;(e.currentTarget.parentElement?.children[next] as HTMLElement | undefined)?.focus()
                  }}
                >
                  <span
                    data-testid="cost-bar"
                    className={`block w-full rounded-t-[4px] ${active === index ? 'bg-sky-800' : 'bg-sky-600'}`}
                    style={{ height: `${height}%` }}
                  />
                </li>
              )
            })}
          </ul>
          <div aria-hidden="true" className="relative mt-1 h-4 text-[11px] text-slate-500">
            {days.map((day, index) =>
              labelled.has(index) ? (
                <span
                  key={day.date}
                  className="absolute -translate-x-1/2 whitespace-nowrap first:translate-x-0 last:-translate-x-full"
                  style={{ left: `${((index + 0.5) / days.length) * 100}%` }}
                >
                  {formatDayMonth(day.date)}
                </span>
              ) : null,
            )}
          </div>
          {shown && (
            <div
              data-testid="chart-tooltip"
              // Visual only: each focused day already carries the same text as its label.
              aria-hidden="true"
              className="pointer-events-none absolute -top-2 z-10 -translate-x-1/2 -translate-y-full rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs whitespace-nowrap text-slate-700 shadow-md"
              style={{ left: `${tooltipLeft}%` }}
            >
              <p className="font-medium text-slate-900">{formatDate(shown.date)}</p>
              <p className="tabular-nums">{formatUsd(shown.cost_usd, locale)}</p>
              <p className="text-slate-500">
                {t('usage.kpi.calls', { count: shown.calls })} · {formatTokens(shown.output_tokens, locale)} {t('usage.chart.outputTokens')}
              </p>
            </div>
          )}
        </div>
      </div>
      <details className="mt-3 text-sm">
        <summary className="cursor-pointer text-slate-600">{t('usage.chart.showTable')}</summary>
        <table className="table mt-2">
          <thead>
            <tr>
              <th scope="col">{t('common.date')}</th>
              <th scope="col" className="text-right">{t('usage.table.calls')}</th>
              <th scope="col" className="text-right">{t('usage.table.cost')}</th>
            </tr>
          </thead>
          <tbody>
            {days.map((day) => (
              <tr key={day.date}>
                <td>{formatDate(day.date)}</td>
                <td className="text-right tabular-nums">{day.calls}</td>
                <td className="text-right tabular-nums">{formatUsd(day.cost_usd, locale)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </figure>
  )
}
