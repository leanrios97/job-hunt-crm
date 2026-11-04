import { createQueryKeys, dependsOn, type ListParams } from '../../shared/api'

/** Company reads (the `companies` resource in hooks.ts is built on this root). */
export const companyKeys = createQueryKeys<ListParams>('companies')

// The list counts applications per company; a company page lists them.
dependsOn('applications:any', [companyKeys.all])
