import { useMutation, useQuery } from '@tanstack/react-query'
import { resource, usePublish, type Id } from '../../shared/api'
import { contentApi } from './api'
import { ROOTS, aiBudgetKey, publishedKey, roadmapKey, topicSummaryKey } from './keys'
import type { Account, ContentProject, Idea, MetricSnapshot, Piece, PlatformVariant, Topic } from './model/types'

// Saves render their errors next to the fields, in Spanish (see model/errors.ts), so the shared
// error toast stays silent for them. Success toasts are raised by the callers.
const options = { source: 'content:any', meta: { save: { silentError: true } } } as const

/** List/detail/save/delete hooks per content resource. */
export const content = {
  projects: resource<ContentProject>('/content/projects', ROOTS.projects, options),
  accounts: resource<Account>('/content/accounts', ROOTS.accounts, options),
  topics: resource<Topic>('/content/topics', ROOTS.topics, options),
  ideas: resource<Idea>('/content/ideas', ROOTS.ideas, options),
  pieces: resource<Piece>('/content/pieces', ROOTS.pieces, options),
  variants: resource<PlatformVariant>('/content/variants', ROOTS.variants, options),
  metrics: resource<MetricSnapshot>('/content/metrics', ROOTS.metrics, options),
}

/** The weekly roadmap across all projects (`week`: any ISO date in it; undefined: this week). */
export function useRoadmap(week: string | undefined) {
  return useQuery({ queryKey: roadmapKey(week), queryFn: () => contentApi.roadmap(week) })
}

/** Published history of a project with the latest metrics of each variant. */
export function usePublished(projectId: Id | undefined) {
  return useQuery({
    queryKey: publishedKey(projectId as Id),
    queryFn: () => contentApi.published(projectId as Id),
    enabled: projectId !== undefined,
  })
}

/** What a project covered per topic and how it performed. */
export function useTopicSummary(projectId: Id | undefined) {
  return useQuery({
    queryKey: topicSummaryKey(projectId as Id),
    queryFn: () => contentApi.topicSummary(projectId as Id),
    enabled: projectId !== undefined,
  })
}

/** Turns an idea into a piece; both the idea and the new piece change, and so do the reports. */
export function useConvertIdea() {
  const publish = usePublish({ keys: [[ROOTS.ideas]], source: 'content:any' })
  return useMutation({
    mutationFn: (id: Id) => contentApi.convertIdea(id),
    onSuccess: () => publish(),
    meta: { silentError: true },
  })
}

/**
 * Atomic "piece + publication + first metrics". Pieces, variants and metrics all change, and
 * so do the reports; accepted ideas are listed too (they may have just been converted).
 */
export function useCreatePublication() {
  const publish = usePublish({ keys: [[ROOTS.pieces]], source: 'content:any' })
  return useMutation({
    mutationFn: (payload: Record<string, unknown>) => contentApi.createPublication(payload),
    onSuccess: () => publish(),
    meta: { silentError: true },
  })
}

/** Today's AI spend against the daily cap. */
export function useAiBudget() {
  return useQuery({ queryKey: aiBudgetKey(), queryFn: () => contentApi.aiBudget() })
}

/**
 * On-demand idea suggestions. New ideas appear in the list, the budget shrinks and the usage
 * module recomputes its costs. Errors are shown by the caller, in Spanish.
 */
export function useSuggestIdeas() {
  const publish = usePublish({ keys: [[ROOTS.ideas], [ROOTS.ai]], source: 'content:ai' })
  return useMutation({
    mutationFn: (projectId: Id) => contentApi.suggestIdeas(projectId),
    onSettled: () => publish(),
    meta: { silentError: true },
  })
}
