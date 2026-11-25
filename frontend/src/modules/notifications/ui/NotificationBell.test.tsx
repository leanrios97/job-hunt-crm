import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { RouterProvider, createMemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { NotificationList } from '../model/types'
import {
  jsonResponse,
  makeNextActionNotification,
  makeNotification,
  makeProspectNotification,
  notificationList,
} from '../../../test/fixtures'
import { NextActionIndicator } from '../../applications'
import { NotificationBell } from './NotificationBell'

let list: NotificationList
let fetchMock: ReturnType<typeof vi.fn>

function renderBell() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const router = createMemoryRouter(
    [
      { path: '/', element: <NotificationBell /> },
      { path: '/applications/:id', element: <p>detail page</p> },
      { path: '/prospects/:id', element: <p>prospect page</p> },
    ],
    { initialEntries: ['/'] },
  )
  render(
    <QueryClientProvider client={qc}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )
  return router
}

function posts() {
  return fetchMock.mock.calls
    .filter(([, init]) => (init as RequestInit | undefined)?.method === 'POST')
    .map(([url]) => url as string)
}

const bellButton = () => screen.getByRole('button', { name: /^Notifications/ })

beforeEach(() => {
  list = notificationList([])
  fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method === 'POST') return jsonResponse({})
    if (url.startsWith('/api/notifications/')) return jsonResponse(list)
    return jsonResponse({})
  })
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => vi.unstubAllGlobals())

