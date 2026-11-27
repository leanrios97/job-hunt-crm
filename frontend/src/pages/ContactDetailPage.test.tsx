import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import { RouterProvider, createMemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Contact } from '../modules/contacts'
import { jsonResponse, paginated } from '../test/fixtures'
import { ContactDetailPage } from './ContactDetailPage'

const contact: Contact = {
  id: 4,
  company: 3,
  company_name: 'Acme',
  full_name: 'Fia Founder',
  role: 'CTO & Co-founder',
  level: 'founder',
  email: '',
  phone: '',
  linkedin_url: '',
  notes: '',
  has_prospect: false,
  created_at: '2026-11-01T00:00:00Z',
  updated_at: '2026-11-01T00:00:00Z',
}

function renderPage() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const router = createMemoryRouter([{ path: '/contacts/:id', element: <ContactDetailPage /> }], { initialEntries: ['/contacts/4'] })
  render(
    <QueryClientProvider client={qc}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      if (url.startsWith('/api/contacts/4/activity/')) return jsonResponse({ applications: [], events: [] })
      if (url.startsWith('/api/contacts/4/')) return jsonResponse(contact)
      return jsonResponse(paginated([]))
    }),
  )
})

afterEach(() => vi.unstubAllGlobals())

describe('ContactDetailPage', () => {
  it('links to a new prospect for this contact and company', async () => {
    renderPage()
    const link = await screen.findByRole('link', { name: 'Create prospect' })
    expect(link).toHaveAttribute('href', '/prospects/new?company=3&contact=4')
  })
})
