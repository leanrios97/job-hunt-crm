import { createQueryKeys, dependsOn, type ListParams } from '../../shared/api'

declare module '../../shared/api/invalidation' {
  interface InvalidationSources {
    /** Any prospect write: CRUD, a transition, a timeline note or a conversion. */
    'prospects:any': true
  }
}

export const prospectKeys = createQueryKeys<ListParams>('prospects')

/** A prospect's timeline: under the prospect, so a delete skips it with the detail. */
export const prospectEventsKey = (id: number) => prospectKeys.scope('events', id)

// A prospect shows its linked application's title (and the conversion that created it).
dependsOn('applications:any', [prospectKeys.all])
