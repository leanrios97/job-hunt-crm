import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import i18n from '../../shared/i18n'
import { jsonResponse } from '../../test/fixtures'
import { makeProposal, makeSession } from '../../test/interviewFixtures'
import { sseResponse, sseStream } from '../../test/sse'
// The real registration of what a finished turn refreshes elsewhere (usage summaries).
import '../usage'
import { interviewKeys } from './keys'
import type { InterviewEvent } from './model/types'
import { useInterviewChat } from './useInterviewChat'

const SESSION = 'a1b2'
const USAGE_SUMMARY = ['usage', 'summary', { period: 'today' }]

let qc: QueryClient

function mockFetch(...responses: (Response | Error)[]) {
  const fn = vi.fn(async (_url: string, _init?: RequestInit) => {
    const next = responses.shift()
    if (next instanceof Error) throw next
    return next!
  })
  vi.stubGlobal('fetch', fn)
  return fn
}

function renderChat() {
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>
  return renderHook(() => useInterviewChat(SESSION), { wrapper })
}

const events = (...list: InterviewEvent[]) => sseResponse<InterviewEvent>(...list)
const reply = (result: { current: ReturnType<typeof useInterviewChat> }) => result.current.messages.at(-1)
const invalidated = (key: readonly unknown[]) => qc.getQueryState(key)?.isInvalidated

