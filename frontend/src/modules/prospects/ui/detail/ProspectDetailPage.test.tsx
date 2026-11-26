import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { RouterProvider, createMemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Prospect, ProspectEvent } from '../../model/types'
import { todayIso } from '../../../../shared/lib'
import { jsonResponse, makeApplication, makeProspect } from '../../../../test/fixtures'
import { ProspectDetailPage } from './ProspectDetailPage'
import { chooseOption } from '../../../../test/select'

let prospect: Prospect
let timeline: ProspectEvent[]
let fetchMock: ReturnType<typeof vi.fn>

const event = (overrides: Partial<ProspectEvent>): ProspectEvent => ({
  id: 1,
  prospect: 5,
  contact: 20,
  contact_name: 'Jane Doe',
  date: '2026-10-17',
  event_type: 'sent',
  description: '',
  created_at: '2026-10-17T00:00:00Z',
  ...overrides,
})

function renderDetail() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const router = createMemoryRouter(
    [
      { path: '/prospects/:id', element: <ProspectDetailPage /> },
      { path: '/applications/:id', element: <p>application page</p> },
    ],
    { initialEntries: ['/prospects/5'] },
  )
  render(
    <QueryClientProvider client={qc}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )
  return { router, qc }
}

const posts = () =>
  fetchMock.mock.calls
    .filter(([, init]) => (init as RequestInit | undefined)?.method === 'POST')
    .map(([url, init]) => [url as string, JSON.parse(String((init as RequestInit).body))])

beforeEach(() => {
  prospect = makeProspect()
  timeline = []
  fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method === 'POST') {
      if (url === '/api/prospects/5/convert/') return jsonResponse(makeApplication({ id: 77 }), 201)
      if (url === '/api/prospects/5/events/') return jsonResponse(event({ event_type: 'note' }), 201)
      prospect = { ...prospect, status: 'sent', sent_at: JSON.parse(String(init.body)).date ?? todayIso() }
      return jsonResponse(prospect)
    }
    if (url.startsWith('/api/prospects/5/events/')) return jsonResponse(timeline)
    if (url.startsWith('/api/prospects/5/')) return jsonResponse(prospect)
    return jsonResponse({})
  })
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => vi.unstubAllGlobals())

const actions = () => screen.findByRole('region', { name: 'Next move' })

