import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { RouterProvider, createMemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ConversionMetrics, ConversionRow, ProspectMetrics, ProspectMetricsRow, RateDelta } from '../model/types'
import { jsonResponse, makeChoices } from '../../../test/fixtures'
import { MetricsPage } from './MetricsPage'

const STAGES = [
  { key: 'cv_screening', label: '', is_active: true },
  { key: 'hr_interview', label: 'Recruiter call', is_active: true },
]

function row(total: number, responded: number, levels: number[], offers = 0, hired = 0, overrides: Partial<ConversionRow> = {}): ConversionRow {
  const rate = (n: number) => (total ? n / total : null)
  return {
    total,
    responded,
    offers,
    hired,
    rates: { responded: rate(responded), offers: rate(offers), hired: rate(hired) },
    offer_to_hired_rate: offers ? hired / offers : null,
    small_sample: total < 10,
    time_to_response: { median_days: null, mean_days: null, sample_size: 0 },
    funnel: STAGES.map((s, i) => ({
      key: s.key,
      count: levels[i],
      rate: rate(levels[i]),
      step_rate: i === 0 ? rate(levels[0]) : levels[i - 1] ? levels[i] / levels[i - 1] : null,
    })),
    ...overrides,
  }
}

const NO_DELTA: RateDelta = { current: null, previous: null, absolute: null, pct_points: null }

function delta(current: number, previous: number): RateDelta {
  return { current, previous, absolute: current - previous, pct_points: Math.round((current - previous) * 1000) / 10 }
}

