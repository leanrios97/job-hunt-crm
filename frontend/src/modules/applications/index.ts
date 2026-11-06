// Public API of the applications module: job applications, their timeline and files.
// Side effect: registers what application reads derive from (catalogs, stale threshold) in
// the invalidation registry. It must run before any query does, so it lives here, where
// every user of the module enters, and not in a file a consumer might not import.
import './keys'

// Pages, lazy-loaded by the router.
export { ApplicationDetailPage } from './ui/detail/ApplicationDetailPage'
export { ApplicationFormPage } from './ui/form/ApplicationFormPage'
export { ApplicationsPage } from './ui/list/ApplicationsPage'

// Views and reads other pages embed. The table and the event list serve legacy pages
// (dashboard, company and contact pages) until those migrate and can compose them anew.
export { NextActionIndicator, StaleIndicator, StatusBadge } from './ui/badges/StatusBadge'
export { EventList } from './ui/events/EventTimeline'
export { ApplicationsTable } from './ui/list/ApplicationsTable'
export { useApplications } from './hooks'

// The backend's max_length of a position title (the prospect conversion asks for one).
export { POSITION_TITLE_MAX_LENGTH } from './model/form'

// The posted salary range as the detail page shows it (the opportunities inbox reuses it).
export { formatSalaryRange, type SalaryRange } from './model/posting'

export type { ApplicationEvent, ApplicationStatus, Attachment, JobApplication } from './model/types'
