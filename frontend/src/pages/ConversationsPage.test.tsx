import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { RouterProvider, createMemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Conversation, ConversationDetail } from '../modules/conversations'
import { onConversationDeleted, onNewConversation, onOpenConversation } from '../modules/assistant'
import { jsonResponse, makeApplication, paginated } from '../test/fixtures'
import { ConversationsPage } from './ConversationsPage'
import { chooseOption, waitForOption } from '../test/select'

function makeConversation(overrides: Partial<Conversation> = {}): Conversation {
  return {
    id: 1,
    thread_id: '11111111-1111-4111-8111-111111111111',
    title: 'Salary negotiation',
    application: null,
    application_label: null,
    company: null,
    company_name: null,
    contact: null,
    contact_name: null,
    created_at: '2026-11-01T10:00:00Z',
    updated_at: '2026-11-01T10:00:00Z',
    last_message_at: '2026-11-02T15:30:00Z',
    ...overrides,
  }
}

type Call = { url: string; method: string; body: unknown }

/** Answers a request before the defaults below, or returns undefined to let them answer. */
type Override = (url: string, method: string) => Response | undefined

function mockApi(list: Conversation[], detail?: ConversationDetail, override?: Override) {
  const calls: Call[] = []
  const fn = vi.fn(async (url: string, init: RequestInit = {}) => {
    const method = init.method ?? 'GET'
    calls.push({ url, method, body: init.body ? JSON.parse(String(init.body)) : undefined })
    const answer = override?.(url, method)
    if (answer) return answer
    if (url.startsWith('/api/assistant/conversations/')) {
      if (method === 'DELETE') return new Response(null, { status: 204 })
      if (method === 'PATCH') return jsonResponse({ ...list[0], ...(JSON.parse(String(init.body)) as object) })
      if (url.includes('?') || url === '/api/assistant/conversations/') return jsonResponse(paginated(list))
      return jsonResponse(detail)
    }
    if (url.startsWith('/api/applications/')) {
      return jsonResponse(paginated([makeApplication({ id: 5, position_title: 'Backend Dev', company: 10, company_name: 'Acme' })]))
    }
    if (url.startsWith('/api/companies/')) return jsonResponse(paginated([{ id: 10, name: 'Acme' }]))
    if (url.startsWith('/api/contacts/')) return jsonResponse(paginated([{ id: 7, full_name: 'Ana Pérez', company: 10 }]))
    return jsonResponse(paginated([]))
  })
  vi.stubGlobal('fetch', fn)
  return calls
}

function renderPage(url = '/conversations') {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const router = createMemoryRouter([{ path: '/conversations', element: <ConversationsPage /> }], { initialEntries: [url] })
  render(
    <QueryClientProvider client={qc}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )
}

const writes = (calls: Call[], method: string) => calls.filter((c) => c.method === method)

beforeEach(() => vi.useRealTimers())
afterEach(() => vi.unstubAllGlobals())

