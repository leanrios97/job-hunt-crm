import type { Id, Paginated } from '../../../shared/api'
import type { SalaryRange } from '../../applications'
import type { ScoreThresholds } from './score'

export type OpportunityStatus = 'new' | 'saved' | 'dismissed' | 'applied'
export const OPPORTUNITY_STATUSES: readonly OpportunityStatus[] = ['new', 'saved', 'dismissed', 'applied']

/** The stored source keys of an opportunity. */
export type SourceKey = 'getonboard' | 'linkedin' | 'linkedin_post'
export const SOURCES: readonly SourceKey[] = ['getonboard', 'linkedin', 'linkedin_post']

/** Why a row was dismissed: the backend's closed list (Opportunity.DismissCategory), in its order. */
export const DISMISS_CATEGORIES = ['english', 'location', 'seniority', 'stack', 'work_mode', 'salary', 'low_match', 'not_hiring', 'removed', 'other'] as const
export type DismissCategory = (typeof DISMISS_CATEGORIES)[number]

/** The preference filters, in the backend's priority order (matching.FILTER_PRIORITY); each is a dismiss category too. */
export const DISMISS_FILTERS = ['location', 'work_mode', 'seniority', 'salary'] as const
export type DismissFilterName = (typeof DISMISS_FILTERS)[number]

/** One preference filter a posting failed: what the preferences accept and what the posting had. */
export interface DismissFilter {
  filter: DismissFilterName
  expected: (string | number)[]
  /** work_mode/seniority: the value; location: comma-separated place slugs ("" when unknown); salary: monthly USD. */
  found: string | number
  /** It failed under a past preference (a backfilled row), not the current one. */
  historical?: boolean
}

/** The kinds of opportunity: a job ad, or a recruiter's hiring post. */
export const KINDS = ['job', 'post'] as const
export type OpportunityKind = (typeof KINDS)[number]
export type ContactChannel = 'email' | 'dm' | 'link' | 'form' | 'unknown'

export type WorkMode = 'remote' | 'hybrid' | 'onsite'
export type Seniority = 'junior' | 'semi_senior' | 'senior' | 'lead'

/** Why a posting scored what it did: a code the UI translates, with its parameters. */
export type Reason =
  | { code: 'keyword_in_title' | 'keyword_in_tags' | 'keyword_in_description'; params: { keywords: string[] } }
  | { code: 'cv_skills'; params: { skills: string[]; count: number } }
  | { code: 'salary_listed' | 'remote'; params: Record<string, never> }
  | { code: 'salary_meets_minimum'; params: { minimum: number } }
  | { code: 'seniority_match'; params: { seniority: Seniority } }

export interface Opportunity extends SalaryRange {
  id: Id
  source: SourceKey
  kind: OpportunityKind
  /** LinkedIn posts only: who wrote it. Untrusted text. */
  author_name: string
  author_headline: string
  author_url: string
  contact_channel: ContactChannel
  contact_value: string
  external_id: string
  url: string
  title: string
  company_name: string
  /** Plain text with line breaks (never HTML). */
  description: string
  work_mode: WorkMode | ''
  location: string
  countries: string[]
  seniority: Seniority | ''
  tags: string[]
  published_at: string | null
  applications_count: number | null
  /** Rule-based fit, 0-100. */
  score: number
  reasons: Reason[]
  status: OpportunityStatus
  /** The automatic reason code (english_required, not_hiring, ...) or the note the user typed. */
  dismiss_reason: string
  /** Why it was dismissed, from a closed list: "" when it is not dismissed. */
  dismiss_category: DismissCategory | ''
  /** The preference filters that dismissed it, in priority order (absent on an older server). */
  dismiss_filters?: DismissFilter[]
  dismissed_at: string | null
  /** The application created by "Apply". */
  application: Id | null
  ai_score: number | null
  ai_summary: string
  ai_strengths: string[]
  ai_gaps: string[]
  ai_model: string
  /** Decimal string, e.g. "0.000200". */
  ai_cost_usd: string | null
  ai_analyzed_at: string | null
  /** The English level the posting REQUIRES: "" not analyzed, "none", "unspecified" (required, no level stated) or A1..C2. */
  english_level: EnglishLevel
  /** Why a rule dismissed it, in the posting's own words (untrusted text, at most 240 characters): "" when no rule did. */
  rule_evidence: string
  fetched_at: string
}

export type OpportunityPage = Paginated<Opportunity>

