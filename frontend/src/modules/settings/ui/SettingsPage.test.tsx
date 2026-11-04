import { QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import i18n from '../../../shared/i18n'
import { Toaster } from '../../../shared/feedback/Toaster'
import { jsonResponse } from '../../../test/fixtures'
import { createTestQueryClient } from '../../../test/render'
import type { CatalogItem, StatusItem } from '../../catalogs'
import { SettingsPage } from './SettingsPage'

const statusItem = (id: number, key: string, extra: Partial<StatusItem> = {}): StatusItem => ({
  id,
  key,
  label: '',
  order: id,
  is_active: true,
  is_default: false,
  usage_count: 0,
  color: 'slate',
  counts_as_active: false,
  is_closed: false,
  ...extra,
})

const item = (id: number, key: string, extra: Partial<CatalogItem> = {}): CatalogItem => ({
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
let statuses: StatusItem[]
let respond: (call: Call) => Response | undefined

const STATUSES = '/api/settings/statuses/'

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
  respond = () => undefined
  statuses = [
    statusItem(1, 'draft'),
    statusItem(2, 'applied', { is_default: true, counts_as_active: true, color: 'sky', usage_count: 3 }),
    statusItem(3, 'rejected', { is_closed: true, color: 'red' }),
  ]
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: RequestInit = {}) => {
      const method = init.method ?? 'GET'
      const body = init.body ? JSON.parse(String(init.body)) : undefined
      const call = { url, method, body }
      calls.push(call)
      const custom = respond(call)
      if (custom) return custom
      if (url === '/api/settings/') return jsonResponse({ stale_after_days: method === 'GET' ? 14 : body.stale_after_days })
      if (url === STATUSES && method === 'GET') return jsonResponse(statuses)
      if (url === '/api/settings/sources/') return jsonResponse([item(1, 'linkedin', { is_default: true }), item(2, 'email')])
      if (url === '/api/settings/stages/') return jsonResponse([item(1, 'none', { is_default: true })])
      if (method === 'DELETE') return new Response(null, { status: 204 })
      if (url.endsWith('/reorder/')) return jsonResponse(statuses)
      return jsonResponse({ ...statuses[0], ...body }, method === 'POST' ? 201 : 200)
    }),
  )
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('SettingsPage tabs', () => {
  it('splits the page into General, Statuses, Sources and Stages tabs', async () => {
    renderPage()
    const tablist = screen.getByRole('tablist', { name: 'Settings sections' })
    expect(within(tablist).getAllByRole('tab').map((tab) => tab.textContent)).toEqual(['General', 'Statuses', 'Sources', 'Stages'])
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
})

describe('SettingsPage catalogs', () => {
  it('shows the translated default name as the value, with a hint, and no key column', async () => {
    renderPage('statuses')
    const name = await screen.findByRole('textbox', { name: 'Name of Applied' })
    expect(name).toHaveValue('Applied')
    expect(name).toHaveAccessibleDescription(/Default name, translated automatically/)
    const headers = screen.getAllByRole('columnheader').map((th) => th.textContent)
    expect(headers).not.toContain('Key')
    expect(screen.queryByText('applied')).not.toBeInTheDocument()
  })

  it('names the two "active" columns by what they do', async () => {
    renderPage('statuses')
    await screen.findByRole('textbox', { name: 'Name of Applied' })
    const headers = screen.getAllByRole('columnheader').map((th) => th.textContent)
    expect(headers).toEqual(expect.arrayContaining(['Triggers follow-ups', 'Closed', 'Available', 'Default', 'In use']))
    expect(screen.getByRole('checkbox', { name: 'Applied triggers follow-ups' })).toBeChecked()
    expect(screen.getByRole('checkbox', { name: 'Rejected is closed' })).toBeChecked()
    expect(screen.getByRole('checkbox', { name: 'Draft is available' })).toBeChecked()
    expect(screen.getByRole('radio', { name: 'Applied is the default' })).toBeChecked()
  })

  it('uses the Spanish names and column labels', async () => {
    await i18n.changeLanguage('es')
    renderPage('statuses')
    expect(await screen.findByRole('textbox', { name: 'Nombre de Postulado' })).toHaveValue('Postulado')
    expect(screen.getByRole('tab', { name: 'Estados' })).toHaveAttribute('aria-selected', 'true')
    const headers = screen.getAllByRole('columnheader').map((th) => th.textContent)
    expect(headers).toEqual(expect.arrayContaining(['Genera recordatorios', 'Disponible']))
    expect(headers).not.toContain('Clave')
    expect(screen.getByRole('button', { name: 'Eliminar Borrador' })).toHaveTextContent(/^Eliminar$/)
  })

  it('adds a status with a name and a color', async () => {
    const user = renderPage('statuses')
    await screen.findByRole('textbox', { name: 'Name of Applied' })
    await user.type(screen.getByRole('textbox', { name: 'New status name' }), 'On hold')
    await user.selectOptions(screen.getByRole('combobox', { name: 'New status color' }), 'orange')
    await user.click(screen.getByRole('button', { name: 'Add status' }))
    await waitFor(() => expect(writes(STATUSES)).toHaveLength(1))
    expect(writes(STATUSES)[0]).toMatchObject({ method: 'POST', body: { label: 'On hold', color: 'orange' } })
  })

  it('renames an item when the name field loses focus', async () => {
    const user = renderPage('statuses')
    const name = await screen.findByRole('textbox', { name: 'Name of Draft' })
    await user.clear(name)
    await user.type(name, 'Idea')
    await user.tab()
    await waitFor(() => expect(writes(`${STATUSES}1/`)).toHaveLength(1))
    expect(writes(`${STATUSES}1/`)[0]).toMatchObject({ method: 'PATCH', body: { label: 'Idea' } })
  })

  it('does not save when the default name is left untouched', async () => {
    const user = renderPage('statuses')
    await user.click(await screen.findByRole('textbox', { name: 'Name of Draft' }))
    await user.tab()
    expect(writes(`${STATUSES}1/`)).toHaveLength(0)
  })

  it('restores the default name when a custom name is cleared', async () => {
    statuses[0].label = 'Idea'
    const user = renderPage('statuses')
    const name = await screen.findByRole('textbox', { name: 'Name of Idea' })
    expect(name).toHaveAccessibleDescription(/Default: Draft/)
    await user.clear(name)
    await user.tab()
    await waitFor(() => expect(writes(`${STATUSES}1/`)).toHaveLength(1))
    expect(writes(`${STATUSES}1/`)[0].body).toEqual({ label: '' })
  })

  it('saves flag changes right away', async () => {
    const user = renderPage('statuses')
    await user.click(await screen.findByRole('checkbox', { name: 'Draft is available' }))
    await user.click(screen.getByRole('checkbox', { name: 'Draft triggers follow-ups' }))
    await user.click(screen.getByRole('radio', { name: 'Draft is the default' }))
    await user.selectOptions(screen.getByRole('combobox', { name: 'Color of Draft' }), 'teal')
    await waitFor(() => expect(writes(`${STATUSES}1/`)).toHaveLength(4))
    expect(writes(`${STATUSES}1/`).map((c) => c.body)).toEqual([
      { is_active: false },
      { counts_as_active: true },
      { is_default: true },
      { color: 'teal' },
    ])
  })

  it('moves an item down by sending the full new order', async () => {
    const user = renderPage('statuses')
    await user.click(await screen.findByRole('button', { name: 'Move Draft down' }))
    await waitFor(() => expect(writes(`${STATUSES}reorder/`)).toHaveLength(1))
    expect(writes(`${STATUSES}reorder/`)[0].body).toEqual({ ids: [2, 1, 3] })
  })

  it('labels delete buttons "Delete", naming the item only for assistive tech', async () => {
    renderPage('statuses')
    const button = await screen.findByRole('button', { name: 'Delete Rejected' })
    expect(button).toHaveTextContent(/^Delete$/)
  })

  it('blocks deleting an item in use or the default, explaining why', async () => {
    statuses[0].usage_count = 2
    const user = renderPage('statuses')
    const inUse = await screen.findByRole('button', { name: 'Delete Draft' })
    expect(inUse).toHaveAttribute('aria-disabled', 'true')
    expect(inUse).toHaveAccessibleDescription(/used by 2 applications/i)
    expect(inUse).toHaveAttribute('title', expect.stringMatching(/used by 2 applications/i))
    const isDefault = screen.getByRole('button', { name: 'Delete Applied' })
    expect(isDefault).toHaveAccessibleDescription(/default for new applications/i)
    await user.click(inUse)
    await user.click(isDefault)
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    expect(calls.filter((c) => c.method === 'DELETE')).toHaveLength(0)
  })

  it('deletes an unused item after confirmation', async () => {
    const user = renderPage('statuses')
    await user.click(await screen.findByRole('button', { name: 'Delete Rejected' }))
    const dialog = screen.getByRole('alertdialog', { name: /Delete "Rejected"/ })
    await user.click(within(dialog).getByRole('button', { name: 'Delete' }))
    await waitFor(() => expect(writes(`${STATUSES}3/`)).toHaveLength(1))
    expect(writes(`${STATUSES}3/`)[0].method).toBe('DELETE')
  })

  it('shows an API error next to the row that caused it', async () => {
    respond = (c) => (c.method === 'PATCH' ? jsonResponse({ counts_as_active: ['A closed status cannot count as active.'] }, 400) : undefined)
    const user = renderPage('statuses')
    await user.click(await screen.findByRole('checkbox', { name: 'Draft triggers follow-ups' }))
    const row = screen.getByRole('textbox', { name: 'Name of Draft' }).closest('tr')!
    expect(await within(row).findByRole('alert')).toHaveTextContent('A closed status cannot count as active.')
    expect(within(row).getByRole('textbox')).toHaveAttribute('aria-invalid', 'true')
  })

  it('disables conflicting controls and says why', async () => {
    renderPage('statuses')
    const defaultAvailable = await screen.findByRole('checkbox', { name: 'Applied is available' })
    expect(defaultAvailable).toBeDisabled()
    expect(defaultAvailable).toHaveAccessibleDescription(/default must stay available/i)
    expect(defaultAvailable.closest('[title]')).toHaveAttribute('title', expect.stringMatching(/default must stay available/i))

    const closedFollowUps = screen.getByRole('checkbox', { name: 'Rejected triggers follow-ups' })
    expect(closedFollowUps).toBeDisabled()
    expect(closedFollowUps).toHaveAccessibleDescription(/closed status cannot trigger follow-ups/i)

    const activeClosed = screen.getByRole('checkbox', { name: 'Applied is closed' })
    expect(activeClosed).toBeDisabled()
    expect(activeClosed).toHaveAccessibleDescription(/triggers follow-ups cannot be closed/i)
  })

  it('only offers available items as the default', async () => {
    statuses[0].is_active = false
    renderPage('statuses')
    const radio = await screen.findByRole('radio', { name: 'Draft is the default' })
    expect(radio).toBeDisabled()
    expect(radio).toHaveAccessibleDescription(/only an available item/i)
  })

  it('keeps the internal key reachable as a tooltip', async () => {
    renderPage('statuses')
    const name = await screen.findByRole('textbox', { name: 'Name of Applied' })
    expect(name).toHaveAttribute('title', 'Internal key: applied')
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

describe('SettingsPage reorder failures', () => {
  it('reloads the list after a failed reorder so it never stays stale', async () => {
    respond = (c) => (c.url.endsWith('/reorder/') ? jsonResponse({ ids: ['Send every item id exactly once.'] }, 400) : undefined)
    const user = renderPage('statuses')
    const moveDown = await screen.findByRole('button', { name: 'Move Draft down' })
    const listLoads = () => calls.filter((c) => c.method === 'GET' && c.url === STATUSES).length
    const before = listLoads()
    await user.click(moveDown)
    await waitFor(() => expect(listLoads()).toBeGreaterThan(before))
    expect(await screen.findByText(/Send every item id exactly once/)).toBeInTheDocument()
  })
})
