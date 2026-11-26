import { QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { RouterProvider, createMemoryRouter } from 'react-router'
import { Toaster } from '../../../../shared/feedback/Toaster'
import { createTestQueryClient } from '../../../../test/render'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ApplicationEvent, JobApplication } from '../../model/types'
import { jsonResponse, makeApplication, makeChoices, paginated } from '../../../../test/fixtures'
// The bell and the dashboard register what they derive from when their modules load.
import '../../../dashboard'
import '../../../notifications'
import { ApplicationDetailPage } from './ApplicationDetailPage'
import { chooseOption, optionValues } from '../../../../test/select'

let application: JobApplication
let fetchMock: ReturnType<typeof vi.fn>

function renderDetail() {
  const qc = createTestQueryClient()
  const router = createMemoryRouter(
    [
      { path: '/applications/:id', element: <ApplicationDetailPage /> },
      { path: '/applications/:id/edit', element: <p>Edit page</p> },
      { path: '/applications', element: <p>Applications list</p> },
    ],
    { initialEntries: ['/applications/1'] },
  )
  render(
    <QueryClientProvider client={qc}>
      <RouterProvider router={router} />
      <Toaster />
    </QueryClientProvider>,
  )
  return { router, qc }
}

const posts = () =>
  fetchMock.mock.calls.filter(([, init]) => (init as RequestInit | undefined)?.method === 'POST').map(([url]) => url as string)

beforeEach(() => {
  application = makeApplication({
    next_action: 'Send portfolio',
    next_action_due: '2026-10-20',
    next_action_overdue: true,
  })
  fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (url.startsWith('/api/applications/1/complete-next-action/') && init?.method === 'POST') {
      application = { ...application, next_action: '', next_action_due: null, next_action_overdue: false }
      return jsonResponse(application)
    }
    if (url.startsWith('/api/applications/1/')) return jsonResponse(application)
    if (url.startsWith('/api/choices/')) return jsonResponse(makeChoices())
    return jsonResponse(paginated([]))
  })
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => vi.unstubAllGlobals())

describe('ApplicationDetailPage next step', () => {
  it('shows the next step with its due date and an overdue badge', async () => {
    renderDetail()
    const card = await screen.findByRole('region', { name: 'Next step' })
    expect(within(card).getByText('Send portfolio')).toBeInTheDocument()
    expect(within(card).getByText(/20\/10\/2026/)).toBeInTheDocument()
    expect(within(card).getByText('Overdue')).toBeInTheDocument()
    expect(within(card).getByRole('link', { name: 'Edit next step' })).toHaveAttribute('href', '/applications/1/edit')
  })

  it('shows a due-today badge', async () => {
    application = { ...application, next_action_overdue: false, next_action_due_today: true }
    renderDetail()
    const card = await screen.findByRole('region', { name: 'Next step' })
    expect(within(card).getByText('Due today')).toBeInTheDocument()
  })

  it('marks the next step as done and refreshes the application', async () => {
    const user = userEvent.setup()
    renderDetail()
    const card = await screen.findByRole('region', { name: 'Next step' })
    await user.click(within(card).getByRole('button', { name: 'Mark as done' }))
    await waitFor(() => expect(posts()).toEqual(['/api/applications/1/complete-next-action/']))
    expect(await within(card).findByText('No next step planned.')).toBeInTheDocument()
  })

  it('invalidates the bell and the dashboard after marking as done', async () => {
    const user = userEvent.setup()
    const { qc } = renderDetail()
    qc.setQueryData(['notifications'], { count: 1, unread_count: 1, results: [] })
    qc.setQueryData(['dashboard'], {})
    const card = await screen.findByRole('region', { name: 'Next step' })
    await user.click(within(card).getByRole('button', { name: 'Mark as done' }))
    await within(card).findByText('No next step planned.')
    expect(qc.getQueryState(['notifications'])?.isInvalidated).toBe(true)
    expect(qc.getQueryState(['dashboard'])?.isInvalidated).toBe(true)
  })

  it('offers to add a next step when there is none', async () => {
    application = makeApplication()
    renderDetail()
    const card = await screen.findByRole('region', { name: 'Next step' })
    expect(within(card).getByText('No next step planned.')).toBeInTheDocument()
    expect(within(card).queryByRole('button', { name: 'Mark as done' })).not.toBeInTheDocument()
    expect(within(card).getByRole('link', { name: 'Add a next step' })).toHaveAttribute('href', '/applications/1/edit')
  })
})

