import { QueryClientProvider } from '@tanstack/react-query'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createTestQueryClient } from '../../test/render'
import { jsonResponse, makeChoices } from '../../test/fixtures'
import { StageStrip } from './StageStrip'

let statusCounts: Record<string, number>
let newOpportunities: number | null
let countsFail: boolean
let summaryGate: Promise<void> | null

beforeEach(() => {
  statusCounts = { draft: 0, applied: 2, in_review: 1, interviewing: 2, technical_test: 1, offer: 0, ghosted: 2, rejected: 1, withdrawn: 1 }
  newOpportunities = 412
  countsFail = false
  summaryGate = null
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string) => {
      const url = String(input)
      if (url.startsWith('/api/choices/')) return jsonResponse(makeChoices())
      if (url.startsWith('/api/dashboard/counts/')) return countsFail ? jsonResponse({ detail: 'down' }, 500) : jsonResponse({ status_counts: statusCounts })
      if (url.startsWith('/api/dashboard/')) throw new Error('the strip must not load the full dashboard')
      if (url.startsWith('/api/opportunities/summary/') && summaryGate) return summaryGate.then(() => jsonResponse({ counts: { new: newOpportunities, saved: 0, dismissed: 0, applied: 0 } }))
      if (url.startsWith('/api/opportunities/summary/')) {
        if (newOpportunities === null) return jsonResponse({ detail: 'down' }, 500)
        return jsonResponse({ counts: { new: newOpportunities, saved: 0, dismissed: 0, applied: 0 } })
      }
      return jsonResponse({})
    }),
  )
})
afterEach(() => vi.unstubAllGlobals())

function renderStrip(path = '/') {
  render(
    <QueryClientProvider client={createTestQueryClient()}>
      <MemoryRouter initialEntries={[path]}>
        <StageStrip />
      </MemoryRouter>
    </QueryClientProvider>,
  )
  return screen.getByRole('navigation', { name: 'Application pipeline, current counts' })
}

describe('StageStrip', () => {
  it('leads with the new opportunities, linking to the inbox', async () => {
    const strip = renderStrip()
    const feed = await within(strip).findByRole('link', { name: 'New opportunities: 412' })
    expect(feed).toHaveAttribute('href', '/opportunities')
  })

  it('shows every funnel stage with its count, zeros included', async () => {
    const strip = renderStrip()
    expect(await within(strip).findByRole('link', { name: 'Applied: 2' })).toBeInTheDocument()
    expect(within(strip).getByRole('link', { name: 'In review: 1' })).toBeInTheDocument()
    expect(within(strip).getByRole('link', { name: 'Interviewing: 2' })).toBeInTheDocument()
    expect(within(strip).getByRole('link', { name: 'Technical test: 1' })).toBeInTheDocument()
    expect(within(strip).getByRole('link', { name: 'Draft: 0' })).toBeInTheDocument()
    expect(within(strip).getByRole('link', { name: 'Offer: 0' })).toBeInTheDocument()
  })

  it('groups no-reply and closed applications apart, out of the active flow', async () => {
    const strip = renderStrip()
    expect(await within(strip).findByRole('link', { name: 'No reply: 2' })).toBeInTheDocument()
    expect(within(strip).getByRole('link', { name: 'Closed: 2' })).toBeInTheDocument()
    expect(within(strip).getByText('Out of the flow')).toBeInTheDocument()
  })

  it('links each stage to the applications filtered by its statuses', async () => {
    const strip = renderStrip()
    expect(await within(strip).findByRole('link', { name: 'Closed: 2' })).toHaveAttribute(
      'href',
      '/applications?status=rejected%2Cwithdrawn',
    )
    expect(within(strip).getByRole('link', { name: 'Applied: 2' })).toHaveAttribute('href', '/applications?status=applied')
  })

  it('marks the stage the applications list is filtered by', async () => {
    const strip = renderStrip('/applications?status=in_review')
    expect(await within(strip).findByRole('link', { name: 'In review: 1' })).toHaveAttribute('aria-current', 'true')
    expect(within(strip).getByRole('link', { name: 'Applied: 2' })).not.toHaveAttribute('aria-current')
  })

  it('leaves out the opportunities count when the summary cannot load', async () => {
    newOpportunities = null
    const strip = renderStrip()
    expect(await within(strip).findByRole('link', { name: 'Applied: 2' })).toBeInTheDocument()
    expect(within(strip).queryByRole('link', { name: /New opportunities/ })).not.toBeInTheDocument()
  })
})

describe('StageStrip loading and errors', () => {
  it('holds its height with a placeholder while the counts load', () => {
    const strip = renderStrip()
    expect(strip).toHaveAttribute('aria-busy', 'true')
    expect(within(strip).getByTestId('strip-skeleton')).toBeInTheDocument()
  })

  it('shows the opportunities and the stages together, never one before the other', async () => {
    let open = () => undefined as void
    summaryGate = new Promise<void>((resolve) => (open = resolve))
    const strip = renderStrip()
    // The counts are in, the opportunities are not: still the placeholder, no half strip.
    await new Promise((r) => setTimeout(r, 30))
    expect(within(strip).queryByRole('link', { name: 'Applied: 2' })).not.toBeInTheDocument()
    expect(within(strip).getByTestId('strip-skeleton')).toBeInTheDocument()
    open()
    expect(await within(strip).findByRole('link', { name: 'New opportunities: 412' })).toBeInTheDocument()
    expect(within(strip).getByRole('link', { name: 'Applied: 2' })).toBeInTheDocument()
    expect(strip).toHaveAttribute('aria-busy', 'false')
  })

  it('says the counts failed in one line and retries on demand', async () => {
    countsFail = true
    const strip = renderStrip()
    const retry = await within(strip).findByRole('button', { name: 'Retry' })
    expect(within(strip).getByText('Could not load the pipeline counts.')).toBeInTheDocument()
    countsFail = false
    await userEvent.setup().click(retry)
    expect(await within(strip).findByRole('link', { name: 'Applied: 2' })).toBeInTheDocument()
  })
})
