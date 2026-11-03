import type { ConversationLinks } from '../../api/types'

// Keep in sync with assistant/models.py TITLE_MAX_LENGTH (a backend test compares them).
export const TITLE_MAX_LENGTH = 120

/** The records a conversation can be linked to, in the order the UI shows them. */
export type LinkField = keyof ConversationLinks

export const LINK_FIELDS: readonly LinkField[] = ['application', 'company', 'contact']
