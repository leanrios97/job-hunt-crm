import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { jsonResponse } from '../../test/fixtures'
import { sseResponse, sseStream } from '../../test/sse'
import { conversationKeys } from '../conversations'
// The real registrations of what a finished turn refreshes: the legacy reads and the usage module's.
import '../../modules/usage'
import { STORAGE_KEY, useAssistantChat } from './useAssistantChat'
import type { PageContext } from './usePageContext'

const CONTEXT: PageContext = { route: '/applications/12', entity: { type: 'application', id: 12 }, language: 'en' }

let qc: QueryClient

function renderChat() {
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>
  return renderHook(() => useAssistantChat(), { wrapper })
}

function mockFetch(...responses: (Response | Error)[]) {
  const fn = vi.fn(async () => {
    const next = responses.shift()
    if (next instanceof Error) throw next
    return next!
  })
  vi.stubGlobal('fetch', fn)
  return fn
}

// Usage keys are the module's internals: the shape is restated here, the registry test pins it.
const USAGE_SUMMARY = ['usage', 'summary', { period: 'today' }]
const CONVERSATION_LIST = conversationKeys.list({})
const UNRELATED = ['unrelated']

function seedTurnDependents() {
  for (const key of [USAGE_SUMMARY, CONVERSATION_LIST, UNRELATED]) qc.setQueryData(key, {})
}

const invalidated = (key: readonly unknown[]) => qc.getQueryState(key)?.isInvalidated

