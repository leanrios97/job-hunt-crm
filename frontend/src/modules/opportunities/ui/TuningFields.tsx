import { useId } from 'react'
import { useTranslation } from 'react-i18next'
import { parseTunable, TUNABLE_NAMES, TUNABLE_RANGES } from '../model/rules'
import type { TunableName, TunableState } from '../model/types'

interface Props {
  /** The overrides as typed; empty means the default. */
  values: Record<TunableName, string>
  onChange: (name: TunableName, value: string) => void
  /** Where each value comes from and its bounds, when the effective values loaded. */
  tunables?: Record<TunableName, TunableState>
  /** API validation messages by field. */
  errors: Record<string, string>
}

/** The numeric overrides: the value in force, whether it is custom or the default, its range, and a reset. */
export function TuningFields({ values, onChange, tunables, errors }: Props) {
  return (
    <div className="grid gap-4 md:grid-cols-2">
      {TUNABLE_NAMES.map((name) => (
        <TuningField key={name} name={name} raw={values[name]} onChange={(value) => onChange(name, value)} state={tunables?.[name]} apiError={errors[name]} />
      ))}
    </div>
  )
}

interface FieldProps {
  name: TunableName
  raw: string
  onChange: (value: string) => void
  state?: TunableState
  apiError?: string
}

function TuningField({ name, raw, onChange, state, apiError }: FieldProps) {
  const { t } = useTranslation()
  const labelId = useId()
  const inputId = useId()
  const helpId = useId()
  const errorId = useId()
  const { min, max } = state ?? TUNABLE_RANGES[name]
  const label = t(`opportunities.params.tuning.names.${name}.label`)
  const invalid = !parseTunable(raw, min, max).valid
  const error = invalid ? t('opportunities.params.tuning.invalid', { min, max }) : apiError
  return (
    <div role="group" aria-labelledby={labelId} className="space-y-1">
      <div className="flex flex-wrap items-center gap-2">
        <label id={labelId} htmlFor={inputId} className="field-label !mb-0">
          {label}
        </label>
        {state && (
          <span
            className={`inline-flex items-center rounded px-1.5 py-0.5 text-xs font-medium ring-1 ${
              state.source === 'custom' ? 'bg-amber-50 text-amber-900 ring-amber-200' : 'bg-slate-100 text-slate-700 ring-slate-300'
            }`}
          >
            {state.source === 'custom' ? t('opportunities.params.tuning.custom') : t('opportunities.params.tuning.default')}
          </span>
        )}
      </div>
      <div className="flex items-center gap-2">
        <input
          id={inputId}
          type="number"
          inputMode="numeric"
          min={min}
          max={max}
          className="input max-w-32"
          value={raw}
          placeholder={state ? String(state.default) : undefined}
          aria-invalid={!!error}
          aria-describedby={[helpId, error && errorId].filter(Boolean).join(' ')}
          onChange={(e) => onChange(e.target.value)}
        />
        {raw !== '' && (
          <button type="button" className="btn-link text-sm" aria-label={t('opportunities.params.tuning.resetLabel', { name: label })} onClick={() => onChange('')}>
            {t('opportunities.params.tuning.reset')}
          </button>
        )}
      </div>
      {error && (
        <p id={errorId} className="text-xs text-red-700">
          {error}
        </p>
      )}
      <p id={helpId} className="text-xs text-slate-600">
        {t(`opportunities.params.tuning.names.${name}.help`)}
      </p>
      <p className="flex flex-wrap gap-x-3 text-xs text-slate-500">
        {state && <span>{t('opportunities.params.tuning.inForce', { value: state.value })}</span>}
        <span>{t('opportunities.params.tuning.range', { min, max })}</span>
        {state && <span>{t('opportunities.params.tuning.envDefault', { value: state.default })}</span>}
        {raw === '' && <span>{t('opportunities.params.tuning.emptyHint')}</span>}
      </p>
    </div>
  )
}
