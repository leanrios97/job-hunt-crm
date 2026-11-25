// Public API of the assistant module: the floating chat, its event bus and the chat pieces
// the interview module shares (SSE reader, error codes, files, message rendering).
import './keys' // declares the source the module publishes (assistant:turn)

export { AssistantBubble } from './ui/AssistantBubble'
export { MAX_MESSAGE_LENGTH } from './model/limits'
export { ATTACH_ICON, CLOSE_ICON, ChatFileChip, ChatIcon, ChatMessageItem } from './ui/ChatParts'
export { CHAT_ACCEPT, MAX_PER_MESSAGE } from './model/attachments'
export { errorCodeForResponse } from './model/errors'
export { readSseStream } from './model/sse'
export type { AssistantEvent, SseEvent } from './model/sse'
export { conversationDeleted, newConversation, openConversation, onConversationDeleted, onNewConversation, onOpenConversation } from './model/assistantEvents'
export type { ChatAttachment, ChatMessage } from './useAssistantChat'
export { useChatFiles } from './useChatFiles'
