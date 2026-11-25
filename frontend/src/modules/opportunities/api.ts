import { http, type Id } from '../../shared/api'
import { buildQuery } from '../../shared/lib'
import type { DismissalInsights } from './model/dismissals'
import type {
  ApplyResult,
  EffectivePreferences,
  Opportunity,
  OpportunityPage,
  OpportunitySummary,
  PreferencesInput,
  RulesApplyRequest,
  RulesApplyResult,
  RulesCandidate,
  RulesPreview,
  RulesUndoResult,
  RunResult,
  SearchPreferences,
  SourceKey,
  DismissCategory,
} from './model/types'

const BASE = '/opportunities/'

/** HTTP adapter for `/api/opportunities/`. */
export const opportunitiesApi = {
  list: (params: Record<string, string>) => http.get<OpportunityPage>(`${BASE}${buildQuery(params)}`),
  summary: (params: Record<string, string> = {}) => http.get<OpportunitySummary>(`${BASE}summary/${buildQuery(params)}`),
  preferences: () => http.get<SearchPreferences>(`${BASE}preferences/`),
  savePreferences: (prefs: PreferencesInput) => http.put<SearchPreferences>(`${BASE}preferences/`, prefs),
  /** Every parameter in force, with where it comes from (read-only). */
  effective: () => http.get<EffectivePreferences>(`${BASE}preferences/effective/`),
  /** What the candidate rules would dismiss among the new rows. Writes nothing. */
  previewRules: (candidate: RulesCandidate) => http.post<RulesPreview>(`${BASE}rules/preview/`, candidate),
  /** Dismisses what the candidate rules match now; `confirm_count` is the preview's `affected`. Does not save the preferences. */
  applyRules: (request: RulesApplyRequest) => http.post<RulesApplyResult>(`${BASE}rules/apply/`, request),
  /** Restores every row the exclusion rules dismissed and exempts it from the rules. */
  undoRules: () => http.post<RulesUndoResult>(`${BASE}rules/undo/`, {}),
  /** `sources` omitted: every source (the backend's default). */
  run: (sources?: readonly SourceKey[]) => http.post<RunResult>(`${BASE}run/`, sources ? { sources } : {}),
  save: (id: Id) => http.post<Opportunity>(`${BASE}${id}/save/`, {}),
  restore: (id: Id) => http.post<Opportunity>(`${BASE}${id}/restore/`, {}),
  /** A user dismissal: the category is required, the note optional. */
  dismiss: (id: Id, category: DismissCategory, note: string) => http.post<Opportunity>(`${BASE}${id}/dismiss/`, { category, note }),
  /** Why postings get dismissed (`from`, `to` as YYYY-MM-DD, `source`). Read-only. */
  dismissalInsights: (params: Record<string, string>) => http.get<DismissalInsights>(`${BASE}dismissals/insights/${buildQuery(params)}`),
  apply: (id: Id) => http.post<ApplyResult>(`${BASE}${id}/apply/`, {}),
  analyze: (id: Id) => http.post<Opportunity>(`${BASE}${id}/analyze/`, {}),
}
