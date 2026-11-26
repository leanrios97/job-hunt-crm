import { useId, useState, type KeyboardEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { formatDate, formatDayMonth } from '../../../shared/lib'
import { linePath, linePoints, niceMax, xTickIndices } from '../model/chart'
import { formatAxisUsd, formatTokens, formatUsd } from '../model/format'
import type { UsageSummary } from '../model/types'

type Day = UsageSummary['by_day'][number]

/** Above this many days the markers would touch each other; only the active one is drawn. */
const MAX_DAYS_WITH_MARKERS = 62

// The validated series hue (sky-600, 4.1:1 on white) and recessive slate hairlines.
// Theme tokens (styles/tokens.css), so the chart follows light and dark mode.
const SERIES = 'var(--accent)'
const GRID = 'var(--line)'
const BASELINE = 'var(--line-strong)'
const SURFACE = 'var(--surface)'

/**
 * Cost per local day as a line with a light area wash on a zero baseline (one series, so no
 * legend: the card title names it). Every day has a marker, so a one-day range still shows a
 * point. Hovering a day, or focusing the plot and moving with the arrow keys, shows its
 * numbers; the same data is available as a table below the chart. Nothing animates.
 */
export function CostByDayChart({ days, locale }: { days: Day[]; locale: string }) {
  const { t } = useTranslation()
  const id = useId()
  const [active, setActive] = useState<number | null>(null)
  const max = niceMax(Math.max(...days.map((d) => d.cost_usd), 0))
  const points = linePoints(
    days.map((d) => d.cost_usd),
    max,
  )
  const path = linePath(points)
  const first = points[0]
  const last = points.at(-1)
  const area = first && last && points.length > 1 ? `${path}L${last.x} 100L${first.x} 100Z` : null
  const ticks = xTickIndices(days.length)
  const showMarkers = days.length <= MAX_DAYS_WITH_MARKERS
  const shown = active === null ? null : days[active]
  const describe = (day: Day) => `${formatDate(day.date)}: ${formatUsd(day.cost_usd, locale)}`
  const peak = days.reduce<Day | null>((top, day) => (top && top.cost_usd >= day.cost_usd ? top : day), null)
  // Kept inside the chart so the tooltip of the first and last days is not cut off.
  const tooltipLeft = active === null ? 0 : Math.min(Math.max(points[active].x, 12), 88)

  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    const current = active ?? days.length - 1
    const next =
      e.key === 'ArrowRight' ? current + 1
      : e.key === 'ArrowLeft' ? current - 1
      : e.key === 'Home' ? 0
      : e.key === 'End' ? days.length - 1
      : null
    if (next === null) return
    e.preventDefault()
    setActive(Math.min(Math.max(next, 0), days.length - 1))
  }

  return (
    <figure>
      <div className="flex gap-2">
        {/* Recessive y axis: the top of the scale, its middle and the zero baseline. */}
        <div aria-hidden="true" className="flex h-40 flex-col justify-between text-right text-xs text-ink-3 tabular-nums">
          <span className="-translate-y-1/2">{formatAxisUsd(max, locale)}</span>
          <span>{formatAxisUsd(max / 2, locale)}</span>
          <span className="translate-y-1/2">{formatAxisUsd(0, locale)}</span>
        </div>
        <div className="relative min-w-0 flex-1">
          <div
            role="group"
            aria-label={t('usage.chart.title')}
            aria-describedby={`${id}-hint`}
            tabIndex={days.length > 0 ? 0 : -1}
            className="relative h-40 rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-accent/45"
            onFocus={() => setActive((current) => current ?? days.length - 1)}
            onBlur={() => setActive(null)}
            onKeyDown={onKeyDown}
            onPointerLeave={(e) => {
              if (document.activeElement !== e.currentTarget) setActive(null)
            }}
          >
            <svg role="img" aria-labelledby={`${id}-title`} aria-describedby={`${id}-desc`} width="100%" height="100%" className="block overflow-visible">
              <title id={`${id}-title`}>{t('usage.chart.title')}</title>
              <desc id={`${id}-desc`}>
                {first && peak
                  ? t('usage.chart.description', {
                      from: formatDate(days[0].date),
                      to: formatDate(days[days.length - 1].date),
                      max: formatUsd(peak.cost_usd, locale),
                      date: formatDate(peak.date),
                    })
                  : ''}
              </desc>
              <line x1="0" x2="100%" y1="0" y2="0" stroke={GRID} strokeWidth="1" />
              <line x1="0" x2="100%" y1="50%" y2="50%" stroke={GRID} strokeWidth="1" />
              <line x1="0" x2="100%" y1="100%" y2="100%" stroke={BASELINE} strokeWidth="1" />
              {/* The line lives on a stretched 0-100 grid; non-scaling strokes keep it 2px. */}
              <svg viewBox="0 0 100 100" preserveAspectRatio="none" width="100%" height="100%" overflow="visible">
                {area && <path d={area} fill={SERIES} fillOpacity="0.1" stroke="none" />}
                <path
                  data-testid="cost-line"
                  d={path}
                  fill="none"
                  stroke={SERIES}
                  strokeWidth="2"
                  strokeLinejoin="round"
                  strokeLinecap="round"
                  vectorEffect="non-scaling-stroke"
                />
              </svg>
              {active !== null && (
                <line x1={`${points[active].x}%`} x2={`${points[active].x}%`} y1="0" y2="100%" stroke={BASELINE} strokeWidth="1" />
              )}
              {/* Markers use percentages of the real box, so they stay round at any width. */}
              {points.map((p, index) =>
                showMarkers || index === active ? (
                  <circle
                    key={days[index].date}
                    data-testid="cost-point"
                    cx={`${Math.round(p.x * 100) / 100}%`}
                    cy={`${Math.round(p.y * 100) / 100}%`}
                    r={index === active ? 6 : 5}
                    fill={SERIES}
                    stroke={SURFACE}
                    strokeWidth="2"
                  />
                ) : null,
              )}
              {/* The whole slot of a day is its hit target, not only the 8px marker. */}
              {days.map((day, index) => (
                <rect
                  key={day.date}
                  data-testid="chart-hit-area"
                  x={`${(index / days.length) * 100}%`}
                  width={`${100 / days.length}%`}
                  y="0"
                  height="100%"
                  fill="transparent"
                  onPointerEnter={() => setActive(index)}
                />
              ))}
            </svg>
          </div>
          <p id={`${id}-hint`} className="sr-only">
            {t('usage.chart.keyboardHint')}
          </p>
          <p role="status" className="sr-only">
            {shown ? describe(shown) : ''}
          </p>
          <div aria-hidden="true" className="relative mt-1 h-4 text-xs text-ink-3">
            {ticks.map((index) => (
              <span
                key={days[index].date}
                className="absolute -translate-x-1/2 whitespace-nowrap first:translate-x-0 last:-translate-x-full"
                style={{ left: `${points[index].x}%` }}
              >
                {formatDayMonth(days[index].date)}
              </span>
            ))}
          </div>
          {shown && (
            <div
              data-testid="chart-tooltip"
              // Visual only: the status line above announces the same day to screen readers.
              aria-hidden="true"
              className="pointer-events-none absolute -top-2 z-10 -translate-x-1/2 -translate-y-full rounded-md border border-line bg-surface px-2.5 py-1.5 text-xs whitespace-nowrap text-ink-2 shadow-md"
              style={{ left: `${tooltipLeft}%` }}
            >
              <p className="font-medium text-ink">{formatDate(shown.date)}</p>
              <p className="tabular-nums">{formatUsd(shown.cost_usd, locale)}</p>
              <p className="text-ink-3">
                {t('usage.kpi.calls', { count: shown.calls })} · {formatTokens(shown.output_tokens, locale)} {t('usage.chart.outputTokens')}
              </p>
            </div>
          )}
        </div>
      </div>
      <details className="mt-3 text-sm">
        <summary className="cursor-pointer text-ink-2">{t('usage.chart.showTable')}</summary>
        <div className="overflow-x-auto">
          <table className="table mt-2">
            <caption className="sr-only">{t('usage.chart.title')}</caption>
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
        </div>
      </details>
    </figure>
  )
}
