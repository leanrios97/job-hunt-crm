import type { Announcements, UniqueIdentifier } from '@dnd-kit/core'
import { buildAnnouncements as buildBoardAnnouncements, type Translate } from '../../../../shared/dnd'
import i18n from '../../../../shared/i18n'

/** Screen-reader messages for drag and drop, in the active UI language. */
export function buildAnnouncements(titleOf: (id: UniqueIdentifier) => string, statusLabel: (status: string) => string): Announcements {
  return buildBoardAnnouncements({
    t: i18n.t as unknown as Translate,
    keyPrefix: 'board.announce',
    titleOf,
    columnLabel: statusLabel,
    columnParam: 'status',
  })
}
