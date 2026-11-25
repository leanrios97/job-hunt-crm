import { dependsOn, type Id } from '../../shared/api'

declare module '../../shared/api/invalidation' {
  interface InvalidationSources {
    /** Any write in the content module: projects, accounts, topics, ideas, pieces, variants or metrics. */
    'content:any': true
    /** A Claude idea suggestion ran: new ideas, and its tokens were recorded by the usage module. */
    'content:ai': true
  }
}

/** Query-key roots, one per resource. Distinct roots keep a deleted record's skip rule exact. */
export const ROOTS = {
  projects: 'content-projects',
  accounts: 'content-accounts',
  topics: 'content-topics',
  ideas: 'content-ideas',
  pieces: 'content-pieces',
  variants: 'content-variants',
  metrics: 'content-metrics',
  roadmap: 'content-roadmap',
  ai: 'content-ai',
} as const

/** The weekly roadmap; no week means the current one. */
export const roadmapKey = (week: string | undefined) => [ROOTS.roadmap, week ?? 'current'] as const

/** Project-scoped reads live under the projects root, so deleting a project skips them too. */
export const publishedKey = (projectId: Id) => [ROOTS.projects, 'published', projectId] as const
export const topicSummaryKey = (projectId: Id) => [ROOTS.projects, 'topic-summary', projectId] as const

// Everything in the module derives from the same records (a piece shows its topic, the roadmap
// its projects, the summary its variants...): any content write refreshes all of it.
dependsOn(
  'content:any',
  Object.values(ROOTS).map((root) => [root]),
)

/** Today's AI spend and what is left of the daily cap. */
export const aiBudgetKey = () => [ROOTS.ai, 'budget'] as const

// A suggestion adds ideas and spends budget.
dependsOn('content:ai', [[ROOTS.ideas], [ROOTS.ai]])
