import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, within } from '@testing-library/react'
import { RouterProvider, createMemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Dashboard } from '../api/types'
import i18n from '../i18n'
import { jsonResponse, makeApplication, makeChoices } from '../test/fixtures'
import { DashboardPage } from './DashboardPage'

function makeDashboard(overrides: Partial<Dashboard> = {}): Dashboard {
  return {
    total: 0,
    status_counts: {},
    stale_count: 0,
    stale_applications: [],
    next_actions: { total: 0, overdue_count: 0, today_count: 0, next_7_days_count: 0, applications: [] },
    applications_per_week: [],
    recent_events: [],
    ...overrides,
  }
}

let dashboard: Dashboard

function renderDashboard() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const router = createMemoryRouter([{ path: '/', element: <DashboardPage /> }], { initialEntries: ['/'] })
  render(
    <QueryClientProvider client={qc}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  dashboard = makeDashboard()
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => jsonResponse(url.startsWith('/api/choices/') ? makeChoices() : dashboard)),
  )
})

afterEach(() => vi.unstubAllGlobals())

describe('DashboardPage metrics link', () => {
  it('links to the conversion metrics page', async () => {
    renderDashboard()
    expect(await screen.findByRole('link', { name: 'What works? See conversion metrics' })).toHaveAttribute('href', '/metrics')
  })
})

describe('DashboardPage new opportunities', () => {
  it('links the count of new opportunities to the inbox', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) =>
        jsonResponse(
          url.startsWith('/api/choices/')
            ? makeChoices()
            : url.startsWith('/api/opportunities/summary/')
              ? { counts: { new: 4, saved: 0, dismissed: 0, applied: 0 }, latest_run: null, ai: {} }
              : dashboard,
        ),
      ),
    )
    renderDashboard()
    expect(await screen.findByRole('link', { name: 'New opportunities: 4' })).toHaveAttribute('href', '/opportunities')
  })
})

describe('DashboardPage applications per week', () => {
  const weeks = [
    { week_start: '2026-10-05', count: 1 },
    { week_start: '2026-10-26', count: 3 },
  ]

  it('labels weeks day-first (dd/mm) with a full dd/mm/yyyy tooltip', async () => {
    dashboard = makeDashboard({ applications_per_week: weeks })
    renderDashboard()
    const chart = await screen.findByRole('list', { name: 'Applications per week' })
    const items = within(chart).getAllByRole('listitem')
    expect(items[0]).toHaveTextContent('05/10')
    expect(items[1]).toHaveTextContent('26/10')
    expect(within(chart).queryByText('10-26')).not.toBeInTheDocument()
    expect(items[1].querySelector('[title]')).toHaveAttribute('title', 'Week of 26/10/2026: 3')
  })

  it('keeps day-first labels in Spanish', async () => {
    await i18n.changeLanguage('es')
    dashboard = makeDashboard({ applications_per_week: weeks })
    renderDashboard()
    const chart = await screen.findByRole('list', { name: 'Postulaciones por semana' })
    expect(within(chart).getAllByRole('listitem')[1]).toHaveTextContent('26/10')
  })
})

describe('DashboardPage upcoming next steps', () => {
  it('lists next steps with counts and links', async () => {
    dashboard = makeDashboard({
      next_actions: {
        total: 3,
        overdue_count: 1,
        today_count: 1,
        next_7_days_count: 1,
        applications: [
          makeApplication({ id: 5, position_title: 'Data Engineer', next_action: 'Send references', next_action_due: '2026-10-20', next_action_overdue: true }),
        ],
      },
    })
    renderDashboard()
    const card = (await screen.findByRole('heading', { name: 'Upcoming next steps' })).closest('section') as HTMLElement
    expect(within(card).getByText('Send references')).toBeInTheDocument()
    expect(within(card).getByRole('link', { name: 'Data Engineer' })).toHaveAttribute('href', '/applications/5')
    expect(within(card).getByRole('img', { name: /Next step overdue: Send references/ })).toBeInTheDocument()
    expect(within(card).getByRole('link', { name: 'View all (3)' })).toHaveAttribute(
      'href',
      '/applications?has_next_action=true&ordering=next_action_due',
    )
    expect(within(card).getByText('Overdue', { selector: 'dt' }).nextElementSibling).toHaveTextContent('1')
  })

  it('shows an empty state without next steps', async () => {
    renderDashboard()
    expect(await screen.findByText('No next steps planned. Add one from any open application.')).toBeInTheDocument()
  })
})

describe('DashboardPage loading', () => {
  it('shows a busy card skeleton until the data arrives', async () => {
    renderDashboard()
    const skeleton = screen.getByTestId('skeleton')
    expect(skeleton).toHaveAttribute('aria-busy', 'true')
    expect(within(skeleton).getByRole('status')).toHaveTextContent('Loading…')
    expect(await screen.findByRole('heading', { level: 1 })).toBeInTheDocument()
    expect(screen.queryByTestId('skeleton')).not.toBeInTheDocument()
  })
})
