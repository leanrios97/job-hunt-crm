import type { OpportunityStatus } from './types'

/** What a card offers, in the order its buttons show. */
export type OpportunityAction = 'apply' | 'save' | 'dismiss' | 'restore' | 'viewApplication' | 'analyze'

const ORDER: readonly OpportunityAction[] = ['apply', 'save', 'dismiss', 'restore', 'viewApplication', 'analyze']

/**
 * The actions an opportunity allows. Mirrors backend opportunities/service.py TRANSITIONS
 * and apply(): an applied opportunity whose application was deleted (`hasApplication`
 * false) can be restored or applied again. Dismissed ones are not analyzed.
 */
export function availableActions(status: OpportunityStatus, hasApplication: boolean): OpportunityAction[] {
  const lostApplication = status === 'applied' && !hasApplication
  const allowed = new Set<OpportunityAction>()
  if (status === 'new' || status === 'saved' || lostApplication) allowed.add('apply')
  if (status === 'new' || status === 'dismissed') allowed.add('save')
  if (status === 'new' || status === 'saved') allowed.add('dismiss')
  if (status === 'saved' || status === 'dismissed' || lostApplication) allowed.add('restore')
  if (status === 'applied' && hasApplication) allowed.add('viewApplication')
  if (status !== 'dismissed') allowed.add('analyze')
  return ORDER.filter((action) => allowed.has(action))
}
