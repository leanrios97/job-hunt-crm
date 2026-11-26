import { useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { formatDate, formatDayMonth } from '../../../shared/lib'
import { dismissCategoryLabel, formatShare, sourceStacks, weeklySeries, type DismissalInsights, type SeriesKey } from '../model/dismissals'
import { sourceLabel } from '../model/sources'
import { SOURCES, type SourceKey } from '../model/types'

// One sequential hue for magnitude (the usage chart's sky-600), and the first three validated
// categorical slots for identity (blue, orange, aqua: adjacent CVD ΔE >= 9.2 on white). Aqua is
// below 3:1 on white, so every chart has a legend with text and a table view. "Rest" is a neutral gray.
// Theme tokens (styles/tokens.css), so the charts follow light and dark mode.
const MAGNITUDE = 'var(--accent)'
const SERIES = ['var(--chart-1)', 'var(--chart-2)', 'var(--chart-3)'] as const
const REST = 'var(--line-strong)'
const SOURCE_COLORS: Record<SourceKey, string> = { getonboard: SERIES[0], linkedin: SERIES[1], linkedin_post: SERIES[2] }

/** A chart's frame: title, the plot (an image with a text alternative), a hover readout and a table. */
function ChartCard({ title, summary, legend, readout, table, children }: {
  title: string
  summary: string
  legend?: ReactNode
  readout: string
  table: ReactNode
  children: ReactNode
}) {
  const { t } = useTranslation()
  return (
    <section className="card p-4" aria-label={title}>
      <h2 className="text-sm font-semibold text-ink">{title}</h2>
      {legend}
      <div role="img" aria-label={`${title}. ${summary}`} className="mt-3">
        {children}
      </div>
      {/* Visual only: the image's name and the table carry the same numbers for assistive tech. */}
      <p aria-hidden="true" className="mt-2 h-4 text-xs text-ink-2 tabular-nums">
        {readout}
      </p>
      <details className="mt-2 text-sm">
        <summary className="cursor-pointer text-ink-2">{t('opportunities.dismissals.showTable')}</summary>
        <div className="overflow-x-auto">{table}</div>
      </details>
    </section>
  )
}

function Legend({ label, items }: { label: string; items: { key: string; label: string; color: string }[] }) {
  return (
    <ul aria-label={label} className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-2">
      {items.map((item) => (
        <li key={item.key} className="flex items-center gap-1.5">
          <span aria-hidden="true" className="inline-block size-2.5 rounded-sm" style={{ backgroundColor: item.color }} />
          {item.label}
        </li>
      ))}
    </ul>
  )
}

interface RankedRow {
  key: string
  label: string
  count: number
  share: number
}

/** Ranked rows as horizontal bars in the one magnitude hue, longest first, each with its count. */
function RankedBars({ title, nameHeader, rows, note, lng }: { title: string; nameHeader: string; rows: RankedRow[]; note?: ReactNode; lng?: string }) {
  const { t } = useTranslation()
  const [active, setActive] = useState<number | null>(null)
  const max = Math.max(...rows.map((r) => r.count), 1)
  const shown = active === null ? null : rows[active]
  return (
    <ChartCard
      title={title}
      summary={rows.map((r) => `${r.label}: ${r.count}`).join(', ')}
      legend={note}
      readout={shown ? `${shown.label}: ${shown.count} · ${formatShare(shown.share, lng)}` : ''}
      table={
        <table className="table mt-2">
          <caption className="sr-only">{title}</caption>
          <thead>
            <tr>
              <th scope="col">{nameHeader}</th>
              <th scope="col" className="text-right">{t('opportunities.dismissals.count')}</th>
              <th scope="col" className="text-right">{t('opportunities.dismissals.share')}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.key}>
                <td>{r.label}</td>
                <td className="text-right tabular-nums">{r.count}</td>
                <td className="text-right tabular-nums">{formatShare(r.share, lng)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      }
    >
      <ul aria-hidden="true" className="space-y-1.5" onPointerLeave={() => setActive(null)}>
        {rows.map((r, index) => (
          <li key={r.key} className="grid grid-cols-[7.5rem_1fr] items-center gap-2 text-xs sm:grid-cols-[9rem_1fr]" onPointerEnter={() => setActive(index)}>
            <span className="truncate text-ink-2">{r.label}</span>
            <span className="flex items-center gap-2">
              <span
                className="h-3.5 rounded-r"
                style={{ width: `${Math.max((r.count / max) * 85, 1)}%`, backgroundColor: MAGNITUDE, opacity: active === null || active === index ? 1 : 0.55 }}
              />
              <span className="text-ink-2 tabular-nums">{r.count}</span>
            </span>
          </li>
        ))}
      </ul>
    </ChartCard>
  )
}

/** Dismissals per category as horizontal bars, longest first, each with its count. */
export function CategoryBars({ data, lng }: { data: DismissalInsights; lng?: string }) {
  const { t } = useTranslation()
  const rows = data.by_category.map((c) => ({ key: c.category, label: dismissCategoryLabel(c.category, lng), count: c.count, share: c.share }))
  return <RankedBars title={t('opportunities.dismissals.byCategory')} nameHeader={t('opportunities.dismissals.category')} rows={rows} lng={lng} />
}

/** Which preference filters failed, most frequent first. A row counts in each of its filters, so the
 * bars can add up to more than the dismissals: the note says so. Nothing when no filter failed. */
export function FilterUsageBars({ data, lng }: { data: DismissalInsights; lng?: string }) {
  const { t } = useTranslation()
  const failed = data.by_filter ?? []
  if (failed.length === 0) return null
  // A filter's name is also its dismiss category, so the chart uses the same labels as the others.
  const rows = failed.map((f) => ({ key: f.filter, label: dismissCategoryLabel(f.filter, lng), count: f.count, share: f.share }))
  return (
    <RankedBars
      title={t('opportunities.dismissals.byFilter')}
      nameHeader={t('opportunities.dismissals.filter')}
      rows={rows}
      lng={lng}
      note={<p className="mt-0.5 text-xs text-ink-3">{t('opportunities.dismissals.byFilterNote', { count: data.filtered_total ?? 0 })}</p>}
    />
  )
}

/** Each category as one bar split by source (canonical source order, 2px gaps between segments). */
export function CategorySourceBars({ data, lng }: { data: DismissalInsights; lng?: string }) {
  const { t } = useTranslation()
  const [active, setActive] = useState<string | null>(null)
  const title = t('opportunities.dismissals.byCategorySource')
  const ranked = data.by_category.map((c) => c.category)
  const rows = sourceStacks(data.by_category_source, ranked)
  const max = Math.max(...rows.map((r) => r.total), 1)
  const label = (category: string) => dismissCategoryLabel(category, lng)
  const describe = (row: (typeof rows)[number]) =>
    `${label(row.category)}: ${row.segments.map((s) => `${sourceLabel(s.source, lng)} ${s.count}`).join(', ')}`
  return (
    <ChartCard
      title={title}
      summary={rows.map(describe).join('; ')}
      legend={<Legend label={t('opportunities.dismissals.sources')} items={SOURCES.map((s) => ({ key: s, label: sourceLabel(s, lng), color: SOURCE_COLORS[s] }))} />}
      readout={active ?? ''}
      table={
        <table className="table mt-2">
          <caption className="sr-only">{title}</caption>
          <thead>
            <tr>
              <th scope="col">{t('opportunities.dismissals.category')}</th>
              {SOURCES.map((s) => (
                <th key={s} scope="col" className="text-right">{sourceLabel(s, lng)}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.category}>
                <td>{label(row.category)}</td>
                {SOURCES.map((s) => (
                  <td key={s} className="text-right tabular-nums">{row.segments.find((x) => x.source === s)?.count ?? 0}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      }
    >
      <ul aria-hidden="true" className="space-y-1.5" onPointerLeave={() => setActive(null)}>
        {rows.map((row) => (
          <li key={row.category} className="grid grid-cols-[7.5rem_1fr] items-center gap-2 text-xs sm:grid-cols-[9rem_1fr]">
            <span className="truncate text-ink-2">{label(row.category)}</span>
            <span className="flex items-center gap-2">
              <span className="flex h-3.5 gap-[2px]" style={{ width: `${(row.total / max) * 85}%` }}>
                {row.segments.map((s, index) => (
                  <span
                    key={s.source}
                    className={index === row.segments.length - 1 ? 'rounded-r' : ''}
                    style={{ flexGrow: s.count, flexBasis: 0, minWidth: 2, backgroundColor: SOURCE_COLORS[s.source] }}
                    onPointerEnter={() => setActive(`${label(row.category)} · ${sourceLabel(s.source, lng)}: ${s.count}`)}
                  />
                ))}
              </span>
              <span className="text-ink-2 tabular-nums">{row.total}</span>
            </span>
          </li>
        ))}
      </ul>
    </ChartCard>
  )
}

/** Dismissals per week as stacked columns: the top three categories, the rest folded into one gray series. */
export function WeeklyColumns({ data, lng }: { data: DismissalInsights; lng?: string }) {
  const { t } = useTranslation()
  const [active, setActive] = useState<number | null>(null)
  const title = t('opportunities.dismissals.weekly')
  const { keys, weeks } = weeklySeries(data.weekly, data.by_category.map((c) => c.category))
  const color = (key: SeriesKey, index: number) => (key === 'rest' ? REST : SERIES[index])
  const name = (key: SeriesKey) => (key === 'rest' ? t('opportunities.dismissals.rest') : dismissCategoryLabel(key, lng))
  const max = Math.max(...weeks.map((w) => w.total), 1)
  const peak = weeks.reduce<(typeof weeks)[number] | null>((top, w) => (top && top.total >= w.total ? top : w), null)
  const shown = active === null ? null : weeks[active]
  const labelEvery = Math.max(Math.ceil(weeks.length / 8), 1)
  return (
    <ChartCard
      title={title}
      summary={
        peak
          ? t('opportunities.dismissals.weeklySummary', {
              weeks: weeks.length,
              from: formatDate(weeks[0].week_start),
              to: formatDate(weeks[weeks.length - 1].week_start),
              max: peak.total,
              week: formatDate(peak.week_start),
            })
          : ''
      }
      legend={<Legend label={t('opportunities.dismissals.series')} items={keys.map((key, i) => ({ key, label: name(key), color: color(key, i) }))} />}
      readout={
        shown
          ? `${t('opportunities.dismissals.weekOf', { date: formatDate(shown.week_start) })}: ${shown.total} · ${keys.map((k) => `${name(k)} ${shown.values[k]}`).join(', ')}`
          : ''
      }
      table={
        <table className="table mt-2">
          <caption className="sr-only">{title}</caption>
          <thead>
            <tr>
              <th scope="col">{t('opportunities.dismissals.week')}</th>
              <th scope="col" className="text-right">{t('opportunities.dismissals.count')}</th>
              {keys.map((k) => (
                <th key={k} scope="col" className="text-right">{name(k)}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {weeks.map((w) => (
              <tr key={w.week_start}>
                <td>{formatDate(w.week_start)}</td>
                <td className="text-right tabular-nums">{w.total}</td>
                {keys.map((k) => (
                  <td key={k} className="text-right tabular-nums">{w.values[k]}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      }
    >
      <div aria-hidden="true">
        <div className="flex h-40 items-end gap-1 border-b border-line-strong" onPointerLeave={() => setActive(null)}>
          {weeks.map((w, index) => (
            <div key={w.week_start} className="flex h-full min-w-0 flex-1 flex-col justify-end" onPointerEnter={() => setActive(index)}>
              <div className="flex flex-col-reverse gap-[2px] overflow-hidden rounded-t" style={{ height: `${(w.total / max) * 100}%` }}>
                {keys.map((k, i) =>
                  w.values[k] > 0 ? (
                    <div key={k} style={{ flexGrow: w.values[k], flexBasis: 0, minHeight: 2, backgroundColor: color(k, i), opacity: active === null || active === index ? 1 : 0.55 }} />
                  ) : null,
                )}
              </div>
            </div>
          ))}
        </div>
        <div className="mt-1 flex gap-1 text-xs text-ink-3">
          {weeks.map((w, index) => (
            <span key={w.week_start} className="min-w-0 flex-1 truncate text-center">
              {index % labelEvery === 0 ? formatDayMonth(w.week_start) : ''}
            </span>
          ))}
        </div>
      </div>
    </ChartCard>
  )
}
