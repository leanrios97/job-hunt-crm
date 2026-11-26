import { QueryClientProvider } from '@tanstack/react-query'
import { render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createTestQueryClient } from '../../test/render'
import { jsonResponse, makeChoices } from '../../test/fixtures'
import { StageStrip } from './StageStrip'

let statusCounts: Record<string, number>
let newOpportunities: number | null

beforeEach(() => {
  statusCounts = { draft: 0, applied: 2, in_review: 1, interviewing: 2, technical_test: 1, offer: 0, ghosted: 2, rejected: 1, withdrawn: 1 }
  newOpportunities = 412
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string) => {
      const url = String(input)
      if (url.startsWith('/api/choices/')) return jsonResponse(makeChoices())
      if (url.startsWith('/api/dashboard/')) return jsonResponse({ status_counts: statusCounts })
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
