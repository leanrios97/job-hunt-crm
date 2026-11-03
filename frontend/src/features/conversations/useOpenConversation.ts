import { useMutation } from '@tanstack/react-query'
import { fetchConversation } from '../../api/hooks'
import type { ConversationMessage } from '../../api/types'
import { openConversation } from '../../components/assistant/assistantEvents'
import type { ChatMessage } from '../../components/assistant/useAssistantChat'

export function toChatMessages(messages: ConversationMessage[]): ChatMessage[] {
  return messages.map((message) => ({
    id: crypto.randomUUID(),
    role: message.role,
    text: message.text,
    ...(message.attachments.length > 0 && { attachments: message.attachments.map(({ id, name }) => ({ id, name })) }),
  }))
}

/** The row is listed but its thread has no checkpoints left: there is nothing to continue. */
export class NoHistoryError extends Error {
  constructor() {
    super('The conversation has no saved history.')
    this.name = 'NoHistoryError'
  }
}

/** Reads a conversation's history and shows it in the assistant, where it can be continued. */
export function useOpenConversation() {
  return useMutation({
    mutationFn: async (threadId: string) => {
      const detail = await fetchConversation(threadId)
      if (!detail.has_history) throw new NoHistoryError()
      return detail
    },
    // The button explains failures inline (e.g. a conversation without history).
    meta: { errorMessage: false },
    onSuccess: (detail) => openConversation({ threadId: detail.thread_id, messages: toChatMessages(detail.messages) }),
  })
}