/** "Apply": the opportunity, and whether an application already tracking its URL was linked instead of created. */
export interface ApplyResult extends Opportunity {
  already_tracked: boolean
}

export type RunErrorCode = 'no_keywords' | 'source_error' | 'time_budget' | 'unexpected' | 'stale' | 'rate_limited' | ''

export interface FetchRun {
  id: Id
  source: string
  trigger: 'manual' | 'scheduled'
  started_at: string
  finished_at: string | null
  ok: boolean
  fetched_count: number
  new_count: number
  filtered_count: number
  /** How many of the filtered postings each exclusion rule rejected (absent on an older server). */
  rejected_by_rule?: Partial<Record<RuleCode, number>>
  high_score_count: number
  error_code: RunErrorCode
  error: string
  /** After a 429: the scheduler does not try again before this. */
  retry_at: string | null
}

/** The outcome of one source in a "Search now" run. */
export type SourceOutcomeStatus = 'ran' | 'skipped' | 'failed' | 'partial'
export type SourceOutcomeReason =
  | 'no_token'
  | 'cooldown'
  | 'budget'
  | 'time'
  | 'in_progress'
  | 'error'
  /** Posts only: no AI key or today's AI cap is spent, so Apify was not paid for posts nobody could read. */
  | 'no_ai'
  /** Posts only: no valid search phrases (every saved one is invalid, or no keyword is usable). */
  | 'no_queries'

export interface SourceOutcome {
  source: SourceKey
  status: SourceOutcomeStatus
  /** Null on `ran`, and on a `skipped` that had nothing to search or was not due. */
  reason: SourceOutcomeReason | null
  fetched_count: number
  new_count: number
  retry_after_seconds?: number
}

/** "Search now": the Get on Board run's fields (the stored latest one, or none) plus one outcome per source. */
export type RunResult = Partial<FetchRun> & { sources?: SourceOutcome[] }

export interface OpportunitySummary {
  counts: Record<OpportunityStatus, number>
  by_kind: Record<OpportunityKind, Record<OpportunityStatus, number>>
  /** Visible rows per source, zeros included; not narrowed by the source filter. */
  by_source: Record<SourceKey, number>
  latest_run: FetchRun | null
  /** The LinkedIn (Apify) source's own last run; null until it has run. */
  latest_linkedin_run: FetchRun | null
  /** The LinkedIn Posts source's own last run. */
  latest_linkedin_post_run: FetchRun | null
  /** Visible new posts the model has not read yet (no AI, or the per-run cap, left them waiting). */
  posts_pending_analysis: number
  /** The rule scores at which a match counts as high (rings the bell) or medium. */
  score_thresholds: ScoreThresholds
  ai: { model: string; daily_cap_usd: number; spent_today_usd: number }
}

/** The CEFR levels, lowest first. */
export const CEFR_LEVELS = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'] as const
export type CefrLevel = (typeof CEFR_LEVELS)[number]
export type EnglishLevel = '' | 'none' | 'unspecified' | CefrLevel
/** The maximum English level accepted: `any` is no filter, `none` rejects every posting that requires English. */
export type MaxEnglishLevel = 'any' | 'none' | CefrLevel
export type EnglishUnspecified = 'allow' | 'reject'

/** The numeric overrides of the fine-tuning section; null means the server default. */
export type TunableName = 'max_age_days' | 'jobs_limit_per_keyword' | 'max_keywords_per_run' | 'posts_per_query' | 'posts_max_queries'
export type TunableOverrides = Record<TunableName, number | null>

/** The exclusion rules: what a preview or an "apply" evaluates (and the preferences store). */
export interface RulesFields {
  max_english_level: MaxEnglishLevel
  english_unspecified: EnglishUnspecified
  blocked_phrases: string[]
  blocked_companies: string[]
}

/** The exclusion rules, in the order the backend applies them: the one list the UI derives from. */
export const RULE_CODES = ['english_required', 'blocked_phrase', 'blocked_company'] as const
export type RuleCode = (typeof RULE_CODES)[number]

export interface SearchPreferences extends RulesFields, TunableOverrides {
  keywords: string[]
  /** Phrases for the LinkedIn Posts search; empty means automatic queries from the keywords. */
  post_queries: string[]
  work_modes: WorkMode[]
  countries: string[]
  min_salary_usd: number | null
  seniorities: Seniority[]
  enabled: boolean
  /** The values `countries` accepts (read-only). */
  geography_options: string[]
  /** The values `max_english_level` accepts (read-only). */
  english_level_options: MaxEnglishLevel[]
}