describe('ApplicationDetailPage status', () => {
  const statusEvent: ApplicationEvent = {
    id: 99,
    application: 1,
    application_title: 'Backend Engineer',
    company_name: 'Acme',
    contact: null,
    contact_name: null,
    date: '2026-10-28',
    event_type: 'note',
    description: 'Status changed: applied → interviewing',
    created_at: '2026-10-28T12:00:00Z',
  }
  let timeline: ApplicationEvent[]
  let patchResponse: (body: Record<string, unknown>) => Response

  const patches = () =>
    fetchMock.mock.calls
      .filter(([, init]) => (init as RequestInit | undefined)?.method === 'PATCH')
      .map(([url, init]) => [url as string, JSON.parse(String((init as RequestInit).body))])

  beforeEach(() => {
    application = makeApplication({ status: 'applied' })
    timeline = []
    patchResponse = (body) => {
      application = { ...application, status: String(body.status) }
      timeline = [statusEvent]
      return jsonResponse(application)
    }
    const choices = makeChoices()
    choices.status = choices.status.map((s) => (s.value === 'draft' ? { ...s, is_active: false } : s))
    fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url.startsWith('/api/applications/1/') && init?.method === 'PATCH') return patchResponse(JSON.parse(String(init.body)))
      if (url.startsWith('/api/applications/1/')) return jsonResponse(application)
      if (url.startsWith('/api/choices/')) return jsonResponse(choices)
      if (url.startsWith('/api/events/')) return jsonResponse(paginated(timeline))
      return jsonResponse(paginated([]))
    })
    vi.stubGlobal('fetch', fetchMock)
  })

  it('renders a labelled status select with the current status selected and only selectable statuses', async () => {
    renderDetail()
    const select = await screen.findByRole('combobox', { name: 'Status' })
    expect(select).toHaveValue('applied')
    const values = await optionValues(userEvent.setup(), select)
    expect(values).toContain('interviewing')
    expect(values).not.toContain('draft')
  })

  it('keeps an inactive current status visible and selected', async () => {
    application = makeApplication({ status: 'draft' })
    renderDetail()
    const select = await screen.findByRole('combobox', { name: 'Status' })
    expect(select).toHaveValue('draft')
  })

  it('changes the status through the API and shows the new status and timeline event', async () => {
    const user = userEvent.setup()
    renderDetail()
    const select = await screen.findByRole('combobox', { name: 'Status' })
    await chooseOption(user, select, 'interviewing')
    await waitFor(() => expect(patches()).toEqual([['/api/applications/1/', { status: 'interviewing' }]]))
    expect(await screen.findByText('Status changed: applied → interviewing')).toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: 'Status' })).toHaveValue('interviewing')
  })

  it('shows the error and keeps the current status when the change is rejected', async () => {
    patchResponse = () => jsonResponse({ status: ['"interviewing" is inactive and cannot be selected.'] }, 400)
    const user = userEvent.setup()
    renderDetail()
    const select = await screen.findByRole('combobox', { name: 'Status' })
    await chooseOption(user, select, 'interviewing')
    expect(await screen.findByRole('alert')).toHaveTextContent('inactive and cannot be selected')
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'Status' })).toHaveValue('applied'))
    expect(application.status).toBe('applied')
  })
})