beforeEach(() => {
  qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  // The transcript is already loaded: the hook only appends to it.
  qc.setQueryData(interviewKeys.messages(SESSION), [{ id: 'history-0', role: 'assistant', text: 'Welcome' }])
  qc.setQueryData(interviewKeys.session(SESSION), makeSession({ phase: 'identity' }))
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('useInterviewChat', () => {
  it('posts the message, the files and the UI language to the session chat', async () => {
    await i18n.changeLanguage('es')
    const fetchMock = mockFetch(events({ type: 'done', mutated: false }))
    const { result } = renderChat()
    await act(() => result.current.send('  Hola  ', [{ id: 3, name: 'cv.pdf' }]))

    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe(`/api/interview/sessions/${SESSION}/chat/`)
    expect(init?.method).toBe('POST')
    expect(init?.headers).toEqual({ 'Content-Type': 'application/json', Accept: 'text/event-stream' })
    expect(JSON.parse(init?.body as string)).toEqual({ message: 'Hola', attachment_ids: [3], language: 'es' })
  })

  it('ignores an empty message', async () => {
    const fetchMock = mockFetch()
    const { result } = renderChat()
    await act(() => result.current.send('   '))
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('appends the turn to the transcript and streams the reply', async () => {
    const stream = sseStream<InterviewEvent>()
    mockFetch(stream.response)
    const { result } = renderChat()
    let sent!: Promise<void>
    act(() => {
      sent = result.current.send('I am a developer')
    })
    expect(result.current.pending).toBe(true)
    expect(result.current.messages.map((m) => [m.role, m.text])).toEqual([
      ['assistant', 'Welcome'],
      ['user', 'I am a developer'],
      ['assistant', ''],
    ])

    act(() => stream.send({ type: 'status', tool: 'get_profile' }))
    await waitFor(() => expect(result.current.activeTool).toBe('get_profile'))
    act(() => stream.send({ type: 'token', text: 'Great, ' }))
    act(() => stream.send({ type: 'token', text: 'tell me more.' }))
    await waitFor(() => expect(reply(result)?.text).toBe('Great, tell me more.'))
    expect(result.current.activeTool).toBeNull()

    act(() => {
      stream.send({ type: 'done', mutated: false })
      stream.close()
    })
    await act(() => sent)
    expect(result.current.pending).toBe(false)
  })

  it('adds a proposal to the pending list as it arrives, once', async () => {
    qc.setQueryData(interviewKeys.proposalList(SESSION, 'pending'), [makeProposal({ id: 1 })])
    const stream = sseStream<InterviewEvent>()
    mockFetch(stream.response)
    const { result } = renderChat()
    act(() => void result.current.send('Add Go'))
    act(() => stream.send({ type: 'proposal', proposal: makeProposal({ id: 2, target: 'skill', op: 'create', payload: { name: 'Go' } }) }))
    act(() => stream.send({ type: 'proposal', proposal: makeProposal({ id: 2, target: 'skill', op: 'create', payload: { name: 'Go' } }) }))
    await waitFor(() => expect(qc.getQueryData<{ id: number }[]>(interviewKeys.proposalList(SESSION, 'pending'))?.map((p) => p.id)).toEqual([1, 2]))
    act(() => stream.close())
  })

  it('moves the session to the phase the interviewer announces', async () => {
    mockFetch(events({ type: 'phase', phase: 'skills' }, { type: 'done', mutated: true }))
    const { result } = renderChat()
    await act(() => result.current.send('Next'))
    expect(qc.getQueryData<{ phase: string }>(interviewKeys.session(SESSION))?.phase).toBe('skills')
  })

  it('refreshes the proposals, the sessions and the usage when the turn is done', async () => {
    for (const key of [interviewKeys.proposalList(SESSION, 'pending'), interviewKeys.sessions(), USAGE_SUMMARY, ['unrelated']]) qc.setQueryData(key, [])
    mockFetch(events({ type: 'done', mutated: true }))
    const { result } = renderChat()
    await act(() => result.current.send('Hi'))
    expect(invalidated(interviewKeys.proposalList(SESSION, 'pending'))).toBe(true)
    expect(invalidated(interviewKeys.session(SESSION))).toBe(true)
    expect(invalidated(interviewKeys.sessions())).toBe(true)
    expect(invalidated(USAGE_SUMMARY)).toBe(true)
    expect(invalidated(['unrelated'])).toBe(false)
    // The transcript in the cache already holds the turn: refetching it would only flicker.
    expect(invalidated(interviewKeys.messages(SESSION))).toBe(false)
  })

  it('marks the reply with the error code of an error event (daily cap)', async () => {
    mockFetch(events({ type: 'error', code: 'daily_cap', message: 'cap' }, { type: 'done', mutated: false }))
    const { result } = renderChat()
    await act(() => result.current.send('Hi'))
    expect(reply(result)?.error).toBe('daily_cap')
  })

  it('marks the reply with the code of a refused request', async () => {
    mockFetch(jsonResponse({ detail: 'Busy', code: 'busy' }, 409))
    const { result } = renderChat()
    await act(() => result.current.send('Hi'))
    expect(reply(result)?.error).toBe('busy')
    expect(result.current.pending).toBe(false)
  })

  it('shows a turn that failed upstream with a non-2xx status, and refreshes what it saved', async () => {
    for (const key of [interviewKeys.proposalList(SESSION, 'pending'), interviewKeys.sessions(), USAGE_SUMMARY, ['unrelated']]) qc.setQueryData(key, [])
    mockFetch(jsonResponse({ detail: 'Could not reach the model service.', code: 'unavailable', mutated: false }, 503))
    const { result } = renderChat()
    await act(() => result.current.send('Hi'))
    expect(reply(result)?.error).toBe('unavailable')
    expect(result.current.pending).toBe(false)
    // The backend saved the message and any billed call before failing.
    expect(invalidated(interviewKeys.proposalList(SESSION, 'pending'))).toBe(true)
    expect(invalidated(interviewKeys.session(SESSION))).toBe(true)
    expect(invalidated(interviewKeys.sessions())).toBe(true)
    expect(invalidated(USAGE_SUMMARY)).toBe(true)
    expect(invalidated(['unrelated'])).toBe(false)
  })

  it('shows a proxy 503 without JSON as unavailable', async () => {
    mockFetch(new Response('<html>Service Unavailable</html>', { status: 503 }))
    const { result } = renderChat()
    await act(() => result.current.send('Hi'))
    expect(reply(result)?.error).toBe('unavailable')
  })

  it('reports a stream that broke before done, and refetches the proposals it may have saved', async () => {
    qc.setQueryData(interviewKeys.proposalList(SESSION, 'pending'), [])
    mockFetch(events({ type: 'token', text: 'Half' }))
    const { result } = renderChat()
    await act(() => result.current.send('Hi'))
    expect(reply(result)).toMatchObject({ text: 'Half', error: 'network' })
    expect(invalidated(interviewKeys.proposalList(SESSION, 'pending'))).toBe(true)
  })

  it('refetches the proposals however the turn ends, even when the request failed', async () => {
    qc.setQueryData(interviewKeys.proposalList(SESSION, 'pending'), [])
    mockFetch(new TypeError('Failed to fetch'))
    const { result } = renderChat()
    await act(() => result.current.send('Hi'))
    expect(reply(result)?.error).toBe('network')
    expect(invalidated(interviewKeys.proposalList(SESSION, 'pending'))).toBe(true)
  })

  it('shows a context overflow with its own code', async () => {
    mockFetch(events({ type: 'error', code: 'thread_too_long', message: 'too long' }, { type: 'done', mutated: false }))
    const { result } = renderChat()
    await act(() => result.current.send('Hi'))
    expect(reply(result)?.error).toBe('thread_too_long')
  })

  it('stops a streaming reply, keeps its text and refreshes what the turn saved', async () => {
    qc.setQueryData(interviewKeys.proposalList(SESSION, 'pending'), [])
    const stream = sseStream<InterviewEvent>()
    mockFetch(stream.response)
    const { result } = renderChat()
    let sent!: Promise<void>
    act(() => {
      sent = result.current.send('Hi')
    })
    act(() => stream.send({ type: 'token', text: 'Partial' }))
    await waitFor(() => expect(reply(result)?.text).toBe('Partial'))

    act(() => result.current.stop())
    await act(() => sent)
    expect(result.current.pending).toBe(false)
    expect(reply(result)).toEqual(expect.objectContaining({ text: 'Partial' }))
    expect(reply(result)?.error).toBeUndefined()
    expect(invalidated(interviewKeys.proposalList(SESSION, 'pending'))).toBe(true)
  })
})
