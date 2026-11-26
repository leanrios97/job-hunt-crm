import { QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import i18n from '../../../shared/i18n'
import { Toaster } from '../../../shared/feedback/Toaster'
import { jsonResponse } from '../../../test/fixtures'
import { makeEffective, makePreferences } from '../../../test/opportunityFixtures'
import { createTestQueryClient } from '../../../test/render'
import { SettingsPage } from './SettingsPage'
import { chooseOption } from '../../../test/select'

// The catalog editor itself is covered in modules/catalogs; here only the page composition.
const catalogItem = (id: number, key: string, extra: Record<string, unknown> = {}) => ({
  id,
  key,
  label: '',
  order: id,
  is_active: true,
  is_default: false,
  usage_count: 0,
  ...extra,
})

type Call = { url: string; method: string; body: unknown }
let calls: Call[]

function renderPage(tab?: string) {
  const qc = createTestQueryClient()
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[tab ? `/settings?tab=${tab}` : '/settings']}>
        <SettingsPage />
      </MemoryRouter>
      <Toaster />
    </QueryClientProvider>,
  )
  return userEvent.setup()
}

const writes = (url: string) => calls.filter((c) => c.method !== 'GET' && c.url === url)
const panel = () => screen.getByRole('tabpanel')


beforeEach(() => {
  calls = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: RequestInit = {}) => {
      const method = init.method ?? 'GET'
      const body = init.body ? JSON.parse(String(init.body)) : undefined
      calls.push({ url, method, body })
      if (url === '/api/opportunities/preferences/effective/') return jsonResponse(makeEffective())
      if (url === '/api/opportunities/preferences/') return jsonResponse(method === 'GET' ? makePreferences() : { ...makePreferences(), ...body })
      if (url === '/api/settings/') return jsonResponse({ stale_after_days: method === 'GET' ? 14 : body.stale_after_days })
      if (url === '/api/settings/statuses/') return jsonResponse([catalogItem(1, 'applied', { color: 'sky', counts_as_active: false, is_closed: false })])
      if (url === '/api/settings/sources/') return jsonResponse([catalogItem(1, 'linkedin', { is_default: true }), catalogItem(2, 'email')])
      return jsonResponse([catalogItem(1, 'none', { is_default: true })])
    }),
  )
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('SettingsPage tabs', () => {
  it('splits the page into General, Search parameters, Statuses, Sources and Stages tabs', async () => {
    renderPage()
    const tablist = screen.getByRole('tablist', { name: 'Settings sections' })
    expect(within(tablist).getAllByRole('tab').map((tab) => tab.textContent)).toEqual(['General', 'Search parameters', 'Statuses', 'Sources', 'Stages'])
    expect(screen.getByRole('tab', { name: 'General' })).toHaveAttribute('aria-selected', 'true')
    expect(await within(panel()).findByRole('spinbutton', { name: 'Days without contact' })).toBeInTheDocument()
  })

  it('opens the tab named in ?tab=', async () => {
    renderPage('sources')
    expect(screen.getByRole('tab', { name: 'Sources' })).toHaveAttribute('aria-selected', 'true')
    expect(await within(panel()).findByRole('textbox', { name: 'Name of LinkedIn' })).toBeInTheDocument()
    expect(within(panel()).getByText(/Where you found each offer/)).toBeInTheDocument()
  })

  it('switches tabs and keeps one short help text per tab', async () => {
    const user = renderPage()
    await user.click(screen.getByRole('tab', { name: 'Stages' }))
    expect(await within(panel()).findByRole('textbox', { name: 'Name of None' })).toBeInTheDocument()
    expect(within(panel()).getByText(/How far a process got/)).toBeInTheDocument()
    expect(within(panel()).queryByText(/Where you found each offer/)).not.toBeInTheDocument()
  })

  it('names the tabs in Spanish too', async () => {
    await i18n.changeLanguage('es')
    renderPage('statuses')
    expect(screen.getByRole('tab', { name: 'Estados' })).toHaveAttribute('aria-selected', 'true')
    expect(await within(panel()).findByRole('textbox', { name: 'Nombre de Postulado' })).toBeInTheDocument()
  })
})


describe('SettingsPage follow-up days', () => {
  it('loads and saves the stale threshold', async () => {
    const user = renderPage()
    const input = await screen.findByRole('spinbutton', { name: 'Days without contact' })
    await waitFor(() => expect(input).toHaveValue(14))
    await user.clear(input)
    await user.type(input, '7')
    await user.click(screen.getByRole('button', { name: 'Save days' }))
    await waitFor(() => expect(writes('/api/settings/')).toHaveLength(1))
    expect(writes('/api/settings/')[0]).toMatchObject({ method: 'PATCH', body: { stale_after_days: 7 } })
    expect(await screen.findByText('Settings saved.')).toBeInTheDocument()
  })

  it('rejects values outside 1 to 365 without calling the API', async () => {
    const user = renderPage()
    const input = await screen.findByRole('spinbutton', { name: 'Days without contact' })
    await waitFor(() => expect(input).toHaveValue(14))
    await user.clear(input)
    await user.type(input, '0')
    await user.click(screen.getByRole('button', { name: 'Save days' }))
    expect(screen.getByText('Enter a whole number between 1 and 365.')).toBeInTheDocument()
    expect(input).toHaveAttribute('aria-invalid', 'true')
    expect(writes('/api/settings/')).toHaveLength(0)
  })
})

describe('SettingsPage search parameters tab', () => {
  it('opens with ?tab=search and renders the shared search-parameters form', async () => {
    renderPage('search')
    expect(screen.getByRole('tab', { name: 'Search parameters' })).toHaveAttribute('aria-selected', 'true')
    expect(await within(panel()).findByRole('region', { name: 'What I search' })).toBeInTheDocument()
    expect(within(panel()).getByRole('region', { name: 'Current limits and budget' })).toBeInTheDocument()
    expect(within(panel()).getByText(/the same form is available from the Opportunities page/i)).toBeInTheDocument()
  })

  it('saves the preferences from the Settings page', async () => {
    const user = renderPage('search')
    await chooseOption(user, await within(panel()).findByRole('combobox', { name: 'Maximum English level you accept' }), 'B1')
    await user.click(within(panel()).getByRole('button', { name: 'Save preferences' }))
    await waitFor(() => expect(writes('/api/opportunities/preferences/')).toHaveLength(1))
    expect(writes('/api/opportunities/preferences/')[0].body).toMatchObject({ max_english_level: 'B1' })
  })
})
