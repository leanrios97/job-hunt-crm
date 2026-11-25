import { useId } from 'react'
import { useTranslation } from 'react-i18next'
import type { TranslationKey } from '../../../shared/i18n'
import { SelectField, TextField } from '../../../shared/ui'
import { choiceLabel } from '../../catalogs'
import { MAX_ENGLISH_LEVELS, maxEnglishLabel } from '../model/english'
import { salaryValid } from '../model/parameters'
import type { EnglishUnspecified, MaxEnglishLevel, Seniority, WorkMode } from '../model/types'
import type { FormSectionProps } from './ParameterSection'

const WORK_MODES: WorkMode[] = ['remote', 'hybrid', 'onsite']
const SENIORITIES: Seniority[] = ['junior', 'semi_senior', 'senior', 'lead']

function toggle<T>(list: readonly T[], value: T): T[] {
  return list.includes(value) ? list.filter((v) => v !== value) : [...list, value]
}

interface Props extends FormSectionProps {
  /** The values `max_english_level` accepts, from the saved preferences (the static list for an older server). */
  levelOptions?: MaxEnglishLevel[]
  /** The values `countries` accepts. */
  places: string[]
}

/** "What I accept": work modes, seniorities, places, salary and the English ceiling. */
export function AcceptSection({ form, patch, errors, levelOptions, places }: Props) {
  const { t, i18n } = useTranslation()
  const lng = i18n.resolvedLanguage
  const options: MaxEnglishLevel[] = levelOptions?.length ? levelOptions : [...MAX_ENGLISH_LEVELS]

  return (
    <>
      <div className="grid gap-4 md:grid-cols-2">
        <CheckboxGroup
          legend={t('opportunities.prefs.workModes')}
          hint={t('opportunities.prefs.anyHint')}
          options={WORK_MODES.map((value) => ({ value, label: choiceLabel('work_mode', value, undefined, lng) }))}
          value={form.work_modes}
          onToggle={(value) => patch({ work_modes: toggle(form.work_modes, value as WorkMode) })}
        />
        <CheckboxGroup
          legend={t('opportunities.prefs.seniorities')}
          hint={t('opportunities.prefs.anyHint')}
          options={SENIORITIES.map((value) => ({ value, label: choiceLabel('seniority', value, undefined, lng) }))}
          value={form.seniorities}
          onToggle={(value) => patch({ seniorities: toggle(form.seniorities, value as Seniority) })}
        />
      </div>

      <CheckboxGroup
        legend={t('opportunities.prefs.countries')}
        hint={t('opportunities.prefs.countriesHint')}
        columns
        options={places.map((value) => ({
          value,
          label: t(`opportunities.geo.${value}` as TranslationKey, { defaultValue: value }) as string,
        }))}
        value={form.countries}
        onToggle={(value) => patch({ countries: toggle(form.countries, value) })}
      />

      <TextField
        label={t('opportunities.prefs.minSalary')}
        hint={t('opportunities.prefs.minSalaryHint')}
        error={!salaryValid(form.salary) ? t('opportunities.prefs.invalidSalary') : errors.min_salary_usd}
        inputMode="numeric"
        className="max-w-xs"
        value={form.salary}
        onChange={(e) => patch({ salary: e.target.value })}
      />

      <SelectField
        label={t('opportunities.params.english.maxLevel')}
        hint={t('opportunities.params.english.maxHint')}
        error={errors.max_english_level}
        className="max-w-md"
        options={options.map((value) => ({ value, label: maxEnglishLabel(value, lng) }))}
        value={form.max_english_level}
        onChange={(e) => patch({ max_english_level: e.target.value as MaxEnglishLevel })}
      />
      <UnspecifiedPolicy value={form.english_unspecified} onChange={(value) => patch({ english_unspecified: value })} error={errors.english_unspecified} />
    </>
  )
}

function UnspecifiedPolicy({ value, onChange, error }: { value: EnglishUnspecified; onChange: (value: EnglishUnspecified) => void; error?: string }) {
  const { t } = useTranslation()
  const hintId = useId()
  const name = useId()
  return (
    <fieldset aria-describedby={hintId}>
      <legend className="field-label">{t('opportunities.params.english.unspecified')}</legend>
      <p id={hintId} className="mb-1 text-xs text-slate-500">
        {t('opportunities.params.english.unspecifiedHint')}
      </p>
      <div className="flex gap-4">
        {(['allow', 'reject'] as const).map((option) => (
          <label key={option} className="flex items-center gap-2 text-sm text-slate-800">
            <input type="radio" name={name} checked={value === option} onChange={() => onChange(option)} />
            {t(`opportunities.params.english.${option}`)}
          </label>
        ))}
      </div>
      {error && <p className="mt-1 text-xs text-red-700">{error}</p>}
    </fieldset>
  )
}

interface CheckboxGroupProps {
  legend: string
  hint?: string
  options: { value: string; label: string }[]
  value: readonly string[]
  onToggle: (value: string) => void
  columns?: boolean
}

function CheckboxGroup({ legend, hint, options, value, onToggle, columns }: CheckboxGroupProps) {
  const hintId = useId()
  return (
    <fieldset aria-describedby={hint ? hintId : undefined}>
      <legend className="field-label">{legend}</legend>
      {hint && (
        <p id={hintId} className="mb-1 text-xs text-slate-500">
          {hint}
        </p>
      )}
      <div className={columns ? 'grid grid-cols-2 gap-x-4 gap-y-1 sm:grid-cols-3 lg:grid-cols-4' : 'flex flex-wrap gap-x-4 gap-y-1'}>
        {options.map((option) => (
          <label key={option.value} className="flex items-center gap-2 text-sm text-slate-800">
            <input type="checkbox" checked={value.includes(option.value)} onChange={() => onToggle(option.value)} />
            {option.label}
          </label>
        ))}
      </div>
    </fieldset>
  )
}
