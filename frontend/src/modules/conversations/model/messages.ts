import type { ChatMessage } from '../../assistant'
import type { ConversationMessage } from './types'

/** The saved history as the assistant chat shows it (fresh client ids, attachments reduced to what the chat needs). */
export function toChatMessages(messages: ConversationMessage[]): ChatMessage[] {
  return messages.map((message) => ({
    id: crypto.randomUUID(),
    role: message.role,
    text: message.text,
    ...(message.attachments.length > 0 && { attachments: message.attachments.map(({ id, name }) => ({ id, name })) }),
  }))
}
