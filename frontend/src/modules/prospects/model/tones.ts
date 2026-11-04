import type { StatusColor } from '../../catalogs'
import type { ProspectStatus } from './types'

/**
 * Pipeline colors, from the status palette of the catalogs (statusTone builds the classes),
 * so prospects and applications share one set of badge styles.
 */
export const PROSPECT_STATUS_COLORS: Record<ProspectStatus, StatusColor> = {
  researched: 'slate',
  sent: 'sky',
  follow_up_1: 'indigo',
  follow_up_2: 'violet',
  replied: 'teal',
  call: 'emerald',
  closed: 'zinc',
}
