// Public API of the prospects module: cold outreach to companies without a posting.
// Side effect: registers what prospect reads derive from (see keys.ts).
import './keys'

// Pages, as loaders. The navbar bell imports this index eagerly, so exporting the page
// components themselves would pull them into the entry chunk; the router calls these.
export const prospectPages = {
  list: () => import('./ui/list/ProspectsPage').then((m) => m.ProspectsPage),
  detail: () => import('./ui/detail/ProspectDetailPage').then((m) => m.ProspectDetailPage),
  form: () => import('./ui/form/ProspectFormPage').then((m) => m.ProspectFormPage),
}

// What the bell shows for a due follow-up.
export { nextActionLabel as prospectNextActionLabel, prospectWho } from './model/followUp'

export type { Prospect, ProspectChannel, ProspectCloseReason, ProspectSegment, ProspectStatus } from './model/types'
export { PROSPECT_CLOSE_REASONS, PROSPECT_STATUSES } from './model/types'
