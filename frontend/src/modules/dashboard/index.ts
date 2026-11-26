// Public API of the dashboard module: the home page (counts, next steps, prospects).
import './keys' // registers what dashboard reads derive from

// Page, lazy-loaded by the router.
export { DashboardPage } from './ui/DashboardPage'
export type { Dashboard } from './model/types'
export { dashboardKeys } from './keys'
// The dashboard counts, also read by the app shell's stage strip.
export { useDashboard } from './hooks'
