import { useTranslation } from 'react-i18next'
import { rulesOf, type TypedText } from '../model/parameters'
import { addEntries, type EntryLimits } from '../model/rules'
import type { FormSectionProps } from './ParameterSection'
import { ChipsInput } from './ChipsInput'
import { RestoreByRules } from './RestoreByRules'
import { RulesPreview } from './RulesPreview'

interface Props extends FormSectionProps {
  typed: TypedText
  onTyped: (name: keyof TypedText, text: string) => void
  showPending: boolean
  limits: { phrase: EntryLimits; company: EntryLimits }
  /** Visible rows the exclusion rules dismissed (0 hides the restore button). */
  dismissedByRules: number
}

/** "What I reject": blocked phrases and companies, the preview of the rules and the way back. */
export function RejectSection({ form, patch, errors, typed, onTyped, showPending, limits, dismissedByRules }: Props) {
  const { t } = useTranslation()
  const problemText = (limit: EntryLimits) => (error: 'length' | 'tooMany') =>
    error === 'length'
      ? t('opportunities.params.reject.lengthError', { min: limit.minLength, max: limit.maxLength })
      : t('opportunities.params.reject.tooMany', { max: limit.maxEntries })
  return (
    <>
      <p className="text-xs text-slate-600">{t('opportunities.params.reject.matchingHint', { minPhrase: limits.phrase.minLength, minCompany: limits.company.minLength, max: limits.phrase.maxLength })}</p>
      <div className="grid gap-4 md:grid-cols-2">
        <ChipsInput
          label={t('opportunities.params.reject.phrases')}
          hint={t('opportunities.params.reject.phrasesHint')}
          addLabel={t('opportunities.params.reject.addPhrase')}
          placeholder={t('opportunities.params.reject.phrasePlaceholder')}
          value={form.blocked_phrases}
          onChange={(blocked_phrases) => patch({ blocked_phrases })}
          typed={typed.blocked_phrases}
          onTypedChange={(text) => onTyped('blocked_phrases', text)}
          add={(current, text) => addEntries(current, text, limits.phrase)}
          problemText={problemText(limits.phrase)}
          removeLabel={(entry) => t('opportunities.params.reject.remove', { entry })}
          counter={t('opportunities.params.reject.count', { count: form.blocked_phrases.length, max: limits.phrase.maxEntries })}
          showPending={showPending}
          error={errors.blocked_phrases}
        />
        <ChipsInput
          label={t('opportunities.params.reject.companies')}
          hint={t('opportunities.params.reject.companiesHint')}
          addLabel={t('opportunities.params.reject.addCompany')}
          placeholder={t('opportunities.params.reject.companyPlaceholder')}
          value={form.blocked_companies}
          onChange={(blocked_companies) => patch({ blocked_companies })}
          typed={typed.blocked_companies}
          onTypedChange={(text) => onTyped('blocked_companies', text)}
          add={(current, text) => addEntries(current, text, limits.company)}
          problemText={problemText(limits.company)}
          removeLabel={(entry) => t('opportunities.params.reject.remove', { entry })}
          counter={t('opportunities.params.reject.count', { count: form.blocked_companies.length, max: limits.company.maxEntries })}
          showPending={showPending}
          error={errors.blocked_companies}
        />
      </div>
      <RulesPreview candidate={rulesOf(form)} />
      <RestoreByRules count={dismissedByRules} />
    </>
  )
}