describe('ProspectDetailPage', () => {
  it('shows the prospect with its status and translated details', async () => {
    renderDetail()
    expect(await screen.findByRole('heading', { name: /Initech Labs/, level: 1 })).toHaveTextContent('Researched')
    expect(screen.getByText('Agency')).toBeInTheDocument()
    expect(screen.getByText('Nearshore staffing for US clients')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Jane Doe' })).toHaveAttribute('href', '/contacts/20')
  })

  it('marks as sent today by default', async () => {
    const user = userEvent.setup()
    renderDetail()
    const card = await actions()
    expect(within(card).getByLabelText('Date')).toHaveValue(todayIso())
    await user.click(within(card).getByRole('button', { name: 'Mark sent' }))
    await waitFor(() => expect(posts()).toEqual([['/api/prospects/5/mark-sent/', { date: todayIso() }]]))
  })

  it('marks as sent with a past date', async () => {
    const user = userEvent.setup()
    renderDetail()
    const card = await actions()
    const date = within(card).getByLabelText('Date')
    await user.clear(date)
    await user.type(date, '2026-10-17')
    await user.click(within(card).getByRole('button', { name: 'Mark sent' }))
    await waitFor(() => expect(posts()).toEqual([['/api/prospects/5/mark-sent/', { date: '2026-10-17' }]]))
  })

  it('defaults to the Córdoba date at the time of the click, not at mount', async () => {
    // Opened at 23:50 on Oct 27 in Córdoba, clicked at 00:10 on Oct 28.
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-10-28T02:50:00Z'))
    try {
      const user = userEvent.setup()
      renderDetail()
      const card = await actions()
      expect(within(card).getByLabelText('Date')).toHaveValue('2026-10-27')
      vi.setSystemTime(new Date('2026-10-28T03:10:00Z'))
      await user.click(within(card).getByRole('button', { name: 'Mark sent' }))
      await waitFor(() => expect(posts()).toEqual([['/api/prospects/5/mark-sent/', { date: '2026-10-28' }]]))
    } finally {
      vi.useRealTimers()
    }
  })

  it('dates a note at the time it is added', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-10-28T02:50:00Z'))
    try {
      const user = userEvent.setup()
      renderDetail()
      const form = await screen.findByRole('form', { name: 'Add a note' })
      vi.setSystemTime(new Date('2026-10-28T03:10:00Z'))
      await user.type(within(form).getByRole('textbox', { name: 'Description' }), 'Late note')
      await user.click(within(form).getByRole('button', { name: 'Add note' }))
      await waitFor(() =>
        expect(posts()).toEqual([['/api/prospects/5/events/', { date: '2026-10-28', event_type: 'note', description: 'Late note' }]]),
      )
    } finally {
      vi.useRealTimers()
    }
  })

  it('offers the follow-up and reply actions once sent', async () => {
    const user = userEvent.setup()
    prospect = makeProspect({ status: 'sent', sent_at: '2026-10-17', next_action: 'Follow up', next_action_due: '2026-10-22', next_action_overdue: true })
    renderDetail()
    const card = await actions()
    expect(within(card).queryByRole('button', { name: 'Mark sent' })).not.toBeInTheDocument()
    await user.click(within(card).getByRole('button', { name: 'Log follow-up' }))
    await user.click(within(card).getByRole('button', { name: 'Got reply' }))
    await waitFor(() => expect(posts().map(([url]) => url)).toEqual(['/api/prospects/5/follow-up/', '/api/prospects/5/reply/']))
    expect(screen.getByRole('region', { name: 'Next step' })).toHaveTextContent('Follow up')
    expect(screen.getByRole('region', { name: 'Next step' })).toHaveTextContent('22/10/2026')
  })

  it('closes with a reason', async () => {
    const user = userEvent.setup()
    prospect = makeProspect({ status: 'follow_up_2' })
    renderDetail()
    const card = await actions()
    await chooseOption(user, within(card).getByRole('combobox', { name: 'Close reason' }), 'no_reply')
    await user.click(within(card).getByRole('button', { name: 'Close' }))
    await waitFor(() => expect(posts()).toEqual([['/api/prospects/5/close/', { date: todayIso(), close_reason: 'no_reply' }]]))
  })

  it('converts to an application after asking for the position title, then opens it', async () => {
    const user = userEvent.setup()
    const { router } = renderDetail()
    const card = await actions()
    await user.click(within(card).getByRole('button', { name: 'Convert to application' }))
    const dialog = screen.getByRole('dialog', { name: 'Convert to application' })
    await user.click(within(dialog).getByRole('button', { name: 'Create application' }))
    expect(within(dialog).getByText('Enter the position title.')).toBeInTheDocument()
    expect(posts()).toEqual([])

    await user.type(within(dialog).getByRole('textbox', { name: 'Position title' }), 'Python Developer')
    await user.click(within(dialog).getByRole('button', { name: 'Create application' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/applications/77'))
    expect(posts()).toEqual([['/api/prospects/5/convert/', { position_title: 'Python Developer' }]])
  })

  it('links the converted application instead of offering to convert again', async () => {
    prospect = makeProspect({ status: 'closed', close_reason: 'converted', application: 77, application_title: 'Python Developer' })
    renderDetail()
    const card = await actions()
    expect(within(card).getByText('Closed: Converted')).toBeInTheDocument()
    expect(within(card).queryByRole('button', { name: 'Convert to application' })).not.toBeInTheDocument()
    expect(within(card).getByRole('link', { name: 'View application' })).toHaveAttribute('href', '/applications/77')
  })

  it('renders the timeline with translated event types and dd/mm/yyyy dates', async () => {
    timeline = [
      event({ id: 2, date: '2026-10-24', event_type: 'follow_up', description: 'Follow-up 1' }),
      event({ id: 1, date: '2026-10-17', event_type: 'sent' }),
    ]
    renderDetail()
    const card = await screen.findByRole('region', { name: 'Timeline' })
    const items = await within(card).findAllByRole('listitem')
    expect(items[0]).toHaveTextContent('24/10/2026')
    expect(items[0]).toHaveTextContent('Follow-up')
    expect(items[1]).toHaveTextContent('17/10/2026')
    expect(items[1]).toHaveTextContent('Message sent')
  })

  it('adds a note to the timeline', async () => {
    const user = userEvent.setup()
    renderDetail()
    const form = await screen.findByRole('form', { name: 'Add a note' })
    await user.type(within(form).getByRole('textbox', { name: 'Description' }), 'Liked their post')
    await user.click(within(form).getByRole('button', { name: 'Add note' }))
    await waitFor(() =>
      expect(posts()).toEqual([['/api/prospects/5/events/', { date: todayIso(), event_type: 'note', description: 'Liked their post' }]]),
    )
  })

  it('is translated to Spanish', async () => {
    const { default: i18n } = await import('../../../../shared/i18n')
    await i18n.changeLanguage('es')
    prospect = makeProspect({ status: 'sent', next_action: 'Follow up', next_action_due: '2026-10-22' })
    renderDetail()
    const card = await screen.findByRole('region', { name: 'Próxima acción' })
    expect(within(card).getByRole('button', { name: 'Registrar seguimiento' })).toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'Próximo paso' })).toHaveTextContent('Hacer seguimiento')
  })
})
