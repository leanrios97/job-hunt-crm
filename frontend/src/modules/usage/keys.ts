import { dependsOn } from '../../shared/api'

declare module '../../shared/api/invalidation' {
  interface InvalidationSources {
    /** A new price version: every cost on screen is recomputed from the price table. */
    'usage:prices': true
  }
}

export const usageKeys = {
  all: ['usage'] as const,
  summaries: () => ['usage', 'summary'] as const,
  summary: (params: Record<string, string>) => ['usage', 'summary', params] as const,
  prices: () => ['usage', 'prices'] as const,
}

// Costs are derived from the price versions, never stored.
dependsOn('usage:prices', [usageKeys.summaries(), usageKeys.prices()])

// Each assistant turn records its billed calls before it reports the turn as over.
dependsOn('assistant:turn', [usageKeys.summaries()])