describe('ConversationsPage', () => {
  it('lists conversations with their last activity and links', async () => {
    mockApi([
      makeConversation({
        application: 5,
        application_label: 'Backend Dev @ Acme',
        company: 10,
        company_name: 'Acme',
        contact: 7,
        contact_name: 'Ana Pérez',
      }),
    ])
    renderPage()
    const item = await screen.findByRole('listitem', { name: 'Salary negotiation' })
    expect(within(item).getByText('02/11/2026 12:30')).toBeInTheDocument()
    expect(within(item).getByRole('link', { name: 'Application: Backend Dev @ Acme' })).toHaveAttribute('href', '/applications/5')
    expect(within(item).getByRole('link', { name: 'Company: Acme' })).toHaveAttribute('href', '/companies/10')
    expect(within(item).getByRole('link', { name: 'Contact: Ana Pérez' })).toHaveAttribute('href', '/contacts/7')
  })

  it('shows an empty state', async () => {
    mockApi([])
    renderPage()
    expect(await screen.findByText(/No conversations yet/)).toBeInTheDocument()
  })

  it('searches titles and filters by a linked record from the URL', async () => {
    const calls = mockApi([makeConversation()])
    renderPage('/conversations?company=10')
    await screen.findByRole('listitem', { name: 'Salary negotiation' })
    expect(calls.some((c) => c.url.startsWith('/api/assistant/conversations/?') && c.url.includes('company=10'))).toBe(true)
    // The link filters fold behind the Filters button, which counts the active one.
    await userEvent.click(screen.getByRole('button', { name: 'Filters, 1 active' }))
    expect(screen.getByRole('combobox', { name: 'Company' })).toHaveValue('10')

    await userEvent.type(screen.getByRole('searchbox', { name: 'Search conversations' }), 'salary')
    await waitFor(() => expect(calls.some((c) => c.url.includes('search=salary'))).toBe(true))
  })

  it('renames a conversation inline', async () => {
    const calls = mockApi([makeConversation()])
    renderPage()
    const item = await screen.findByRole('listitem', { name: 'Salary negotiation' })
    await userEvent.click(within(item).getByRole('button', { name: 'Rename' }))
    const field = within(item).getByRole('textbox', { name: 'Title' })
    expect(field).toHaveFocus()
    await userEvent.clear(field)
    await userEvent.type(field, 'Offer at Acme{Enter}')
    await waitFor(() => expect(writes(calls, 'PATCH')).toHaveLength(1))
    const patch = writes(calls, 'PATCH')[0]
    expect(patch.url).toBe('/api/assistant/conversations/11111111-1111-4111-8111-111111111111/')
    expect(patch.body).toEqual({ title: 'Offer at Acme' })
  })

  it('cancels a rename with Escape', async () => {
    const calls = mockApi([makeConversation()])
    renderPage()
    const item = await screen.findByRole('listitem', { name: 'Salary negotiation' })
    await userEvent.click(within(item).getByRole('button', { name: 'Rename' }))
    await userEvent.keyboard('{Escape}')
    expect(within(item).queryByRole('textbox', { name: 'Title' })).not.toBeInTheDocument()
    expect(writes(calls, 'PATCH')).toHaveLength(0)
  })

  it('edits the linked records', async () => {
    const calls = mockApi([makeConversation({ contact: 7, contact_name: 'Ana Pérez' })])
    renderPage()
    const item = await screen.findByRole('listitem', { name: 'Salary negotiation' })
    await userEvent.click(within(item).getByRole('button', { name: 'Edit links' }))
    const form = within(item).getByRole('group', { name: 'Links' })
    await waitForOption(userEvent.setup(), within(form).getByRole('combobox', { name: 'Application' }), 'Backend Dev @ Acme')
    await chooseOption(userEvent.setup(), within(form).getByRole('combobox', { name: 'Application' }), '5')
    // An application brings its company along.
    expect(within(form).getByRole('combobox', { name: 'Company' })).toHaveValue('10')
    await chooseOption(userEvent.setup(), within(form).getByRole('combobox', { name: 'Contact' }), '')
    await userEvent.click(within(form).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(writes(calls, 'PATCH')).toHaveLength(1))
    expect(writes(calls, 'PATCH')[0].body).toEqual({ application: 5, company: 10, contact: null })
  })

  it('cancels a links edit with Escape', async () => {
    const calls = mockApi([makeConversation()])
    renderPage()
    const item = await screen.findByRole('listitem', { name: 'Salary negotiation' })
    await userEvent.click(within(item).getByRole('button', { name: 'Edit links' }))
    await userEvent.click(within(item).getByRole('combobox', { name: 'Application' }))
    // The first Escape only closes the open list; the next one cancels the edit.
    await userEvent.keyboard('{Escape}')
    expect(within(item).getByRole('group', { name: 'Links' })).toBeInTheDocument()
    await userEvent.keyboard('{Escape}')
    expect(within(item).queryByRole('group', { name: 'Links' })).not.toBeInTheDocument()
    expect(writes(calls, 'PATCH')).toHaveLength(0)
  })

  it('shows a rename rejected by the server next to the title', async () => {
    const calls = mockApi([makeConversation()], undefined, (_url, method) =>
      method === 'PATCH' ? jsonResponse({ title: ['Ensure this field has no more than 120 characters.'] }, 400) : undefined,
    )
    renderPage()
    const item = await screen.findByRole('listitem', { name: 'Salary negotiation' })
    await userEvent.click(within(item).getByRole('button', { name: 'Rename' }))
    const field = within(item).getByRole('textbox', { name: 'Title' })
    await userEvent.type(field, ' again{Enter}')
    expect(await within(item).findByText('Ensure this field has no more than 120 characters.')).toBeInTheDocument()
    expect(within(item).getByRole('textbox', { name: 'Title' })).toBeInTheDocument()
    expect(writes(calls, 'PATCH')).toHaveLength(1)
  })

  it('says when a conversation could not be opened', async () => {
    mockApi([makeConversation()], undefined, (url, method) =>
      method === 'GET' && url.endsWith('-111111111111/') ? jsonResponse({ detail: 'boom' }, 500) : undefined,
    )
    const opened = vi.fn()
    const unsubscribe = onOpenConversation(opened)
    renderPage()
    const item = await screen.findByRole('listitem', { name: 'Salary negotiation' })
    await userEvent.click(within(item).getByRole('button', { name: 'Open' }))
    expect(await within(item).findByRole('alert')).toHaveTextContent('could not be opened')
    unsubscribe()
    expect(opened).not.toHaveBeenCalled()
  })

  it('does not open a conversation whose history is gone', async () => {
    const conversation = makeConversation()
    mockApi([conversation], { ...conversation, messages: [], has_history: false })
    const opened = vi.fn()
    const unsubscribe = onOpenConversation(opened)
    renderPage()
    const item = await screen.findByRole('listitem', { name: 'Salary negotiation' })
    await userEvent.click(within(item).getByRole('button', { name: 'Open' }))
    expect(await within(item).findByRole('alert')).toHaveTextContent('has no saved messages')
    unsubscribe()
    expect(opened).not.toHaveBeenCalled()
  })

  it('starts a new conversation in the assistant', async () => {
    mockApi([])
    const started = vi.fn()
    const unsubscribe = onNewConversation(started)
    renderPage()
    await userEvent.click(await screen.findByRole('button', { name: 'New conversation' }))
    unsubscribe()
    expect(started).toHaveBeenCalledTimes(1)
  })

  it('shows an empty state for filters that match nothing', async () => {
    mockApi([])
    renderPage('/conversations?company=10')
    expect(await screen.findByText('No conversations match these filters.')).toBeInTheDocument()
  })

  it('opens a conversation in the assistant with its history', async () => {
    const conversation = makeConversation()
    mockApi([conversation], {
      ...conversation,
      has_history: true,
      messages: [
        { role: 'user', text: 'How do I negotiate?', attachments: [{ id: 3, name: 'offer.pdf', media_type: 'application/pdf' }] },
        { role: 'assistant', text: 'Start high.', attachments: [] },
      ],
    })
    const opened = vi.fn()
    const unsubscribe = onOpenConversation(opened)
    renderPage()
    const item = await screen.findByRole('listitem', { name: 'Salary negotiation' })
    await userEvent.click(within(item).getByRole('button', { name: 'Open' }))
    await waitFor(() => expect(opened).toHaveBeenCalledTimes(1))
    unsubscribe()
    const [request] = opened.mock.calls[0]
    expect(request.threadId).toBe(conversation.thread_id)
    expect(request.messages.map((m: { role: string; text: string }) => [m.role, m.text])).toEqual([
      ['user', 'How do I negotiate?'],
      ['assistant', 'Start high.'],
    ])
    expect(request.messages[0].attachments).toEqual([{ id: 3, name: 'offer.pdf' }])
  })

  it('keeps the dialog open when the assistant is busy in the conversation', async () => {
    const calls = mockApi([makeConversation()], undefined, (_url, method) =>
      method === 'DELETE' ? jsonResponse({ detail: 'The assistant is answering in this conversation.', code: 'busy' }, 409) : undefined,
    )
    const deleted = vi.fn()
    const unsubscribe = onConversationDeleted(deleted)
    renderPage()
    const item = await screen.findByRole('listitem', { name: 'Salary negotiation' })
    await userEvent.click(within(item).getByRole('button', { name: 'Delete' }))
    const dialog = screen.getByRole('dialog', { name: 'Delete conversation' })
    await userEvent.click(within(dialog).getByRole('button', { name: 'Delete' }))
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('still answering in this conversation')
    expect(screen.getByRole('dialog', { name: 'Delete conversation' })).toBeInTheDocument()
    unsubscribe()
    expect(deleted).not.toHaveBeenCalled()
    expect(writes(calls, 'DELETE')).toHaveLength(1)
  })

  it('goes back a page after deleting the last conversation of a later page', async () => {
    const firstPage = Array.from({ length: 25 }, (_, i) =>
      makeConversation({ id: i + 1, thread_id: `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`, title: `First page ${i}` }),
    )
    const lonely = makeConversation({ id: 99, title: 'Only one on page two' })
    let remaining = [...firstPage, lonely]
    mockApi([], undefined, (url, method) => {
      if (!url.startsWith('/api/assistant/conversations/')) return undefined
      if (method === 'DELETE') {
        remaining = remaining.filter((c) => !url.includes(c.thread_id))
        return new Response(null, { status: 204 })
      }
      const page = Number(new URL(url, 'http://test').searchParams.get('page') ?? '1')
      const results = remaining.slice((page - 1) * 25, page * 25)
      if (!results.length && page > 1) return jsonResponse({ detail: 'Invalid page.' }, 404)
      return jsonResponse({ count: remaining.length, next: null, previous: null, results })
    })
    renderPage()
    await screen.findByRole('listitem', { name: 'First page 0' })
    await userEvent.click(screen.getByRole('button', { name: 'Next' }))
    const item = await screen.findByRole('listitem', { name: 'Only one on page two' })
    await userEvent.click(within(item).getByRole('button', { name: 'Delete' }))
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete' }))
    expect(await screen.findByRole('listitem', { name: 'First page 0' })).toBeInTheDocument()
    expect(screen.queryByRole('listitem', { name: 'Only one on page two' })).not.toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('deletes after confirming in a dialog', async () => {
    const calls = mockApi([makeConversation()])
    renderPage()
    const item = await screen.findByRole('listitem', { name: 'Salary negotiation' })
    await userEvent.click(within(item).getByRole('button', { name: 'Delete' }))
    const dialog = screen.getByRole('dialog', { name: 'Delete conversation' })
    expect(within(dialog).getByText(/Salary negotiation/)).toBeInTheDocument()
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(writes(calls, 'DELETE')).toHaveLength(0)

    await userEvent.click(within(item).getByRole('button', { name: 'Delete' }))
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete' }))
    await waitFor(() => expect(writes(calls, 'DELETE')).toHaveLength(1))
    expect(writes(calls, 'DELETE')[0].url).toBe('/api/assistant/conversations/11111111-1111-4111-8111-111111111111/')
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  })
})
