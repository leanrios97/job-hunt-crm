import { createQueryKeys, dependsOn, type ListParams } from '../../shared/api'

declare module '../../shared/api/invalidation' {
  interface InvalidationSources {
    /** Any application write, its timeline included (status, next step, contact dates). */
    'applications:any': true
  }
}

export const applicationKeys = createQueryKeys<ListParams>('applications')
export const eventKeys = createQueryKeys<ListParams>('events')
export const attachmentKeys = createQueryKeys<ListParams>('attachments')

// Status flags and the stale threshold decide `is_stale` and the status labels and colors;
// sources and stages are filtered and shown on every row.
dependsOn(['catalogs:statuses', 'catalogs:sources', 'catalogs:stages', 'settings:staleDays'], [applicationKeys.all])
