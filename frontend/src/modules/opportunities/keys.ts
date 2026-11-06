import { createQueryKeys, dependsOn } from '../../shared/api'

declare module '../../shared/api/invalidation' {
  interface InvalidationSources {
    /** Any opportunity write or search run: statuses, new rows, the last run. */
    'opportunities:any': true
    /** A Claude analysis ran: its tokens were recorded in the usage module. */
    'opportunities:analysis': true
  }
}

export const opportunityKeys = {
  ...createQueryKeys<Record<string, string>>('opportunities'),
  summary: () => ['opportunities', 'summary'] as const,
  preferences: () => ['opportunities', 'preferences'] as const,
}

// The list, the per-status counts and the last run all change with any write or run.
dependsOn('opportunities:any', [opportunityKeys.all])
