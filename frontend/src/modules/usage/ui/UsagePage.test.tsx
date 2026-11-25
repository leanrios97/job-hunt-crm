import { QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Toaster } from '../../../shared/feedback/Toaster'
import { jsonResponse } from '../../../test/fixtures'
import { createTestQueryClient } from '../../../test/render'
import type { ModelPrice, RefreshResult, UsageBucket, UsageSummary } from '../model/types'
import { UsagePage } from './UsagePage'

const bucket = (extra: Partial<UsageBucket> = {}): UsageBucket => ({
  cost_usd: 0,
  calls: 0,
  input_tokens: 0,
  output_tokens: 0,
  cache_creation_5m_input_tokens: 0,
  cache_creation_1h_input_tokens: 0,
  cache_creation_input_tokens: 0,
  cache_read_input_tokens: 0,
  cache_hit_share: 0,
  ...extra,
})

const SPENT = bucket({ cost_usd: 1.234, calls: 3, input_tokens: 1200, output_tokens: 300, cache_read_input_tokens: 2400, cache_hit_share: 0.6667 })

function summary(extra: Partial<UsageSummary> = {}): UsageSummary {
  return {
    from: '2026-11-01',
    to: '2026-11-03',
    currency: 'USD',
    totals: SPENT,
    by_model: [{ model: 'claude-sonnet-5-5', ...SPENT }],
    by_day: [
      { date: '2026-11-01', ...bucket() },
      { date: '2026-11-02', ...bucket({ cost_usd: 0.234, calls: 1 }) },
      { date: '2026-11-03', ...bucket({ cost_usd: 1, calls: 2 }) },
    ],
    top_conversations: [
      { thread_id: 't1', origin: 'assistant', subject_id: null, conversation_id: 7, title: 'Prep for Acme', ...bucket({ cost_usd: 1, calls: 2 }) },
      { thread_id: 't2', origin: 'assistant', subject_id: null, conversation_id: null, title: null, ...bucket({ cost_usd: 0.234, calls: 1 }) },
      { thread_id: 'opportunity:9', origin: 'opportunity', subject_id: '9', conversation_id: null, title: null, ...bucket({ cost_usd: 0.0002, calls: 1 }) },
      { thread_id: 'content:4', origin: 'content', subject_id: '4', conversation_id: null, title: null, ...bucket({ cost_usd: 0.0003, calls: 1 }) },
    ],
    unpriced_models: [],
    ...extra,
  }
}

const price = (extra: Partial<ModelPrice> = {}): ModelPrice => ({
  id: 1,
  model: 'claude-sonnet-5-5',
  input_per_mtok: 2,
  output_per_mtok: 10,
  cache_write_5m_per_mtok: 2.5,
  cache_write_1h_per_mtok: 4,
  cache_read_per_mtok: 0.1,
  currency: 'USD',
  effective_from: '2026-01-01T00:00:00Z',
  source: 'seed',
  source_url: 'https://platform.claude.com/docs/en/about-claude/pricing',
  created_at: '2026-11-03T12:00:00Z',
  ...extra,
})

type Call = { url: string; method: string; body: unknown }
let calls: Call[]
let respond: (call: Call) => Response | Promise<Response> | undefined
let currentSummary: UsageSummary

const SUMMARY = '/api/usage/summary/'
const PRICES = '/api/usage/prices/'
const REFRESH = '/api/usage/prices/refresh/'

beforeEach(() => {
  calls = []
  currentSummary = summary()
  respond = () => undefined
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: RequestInit = {}) => {
      const method = init.method ?? 'GET'
      const call = { url, method, body: init.body ? JSON.parse(String(init.body)) : undefined }
      calls.push(call)
      const custom = respond(call)
      if (custom) return custom
      if (url.startsWith(SUMMARY)) return jsonResponse(currentSummary)
      if (url === PRICES && method === 'GET') return jsonResponse({ current: [price()], history: [price()] })
      return jsonResponse({}, 404)
    }),
  )
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

