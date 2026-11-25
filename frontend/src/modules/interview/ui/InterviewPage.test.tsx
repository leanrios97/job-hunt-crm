import { QueryClientProvider } from '@tanstack/react-query'
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Toaster } from '../../../shared/feedback/Toaster'
import { jsonResponse } from '../../../test/fixtures'
import { makeProposal, makeSession } from '../../../test/interviewFixtures'
import { createTestQueryClient } from '../../../test/render'
import { sseStream } from '../../../test/sse'
import type { InterviewEvent, InterviewSession, Proposal } from '../model/types'
import { InterviewPage } from './InterviewPage'

const PROFILE = {
  full_name: 'Ana Gómez',
  headline: 'Developer',
  email: 'ana@example.com',
  phone: '',
  location: 'Córdoba',
  linkedin_url: '',
  github_url: '',
  portfolio_url: '',
  summary: '',
  experiences: [
    { id: 4, company: 'Acme', role: 'Backend developer', location: '', start_date: '2020-01-01', end_date: null, description: '', highlights: '', highlight_list: [], employment_type: 'employee', order: 0 },
  ],
  education: [],
  skills: [],
  projects: [],
  updated_at: '2026-11-01T00:00:00Z',
}

interface ServerState {
  sessions: InterviewSession[]
  session: InterviewSession
  pending: Proposal[]
  resolved: Proposal[]
  messages: unknown[]
  /** Responses for the next approve/reject calls; default: success. */
  resolveResponses: Response[]
  chat?: Response
}

let state: ServerState
let fetchMock: ReturnType<typeof vi.fn>

function startServer() {
  fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    const method = init?.method ?? 'GET'
    if (url === '/api/interview/sessions/' && method === 'POST') return jsonResponse(state.session, 201)
    if (url === '/api/interview/sessions/') return jsonResponse({ count: state.sessions.length, next: null, previous: null, results: state.sessions })
    if (url.endsWith('/chat/')) return state.chat ?? jsonResponse({ detail: 'no stream', code: 'internal' }, 500)
    if (url.endsWith('/messages/')) return jsonResponse(state.messages)
    if (url.includes('/proposals/?status=pending')) return jsonResponse(state.pending)
    if (url.includes('/proposals/?status=')) {
      const status = url.split('status=')[1]
      return jsonResponse(state.resolved.filter((p) => p.status === status))
    }
    const resolve = url.match(/\/api\/interview\/proposals\/(\d+)\/(approve|reject)\/$/)
    if (resolve) {
      const queued = state.resolveResponses.shift()
      if (queued) return queued
      const id = Number(resolve[1])
      const proposal = state.pending.find((p) => p.id === id)!
      state.pending = state.pending.filter((p) => p.id !== id)
      const resolved = { ...proposal, status: resolve[2] === 'approve' ? 'approved' : 'rejected' } as Proposal
      state.resolved.push(resolved)
      return jsonResponse(resolved)
    }
    if (url.startsWith('/api/interview/sessions/')) return jsonResponse(state.session)
    if (url === '/api/profile/') return jsonResponse(PROFILE)
    return jsonResponse({})
  })
  vi.stubGlobal('fetch', fetchMock)
}

function renderAt(path: string) {
  const qc = createTestQueryClient()
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/profile/interview" element={<InterviewPage />} />
          <Route path="/profile/interview/:sessionId" element={<InterviewPage />} />
        </Routes>
      </MemoryRouter>
      <Toaster />
    </QueryClientProvider>,
  )
}

const calls = (pattern: string, method = 'GET') =>
  fetchMock.mock.calls.filter(([url, init]) => String(url).includes(pattern) && ((init as RequestInit | undefined)?.method ?? 'GET') === method)

const proposalsPanel = () => screen.getByRole('region', { name: 'Proposals' })

