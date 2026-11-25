import { useTranslation } from 'react-i18next'
import { MultiSelect } from '../../../shared/ui'
import { outcomeText, sourceLabel } from '../model/sources'
import { SOURCES, type SourceKey, type SourceOutcome } from '../model/types'

interface RunSourcesProps {
  selected: SourceKey[]
  onChange: (next: SourceKey[]) => void
  disabled?: boolean
}

/** "Search in…": a checkbox per source; at least one stays checked. */
export function RunSourcesSelect({ selected, onChange, disabled }: RunSourcesProps) {
  const { t, i18n } = useTranslation()
  const lng = i18n.resolvedLanguage
  return (
    <div className="w-56">
      <MultiSelect
        label={t('opportunities.run.searchIn')}
        summary={selected.length === SOURCES.length ? t('opportunities.run.allSources') : selected.map((s) => sourceLabel(s, lng)).join(', ')}
        options={SOURCES.map((source) => ({ value: source, label: sourceLabel(source, lng) }))}
        value={selected}
        minSelected={1}
        hint={t('opportunities.run.atLeastOne')}
        onChange={(next) => onChange(next as SourceKey[])}
        disabled={disabled}
      />
    </div>
  )
}

/** What each source did in the last "Search now", one line per source. */
export function RunResultList({ outcomes, onClose }: { outcomes: SourceOutcome[]; onClose: () => void }) {
  const { t, i18n } = useTranslation()
  return (
    <section aria-label={t('opportunities.run.resultTitle')} className="mb-4 flex items-start justify-between gap-3 rounded-md border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800">
      <ul className="space-y-0.5">
        {outcomes.map((outcome, index) => (
          <li key={`${outcome.source}-${index}`}>{outcomeText(outcome, i18n.resolvedLanguage)}</li>
        ))}
      </ul>
      <button type="button" className="rounded px-1 text-slate-500 hover:bg-slate-100" aria-label={t('opportunities.run.closeResult')} onClick={onClose}>
        <span aria-hidden="true">×</span>
      </button>
    </section>
  )
}