function renderPage(path = '/usage') {
  const qc = createTestQueryClient()
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[path]}>
        <UsagePage />
      </MemoryRouter>
      <Toaster />
    </QueryClientProvider>,
  )
  return userEvent.setup()
}

const summaryCalls = () => calls.filter((c) => c.url.startsWith(SUMMARY)).map((c) => c.url)

describe('UsagePage', () => {
  it('shows skeletons while the report loads', async () => {
    respond = (call) => (call.url.startsWith(SUMMARY) ? new Promise<Response>(() => {}) : undefined)
    renderPage()
    expect(await screen.findByText('Loading usage…')).toBeInTheDocument()
    expect(screen.getAllByTestId('skeleton').length).toBeGreaterThan(0)
  })

  it('shows the KPIs, the chart, the models and the top conversations', async () => {
    renderPage()
    const kpis = within((await screen.findByText('Cost (USD)')).closest('dl')!)
    expect(kpis.getByText('US$1.23')).toBeInTheDocument()
    expect(kpis.getByText('3 calls')).toBeInTheDocument()
    expect(kpis.getByText('66.7%')).toBeInTheDocument()
    expect(screen.getByRole('img', { name: 'Cost per day' })).toBeInTheDocument()
    expect(screen.getAllByTestId('cost-point')).toHaveLength(3)
    const models = screen.getByRole('heading', { name: 'By model' }).closest('section')!
    expect(within(models).getByRole('rowheader', { name: 'claude-sonnet-5-5' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Prep for Acme' })).toHaveAttribute('href', '/conversations?search=Prep%20for%20Acme')
    expect(screen.getByText('Deleted conversation')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Opportunity analysis #9' })).toHaveAttribute('href', '/opportunities')
    expect(screen.getByRole('link', { name: 'Content ideas (project #4)' })).toHaveAttribute('href', '/content/projects/4')
    expect(summaryCalls()).toEqual([`${SUMMARY}?period=30d`])
  })

  it('draws the cost as a line with one vertex per day, zero-cost days on the baseline', async () => {
    renderPage()
    const line = await screen.findByTestId('cost-line')
    expect(line.getAttribute('d')!.match(/[ML]/g)).toHaveLength(3)
    // 2026-11-01 cost nothing: its point sits on the zero baseline.
    expect(screen.getAllByTestId('cost-point')[0]).toHaveAttribute('cy', '100%')
  })

  it('shows a single day as a visible point', async () => {
    currentSummary = summary({ by_day: [{ date: '2026-11-03', ...bucket({ cost_usd: 1, calls: 2 }) }] })
    renderPage()
    expect(await screen.findAllByTestId('cost-point')).toHaveLength(1)
  })

  it('moves between days with the keyboard and announces the active one', async () => {
    const user = renderPage()
    const plot = await screen.findByRole('group', { name: 'Cost per day' })
    plot.focus()
    // Focus starts on the latest day.
    expect(await screen.findByTestId('chart-tooltip')).toHaveTextContent('03/11/2026')
    await user.keyboard('{ArrowLeft}')
    const tooltip = screen.getByTestId('chart-tooltip')
    expect(tooltip).toHaveTextContent('02/11/2026')
    expect(tooltip).toHaveTextContent('US$0.23')
    expect(within(plot.parentElement!).getByRole('status')).toHaveTextContent('02/11/2026: US$0.23')
    await user.keyboard('{Home}')
    expect(screen.getByTestId('chart-tooltip')).toHaveTextContent('01/11/2026')
    await user.keyboard('{End}')
    expect(screen.getByTestId('chart-tooltip')).toHaveTextContent('03/11/2026')
  })

  it('offers the days as a table', async () => {
    const user = renderPage()
    await user.click(await screen.findByText('Show as a table'))
    const table = screen.getByRole('table', { name: 'Cost per day' })
    expect(within(table).getAllByRole('row')).toHaveLength(4)
    expect(within(table).getByRole('row', { name: /02\/11\/2026/ })).toHaveTextContent('US$0.23')
  })

  it('shows a day when the pointer is over it', async () => {
    const user = renderPage()
    const days = await screen.findAllByTestId('chart-hit-area')
    await user.hover(days[2])
    const tooltip = await screen.findByTestId('chart-tooltip')
    expect(tooltip).toHaveTextContent('03/11/2026')
    expect(tooltip).toHaveTextContent('US$1.00')
    expect(tooltip).toHaveTextContent('2 calls')
  })

  it('has an empty state before any usage exists', async () => {
    currentSummary = summary({ totals: bucket(), by_model: [], by_day: [], top_conversations: [] })
    renderPage()
    expect(await screen.findByText(/No assistant usage in this period yet/)).toBeInTheDocument()
    // The prices are still there to review.
    const prices = await screen.findByRole('table', { name: 'Current prices' })
    expect(within(prices).getByRole('rowheader', { name: 'claude-sonnet-5-5' })).toBeInTheDocument()
  })

  it('warns about models without a price', async () => {
    currentSummary = summary({ unpriced_models: ['claude-future-9'] })
    renderPage()
    expect(await screen.findByText(/No price for claude-future-9/)).toBeInTheDocument()
  })

  it('asks for another period, and waits for a complete custom range', async () => {
    const user = renderPage()
    await screen.findByRole('heading', { name: 'Cost per day' })
    await user.click(screen.getByRole('button', { name: '7 days' }))
    await waitFor(() => expect(summaryCalls()).toContain(`${SUMMARY}?period=7d`))
    expect(screen.getByRole('button', { name: '7 days' })).toHaveAttribute('aria-pressed', 'true')

    await user.click(screen.getByRole('button', { name: 'Custom' }))
    const before = summaryCalls().length
    await user.type(screen.getByLabelText('From'), '2026-10-31')
    await user.type(screen.getByLabelText('To'), '2026-10-01')
    expect(screen.getByText('"From" must be on or before "To".')).toHaveAttribute('role', 'alert')
    expect(summaryCalls()).toHaveLength(before)
  })

  it('reads a custom range from the URL', async () => {
    renderPage('/usage?period=custom&from=2026-10-01&to=2026-10-31')
    await screen.findByRole('heading', { name: 'Cost per day' })
    expect(summaryCalls()).toEqual([`${SUMMARY}?period=custom&from=2026-10-01&to=2026-10-31`])
  })

  it('shows an error when the report fails', async () => {
    respond = (call) => (call.url.startsWith(SUMMARY) ? jsonResponse({ detail: 'Unknown period.' }, 400) : undefined)
    renderPage()
    expect(await screen.findByText('Unknown period.')).toBeInTheDocument()
  })
})

describe('prices', () => {
  it('lists the current prices with their start and source', async () => {
    renderPage()
    const table = await screen.findByRole('table', { name: 'Current prices' })
    const row = within(table).getByRole('rowheader', { name: 'claude-sonnet-5-5' }).closest('tr')!
    expect(within(row).getByText('US$2.00')).toBeInTheDocument()
    expect(within(row).getByText('US$0.10')).toBeInTheDocument()
    expect(within(row).getByText('Initial')).toBeInTheDocument()
    // Shown in the user's zone (UTC-3).
    expect(within(row).getByText('31/12/2025 21:00')).toBeInTheDocument()
  })

  it('updates prices and toasts what changed with the date it counts from', async () => {
    const result: RefreshResult = {
      updated: [{ model: 'claude-sonnet-5-5', effective_from: '2026-11-03T18:00:00Z', prices: { input: 2.5, output: 10, cache_write_5m: 2.5, cache_write_1h: 4, cache_read: 0.1 }, previous: null }],
      unchanged: ['claude-opus-5-5'],
      errors: [],
      source_url: 'https://platform.claude.com/docs/en/about-claude/pricing',
    }
    respond = (call) => (call.url === REFRESH ? jsonResponse(result) : undefined)
    const user = renderPage()
    await screen.findByRole('heading', { name: 'Cost per day' })
    const summariesBefore = summaryCalls().length
    await user.click(screen.getByRole('button', { name: 'Update prices' }))
    expect(await screen.findByText('1 price updated: claude-sonnet-5-5 from 03/11/2026 15:00.')).toBeInTheDocument()
    // A price change recomputes the costs on screen.
    await waitFor(() => expect(summaryCalls().length).toBeGreaterThan(summariesBefore))
  })

  it('says when prices are already up to date', async () => {
    respond = (call) =>
      call.url === REFRESH ? jsonResponse({ updated: [], unchanged: ['a', 'b'], errors: [], source_url: '' }) : undefined
    const user = renderPage()
    await user.click(await screen.findByRole('button', { name: 'Update prices' }))
    expect(await screen.findByText('Prices are up to date (2 models checked).')).toBeInTheDocument()
  })

  it('reports a failed update', async () => {
    respond = (call) =>
      call.url === REFRESH ? jsonResponse({ detail: 'Could not fetch the pricing page: timed out' }, 502) : undefined
    const user = renderPage()
    await user.click(await screen.findByRole('button', { name: 'Update prices' }))
    expect(await screen.findByText('Could not update prices. Could not fetch the pricing page: timed out')).toBeInTheDocument()
  })

  it('validates the manual price form before sending it', async () => {
    const user = renderPage()
    await user.click(await screen.findByRole('button', { name: 'Add price manually' }))
    const dialog = screen.getByRole('dialog', { name: 'Add a price version' })
    await user.type(within(dialog).getByLabelText('Output'), '-1')
    await user.click(within(dialog).getByRole('button', { name: 'Save' }))
    expect(within(dialog).getByLabelText('Model')).toHaveAccessibleDescription(/Required\./)
    expect(within(dialog).getByLabelText('Output')).toHaveAccessibleDescription('Enter a number of 0 or more.')
    expect(calls.some((c) => c.url === PRICES && c.method === 'POST')).toBe(false)
  })

  it('adds a manual price that starts now when no date is given', async () => {
    respond = (call) => (call.url === PRICES && call.method === 'POST' ? jsonResponse(price({ id: 2, source: 'manual' }), 201) : undefined)
    const user = renderPage()
    await user.click(await screen.findByRole('button', { name: 'Add price manually' }))
    const dialog = screen.getByRole('dialog')
    await user.type(within(dialog).getByLabelText('Model'), 'claude-sonnet-5-5')
    for (const [label, value] of [['Input', '2'], ['Output', '10'], ['Cache write 5 min', '2,5'], ['Cache write 1 h', '4'], ['Cache read', '0.1']]) {
      await user.type(within(dialog).getByLabelText(label), value)
    }
    await user.click(within(dialog).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(calls.find((c) => c.url === PRICES && c.method === 'POST')?.body).toEqual({
      model: 'claude-sonnet-5-5',
      input_per_mtok: 2,
      output_per_mtok: 10,
      cache_write_5m_per_mtok: 2.5,
      cache_write_1h_per_mtok: 4,
      cache_read_per_mtok: 0.1,
    })
    expect(await screen.findByText('Price added.')).toBeInTheDocument()
  })

  it('shows server validation errors next to the field', async () => {
    respond = (call) =>
      call.url === PRICES && call.method === 'POST'
        ? jsonResponse({ effective_from: ['This model already has a price starting at that moment.'] }, 400)
        : undefined
    const user = renderPage()
    await user.click(await screen.findByRole('button', { name: 'Add price manually' }))
    const dialog = screen.getByRole('dialog')
    await user.type(within(dialog).getByLabelText('Model'), 'x')
    for (const label of ['Input', 'Output', 'Cache write 5 min', 'Cache write 1 h', 'Cache read']) {
      await user.type(within(dialog).getByLabelText(label), '1')
    }
    await user.click(within(dialog).getByRole('button', { name: 'Save' }))
    expect(await within(dialog).findByText('This model already has a price starting at that moment.')).toBeInTheDocument()
    expect(screen.getByRole('dialog')).toBeInTheDocument()
  })
})
