import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { invalidateFor, type Id } from '../../shared/api'
import { mutationMeta } from '../../shared/feedback'
import type { TranslationKey } from '../../shared/i18n'
import { opportunitiesApi } from './api'
import { opportunityKeys } from './keys'
import type { DismissCategory, PreferencesInput, RulesApplyRequest, RulesCandidate, SourceKey } from './model/types'

/** One page of the inbox (`status`, `kind`, `source`, `ordering`, `page`). */
export function useOpportunities(params: Record<string, string>) {
  return useQuery({
    queryKey: opportunityKeys.list(params),
    queryFn: () => opportunitiesApi.list(params),
    // Switching tabs or pages keeps the previous cards on screen instead of flashing skeletons.
    placeholderData: keepPreviousData,
  })
}

/** Counts per status (narrowed by `source`), the last runs and the AI spend of today. */
export function useOpportunitySummary(params: Record<string, string> = {}) {
  return useQuery({
    queryKey: opportunityKeys.summary(params),
    queryFn: () => opportunitiesApi.summary(params),
    // Changing the source filter keeps the previous counts on the tabs instead of blanking them.
    placeholderData: keepPreviousData,
  })
}

/** The dismissals dashboard for `from`, `to` and `source` (empty values are not sent). */
export function useDismissalInsights(params: Record<string, string>) {
  return useQuery({
    queryKey: opportunityKeys.dismissalInsights(params),
    queryFn: () => opportunitiesApi.dismissalInsights(params),
    // Changing a filter keeps the previous charts on screen instead of flashing the loader.
    placeholderData: keepPreviousData,
  })
}

export function useSearchPreferences() {
  return useQuery({ queryKey: opportunityKeys.preferences(), queryFn: opportunitiesApi.preferences })
}

export function useSaveSearchPreferences() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (prefs: PreferencesInput) => opportunitiesApi.savePreferences(prefs),
    onSuccess: (saved) => {
      qc.setQueryData(opportunityKeys.preferences(), saved)
      // The tunables' sources, the queries that will be sent and the rules in force changed with it.
      return qc.invalidateQueries({ queryKey: opportunityKeys.effective() })
    },
    meta: mutationMeta('toasts.opportunityPreferencesSaved', { inlineFieldErrors: true }),
  })
}

/** The parameters in force right now: effective values, sources, limits and credential flags (booleans only). */
export function useEffectivePreferences() {
  return useQuery({ queryKey: opportunityKeys.effective(), queryFn: opportunitiesApi.effective })
}

/** "Preview effect": read-only. The caller shows loading and errors next to the button. */
export function useRulesPreview() {
  return useMutation({
    mutationFn: (candidate: RulesCandidate) => opportunitiesApi.previewRules(candidate),
    meta: mutationMeta(undefined, { silentError: true }),
  })
}

/** "Dismiss matching now": dismisses rows, so the inbox and its counts refresh. Preferences are untouched. */
export function useApplyRules() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (request: RulesApplyRequest) => opportunitiesApi.applyRules(request),
    onSuccess: () => invalidateFor(qc, 'opportunities:any'),
    meta: mutationMeta(undefined, { silentError: true }),
  })
}

/** "Restore rows dismissed by rules": brings back every rule-dismissed row, so the inbox and its counts refresh. */
export function useUndoRules() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: () => opportunitiesApi.undoRules(),
    onSuccess: () => invalidateFor(qc, 'opportunities:any'),
    meta: mutationMeta(undefined, { silentError: true }),
  })
}

/** "Search now" in the chosen sources (all when omitted): waits for the whole run. The caller reports the result. */
export function useRunSearch() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (sources?: readonly SourceKey[]) => opportunitiesApi.run(sources),
    onSettled: () => invalidateFor(qc, 'opportunities:any'),
    meta: mutationMeta(undefined, { silentError: true }),
  })
}

type StatusAction = 'save' | 'restore' | 'dismiss'

const ACTION_TOASTS: Record<StatusAction, TranslationKey> = {
  save: 'toasts.opportunitySaved',
  restore: 'toasts.opportunityRestored',
  dismiss: 'toasts.opportunityDismissed',
}

/** Save, restore or dismiss (a dismissal needs its category; the note is optional). */
export function useOpportunityStatus(action: StatusAction) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, category = 'other', note = '' }: { id: Id; category?: DismissCategory; note?: string }) =>
      action === 'dismiss' ? opportunitiesApi.dismiss(id, category, note) : opportunitiesApi[action](id),
    onSuccess: () => invalidateFor(qc, 'opportunities:any'),
    meta: mutationMeta(ACTION_TOASTS[action]),
  })
}

/**
 * Creates a draft application from the posting, or links the one already tracking its URL:
 * applications refresh too. The caller reports which one happened (`already_tracked`).
 */
export function useApplyOpportunity() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: Id) => opportunitiesApi.apply(id),
    onSuccess: () => Promise.all([invalidateFor(qc, 'opportunities:any'), invalidateFor(qc, 'applications:any')]),
    meta: mutationMeta(),
  })
}

/** The on-demand Claude analysis. Errors (cap reached, no key) are shown on the card. */
export function useAnalyzeOpportunity() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: Id) => opportunitiesApi.analyze(id),
    // A failed answer may still have been billed, so the usage report refreshes either way.
    onSettled: () => Promise.all([invalidateFor(qc, 'opportunities:any'), invalidateFor(qc, 'opportunities:analysis')]),
    meta: mutationMeta(undefined, { silentError: true }),
  })
}
