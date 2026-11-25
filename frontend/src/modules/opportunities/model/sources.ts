import i18n, { type TranslationKey } from '../../../shared/i18n'
import { KINDS, SOURCES, type OpportunityKind, type SourceKey, type SourceOutcome } from './types'

const lang = (lng?: string) => lng ?? i18n.resolvedLanguage ?? 'es'

/** "Get on Board", "LinkedIn Jobs" or "LinkedIn Posts". */
export function sourceLabel(source: string, lng?: string): string {
  return i18n.t(`opportunities.sources.${source}`, { lng: lang(lng), defaultValue: source })
}

/** The known sources among `keys`, each once, in canonical order. */
const canonical = (keys: Iterable<unknown>): SourceKey[] => {
  const wanted = new Set(keys)
  return SOURCES.filter((s) => wanted.has(s))
}

/** `?source=a,b` as a list. Unknown keys are dropped; none left, or every source, means no filter. */
export function parseSourceParam(raw: string | null): SourceKey[] {
  const selected = canonical((raw ?? '').split(','))
  return selected.length === SOURCES.length ? [] : selected
}

/** The `source` param for a selection: empty for none or all. */
export function serializeSourceParam(selected: readonly SourceKey[]): string {
  const keys = canonical(selected)
  return keys.length === SOURCES.length ? '' : keys.join(',')
}

/** `?kind=` validated; '' (all kinds) otherwise. */
export function parseKindParam(raw: string | null): OpportunityKind | '' {
  return KINDS.find((kind) => kind === raw) ?? ''
}

/** The persisted "Search in" selection; all sources when missing or malformed. */
export function parseStoredRunSources(value: unknown): SourceKey[] {
  if (!Array.isArray(value)) return [...SOURCES]
  const selected = canonical(value)
  return selected.length > 0 ? selected : [...SOURCES]
}

/** What the run request names: undefined (the backend's default) when every source is selected. */
export function runRequestSources(selected: readonly SourceKey[]): SourceKey[] | undefined {
  const keys = canonical(selected)
  return keys.length === SOURCES.length ? undefined : keys
}

const SKIP_REASONS = ['no_token', 'cooldown', 'budget', 'time', 'in_progress', 'error', 'no_ai', 'no_queries'] as const

/**
 * One line of the run result ("LinkedIn Jobs: 30 found, 5 new"). Only translated text and
 * numbers: whatever else the response carries (unknown statuses or reasons) is never shown.
 */
export function outcomeText(outcome: SourceOutcome, lng?: string): string {
  const l = lang(lng)
  const source = sourceLabel(outcome.source, l)
  const t = (key: string, options: Record<string, unknown> = {}) => i18n.t(`opportunities.run.outcome.${key}` as TranslationKey, { source, lng: l, ...options })
  switch (outcome.status) {
    case 'ran':
    case 'partial':
      return t(outcome.status, { fetched: outcome.fetched_count, count: outcome.new_count })
    case 'failed':
      return t('failed')
    case 'skipped': {
      const reason = SKIP_REASONS.find((known) => known === outcome.reason)
      if (!reason) return t(outcome.reason ? 'unknown' : 'skipped.none')
      if (reason === 'cooldown') {
        const seconds = outcome.retry_after_seconds
        if (typeof seconds !== 'number' || !Number.isFinite(seconds)) return t('skipped.cooldownLater')
        return t('skipped.cooldown', { minutes: Math.max(1, Math.ceil(seconds / 60)) })
      }
      return t(`skipped.${reason}`)
    }
    default:
      return t('unknown')
  }
}