export type PreferencesInput = Omit<SearchPreferences, 'geography_options' | 'english_level_options'>

/** Where a tunable's value comes from, and its bounds. */
export interface TunableState {
  value: number
  source: 'custom' | 'default'
  default: number
  min: number
  max: number
}

export interface SourceStatus {
  enabled: boolean
  last_run: FetchRun | null
  /** Whether the scheduler would run it now. */
  due: boolean
  next_due_at: string | null
  scheduled: boolean
  /** Apify cost of one run at the settings in force (an estimate), and of one run a day for a month. */
  estimated_cost_per_run_usd?: number
  estimated_cost_per_month_usd?: number
}

/** A block of the effective payload the server could not assemble: the others are still there. */
export interface Unavailable {
  error: 'unavailable'
}

/** The value of a block, or undefined when the server reported it unavailable (or it is not loaded). */
export function available<T extends object>(block: T | Unavailable | undefined): T | undefined {
  return block && !('error' in block) ? block : undefined
}

/** The LinkedIn post queries: the saved ones, the ones that will really be sent and how they were chosen. */
export interface PostQueriesState {
  saved: string[]
  effective: string[]
  derived: boolean
  skipped_invalid: unknown[]
}

/** What the serializers enforce on the blocked lists and the post queries (the server sends them). */
export interface RulesLimits {
  blocked_max_entries: number
  blocked_min_phrase_chars: number
  blocked_min_company_chars: number
  blocked_max_chars: number
  post_queries_max: number
  post_query_max_chars: number
}

export interface EffectiveRules extends RulesFields {
  /** Visible rows the exclusion rules dismissed: what "restore" would bring back. */
  rule_dismissed_count: number
}

/** `GET /opportunities/preferences/effective/`: every parameter in force, read-only. Never holds a secret. */
export interface EffectivePreferences {
  search: Block<{
    keywords: string[]
    post_queries: PostQueriesState
    linkedin_keywords: string[]
    linkedin_location: string
    work_modes: WorkMode[]
    countries: string[]
    seniorities: Seniority[]
    min_salary_usd: number | null
    enabled: boolean
  }>
  rules: Block<EffectiveRules>
  rules_limits: Block<RulesLimits>
  tunables: Block<Record<TunableName, TunableState>>
  sources: Block<Record<SourceKey, SourceStatus>>
  limits: Block<{
    editable: false
    apify: {
      monthly_budget_usd: number
      month_spend_usd: number
      items: { linkedin: { used: number; cap: number }; linkedin_post: { used: number; cap: number } }
      price_per_job_usd: number
      price_per_post_usd: number
      posts_source_enabled: boolean
      /** The cost of one run a day for a month, both Apify sources together (an estimate). */
      estimated_cost_per_month_usd?: number
    }
    ai: { model: string; daily_cap_usd: number; spent_today_usd: number; posts_max_analyses_per_run: number }
    fetch_interval_hours: number
    manual_cooldown_minutes: number
    failure_backoff_minutes: number
    timeouts: { run_timeout_seconds: number; scheduled_timeout_seconds: number; keyword_timeout_seconds: number; manual_budget_seconds: number }
  }>
  /** Only whether each secret is set, never its value. */
  credentials: Block<{ apify_token_configured: boolean; anthropic_key_configured: boolean }>
}

type Block<T> = T | Unavailable

/** The candidate rules of a preview or an apply: omitted fields use the saved value. */
export type RulesCandidate = Partial<RulesFields>

export interface RulesTally {
  by_rule: Partial<Record<RuleCode, number>>
  by_source: Partial<Record<SourceKey, number>>
  by_kind: Partial<Record<OpportunityKind, number>>
  scanned: number
  truncated: boolean
}

export interface RulesPreview extends RulesTally {
  affected: number
  /** Up to 20 of the matching rows. */
  samples: { id: Id; title: string; source: SourceKey; kind: OpportunityKind; rule: RuleCode; evidence: string }[]
}

export interface RulesApplyResult extends RulesTally {
  dismissed: number
}

/** An apply carries the `affected` number of the preview it confirms. */
export type RulesApplyRequest = RulesCandidate & { confirm_count: number }

export interface RulesUndoResult {
  restored: number
  by_rule: Partial<Record<RuleCode, number>>
}

export type { Ordering } from './ordering'
