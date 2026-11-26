import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { RouterProvider, createMemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Prospect } from '../../model/types'
import { jsonResponse, makeProspect, paginated } from '../../../../test/fixtures'
import { ProspectsPage } from './ProspectsPage'
import { chooseOption } from '../../../../test/select'

let rows: Prospect[]
let fetchMock: ReturnType<typeof vi.fn>

function renderAt(path = '/prospects') {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const router = createMemoryRouter([{ path: '/prospects', element: <ProspectsPage /> }], { initialEntries: [path] })
  render(
    <QueryClientProvider client={qc}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )
  return router
}

const listCalls = () => fetchMock.mock.calls.map(([url]) => String(url)).filter((url) => url.startsWith('/api/prospects/'))

beforeEach(() => {
  rows = [
    makeProspect({ id: 1, status: 'sent', sent_at: '2026-10-17', next_action: 'Follow up', next_action_due: '2026-10-22', next_action_overdue: true }),
    makeProspect({ id: 2, company_name: 'Globex', contact_detail: null, contact: null, segment: 'startup', channel: 'email' }),
  ]
  fetchMock = vi.fn(async (url: string) => jsonResponse(String(url).startsWith('/api/prospects/') ? paginated(rows) : paginated([])))
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => vi.unstubAllGlobals())

describe('ProspectsPage', () => {
  it('lists prospects with their status, segment, channel and dates', async () => {
    renderAt()
    const initech = (await screen.findByRole('link', { name: 'Initech Labs' })).closest('tr') as HTMLElement
    expect(within(initech).getByText('Sent')).toBeInTheDocument()
    expect(within(initech).getByText('Agency')).toBeInTheDocument()
    expect(within(initech).getByText('LinkedIn')).toBeInTheDocument()
    expect(within(initech).getByText('Jane Doe')).toBeInTheDocument()
    expect(within(initech).getByText('17/10/2026')).toBeInTheDocument()
    expect(within(initech).getByRole('img', { name: 'Next step overdue: Follow up (due 22/10/2026)' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Initech Labs' })).toHaveAttribute('href', '/prospects/1')
  })

  it('highlights the rows whose follow-up is due', async () => {
    renderAt()
    const initech = (await screen.findByRole('link', { name: 'Initech Labs' })).closest('tr') as HTMLElement
    const globex = screen.getByRole('link', { name: 'Globex' }).closest('tr') as HTMLElement
    expect(initech).toHaveAttribute('data-due', 'true')
    expect(globex).toHaveAttribute('data-due', 'false')
  })

  it('filters through the URL and the API', async () => {
    const user = userEvent.setup()
    const router = renderAt()
    await screen.findByRole('link', { name: 'Initech Labs' })
    await user.click(screen.getByRole('button', { name: 'Filters' }))
    await chooseOption(user, screen.getByRole('combobox', { name: 'Segment' }), 'agency')
    expect(router.state.location.search).toBe('?segment=agency')
    await waitFor(() => expect(listCalls().at(-1)).toContain('segment=agency'))
    await chooseOption(user, screen.getByRole('combobox', { name: 'Status' }), 'sent')
    await waitFor(() => expect(listCalls().at(-1)).toContain('status=sent'))
  })

  it('reads its filters from the URL', async () => {
    const user = userEvent.setup()
    renderAt('/prospects?channel=email&overdue=true')
    await screen.findByRole('link', { name: 'Initech Labs' })
    expect(listCalls()[0]).toContain('channel=email')
    expect(listCalls()[0]).toContain('overdue=true')
    await user.click(screen.getByRole('button', { name: 'Filters, 2 active' }))
    expect(screen.getByRole('combobox', { name: 'Channel' })).toHaveValue('email')
  })

  it('folds the filters behind a Filters button, keeping the search in view', async () => {
    const user = userEvent.setup()
    renderAt()
    await screen.findByRole('link', { name: 'Initech Labs' })
    expect(screen.getByRole('searchbox', { name: 'Search' })).toBeInTheDocument()
    const toggle = screen.getByRole('button', { name: 'Filters' })
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByRole('combobox', { name: 'Segment' })).not.toBeInTheDocument()
    await user.click(toggle)
    expect(toggle).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByRole('combobox', { name: 'Segment' })).toBeInTheDocument()
  })

  it('shows each active filter as a chip that removes it', async () => {
    const user = userEvent.setup()
    const router = renderAt('/prospects?segment=agency&status=sent')
    await screen.findByRole('link', { name: 'Initech Labs' })
    const chips = screen.getByRole('list', { name: 'Active filters' })
    expect(within(chips).getAllByRole('listitem').map((chip) => chip.textContent)).toEqual(['Status: Sent', 'Segment: Agency'])
    await user.click(within(chips).getByRole('button', { name: 'Remove filter Segment: Agency' }))
    expect(router.state.location.search).toBe('?status=sent')
    expect(screen.getByRole('button', { name: 'Filters, 1 active' })).toBeInTheDocument()
  })

  it('shows an empty state', async () => {
    rows = []
    renderAt()
    expect(await screen.findByText('No prospects match these filters.')).toBeInTheDocument()
  })
})
