import type { ChatMessage } from '../useAssistantChat'

/** A saved conversation to show in the assistant and continue on its own thread. */
export interface OpenConversationRequest {
  threadId: string
  messages: ChatMessage[]
}

type Listener = (request: OpenConversationRequest) => void

// The bubble is mounted once in the Layout, so a module-level channel is enough: pages
// ask it to open a conversation without owning (or remounting) the chat state.
const listeners = new Set<Listener>()

export function openConversation(request: OpenConversationRequest) {
  listeners.forEach((listener) => listener(request))
}

/** Subscribes to open requests; returns the unsubscribe function. */
export function onOpenConversation(listener: Listener) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

const newListeners = new Set<() => void>()

/** Asks the assistant to open on a fresh thread (the row is listed once its first turn is saved). */
export function newConversation() {
  newListeners.forEach((listener) => listener())
}

export function onNewConversation(listener: () => void) {
  newListeners.add(listener)
  return () => {
    newListeners.delete(listener)
  }
}

const deletedListeners = new Set<(threadId: string) => void>()

/** A conversation was deleted: the assistant drops it if it is the one on screen. */
export function conversationDeleted(threadId: string) {
  deletedListeners.forEach((listener) => listener(threadId))
}

export function onConversationDeleted(listener: (threadId: string) => void) {
  deletedListeners.add(listener)
  return () => {
    deletedListeners.delete(listener)
  }
}
