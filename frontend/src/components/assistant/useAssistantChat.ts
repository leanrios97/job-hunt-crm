import { useQueryClient } from '@tanstack/react-query'
import { useCallback, useEffect, useRef, useState } from 'react'
import { invalidateFor } from '../../shared/api'
import { errorCodeForResponse, type ErrorCode } from './errors'
import { createSseParser, type AssistantEvent } from './sse'
import type { PageContext } from './usePageContext'

// The assistant is not a module yet, so the source it publishes is declared next to its only
// producer; it moves to the assistant module's keys.ts when that area migrates.
declare module '../../shared/api/invalidation' {
  interface InvalidationSources {
    /** A turn that reached the backend ended (done, error or abort): it saved the conversation and its billed calls. */
    'assistant:turn': true
  }
}

export const STORAGE_KEY = 'job-hunt-crm.assistant'
const ENDPOINT = '/api/assistant/chat/'

export interface ChatAttachment {
  id: number
  name: string
}

export interface ChatMessage {
  id: string
  role: 'user' | 'assistant'
  text: string
  attachments?: ChatAttachment[]
  /** Backend error code, or `network` when the stream broke. */
  error?: ErrorCode | string
}

interface Conversation {
  threadId: string
  messages: ChatMessage[]
}

const newId = () => crypto.randomUUID()

const emptyConversation = (): Conversation => ({ threadId: newId(), messages: [] })

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null

const isAttachment = (value: unknown): value is ChatAttachment =>
  isRecord(value) && typeof value.id === 'number' && typeof value.name === 'string'

/** A stored message as the UI expects it, or null. The stored JSON may be from an older version. */
function restoreMessage(value: unknown): ChatMessage | null {
  if (!isRecord(value)) return null
  const { id, role, text, attachments, error } = value
  if (typeof id !== 'string' || typeof text !== 'string' || (role !== 'user' && role !== 'assistant')) return null
  const files = Array.isArray(attachments) ? attachments.filter(isAttachment) : []
  return { id, role, text, ...(files.length > 0 && { attachments: files }), ...(typeof error === 'string' && { error }) }
}

/** The tab's conversation. sessionStorage can be blocked, so every access is guarded. */
function loadConversation(): Conversation {
  try {
    const stored: unknown = JSON.parse(sessionStorage.getItem(STORAGE_KEY) ?? 'null')
    if (isRecord(stored) && typeof stored.threadId === 'string' && Array.isArray(stored.messages)) {
      return { threadId: stored.threadId, messages: stored.messages.map(restoreMessage).filter((m) => m !== null) }
    }
  } catch {
    // Unreadable or blocked: start fresh.
  }
  return emptyConversation()
}

function saveConversation(conversation: Conversation) {
  // A reply still streaming (or that never got any text) is not worth restoring.
  const messages = conversation.messages.filter((m) => m.role === 'user' || m.text || m.error)
  try {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ ...conversation, messages }))
  } catch {
    // Persisting is a convenience; the chat keeps working without it.
  }
}

/** Feeds the body to `onEvent` until it ends or `signal` aborts. Returns whether `done` arrived. */
async function readStream(body: ReadableStream<Uint8Array>, signal: AbortSignal, onEvent: (event: AssistantEvent) => void) {
  let sawDone = false
  const parser = createSseParser((event) => {
    if (event.type === 'done') sawDone = true
    onEvent(event)
  })
  const reader = body.getReader()
  signal.addEventListener('abort', () => void reader.cancel().catch(() => undefined), { once: true })
  const decoder = new TextDecoder()
  for (;;) {
    const { done, value } = await reader.read()
    if (done || signal.aborted) break
    parser.push(decoder.decode(value, { stream: true }))
  }
  parser.push(decoder.decode())
  parser.flush()
  return sawDone
}

/**
 * One assistant conversation: sends a message with the page context, streams the reply
 * (SSE over fetch) and, when the turn ends, refreshes what depends on `assistant:turn`
 * (every query when the turn changed CRM data).
 */
