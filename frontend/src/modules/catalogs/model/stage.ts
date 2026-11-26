/**
 * Pipeline stages: the visual skeleton of the app (stage strip, funnel, row accents). Statuses are
 * an editable catalog, so each one is mapped onto a fixed stage that owns the color ramp and glyph.
 */
export type Stage = 'draft' | 'applied' | 'review' | 'interview' | 'test' | 'offer' | 'noreply' | 'closed'

/** The forward path, in order. */
export const FUNNEL_STAGES = ['draft', 'applied', 'review', 'interview', 'test', 'offer'] as const satisfies readonly Stage[]

/** Out of the active flow: still tracked, no longer moving. */
export const OFF_FLOW_STAGES = ['noreply', 'closed'] as const satisfies readonly Stage[]

export const ALL_STAGES: readonly Stage[] = [...FUNNEL_STAGES, ...OFF_FLOW_STAGES]

const BUILTIN_STAGE: Record<string, Stage> = {
  draft: 'draft',
  applied: 'applied',
  in_review: 'review',
  interviewing: 'interview',
  technical_test: 'test',
  offer: 'offer',
  hired: 'offer',
  ghosted: 'noreply',
  rejected: 'closed',
  withdrawn: 'closed',
}

interface StatusFlags {
  is_closed?: boolean
}

/** The stage a status belongs to. A custom status is closed or, by default, just applied. */
export function stageOf(status: string, item?: StatusFlags): Stage {
  return BUILTIN_STAGE[status] ?? (item?.is_closed ? 'closed' : 'applied')
}

export interface StageCount {
  count: number
  /** The status keys this stage covers in the counts, sorted (to filter by the stage). */
  statuses: string[]
}

/** Status counts (`/api/dashboard/` `status_counts`) folded into stage counts. */
export function stageCounts(
  statusCounts: Record<string, number>,
  catalog: readonly ({ value: string } & StatusFlags)[] = [],
): Record<Stage, StageCount> {
  const result = Object.fromEntries(ALL_STAGES.map((stage) => [stage, { count: 0, statuses: [] as string[] }])) as Record<
    Stage,
    StageCount
  >
  for (const [status, count] of Object.entries(statusCounts)) {
    const stage = stageOf(
      status,
      catalog.find((item) => item.value === status),
    )
    result[stage].count += count
    result[stage].statuses.push(status)
  }
  for (const stage of ALL_STAGES) result[stage].statuses.sort()
  return result
}
