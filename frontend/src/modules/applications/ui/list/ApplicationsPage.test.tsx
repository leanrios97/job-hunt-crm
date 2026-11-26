import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { RouterProvider, createMemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { jsonResponse, makeApplication, makeChoices, paginated } from '../../../../test/fixtures'
import { VIEW_STORAGE_KEY } from '../board/useViewMode'
import { ApplicationsPage } from './ApplicationsPage'
import { chooseOption } from '../../../../test/select'

const choices = makeChoices()

function renderPage(url = '/applications') {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const router = createMemoryRouter([{ path: '/applications', element: <ApplicationsPage /> }], { initialEntries: [url] })
  render(
    <QueryClientProvider client={qc}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )
  return router
}

beforeEach(() => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      if (url.startsWith('/api/choices/')) return jsonResponse(choices)
      if (url.startsWith('/api/applications/')) return jsonResponse(paginated([makeApplication()]))
      return jsonResponse(paginated([]))
    }),
  )
})

afterEach(() => vi.unstubAllGlobals())

describe('ApplicationsPage view toggle', () => {
  it('defaults to the table view', async () => {
    renderPage()
    expect(await screen.findByRole('table')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Table' })).toHaveAttribute('aria-pressed', 'true')
  })

  it('switches to the board, reflects it in the URL and persists it', async () => {
    const user = userEvent.setup()
    const router = renderPage('/applications?search=acme')
    await screen.findByRole('table')

    await user.click(screen.getByRole('button', { name: 'Board' }))
    expect(await screen.findByRole('region', { name: /^Applied/ })).toBeInTheDocument()
    expect(screen.queryByRole('table')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Board' })).toHaveAttribute('aria-pressed', 'true')
    expect(router.state.location.search).toContain('view=board')
    expect(router.state.location.search).toContain('search=acme')
    expect(localStorage.getItem(VIEW_STORAGE_KEY)).toBe('"board"')
  })

  it('restores the stored view when the URL does not specify one', async () => {
    localStorage.setItem(VIEW_STORAGE_KEY, '"board"')
    renderPage()
    expect(await screen.findByRole('region', { name: /^Applied/ })).toBeInTheDocument()
  })

  it('lets the URL win over the stored view', async () => {
    localStorage.setItem(VIEW_STORAGE_KEY, '"table"')
    renderPage('/applications?view=board')
    expect(await screen.findByRole('region', { name: /^Applied/ })).toBeInTheDocument()
  })

  it('keeps the view when filters change', async () => {
    const user = userEvent.setup()
    const router = renderPage('/applications?view=board')
    await screen.findByRole('region', { name: /^Applied/ })
    await user.click(screen.getByRole('button', { name: 'Filters' }))
    await chooseOption(user, screen.getByRole('combobox', { name: 'Follow-up' }), 'true')
    expect(router.state.location.search).toContain('is_stale=true')
    expect(router.state.location.search).toContain('view=board')
  })

  it('applies the ghosted filter from the URL and the select', async () => {
    const user = userEvent.setup()
    const router = renderPage('/applications?ghosted=true')
    await user.click(await screen.findByRole('button', { name: 'Filters, 1 active' }))
    const select = screen.getByRole('combobox', { name: 'Response' })
    expect(select).toHaveValue('true')
    await chooseOption(user, select, 'false')
    expect(router.state.location.search).toContain('ghosted=false')
  })
})

describe('ApplicationsPage posting data', () => {
  it('shows a work mode column', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url.startsWith('/api/choices/')) return jsonResponse(choices)
        if (url.startsWith('/api/applications/')) return jsonResponse(paginated([makeApplication({ work_mode: 'remote' })]))
        return jsonResponse(paginated([]))
      }),
    )
    renderPage()
    const table = await screen.findByRole('table')
    expect(within(table).getByRole('columnheader', { name: 'Work mode' })).toBeInTheDocument()
    expect(within(table).getByRole('cell', { name: 'Remote' })).toBeInTheDocument()
  })

  it('filters by work mode and seniority through the URL and the API', async () => {
    const user = userEvent.setup()
    const router = renderPage()
    await screen.findByRole('table')
    await user.click(screen.getByRole('button', { name: 'Filters' }))
    await chooseOption(user, screen.getByRole('combobox', { name: 'Work mode' }), 'hybrid')
    await chooseOption(user, screen.getByRole('combobox', { name: 'Seniority' }), 'senior')
    expect(router.state.location.search).toContain('work_mode=hybrid')
    expect(router.state.location.search).toContain('seniority=senior')
    const fetchMock = vi.mocked(fetch)
    await waitFor(() =>
      expect(
        fetchMock.mock.calls.some(([url]) => String(url).includes('work_mode=hybrid') && String(url).includes('seniority=senior')),
      ).toBe(true),
    )
  })
})

describe('ApplicationsPage filters panel', () => {
  it('keeps the search visible and folds the other filters behind a button', async () => {
    const user = userEvent.setup()
    renderPage()
    await screen.findByRole('table')
    expect(screen.getByRole('searchbox', { name: 'Search' })).toBeInTheDocument()
    const toggle = screen.getByRole('button', { name: 'Filters' })
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByRole('combobox', { name: 'Company' })).not.toBeInTheDocument()

    await user.click(toggle)
    expect(toggle).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByRole('combobox', { name: 'Company' })).toBeInTheDocument()
  })

  it('counts the active filters on the button and lists them as removable chips', async () => {
    const user = userEvent.setup()
    const router = renderPage('/applications?ghosted=true&work_mode=remote&search=acme&ordering=company')
    await screen.findByRole('table')
    // Search and sort order are not hidden filters: they do not count.
    expect(screen.getByRole('button', { name: 'Filters, 2 active' })).toBeInTheDocument()
    const chips = screen.getByRole('list', { name: 'Active filters' })
    expect(within(chips).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['Response: Ghosted only', 'Work mode: Remote'])

    await user.click(within(chips).getByRole('button', { name: 'Remove filter Response: Ghosted only' }))
    expect(router.state.location.search).not.toContain('ghosted')
    expect(router.state.location.search).toContain('work_mode=remote')
    expect(screen.getByRole('button', { name: 'Filters, 1 active' })).toBeInTheDocument()
  })

  it('shows a status filter as one chip with every chosen status', async () => {
    renderPage('/applications?status=applied,in_review')
    await screen.findByRole('table')
    const chips = await screen.findByRole('list', { name: 'Active filters' })
    expect(await within(chips).findByText('Status: Applied, In review')).toBeInTheDocument()
  })
})
