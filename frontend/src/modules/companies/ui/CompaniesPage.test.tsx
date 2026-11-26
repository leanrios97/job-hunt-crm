import { QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { jsonResponse, paginated } from '../../../test/fixtures'
import { createTestQueryClient } from '../../../test/render'
import { CompaniesPage } from './CompaniesPage'

const company = (id: number, name: string, website: string) => ({
  id,
  name,
  website,
  industry: '',
  location: '',
  notes: '',
  application_count: 0,
})

function renderPage() {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => jsonResponse(paginated([company(1, 'Acme', 'https://acme.example'), company(2, 'Evil', 'javascript:alert(1)')]))),
  )
  render(
    <QueryClientProvider client={createTestQueryClient()}>
      <MemoryRouter>
        <CompaniesPage />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

afterEach(() => vi.unstubAllGlobals())

describe('CompaniesPage websites', () => {
  it('links http(s) websites and shows any other value as plain text', async () => {
    renderPage()
    expect(await screen.findByRole('link', { name: 'acme.example' })).toHaveAttribute('href', 'https://acme.example')
    expect(screen.getByText('javascript:alert(1)').closest('a')).toBeNull()
  })
})

describe('CompaniesPage columns', () => {
  it('keeps every column, sortable ones included, even when empty on every row of the page', async () => {
    renderPage()
    await screen.findByRole('link', { name: 'acme.example' })
    for (const name of [/Name/, /Industry/, /Location/, /Applications/, /Website/]) {
      expect(screen.getByRole('columnheader', { name })).toBeInTheDocument()
    }
    // A sortable column stays reachable to sort by, whatever the current page holds.
    expect(screen.getByRole('button', { name: /Industry/ })).toBeInTheDocument()
  })
})

describe('CompaniesPage clear', () => {
  it('offers to clear only while searching, and clearing resets the search and the page', async () => {
    const user = userEvent.setup()
    const fetchMock = vi.fn(async (_url: string) => jsonResponse({ ...paginated([company(1, 'Acme', '')]), count: 60 }))
    vi.stubGlobal('fetch', fetchMock)
    const calls = () => fetchMock.mock.calls.map(([url]) => String(url)).filter((url) => url.startsWith('/api/companies/'))
    render(
      <QueryClientProvider client={createTestQueryClient()}>
        <MemoryRouter>
          <CompaniesPage />
        </MemoryRouter>
      </QueryClientProvider>,
    )
    await screen.findByRole('link', { name: 'Acme' })
    expect(screen.queryByRole('button', { name: 'Clear filters' })).toBeNull()

    await user.type(screen.getByRole('searchbox', { name: 'Search companies' }), 'ac')
    await waitFor(() => expect(calls().at(-1)).toContain('search=ac'))
    await user.click(await screen.findByRole('button', { name: 'Next' }))
    expect(await screen.findByText('Page 2 of 3')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Clear filters' }))
    expect(screen.getByRole('searchbox', { name: 'Search companies' })).toHaveValue('')
    // The unfiltered first page is the one the page opened with (served from the cache).
    expect(await screen.findByText('Page 1 of 3')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Clear filters' })).toBeNull()
  })
})
