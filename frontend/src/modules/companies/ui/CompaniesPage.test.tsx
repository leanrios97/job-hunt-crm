import { QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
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