beforeEach(() => {
  state = {
    sessions: [makeSession({ phase: 'skills', pending_count: 2 })],
    session: makeSession({ phase: 'experience' }),
    pending: [],
    resolved: [],
    messages: [{ role: 'assistant', text: 'Welcome! What is your name?', attachments: [] }],
    resolveResponses: [],
  }
  startServer()
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('InterviewPage without a session', () => {
  it('lists previous interviews with their phase and pending proposals', async () => {
    renderAt('/profile/interview')
    expect(screen.getByRole('heading', { name: 'Profile interview', level: 1 })).toBeInTheDocument()
    const link = await screen.findByRole('link', { name: /Interview of 10\/11\/2026 09:00/ })
    expect(link).toHaveAttribute('href', '/profile/interview/a1b2')
    const item = link.closest('li')!
    expect(within(item).getByText('Skills')).toBeInTheDocument()
    expect(within(item).getByText('Pending proposals: 2')).toBeInTheDocument()
  })

  it('says when there are no interviews yet', async () => {
    state.sessions = []
    renderAt('/profile/interview')
    expect(await screen.findByRole('heading', { name: 'No interviews yet' })).toBeInTheDocument()
    // The empty state carries the one primary action.
    expect(screen.getAllByRole('button', { name: 'Start interview' })).toHaveLength(1)
  })

  it('starts an interview and opens it', async () => {
    state.session = makeSession({ id: 'fresh' })
    renderAt('/profile/interview')
    await userEvent.click(screen.getByRole('button', { name: 'Start interview' }))
    expect(await screen.findByRole('region', { name: 'Proposals' })).toBeInTheDocument()
    expect(calls('/api/interview/sessions/', 'POST')).toHaveLength(1)
    expect(calls('/api/interview/sessions/fresh/messages/')).toHaveLength(1)
  })
})

describe('InterviewPage session view', () => {
  it('shows the phases with the current one marked, and the transcript', async () => {
    renderAt('/profile/interview/a1b2')
    const progress = await screen.findByRole('list', { name: 'Interview progress' })
    const current = await within(progress).findByText('Experience')
    await waitFor(() => expect(current.closest('li')).toHaveAttribute('aria-current', 'step'))
    expect(within(progress).getByText('Identity').closest('li')).not.toHaveAttribute('aria-current')
    expect(await screen.findByText('Welcome! What is your name?')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /All interviews/ })).toHaveAttribute('href', '/profile/interview')
  })

  it('shows a pending update with only the fields it changes and the inferred warning', async () => {
    state.pending = [makeProposal({ payload: { full_name: 'Ana Gómez', headline: 'Senior backend developer' }, inferred: true })]
    renderAt('/profile/interview/a1b2')
    const card = await within(proposalsPanel()).findByRole('article')
    expect(within(card).getByText('Profile')).toBeInTheDocument()
    expect(within(card).getByText('Update')).toBeInTheDocument()
    expect(within(card).getByText('Inferred — please verify')).toBeInTheDocument()
    expect(within(card).getByText('You said you lead the backend team.')).toBeInTheDocument()
    expect(await within(card).findByText('Senior backend developer')).toBeInTheDocument()
    expect(within(card).getByText('Now: Developer')).toBeInTheDocument()
    expect(within(card).queryByText('Full name')).not.toBeInTheDocument()
  })

  it('shows what a delete removes and offers no edit', async () => {
    state.pending = [makeProposal({ target: 'experience', op: 'delete', target_id: 4, payload: {} })]
    renderAt('/profile/interview/a1b2')
    const card = await within(proposalsPanel()).findByRole('article')
    expect(within(card).getByText('This entry will be removed:')).toBeInTheDocument()
    expect(await within(card).findByText('Acme')).toBeInTheDocument()
    expect(within(card).getByRole('button', { name: 'Approve' })).toBeInTheDocument()
    expect(within(card).queryByRole('button', { name: 'Edit' })).not.toBeInTheDocument()
  })

  it('approves a proposal: it leaves the list and the profile is fetched again', async () => {
    state.pending = [makeProposal()]
    renderAt('/profile/interview/a1b2')
    const card = await within(proposalsPanel()).findByRole('article')
    await waitFor(() => expect(calls('/api/profile/')).toHaveLength(1))
    await userEvent.click(within(card).getByRole('button', { name: 'Approve' }))

    expect(await within(proposalsPanel()).findByText(/No pending proposals/)).toBeInTheDocument()
    const [[, init]] = calls('/api/interview/proposals/7/approve/', 'POST')
    expect(JSON.parse((init as RequestInit).body as string)).toEqual({})
    await waitFor(() => expect(calls('/api/profile/')).toHaveLength(2))
    expect(await screen.findByText('Proposal applied to your profile.')).toBeInTheDocument()
  })

  it('rejects a proposal', async () => {
    state.pending = [makeProposal()]
    renderAt('/profile/interview/a1b2')
    const card = await within(proposalsPanel()).findByRole('article')
    await userEvent.click(within(card).getByRole('button', { name: 'Reject' }))
    expect(await within(proposalsPanel()).findByText(/No pending proposals/)).toBeInTheDocument()
    expect(calls('/api/interview/proposals/7/reject/', 'POST')).toHaveLength(1)
  })

  it('approves an edited payload and shows field errors next to the field', async () => {
    state.pending = [makeProposal({ payload: { headline: 'Senior backend developer' } })]
    state.resolveResponses = [jsonResponse({ headline: ['Ensure this field has no more than 250 characters.'] }, 400)]
    renderAt('/profile/interview/a1b2')
    const card = await within(proposalsPanel()).findByRole('article')
    await userEvent.click(within(card).getByRole('button', { name: 'Edit' }))

    const field = within(card).getByRole('textbox', { name: 'Headline' })
    expect(field).toHaveValue('Senior backend developer')
    expect(field).toHaveFocus()
    await userEvent.clear(field)
    await userEvent.type(field, 'Staff engineer')
    await userEvent.click(within(card).getByRole('button', { name: 'Approve with changes' }))

    const [[, init]] = calls('/api/interview/proposals/7/approve/', 'POST')
    expect(JSON.parse((init as RequestInit).body as string)).toEqual({ payload: { headline: 'Staff engineer' } })
    expect(await within(card).findByText('Ensure this field has no more than 250 characters.')).toBeInTheDocument()
    expect(within(card).getByRole('textbox', { name: 'Headline' })).toHaveAttribute('aria-invalid', 'true')

    // Fixed and sent again: approved this time.
    await userEvent.click(within(card).getByRole('button', { name: 'Approve with changes' }))
    expect(await within(proposalsPanel()).findByText(/No pending proposals/)).toBeInTheDocument()
  })

  it('opens the editor when a proposal is invalid as proposed', async () => {
    state.pending = [makeProposal({ payload: { email: 'not-an-email' } })]
    state.resolveResponses = [jsonResponse({ email: ['Enter a valid email address.'] }, 400)]
    renderAt('/profile/interview/a1b2')
    const card = await within(proposalsPanel()).findByRole('article')
    await userEvent.click(within(card).getByRole('button', { name: 'Approve' }))
    expect(await within(card).findByText('Enter a valid email address.')).toBeInTheDocument()
    expect(within(card).getByRole('textbox', { name: 'Email' })).toHaveAttribute('aria-invalid', 'true')
  })

  it('refreshes the list when the proposal was already resolved elsewhere (409)', async () => {
    state.pending = [makeProposal()]
    state.resolveResponses = [jsonResponse({ detail: 'Only pending proposals can be approved or rejected.', code: 'not_pending' }, 409)]
    renderAt('/profile/interview/a1b2')
    const card = await within(proposalsPanel()).findByRole('article')
    const before = calls('/proposals/?status=pending').length
    await userEvent.click(within(card).getByRole('button', { name: 'Approve' }))
    expect(await screen.findByText('This proposal was already resolved elsewhere. The list was refreshed.')).toBeInTheDocument()
    await waitFor(() => expect(calls('/proposals/?status=pending').length).toBeGreaterThan(before))
  })

  it('explains a proposal whose entry was deleted (409 target_missing)', async () => {
    state.pending = [makeProposal({ target: 'experience', op: 'update', target_id: 4, payload: { role: 'Lead' } })]
    state.resolveResponses = [jsonResponse({ detail: 'Gone.', code: 'target_missing' }, 409)]
    renderAt('/profile/interview/a1b2')
    const card = await within(proposalsPanel()).findByRole('article')
    await userEvent.click(within(card).getByRole('button', { name: 'Approve' }))
    expect(
      await screen.findByText('The entry this proposal changes no longer exists, so it was rejected. The list was refreshed.'),
    ).toBeInTheDocument()
  })

  it('lists resolved proposals in a collapsible section', async () => {
    state.resolved = [makeProposal({ id: 3, status: 'approved' }), makeProposal({ id: 4, status: 'rejected' })]
    renderAt('/profile/interview/a1b2')
    const summary = await within(proposalsPanel()).findByText('Resolved (2)')
    await userEvent.click(summary)
    expect(within(proposalsPanel()).getByText('Approved')).toBeInTheDocument()
    expect(within(proposalsPanel()).getByText('Rejected')).toBeInTheDocument()
  })
})

