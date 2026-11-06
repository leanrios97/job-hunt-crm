// Public API of the opportunities module: the inbox of postings found by the daily search.
// Side effect: registers what opportunity reads derive from (see keys.ts).
import './keys'

// Pages, as loaders, so a consumer of the dashboard card does not pull the inbox chunk.
export const opportunityPages = {
  inbox: () => import('./ui/InboxPage').then((m) => m.InboxPage),
}

// The dashboard's "new opportunities" stat.
export { NewOpportunitiesCard } from './ui/NewOpportunitiesCard'

export type { Opportunity, OpportunityStatus } from './model/types'
