// Public API of the conversations module: the assistant's saved threads and how they link to records.
import './keys' // registers what conversation reads derive from

export { useConversations, useDeleteConversation, useOpenConversation, useUpdateConversation, NoHistoryError } from './hooks'
export { conversationKeys } from './keys'
export { LINK_FIELDS, TITLE_MAX_LENGTH, type LinkField } from './model/constants'
export type { LinkOptions } from './model/linkOptions'
export type { Conversation, ConversationDetail, ConversationLinks, ConversationMessage } from './model/types'
export { ConversationItem } from './ui/ConversationItem'
export { DeleteConversationDialog } from './ui/DeleteConversationDialog'
export { LinkedConversations } from './ui/LinkedConversations'
