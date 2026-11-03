import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { RouterProvider, createMemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ConversionMetrics, ConversionRow, ProspectMetrics, ProspectMetricsRow } from '../api/types'
import { jsonResponse, makeChoices } from '../test/fixtures'
import { MetricsPage } from './MetricsPage'

const STAGES = [
  { key: 'cv_screening', label: '', is_active: true },
  { key: 'hr_interview', label: 'Recruiter call', is_active: true },
]

function row(total: number, responded: number, levels: number[], offers = 0, hired = 0): ConversionRow {
  const rate = (n: number) => (total ? n / total : null)
  return {
    total,
    responded,
    offers,
    hired,
    rates: { responded: rate(responded), offers: rate(offers), hired: rate(hired) },
    funnel: STAGES.map((s, i) => ({ key: s.key, count: levels[i], rate: rate(levels[i]) })),
  }
}

function makeMetrics(overrides: Partial<ConversionMetrics> = {}): ConversionMetrics {
  return {
    period: 'all',
    group_by: 'source',
    today: '2026-10-27',
    since: null,
    stages: STAGES,
    groups: [
      { key: 'indeed', label: '', ...row(2, 0, [0, 0]) },
      { key: 'linkedin', label: '', ...row(8, 4, [4, 2], 1) },
    ],
    overall: row(10, 4, [4, 2], 1),
    ...overrides,
  }
}

let metrics: ConversionMetrics
let fetchMock: ReturnType<typeof vi.fn>

function renderAt(path = '/metrics') {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const router = createMemoryRouter([{ path: '/metrics', element: <MetricsPage /> }], { initialEntries: [path] })
  render(
    <QueryClientProvider client={qc}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )
  return router
}

const metricsCalls = () =>
  fetchMock.mock.calls.map(([url]) => String(url)).filter((url) => url.startsWith('/api/metrics/conversion/'))

