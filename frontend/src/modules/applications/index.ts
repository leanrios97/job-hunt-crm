// Public API of the applications module: job applications, their timeline and files.
import './keys' // registers what applications derive from (catalogs, stale threshold)

// Pages, lazy-loaded by the router.
export { ApplicationDetailPage } from './ui/detail/ApplicationDetailPage'
export { ApplicationFormPage } from './ui/form/ApplicationFormPage'
export { ApplicationsPage } from './ui/list/ApplicationsPage'

// Reads and views other pages embed (dashboard, company and contact pages, prospects).
export { NextActionIndicator, StaleIndicator, StatusBadge } from './ui/badges/StatusBadge'
export { EventList } from './ui/events/EventTimeline'
export { ApplicationsTable } from './ui/list/ApplicationsTable'
export { useApplications } from './hooks'

export type { ApplicationEvent, ApplicationStatus, Attachment, JobApplication } from './model/types'
