import { QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, useLocation } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import i18n from '../../../shared/i18n'
import { jsonResponse } from '../../../test/fixtures'
import { createTestQueryClient } from '../../../test/render'
import type { DismissalInsights } from '../model/dismissals'
import { DismissalsPage } from './DismissalsPage'

function insights(extra: Partial<DismissalInsights> = {}): DismissalInsights {
  return {
    range: { from: null, to: null },
    timezone: 'America/Argentina/Cordoba',
    total: 10,
    auto: 7,
    manual: 3,
    by_category: [
      { category: 'low_match', count: 6, share: 0.6 },
      { category: 'english', count: 3, share: 0.3 },
      { category: 'location', count: 1, share: 0.1 },
    ],
    by_category_source: [
      { category: 'low_match', source: 'linkedin_post', count: 6 },
      { category: 'english', source: 'getonboard', count: 2 },
      { category: 'english', source: 'linkedin', count: 1 },
      { category: 'location', source: 'linkedin', count: 1 },
    ],
    weekly: [
      { week_start: '2026-11-02', total: 4, by_category: { low_match: 3, english: 1 } },
      { week_start: '2026-11-09', total: 6, by_category: { low_match: 3, english: 2, location: 1 } },
    ],
    top_category: 'low_match',
    by_filter: [
      { filter: 'work_mode', count: 4, share: 0.4 },
      { filter: 'seniority', count: 3, share: 0.3 },
    ],
    filtered_total: 5,
    min_keyword_docs: 5,
    keywords: [
      { category: 'low_match', docs: 6, enough_data: true, terms: [{ term: 'presencial', score: 0.21, docs: 4 }, { term: 'ciudad mexico', score: 0.1, docs: 2 }] },
      { category: 'english', docs: 3, enough_data: false, terms: [] },
    ],
    ...extra,
  }
}

function Location() {
  const location = useLocation()
  return <output data-testid="location">{location.search}</output>
}

function setup(respond: (url: string) => Response | Promise<Response> = () => jsonResponse(insights()), path = '/opportunities/dismissals') {
  const fetch = vi.fn(async (url: string) => respond(String(url)))
  vi.stubGlobal('fetch', fetch)
  const user = userEvent.setup()
  render(
    <QueryClientProvider client={createTestQueryClient()}>
      <MemoryRouter initialEntries={[path]}>
        <DismissalsPage />
        <Location />
      </MemoryRouter>
    </QueryClientProvider>,
  )
  const urls = () => fetch.mock.calls.map(([url]) => String(url))
  return { fetch, user, urls }
}

beforeEach(() => i18n.changeLanguage('es'))

afterEach(() => {
  vi.unstubAllGlobals()
  return i18n.changeLanguage('en')
})