describe('NotificationBell', () => {
  it('links the new opportunities of the daily search to the inbox', async () => {
    list = notificationList([
      { ...makeNotification({ id: 5 }), kind: 'new_opportunities', application: null, prospect: null, count: 3 } as never,
    ])
    const user = userEvent.setup()
    renderBell()
    await user.click(await screen.findByRole('button', { name: 'Notifications (1 unread)' }))
    const link = await screen.findByRole('link', { name: /Daily search: 3 new opportunities that fit your profile/ })
    expect(link).toHaveAttribute('href', '/opportunities')
    expect(screen.getByRole('button', { name: 'Dismiss: New opportunities' })).toBeInTheDocument()
  })

  it('shows the unread count in the badge', async () => {
    list = notificationList([makeNotification({ id: 1 }), makeNotification({ id: 2 }), makeNotification({ id: 3, read_at: '2026-10-20T00:00:00Z' })])
    renderBell()
    expect(await screen.findByRole('button', { name: 'Notifications (2 unread)' })).toBeInTheDocument()
    expect(screen.getByTestId('notification-badge')).toHaveTextContent('2')
  })

  it('caps the badge at 9+', async () => {
    list = notificationList(Array.from({ length: 12 }, (_, i) => makeNotification({ id: i + 1 })))
    renderBell()
    expect(await screen.findByText('9+')).toBeInTheDocument()
  })

  it('hides the badge when everything is read', async () => {
    list = notificationList([makeNotification({ read_at: '2026-10-20T00:00:00Z' })])
    renderBell()
    await waitFor(() => expect(fetchMock).toHaveBeenCalled())
    expect(bellButton()).toHaveAccessibleName('Notifications')
    expect(screen.queryByTestId('notification-badge')).not.toBeInTheDocument()
  })

  it('opens a panel with an empty state', async () => {
    const user = userEvent.setup()
    renderBell()
    expect(bellButton()).toHaveAttribute('aria-expanded', 'false')
    await user.click(bellButton())
    expect(bellButton()).toHaveAttribute('aria-expanded', 'true')
    expect(await screen.findByText('You are all caught up.')).toBeInTheDocument()
  })

  it('lists stale applications with the days without contact', async () => {
    const user = userEvent.setup()
    list = notificationList([makeNotification()])
    renderBell()
    await user.click(await screen.findByRole('button', { name: 'Notifications (1 unread)' }))
    const panel = screen.getByRole('dialog', { name: 'Notifications' })
    expect(within(panel).getByRole('link')).toHaveTextContent('Backend Engineer @ Acme — 15 days without contact')
  })

  it('marks a notification as read and navigates to the application', async () => {
    const user = userEvent.setup()
    list = notificationList([makeNotification({ id: 7, application: { ...makeNotification().application, id: 42 } })])
    const router = renderBell()
    await user.click(await screen.findByRole('button', { name: /Notifications/ }))
    await user.click(screen.getByRole('link', { name: /Backend Engineer/ }))
    await waitFor(() => expect(posts()).toContain('/api/notifications/7/read/'))
    expect(router.state.location.pathname).toBe('/applications/42')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('does not mark an already read notification again', async () => {
    const user = userEvent.setup()
    list = notificationList([makeNotification({ id: 7, read_at: '2026-10-20T00:00:00Z' })])
    renderBell()
    await user.click(await screen.findByRole('button', { name: 'Notifications' }))
    await user.click(await screen.findByRole('link', { name: /Backend Engineer/ }))
    expect(posts()).toEqual([])
  })

  describe('content notifications', () => {
    const contentNotification = (kind: string, content: Record<string, unknown>, id = 21) =>
      ({
        ...makeNotification({ id }),
        kind,
        application: null,
        prospect: null,
        content_target_id: 5,
        content: { target: 'variant', id: 5, title: 'Reel de n8n', project: 3, piece: 8, ...content },
      }) as never

    it.each([
      ['content_publication_overdue', 'Publicación atrasada: Reel de n8n'],
      ['content_publication_due_today', 'Publicación para hoy: Reel de n8n'],
      ['content_production_overdue', 'Producción atrasada: Reel de n8n'],
    ])('words %s in Spanish and links to the piece', async (kind, text) => {
      list = notificationList([contentNotification(kind, {})])
      const user = userEvent.setup()
      renderBell()
      await user.click(await screen.findByRole('button', { name: 'Notifications (1 unread)' }))
      const link = await screen.findByRole('link', { name: new RegExp(text) })
      expect(link).toHaveAttribute('href', '/content/pieces/8')
      expect(screen.getByRole('button', { name: 'Dismiss: Reel de n8n' })).toBeInTheDocument()
    })

    it('marks it as read and opens the piece page', async () => {
      list = notificationList([contentNotification('content_publication_overdue', {}, 33)])
      const user = userEvent.setup()
      const router = renderBell()
      await user.click(await screen.findByRole('button', { name: /Notifications/ }))
      await user.click(screen.getByRole('link', { name: /Publicación atrasada/ }))
      await waitFor(() => expect(posts()).toContain('/api/notifications/33/read/'))
      expect(router.state.location.pathname).toBe('/content/pieces/8')
    })

    it('keeps the other kinds working next to it', async () => {
      list = notificationList([contentNotification('content_publication_overdue', {}, 2), makeNotification({ id: 1 })])
      const user = userEvent.setup()
      renderBell()
      await user.click(await screen.findByRole('button', { name: /Notifications/ }))
      expect(await screen.findByRole('link', { name: /Backend Engineer @ Acme — 15 days without contact/ })).toBeInTheDocument()
      expect(screen.getByRole('link', { name: /Publicación atrasada/ })).toBeInTheDocument()
    })
  })

  it('dismisses a single notification', async () => {
    const user = userEvent.setup()
    list = notificationList([makeNotification({ id: 7 })])
    renderBell()
    await user.click(await screen.findByRole('button', { name: /Notifications/ }))
    await user.click(screen.getByRole('button', { name: 'Dismiss: Backend Engineer @ Acme' }))
    await waitFor(() => expect(posts()).toEqual(['/api/notifications/7/dismiss/']))
  })

  it('marks every notification as read', async () => {
    const user = userEvent.setup()
    list = notificationList([makeNotification({ id: 1 }), makeNotification({ id: 2 })])
    renderBell()
    await user.click(await screen.findByRole('button', { name: /Notifications/ }))
    await user.click(screen.getByRole('button', { name: 'Mark all as read' }))
    await waitFor(() => expect(posts()).toEqual(['/api/notifications/read-all/']))
  })

  it('disables "mark all as read" when nothing is unread', async () => {
    const user = userEvent.setup()
    list = notificationList([makeNotification({ read_at: '2026-10-20T00:00:00Z' })])
    renderBell()
    await user.click(await screen.findByRole('button', { name: 'Notifications' }))
    expect(screen.getByRole('button', { name: 'Mark all as read' })).toBeDisabled()
  })

  it('closes on Escape and returns focus to the bell', async () => {
    const user = userEvent.setup()
    renderBell()
    await user.click(bellButton())
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(bellButton()).toHaveFocus()
  })

  it('closes on an outside click', async () => {
    const user = userEvent.setup()
    renderBell()
    await user.click(bellButton())
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    await user.click(document.body)
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('renders a due next step with its action and due date', async () => {
    const user = userEvent.setup()
    list = notificationList([makeNextActionNotification({ id: 1, reference_date: '2026-10-27' }, 'today'), makeNotification({ id: 2 })])
    renderBell()
    await user.click(await screen.findByRole('button', { name: 'Notifications (2 unread)' }))
    const links = within(screen.getByRole('dialog', { name: 'Notifications' })).getAllByRole('link')
    expect(links[0]).toHaveTextContent('Send references — Backend Engineer @ Acme · due today')
    expect(links[1]).toHaveTextContent('Backend Engineer @ Acme — 15 days without contact')
  })

  it('renders an overdue next step with the date it was due', async () => {
    const user = userEvent.setup()
    list = notificationList([makeNextActionNotification({ reference_date: '2026-10-20' })])
    renderBell()
    await user.click(await screen.findByRole('button', { name: /Notifications/ }))
    expect(screen.getByRole('link')).toHaveTextContent('Send references — Backend Engineer @ Acme · overdue since 20/10/2026')
  })

  it("trusts the server's flags over the browser clock, agreeing with the indicator", async () => {
    // The browser is already on Oct 29 (or in another zone); the server says the step is
    // due today in the user's time zone. Both the bell and the indicator must say "today".
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-10-29T12:00:00Z'))
    try {
      const user = userEvent.setup()
      const notification = makeNextActionNotification({ reference_date: '2026-10-27' }, 'today')
      list = notificationList([notification])
      renderBell()
      await user.click(await screen.findByRole('button', { name: /Notifications/ }))
      expect(screen.getByRole('link')).toHaveTextContent('Send references — Backend Engineer @ Acme · due today')
      render(<NextActionIndicator application={notification.application} />)
      expect(screen.getByRole('img', { name: 'Next step due today: Send references' })).toBeInTheDocument()
    } finally {
      vi.useRealTimers()
    }
  })

  it('dismisses a next-step notification like any other', async () => {
    const user = userEvent.setup()
    list = notificationList([makeNextActionNotification({ id: 9 })])
    renderBell()
    await user.click(await screen.findByRole('button', { name: /Notifications/ }))
    await user.click(screen.getByRole('button', { name: 'Dismiss: Backend Engineer @ Acme' }))
    await waitFor(() => expect(posts()).toEqual(['/api/notifications/9/dismiss/']))
  })

  it('is translated to Spanish', async () => {
    const { default: i18n } = await import('../../../shared/i18n')
    await i18n.changeLanguage('es')
    const user = userEvent.setup()
    list = notificationList([makeNotification()])
    renderBell()
    await user.click(await screen.findByRole('button', { name: 'Notificaciones (1 sin leer)' }))
    expect(screen.getByRole('link')).toHaveTextContent('Backend Engineer @ Acme — 15 días sin contacto')
  })

  it('renders a due prospect follow-up and links to the prospect', async () => {
    const user = userEvent.setup()
    list = notificationList([makeProspectNotification({ id: 4 }), makeNotification({ id: 2 })])
    const router = renderBell()
    await user.click(await screen.findByRole('button', { name: 'Notifications (2 unread)' }))
    const links = within(screen.getByRole('dialog', { name: 'Notifications' })).getAllByRole('link')
    expect(links[0]).toHaveTextContent('Outreach: Follow up — Jane Doe @ Initech Labs · overdue since 22/10/2026')
    expect(links[1]).toHaveTextContent('Backend Engineer @ Acme — 15 days without contact')
    await user.click(links[0])
    await waitFor(() => expect(posts()).toContain('/api/notifications/4/read/'))
    expect(router.state.location.pathname).toBe('/prospects/5')
  })

  it('names a prospect without a contact by its company', async () => {
    const user = userEvent.setup()
    const base = makeProspectNotification()
    list = notificationList([
      makeProspectNotification({
        id: 6,
        prospect: { ...base.prospect, contact_name: null, next_action_overdue: false, next_action_due_today: true },
      }),
    ])
    renderBell()
    await user.click(await screen.findByRole('button', { name: /Notifications/ }))
    expect(screen.getByRole('link')).toHaveTextContent('Outreach: Follow up — Initech Labs · due today')
    await user.click(screen.getByRole('button', { name: 'Dismiss: Initech Labs' }))
    await waitFor(() => expect(posts()).toEqual(['/api/notifications/6/dismiss/']))
  })

  it('translates prospect reminders to Spanish', async () => {
    const { default: i18n } = await import('../../../shared/i18n')
    await i18n.changeLanguage('es')
    const user = userEvent.setup()
    list = notificationList([makeProspectNotification()])
    renderBell()
    await user.click(await screen.findByRole('button', { name: 'Notificaciones (1 sin leer)' }))
    expect(screen.getByRole('link')).toHaveTextContent('Prospección: Hacer seguimiento — Jane Doe @ Initech Labs · vencido desde el 22/10/2026')
  })
})