beforeEach(() => {
  qc = new QueryClient()
  sessionStorage.clear()
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('useAssistantChat', () => {
  it('posts the message with the thread and page context', async () => {
    const fetchMock = mockFetch(sseResponse({ type: 'done', mutated: false }))
    const { result } = renderChat()
    await act(() => result.current.send('  Move it to interviewing  ', CONTEXT))

    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe('/api/assistant/chat/')
    expect(init.method).toBe('POST')
    // The pair behind the 406 of the first deploy: the backend tests send the same ones.
    expect(init.headers).toEqual({ 'Content-Type': 'application/json', Accept: 'text/event-stream' })
    expect(JSON.parse(init.body as string)).toEqual({
      thread_id: result.current.threadId,
      message: 'Move it to interviewing',
      context: CONTEXT,
    })
  })

  it('sends attachment ids, and a file needs no text', async () => {
    const fetchMock = mockFetch(sseResponse({ type: 'done', mutated: false }))
    const { result } = renderChat()
    await act(() => result.current.send('  ', CONTEXT, [{ id: 3, name: 'cv.pdf' }]))

    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
    expect(JSON.parse(init.body as string)).toEqual({
      thread_id: result.current.threadId,
      message: '',
      context: CONTEXT,
      attachment_ids: [3],
    })
    expect(result.current.messages[0]).toMatchObject({ role: 'user', attachments: [{ id: 3, name: 'cv.pdf' }] })
  })

  it('keeps only file metadata in sessionStorage', async () => {
    mockFetch(sseResponse({ type: 'done', mutated: false }))
    const { result } = renderChat()
    await act(() => result.current.send('Read it', CONTEXT, [{ id: 3, name: 'cv.pdf' }]))

    const stored = JSON.parse(sessionStorage.getItem(STORAGE_KEY)!) as { messages: { attachments?: unknown }[] }
    expect(stored.messages[0].attachments).toEqual([{ id: 3, name: 'cv.pdf' }])
  })

  it('restores the files of a stored conversation', () => {
    const message = { id: 'a', role: 'user', text: 'Read it', attachments: [{ id: 3, name: 'cv.pdf' }] }
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ threadId: 't', messages: [message] }))
    expect(renderChat().result.current.messages).toEqual([message])
  })

  it('drops what is broken in a stored conversation and keeps the rest', () => {
    const good = { id: 'a', role: 'assistant', text: 'Hi', error: 'busy' }
    const stored = {
      threadId: 't',
      messages: [
        good,
        null,
        'text',
        { id: 'b', role: 'system', text: 'x' },
        { id: 1, role: 'user', text: 'x' },
        { id: 'c', role: 'user' },
        { id: 'd', role: 'user', text: 'Files', attachments: 'x' },
        { id: 'e', role: 'user', text: 'More', attachments: [{ id: 3, name: 'cv.pdf' }, { id: 'x' }, null] },
      ],
    }
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(stored))
    expect(renderChat().result.current.messages).toEqual([
      good,
      { id: 'd', role: 'user', text: 'Files' },
      { id: 'e', role: 'user', text: 'More', attachments: [{ id: 3, name: 'cv.pdf' }] },
    ])
  })

  it('streams tokens into the reply and tracks the running tool', async () => {
    const stream = sseStream()
    mockFetch(stream.response)
    const { result } = renderChat()
    let sending!: Promise<void>
    act(() => {
      sending = result.current.send('Hi', CONTEXT)
    })
    expect(result.current.pending).toBe(true)

    act(() => stream.send({ type: 'status', tool: 'search_applications' }))
    await waitFor(() => expect(result.current.activeTool).toBe('search_applications'))

    act(() => {
      stream.send({ type: 'token', text: 'Hello ' })
      stream.send({ type: 'token', text: 'there' })
      stream.send({ type: 'done', mutated: false })
      stream.close()
    })
    await act(() => sending)

    expect(result.current.messages.map((m) => [m.role, m.text])).toEqual([
      ['user', 'Hi'],
      ['assistant', 'Hello there'],
    ])
    expect(result.current.pending).toBe(false)
    expect(result.current.activeTool).toBeNull()
  })

  it('invalidates every query when the turn changed data', async () => {
    const invalidate = vi.spyOn(qc, 'invalidateQueries')
    mockFetch(sseResponse({ type: 'token', text: 'Done' }, { type: 'done', mutated: true }))
    const { result } = renderChat()
    await act(() => result.current.send('Create Initech', CONTEXT))
    expect(invalidate).toHaveBeenCalledWith()
  })

  it('refreshes the conversations list and the usage report on a read-only turn, nothing else', async () => {
    const invalidate = vi.spyOn(qc, 'invalidateQueries')
    seedTurnDependents()
    mockFetch(sseResponse({ type: 'done', mutated: false }))
    const { result } = renderChat()
    await act(() => result.current.send('How many?', CONTEXT))
    await waitFor(() => expect(invalidated(USAGE_SUMMARY)).toBe(true))
    expect(invalidated(CONVERSATION_LIST)).toBe(true)
    expect(invalidated(UNRELATED)).toBe(false)
    expect(invalidate).not.toHaveBeenCalledWith()
  })

  it('refreshes the usage report when the turn ended with an error', async () => {
    seedTurnDependents()
    mockFetch(sseResponse({ type: 'error', code: 'rate_limited', message: 'Slow down' }, { type: 'done', mutated: false }))
    const { result } = renderChat()
    await act(() => result.current.send('Hi', CONTEXT))
    await waitFor(() => expect(invalidated(USAGE_SUMMARY)).toBe(true))
  })

  it('refreshes the usage report when a started turn is aborted', async () => {
    seedTurnDependents()
    const stream = sseStream()
    mockFetch(stream.response)
    const { result } = renderChat()
    let sending!: Promise<void>
    act(() => {
      sending = result.current.send('Hi', CONTEXT)
    })
    act(() => stream.send({ type: 'token', text: 'Half' }))
    await waitFor(() => expect(result.current.messages[1]?.text).toBe('Half'))
    act(() => result.current.reset())
    await act(() => sending)
    // The calls billed before the abort are recorded server-side.
    await waitFor(() => expect(invalidated(USAGE_SUMMARY)).toBe(true))
    expect(invalidated(UNRELATED)).toBe(false)
  })

  it('refreshes nothing when the request never started', async () => {
    seedTurnDependents()
    mockFetch(new TypeError('Failed to fetch'))
    const { result } = renderChat()
    await act(() => result.current.send('Hi', CONTEXT))
    expect(invalidated(USAGE_SUMMARY)).toBe(false)
  })

  it('loads a saved conversation and continues its thread', async () => {
    const fetchMock = mockFetch(sseResponse({ type: 'done', mutated: false }))
    const { result } = renderChat()
    const saved = [{ id: 'm1', role: 'user' as const, text: 'Before' }]
    act(() => result.current.load('saved-thread', saved))
    expect(result.current.threadId).toBe('saved-thread')
    expect(result.current.messages).toEqual(saved)
    await act(() => result.current.send('After', CONTEXT))
    const body = JSON.parse((fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].body as string)
    expect(body.thread_id).toBe('saved-thread')
  })

  it('keeps the conversation across a remount', async () => {
    mockFetch(sseResponse({ type: 'token', text: 'Saved reply' }, { type: 'done', mutated: false }))
    const first = renderChat()
    await act(() => first.result.current.send('Remember me', CONTEXT))
    const threadId = first.result.current.threadId
    first.unmount()

    const second = renderChat()
    expect(second.result.current.threadId).toBe(threadId)
    expect(second.result.current.messages.map((m) => m.text)).toEqual(['Remember me', 'Saved reply'])
  })

  it('starts a new conversation with a new thread', async () => {
    mockFetch(sseResponse({ type: 'done', mutated: false }))
    const { result } = renderChat()
    await act(() => result.current.send('Hi', CONTEXT))
    const old = result.current.threadId
    act(() => result.current.reset())
    expect(result.current.messages).toEqual([])
    expect(result.current.threadId).not.toBe(old)
    expect(JSON.parse(sessionStorage.getItem(STORAGE_KEY)!)).toEqual({ threadId: result.current.threadId, messages: [] })
  })

  it('records an error event on the reply', async () => {
    mockFetch(sseResponse({ type: 'error', code: 'rate_limited', message: 'Slow down' }, { type: 'done', mutated: false }))
    const { result } = renderChat()
    await act(() => result.current.send('Hi', CONTEXT))
    expect(result.current.messages[1].error).toBe('rate_limited')
  })

  it('uses the code of a non-streaming error response', async () => {
    mockFetch(jsonResponse({ detail: 'Set ANTHROPIC_API_KEY', code: 'not_configured' }, 503))
    const { result } = renderChat()
    await act(() => result.current.send('Hi', CONTEXT))
    expect(result.current.messages[1].error).toBe('not_configured')
    expect(result.current.pending).toBe(false)
  })

  it('shows the message of a turn that failed upstream with a non-2xx status', async () => {
    mockFetch(jsonResponse({ detail: 'Could not reach the model service.', code: 'unavailable', mutated: false }, 503))
    const { result } = renderChat()
    await act(() => result.current.send('Hi', CONTEXT))
    expect(result.current.messages[1].error).toBe('unavailable')
    expect(result.current.pending).toBe(false)
  })

  it('refreshes what a turn changes when it ran but failed with a non-2xx status', async () => {
    const invalidate = vi.spyOn(qc, 'invalidateQueries')
    seedTurnDependents()
    mockFetch(jsonResponse({ detail: 'overloaded', code: 'overloaded', mutated: false }, 503))
    const { result } = renderChat()
    await act(() => result.current.send('Hi', CONTEXT))
    // The backend saved the message (conversations list) and any billed call (usage).
    await waitFor(() => expect(invalidated(USAGE_SUMMARY)).toBe(true))
    expect(invalidated(CONVERSATION_LIST)).toBe(true)
    expect(invalidated(UNRELATED)).toBe(false)
    expect(invalidate).not.toHaveBeenCalledWith()
  })

  it('refreshes everything when a turn that failed with a non-2xx status had written', async () => {
    const invalidate = vi.spyOn(qc, 'invalidateQueries')
    mockFetch(jsonResponse({ detail: 'boom', code: 'internal', mutated: true }, 500))
    const { result } = renderChat()
    await act(() => result.current.send('Hi', CONTEXT))
    expect(invalidate).toHaveBeenCalledWith()
  })

  it('refreshes nothing when the request was rejected before the turn', async () => {
    seedTurnDependents()
    const invalidate = vi.spyOn(qc, 'invalidateQueries')
    mockFetch(jsonResponse({ detail: 'busy', code: 'busy' }, 409))
    const { result } = renderChat()
    await act(() => result.current.send('Hi', CONTEXT))
    expect(result.current.messages[1].error).toBe('busy')
    expect(invalidated(USAGE_SUMMARY)).toBe(false)
    expect(invalidated(CONVERSATION_LIST)).toBe(false)
    expect(invalidate).not.toHaveBeenCalledWith()
  })

  it('reports a network failure', async () => {
    mockFetch(new TypeError('Failed to fetch'))
    const { result } = renderChat()
    await act(() => result.current.send('Hi', CONTEXT))
    expect(result.current.messages[1].error).toBe('network')
  })

  it('ignores blank messages', async () => {
    const fetchMock = mockFetch()
    const { result } = renderChat()
    await act(() => result.current.send('   ', CONTEXT))
    expect(fetchMock).not.toHaveBeenCalled()
    expect(result.current.messages).toEqual([])
  })

  it('works when sessionStorage is blocked', async () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked')
    })
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked')
    })
    mockFetch(sseResponse({ type: 'token', text: 'ok' }, { type: 'done', mutated: false }))
    const { result } = renderChat()
    await act(() => result.current.send('Hi', CONTEXT))
    expect(result.current.messages[1].text).toBe('ok')
  })

  it('treats a stream that ends without done as a network failure and still refetches', async () => {
    const invalidate = vi.spyOn(qc, 'invalidateQueries')
    mockFetch(sseResponse({ type: 'status', tool: 'create_company' }, { type: 'token', text: 'Creat' }))
    const { result } = renderChat()
    await act(() => result.current.send('Create Initech', CONTEXT))
    expect(result.current.messages[1]).toMatchObject({ text: 'Creat', error: 'network' })
    expect(invalidate).toHaveBeenCalledWith()
  })

  it('skips a malformed event and keeps reading', async () => {
    const encoder = new TextEncoder()
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(encoder.encode('event: token\ndata: {broken\n\n'))
        controller.enqueue(encoder.encode('event: token\ndata: {"type":"token","text":"fine"}\n\n'))
        controller.enqueue(encoder.encode(': keepalive\n\n'))
        controller.enqueue(encoder.encode('event: done\ndata: {"type":"done","mutated":false}\n\n'))
        controller.close()
      },
    })
    mockFetch(new Response(body, { status: 200 }))
    const { result } = renderChat()
    await act(() => result.current.send('Hi', CONTEXT))
    expect(result.current.messages[1]).toEqual(expect.objectContaining({ text: 'fine' }))
    expect(result.current.messages[1].error).toBeUndefined()
  })

  it('ignores a second send while a reply is streaming', async () => {
    const stream = sseStream()
    const fetchMock = mockFetch(stream.response)
    const { result } = renderChat()
    let first!: Promise<void>
    act(() => {
      first = result.current.send('One', CONTEXT)
    })
    await act(() => result.current.send('Two', CONTEXT))
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(result.current.messages.filter((m) => m.role === 'user').map((m) => m.text)).toEqual(['One'])
    act(() => {
      stream.send({ type: 'done', mutated: false })
      stream.close()
    })
    await act(() => first)
  })

  it('reset in the middle of a reply drops it and aborts the request', async () => {
    const stream = sseStream()
    const fetchMock = mockFetch(stream.response)
    const { result } = renderChat()
    let sending!: Promise<void>
    act(() => {
      sending = result.current.send('Hi', CONTEXT)
    })
    act(() => stream.send({ type: 'token', text: 'Half' }))
    await waitFor(() => expect(result.current.messages[1]?.text).toBe('Half'))
    act(() => result.current.reset())
    await act(() => sending)
    const signal = (fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].signal!
    expect(signal.aborted).toBe(true)
    expect(result.current.messages).toEqual([])
    expect(result.current.pending).toBe(false)
  })

  it('aborts the request on unmount', async () => {
    const stream = sseStream()
    const fetchMock = mockFetch(stream.response)
    const { result, unmount } = renderChat()
    act(() => {
      void result.current.send('Hi', CONTEXT)
    })
    await waitFor(() => expect(fetchMock).toHaveBeenCalled())
    unmount()
    const signal = (fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].signal!
    expect(signal.aborted).toBe(true)
  })

  it('does not persist an empty reply bubble', async () => {
    const stream = sseStream()
    mockFetch(stream.response)
    const { result } = renderChat()
    act(() => {
      void result.current.send('Hi', CONTEXT)
    })
    await waitFor(() => expect(result.current.pending).toBe(true))
    const stored = JSON.parse(sessionStorage.getItem(STORAGE_KEY)!)
    expect(stored.messages.map((m: { role: string }) => m.role)).toEqual(['user'])
    stream.close()
  })

  it.each([
    [400, 'too_long'],
    [403, 'forbidden'],
    [409, 'busy'],
    [415, 'forbidden'],
    [429, 'rate_limited'],
    [500, 'internal'],
    [502, 'api_error'],
    [503, 'unavailable'],
    [504, 'timeout'],
    [418, 'api_error'],
  ])('maps HTTP %i without a code to %s', async (status, code) => {
    mockFetch(new Response('<html>oops</html>', { status }))
    const { result } = renderChat()
    await act(() => result.current.send('Hi', CONTEXT))
    expect(result.current.messages[1].error).toBe(code)
  })

  it('prefers the code from the response body', async () => {
    mockFetch(jsonResponse({ detail: 'busy', code: 'busy' }, 503))
    const { result } = renderChat()
    await act(() => result.current.send('Hi', CONTEXT))
    expect(result.current.messages[1].error).toBe('busy')
  })
})