describe('DismissalsPage', () => {
  it('shows the KPI tiles', async () => {
    setup()
    const kpis = await screen.findByRole('region', { name: 'Resumen de descartes' })
    expect(within(kpis).getByText('10')).toBeInTheDocument()
    expect(within(kpis).getByText('70 %')).toBeInTheDocument()
    expect(within(kpis).getByText('7 automáticos · 3 manuales')).toBeInTheDocument()
    expect(within(kpis).getByText('Poco encaje')).toBeInTheDocument()
  })

  it('draws the categories sorted by count, with a text alternative and a table', async () => {
    setup()
    const chart = await screen.findByRole('img', { name: /^Descartes por categoría\./ })
    expect(chart).toHaveAccessibleName(expect.stringContaining('Poco encaje: 6'))
    const table = screen.getByRole('table', { name: 'Descartes por categoría' })
    const rows = within(table).getAllByRole('row').slice(1)
    expect(rows.map((row) => within(row).getAllByRole('cell')[0].textContent)).toEqual(['Poco encaje', 'Inglés', 'Ubicación'])
    expect(within(rows[0]).getByText('60 %')).toBeInTheDocument()
  })

  it('splits each category by source, with a legend', async () => {
    setup()
    const chart = await screen.findByRole('img', { name: /^Descartes por categoría y fuente\./ })
    expect(chart).toHaveAccessibleName(expect.stringContaining('Inglés: Get on Board 2, LinkedIn Jobs 1'))
    const legend = screen.getByRole('list', { name: 'Fuentes' })
    expect(within(legend).getAllByRole('listitem').map((item) => item.textContent)).toEqual(['Get on Board', 'LinkedIn Jobs', 'LinkedIn Posts'])
  })

  it('draws the failed filters, with a text alternative and a table', async () => {
    setup()
    const chart = await screen.findByRole('img', { name: /^Filtros que fallaron\./ })
    expect(chart).toHaveAccessibleName(expect.stringContaining('Modalidad: 4, Seniority: 3'))
    expect(screen.getByText('5 descartes con al menos un filtro; uno puede fallar en varios.')).toBeInTheDocument()
    const table = screen.getByRole('table', { name: 'Filtros que fallaron' })
    const rows = within(table).getAllByRole('row').slice(1)
    // Intl separates the percent sign with a no-break space.
    expect(rows.map((row) => within(row).getAllByRole('cell').map((cell) => cell.textContent?.replace(/\s/g, ' ')))).toEqual([
      ['Modalidad', '4', '40 %'],
      ['Seniority', '3', '30 %'],
    ])
  })

  it('has no failed-filters chart when no filter dismissed anything (or the server is older)', async () => {
    setup(() => jsonResponse(insights({ by_filter: [], filtered_total: 0 })))
    await screen.findByRole('img', { name: /^Descartes por categoría\./ })
    expect(screen.queryByRole('img', { name: /^Filtros que fallaron/ })).not.toBeInTheDocument()
  })

  it('shows the weekly series with a table alternative', async () => {
    setup()
    await screen.findByRole('img', { name: /^Descartes por semana\./ })
    const table = screen.getByRole('table', { name: 'Descartes por semana' })
    expect(within(table).getAllByRole('row')).toHaveLength(3)
  })

  it('lists the keywords of each category, or says there is too little data', async () => {
    setup()
    const section = await screen.findByRole('region', { name: 'Palabras clave por categoría' })
    const lowMatch = within(section).getByRole('list', { name: 'Poco encaje' })
    expect(within(lowMatch).getAllByRole('listitem').map((item) => item.textContent)).toEqual([
      expect.stringContaining('presencial'),
      expect.stringContaining('ciudad mexico'),
    ])
    expect(within(section).getByText('Pocos datos para extraer palabras clave')).toBeInTheDocument()
  })

  it('reads the filters from the URL and sends them', async () => {
    const { urls } = setup(undefined, '/opportunities/dismissals?from=2026-11-01&to=2026-11-15&source=linkedin')
    await screen.findByRole('region', { name: 'Resumen de descartes' })
    expect(urls()).toEqual(['/api/opportunities/dismissals/insights/?from=2026-11-01&to=2026-11-15&source=linkedin'])
    expect(screen.getByLabelText('Desde')).toHaveValue('2026-11-01')
    expect(screen.getByRole('radio', { name: 'LinkedIn Jobs' })).toBeChecked()
  })

  it('writes the filters to the URL', async () => {
    const { user, urls } = setup()
    await screen.findByRole('region', { name: 'Resumen de descartes' })
    await user.click(screen.getByRole('radio', { name: 'Get on Board' }))
    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('?source=getonboard'))
    await waitFor(() => expect(urls().at(-1)).toBe('/api/opportunities/dismissals/insights/?source=getonboard'))
    fireEvent.change(screen.getByLabelText('Desde'), { target: { value: '2026-11-03' } })
    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('from=2026-11-03'))
    await user.click(screen.getByRole('button', { name: 'Limpiar filtros' }))
    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent(/^$/))
  })

  it('ignores a malformed date in the URL', async () => {
    const { urls } = setup(undefined, '/opportunities/dismissals?from=ayer')
    await screen.findByRole('region', { name: 'Resumen de descartes' })
    expect(urls()).toEqual(['/api/opportunities/dismissals/insights/'])
  })

  it('says so when nothing was dismissed', async () => {
    setup(() => jsonResponse(insights({ total: 0, auto: 0, manual: 0, by_category: [], by_category_source: [], weekly: [], top_category: null, keywords: [] })))
    expect(await screen.findByRole('heading', { name: 'Sin descartes en este período' })).toBeInTheDocument()
    expect(screen.queryByRole('img')).not.toBeInTheDocument()
  })

  it('shows an error with a retry', async () => {
    let fail = true
    setup(() => (fail ? jsonResponse({ detail: 'Boom' }, 500) : jsonResponse(insights())))
    const retry = await screen.findByRole('button', { name: 'Reintentar' })
    fail = false
    await userEvent.click(retry)
    expect(await screen.findByRole('region', { name: 'Resumen de descartes' })).toBeInTheDocument()
  })
})
