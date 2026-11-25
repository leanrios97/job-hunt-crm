// Public API of the companies module (the detail page composes other modules and lives in pages/).
// Side effect: registers what company reads derive from (see keys.ts and shared/api/invalidation.ts).
import './keys'

export { companies } from './hooks'
export type { Company } from './model/types'
export { CompaniesPage } from './ui/CompaniesPage'
export { CompanyForm } from './ui/CompanyForm'
export { QuickAddCompany } from './ui/QuickAddCompany'
