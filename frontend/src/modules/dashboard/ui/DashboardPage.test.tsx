import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, within } from '@testing-library/react'
import { RouterProvider, createMemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Dashboard } from '../model/types'
import i18n from '../../../shared/i18n'
import { jsonResponse, makeApplication, makeChoices } from '../../../test/fixtures'
import { DashboardPage } from './DashboardPage'

function makeDashboard(overrides: Partial<Dashboard> = {}): Dashboard {
  return {
    total: 0,
    active_count: 0,
    response_rate_90d: {
      total: 0,
      responded: 0,
      rate: null,
      previous_total: 0,
      previous_responded: 0,
      previous_rate: null,
      delta: null,
      delta_pct_points: null,
    },
    ghosting_count: 0,
    ghosting_days: 14,
    overdue_actions_count: 0,
    prospects: {
      pipeline: { researched: 0, sent: 0, follow_up_1: 0, follow_up_2: 0, replied: 0, call: 0, closed: 0 },
      overdue_count: 0,
      close_reasons: { no_reply: 0, not_now: 0, not_interested: 0, converted: 0 },
    },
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
    expect(await screen.findByRole('link', { name: /^New opportunities: 4./ })).toHaveAttribute('href', '/opportunities')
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

describe('DashboardPage headline KPIs', () => {
  it('shows the active count instead of the deprecated total', async () => {
    dashboard = makeDashboard({ total: 40, active_count: 12 })
    renderDashboard()
    expect(await screen.findByRole('link', { name: '12 active applications' })).toHaveAttribute('href', '/applications')
    expect(screen.queryByText('Total')).not.toBeInTheDocument()
  })

  it('shows the 90-day response rate with an arrow and points versus the previous 90 days', async () => {
    dashboard = makeDashboard({
      response_rate_90d: {
        total: 20,
        responded: 8,
        rate: 0.4,
        previous_total: 10,
        previous_responded: 3,
        previous_rate: 0.3,
        delta: 0.1,
        delta_pct_points: 10,
      },
    })
    renderDashboard()
    const card = (await screen.findByText('Response rate (90d)')).closest('a') as HTMLElement
    expect(card).toHaveTextContent('40%')
    expect(card).toHaveTextContent('▲ +10.0 pp')
    expect(card).toHaveTextContent('vs previous 90 days')
    expect(card).toHaveAttribute('href', '/metrics?period=90')
  })

  it('shows a down arrow for a drop and a neutral state without data', async () => {
    dashboard = makeDashboard({
      response_rate_90d: { total: 10, responded: 2, rate: 0.2, previous_total: 10, previous_responded: 5, previous_rate: 0.5, delta: -0.3, delta_pct_points: -30 },
    })
    renderDashboard()
    expect(await screen.findByText('-30.0 pp')).toBeInTheDocument()
  })

  it('is neutral when there is nothing to compare', async () => {
    renderDashboard()
    const card = (await screen.findByText('Response rate (90d)')).closest('a') as HTMLElement
    expect(card).toHaveTextContent('—')
    expect(card).toHaveTextContent('no comparison')
    expect(card).not.toHaveTextContent('pp')
  })

  it('shows ghosting with its day threshold, linking to the ghosted list', async () => {
    dashboard = makeDashboard({ ghosting_count: 5, ghosting_days: 21 })
    renderDashboard()
    const card = (await screen.findByText('No response after 21 days')).closest('a') as HTMLElement
    expect(card).toHaveTextContent('5')
    expect(card).toHaveAttribute('href', '/applications?ghosted=true')
  })

  it('shows overdue actions, linking to the next steps list', async () => {
    dashboard = makeDashboard({ overdue_actions_count: 3 })
    renderDashboard()
    const card = (await screen.findByText('Overdue actions')).closest('a') as HTMLElement
    expect(card).toHaveTextContent('3')
    expect(card).toHaveAttribute('href', '/applications?has_next_action=true&ordering=next_action_due')
  })

  it('keeps the per-status cards', async () => {
    dashboard = makeDashboard({ status_counts: { applied: 4, rejected: 0 } as Dashboard['status_counts'] })
    renderDashboard()
    expect(await screen.findByRole('link', { name: /Applied/ })).toHaveAttribute('href', '/applications?status=applied')
  })
})

describe('DashboardPage weekly chart empty state', () => {
  it('explains an all-zero chart instead of drawing empty bars', async () => {
    dashboard = makeDashboard({
      applications_per_week: [
        { week_start: '2026-10-05', count: 0 },
        { week_start: '2026-10-12', count: 0 },
      ],
    })
    renderDashboard()
    expect(await screen.findByText('No applications sent in the last 8 weeks.')).toBeInTheDocument()
    expect(screen.queryByRole('list', { name: 'Applications per week' })).not.toBeInTheDocument()
  })
})

describe('DashboardPage prospects summary', () => {
  it('shows the pipeline, overdue follow-ups and close reasons', async () => {
    dashboard = makeDashboard({
      prospects: {
        pipeline: { researched: 2, sent: 3, follow_up_1: 1, follow_up_2: 0, replied: 1, call: 0, closed: 4 },
        overdue_count: 2,
        close_reasons: { no_reply: 2, not_now: 1, not_interested: 0, converted: 1 },
      },
    })
    renderDashboard()
    const card = (await screen.findByRole('heading', { name: 'Outreach' })).closest('section') as HTMLElement
    const pipeline = within(card).getByRole('list', { name: 'Prospect pipeline' })
    expect(within(pipeline).getByText('Sent').closest('li')).toHaveTextContent('3')
    expect(within(pipeline).getByText('Follow-up 2').closest('li')).toHaveTextContent('0')
    expect(within(card).getByRole('link', { name: 'Follow-ups due: 2' })).toHaveAttribute('href', '/prospects?overdue=true')
    const reasons = within(card).getByRole('list', { name: 'Close reasons' })
    expect(within(reasons).getByText('No reply').closest('li')).toHaveTextContent('2')
    expect(within(reasons).getByText('Converted').closest('li')).toHaveTextContent('1')
  })

  it('shows an empty state without prospects', async () => {
    renderDashboard()
    expect(await screen.findByText('No prospects yet.')).toBeInTheDocument()
  })
})

describe('DashboardPage errors', () => {
  it('renders the error state when the API fails', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => (url.startsWith('/api/choices/') ? jsonResponse(makeChoices()) : jsonResponse({ detail: 'Bad request.' }, 400))),
    )
    renderDashboard()
    expect(await screen.findByRole('alert')).toHaveTextContent('Bad request.')
  })
})