function makeMetrics(overrides: Partial<ConversionMetrics> = {}): ConversionMetrics {
  return {
    period: 'all',
    group_by: 'source',
    min_age_days: 0,
    population_total: 10,
    matured_total: 10,
    today: '2026-10-27',
    since: null,
    stages: STAGES,
    groups: [
      { key: 'indeed', label: '', ...row(2, 0, [0, 0]) },
      { key: 'linkedin', label: '', ...row(8, 4, [4, 2], 1, 0, { small_sample: false }) },
    ],
    overall: row(10, 4, [4, 2], 1, 0, { small_sample: false }),
    previous: null,
    deltas: null,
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

function failWith(body: unknown) {
  fetchMock = vi.fn(async (url: string) => (String(url).startsWith('/api/choices/') ? jsonResponse(makeChoices()) : jsonResponse(body, 400)))
  vi.stubGlobal('fetch', fetchMock)
}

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

  it('mutes the rates of groups the backend flags as a small sample', async () => {
    renderAt()
    const indeed = (await screen.findByRole('rowheader', { name: /Indeed/ })).closest('tr') as HTMLElement
    const linkedin = screen.getByRole('rowheader', { name: /LinkedIn/ }).closest('tr') as HTMLElement
    expect(indeed).toHaveAttribute('data-small-sample', 'true')
    expect(within(indeed).getByText('Small sample')).toBeInTheDocument()
    expect(linkedin).toHaveAttribute('data-small-sample', 'false')
    expect(within(linkedin).queryByText('Small sample')).not.toBeInTheDocument()
  })

  it('trusts the backend small_sample flag instead of a local threshold', async () => {
    metrics = makeMetrics({
      groups: [{ key: 'linkedin', label: '', ...row(3, 1, [1, 0], 0, 0, { small_sample: false }) }],
      overall: row(3, 1, [1, 0], 0, 0, { small_sample: false }),
    })
    renderAt()
    const linkedin = (await screen.findByRole('rowheader', { name: /LinkedIn/ })).closest('tr') as HTMLElement
    expect(linkedin).toHaveAttribute('data-small-sample', 'false')
    expect(screen.queryByText('Small sample')).not.toBeInTheDocument()
  })

  it('shows time to first response with its sample size, and a dash without data', async () => {
    metrics = makeMetrics({
      groups: [
        { key: 'linkedin', label: '', ...row(8, 4, [4, 2], 1, 0, { time_to_response: { median_days: 3.5, mean_days: 4.2, sample_size: 4 } }) },
        { key: 'indeed', label: '', ...row(2, 0, [0, 0]) },
      ],
    })
    renderAt()
    expect(await screen.findByRole('columnheader', { name: 'Time to first response' })).toBeInTheDocument()
    const linkedin = screen.getByRole('rowheader', { name: /LinkedIn/ }).closest('tr') as HTMLElement
    expect(within(linkedin).getByText('3.5 d median · 4 responses')).toBeInTheDocument()
    const indeed = screen.getByRole('rowheader', { name: /Indeed/ }).closest('tr') as HTMLElement
    expect(within(indeed).queryByText(/median/)).not.toBeInTheDocument()
  })

  it('shows hired and offer-to-hired rates', async () => {
    metrics = makeMetrics({
      groups: [{ key: 'linkedin', label: '', ...row(8, 4, [4, 2], 2, 1) }],
      overall: row(8, 4, [4, 2], 2, 1),
    })
    renderAt()
    const linkedin = (await screen.findByRole('rowheader', { name: /LinkedIn/ })).closest('tr') as HTMLElement
    expect(within(linkedin).getByText('1 · 13%')).toBeInTheDocument()
    expect(linkedin.querySelector('[data-cell="offer-to-hired"]')).toHaveTextContent('50%')
    expect(screen.getByRole('columnheader', { name: 'Offer to hired' })).toBeInTheDocument()
  })

  it('labels both the share of the total and the share of the previous step', async () => {
    renderAt()
    const linkedin = (await screen.findByRole('rowheader', { name: /LinkedIn/ })).closest('tr') as HTMLElement
    // Stage 2 is 2 of 8 overall (25%) and 2 of the 4 that reached stage 1 (50%).
    expect(within(linkedin).getByText('2 · 25%')).toBeInTheDocument()
    expect(within(linkedin).getByText('50% of previous step')).toBeInTheDocument()
    expect(screen.getByText(/as a share of the row's applications/)).toBeInTheDocument()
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

  it('offers the extra groupings and requests them', async () => {
    const user = userEvent.setup()
    const router = renderAt()
    await screen.findByRole('table')
    expect(screen.getByRole('radio', { name: 'Work mode' })).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: 'Company' })).toBeInTheDocument()
    await user.click(screen.getByRole('radio', { name: 'Seniority' }))
    expect(new URLSearchParams(router.state.location.search).get('group_by')).toBe('seniority')
    await waitFor(() => expect(metricsCalls().at(-1)).toBe('/api/metrics/conversion/?period=all&group_by=seniority'))
  })

  it('labels work mode groups, with an unspecified bucket', async () => {
    metrics = makeMetrics({
      group_by: 'work_mode',
      groups: [
        { key: 'remote', label: 'Remote', ...row(6, 3, [3, 1]) },
        { key: null, label: null, ...row(4, 1, [1, 1]) },
      ],
    })
    renderAt('/metrics?group_by=work_mode')
    expect(await screen.findByRole('rowheader', { name: /Remote/ })).toBeInTheDocument()
    expect(screen.getByRole('rowheader', { name: /Unspecified/ })).toBeInTheDocument()
  })

  it('uses the company name as the label', async () => {
    metrics = makeMetrics({ group_by: 'company', groups: [{ key: 7, label: 'Acme Corp', ...row(6, 3, [3, 1]) }] })
    renderAt('/metrics?group_by=company')
    expect(await screen.findByRole('rowheader', { name: /Acme Corp/ })).toBeInTheDocument()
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
    renderAt('/metrics?period=365&group_by=bogus&min_age_days=abc')
    expect(await screen.findByRole('radio', { name: '1 year' })).toBeChecked()
    expect(screen.getByRole('radio', { name: 'Source' })).toBeChecked()
    expect(screen.getByRole('radio', { name: 'Any' })).toBeChecked()
    await waitFor(() => expect(metricsCalls().at(-1)).toBe('/api/metrics/conversion/?period=365&group_by=source'))
  })

  it('keeps the minimum age in the URL, sends it, and explains the matured subset', async () => {
    const user = userEvent.setup()
    const router = renderAt()
    await screen.findByRole('table')
    expect(screen.queryByText(/sent at least/)).not.toBeInTheDocument()
    metrics = makeMetrics({ min_age_days: 14, population_total: 20, matured_total: 10 })
    await user.click(screen.getByRole('radio', { name: '14' }))
    expect(new URLSearchParams(router.state.location.search).get('min_age_days')).toBe('14')
    await waitFor(() => expect(metricsCalls().at(-1)).toBe('/api/metrics/conversion/?period=all&group_by=source&min_age_days=14'))
    expect(await screen.findByText('Showing 10 of 20 applications (sent at least 14 days ago).')).toBeInTheDocument()
    await user.click(screen.getByRole('radio', { name: 'Any' }))
    expect(router.state.location.search).not.toContain('min_age_days')
  })

  it('reads the minimum age from the URL', async () => {
    renderAt('/metrics?min_age_days=7')
    expect(await screen.findByRole('radio', { name: '7' })).toBeChecked()
    await waitFor(() => expect(metricsCalls().at(-1)).toContain('min_age_days=7'))
  })

  it('shows period-over-period delta chips with arrow and points, not colour alone', async () => {
    metrics = makeMetrics({
      period: '90',
      previous: { since: '2026-04-01', until: '2026-07-01', overall: row(10, 3, [3, 1]) },
      deltas: { responded: delta(0.4, 0.3), offers: delta(0.1, 0.2), hired: NO_DELTA },
    })
    renderAt('/metrics?period=90')
    const block = await screen.findByRole('list', { name: 'Change vs previous period' })
    const items = within(block).getAllByRole('listitem')
    expect(items[0]).toHaveTextContent('Responded')
    expect(items[0]).toHaveTextContent('▲ +10.0 pp')
    expect(items[1]).toHaveTextContent('▼ -10.0 pp')
    expect(items[2]).toHaveTextContent('Hired')
    expect(items[2]).toHaveTextContent('no comparison')
  })

  it('has no delta block for all time', async () => {
    renderAt()
    await screen.findByRole('table')
    expect(screen.queryByRole('list', { name: 'Change vs previous period' })).not.toBeInTheDocument()
  })

  it('renders the existing error state when the API rejects the params', async () => {
    failWith({ min_age_days: ['Use a whole number of days between 0 and 3650.'] })
    renderAt('/metrics?min_age_days=7')
    expect(await screen.findByRole('alert')).toHaveTextContent('Use a whole number of days')
    expect(screen.queryByRole('table')).not.toBeInTheDocument()
  })

  it('shows an empty state when the period has no applications', async () => {
    metrics = makeMetrics({ groups: [], overall: row(0, 0, [0, 0]) })
    renderAt('/metrics?period=30')
    expect(await screen.findByText('No applications sent in this period.')).toBeInTheDocument()
    expect(screen.queryByRole('table')).not.toBeInTheDocument()
  })
})

const noFollowUp = { sent: 0, replied: 0, rate: null }

function outreachRow(sent: number, replied: number, call = 0, converted = 0, overrides: Partial<ProspectMetricsRow> = {}): ProspectMetricsRow {
  return {
    sent,
    replied,
    call,
    converted,
    reply_rate: sent ? replied / sent : null,
    converted_rate: sent ? converted / sent : null,
    call_rate: sent ? call / sent : null,
    small_sample: sent < 10,
    follow_up_1: noFollowUp,
    follow_up_2: noFollowUp,
    ...overrides,
  }
}

function makeProspectMetrics(overrides: Partial<ProspectMetrics> = {}): ProspectMetrics {
  return {
    period: 'all',
    today: '2026-10-27',
    since: null,
    by_segment: [
      { key: 'startup', ...outreachRow(0, 0) },
      {
        key: 'agency',
        ...outreachRow(4, 2, 1, 1, {
          small_sample: false,
          follow_up_1: { sent: 3, replied: 1, rate: 1 / 3 },
          follow_up_2: { sent: 1, replied: 0, rate: 0 },
        }),
      },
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
    previous: null,
    deltas: null,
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
    expect(screen.queryByRole('radio', { name: 'Any' })).not.toBeInTheDocument()

    const segment = await screen.findByRole('table', { name: 'Outreach by segment' })
    const agency = within(segment).getByRole('rowheader', { name: 'Agency' }).closest('tr') as HTMLElement
    expect(within(agency).getAllByRole('cell').map((c) => c.textContent)).toEqual(['4', '2', '1', '1', '50%', '25%', '25%', '1 / 3 · 33%', '0 / 1 · 0%'])
    const startup = within(segment).getByRole('rowheader', { name: /Startup/ }).closest('tr') as HTMLElement
    expect(within(startup).getAllByRole('cell')[4]).toHaveTextContent('—')
    expect(within(segment).getByRole('rowheader', { name: /All outreach/ })).toBeInTheDocument()

    const channel = screen.getByRole('table', { name: 'Outreach by channel' })
    expect(within(channel).getByRole('rowheader', { name: /LinkedIn/ })).toBeInTheDocument()
    expect(within(channel).getByRole('rowheader', { name: /Contact form/ })).toBeInTheDocument()
    expect(outreachCalls()).toEqual(['/api/metrics/prospects/?period=all'])
  })

  it('labels the new outreach columns and flags small samples from the backend flag', async () => {
    renderAt('/metrics?view=outreach')
    const segment = await screen.findByRole('table', { name: 'Outreach by segment' })
    for (const name of ['Reply rate', 'Call rate', 'Converted rate', 'Follow-up 1 replies', 'Follow-up 2 replies']) {
      expect(within(segment).getByRole('columnheader', { name })).toBeInTheDocument()
    }
    const agency = within(segment).getByRole('rowheader', { name: /Agency/ }).closest('tr') as HTMLElement
    const channel = screen.getByRole('table', { name: 'Outreach by channel' })
    const email = within(channel).getByRole('rowheader', { name: /Email/ }).closest('tr') as HTMLElement
    const unused = within(channel).getByRole('rowheader', { name: /X/ }).closest('tr') as HTMLElement
    expect(within(agency).queryByText('Small sample')).not.toBeInTheDocument()
    expect(within(email).getByText('Small sample')).toBeInTheDocument()
    // Nothing sent: no rate to distrust.
    expect(within(unused).queryByText('Small sample')).not.toBeInTheDocument()
  })

  it('shows delta chips for the outreach rates', async () => {
    outreach = makeProspectMetrics({
      period: '30',
      previous: { since: '2026-08-28', until: '2026-09-27', overall: outreachRow(5, 1) },
      deltas: { reply_rate: delta(0.5, 0.2), converted_rate: delta(0.25, 0.25), call_rate: NO_DELTA },
    })
    renderAt('/metrics?view=outreach&period=30')
    const block = await screen.findByRole('list', { name: 'Change vs previous period' })
    const items = within(block).getAllByRole('listitem')
    expect(items[0]).toHaveTextContent('Reply rate')
    expect(items[0]).toHaveTextContent('▲ +30.0 pp')
    expect(items[1]).toHaveTextContent('Call rate')
    expect(items[1]).toHaveTextContent('no comparison')
    expect(items[2]).toHaveTextContent('▬ 0.0 pp')
  })

  it('renders the error state on a 400 in the outreach view', async () => {
    failWith({ period: ['Use one of: 30, 90, 365, all.'] })
    renderAt('/metrics?view=outreach')
    expect(await screen.findByRole('alert')).toHaveTextContent('Use one of')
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
