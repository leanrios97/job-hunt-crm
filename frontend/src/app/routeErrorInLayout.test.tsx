import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import { RouterProvider, createMemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { jsonResponse, notificationList } from '../test/fixtures'
import { routes } from './router'

// The not-found page chunk fails to load, like a page that throws while rendering.
vi.mock('../pages/NotFoundPage', () => ({
  get NotFoundPage() {
    throw new Error('page exploded')
  },
}))

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn(async () => jsonResponse(notificationList([]))))
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('router error handling', () => {
  it('shows a page error inside the layout, so the sidebar stays usable', async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    render(
      <QueryClientProvider client={qc}>
        <RouterProvider router={createMemoryRouter(routes, { initialEntries: ['/does-not-exist'] })} />
      </QueryClientProvider>,
    )
    expect(await screen.findByRole('heading', { name: 'Something went wrong' })).toBeInTheDocument()
    expect(screen.getByRole('navigation', { name: 'Main' })).toBeInTheDocument()
    expect(screen.getByRole('main')).toContainElement(screen.getByRole('button', { name: 'Reload' }))
  })
})