beforeEach(() => {
  metrics = makeMetrics()
  fetchMock = vi.fn(async (url: string) => jsonResponse(String(url).startsWith('/api/choices/') ? makeChoices() : metrics))
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => vi.unstubAllGlobals())

describe('MetricsPage', () => {
  it('renders one row per group, biggest first, after the pinned overall row', async () => {
    renderAt()
    const table = await screen.findByRole('table')
    const rows = within(table).getAllByRole('row').slice(1)
    expect(rows.map((r) => within(r).getByRole('rowheader').textContent)).toEqual([
      expect.stringContaining('All applications'),
      expect.stringContaining('LinkedIn'),
      expect.stringContaining('Indeed'),
    ])
  })

  it('shows counts and percentages as text for every funnel level', async () => {
    renderAt()
    const linkedin = (await screen.findByRole('rowheader', { name: /LinkedIn/ })).closest('tr') as HTMLElement
    expect(within(linkedin).getByText('8')).toBeInTheDocument()
    // Responded 4/8, CV screening 4/8, the custom-labelled stage 2/8, offers 1/8.
    expect(within(linkedin).getAllByText('4 · 50%')).toHaveLength(2)
    expect(within(linkedin).getByText('2 · 25%')).toBeInTheDocument()
    expect(within(linkedin).getByText('1 · 13%')).toBeInTheDocument()
    expect(screen.getByRole('columnheader', { name: 'Recruiter call' })).toBeInTheDocument()
    expect(screen.getByRole('columnheader', { name: 'CV screening' })).toBeInTheDocument()
  })

  it('mutes the rates of groups with fewer than 5 applications', async () => {
    renderAt()
    const indeed = (await screen.findByRole('rowheader', { name: /Indeed/ })).closest('tr') as HTMLElement
    const linkedin = screen.getByRole('rowheader', { name: /LinkedIn/ }).closest('tr') as HTMLElement
    expect(indeed).toHaveAttribute('data-small-sample', 'true')
    expect(within(indeed).getByText('Small sample')).toBeInTheDocument()
    expect(linkedin).toHaveAttribute('data-small-sample', 'false')
    expect(within(linkedin).queryByText('Small sample')).not.toBeInTheDocument()
  })

  it('labels the CV variant groups, including the one without a variant', async () => {
    metrics = makeMetrics({
      group_by: 'cv_variant',
      groups: [
        { key: 3, label: 'Backend EN', ...row(6, 3, [3, 1]) },
        { key: null, label: null, ...row(4, 1, [1, 1]) },
      ],
    })
    renderAt('/metrics?group_by=cv_variant')
    expect(await screen.findByRole('rowheader', { name: /Backend EN/ })).toBeInTheDocument()
    expect(screen.getByRole('rowheader', { name: /No CV variant/ })).toBeInTheDocument()
    expect(metricsCalls().at(-1)).toBe('/api/metrics/conversion/?period=all&group_by=cv_variant')
  })

  it('keeps the period and grouping in the URL and refetches with them', async () => {
    const user = userEvent.setup()
    const router = renderAt()
    await screen.findByRole('table')
    expect(metricsCalls()).toEqual(['/api/metrics/conversion/?period=all&group_by=source'])

    await user.click(screen.getByRole('radio', { name: '90 days' }))
    expect(router.state.location.search).toBe('?period=90')
    await waitFor(() => expect(metricsCalls().at(-1)).toBe('/api/metrics/conversion/?period=90&group_by=source'))

    await user.click(screen.getByRole('radio', { name: 'CV variant' }))
    expect(new URLSearchParams(router.state.location.search).get('group_by')).toBe('cv_variant')
    await waitFor(() => expect(metricsCalls().at(-1)).toBe('/api/metrics/conversion/?period=90&group_by=cv_variant'))
    expect(screen.getByRole('radio', { name: '90 days' })).toBeChecked()
  })

  it('reads the controls from the URL and ignores unknown values', async () => {
    renderAt('/metrics?period=365&group_by=bogus')
    expect(await screen.findByRole('radio', { name: '1 year' })).toBeChecked()
    expect(screen.getByRole('radio', { name: 'Source' })).toBeChecked()
    await waitFor(() => expect(metricsCalls().at(-1)).toBe('/api/metrics/conversion/?period=365&group_by=source'))
  })

  it('shows an empty state when the period has no applications', async () => {
    metrics = makeMetrics({ groups: [], overall: row(0, 0, [0, 0]) })
    renderAt('/metrics?period=30')
    expect(await screen.findByText('No applications sent in this period.')).toBeInTheDocument()
    expect(screen.queryByRole('table')).not.toBeInTheDocument()
  })
})

function outreachRow(sent: number, replied: number, call = 0, converted = 0): ProspectMetricsRow {
  return { sent, replied, call, converted, reply_rate: sent ? replied / sent : null }
}

function makeProspectMetrics(overrides: Partial<ProspectMetrics> = {}): ProspectMetrics {
  return {
    period: 'all',
    today: '2026-10-27',
    since: null,
    by_segment: [
      { key: 'startup', ...outreachRow(0, 0) },
      { key: 'agency', ...outreachRow(4, 2, 1, 1) },
      { key: 'abroad', ...outreachRow(0, 0) },
    ],
    by_channel: [
      { key: 'email', ...outreachRow(1, 0) },
      { key: 'linkedin', ...outreachRow(3, 2, 1, 1) },
      { key: 'x', ...outreachRow(0, 0) },
      { key: 'contact_form', ...outreachRow(0, 0) },
      { key: 'other', ...outreachRow(0, 0) },
    ],
    overall: outreachRow(4, 2, 1, 1),
    ...overrides,
  }
}

describe('MetricsPage outreach view', () => {
  let outreach: ProspectMetrics

  beforeEach(() => {
    outreach = makeProspectMetrics()
    fetchMock = vi.fn(async (url: string) => {
      if (String(url).startsWith('/api/choices/')) return jsonResponse(makeChoices())
      if (String(url).startsWith('/api/metrics/prospects/')) return jsonResponse(outreach)
      return jsonResponse(metrics)
    })
    vi.stubGlobal('fetch', fetchMock)
  })

  const outreachCalls = () =>
    fetchMock.mock.calls.map(([url]) => String(url)).filter((url) => url.startsWith('/api/metrics/prospects/'))

  it('does not load outreach metrics on the default view', async () => {
    renderAt()
    await screen.findByRole('table')
    expect(outreachCalls()).toEqual([])
  })

  it('switches to outreach per segment and channel, keeping the view in the URL', async () => {
    const user = userEvent.setup()
    const router = renderAt()
    await screen.findByRole('table')
    await user.click(screen.getByRole('radio', { name: 'Outreach' }))
    expect(router.state.location.search).toBe('?view=outreach')
    expect(screen.queryByRole('radio', { name: 'CV variant' })).not.toBeInTheDocument()

    const segment = await screen.findByRole('table', { name: 'Outreach by segment' })
    const agency = within(segment).getByRole('rowheader', { name: 'Agency' }).closest('tr') as HTMLElement
    expect(within(agency).getAllByRole('cell').map((c) => c.textContent)).toEqual(['4', '2', '1', '1', '50%'])
    const startup = within(segment).getByRole('rowheader', { name: 'Startup' }).closest('tr') as HTMLElement
    expect(within(startup).getAllByRole('cell').at(-1)).toHaveTextContent('—')
    expect(within(segment).getByRole('rowheader', { name: 'All outreach' })).toBeInTheDocument()

    const channel = screen.getByRole('table', { name: 'Outreach by channel' })
    expect(within(channel).getByRole('rowheader', { name: 'LinkedIn' })).toBeInTheDocument()
    expect(within(channel).getByRole('rowheader', { name: 'Contact form' })).toBeInTheDocument()
    expect(outreachCalls()).toEqual(['/api/metrics/prospects/?period=all'])
  })

  it('applies the period to the outreach metrics', async () => {
    const user = userEvent.setup()
    renderAt('/metrics?view=outreach')
    await screen.findByRole('table', { name: 'Outreach by segment' })
    await user.click(screen.getByRole('radio', { name: '30 days' }))
    await waitFor(() => expect(outreachCalls().at(-1)).toBe('/api/metrics/prospects/?period=30'))
  })

  it('shows an empty state when nothing was sent', async () => {
    outreach = makeProspectMetrics({ overall: outreachRow(0, 0) })
    renderAt('/metrics?view=outreach')
    expect(await screen.findByText('No outreach sent in this period.')).toBeInTheDocument()
    expect(screen.queryByRole('table')).not.toBeInTheDocument()
  })
})
