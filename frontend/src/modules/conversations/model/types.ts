import type { Id } from '../../../shared/api'

/** An assistant thread in the conversations index. */
export interface Conversation {
  id: Id
  thread_id: string
  title: string
  application: Id | null
  application_label: string | null
  company: Id | null
  company_name: string | null
  contact: Id | null
  contact_name: string | null
  created_at: string
  updated_at: string
  last_message_at: string
}

/** What the person saw in the chat: no thinking, tool calls or tool results. */
export interface ConversationMessage {
  role: 'user' | 'assistant'
  text: string
  attachments: { id: Id; name: string; media_type: string }[]
}

export interface ConversationDetail extends Conversation {
  messages: ConversationMessage[]
  /** False when the thread's saved history is gone: there is nothing to open or continue. */
  has_history: boolean
}

export type ConversationLinks = Pick<Conversation, 'application' | 'company' | 'contact'>
