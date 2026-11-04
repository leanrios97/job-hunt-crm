// Public API of the companies module (minimal for now: its pages are still legacy, in pages/).
// Side effect: registers what company reads derive from (see keys.ts and shared/api/invalidation.ts).
import './keys'

export { companies } from './hooks'
export type { Company } from './model/types'
export { QuickAddCompany } from './ui/QuickAddCompany'
