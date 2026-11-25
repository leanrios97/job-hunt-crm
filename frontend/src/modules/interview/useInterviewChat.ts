import { useQueryClient } from '@tanstack/react-query'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { invalidateFor } from '../../shared/api'
import { chatUrl } from './api'
import { refreshSession, useInterviewMessages } from './hooks'
import { interviewKeys } from './keys'
import { errorCodeForResponse, readSseStream, type ChatAttachment, type ChatMessage } from '../assistant'
import type { InterviewEvent, InterviewSession, Proposal } from './model/types'

const newId = () => crypto.randomUUID()

/**
 * The interview conversation of one session: the transcript (loaded once, then extended
 * in the query cache turn by turn), sending a message, streaming the reply (SSE over
 * fetch) and stopping it. Proposals and phase changes land in their query caches as they
 * arrive, so the proposals panel and the stepper update while the reply streams.
 */
export function useInterviewChat(sessionId: string) {
  const qc = useQueryClient()
  const { i18n } = useTranslation()
  const history = useInterviewMessages(sessionId)
  const [pending, setPending] = useState(false)
  const [activeTool, setActiveTool] = useState<string | null>(null)
  const abortRef = useRef<AbortController | null>(null)

  // Leaving the session (or the page) stops its reply; the backend still saves the turn.
  useEffect(() => () => abortRef.current?.abort(), [sessionId])

  const send = useCallback(
    async (text: string, attachments: ChatAttachment[] = []) => {
      const message = text.trim()
      if ((!message && !attachments.length) || abortRef.current) return
      const messagesKey = interviewKeys.messages(sessionId)
      const replyId = newId()
      const setMessages = (update: (messages: ChatMessage[]) => ChatMessage[]) =>
        qc.setQueryData<ChatMessage[]>(messagesKey, (messages) => update(messages ?? []))
      const updateReply = (patch: (reply: ChatMessage) => ChatMessage) =>
        setMessages((messages) => messages.map((m) => (m.id === replyId ? patch(m) : m)))
      const fail = (code: string) => updateReply((reply) => ({ ...reply, error: code }))

      setMessages((messages) => [
        ...messages,
        { id: newId(), role: 'user', text: message, ...(attachments.length && { attachments }) },
        { id: replyId, role: 'assistant', text: '' },
      ])
      const controller = new AbortController()
      abortRef.current = controller
      setPending(true)
      setActiveTool(null)

      // The backend may have saved proposals (and billed calls) even when the stream broke or
      // the request seemed to fail, and a lost proposal event is never resent: every exit
      // refetches what a turn changes.
      let refreshed = false
      const refresh = () => {
        refreshed = true
        void refreshSession(qc, sessionId)
        void invalidateFor(qc, 'interview:turn')
      }

      const addPending = (proposal: Proposal) =>
        qc.setQueryData<Proposal[]>(interviewKeys.proposalList(sessionId, 'pending'), (list) =>
          // Not loaded yet: the refetch after the turn brings it with the rest.
          !list || list.some((p) => p.id === proposal.id) ? list : [...list, proposal],
        )

      const onEvent = (event: InterviewEvent) => {
        switch (event.type) {
          case 'token':
            setActiveTool(null)
            updateReply((reply) => ({ ...reply, text: reply.text + event.text }))
            break
          case 'status':
            setActiveTool(event.tool)
            break
          case 'proposal':
            addPending(event.proposal)
            break
          case 'phase':
            qc.setQueryData<InterviewSession>(interviewKeys.session(sessionId), (session) => session && { ...session, phase: event.phase })
            break
          case 'error':
            fail(event.code)
            break
          case 'done':
            refresh()
            break
        }
      }

      try {
        const response = await fetch(chatUrl(sessionId), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream' },
          body: JSON.stringify({
            message,
            ...(attachments.length && { attachment_ids: attachments.map((a) => a.id) }),
            language: i18n.resolvedLanguage === 'es' ? 'es' : 'en',
          }),
          signal: controller.signal,
        })
        if (!response.ok || !response.body) {
          fail(await errorCodeForResponse(response))
          return
        }
        const sawDone = await readSseStream<InterviewEvent>(response.body, controller.signal, onEvent)
        // The connection broke mid-turn; proposals may have been saved before that.
        if (!sawDone && !controller.signal.aborted) fail('network')
      } catch {
        if (!controller.signal.aborted) fail('network')
      } finally {
        if (!refreshed) refresh()
        if (abortRef.current === controller) {
          abortRef.current = null
          setPending(false)
          setActiveTool(null)
        }
      }
    },
    [i18n, qc, sessionId],
  )

  /** Stops the reply being streamed; what arrived so far stays on screen. */
  const stop = useCallback(() => {
    abortRef.current?.abort()
  }, [])

  return {
    messages: history.data ?? [],
    loading: history.isLoading,
    loadError: history.error,
    pending,
    activeTool,
    send,
    stop,
  }
}
