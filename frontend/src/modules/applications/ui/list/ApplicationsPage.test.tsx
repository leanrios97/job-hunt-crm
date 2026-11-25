import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { RouterProvider, createMemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { jsonResponse, makeApplication, makeChoices, paginated } from '../../../../test/fixtures'
import { VIEW_STORAGE_KEY } from '../board/useViewMode'
import { ApplicationsPage } from './ApplicationsPage'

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
    await user.selectOptions(screen.getByRole('combobox', { name: 'Follow-up' }), 'true')
    expect(router.state.location.search).toContain('is_stale=true')
    expect(router.state.location.search).toContain('view=board')
  })

  it('applies the ghosted filter from the URL and the select', async () => {
    const user = userEvent.setup()
    const router = renderPage('/applications?ghosted=true')
    const select = await screen.findByRole('combobox', { name: 'Response' })
    expect(select).toHaveValue('true')
    await user.selectOptions(select, 'false')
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
    await user.selectOptions(screen.getByRole('combobox', { name: 'Work mode' }), 'hybrid')
    await user.selectOptions(screen.getByRole('combobox', { name: 'Seniority' }), 'senior')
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
