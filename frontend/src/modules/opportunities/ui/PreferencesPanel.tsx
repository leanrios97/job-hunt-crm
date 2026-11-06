import { useId, useState, type FormEvent, type KeyboardEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { fieldErrors } from '../../../shared/api'
import type { TranslationKey } from '../../../shared/i18n'
import { Card, ErrorMessage, Skeleton, SkeletonRegion, TextField } from '../../../shared/ui'
import { choiceLabel } from '../../catalogs'
import { useSaveSearchPreferences, useSearchPreferences } from '../hooks'
import { addKeywords } from '../model/describe'
import type { PreferencesInput, SearchPreferences, Seniority, WorkMode } from '../model/types'

const WORK_MODES: WorkMode[] = ['remote', 'hybrid', 'onsite']
const SENIORITIES: Seniority[] = ['junior', 'semi_senior', 'senior', 'lead']
const WHOLE_NUMBER = /^\d+$/

/** The search preferences: keywords, filters and the daily switch. */
export function PreferencesPanel({ onSaved }: { onSaved?: () => void }) {
  const { t } = useTranslation()
  const prefs = useSearchPreferences()
  return (
    <Card title={t('opportunities.prefs.title')} className="mb-4">
      {prefs.error ? (
        <ErrorMessage error={prefs.error} />
      ) : prefs.data ? (
        <PreferencesForm initial={prefs.data} onSaved={onSaved} />
      ) : (
        <SkeletonRegion label={t('common.loading')}>
          <Skeleton className="h-24 w-full" />
        </SkeletonRegion>
      )}
    </Card>
  )
}

function toggle<T>(list: readonly T[], value: T): T[] {
  return list.includes(value) ? list.filter((v) => v !== value) : [...list, value]
}

function PreferencesForm({ initial, onSaved }: { initial: SearchPreferences; onSaved?: () => void }) {
  const { t, i18n } = useTranslation()
  const lng = i18n.resolvedLanguage
  const save = useSaveSearchPreferences()
  const [form, setForm] = useState<PreferencesInput>({
    keywords: initial.keywords,
    work_modes: initial.work_modes,
    countries: initial.countries,
    min_salary_usd: initial.min_salary_usd,
    seniorities: initial.seniorities,
    enabled: initial.enabled,
  })
  const [typed, setTyped] = useState('')
  const [salary, setSalary] = useState(initial.min_salary_usd === null ? '' : String(initial.min_salary_usd))
  const salaryValid = salary.trim() === '' || WHOLE_NUMBER.test(salary.trim())
  const errors = fieldErrors(save.error)

  function commitTyped() {
    if (!typed.trim()) return
    setForm((f) => ({ ...f, keywords: addKeywords(f.keywords, typed) }))
    setTyped('')
  }

  function onKeywordKey(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Enter' || event.key === ',') {
      event.preventDefault()
      commitTyped()
    }
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!salaryValid) return
    const keywords = addKeywords(form.keywords, typed)
    setTyped('')
    const min = salary.trim() === '' ? null : Number(salary.trim())
    try {
      await save.mutateAsync({ ...form, keywords, min_salary_usd: min })
      setForm((f) => ({ ...f, keywords, min_salary_usd: min }))
      onSaved?.()
    } catch {
      // Field errors are shown below; anything else is toasted by the mutation.
    }
  }

  return (
    <form onSubmit={(e) => void submit(e)} className="space-y-4" noValidate>
      <p className="text-sm text-slate-600">{t('opportunities.prefs.intro')}</p>

      <div>
        <div className="flex items-end gap-2">
          <TextField
            className="flex-1"
            label={t('opportunities.prefs.keywords')}
            hint={t('opportunities.prefs.keywordsHint')}
            error={errors.keywords}
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            onKeyDown={onKeywordKey}
            placeholder={t('opportunities.prefs.keywordsPlaceholder')}
          />
          <button type="button" className="btn mb-5" onClick={commitTyped}>
            {t('opportunities.prefs.addKeyword')}
          </button>
        </div>
        {form.keywords.length > 0 && (
          <ul className="mt-2 flex flex-wrap gap-1.5">
            {form.keywords.map((keyword) => (
              <li key={keyword} className="inline-flex items-center gap-1 rounded-full bg-slate-100 py-0.5 pr-1 pl-2.5 text-sm text-slate-800">
                {keyword}
                <button
                  type="button"
                  className="rounded-full px-1 text-slate-500 hover:bg-slate-200 hover:text-slate-800"
                  aria-label={t('opportunities.prefs.removeKeyword', { keyword })}
                  onClick={() => setForm((f) => ({ ...f, keywords: f.keywords.filter((k) => k !== keyword) }))}
                >
                  <span aria-hidden="true">×</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <CheckboxGroup
          legend={t('opportunities.prefs.workModes')}
          hint={t('opportunities.prefs.anyHint')}
          options={WORK_MODES.map((value) => ({ value, label: choiceLabel('work_mode', value, undefined, lng) }))}
          value={form.work_modes}
          onToggle={(value) => setForm((f) => ({ ...f, work_modes: toggle(f.work_modes, value as WorkMode) }))}
        />
        <CheckboxGroup
          legend={t('opportunities.prefs.seniorities')}
          hint={t('opportunities.prefs.anyHint')}
          options={SENIORITIES.map((value) => ({ value, label: choiceLabel('seniority', value, undefined, lng) }))}
          value={form.seniorities}
          onToggle={(value) => setForm((f) => ({ ...f, seniorities: toggle(f.seniorities, value as Seniority) }))}
        />
      </div>

      <CheckboxGroup
        legend={t('opportunities.prefs.countries')}
        hint={t('opportunities.prefs.countriesHint')}
        columns
        options={initial.geography_options.map((value) => ({
          value,
          label: t(`opportunities.geo.${value}` as TranslationKey, { defaultValue: value }) as string,
        }))}
        value={form.countries}
        onToggle={(value) => setForm((f) => ({ ...f, countries: toggle(f.countries, value) }))}
      />

      <TextField
        label={t('opportunities.prefs.minSalary')}
        hint={t('opportunities.prefs.minSalaryHint')}
        error={!salaryValid ? t('opportunities.prefs.invalidSalary') : errors.min_salary_usd}
        inputMode="numeric"
        className="max-w-xs"
        value={salary}
        onChange={(e) => setSalary(e.target.value)}
      />

      <label className="flex items-start gap-2 text-sm">
        <input
          type="checkbox"
          className="mt-1"
          checked={form.enabled}
          onChange={(e) => setForm((f) => ({ ...f, enabled: e.target.checked }))}
        />
        <span>
          <span className="font-medium text-slate-800">{t('opportunities.prefs.enabled')}</span>
          <span className="block text-xs text-slate-500">{t('opportunities.prefs.enabledHint')}</span>
        </span>
      </label>

      <div className="flex justify-end">
        <button type="submit" className="btn btn-primary" disabled={save.isPending}>
          {save.isPending ? t('common.saving') : t('opportunities.prefs.save')}
        </button>
      </div>
    </form>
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