export function useAssistantChat() {
  const qc = useQueryClient()
  const [conversation, setConversation] = useState(loadConversation)
  const { threadId } = conversation
  const [pending, setPending] = useState(false)
  const [activeTool, setActiveTool] = useState<string | null>(null)
  const abortRef = useRef<AbortController | null>(null)

  useEffect(() => saveConversation(conversation), [conversation])
  useEffect(() => () => abortRef.current?.abort(), [])

  const send = useCallback(
    async (text: string, context: PageContext, attachments: ChatAttachment[] = []) => {
      const message = text.trim()
      if ((!message && !attachments.length) || abortRef.current) return
      const replyId = newId()
      const updateReply = (patch: (reply: ChatMessage) => ChatMessage) =>
        setConversation((c) => ({ ...c, messages: c.messages.map((m) => (m.id === replyId ? patch(m) : m)) }))
      const fail = (code: string) => updateReply((reply) => ({ ...reply, error: code }))
      setConversation((c) => ({
        ...c,
        messages: [
          ...c.messages,
          { id: newId(), role: 'user', text: message, ...(attachments.length && { attachments }) },
          { id: replyId, role: 'assistant', text: '' },
        ],
      }))
      const controller = new AbortController()
      abortRef.current = controller
      setPending(true)
      setActiveTool(null)

      // Once the backend took the turn, it saves the conversation and the billed calls however
      // the turn ends, so every exit after that refreshes at least what a turn changes.
      let started = false
      let refreshed = false
      const refresh = (everything: boolean) => {
        refreshed = true
        void (everything ? qc.invalidateQueries() : invalidateFor(qc, 'assistant:turn'))
      }

      const onEvent = (event: AssistantEvent) => {
        if (event.type === 'token') {
          setActiveTool(null)
          updateReply((reply) => ({ ...reply, text: reply.text + event.text }))
        } else if (event.type === 'status') {
          setActiveTool(event.tool)
        } else if (event.type === 'error') {
          fail(event.code)
        } else if (event.type === 'done') {
          // A turn that wrote may have touched any list or detail: refetch everything.
          refresh(event.mutated)
        }
      }

      const finishTurn = () => {
        if (abortRef.current !== controller) return
        abortRef.current = null
        setPending(false)
        setActiveTool(null)
      }

      try {
        const response = await fetch(ENDPOINT, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream' },
          body: JSON.stringify({
            thread_id: threadId,
            message,
            context,
            ...(attachments.length && { attachment_ids: attachments.map((a) => a.id) }),
          }),
          signal: controller.signal,
        })
        if (!response.ok || !response.body) {
          fail(await errorCodeForResponse(response))
          return
        }
        started = true
        const sawDone = await readStream(response.body, controller.signal, onEvent)
        if (!sawDone && !controller.signal.aborted) {
          // The connection broke mid-turn; writes may have been saved before that.
          fail('network')
          refresh(true)
        }
      } catch {
        if (!controller.signal.aborted) fail('network')
      } finally {
        // An abort (reset, switching conversations, unmount) or a stream that threw.
        if (started && !refreshed) refresh(false)
        finishTurn()
      }
    },
    [qc, threadId],
  )

  const reset = useCallback(() => {
    abortRef.current?.abort()
    abortRef.current = null
    setPending(false)
    setActiveTool(null)
    setConversation(emptyConversation())
  }, [])

  /** Switches to a saved conversation: its history is shown and the next message continues its thread. */
  const load = useCallback((loadedThreadId: string, messages: ChatMessage[]) => {
    abortRef.current?.abort()
    abortRef.current = null
    setPending(false)
    setActiveTool(null)
    setConversation({ threadId: loadedThreadId, messages })
  }, [])

  return { threadId, messages: conversation.messages, pending, activeTool, send, reset, load }
}
