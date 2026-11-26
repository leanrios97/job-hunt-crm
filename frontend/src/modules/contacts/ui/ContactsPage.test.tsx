import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { jsonResponse, paginated } from '../../../test/fixtures'
import { chooseOption } from '../../../test/select'
import { ContactsPage } from './ContactsPage'

const contactRows = [
  { id: 1, full_name: 'Ana Torres', role: 'Recruiter', company: 3, company_name: 'Acme', email: 'ana@acme.test', phone: '', linkedin_url: '', notes: '' },
  { id: 2, full_name: 'Bruno Díaz', role: '', company: null, company_name: null, email: '', phone: '', linkedin_url: '', notes: '' },
]
let fetchMock: ReturnType<typeof vi.fn>

function renderPage() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <ContactsPage />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

const contactCalls = () => fetchMock.mock.calls.map(([url]) => String(url)).filter((url) => url.startsWith('/api/contacts/'))

beforeEach(() => {
  fetchMock = vi.fn(async (url: string) =>
    jsonResponse(String(url).startsWith('/api/companies/') ? paginated([{ id: 3, name: 'Acme' }]) : paginated(contactRows)),
  )
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => vi.unstubAllGlobals())

describe('ContactsPage', () => {
  it('keeps the search in view and the company filter behind the Filters button', async () => {
    renderPage()
    await screen.findByRole('link', { name: 'Ana Torres' })
    expect(screen.getByRole('searchbox', { name: 'Search contacts' })).toBeInTheDocument()
    expect(screen.queryByRole('combobox', { name: 'Company' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Filters' })).toHaveAttribute('aria-expanded', 'false')
  })

  it('shows the chosen company as a chip that clears it', async () => {
    const user = userEvent.setup()
    renderPage()
    await screen.findByRole('link', { name: 'Ana Torres' })
    await user.click(screen.getByRole('button', { name: 'Filters' }))
    await chooseOption(user, screen.getByRole('combobox', { name: 'Company' }), 'Acme')
    await waitFor(() => expect(contactCalls().at(-1)).toContain('company=3'))
    const chips = screen.getByRole('list', { name: 'Active filters' })
    await user.click(within(chips).getByRole('button', { name: 'Remove filter Company: Acme' }))
    expect(screen.queryByRole('list', { name: 'Active filters' })).not.toBeInTheDocument()
    await waitFor(() => expect(contactCalls().at(-1)).not.toContain('company=3'))
  })

  it('leaves out columns that are empty on every row', async () => {
    renderPage()
    await screen.findByRole('link', { name: 'Ana Torres' })
    const headers = within(screen.getByRole('table')).getAllByRole('columnheader').map((h) => h.textContent)
    expect(headers.some((h) => h?.startsWith('Phone'))).toBe(false)
    expect(headers.some((h) => h?.startsWith('Email'))).toBe(true)
  })
})

describe('ContactsPage clear', () => {
  it('offers to clear only while searching or filtering, and clearing resets both', async () => {
    const user = userEvent.setup()
    renderPage()
    await screen.findByRole('link', { name: 'Ana Torres' })
    expect(screen.queryByRole('button', { name: 'Clear filters' })).toBeNull()

    await user.type(screen.getByRole('searchbox', { name: 'Search contacts' }), 'an')
    await user.click(screen.getByRole('button', { name: 'Filters' }))
    await chooseOption(user, screen.getByRole('combobox', { name: 'Company' }), 'Acme')
    await waitFor(() => expect(contactCalls().at(-1)).toMatch(/search=an.*company=3|company=3.*search=an/))

    await user.click(screen.getByRole('button', { name: 'Clear filters' }))
    expect(screen.getByRole('searchbox', { name: 'Search contacts' })).toHaveValue('')
    expect(screen.queryByRole('list', { name: 'Active filters' })).not.toBeInTheDocument()
    // Back to the unfiltered list the page opened with.
    expect(await screen.findByRole('link', { name: 'Bruno Díaz' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Clear filters' })).toBeNull()
  })
})
