import { QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { jsonResponse } from '../../test/fixtures'
import { createTestQueryClient } from '../../test/render'
import { dependsOn } from '../../shared/api'
import {
  useApproveProposal,
  useCreateInterviewSession,
  useInterviewMessages,
  useInterviewSessions,
  useProposals,
  useRejectProposal,
} from './hooks'
import { interviewKeys } from './keys'
import { makeProposal, makeSession } from '../../test/interviewFixtures'

afterEach(() => vi.unstubAllGlobals())

const SESSION = 'a1b2'
// Stands for the profile reads (registered in the profile module's keys.ts).
const APPLIED_DEPENDENT = ['interview-applied-dependent']
dependsOn('interview:applied', [APPLIED_DEPENDENT])

function setup(...responses: Response[]) {
  const fetch = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => responses.shift() ?? jsonResponse({}))
  vi.stubGlobal('fetch', fetch)
  const qc = createTestQueryClient()
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>
  const invalidated = (key: readonly unknown[]) => qc.getQueryState(key)?.isInvalidated
  const call = (n: number) => fetch.mock.calls[n] as [string, RequestInit | undefined]
  return { fetch, qc, wrapper, invalidated, call }
}

function seed(qc: ReturnType<typeof createTestQueryClient>) {
  const keys = [
    APPLIED_DEPENDENT,
    interviewKeys.proposalList(SESSION, 'pending'),
    interviewKeys.session(SESSION),
    interviewKeys.sessions(),
    ['unrelated'],
  ]
  for (const key of keys) qc.setQueryData(key, {})
}

describe('interview sessions', () => {
  it('lists the sessions', async () => {
    const { wrapper, call } = setup(jsonResponse({ count: 1, next: null, previous: null, results: [makeSession()] }))
    const { result } = renderHook(() => useInterviewSessions(), { wrapper })
    await waitFor(() => expect(result.current.data?.results).toHaveLength(1))
    expect(call(0)[0]).toBe('/api/interview/sessions/')
  })

  it('creates a session and refreshes the list', async () => {
    const { wrapper, qc, call, invalidated } = setup(jsonResponse(makeSession({ id: 'new' }), 201))
    seed(qc)
    const { result } = renderHook(() => useCreateInterviewSession(), { wrapper })
    const created = await act(() => result.current.mutateAsync())
    expect(created.id).toBe('new')
    expect(call(0)[0]).toBe('/api/interview/sessions/')
    expect(call(0)[1]?.method).toBe('POST')
    await waitFor(() => expect(invalidated(interviewKeys.sessions())).toBe(true))
  })
})

describe('interview reads', () => {
  it('fetches the proposals of one status', async () => {
    const { wrapper, call } = setup(jsonResponse([makeProposal()]))
    const { result } = renderHook(() => useProposals(SESSION, 'pending'), { wrapper })
    await waitFor(() => expect(result.current.data).toHaveLength(1))
    expect(call(0)[0]).toBe(`/api/interview/sessions/${SESSION}/proposals/?status=pending`)
  })

  it('maps the transcript to chat messages', async () => {
    const { wrapper } = setup(
      jsonResponse([
        { role: 'user', text: 'Hi', attachments: [{ id: 2, name: 'cv.pdf', media_type: 'application/pdf' }] },
        { role: 'assistant', text: 'Hello', attachments: [] },
      ]),
    )
    const { result } = renderHook(() => useInterviewMessages(SESSION), { wrapper })
    await waitFor(() => expect(result.current.data).toHaveLength(2))
    expect(result.current.data).toEqual([
      { id: 'history-0', role: 'user', text: 'Hi', attachments: [{ id: 2, name: 'cv.pdf' }] },
      { id: 'history-1', role: 'assistant', text: 'Hello' },
    ])
  })
})

