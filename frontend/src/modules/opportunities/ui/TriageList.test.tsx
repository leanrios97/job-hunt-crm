import { QueryClientProvider } from '@tanstack/react-query'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { jsonResponse } from '../../../test/fixtures'
import { createTestQueryClient } from '../../../test/render'
import type { Opportunity } from '../model/types'
import { TriageList } from './TriageList'

// Narrow screen: the detail opens under the selected row instead of in a side pane.
vi.mock('../../../shared/lib', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../shared/lib')>()),
  useMediaQuery: () => false,
}))

const base = {
  source: 'getonboard', kind: 'job', author_name: '', author_headline: '', author_url: '', contact_channel: 'unknown', contact_value: '',
  url: 'https://www.getonbrd.com/jobs/x', company_name: 'Acme', description: '', salary_min: null, salary_max: null, salary_currency: '',
  salary_period: '', work_mode: '', location: '', countries: [], seniority: '', tags: [], published_at: null, applications_count: null,
  score: 70, reasons: [], status: 'new', dismiss_reason: '', dismiss_category: '', dismissed_at: null, application: null, ai_score: null,
  ai_summary: '', ai_strengths: [], ai_gaps: [], ai_model: '', ai_cost_usd: null, ai_analyzed_at: null, english_level: '', rule_evidence: '',
  fetched_at: '2026-11-05T12:00:00Z',
}
const item = (id: number, title: string) => ({ ...base, id, title, external_id: String(id) }) as unknown as Opportunity

afterEach(() => vi.unstubAllGlobals())

describe('TriageList on a narrow screen', () => {
  it('opens the selected opportunity under its row and follows the selection', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse({})))
    render(
      <QueryClientProvider client={createTestQueryClient()}>
        <MemoryRouter>
          <TriageList items={[item(1, 'First role'), item(2, 'Second role')]} count={2} onApplied={() => undefined} />
        </MemoryRouter>
      </QueryClientProvider>,
    )
    expect(screen.queryByRole('complementary')).not.toBeInTheDocument()
    const rows = within(screen.getByRole('list', { name: 'Opportunities' })).getAllByRole('listitem')
    expect(within(rows[0]).getByRole('article', { name: 'First role' })).toBeInTheDocument()

    await userEvent.setup().keyboard('j')
    const after = within(screen.getByRole('list', { name: 'Opportunities' })).getAllByRole('listitem')
    expect(within(after[1]).getByRole('article', { name: 'Second role' })).toBeInTheDocument()
    expect(within(after[0]).queryByRole('article')).not.toBeInTheDocument()
  })

  it('shows the selected title once: the row carries it, the card under it does not repeat it', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse({})))
    render(
      <QueryClientProvider client={createTestQueryClient()}>
        <MemoryRouter>
          <TriageList
            items={[{ ...item(1, 'First role'), reasons: [{ code: 'keyword_in_title', params: { keywords: ['python'] } }] } as unknown as Opportunity]}
            count={1}
            onApplied={() => undefined}
          />
        </MemoryRouter>
      </QueryClientProvider>,
    )
    const row = within(screen.getByRole('list', { name: 'Opportunities' })).getAllByRole('listitem')[0]
    const visible = within(row)
      .getAllByText('First role')
      .filter((el) => !el.closest('.sr-only'))
    expect(visible).toHaveLength(1)
    expect(visible[0]).toHaveRole('button')
    // Neither the salary nor the reasons repeat under the row that already shows them.
    expect(within(row).getAllByText('No salary listed')).toHaveLength(1)
    expect(within(row).getAllByText(/python/)).toHaveLength(1)
    // The card keeps its name for screen readers.
    expect(within(row).getByRole('article', { name: 'First role' })).toBeInTheDocument()
  })
})
