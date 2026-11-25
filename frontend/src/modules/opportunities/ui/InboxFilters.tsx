import { useId } from 'react'
import { useTranslation } from 'react-i18next'
import { MultiSelect } from '../../../shared/ui'
import { serializeSourceParam, sourceLabel } from '../model/sources'
import { SOURCES, type OpportunityKind, type OpportunitySummary, type SourceKey } from '../model/types'

interface SourceFilterProps {
  selected: SourceKey[]
  /** From the summary: how many visible rows each source has. */
  counts?: OpportunitySummary['by_source']
  /** The `source` param value ('' for no filter). */
  onChange: (param: string) => void
}

/** "Sources" dropdown with a checkbox per source. None or all checked means no filter. */
export function SourceFilter({ selected, counts, onChange }: SourceFilterProps) {
  const { t, i18n } = useTranslation()
  const lng = i18n.resolvedLanguage
  return (
    <div className="w-56">
      <MultiSelect
        label={t('opportunities.filters.sources')}
        placeholder={t('opportunities.filters.allSources')}
        summary={selected.length ? selected.map((s) => sourceLabel(s, lng)).join(', ') : t('opportunities.filters.allSources')}
        options={SOURCES.map((source) => {
          const label = sourceLabel(source, lng)
          return { value: source, label: counts ? t('opportunities.filters.sourceCount', { label, count: counts[source] ?? 0 }) : label }
        })}
        value={selected}
        onChange={(next) => onChange(serializeSourceParam(next as SourceKey[]))}
      />
    </div>
  )
}

const KINDS: readonly (OpportunityKind | '')[] = ['', 'job', 'post']

/** Segmented "All / Jobs / Posts" control. */
export function KindFilter({ kind, onChange }: { kind: OpportunityKind | ''; onChange: (kind: OpportunityKind | '') => void }) {
  const { t } = useTranslation()
  const labelId = useId()
  return (
    <div>
      <span id={labelId} className="field-label">
        {t('opportunities.filters.kindLabel')}
      </span>
      <div role="group" aria-labelledby={labelId} className="inline-flex overflow-hidden rounded-md border border-slate-300">
        {KINDS.map((value) => (
          <button
            key={value || 'all'}
            type="button"
            aria-pressed={kind === value}
            className={`px-3 py-1.5 text-sm ${kind === value ? 'bg-sky-700 font-medium text-white' : 'bg-white text-slate-700 hover:bg-slate-50'}`}
            onClick={() => onChange(value)}
          >
            {t(`opportunities.filters.kind.${value || 'all'}`)}
          </button>
        ))}
      </div>
    </div>
  )
}
