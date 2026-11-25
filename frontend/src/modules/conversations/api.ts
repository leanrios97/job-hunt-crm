import { http, type Paginated } from '../../shared/api'
import { buildQuery, type QueryValue } from '../../shared/lib'
import type { Conversation, ConversationDetail, ConversationLinks } from './model/types'

const PATH = '/assistant/conversations'
const conversationPath = (threadId: string) => `${PATH}/${encodeURIComponent(threadId)}/`

export type ConversationParams = Record<string, QueryValue>

export function listConversations(params: ConversationParams) {
  return http.get<Paginated<Conversation>>(`${PATH}/${buildQuery(params)}`)
}

/** One conversation with its history (read on demand, right before opening it). */
export function fetchConversation(threadId: string) {
  return http.get<ConversationDetail>(conversationPath(threadId))
}

export function patchConversation(threadId: string, data: Partial<Pick<Conversation, 'title'> & ConversationLinks>) {
  return http.patch<Conversation>(conversationPath(threadId), data)
}

export function removeConversation(threadId: string) {
  return http.delete(conversationPath(threadId))
}
