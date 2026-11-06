import type { Id, Paginated } from '../../../shared/api'
import type { SalaryRange } from '../../applications'
import type { ScoreThresholds } from './score'

export type OpportunityStatus = 'new' | 'saved' | 'dismissed' | 'applied'
export const OPPORTUNITY_STATUSES: readonly OpportunityStatus[] = ['new', 'saved', 'dismissed', 'applied']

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
  source: 'getonboard'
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
  dismiss_reason: string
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
  high_score_count: number
  error_code: RunErrorCode
  error: string
  /** After a 429: the scheduler does not try again before this. */
  retry_at: string | null
}

export interface OpportunitySummary {
  counts: Record<OpportunityStatus, number>
  latest_run: FetchRun | null
  /** The rule scores at which a match counts as high (rings the bell) or medium. */
  score_thresholds: ScoreThresholds
  ai: { model: string; daily_cap_usd: number; spent_today_usd: number }
}

export interface SearchPreferences {
  keywords: string[]
  work_modes: WorkMode[]
  countries: string[]
  min_salary_usd: number | null
  seniorities: Seniority[]
  enabled: boolean
  /** The values `countries` accepts (read-only). */
  geography_options: string[]
}

export type PreferencesInput = Omit<SearchPreferences, 'geography_options'>

export type Ordering = '-score' | '-published_at'
