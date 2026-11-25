import { createQueryKeys, dependsOn, type ListParams } from '../../shared/api'

/** Contact reads (the `contacts` resource in hooks.ts is built on this root). */
export const contactKeys = createQueryKeys<ListParams>('contacts')

// A contact's activity lists their applications with status and is_stale.
dependsOn(['catalogs:statuses', 'settings:staleDays', 'applications:any'], [contactKeys.scope('activity')])
