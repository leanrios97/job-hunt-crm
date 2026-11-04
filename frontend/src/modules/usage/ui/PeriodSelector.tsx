import { useTranslation } from 'react-i18next'
import { TextField } from '../../../shared/ui'
import { customRangeError, MAX_CUSTOM_DAYS, PERIODS, type Period, type PeriodSelection } from '../model/period'

interface Props {
  value: PeriodSelection
  onChange: (next: Partial<PeriodSelection>) => void
}

/** Preset periods as a segmented control, plus from/to dates for a custom range. */
export function PeriodSelector({ value, onChange }: Props) {
  const { t } = useTranslation()
  const error = value.period === 'custom' ? customRangeError(value.from, value.to) : null
  return (
    <div className="mb-4 flex flex-wrap items-end gap-3">
      <div role="group" aria-label={t('usage.period.label')} className="inline-flex overflow-hidden rounded-md border border-slate-300">
        {PERIODS.map((period: Period) => {
          const active = value.period === period
          return (
            <button
              key={period}
              type="button"
              aria-pressed={active}
              onClick={() => onChange({ period })}
              className={`border-l border-slate-300 px-3 py-1.5 text-sm first:border-l-0 ${
                active ? 'bg-sky-700 font-medium text-white' : 'bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              {t(`usage.period.${period}`)}
            </button>
          )
        })}
      </div>
      {value.period === 'custom' && (
        <>
          <TextField
            type="date"
            label={t('usage.period.from')}
            value={value.from}
            max={value.to || undefined}
            onChange={(e) => onChange({ from: e.target.value })}
          />
          <TextField
            type="date"
            label={t('usage.period.to')}
            value={value.to}
            min={value.from || undefined}
            onChange={(e) => onChange({ to: e.target.value })}
          />
          {error && error !== 'missing' && (
            <p role="alert" className="w-full text-sm text-red-700">
              {t(`usage.period.errors.${error}`, { days: MAX_CUSTOM_DAYS })}
            </p>
          )}
        </>
      )}
    </div>
  )
}
