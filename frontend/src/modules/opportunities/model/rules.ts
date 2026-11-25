import i18n from '../../../shared/i18n'
import { RULE_CODES, type Opportunity, type RuleCode, type RulesLimits, type TunableName } from './types'

export { RULE_CODES }

/**
 * The static fallback of the backend's limits for the blocked phrases and companies, used until
 * (or unless) the server sends them as `effective.rules_limits`. Keep in sync with
 * backend/opportunities/serializers.py (MAX_BLOCKED_ENTRIES, MIN_PHRASE_LENGTH, MIN_COMPANY_LENGTH,
 * MAX_BLOCKED_LENGTH).
 */
export const RULE_LIMITS = { maxEntries: 50, minPhraseLength: 3, minCompanyLength: 2, maxLength: 80 } as const

/** The limits of one blocked list: from the server when it sent them, else the static fallback. */
export interface EntryLimits {
  maxEntries: number
  minLength: number
  maxLength: number
}

export function entryLimits(kind: 'phrase' | 'company', server?: RulesLimits): EntryLimits {
  const fallback = kind === 'phrase' ? RULE_LIMITS.minPhraseLength : RULE_LIMITS.minCompanyLength
  return {
    maxEntries: server?.blocked_max_entries ?? RULE_LIMITS.maxEntries,
    minLength: (kind === 'phrase' ? server?.blocked_min_phrase_chars : server?.blocked_min_company_chars) ?? fallback,
    maxLength: server?.blocked_max_chars ?? RULE_LIMITS.maxLength,
  }
}

const lang = (lng?: string) => lng ?? i18n.resolvedLanguage ?? 'es'

export interface AddedEntries {
  list: string[]
  /** The first problem found; the entries that were fine are still added. */
  error: 'length' | 'tooMany' | null
}

/**
 * `current` plus the entries typed or pasted in `typed` (one per line: a phrase may contain
 * commas). Trimmed, blanks dropped, duplicates removed ignoring case; entries outside the length
 * limits are skipped and the list stops at the maximum, like the API validates them.
 */
export function addEntries(current: readonly string[], typed: string, limits: EntryLimits = entryLimits('company')): AddedEntries {
  const list = [...current]
  const seen = new Set(current.map((entry) => entry.toLocaleLowerCase()))
  let error: AddedEntries['error'] = null
  for (const raw of typed.split(/\r?\n/)) {
    const entry = raw.trim()
    if (!entry || seen.has(entry.toLocaleLowerCase())) continue
    if (entry.length < limits.minLength || entry.length > limits.maxLength) {
      error ??= 'length'
    } else if (list.length >= limits.maxEntries) {
      error ??= 'tooMany'
    } else {
      seen.add(entry.toLocaleLowerCase())
      list.push(entry)
    }
  }
  return { list, error }
}

const REASON_CODES = [...RULE_CODES, 'no_hiring_signal', 'not_hiring', 'filtered_after_analysis'] as const

/** A dismiss reason for display: the known codes translated, a reason typed by the user as typed. */
export function dismissReasonLabel(reason: string, lng?: string): string {
  const code = REASON_CODES.find((known) => known === reason)
  return code ? i18n.t(`opportunities.dismissReasons.${code}`, { lng: lang(lng) }) : reason
}

/**
 * What a rule dismissal shows on a card: the rule (for the English rule, with the level it found)
 * and the evidence the server stored (the posting's own text: untrusted, to be rendered as text).
 * Null when the row has no evidence (older rows) or was not dismissed by a rule.
 */
export function ruleDismissDetail(
  o: Pick<Opportunity, 'dismiss_reason' | 'rule_evidence' | 'english_level'>,
  lng?: string,
): { rule: string; evidence: string } | null {
  const code = RULE_CODES.find((known) => known === o.dismiss_reason)
  const evidence = typeof o.rule_evidence === 'string' ? o.rule_evidence.trim() : ''
  if (!code || !evidence) return null
  const level = o.english_level
  const key = code === 'english_required' ? (level === 'unspecified' ? 'english_required_unspecified' : level && level !== 'none' ? 'english_required' : 'english_required_nolevel') : code
  return { rule: i18n.t(`opportunities.ruleDetail.${key}`, { level, lng: lang(lng) }), evidence }
}

/** The name of an exclusion rule ("English level", "Blocked phrase"...). */
export function ruleLabel(code: RuleCode, lng?: string): string {
  return i18n.t(`opportunities.ruleNames.${code}`, { lng: lang(lng) })
}

/** The editable overrides of the fine-tuning section, in display order. */
export const TUNABLE_NAMES: readonly TunableName[] = ['max_age_days', 'jobs_limit_per_keyword', 'max_keywords_per_run', 'posts_per_query', 'posts_max_queries']

/**
 * The API's accepted ranges: the fallback while the effective values load or when that block is
 * unavailable (the server sends the real ones). Keep in sync with backend/opportunities/tunables.py.
 */
export const TUNABLE_RANGES: Record<TunableName, { min: number; max: number }> = {
  max_age_days: { min: 1, max: 31 },
  jobs_limit_per_keyword: { min: 1, max: 100 },
  max_keywords_per_run: { min: 1, max: 8 },
  posts_per_query: { min: 1, max: 30 },
  posts_max_queries: { min: 1, max: 6 },
}

/** An override typed in a number field: empty is `null` (use the default); otherwise a whole number in range. */
export function parseTunable(raw: string, min: number, max: number): { value: number | null; valid: boolean } {
  const text = raw.trim()
  if (text === '') return { value: null, valid: true }
  if (!/^\d+$/.test(text)) return { value: null, valid: false }
  const value = Number(text)
  return { value, valid: value >= min && value <= max }
}