describe('ApplicationDetailPage timeline', () => {
  it('dates a new event at the time it is added, in the Córdoba zone', async () => {
    // Opened at 23:50 on Oct 27 in Córdoba, submitted at 00:10 on Oct 28.
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-10-28T02:50:00Z'))
    try {
      const user = userEvent.setup()
      renderDetail()
      const form = await screen.findByRole('form', { name: 'Add event' })
      expect(within(form).getByLabelText('Date')).toHaveValue('2026-10-27')
      vi.setSystemTime(new Date('2026-10-28T03:10:00Z'))
      await user.click(within(form).getByRole('button', { name: 'Add event' }))
      await waitFor(() => expect(posts()).toEqual(['/api/events/']))
      const [, init] = fetchMock.mock.calls.find(([url]) => url === '/api/events/') as [string, RequestInit]
      expect(JSON.parse(String(init.body)).date).toBe('2026-10-28')
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('ApplicationDetailPage delete', () => {
  const deletes = () => fetchMock.mock.calls.filter(([, init]) => (init as RequestInit | undefined)?.method === 'DELETE')

  it('asks in a dialog and keeps the application when cancelled', async () => {
    const user = userEvent.setup()
    renderDetail()
    await user.click(await screen.findByRole('button', { name: 'Delete' }))
    const dialog = screen.getByRole('alertdialog', { name: 'Delete this application and its timeline?' })
    expect(within(dialog).getByRole('button', { name: 'Cancel' })).toHaveFocus()
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    expect(deletes()).toHaveLength(0)
  })

  it('deletes after confirming, toasts and leaves the page', async () => {
    const user = userEvent.setup()
    const { router } = renderDetail()
    await user.click(await screen.findByRole('button', { name: 'Delete' }))
    await user.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Delete' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/applications'))
    expect(deletes().map(([url]) => url)).toEqual(['/api/applications/1/'])
    expect(await screen.findByText('Application deleted.')).toBeInTheDocument()
  })
})

describe('ApplicationDetailPage loading', () => {
  it('shows a detail-shaped skeleton while the application loads', async () => {
    renderDetail()
    expect(screen.getByTestId('skeleton')).toHaveAttribute('aria-busy', 'true')
    expect(screen.getAllByTestId('skeleton-card').length).toBeGreaterThanOrEqual(2)
    expect(await screen.findByRole('heading', { level: 1 })).toBeInTheDocument()
  })
})

describe('ApplicationDetailPage posting data', () => {
  it('shows the posted range, work mode, location, seniority and the expectation apart', async () => {
    application = makeApplication({
      salary_min: '2000.00',
      salary_max: '2800.00',
      salary_currency: 'USD',
      salary_period: 'monthly',
      work_mode: 'hybrid',
      location: 'Córdoba',
      seniority: 'semi_senior',
      salary_expectation: '3000 USD',
    })
    renderDetail()
    const range = await screen.findByText(/^USD\s2,000 – 2,800 \/ month$/)
    expect(range).toBeInTheDocument()
    const details = screen.getByRole('definition', { name: 'Posted range' })
    expect(details).toHaveTextContent(/USD\s2,000/)
    expect(screen.getByRole('definition', { name: 'Work mode' })).toHaveTextContent('Hybrid')
    expect(screen.getByRole('definition', { name: 'Location' })).toHaveTextContent('Córdoba')
    expect(screen.getByRole('definition', { name: 'Seniority' })).toHaveTextContent('Semi-senior')
    expect(screen.getByRole('definition', { name: 'Your salary expectation' })).toHaveTextContent('3000 USD')
  })

  it('links a safe job URL', async () => {
    application = makeApplication({ job_url: 'https://www.getonbrd.com/jobs/a' })
    renderDetail()
    const row = await screen.findByRole('definition', { name: 'Job posting' })
    expect(within(row).getByRole('link', { name: 'Open posting' })).toHaveAttribute('href', 'https://www.getonbrd.com/jobs/a')
  })

  it('shows an unsafe job URL as plain text, never as a link', async () => {
    application = makeApplication({ job_url: 'javascript:alert(1)' })
    renderDetail()
    const row = await screen.findByRole('definition', { name: 'Job posting' })
    expect(within(row).queryByRole('link')).not.toBeInTheDocument()
    expect(row).toHaveTextContent('javascript:alert(1)')
  })

  it('formats the range in Spanish', async () => {
    const { default: i18n } = await import('../../../../shared/i18n')
    await i18n.changeLanguage('es')
    application = makeApplication({ salary_min: '2000.00', salary_max: '2800.00', salary_currency: 'USD', salary_period: 'monthly' })
    renderDetail()
    expect(await screen.findByText(/^USD\s2\.000 – 2\.800 \/ mes$/)).toBeInTheDocument()
  })

  it('keeps the job description in its own collapsible card, preserving line breaks', async () => {
    const user = userEvent.setup()
    application = makeApplication({ job_description: 'Python\nDjango', notes: 'My notes' })
    renderDetail()
    const toggle = await screen.findByRole('button', { name: 'Show job description' })
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByText(/Python/)).not.toBeInTheDocument()

    await user.click(toggle)
    expect(screen.getByRole('button', { name: 'Hide job description' })).toHaveAttribute('aria-expanded', 'true')
    const text = screen.getByText(/Python/)
    expect(text.textContent).toBe('Python\nDjango')
    expect(text).toHaveClass('whitespace-pre-line')
    expect(text).not.toHaveTextContent('My notes')
  })

  it('has no job description card without a description', async () => {
    renderDetail()
    await screen.findByRole('region', { name: 'Next step' })
    expect(screen.queryByRole('heading', { name: 'Job description' })).not.toBeInTheDocument()
    expect(screen.getByRole('definition', { name: 'Posted range' })).toHaveTextContent('—')
  })
})
