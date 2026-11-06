import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { invalidateFor, type Id } from '../../shared/api'
import { mutationMeta } from '../../shared/feedback'
import type { TranslationKey } from '../../shared/i18n'
import { opportunitiesApi } from './api'
import { opportunityKeys } from './keys'
import type { PreferencesInput } from './model/types'

/** One page of the inbox (`status`, `ordering`, `page`). */
export function useOpportunities(params: Record<string, string>) {
  return useQuery({
    queryKey: opportunityKeys.list(params),
    queryFn: () => opportunitiesApi.list(params),
    // Switching tabs or pages keeps the previous cards on screen instead of flashing skeletons.
    placeholderData: keepPreviousData,
  })
}

/** Counts per status, the last run and the AI spend of today. */
export function useOpportunitySummary() {
  return useQuery({ queryKey: opportunityKeys.summary(), queryFn: opportunitiesApi.summary })
}

export function useSearchPreferences() {
  return useQuery({ queryKey: opportunityKeys.preferences(), queryFn: opportunitiesApi.preferences })
}

export function useSaveSearchPreferences() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (prefs: PreferencesInput) => opportunitiesApi.savePreferences(prefs),
    onSuccess: (saved) => qc.setQueryData(opportunityKeys.preferences(), saved),
    meta: mutationMeta('toasts.opportunityPreferencesSaved', { inlineFieldErrors: true }),
  })
}

/** "Search now": waits for the whole run. The caller reports the result. */
export function useRunSearch() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: opportunitiesApi.run,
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

/** Save, restore or dismiss (with an optional reason). */
export function useOpportunityStatus(action: StatusAction) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, reason = '' }: { id: Id; reason?: string }) =>
      action === 'dismiss' ? opportunitiesApi.dismiss(id, reason) : opportunitiesApi[action](id),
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
