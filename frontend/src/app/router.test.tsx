import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import { RouterProvider, createMemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { routes } from './router'
import { jsonResponse, notificationList } from '../test/fixtures'

function renderAt(path: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const router = createMemoryRouter(routes, { initialEntries: [path] })
  return render(
    <QueryClientProvider client={qc}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => jsonResponse(notificationList([]))),
  )
})

afterEach(() => vi.unstubAllGlobals())

describe('router', () => {
  it('keeps the app chrome visible while a lazy page chunk loads', async () => {
    renderAt('/does-not-exist')
    expect(screen.getByRole('navigation', { name: 'Main' })).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('Loading…')

    expect(await screen.findByRole('heading', { name: 'Page not found' })).toBeInTheDocument()
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
  })

  it('lazy-loads the metrics page inside the app chrome', async () => {
    const empty = { total: 0, responded: 0, offers: 0, hired: 0, rates: { responded: null, offers: null, hired: null }, funnel: [] }
    const metrics = { period: 'all', group_by: 'source', today: '2026-10-27', since: null, stages: [], groups: [], overall: empty }
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => jsonResponse(String(url).startsWith('/api/metrics/') ? metrics : notificationList([]))),
    )
    renderAt('/metrics')
    expect(await screen.findByRole('heading', { name: 'Metrics', level: 1 })).toBeInTheDocument()
    expect(await screen.findByText('No applications sent in this period.')).toBeInTheDocument()
    expect(screen.getByRole('navigation', { name: 'Main' })).toBeInTheDocument()
  })

  it('lazy-loads the prospects list inside the app chrome', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) =>
        jsonResponse(String(url).startsWith('/api/notifications/') ? notificationList([]) : { count: 0, next: null, previous: null, results: [] }),
      ),
    )
    renderAt('/prospects')
    expect(await screen.findByRole('heading', { name: 'Prospects', level: 1 })).toBeInTheDocument()
    expect(await screen.findByText('No prospects match these filters.')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Prospects' })).toHaveAttribute('aria-current', 'page')
  })

  it('lazy-loads the profile interview under the My CV module, with its tab active', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) =>
        jsonResponse(String(url).startsWith('/api/notifications/') ? notificationList([]) : { count: 0, next: null, previous: null, results: [] }),
      ),
    )
    renderAt('/profile/interview')
    expect(await screen.findByRole('heading', { name: 'Profile interview', level: 1 })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Interview' })).toHaveAttribute('aria-current', 'page')
    expect(screen.getByRole('link', { name: 'Profile' })).not.toHaveAttribute('aria-current')
  })

  it('renders the CV print view without the sidebar or top bar', async () => {
    renderAt('/cv/1/print')
    expect(await screen.findByRole('button', { name: 'Print / Save PDF' })).toBeInTheDocument()
    expect(screen.queryByRole('navigation', { name: 'Main' })).not.toBeInTheDocument()
    expect(screen.queryByRole('banner')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Open menu' })).not.toBeInTheDocument()
  })
})