describe('resolving proposals', () => {
  it('approves as proposed and publishes the applied change (profile reads) and refreshes the session', async () => {
    const { wrapper, qc, call, invalidated } = setup(jsonResponse(makeProposal({ status: 'approved' })))
    seed(qc)
    const { result } = renderHook(() => useApproveProposal(SESSION), { wrapper })
    await act(() => result.current.mutateAsync({ id: 7 }))

    expect(call(0)[0]).toBe('/api/interview/proposals/7/approve/')
    expect(call(0)[1]?.method).toBe('POST')
    expect(JSON.parse(call(0)[1]?.body as string)).toEqual({})
    await waitFor(() => expect(invalidated(APPLIED_DEPENDENT)).toBe(true))
    expect(invalidated(interviewKeys.proposalList(SESSION, 'pending'))).toBe(true)
    expect(invalidated(interviewKeys.session(SESSION))).toBe(true)
    expect(invalidated(interviewKeys.sessions())).toBe(true)
    expect(invalidated(['unrelated'])).toBe(false)
  })

  it('approves an edited payload', async () => {
    const { wrapper, call } = setup(jsonResponse(makeProposal({ status: 'approved' })))
    const { result } = renderHook(() => useApproveProposal(SESSION), { wrapper })
    await act(() => result.current.mutateAsync({ id: 7, payload: { headline: 'Edited' } }))
    expect(JSON.parse(call(0)[1]?.body as string)).toEqual({ payload: { headline: 'Edited' } })
  })

  it('rejects an invalid payload with field errors and changes nothing', async () => {
    const { wrapper, qc, invalidated } = setup(jsonResponse({ email: ['Enter a valid email address.'] }, 400))
    seed(qc)
    const { result } = renderHook(() => useApproveProposal(SESSION), { wrapper })
    await act(async () => {
      await expect(result.current.mutateAsync({ id: 7 })).rejects.toMatchObject({ status: 400 })
    })
    expect(invalidated(APPLIED_DEPENDENT)).toBe(false)
    expect(invalidated(interviewKeys.proposalList(SESSION, 'pending'))).toBe(false)
  })

  it('refetches the proposals when one was already resolved (409)', async () => {
    const { wrapper, qc, invalidated } = setup(jsonResponse({ detail: 'Only pending proposals can be approved or rejected.' }, 409))
    seed(qc)
    const { result } = renderHook(() => useRejectProposal(SESSION), { wrapper })
    await act(async () => {
      await expect(result.current.mutateAsync(7)).rejects.toMatchObject({ status: 409 })
    })
    await waitFor(() => expect(invalidated(interviewKeys.proposalList(SESSION, 'pending'))).toBe(true))
    expect(invalidated(APPLIED_DEPENDENT)).toBe(false)
  })

  it('refetches the proposals and the session when the target row is gone (409 target_missing)', async () => {
    const { wrapper, qc, invalidated } = setup(jsonResponse({ detail: 'Gone.', code: 'target_missing' }, 409))
    seed(qc)
    const { result } = renderHook(() => useApproveProposal(SESSION), { wrapper })
    await act(async () => {
      await expect(result.current.mutateAsync({ id: 7 })).rejects.toMatchObject({ status: 409 })
    })
    await waitFor(() => expect(invalidated(interviewKeys.proposalList(SESSION, 'pending'))).toBe(true))
    expect(invalidated(interviewKeys.session(SESSION))).toBe(true)
    expect(invalidated(APPLIED_DEPENDENT)).toBe(false)
  })

  it('rejects without touching the profile', async () => {
    const { wrapper, qc, call, invalidated } = setup(jsonResponse(makeProposal({ status: 'rejected' })))
    seed(qc)
    const { result } = renderHook(() => useRejectProposal(SESSION), { wrapper })
    await act(() => result.current.mutateAsync(7))
    expect(call(0)[0]).toBe('/api/interview/proposals/7/reject/')
    await waitFor(() => expect(invalidated(interviewKeys.proposalList(SESSION, 'pending'))).toBe(true))
    expect(invalidated(APPLIED_DEPENDENT)).toBe(false)
  })
})