describe('InterviewPage chat', () => {
  it('streams the reply, shows live proposals and the tool status, and can stop', async () => {
    const stream = sseStream<InterviewEvent>()
    state.chat = stream.response
    renderAt('/profile/interview/a1b2')
    const input = await screen.findByRole('textbox', { name: 'Your answer' })
    await userEvent.type(input, 'I know Go{Enter}')

    const log = screen.getByRole('log', { name: 'Interview chat' })
    expect(within(log).getByText('I know Go')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Stop' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Send' })).not.toBeInTheDocument()

    act(() => stream.send({ type: 'status', tool: 'propose_profile_change' }))
    expect(await screen.findByText('Drafting a proposal…')).toBeInTheDocument()
    act(() => stream.send({ type: 'proposal', proposal: makeProposal({ id: 11, target: 'skill', op: 'create', payload: { name: 'Go' } }) }))
    expect(await within(proposalsPanel()).findByText('Skill')).toBeInTheDocument()
    act(() => stream.send({ type: 'token', text: 'Noted, Go it is.' }))
    expect(await within(log).findByText('Noted, Go it is.')).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Stop' }))
    expect(await screen.findByRole('button', { name: 'Send' })).toBeInTheDocument()
    expect(within(log).getByText('Noted, Go it is.')).toBeInTheDocument()
  })

  it('moves the stepper when the phase changes and shows the daily cap', async () => {
    const stream = sseStream<InterviewEvent>()
    state.chat = stream.response
    renderAt('/profile/interview/a1b2')
    await userEvent.type(await screen.findByRole('textbox', { name: 'Your answer' }), 'Next{Enter}')
    act(() => stream.send({ type: 'phase', phase: 'skills' }))
    const progress = screen.getByRole('list', { name: 'Interview progress' })
    await waitFor(() => expect(within(progress).getByText('Skills').closest('li')).toHaveAttribute('aria-current', 'step'))
    act(() => {
      stream.send({ type: 'error', code: 'daily_cap', message: 'cap' })
      stream.send({ type: 'done', mutated: false })
      stream.close()
    })
    expect(await screen.findByText(/Today's AI spending limit for this feature has been reached/)).toBeInTheDocument()
  })
})
