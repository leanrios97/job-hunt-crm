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
  /** Counts for the inbox; with the `source` filter they narrow like the list does. */
  summary: (params: Record<string, string> = {}) =>
    (Object.values(params).some(Boolean) ? (['opportunities', 'summary', params] as const) : (['opportunities', 'summary'] as const)),
  preferences: () => ['opportunities', 'preferences'] as const,
  /** The parameters in force (read-only), refreshed whenever the preferences change. */
  effective: () => ['opportunities', 'preferences', 'effective'] as const,
  /** The dismissals dashboard; under `all`, so any dismissal or restore refreshes it. */
  dismissalInsights: (params: Record<string, string>) => ['opportunities', 'dismissals', 'insights', params] as const,
}

// The list, the per-status counts and the last run all change with any write or run.
dependsOn('opportunities:any', [opportunityKeys.all])
