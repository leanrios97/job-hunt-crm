import { http, type Id } from '../../shared/api'
import { buildQuery } from '../../shared/lib'
import type { ApplyResult, FetchRun, Opportunity, OpportunityPage, OpportunitySummary, PreferencesInput, SearchPreferences } from './model/types'

const BASE = '/opportunities/'

/** HTTP adapter for `/api/opportunities/`. */
export const opportunitiesApi = {
  list: (params: Record<string, string>) => http.get<OpportunityPage>(`${BASE}${buildQuery(params)}`),
  summary: () => http.get<OpportunitySummary>(`${BASE}summary/`),
  preferences: () => http.get<SearchPreferences>(`${BASE}preferences/`),
  savePreferences: (prefs: PreferencesInput) => http.put<SearchPreferences>(`${BASE}preferences/`, prefs),
  run: () => http.post<FetchRun>(`${BASE}run/`, {}),
  save: (id: Id) => http.post<Opportunity>(`${BASE}${id}/save/`, {}),
  restore: (id: Id) => http.post<Opportunity>(`${BASE}${id}/restore/`, {}),
  dismiss: (id: Id, reason: string) => http.post<Opportunity>(`${BASE}${id}/dismiss/`, { reason }),
  apply: (id: Id) => http.post<ApplyResult>(`${BASE}${id}/apply/`, {}),
  analyze: (id: Id) => http.post<Opportunity>(`${BASE}${id}/analyze/`, {}),
}