describe('DashboardPage funnel hero', () => {
  const conversion = {
    stages: [
      { key: 'cv_screening', label: '', is_active: true },
      { key: 'hr_interview', label: '', is_active: true },
      { key: 'offer', label: '', is_active: true },
    ],
    overall: {
      total: 10,
      funnel: [
        { key: 'cv_screening', count: 5, rate: 0.5, step_rate: 0.5 },
        { key: 'hr_interview', count: 2, rate: 0.2, step_rate: 0.4 },
        { key: 'offer', count: 0, rate: 0, step_rate: 0 },
      ],
    },
  }

  beforeEach(() => {
    dashboard = makeDashboard({ active_count: 6, status_counts: { applied: 4, ghosted: 2, rejected: 3, withdrawn: 1 } })
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) =>
        jsonResponse(
          url.startsWith('/api/choices/')
            ? makeChoices()
            : url.startsWith('/api/metrics/conversion/')
              ? conversion
              : url.startsWith('/api/opportunities/summary/')
                ? { counts: { new: 412, saved: 0, dismissed: 0, applied: 0 } }
                : dashboard,
        ),
      ),
    )
  })

  it('shows how many applications reached each stage, with the step conversion', async () => {
    renderDashboard()
    const funnel = await screen.findByRole('list', { name: 'Stage reached and conversion between stages' })
    const levels = within(funnel).getAllByRole('listitem')
    expect(levels).toHaveLength(4)
    expect(levels[0]).toHaveTextContent('Applied')
    expect(levels[0]).toHaveTextContent('10')
    expect(levels[1]).toHaveTextContent('CV screening')
    expect(levels[1]).toHaveTextContent('5')
    expect(levels[1]).toHaveTextContent('50% from Applied')
    expect(levels[2]).toHaveTextContent('40% from CV screening')
    expect(levels[3]).toHaveTextContent('0')
  })

  it('feeds the funnel from the new opportunities', async () => {
    renderDashboard()
    const section = (await screen.findByRole('heading', { name: 'How far applications get' })).closest('section') as HTMLElement
    expect(await within(section).findByRole('link', { name: /New opportunities: 412/ })).toHaveAttribute('href', '/opportunities')
    expect(within(section).getByText('6 active applications')).toBeInTheDocument()
  })

  it('lists the applications out of the active flow under the funnel', async () => {
    renderDashboard()
    const off = await screen.findByRole('list', { name: 'Out of the active flow today' })
    expect(within(off).getByText('No reply').closest('li')).toHaveTextContent('2')
    expect(within(off).getByText('Closed').closest('li')).toHaveTextContent('4')
  })

  it('flags only the attention items that have something, never a zero', async () => {
    dashboard = makeDashboard({ overdue_actions_count: 0, ghosting_count: 3, stale_count: 0 })
    renderDashboard()
    const item = async (label: string | RegExp) => (await screen.findByText(label)).closest('a') as HTMLElement
    expect(await item('Overdue actions')).toHaveAttribute('data-state', 'calm')
    expect(await item(/No response after/)).toHaveAttribute('data-state', 'alert')
    expect(await item('Without follow-up')).toHaveAttribute('data-state', 'calm')
  })

  it('counts applications per status in a tally', async () => {
    renderDashboard()
    const tally = await screen.findByRole('list', { name: 'Count by status' })
    expect(within(tally).getByText('Applied').closest('li')).toHaveTextContent('4')
    expect(within(tally).getByText('Rejected').closest('li')).toHaveTextContent('3')
  })
})
