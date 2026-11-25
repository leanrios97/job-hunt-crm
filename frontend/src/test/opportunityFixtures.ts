import { MAX_ENGLISH_LEVELS } from '../modules/opportunities/model/english'
import type { EffectivePreferences, FetchRun, SearchPreferences } from '../modules/opportunities/model/types'

/** The preferences as the API returns them, with the English rule of the motivating case (max A2). */
export function makePreferences(extra: Partial<SearchPreferences> = {}): SearchPreferences {
  return {
    keywords: ['python'],
    post_queries: ['hiring python'],
    work_modes: [],
    countries: [],
    min_salary_usd: null,
    seniorities: [],
    enabled: true,
    max_english_level: 'A2',
    english_unspecified: 'allow',
    blocked_phrases: [],
    blocked_companies: [],
    max_age_days: null,
    jobs_limit_per_keyword: 40,
    max_keywords_per_run: null,
    posts_per_query: null,
    posts_max_queries: null,
    geography_options: ['latam'],
    english_level_options: [...MAX_ENGLISH_LEVELS],
    ...extra,
  }
}

/** A FetchRun as the API returns it (a finished, successful LinkedIn run unless `extra` says otherwise). */
export const makeFetchRun = (extra: Partial<FetchRun> = {}): FetchRun => ({
  id: 7,
  source: 'linkedin',
  trigger: 'scheduled',
  started_at: '2026-11-09T10:00:00Z',
  finished_at: '2026-11-09T10:01:00Z',
  ok: true,
  fetched_count: 30,
  new_count: 4,
  filtered_count: 0,
  rejected_by_rule: {},
  high_score_count: 1,
  error_code: '',
  error: '',
  retry_at: null,
  ...extra,
})

/** `GET /opportunities/preferences/effective/` with one custom tunable and a credential flag set. */
export function makeEffective(extra: Partial<EffectivePreferences> = {}): EffectivePreferences {
  return {
    search: {
      keywords: ['python'],
      post_queries: { saved: ['hiring python'], effective: ['hiring python'], derived: false, skipped_invalid: [] },
      linkedin_keywords: ['python'],
      linkedin_location: 'Latin America',
      work_modes: [],
      countries: [],
      seniorities: [],
      min_salary_usd: null,
      enabled: true,
    },
    rules: { max_english_level: 'A2', english_unspecified: 'allow', blocked_phrases: [], blocked_companies: [], rule_dismissed_count: 0 },
    rules_limits: { blocked_max_entries: 50, blocked_min_phrase_chars: 3, blocked_min_company_chars: 2, blocked_max_chars: 80, post_queries_max: 10, post_query_max_chars: 500 },
    tunables: {
      max_age_days: { value: 7, source: 'default', default: 7, min: 1, max: 31 },
      jobs_limit_per_keyword: { value: 40, source: 'custom', default: 25, min: 1, max: 100 },
      max_keywords_per_run: { value: 3, source: 'default', default: 3, min: 1, max: 8 },
      posts_per_query: { value: 20, source: 'default', default: 20, min: 1, max: 30 },
      posts_max_queries: { value: 4, source: 'default', default: 4, min: 1, max: 6 },
    },
    sources: {
      getonboard: { enabled: true, last_run: null, due: true, next_due_at: null, scheduled: true, estimated_cost_per_run_usd: 0, estimated_cost_per_month_usd: 0 },
      linkedin: {
        enabled: true, last_run: makeFetchRun(), due: false, next_due_at: '2026-11-10T10:00:00Z', scheduled: true,
        estimated_cost_per_run_usd: 0.02, estimated_cost_per_month_usd: 0.6,
      },
      linkedin_post: {
        enabled: false, last_run: null, due: false, next_due_at: null, scheduled: true, estimated_cost_per_run_usd: 0.04, estimated_cost_per_month_usd: 1.2,
      },
    },
    limits: {
      editable: false,
      apify: {
        monthly_budget_usd: 5,
        month_spend_usd: 1.25,
        items: { linkedin: { used: 120, cap: 1000 }, linkedin_post: { used: 0, cap: 500 } },
        price_per_job_usd: 0.002,
        price_per_post_usd: 0.004,
        posts_source_enabled: false,
        estimated_cost_per_month_usd: 1.8,
      },
      ai: { model: 'claude-haiku', daily_cap_usd: 0.5, spent_today_usd: 0.1, posts_max_analyses_per_run: 10 },
      fetch_interval_hours: 24,
      manual_cooldown_minutes: 30,
      failure_backoff_minutes: 60,
      timeouts: { run_timeout_seconds: 300, scheduled_timeout_seconds: 600, keyword_timeout_seconds: 120, manual_budget_seconds: 90 },
    },
    credentials: { apify_token_configured: true, anthropic_key_configured: false },
    ...extra,
  }
}
