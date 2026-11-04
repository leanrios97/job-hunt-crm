import { useTranslation } from 'react-i18next'
import { useSearchParams } from 'react-router'
import { localeFor } from '../../../shared/i18n'
import { Card, Empty, ErrorMessage, PageHeader, Skeleton, SkeletonRegion } from '../../../shared/ui'
import { useUsageSummary } from '../hooks'
import { DEFAULT_PERIOD, isPeriod, summaryParams, type PeriodSelection } from '../model/period'
import type { UsageSummary } from '../model/types'
import { CostByDayChart } from './CostByDayChart'
import { KpiCards } from './KpiCards'
import { PeriodSelector } from './PeriodSelector'
import { PricesSection } from './PricesSection'
import { ModelTable, TopConversations } from './UsageTables'

/** Usage: what the assistant spent on the Claude API in a period, and the price table. */
export function UsagePage() {
  const { t, i18n } = useTranslation()
  const locale = localeFor(i18n.language)
  // The period lives in the URL (?period=&from=&to=), so a report can be linked and reloaded.
  const [params, setParams] = useSearchParams()
  const requested = params.get('period')
  const selection: PeriodSelection = {
    period: isPeriod(requested) ? requested : DEFAULT_PERIOD,
    from: params.get('from') ?? '',
    to: params.get('to') ?? '',
  }
  const summary = useUsageSummary(summaryParams(selection))

  function change(next: Partial<PeriodSelection>) {
    setParams(
      (current) => {
        const merged = { ...selection, ...next }
        const out = new URLSearchParams(current)
        out.set('period', merged.period)
        for (const key of ['from', 'to'] as const) {
          if (merged.period === 'custom' && merged[key]) out.set(key, merged[key])
          else out.delete(key)
        }
        return out
      },
      { replace: true },
    )
  }

  return (
    <>
      <PageHeader title={t('usage.title')} />
      <PeriodSelector value={selection} onChange={change} />
      <section aria-label={t('usage.reportLabel')} className="mb-6">
        {summary.error ? (
          <ErrorMessage error={summary.error} />
        ) : summary.data ? (
          <Report data={summary.data} locale={locale} />
        ) : summary.isLoading ? (
          <ReportSkeleton />
        ) : (
          <Empty>{t('usage.pickRange')}</Empty>
        )}
      </section>
      <PricesSection locale={locale} />
    </>
  )
}

function Report({ data, locale }: { data: UsageSummary; locale: string }) {
  const { t } = useTranslation()
  if (data.totals.calls === 0) return <Empty>{t('usage.empty')}</Empty>
  return (
    <>
      {data.unpriced_models.length > 0 && (
        <p role="status" className="mb-4 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          {t('usage.unpriced', { models: data.unpriced_models.join(', ') })}
        </p>
      )}
      <KpiCards totals={data.totals} locale={locale} />
      <Card title={t('usage.chart.title')} className="mb-4">
        <CostByDayChart days={data.by_day} locale={locale} />
      </Card>
      <div className="grid gap-4 xl:grid-cols-2">
        <Card title={t('usage.byModel')}>
          <ModelTable rows={data.by_model} locale={locale} />
        </Card>
        <Card title={t('usage.topConversations')}>
          {data.top_conversations.length ? (
            <TopConversations rows={data.top_conversations} locale={locale} />
          ) : (
            <Empty>{t('usage.noConversations')}</Empty>
          )}
        </Card>
      </div>
    </>
  )
}

function ReportSkeleton() {
  const { t } = useTranslation()
  return (
    <SkeletonRegion label={t('usage.loading')}>
      <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {Array.from({ length: 4 }, (_, i) => (
          <div key={i} className="card space-y-2 p-4">
            <Skeleton className="h-3 w-20" />
            <Skeleton className="h-7 w-28" />
          </div>
        ))}
      </div>
      <div className="card p-4">
        <Skeleton className="h-40 w-full" />
      </div>
    </SkeletonRegion>
  )
}
