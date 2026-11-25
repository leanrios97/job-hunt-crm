import { useMemo, useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { fieldErrors } from '../../../shared/api'
import { ErrorMessage, Skeleton, SkeletonRegion } from '../../../shared/ui'
import { useEffectivePreferences, useSaveSearchPreferences, useSearchPreferences } from '../hooks'
import {
  buildInput,
  commitTyped,
  formFromPreferences,
  hasTypedText,
  mergeSaved,
  NO_TYPED_TEXT,
  signature,
  type ParametersForm,
  type TypedText,
} from '../model/parameters'
import { postQueryLimits } from '../model/postQueries'
import { entryLimits, TUNABLE_RANGES } from '../model/rules'
import { available, type EffectivePreferences, type SearchPreferences, type TunableName } from '../model/types'
import { AcceptSection } from './AcceptSection'
import { LimitsSection } from './LimitsSection'
import { ParameterSection } from './ParameterSection'
import { RejectSection } from './RejectSection'
import { SearchSection } from './SearchSection'
import { TuningFields } from './TuningFields'
import { UnavailableNotice } from './UnavailableNotice'

/**
 * Every search parameter, how it is configured right now, and the controls to change it. The one
 * implementation behind the Settings "Search parameters" tab and the opportunities inbox panel.
 */
export function SearchParameters({ onSaved }: { onSaved?: () => void }) {
  const { t } = useTranslation()
  const prefs = useSearchPreferences()
  const effective = useEffectivePreferences()
  if (prefs.error) return <ErrorMessage error={prefs.error} />
  if (!prefs.data) {
    return (
      <SkeletonRegion label={t('common.loading')}>
        <Skeleton className="h-24 w-full" />
      </SkeletonRegion>
    )
  }
  return <ParametersFormView initial={prefs.data} effective={effective} onSaved={onSaved} />
}

interface FormProps {
  initial: SearchPreferences
  effective: { data?: EffectivePreferences; error: unknown }
  onSaved?: () => void
}

function ParametersFormView({ initial, effective, onSaved }: FormProps) {
  const { t } = useTranslation()
  const save = useSaveSearchPreferences()
  const baseline = useMemo(() => formFromPreferences(initial), [initial])
  const [form, setForm] = useState<ParametersForm>(baseline)
  // Text typed in a list input and not added yet: it counts as an edit and Save adds it.
  const [typed, setTyped] = useState<TypedText>(NO_TYPED_TEXT)
  const [blockedByTyped, setBlockedByTyped] = useState(false)
  const patch = (changes: Partial<ParametersForm>) => setForm((f) => ({ ...f, ...changes }))
  const onTyped = (name: keyof TypedText, text: string) => {
    setTyped((current) => ({ ...current, [name]: text }))
    setBlockedByTyped(false)
  }

  // The server's tunable ranges, blocked-list limits and post-query limits; static fallbacks when a block is unavailable.
  const serverTunables = available(effective.data?.tunables)
  const serverLimits = available(effective.data?.rules_limits)
  const ranges = useMemo(
    () => Object.fromEntries(Object.entries(TUNABLE_RANGES).map(([name, fallback]) => [name, serverTunables?.[name as TunableName] ?? fallback])) as typeof TUNABLE_RANGES,
    [serverTunables],
  )
  const limits = useMemo(() => ({ phrase: entryLimits('phrase', serverLimits), company: entryLimits('company', serverLimits) }), [serverLimits])
  const postLimits = postQueryLimits(serverLimits)

  const dirty = signature(form) !== signature(baseline) || hasTypedText(typed)
  const errors = fieldErrors(save.error)

  function reset(next: ParametersForm) {
    setForm(next)
    setTyped(NO_TYPED_TEXT)
    setBlockedByTyped(false)
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    const committed = commitTyped(form, typed, limits)
    if (!committed.valid) {
      setBlockedByTyped(true)
      return
    }
    const sent = buildInput(committed.form, ranges, postLimits)
    if (!sent.valid) return
    const snapshot = form
    const submittedText = typed
    try {
      const saved = await save.mutateAsync(sent.input)
      // The reply updates only what was not edited while the request was in flight.
      setForm((current) => mergeSaved(current, snapshot, formFromPreferences({ ...initial, ...saved })))
      setTyped((current) => Object.fromEntries(Object.entries(current).map(([name, text]) => [name, text === submittedText[name as keyof TypedText] ? '' : text])) as TypedText)
      onSaved?.()
    } catch {
      // Field errors are shown inline; anything else is toasted by the mutation.
    }
  }

  const search = available(effective.data?.search)
  const rules = available(effective.data?.rules)
  // A block the server reported as unavailable (an absent one just means an older server).
  const unavailable = (block?: object) => !!block && 'error' in block
  const section = (name: 'search' | 'accept' | 'reject' | 'tuning' | 'limits') => ({
    title: t(`opportunities.params.sections.${name}.title`),
    help: t(`opportunities.params.sections.${name}.help`),
  })

  return (
    <form onSubmit={(e) => void submit(e)} className="space-y-4" noValidate>
      <p className="text-sm text-slate-600">{t('opportunities.prefs.intro')}</p>
      <p className="text-xs text-slate-500">{t('opportunities.params.legend')}</p>

      <ParameterSection {...section('search')} kind="editable">
        <SearchSection
          form={form}
          patch={patch}
          errors={errors}
          saveError={save.error}
          typed={typed.keywords}
          onTyped={(text) => onTyped('keywords', text)}
          showPending={blockedByTyped}
          queries={search?.post_queries}
          limits={postLimits}
        />
        {unavailable(effective.data?.search) && <UnavailableNotice />}
      </ParameterSection>

      <ParameterSection {...section('accept')} kind="editable">
        <AcceptSection form={form} patch={patch} errors={errors} levelOptions={initial.english_level_options} places={initial.geography_options} />
      </ParameterSection>

      <ParameterSection {...section('reject')} kind="editable">
        <RejectSection
          form={form}
          patch={patch}
          errors={errors}
          typed={typed}
          onTyped={onTyped}
          showPending={blockedByTyped}
          limits={limits}
          dismissedByRules={rules?.rule_dismissed_count ?? 0}
        />
        {(unavailable(effective.data?.rules) || unavailable(effective.data?.rules_limits)) && <UnavailableNotice />}
      </ParameterSection>

      <ParameterSection {...section('tuning')} kind="editable">
        <TuningFields
          values={form.tunables}
          onChange={(name, value) => patch({ tunables: { ...form.tunables, [name]: value } })}
          tunables={serverTunables}
          errors={errors}
        />
        {unavailable(effective.data?.tunables) && <UnavailableNotice />}
      </ParameterSection>

      <ParameterSection {...section('limits')} kind="protected">
        {effective.data ? (
          <LimitsSection effective={effective.data} />
        ) : effective.error ? (
          <ErrorMessage error={effective.error} />
        ) : (
          <SkeletonRegion label={t('common.loading')}>
            <Skeleton className="h-24 w-full" />
          </SkeletonRegion>
        )}
      </ParameterSection>

      <div className="flex flex-wrap items-center justify-end gap-3">
        {dirty && (
          <p role="status" className="mr-auto rounded bg-amber-50 px-2 py-1 text-sm font-medium text-amber-900 ring-1 ring-amber-200">
            {t('opportunities.params.unsaved')}
          </p>
        )}
        <button type="button" className="btn" disabled={!dirty || save.isPending} onClick={() => reset(baseline)}>
          {t('opportunities.params.discard')}
        </button>
        <button type="submit" className="btn btn-primary" disabled={save.isPending}>
          {save.isPending ? t('common.saving') : t('opportunities.prefs.save')}
        </button>
      </div>
      <p className="text-right text-xs text-slate-500">{t('opportunities.params.saveHelp')}</p>
    </form>
  )
}
