import { QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { Toaster } from '../shared/feedback/Toaster'
import { createTestQueryClient } from '../test/render'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CatalogItem, StatusItem } from '../api/types'
import i18n from '../i18n'
import { jsonResponse } from '../test/fixtures'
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

function renderPage() {
  const qc = createTestQueryClient()
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <SettingsPage />
      </MemoryRouter>
      <Toaster />
    </QueryClientProvider>,
  )
  return userEvent.setup()
}

const writes = (url: string) => calls.filter((c) => c.method !== 'GET' && c.url === url)
const section = (name: string) => screen.getByRole('region', { name })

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

describe('SettingsPage catalogs', () => {
  it('lists each catalog with translated built-in names, flags and usage', async () => {
    renderPage()
    const statusSection = section('Application statuses')
    const name = await within(statusSection).findByRole('textbox', { name: 'Name of Applied' })
    expect(name).toHaveValue('')
    expect(name).toHaveAttribute('placeholder', 'Applied')
    expect(within(statusSection).getByRole('checkbox', { name: 'Applied counts as active' })).toBeChecked()
    expect(within(statusSection).getByRole('checkbox', { name: 'Rejected is closed' })).toBeChecked()
    expect(within(statusSection).getByRole('radio', { name: 'Applied is the default' })).toBeChecked()
    expect(await within(section('Application sources')).findByRole('textbox', { name: 'Name of LinkedIn' })).toBeInTheDocument()
    expect(await within(section('Stages')).findByRole('textbox', { name: 'Name of None' })).toBeInTheDocument()
  })

  it('shows Spanish translations for built-in names', async () => {
    await i18n.changeLanguage('es')
    renderPage()
    expect(await screen.findByRole('textbox', { name: 'Nombre de Postulado' })).toHaveAttribute('placeholder', 'Postulado')
  })

  it('adds a status with a name and a color', async () => {
    const user = renderPage()
    const statusSection = section('Application statuses')
    await within(statusSection).findByRole('textbox', { name: 'Name of Applied' })
    await user.type(within(statusSection).getByRole('textbox', { name: 'New status name' }), 'On hold')
    await user.selectOptions(within(statusSection).getByRole('combobox', { name: 'New status color' }), 'orange')
    await user.click(within(statusSection).getByRole('button', { name: 'Add status' }))
    await waitFor(() => expect(writes(STATUSES)).toHaveLength(1))
    expect(writes(STATUSES)[0]).toMatchObject({ method: 'POST', body: { label: 'On hold', color: 'orange' } })
  })

  it('renames an item when the name field loses focus', async () => {
    const user = renderPage()
    const name = await screen.findByRole('textbox', { name: 'Name of Draft' })
    await user.type(name, 'Idea')
    await user.tab()
    await waitFor(() => expect(writes(`${STATUSES}1/`)).toHaveLength(1))
    expect(writes(`${STATUSES}1/`)[0]).toMatchObject({ method: 'PATCH', body: { label: 'Idea' } })
  })

  it('saves flag changes right away', async () => {
    const user = renderPage()
    await user.click(await screen.findByRole('checkbox', { name: 'Draft is active' }))
    await user.click(screen.getByRole('checkbox', { name: 'Draft counts as active' }))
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
    const user = renderPage()
    await user.click(await screen.findByRole('button', { name: 'Move Draft down' }))
    await waitFor(() => expect(writes(`${STATUSES}reorder/`)).toHaveLength(1))
    expect(writes(`${STATUSES}reorder/`)[0].body).toEqual({ ids: [2, 1, 3] })
  })

  it('blocks deleting an item in use or the default, explaining why', async () => {
    statuses[0].usage_count = 2
    const user = renderPage()
    const inUse = await screen.findByRole('button', { name: 'Delete Draft' })
    expect(inUse).toHaveAttribute('aria-disabled', 'true')
    expect(inUse).toHaveAccessibleDescription(/used by 2 applications/i)
    const isDefault = screen.getByRole('button', { name: 'Delete Applied' })
    expect(isDefault).toHaveAccessibleDescription(/default for new applications/i)
    await user.click(inUse)
    await user.click(isDefault)
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    expect(calls.filter((c) => c.method === 'DELETE')).toHaveLength(0)
  })

  it('deletes an unused item after confirmation', async () => {
    const user = renderPage()
    await user.click(await screen.findByRole('button', { name: 'Delete Rejected' }))
    const dialog = screen.getByRole('alertdialog', { name: /Delete "Rejected"/ })
    await user.click(within(dialog).getByRole('button', { name: 'Delete' }))
    await waitFor(() => expect(writes(`${STATUSES}3/`)).toHaveLength(1))
    expect(writes(`${STATUSES}3/`)[0].method).toBe('DELETE')
  })

  it('shows an API error next to the row that caused it', async () => {
    respond = (c) => (c.method === 'PATCH' ? jsonResponse({ counts_as_active: ['A closed status cannot count as active.'] }, 400) : undefined)
    const user = renderPage()
    await user.click(await screen.findByRole('checkbox', { name: 'Draft counts as active' }))
    const row = screen.getByRole('textbox', { name: 'Name of Draft' }).closest('tr')!
    expect(await within(row).findByRole('alert')).toHaveTextContent('A closed status cannot count as active.')
    expect(within(row).getByRole('textbox')).toHaveAttribute('aria-invalid', 'true')
  })

  it('keeps the default active and stops conflicting status flags', async () => {
    renderPage()
    expect(await screen.findByRole('checkbox', { name: 'Applied is active' })).toBeDisabled()
    expect(screen.getByRole('checkbox', { name: 'Rejected counts as active' })).toBeDisabled()
    expect(screen.getByRole('checkbox', { name: 'Applied is closed' })).toBeDisabled()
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
    const user = renderPage()
    const moveDown = await screen.findByRole('button', { name: 'Move Draft down' })
    const listLoads = () => calls.filter((c) => c.method === 'GET' && c.url === STATUSES).length
    const before = listLoads()
    await user.click(moveDown)
    await waitFor(() => expect(listLoads()).toBeGreaterThan(before))
    expect(await screen.findByText(/Send every item id exactly once/)).toBeInTheDocument()
  })
})
