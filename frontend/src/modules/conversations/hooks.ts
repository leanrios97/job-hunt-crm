import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { openConversation } from '../assistant'
import { fetchConversation, listConversations, patchConversation, removeConversation, type ConversationParams } from './api'
import { conversationKeys } from './keys'
import { toChatMessages } from './model/messages'
import type { Conversation, ConversationLinks } from './model/types'

/** Assistant conversations, most recent activity first (filters: search, application, company, contact). */
export function useConversations(params: ConversationParams = {}) {
  return useQuery({
    queryKey: conversationKeys.list(params),
    queryFn: () => listConversations(params),
    placeholderData: keepPreviousData,
  })
}

export function useUpdateConversation() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ threadId, data }: { threadId: string; data: Partial<Pick<Conversation, 'title'> & ConversationLinks> }) =>
      patchConversation(threadId, data),
    onSuccess: () => qc.invalidateQueries({ queryKey: conversationKeys.all }),
    meta: { successMessage: 'toasts.conversationUpdated', inlineFieldErrors: true },
  })
}

/** `onDeleted` runs before the lists refetch (e.g. to leave a page the delete emptied). */
export function useDeleteConversation(onDeleted?: () => void) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (threadId: string) => removeConversation(threadId),
    onSuccess: () => {
      onDeleted?.()
      return qc.invalidateQueries({ queryKey: conversationKeys.all })
    },
    // The confirmation dialog explains failures itself (e.g. a reply still streaming).
    meta: { successMessage: 'toasts.conversationDeleted', silentError: true },
  })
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
    meta: { silentError: true },
    onSuccess: (detail) => openConversation({ threadId: detail.thread_id, messages: toChatMessages(detail.messages) }),
  })
}
