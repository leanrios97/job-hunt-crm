import { useTranslation } from 'react-i18next'
import { useSearchParams } from 'react-router'
import { PageHeader } from '../../../shared/ui'
import { DEFAULT_GROUP_BY, DEFAULT_PERIOD, DEFAULT_VIEW, DEFAULT_MIN_AGE, GROUPINGS, MIN_AGES, PERIODS, VIEWS, pick } from '../model/filters'
import { ConversionView } from './ConversionView'
import { OutreachView } from './OutreachView'
import { Segmented } from './Segmented'

export function MetricsPage() {
  const { t } = useTranslation()
  const [params, setParams] = useSearchParams()
  const period = pick(params.get('period'), PERIODS, DEFAULT_PERIOD)
  const groupBy = pick(params.get('group_by'), GROUPINGS, DEFAULT_GROUP_BY)
  const view = pick(params.get('view'), VIEWS, DEFAULT_VIEW)
  const minAge = pick(params.get('min_age_days'), MIN_AGES, DEFAULT_MIN_AGE)

  // Defaults stay out of the URL so the plain /metrics link is the canonical view.
  function update(key: 'period' | 'group_by' | 'view' | 'min_age_days', value: string, fallback: string) {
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
          <>
            <Segmented
              legend={t('metrics.groupBy')}
              options={GROUPINGS.map((g) => ({ value: g, label: t(`metrics.groupings.${g}`) }))}
              value={groupBy}
              onChange={(v) => update('group_by', v, DEFAULT_GROUP_BY)}
            />
            <Segmented
              legend={t('metrics.minAge')}
              options={MIN_AGES.map((d) => ({ value: d, label: d === '0' ? t('metrics.minAgeAny') : d }))}
              value={minAge}
              onChange={(v) => update('min_age_days', v, DEFAULT_MIN_AGE)}
            />
          </>
        )}
      </div>

      {view === 'applications' ? (
        <ConversionView period={period} groupBy={groupBy} minAgeDays={Number(minAge)} />
      ) : (
        <OutreachView period={period} />
      )}
    </>
  )
}
