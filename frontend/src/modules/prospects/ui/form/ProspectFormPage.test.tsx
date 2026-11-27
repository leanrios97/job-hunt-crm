import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { RouterProvider, createMemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Company } from '../../../companies'
import type { Contact } from '../../../contacts'
import type { Prospect } from '../../model/types'
import { jsonResponse, makeProspect, paginated } from '../../../../test/fixtures'
import { ProspectFormPage } from './ProspectFormPage'
import { chooseOption, optionGroups, waitForOption } from '../../../../test/select'

const company = (id: number, name: string): Company => ({
  id,
  name,
  website: '',
  industry: '',
  location: '',
  notes: '',
  created_at: '',
  updated_at: '',
})

const contact = (id: number, full_name: string, companyId: number | null, company_name: string | null): Contact => ({
  id,
  company: companyId,
  company_name,
  full_name,
  role: '',
  level: '',
  has_prospect: false,
  email: '',
  phone: '',
  linkedin_url: '',
  notes: '',
  created_at: '',
  updated_at: '',
})

let fetchMock: ReturnType<typeof vi.fn>
let existing: Prospect

function renderAt(path: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const router = createMemoryRouter(
    [
      { path: '/prospects/new', element: <ProspectFormPage /> },
      { path: '/prospects/:id/edit', element: <ProspectFormPage /> },
      { path: '/prospects/:id', element: <p>detail page</p> },
    ],
    { initialEntries: [path] },
  )
  render(
    <QueryClientProvider client={qc}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )
  return router
}

const writes = () =>
  fetchMock.mock.calls
    .filter(([, init]) => ['POST', 'PATCH'].includes((init as RequestInit | undefined)?.method ?? ''))
    .map(([url, init]) => [url as string, (init as RequestInit).method, JSON.parse(String((init as RequestInit).body))])

beforeEach(() => {
  existing = makeProspect()
  fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method === 'POST' || init?.method === 'PATCH') return jsonResponse(makeProspect({ id: 9 }))
    if (url.startsWith('/api/companies/')) return jsonResponse(paginated([company(10, 'Initech Labs'), company(11, 'Globex')]))
    if (url.startsWith('/api/contacts/'))
      return jsonResponse(paginated([contact(20, 'Jane Doe', 10, 'Initech Labs'), contact(21, 'Hank Scorpio', 11, 'Globex')]))
    if (url.startsWith('/api/prospects/5/')) return jsonResponse(existing)
    return jsonResponse(paginated([]))
  })
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => vi.unstubAllGlobals())

describe('ProspectFormPage', () => {
  it('creates a prospect and opens it', async () => {
    const user = userEvent.setup()
    const router = renderAt('/prospects/new')
    await waitForOption(user, await screen.findByRole('combobox', { name: 'Company' }), 'Initech Labs')
    await chooseOption(user, screen.getByRole('combobox', { name: 'Company' }), '10')
    await chooseOption(user, screen.getByRole('combobox', { name: 'Contact' }), '20')
    await chooseOption(user, screen.getByRole('combobox', { name: 'Segment' }), 'agency')
    await chooseOption(user, screen.getByRole('combobox', { name: 'Channel' }), 'linkedin')
    await user.type(screen.getByRole('textbox', { name: 'Hook' }), 'Nearshore staffing')
    await user.click(screen.getByRole('button', { name: 'Save prospect' }))

    await waitFor(() => expect(router.state.location.pathname).toBe('/prospects/9'))
    const [[url, method, body]] = writes()
    expect([url, method]).toEqual(['/api/prospects/', 'POST'])
    expect(body).toMatchObject({
      company: 10,
      contact: 20,
      segment: 'agency',
      channel: 'linkedin',
      language: 'es',
      hook: 'Nearshore staffing',
    })
  })

  it('starts from the company and contact given in the URL', async () => {
    const user = userEvent.setup()
    const router = renderAt('/prospects/new?company=10&contact=20')
    await waitForOption(user, await screen.findByRole('combobox', { name: 'Company' }), 'Initech Labs')
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'Contact' })).toHaveTextContent('Jane Doe'))
    expect(screen.getByRole('combobox', { name: 'Company' })).toHaveTextContent('Initech Labs')
    await user.click(screen.getByRole('button', { name: 'Save prospect' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/prospects/9'))
    expect(writes()[0][2]).toMatchObject({ company: 10, contact: 20 })
  })

  it("groups the selected company's contacts first", async () => {
    const user = userEvent.setup()
    renderAt('/prospects/new')
    await waitForOption(user, await screen.findByRole('combobox', { name: 'Company' }), 'Initech Labs')
    await chooseOption(user, screen.getByRole('combobox', { name: 'Company' }), '10')
    const select = screen.getByRole('combobox', { name: 'Contact' })
    const groups = await optionGroups(user, select)
    expect(groups.map((g) => g.label)).toEqual(['Initech Labs contacts', 'Other contacts'])
    expect(groups[0].options).toEqual(['Jane Doe'])
  })

  it('sends a missing contact as null', async () => {
    const user = userEvent.setup()
    renderAt('/prospects/new')
    await waitForOption(user, await screen.findByRole('combobox', { name: 'Company' }), 'Globex')
    await chooseOption(user, screen.getByRole('combobox', { name: 'Company' }), '11')
    await user.click(screen.getByRole('button', { name: 'Save prospect' }))
    await waitFor(() => expect(writes()).toHaveLength(1))
    expect(writes()[0][2]).toMatchObject({ company: 11, contact: null, segment: 'startup', channel: 'email' })
  })

  it('edits an existing prospect with PATCH, without sending its status', async () => {
    const user = userEvent.setup()
    const router = renderAt('/prospects/5/edit')
    const hook = await screen.findByRole('textbox', { name: 'Hook' })
    expect(hook).toHaveValue('Nearshore staffing for US clients')
    await user.clear(hook)
    await user.type(hook, 'New angle')
    await user.click(screen.getByRole('button', { name: 'Save prospect' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/prospects/9'))
    const [[url, method, body]] = writes()
    expect([url, method]).toEqual(['/api/prospects/5/', 'PATCH'])
    expect(body.hook).toBe('New angle')
    expect(body).not.toHaveProperty('status')
  })

  it('offers to create a contact in a dialog', async () => {
    const user = userEvent.setup()
    renderAt('/prospects/new')
    await screen.findByRole('combobox', { name: 'Company' })
    await user.click(screen.getByRole('button', { name: 'Create new contact' }))
    expect(screen.getByRole('dialog', { name: 'New contact' })).toBeInTheDocument()
  })

  it('locks the company of a converted prospect', async () => {
    existing = makeProspect({ status: 'closed', close_reason: 'converted', application: 77 })
    renderAt('/prospects/5/edit')
    await screen.findByRole('textbox', { name: 'Hook' })
    expect(screen.getByRole('combobox', { name: 'Company' })).toBeDisabled()
    expect(screen.queryByRole('button', { name: 'Add company' })).not.toBeInTheDocument()
  })

  it('offers no next step on a closed prospect, and saves it without one', async () => {
    const user = userEvent.setup()
    existing = makeProspect({ status: 'closed', close_reason: 'not_now' })
    renderAt('/prospects/5/edit')
    await screen.findByRole('textbox', { name: 'Hook' })
    expect(screen.queryByRole('textbox', { name: 'Next step' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Save prospect' }))
    await waitFor(() => expect(writes()).toHaveLength(1))
    expect(writes()[0][2]).toMatchObject({ next_action: '', next_action_due: null })
  })
})
