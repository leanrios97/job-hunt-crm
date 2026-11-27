import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { jsonResponse, paginated } from '../../../test/fixtures'
import { chooseOption } from '../../../test/select'
import { ContactsPage } from './ContactsPage'

const contactRows = [
  { id: 1, full_name: 'Ana Torres', role: 'CTO & Co-founder', level: 'founder', has_prospect: true, company: 3, company_name: 'Acme', email: 'ana@acme.test', phone: '', linkedin_url: '', notes: '' },
  { id: 2, full_name: 'Bruno Díaz', role: '', level: '', has_prospect: false, company: null, company_name: null, email: '', phone: '', linkedin_url: '', notes: '' },
]
let fetchMock: ReturnType<typeof vi.fn>

function renderPage(url = '/contacts') {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[url]}>
        <ContactsPage />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

const contactCalls = () => fetchMock.mock.calls.map(([url]) => String(url)).filter((url) => url.startsWith('/api/contacts/'))
const lastQuery = () => new URLSearchParams(contactCalls().at(-1)?.split('?')[1] ?? '')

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

describe('ContactsPage decision makers', () => {
  it('reads its filters from the URL and shows them as chips', async () => {
    renderPage('/contacts?search=ana&company=3&level=founder,c_level&contacted=false&ordering=-level')
    await screen.findByRole('link', { name: 'Ana Torres' })
    const query = lastQuery()
    expect(query.get('search')).toBe('ana')
    expect(query.get('company')).toBe('3')
    expect(query.getAll('level')).toEqual(['founder', 'c_level'])
    expect(query.get('contacted')).toBe('false')
    expect(query.get('ordering')).toBe('-level')
    expect(screen.getByRole('searchbox', { name: 'Search contacts' })).toHaveValue('ana')
    const chips = screen.getByRole('list', { name: 'Active filters' })
    expect(within(chips).getByRole('button', { name: 'Remove filter Level: Founder, C-level' })).toBeInTheDocument()
    expect(within(chips).getByRole('button', { name: 'Remove filter Contacted: Not contacted yet' })).toBeInTheDocument()
  })

  it('filters by several levels', async () => {
    const user = userEvent.setup()
    renderPage()
    await screen.findByRole('link', { name: 'Ana Torres' })
    await user.click(screen.getByRole('button', { name: 'Filters' }))
    await user.click(screen.getByRole('button', { name: 'Level: Any' }))
    await user.click(screen.getByRole('checkbox', { name: 'Founder' }))
    await user.click(screen.getByRole('checkbox', { name: 'Tech lead' }))
    await waitFor(() => expect(lastQuery().getAll('level')).toEqual(['founder', 'tech_lead']))
    const chips = screen.getByRole('list', { name: 'Active filters' })
    await user.click(within(chips).getByRole('button', { name: 'Remove filter Level: Founder, Tech lead' }))
    await waitFor(() => expect(lastQuery().getAll('level')).toEqual([]))
  })

  it('filters by whether the contact already has a prospect', async () => {
    const user = userEvent.setup()
    renderPage()
    await screen.findByRole('link', { name: 'Ana Torres' })
    await user.click(screen.getByRole('button', { name: 'Filters' }))
    const contacted = screen.getByRole('combobox', { name: 'Contacted' })
    await chooseOption(user, contacted, 'Not contacted yet')
    await waitFor(() => expect(lastQuery().get('contacted')).toBe('false'))
    await chooseOption(user, contacted, 'Contacted')
    await waitFor(() => expect(lastQuery().get('contacted')).toBe('true'))
    await chooseOption(user, contacted, 'Any')
    await waitFor(() => expect(lastQuery().has('contacted')).toBe(false))
  })

  it('clearing also resets the level and contacted filters but keeps the sort', async () => {
    const user = userEvent.setup()
    renderPage('/contacts?level=founder&contacted=true&ordering=level')
    await screen.findByRole('link', { name: 'Ana Torres' })
    await user.click(screen.getByRole('button', { name: 'Clear filters' }))
    await waitFor(() => expect(lastQuery().getAll('level')).toEqual([]))
    expect(lastQuery().has('contacted')).toBe(false)
    expect(lastQuery().get('ordering')).toBe('level')
  })

  it('shows the level as a badge and whether each contact was contacted', async () => {
    renderPage()
    const ana = (await screen.findByRole('link', { name: 'Ana Torres' })).closest('tr')!
    const bruno = screen.getByRole('link', { name: 'Bruno Díaz' }).closest('tr')!
    expect(within(ana).getByText('Founder')).toBeInTheDocument()
    expect(within(ana).getByText('Contacted')).toBeInTheDocument()
    expect(within(bruno).queryByText('Contacted')).not.toBeInTheDocument()
  })

  it('offers to create a prospect only for contacts nobody reached yet', async () => {
    renderPage()
    const ana = (await screen.findByRole('link', { name: 'Ana Torres' })).closest('tr')!
    const bruno = screen.getByRole('link', { name: 'Bruno Díaz' }).closest('tr')!
    expect(within(ana).queryByRole('link', { name: 'Create prospect' })).not.toBeInTheDocument()
    expect(within(bruno).getByRole('link', { name: 'Create prospect' })).toHaveAttribute('href', '/prospects/new?contact=2')
  })

  it('sorts by level', async () => {
    const user = userEvent.setup()
    renderPage()
    await screen.findByRole('link', { name: 'Ana Torres' })
    await user.click(within(screen.getByRole('table')).getByRole('button', { name: /Level/ }))
    await waitFor(() => expect(lastQuery().get('ordering')).toBe('level'))
  })
})
